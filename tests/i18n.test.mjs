import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { translate, templateOf, getLang, hasEntry } from "../web/i18n/index.js";
import { DICT } from "../web/i18n/zh.js";
import { answerOffline } from "../web/engine/ask-offline.js";
import { RULES } from "../web/data/rules.js";
import { DEMO_TODAY, PERSONA, DOCUMENTS, SAMPLES, SEED_ITEMS } from "../web/data/persona.js";
import { deriveDeadlines } from "../web/engine/rules-engine.js";
import { extractOffline, splitNotes, retraceForShown } from "../web/engine/extract.js";
import { OFFLINE_NOTE } from "../web/engine/agent.js";
import { TOPICS } from "./fixtures/card-topics.mjs";
import { NO_KEYWORD, SENTENCES, TRUE_RULE } from "./fixtures/fresh-topics.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const CJK = /[㐀-鿿]/;
const translated = (s) => translate(s) !== s && CJK.test(translate(s));

test("i18n: dates, counts and countdowns use Chinese patterns", () => {
  const cases = [
    ["in 4 days", "4 天后"],
    ["3 days ago", "3 天前"],
    ["today", "今天"],
    ["Dec 12", "12月12日"],
    ["Dec 12, 2026", "2026年12月12日"],
    ["December 2026", "2026年12月"],
    ["Tuesday, December 8", "12月8日 星期二"],
    ["Due Dec 12", "截止 12月12日"],
    ["Dec 12 · in 4 days", "12月12日 · 4 天后"],
    ["Due Feb 1 · in 55 days", "截止 2月1日 · 55 天后"],
    ["13 open", "13 项待办"],
    ["2 of 4", "2 / 4"],
    ["expires in 3 yr 3 mo", "还有 3 年 3 个月 到期"],
    ["Visa stamp expired 8 days ago", "签证已过期 8 天"],
    ["Last scan: 3:56 PM", "上次扫描：下午3:56"],
    ["4 checks passed, 2 to fix", "4 项通过，2 项待处理"],
    ["Good morning, Mei", "早上好，Mei"],
    ["Demo clock · Tue, Dec 8, 2026", "演示时钟 · 2026年12月8日 周二"],
    ["You fly in 11 days · 24-day trip to Taiwan", "11 天后出发 · 24 天台湾之行"],
  ];
  for (const [en, zh] of cases) assert.equal(translate(en), zh, en);
});

test("i18n: the note on an Inbox card is Chinese, and the email's words stay as written", () => {
  assert.equal(translate('Check this date: the email counts it as "within 30 days after the decision".'), "请核对日期：邮件中的写法是“within 30 days after the decision”。");
  assert.equal(translate('Check this date: "within 10 days" is counted from today, Dec 29.'), "请核对日期：“within 10 days”是从今天（12月29日）算起的。");
  assert.equal(translate('Check this date: "05/01/2027" can mean Jan 5, 2027 or May 1, 2027.'), "请核对日期：“05/01/2027”可以指2027年1月5日或2027年5月1日。");
  assert.ok(translated("Can't be saved without a date"));
});

test("i18n: whitespace around a string is kept and unknown text passes through", () => {
  assert.equal(translate("  Save  "), "  保存  ");
  assert.equal(translate("Some sentence the dictionary has never seen."), "Some sentence the dictionary has never seen.");
  assert.equal(translate("F-1"), "F-1");
});

test("i18n: official terms stay in English inside Chinese text", () => {
  for (const [en, terms] of [
    ["Get CPT authorized before your internship", ["CPT"]],
    ["OPT filing window opens", ["OPT"]],
    ["Report your new address to your DSO", ["DSO"]],
    ["Form 8843 + 1040-NR (tax year 2026)", ["Form 8843", "1040-NR"]],
  ]) {
    const zh = translate(en);
    for (const term of terms) assert.ok(zh.includes(term), `${en} -> ${zh} keeps ${term}`);
  }
});

test("i18n: template keys hold no raw dates, numbers or countries", () => {
  for (const key of Object.keys(DICT).filter((k) => /\{[dnc]\}/.test(k))) assert.equal(templateOf(key).key, key, key);
});

