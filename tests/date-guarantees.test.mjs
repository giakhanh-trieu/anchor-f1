// Two promises about every dated card, checked on sentences built at random from templates: a date is never shown in
// place of an earlier one without naming it, and a day that has just passed never turns into next year's without a word.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractOffline, splitNotes } from "../web/engine/extract.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DAY = 86_400_000;
const addDays = (iso, n) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const daysFrom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

// The same numbers on every run, so a failure can be repeated.
function randomFrom(seed) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  return { int: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)] };
}

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FORMATS = [
  ({ y, m, d }, year) => `${LONG[m - 1]} ${d}${year ? `, ${y}` : ""}`,
  ({ y, m, d }, year) => `${d} ${LONG[m - 1]}${year ? ` ${y}` : ""}`,
  ({ y, m, d }, year) => `${LONG[m - 1]} ${d}${["th", "st", "nd", "rd"][d % 10 < 4 && (d < 10 || d > 20) ? d % 10 : 0]}${year ? `, ${y}` : ""}`,
  ({ y, m, d }, year) => (year ? `${m}/${d}/${y}` : `${LONG[m - 1].slice(0, 3)} ${d}`),
];

// {a} to {d} are dates and {x} and {y} two subjects. `done` marks a change that the sentence tells as a fact.
const TEMPLATES = [
  { kind: "done", done: true, text: "The {x} has been moved from {a} to {b}." },
  { kind: "done", done: true, text: "We extended the {x} deadline from {a} to {b}." },
  { kind: "done", done: true, text: "The {x} is now due {b} instead of {a}." },
  { kind: "done", done: true, text: "The {x} was pushed from {a} to {b}, and the {y} is on {c}." },
  { kind: "offered", text: "You may ask to move the {x} from {a} to {b}." },
  { kind: "offered", text: "We can push your {x} from {a} to {b} for a small fee." },
  { kind: "offered", text: "Would you like your {x} changed from {a} to {b}?" },
  { kind: "conditional", text: "If it snows, the {x} moves from {a} to {b}." },
  { kind: "conditional", text: "With a doctor's note, the {x} moves from {a} to {b}." },
  { kind: "conditional", text: "The {x} changes from {a} to {b} the moment your papers clear." },
  { kind: "conditional", text: "Your {a} {x} becomes {b} after the office signs the form." },
  { kind: "scoped", text: "The {x} deadline for teachers has been extended from {a} to {b}." },
  { kind: "scoped", text: "Students in Hong Kong had their {x} moved from {a} to {b}." },
  { kind: "scoped", text: "For online sections only, the {x} was moved from {a} to {b}, then {c}." },
  { kind: "reported", text: "My roommate says the {x} was moved from {a} to {b}." },
  { kind: "reported", text: "According to a post online, the {x} was moved from {a} to {b}." },
  { kind: "reported", text: "Have you moved our {x} from {a} to {b}?" },
  { kind: "none", text: "The {x} is due {a} and the {y} is due {b}." },
  { kind: "none", text: "The {x} is due {a}, the {y} is due {b}, and the trip is on {c}." },
  { kind: "none", text: "We wrote on {a} that your {x} is due {b}." },
  { kind: "none", text: "Submit the {x} between {a} and {b}." },
  { kind: "none", text: "The {x} runs from {a} to {b}." },
  { kind: "none", text: "Hand in the {a} {x} on {b} for half credit." },
  { kind: "none", text: "{x} due {a} - {y} now due {b}" },
  { kind: "none", text: "{x}: {a}; {y}: {b}; fees: {c}; party: {d}" },
  { kind: "next", ahead: true, text: "Your next {x} is due {a}." },
  { kind: "next", ahead: true, text: "The upcoming {x} deadline is {a}." },
  { kind: "next", ahead: true, text: "Pay for the {x} by {a} for next summer." },
  { kind: "next", ahead: true, text: "Your next {x} is due {a} and the one after is due {b}." },
  { kind: "next", text: "The early {x} is due {b} and regular ones {a}." },
  { kind: "next", text: "The next {x} is on {a}, so bring this notice." },
];
const SUBJECTS = ["lab report", "rent payment", "essay", "insurance form", "exam", "deposit", "hearing", "tuition installment", "appointment"];

/** One sentence, the day it is read on, and its dates with the days they can mean. */
function build(random, today, used) {
  const template = random.pick(TEMPLATES);
  const format = random.pick(FORMATS);
  const subject = random.pick(SUBJECTS);
  const other = random.pick(SUBJECTS.filter((s) => s !== subject));
  // Half of the sentences begin a few days behind the reader.
  const first = random.int(2) ? -1 - random.int(60) : 1 + random.int(40);
  let offset = first;
  const dates = {};
  for (const slot of "abcd") {
    if (!template.text.includes(`{${slot}}`)) continue;
    while (used.has(addDays(today, offset).slice(5))) offset += 1;
    const iso = addDays(today, offset);
    used.add(iso.slice(5));
    const [y, m, d] = iso.split("-").map(Number);
    const year = format === FORMATS[3] ? random.int(2) === 0 : random.int(4) === 0;
    // The engine reads "3/4/2027" both ways, which has a note of its own.
    const plain = format === FORMATS[3] && year && d <= 12 ? FORMATS[0] : format;
    dates[slot] = { iso, year, wording: plain({ y, m, d }, year) };
    offset += 3 + random.int(24);
  }
  const text = template.text.replace(/\{([a-d])\}/g, (_, slot) => dates[slot].wording).replace("{x}", subject).replace("{y}", other);
  return { ...template, text: text.charAt(0).toUpperCase() + text.slice(1), dates: Object.values(dates) };
}

