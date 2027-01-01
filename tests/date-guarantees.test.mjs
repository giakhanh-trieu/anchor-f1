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

// {a} to {d} are dates and {x} and {y} two subjects. `done` marks a change that the sentence tells as a fact, `same` one
// duty that is named twice, `apart` two duties, `past` a day that is told as gone and `named` a day that the email puts
// in next year. {e} is the edge of a month ("the end of January"), {p} a
// part of one ("mid-January") and {o} a day up to eleven months back. `every` is how often a payment comes.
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
  { kind: "apart", apart: true, text: "The {x} is due {a}, and the {y} is due {b}." },
  { kind: "apart", apart: true, text: "Send the {x} by {a}, then the {y} by {b}." },
  { kind: "same", same: true, text: "{a} is no longer the {x} date, {b} is." },
  { kind: "same", same: true, text: "We had set the {x} for {a}, but it will be on {b}." },
  { kind: "same", same: true, text: "The {x} will not be on {a} but on {b}." },
  { kind: "same", same: true, text: "Send the {x} by {a}, sorry, by {b}." },
  { kind: "same", same: true, text: "Your {x} on {a} is off, and your {x} is on {b}." },
  { kind: "same", same: true, text: "The {x} was due {a}; the office can only take it on {b}." },
  { kind: "event", keeps: true, text: "Sign up by {a} for the {x} rescheduled to {b}." },
  { kind: "event", keeps: true, text: "Send your questions before {a} to the {x} moved to {b}." },
  { kind: "edge", ahead: true, text: "Please send the {x} by {e}." },
  { kind: "edge", ahead: true, text: "You must return the {x} before {e}." },
  { kind: "past", past: true, text: "Your {x} was due {o}." },
  { kind: "past", past: true, text: "Your {x} is overdue since {o}." },
  { kind: "past", past: true, text: "You missed the {o} deadline for the {x}." },
  { kind: "past", past: true, text: "Your {x} was due {o} and is still unpaid." },
  { kind: "past", past: true, text: "Your {x} due {o} is now overdue." },
  { kind: "year", ahead: true, text: "The {x} for your one-year lease is due by {a}." },
  { kind: "year", ahead: true, text: "Pay for a year of the {x} by {a}." },
  { kind: "named", named: true, text: "The {x} is due by {e} of next year." },
  { kind: "named", named: true, text: "The {x} is due by {a} of next year." },
  { kind: "far", text: "Please send the {x} by {o}." },
  { kind: "far", text: "Sign-up for the {x} ends {o}." },
  { kind: "far", text: "Your next {x} is {o}." },
  { kind: "far", text: "We asked you to send the {x} by {o}." },
  { kind: "part", ahead: true, text: "Please send the {x} by {p}." },
  { kind: "part", ahead: true, text: "Your {x} is due {p}." },
  { kind: "every", ahead: true, every: "weekly", text: "Your weekly {x} is due by {a}." },
  { kind: "every", ahead: true, every: "quarterly", text: "Your quarterly {x} is due by {a}." },
  { kind: "every", ahead: true, every: "unknown", text: "Your semiannual {x} is due by {a}." },
];
const MONTHLY = /rent|installment/;
// A day this far back is a few days late. Up to the next limit the words decide, and there is always a card with a note.
const JUST_PASSED = 62;
const IN_DOUBT = 95;
const HALF_YEAR = 183;
const yearOn = (iso) => monthsOn(iso, 12);
const EDGES = [
  ["the end of", (y, m) => new Date(Date.UTC(y, m, 0))],
  ["the last day of", (y, m) => new Date(Date.UTC(y, m, 0))],
  ["the beginning of", (y, m) => new Date(Date.UTC(y, m - 1, 1))],
  ["the first of", (y, m) => new Date(Date.UTC(y, m - 1, 1))],
];
/** An edge of one of the last three months or the next two, and the same edge a year on. */
function edgeOf(random, today, used) {
  const [words, dayOf] = random.pick(EDGES);
  const [y, m] = today.split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1 + random.int(5) - 2, 1));
  const at = (years) => dayOf(month.getUTCFullYear() + years, month.getUTCMonth() + 1).toISOString().slice(0, 10);
  if (used.has(at(0).slice(5))) return edgeOf(random, today, used);
  used.add(at(0).slice(5));
  return { iso: at(0), next: at(1), year: false, wording: `${words} ${LONG[month.getUTCMonth()]}` };
}
const PARTS = [["early", "05"], ["mid-", "15"], ["the middle of", "15"]];
/** A part of one of the last three months or the next two, and the same part a year on. */
function partOf(random, today, used) {
  const [words, day] = random.pick(PARTS);
  const [y, m] = today.split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1 + random.int(5) - 2, 1));
  const at = (years) => `${month.getUTCFullYear() + years}-${String(month.getUTCMonth() + 1).padStart(2, "0")}-${day}`;
  if (used.has(at(0).slice(5))) return partOf(random, today, used);
  used.add(at(0).slice(5));
  return { iso: at(0), next: at(1), year: false, wording: `${words}${words.endsWith("-") ? "" : " "}${LONG[month.getUTCMonth()]}` };
}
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
  if (template.text.includes("{e}")) dates.e = edgeOf(random, today, used);
  if (template.text.includes("{p}")) dates.p = partOf(random, today, used);
  if (template.text.includes("{o}")) {
    let iso = addDays(today, -1 - random.int(template.past ? 330 : HALF_YEAR - 30));
    while (used.has(iso.slice(5)) || iso.endsWith("02-29")) iso = addDays(iso, -1);
    used.add(iso.slice(5));
    const [y, m, d] = iso.split("-").map(Number);
    dates.o = { iso, year: false, wording: format({ y, m, d }, false) };
  }
  for (const slot of "abcd") {
    if (!template.text.includes(`{${slot}}`)) continue;
    // February 29 has no such day a year on.
    while (used.has(addDays(today, offset).slice(5)) || addDays(today, offset).endsWith("02-29")) offset += 1;
    const iso = addDays(today, offset);
    used.add(iso.slice(5));
    const [y, m, d] = iso.split("-").map(Number);
    const year = format === FORMATS[3] ? random.int(2) === 0 : random.int(4) === 0;
    // The engine reads "3/4/2027" both ways, which has a note of its own.
    const plain = format === FORMATS[3] && year && d <= 12 ? FORMATS[0] : format;
    dates[slot] = { iso, year, wording: plain({ y, m, d }, year) };
    offset += 3 + random.int(24);
  }
  // "January 20, 2027 of next year" says nothing.
  if (template.named && dates.a?.year) return build(random, today, used);
  const text = template.text.replace(/\{([a-eop])\}/g, (_, slot) => dates[slot].wording).replaceAll("{x}", subject).replace("{y}", other);
  return { ...template, monthly: MONTHLY.test(text), text: text.charAt(0).toUpperCase() + text.slice(1), dates: Object.values(dates) };
}