test("i18n: every nav label, group and description has an entry", () => {
  const src = read("web/app.js");
  const block = /const ROUTES = \[([\s\S]*?)\];/.exec(src)[1];
  const labels = [...block.matchAll(/\b(?:label|short|group|desc): "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(labels.length >= 25, `found ${labels.length} nav strings`);
  for (const label of new Set(labels)) assert.ok(translated(label), `nav: ${label}`);
});

test("i18n: every button label in the source has an entry", () => {
  const files = ["web/app.js", "web/index.html", ...readdirSync(new URL("../web/features", import.meta.url)).filter((f) => f.endsWith(".js")).map((f) => `web/features/${f}`)];
  const labels = new Set();
  for (const file of files) {
    for (const [, inner] of read(file).matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) {
      // Keep the literal text between tags and template expressions; drop code fragments.
      for (const piece of inner.split(/\$\{|\}|`|<[^>]*>/)) {
        const text = piece.replace(/\s+/g, " ").trim();
        if (/^[A-Z][A-Za-z0-9 '’.,:+()…-]*$/.test(text) && /[a-z]{2}/.test(text)) labels.add(text);
      }
      // Labels chosen inside an expression: ${open ? "Show less" : "Show more"}.
      for (const [, quoted] of inner.matchAll(/"([A-Z][A-Za-z '’.]+)"/g)) labels.add(quoted);
    }
  }
  for (const [, label] of read("web/palette.js").matchAll(/\blabel: "([^"]+)"/g)) labels.add(label);
  assert.ok(labels.size >= 30, `found ${labels.size} button labels`);
  const missing = [...labels].filter((l) => !translated(l));
  assert.deepEqual(missing, []);
});

test("i18n: every rule title and summary has a translation", () => {
  for (const rule of RULES) {
    assert.ok(translated(rule.title), `title: ${rule.id}`);
    assert.ok(translated(rule.summary), `summary: ${rule.id}`);
  }
});

test("i18n: seeded and derived timeline titles have translations", () => {
  const items = [...SEED_ITEMS, ...deriveDeadlines({ ...PERSONA, moveDate: "2026-12-02", plannedReturn: "2027-01-12" }, "2026-12-08")];
  for (const item of items) assert.ok(translated(item.title), item.title);
});

test("i18n: a card's explanation and steps read in Chinese", () => {
  const more = [
    "Submit your I-765 by January 20, 2027.", "Your TA hours start January 20, 2027.", "Extend your I-20 by January 20, 2027.", "The $4,000 scholarship award application is due January 20, 2027.",
  ];
  for (const text of [...TOPICS.map(([t]) => t), ...more]) {
    const [item] = extractOffline(text, { today: "2026-12-29" }).items;
    assert.ok(translated(item.why.replace(/ (?:Check this date|Counted) .*$| Check this date: .*$/, "")), item.why);
    for (const step of item.steps.filter((s) => !/ by \d{4}-/.test(s))) assert.ok(translated(step), step);
  }
});

test("i18n: explanations, steps, app-written titles and the trace of every sample and letter are Chinese", () => {
  const letters = [...SAMPLES.map((sample) => [sample.text, DEMO_TODAY]), ...[...SENTENCES, ...NO_KEYWORD, ...TRUE_RULE].map(([text]) => [text, "2026-12-29"])];
  const english = new Set();
  const check = (line) => translated(line) || english.add(line);
  for (const [text, today] of letters) {
    const { items, trace } = extractOffline(text, { today });
    trace.forEach(check);
    for (const item of items) {
      const { why, notes } = splitNotes(item.why);
      [why, ...notes].forEach(check);
      // "Complete Form I-9" and "Send your CPT letter by Jan 8" are the email's own task.
      item.steps.filter((step) => !text.includes(step) && !/ by \d{4}-/.test(step)).forEach(check);
      // A title that names the award or repeats the email's words stays as written.
      // "The locker must be emptied" becomes "Empty locker": its verb is the email's own, in another form.
      const ownWords = item.title.toLowerCase().split(" ").every((word, i) => text.toLowerCase().includes(word) || word === "due" || (i === 0 && text.toLowerCase().includes(word.replace(/y$/, "ied"))));
      if (!ownWords && !/ (?:scholarship (?:due|deadline)|finalist interviews)$/.test(item.title)) check(item.title);
    }
  }
  assert.deepEqual([...english], []);
  check(`Wrote 9 steps across 3 items and sorted them by date. ${OFFLINE_NOTE}`);
  assert.equal(translate("Classified 2 dated obligations and 1 with no known date: money 2, other 1."), "已将 2 项有日期和 1 项日期未知的义务分类：财务 2，其他 1。");
  assert.equal(translate('The email gives "January 11–29"; this is its last day.'), "邮件写的是“January 11–29”；这里显示的是最后一天。");
  assert.equal(retraceForShown(["", "Classified 1 dated obligation: other 1.", "", "", ""], [], "2026-12-29")[1], "No dated obligations to classify.");
  assert.ok(translated("No dated obligations to classify."));
});

test("i18n: a card title is translated only when the app wrote it", () => {
  assert.ok(hasEntry("Tuition payment due"));
  assert.ok(hasEntry("Get CPT authorized before your internship"));
  for (const title of ["Return the signed form", "Go to the office", "Due diligence form due"]) assert.ok(!hasEntry(title), title);
});

test("i18n: getLang falls back to English without storage", () => {
  assert.equal(getLang(), "en");
});

const TODAY = "2026-12-08";
const ITEMS = [...SEED_ITEMS, ...deriveDeadlines({ ...PERSONA, moveDate: "2026-12-02", plannedReturn: "2027-01-12" }, TODAY)];
const ask = (question) => answerOffline(question, { rules: RULES, items: ITEMS, documents: DOCUMENTS, today: TODAY, profile: PERSONA });

for (const [question, ruleId] of [
  ["我可以在校内工作25小时吗？", "on-campus-20"],
  ["签证过期了还能回国吗？", "visa-stamp"],
  ["我搬家了，需要报告地址吗？", "sevis-address"],
  ["没有收入也要报税吗？", "form-8843"],
  ["护照需要六个月有效期吗？", "passport-validity"],
  ["实习之前需要CPT吗？", "cpt-auth"],
]) {
  test(`ask offline (Chinese): "${question}" cites ${ruleId} first`, () => {
    const result = ask(question);
    assert.equal(result.citations[0], ruleId);
    assert.equal(result.engine, "offline");
  });
}

test("ask offline (Chinese): a 25-hour question gets the student's own number back", () => {
  assert.match(ask("我可以在校内工作25小时吗？").answer, /25 hours/);
});