const quotes = (item, date) => splitNotes(item.why).notes.some((note) => new RegExp(`"[^"]*${date.wording}(?!\\d)[^"]*"`).test(note));

/** What is wrong with the cards of one sentence. */
function broken(sentence, cards, today) {
  const wrong = [];
  for (const card of cards) {
    const shown = sentence.dates.find((date) => date.iso.slice(5) === card.date.slice(5));
    if (!shown) continue;
    const notes = splitNotes(card.why).notes.join(" ");
    if (!shown.year && card.date > shown.iso && shown.iso < today) wrong.push(`${shown.iso} is shown as ${card.date}`);
    if (!shown.year && shown.iso < today && sentence.ahead && !notes.includes(String(Number(shown.iso.slice(0, 4)) + 1))) wrong.push(`no word on next year for ${card.date}`);
    if (/says this date replaces/.test(notes) && !sentence.done) wrong.push(`${card.date} "replaces" in a ${sentence.kind} sentence`);
    for (const date of sentence.dates) {
      if (date.iso >= card.date || quotes(card, date)) continue;
      if (!cards.some((other) => other.date === date.iso)) wrong.push(`${card.date} is shown, ${date.wording} is not named`);
    }
  }
  if (sentence.ahead && !sentence.dates[0].year && !cards.some((card) => card.date === sentence.dates[0].iso)) wrong.push(`${sentence.dates[0].iso} is lost`);
  return wrong.map((problem) => `${problem} | read on ${today} | ${sentence.text} | ${cards.map((card) => `${card.date} ${splitNotes(card.why).notes.join(" ")}`).join(" / ") || "no card"}`);
}

// Reading days spread over two years.
const readingDay = (n) => addDays("2026-08-04", (n * 37) % 700);
const report = (wrong) => assert.equal(wrong.length, 0, `${wrong.length} broken:\n${wrong.slice(0, 12).join("\n")}`);

test("dates: the browser never hides an earlier date or rolls a passed day to next year", () => {
  const random = randomFrom(20270203);
  const wrong = [];
  for (let n = 0; n < 2400; n++) {
    const today = readingDay(n);
    const sentence = build(random, today, new Set());
    wrong.push(...broken(sentence, extractOffline(sentence.text, { today }).items.filter((item) => item.date), today));
  }
  report(wrong);
});

let server;
let folder;
const PORT = 5910 + Math.floor(Math.random() * 80);
const BASE = `http://127.0.0.1:${PORT}`;

before(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "anchor-dates-"));
  writeFileSync(path.join(folder, "reply"), "");
  server = spawn(process.execPath, [path.join(HERE, "..", "server", "server.mjs")], {
    env: { ...process.env, PORT: String(PORT), QODER_BIN: path.join(HERE, "fixtures", "fake-qoder.mjs"), FAKE_QODER_DIR: folder },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await (await fetch(`${BASE}/api/health`)).json()).engine === "qoder") return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server did not come up live");
});

after(() => {
  server?.kill();
  rmSync(folder, { recursive: true, force: true });
});

test("dates: the server holds a model to the same two promises", async () => {
  const random = randomFrom(20261231);
  const wrong = [];
  let sentences = 0;
  for (let n = 0; sentences < 2000; n++) {
    const today = readingDay(n);
    const used = new Set();
    const batch = Array.from({ length: 10 }, () => build(random, today, used));
    sentences += batch.length;
    // A model that gives the last date of each sentence, and next year's when the day has passed.
    const items = batch.map((sentence, i) => {
      const last = sentence.dates.at(-1);
      const date = last.iso < today && !last.year ? `${Number(last.iso.slice(0, 4)) + 1}${last.iso.slice(4)}` : last.iso;
      return { title: `Task ${i + 1}`, date, category: "academic", severity: "high", why: "You have to do this.", steps: ["Do it"], evidence: sentence.text };
    });
    writeFileSync(path.join(folder, "reply"), JSON.stringify({ result: JSON.stringify({ items, trace: [] }) }));
    const text = batch.map((sentence) => sentence.text).join("\n\nThank you for reading this.\n\n");
    const reply = await fetch(`${BASE}/api/agent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, today, fresh: true }) });
    const got = await reply.json();
    assert.equal(got.engine, "qoder");
    for (const [i, sentence] of batch.entries()) {
      const cards = got.items.filter((item) => item.title === `Task ${i + 1}`);
      wrong.push(...broken({ ...sentence, ahead: false }, cards, today));
    }
  }
  report(wrong);
});