/** The same day of a later month, or the last day of a shorter one. */
function monthsOn(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
/** The first day from today on that is a whole number of periods after a day. */
function comingOne(iso, every, today) {
  for (let n = 1; ; n++) {
    const date = every === "weekly" ? addDays(iso, 7 * n) : monthsOn(iso, every === "quarterly" ? 3 * n : n);
    if (date >= today) return date;
  }
}
const quotes = (item, date) => splitNotes(item.why).notes.some((note) => new RegExp(`"[^"]*${date.wording}(?!\\d)[^"]*"`).test(note));

/** What is wrong with the cards of one sentence. */
function broken(sentence, cards, today) {
  const wrong = [];
  for (const card of cards) {
    const shown = sentence.dates.find((date) => date.iso.slice(5) === card.date.slice(5) || date.next === card.date);
    if (!shown) continue;
    const notes = splitNotes(card.why).notes.join(" ");
    const behind = shown.year ? 0 : daysFrom(shown.iso, today);
    if (sentence.named) {
      if (behind > 0 && (card.date < today || /has passed/.test(notes))) wrong.push(`next year's ${shown.iso} is shown as ${card.date}`);
      continue;
    }
    // A day is a year away only when it isn't recent, no word says that it is gone, and the card names the one that passed.
    if (behind > 0 && card.date > shown.iso && (behind <= JUST_PASSED || sentence.past || !notes.includes(shown.iso))) wrong.push(`${shown.iso} is shown as ${card.date}`);
    if (sentence.past && /a \w+ payment/.test(notes)) wrong.push(`${card.date} is told as gone`);
    if (behind > JUST_PASSED && behind <= IN_DOUBT && !notes) wrong.push(`${card.date} is in doubt and has no note`);
    if (sentence.every === "unknown") {
      if (behind > 0 && /the next one is|means next year/.test(notes)) wrong.push(`a next one for ${card.date}, and nobody knows when`);
    } else if (card.date < today && behind > 0 && sentence.ahead) {
      const every = sentence.every || (sentence.monthly && "monthly");
      if (!notes.includes(every ? comingOne(shown.iso, every, today) : shown.next || yearOn(shown.iso))) wrong.push(`no word on the next one for ${card.date}`);
    }
    if (sentence.apart && sentence.dates.every((date) => cards.some((other) => other.date === date.iso)) && /also gives/.test(notes)) wrong.push(`${card.date} names the date of another duty`);
    if (/says this date replaces/.test(notes) && !sentence.done) wrong.push(`${card.date} "replaces" in a ${sentence.kind} sentence`);
    for (const date of sentence.dates) {
      if (date.iso >= card.date || quotes(card, date) || (date === shown && notes.includes(date.iso))) continue;
      if (sentence.same || !cards.some((other) => other.date === date.iso)) wrong.push(`${card.date} is shown, ${date.wording} is not named`);
    }
  }
  const [first] = sentence.dates;
  const back = first.year ? 0 : daysFrom(first.iso, today);
  const inDoubt = back > JUST_PASSED && back <= IN_DOUBT;
  if (sentence.dates.length === 1 && (inDoubt || (sentence.past && back > JUST_PASSED)) && !cards.length) wrong.push(`${first.iso} has no card`);
  if ((sentence.ahead || (sentence.keeps && first.iso >= today)) && !first.year && !inDoubt && !cards.some((card) => card.date === first.iso)) wrong.push(`${first.iso} is lost`);
  return wrong.map((problem) => `${problem} | read on ${today} | ${sentence.text} | ${cards.map((card) => `${card.date} ${splitNotes(card.why).notes.join(" ")}`).join(" / ") || "no card"}`);
}

// Reading days spread over two years.
const readingDay = (n) => addDays("2026-08-04", (n * 37) % 700);
const report = (wrong) => assert.equal(wrong.length, 0, `${wrong.length} broken:\n${wrong.slice(0, 12).join("\n")}`);

test("dates: the browser never hides an earlier date or rolls a passed day to next year", () => {
  const random = randomFrom(20270203);
  const wrong = [];
  for (let n = 0; n < 4000; n++) {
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
  for (let n = 0; sentences < 3000; n++) {
    const today = readingDay(n);
    const used = new Set();
    const batch = Array.from({ length: 10 }, () => build(random, today, used));
    sentences += batch.length;
    // A model that gives the last date of each sentence, and next year's when the day has passed.
    const items = batch.map((sentence, i) => {
      const last = sentence.dates.at(-1);
      const date = last.iso < today && !last.year ? last.next || yearOn(last.iso) : last.iso;
      return { title: `Task ${i + 1}`, date, category: "academic", severity: "high", why: "You have to do this.", steps: ["Do it"], evidence: sentence.text };
    });
    writeFileSync(path.join(folder, "reply"), JSON.stringify({ result: JSON.stringify({ items, trace: [] }) }));
    const text = batch.map((sentence) => sentence.text).join("\n\nThank you for reading this.\n\n");
    const reply = await fetch(`${BASE}/api/agent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, today, fresh: true }) });
    const got = await reply.json();
    assert.equal(got.engine, "qoder");
    for (const [i, sentence] of batch.entries()) {
      const cards = got.items.filter((item) => item.title === `Task ${i + 1}`);
      // The model gave one date, so a first date with no card of its own is not lost here.
      const given = { ...sentence, keeps: false, ahead: sentence.ahead && sentence.dates.length === 1 };
      wrong.push(...broken(given, cards, today));
    }
  }
  report(wrong);
});
