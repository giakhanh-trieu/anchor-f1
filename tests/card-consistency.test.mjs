// One card, one story: the title, date, explanation, steps, source badge and trace of every result agree.
import test from "node:test";
import assert from "node:assert/strict";

import { RECORDED_RUNS } from "../web/data/recorded-runs.js";
import { RULE_BY_ID } from "../web/data/rules.js";
import { DEMO_TODAY, DOCUMENTS, PERSONA, SAMPLES, SEED_ITEMS } from "../web/data/persona.js";
import { documentItems } from "../web/engine/documents.js";
import { SET_DATE_NOTE, checkedTrace, extractOffline, resultStatus, retraceForShown, shownItem, uniqueShown } from "../web/engine/extract.js";
import { deriveDeadlines, riskOf } from "../web/engine/rules-engine.js";
import { KEYWORD_ELSEWHERE, OWN_TITLES } from "./fixtures/other-senses.mjs";

const TODAY = DEMO_TODAY;
const PROFILE = {
  ...PERSONA,
  moveDate: "2026-12-02",
  programEnd: DOCUMENTS.i20.programEnd,
  i20TravelSigned: DOCUMENTS.i20.travelSigned,
  plannedTrip: DOCUMENTS.trip.depart,
  plannedReturn: DOCUMENTS.trip.return,
};
const TIMELINE = [...SEED_ITEMS, ...deriveDeadlines(PROFILE, TODAY), ...documentItems(structuredClone(DOCUMENTS), TODAY)];
const INBOX_RUNS = Object.values(RECORDED_RUNS).filter((run) => run.path === "api/agent");
const NOTHING_TO_DO = /\b(?:already covers?|not needed|no longer needed|no (?:new \w+|action) (?:is )?(?:needed|required)|nothing to do|don't need|do not need)\b/i;

/* ---------- a date the rule engine corrected ---------- */

test("every sample: no card or trace line says that nothing is needed beside a card that asks for action", () => {
  const views = [
    ...INBOX_RUNS.map((run) => {
      const found = uniqueShown(run.response.items, TIMELINE);
      return [run.label, found, checkedTrace(run.response.trace, found, TIMELINE, TODAY)];
    }),
    ...SAMPLES.map((sample) => {
      const { items, trace } = extractOffline(sample.text, { today: TODAY });
      const found = uniqueShown(items, TIMELINE);
      return [`${sample.label}, read in the browser`, found, retraceForShown(trace, found.map((item) => shownItem(item, TIMELINE)), TODAY)];
    }),
  ];
  assert.equal(views.length, 2 * SAMPLES.length);
  for (const [label, found, trace] of views) {
    const cards = found.map((item) => shownItem(item, TIMELINE));
    assert.ok(cards.some((card) => ["critical", "high", "medium"].includes(riskOf(card, TODAY))), label);
    for (const text of [...cards.flatMap((card) => [card.title, card.why, ...card.steps]), ...trace]) assert.doesNotMatch(text, NOTHING_TO_DO, label);
  }
});

test("a date the rule engine corrected is explained in the rule engine's words, on the card and in the trace", () => {
  const run = INBOX_RUNS.find((entry) => entry.response.items.some((item) => SET_DATE_NOTE.test(item.why)));
  const moved = run.response.items.find((item) => SET_DATE_NOTE.test(item.why));
  assert.match(moved.why, NOTHING_TO_DO, "the stored answer still argues for the model's own date");

  const card = shownItem(moved, TIMELINE);
  const entry = TIMELINE.find((item) => item.id === "rule-travel-sig");
  assert.deepEqual([card.title, card.why, card.steps, card.date], [entry.title, entry.why, entry.steps, entry.date]);

  const trace = checkedTrace(run.response.trace, run.response.items, TIMELINE, TODAY);
  assert.equal(trace.length, 5);
  assert.deepEqual(trace.slice(0, 3), run.response.trace.slice(0, 3));
  assert.match(trace[3], /^The rule engine corrected 1 date the model gave\. Get a new I-20 travel signature before your trip: 2026-12-08\. /);
  assert.ok(trace[3].includes(entry.why));
  assert.match(trace[4], /^Wrote \d+ steps across \d+ items and sorted them by date\.$/);
});

test("a corrected trace keeps the note on rejected items, and a trace with no corrected date stays as the model wrote it", () => {
  const moved = { title: "Report your move", date: "2026-12-12", ruleId: "sevis-address", why: "x Rule engine set the date to 2026-12-12 (model said 2026-12-30).", steps: ["a"] };
  const note = "Rule engine rejected 2 items whose dates are neither in the email nor computed by the rule engine.";
  const lines = ["a", "b", "c", `Reason: fine. ${note}`, "Plan: later."];
  const out = checkedTrace(lines, [moved], [], TODAY);
  assert.ok(out[3].endsWith(note), out[3]);
  assert.doesNotMatch(out[3], /model said|Reason: fine/);
  assert.equal(checkedTrace(lines, [{ ...moved, why: "x" }], [], TODAY), lines);
});

test("a card the rule engine wrote in place of the model's carries the rule's risk, like the same window on the timeline", () => {
  const run = INBOX_RUNS.find((entry) => entry.label === "Internship offer email");
  const cards = uniqueShown(run.response.items, TIMELINE).map((item) => shownItem(item, TIMELINE));
  const sameDay = cards.filter((card) => card.date === "2027-02-13");
  assert.equal(sameDay.length, 2);
  assert.deepEqual(sameDay.map((card) => riskOf(card, TODAY)), ["critical", "critical"]);
});

/* ---------- the browser's trace counts the cards ---------- */

test("every sample and letter: the trace of a browser run counts what its cards show", () => {
  const letters = [
    ...SAMPLES.map((sample) => sample.text),
    "We are missing your proof of health insurance. Please upload it to the student portal within 10 days.",
    "Pay your tuition balance by January 12, 2027.\nReturn the signed housing form within 10 days.\nAppeal within 30 days after the decision.\nReport your new address to your DSO within 10 days of moving.",
    "Thank you for your visit.",
  ];
  for (const text of letters) {
    const { items, trace } = extractOffline(text, { today: TODAY });
    const number = (pattern, line) => Number(pattern.exec(line)?.[1] ?? 0);
    assert.match(trace[0], new RegExp(`^Found ${items.length} deadlines?\\.$`), text);
    assert.equal(number(/^Matched (\d+) of/, trace[2]), items.filter((item) => item.ruleId).length, trace[2]);
    assert.equal(number(/ of (\d+) deadlines? to official rules\.$/, trace[2]), items.length, trace[2]);
    assert.equal(number(/^Derived (\d+) /, trace[3]), items.filter((item) => item.date && !item.stated).length, trace[3]);
    assert.equal(number(/flagged (\d+) critical/, trace[3]), items.filter((item) => item.date && riskOf(item, TODAY) === "critical").length, trace[3]);
    assert.equal(number(/^Wrote (\d+) /, trace[4]), items.reduce((n, item) => n + item.steps.length, 0), trace[4]);
  }
});

/* ---------- a source badge only on the rule the sentence is about ---------- */

test("a rule keyword in another sense cites no rule", () => {
  for (const text of KEYWORD_ELSEWHERE) {
    const { items } = extractOffline(text, { today: "2026-12-29" });
    assert.ok(items.length, text);
    for (const item of items) {
      assert.equal(item.ruleId, undefined, `${text} -> ${item.ruleId}`);
      assert.doesNotMatch(`${item.title} ${item.why} ${item.steps.join(" ")}`, /full[- ]time|backup course|\bI-20\b|SEVIS|\bCPT (?:app|auth)|\bOPT deadline/i, text);
    }
  }
});

test("enrolling in classes still cites the full-time rule", () => {
  for (const text of [
    "Enroll in at least 12 units by January 20, 2027.",
    "Your enrollment period for spring classes ends January 20, 2027.",
    "Complete your spring enrollment by January 20, 2027.",
    "You must be enrolled full time by January 20, 2027.",
    "Keep your enrollment in 12 or more units through January 20, 2027.",
  ]) {
    assert.ok(extractOffline(text, { today: "2026-12-29" }).items.some((item) => item.ruleId === "full-time"), text);
  }
});

test("one deadline, one rule: the tax filing has the same source on the timeline and in the Inbox", () => {
  const filing = TIMELINE.find((item) => item.id === "rule-8843");
  assert.equal(filing.source, RULE_BY_ID["1040nr"].source);
  for (const items of [extractOffline(SAMPLES.find((s) => s.id === "tax").text, { today: TODAY }).items, INBOX_RUNS.find((run) => run.label === "Tax season email").response.items]) {
    const found = items.find((item) => item.date === "2027-04-15");
    assert.equal(resultStatus(found, 0, TIMELINE), "on-timeline");
    const card = shownItem(found, TIMELINE);
    assert.deepEqual([card.ruleId, card.source.status, card.source.url], ["1040nr", filing.source.status, filing.source.url]);
  }
});

/* ---------- titles ---------- */

test("a title names what the sentence is about, in the sentence's own words", () => {
  for (const [text, title] of OWN_TITLES) {
    const [item] = extractOffline(text, { today: "2026-12-29" }).items;
    assert.equal(item.title, title, text);
  }
});

test("a card with no known date says the phrase once: the event in the title, the count in the note", () => {
  const [item] = extractOffline("Respond within 30 days after the decision by writing to the Dean of Students.", { today: "2026-12-29" }).items;
  assert.equal(item.date, null);
  assert.match(item.title, /^Due after the decision/);
  const card = `${item.title} ${item.why} ${item.steps.join(" ")}`;
  assert.equal(card.split("30 days").length - 1, 1, card);
});
