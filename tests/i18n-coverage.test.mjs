// Every English string the interface writes itself has a Chinese entry. The scripts are read as text: string literals,
// and the text and labels of the HTML in template literals. Text built around a value ("${n} open") is checked on the page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { translate } from "../web/i18n/index.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const FEATURES = readdirSync(new URL("../web/features", import.meta.url)).filter((f) => f.endsWith(".js")).map((f) => `web/features/${f}`);

// Names, key names and console messages.
const NOT_TEXT = new Set([
  "Anchor", "Mei Lin", "ML", "MiniMax-M4", "America/Los_Angeles",
  "Ctrl", "Ctrl K", "Meta+K", "Control+K", "Command", "Control", "Enter", "Shift", "Tab", "Escape", "ArrowDown", "ArrowUp", "PageUp", "PageDown",
  "Money review failed", "What-if explain failed", "Brief failed", "Explain failed", "Agent run failed", "Watch scan failed",
  // Parts of whole lines that the patterns translate: "You fly in 11 days", "December 2026".
  "You fly", "Departed", "January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December",
  // Only for a build without its log file.
  "When <code>qoder-log.json</code> is published next to this page, the prompt timeline appears here.",
]);

const HOLE = "\u0000";

/** The string literals and the template literals of a script, with a HOLE where a value goes. */
function literals(src) {
  const strings = [];
  const templates = [];
  const code = (at, end) => {
    let i = at;
    while (i < src.length && src[i] !== end) {
      const c = src[i];
      if (c === "/" && src[i + 1] === "/") i = src.indexOf("\n", i);
      else if (c === "/" && src[i + 1] === "*") i = src.indexOf("*/", i) + 2;
      else if (c === "/" && /[(,=:[!&|?{};\n]\s*$/.test(src.slice(Math.max(0, i - 20), i))) i = regex(i + 1);
      else if (c === '"' || c === "'") {
        let k = i + 1;
        while (src[k] !== c) k += src[k] === "\\" ? 2 : 1;
        strings.push(src.slice(i + 1, k).replace(/\\(.)/g, "$1"));
        i = k + 1;
      } else if (c === "`") i = template(i + 1);
      else if (c === "{") i = code(i + 1, "}");
      else i += 1;
    }
    return i + 1;
  };
  const regex = (at) => {
    let i = at;
    for (let set = false; set || src[i] !== "/"; i++) {
      if (src[i] === "\\") i += 1;
      else if (src[i] === "[") set = true;
      else if (src[i] === "]") set = false;
    }
    return i + 1;
  };
  const template = (at) => {
    let i = at;
    let html = "";
    while (src[i] !== "`") {
      if (src[i] === "$" && src[i + 1] === "{") {
        html += HOLE;
        i = code(i + 2, "}");
      } else {
        if (src[i] === "\\") i += 1;
        html += src[i];
        i += 1;
      }
    }
    templates.push(html);
    return i + 1;
  };
  code(0);
  return { strings, templates };
}

function htmlText(html) {
  if (!html.includes("<")) return [];
  const text = [...html.matchAll(/(?:^|>)([^<>]+)(?=<|$)/g)].map(([, t]) => t).filter((t) => !/=\s*"/.test(t));
  const labels = [...html.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/g)].map(([, t]) => t);
  return [...text, ...labels].filter((t) => !t.includes(HOLE));
}

test("i18n: every string the interface writes has a Chinese entry", () => {
  const missing = [];
  let checked = 0;
  const check = (file, texts) => {
    for (const text of new Set(texts.map((t) => t.replace(/\s+/g, " ").trim()))) {
      if (!/[A-Za-z]{2}/.test(text) || NOT_TEXT.has(text)) continue;
      checked += 1;
      if (translate(text) === text) missing.push(`${file}: ${text}`);
    }
  };
  for (const file of ["web/app.js", "web/palette.js", ...FEATURES]) {
    const { strings, templates } = literals(read(file));
    check(file, [...strings.filter((s) => /^[A-Z][a-z].*[a-z]/.test(s)), ...templates.flatMap(htmlText)]);
  }
  check("web/index.html", htmlText(read("web/index.html").replace(/<(script|style|head)[\s\S]*?<\/\1>/g, "")));
  assert.ok(checked > 400, `only ${checked} strings were found`);
  assert.deepEqual(missing, []);
});

test("i18n: lines built around a value are Chinese too", () => {
  for (const line of [
    "Showing the scan saved on Dec 4, 2026. Live scans need the local server.",
    "In 5 recorded Agent Inbox runs, MiniMax-M4 returned 18 deadlines. The rule engine checked every date before it reached the timeline.",
    "Recorded run · Qoder MiniMax-M4 · 31 s · Dec 8, 3:14 AM",
    "Found 1 deadline.",
    "Matched 2 of 3 deadlines to official rules.",
    "The rule engine corrected 1 date the model gave.",
    "Get a new I-20 travel signature before your trip: Dec 8.",
    "Spring tuition installment: $7,650",
    "Date in the email",
    "This date has passed. If the email means next year, it is 2028-02-01.",
    "This date has passed. If this is a monthly payment, the next one is 2027-03-01.",
    "This date has passed. If this is a weekly payment, the next one is 2027-02-08.",
    "This date has passed. If this is a biweekly deadline, the next one is 2027-02-12.",
    "This date has passed. If this is a quarterly payment, the next one is 2027-04-15.",
    "This date has passed.",
    "Check this date: the email gives no year, so it can also mean 2026-11-01.",
    "The email mentions this date. No request to you was found in that sentence, so read it yourself.",
    // The email's own wording in quotes stays as it was written.
    'Check this date: the email gives "4/15" and "10/15"; this is the earlier one.',
    'The email says this date replaces "4/15".',
    'The email also gives "4/1", "4/8" and "4/15"; check which applies.',
    "Your program ends May 14, 2027, so you'll file for OPT within the year.",
    // The buttons of the public site, where no model is connected.
    "Review",
    "Write",
    "Explain",
    "What it means for me",
  ]) {
    const zh = translate(line);
    assert.match(zh, /[㐀-鿿]/, line);
    assert.doesNotMatch(zh.replace(/MiniMax-M4|Qoder|I-20|OPT/g, ""), /[a-z]{2}/, `${line} -> ${zh}`);
  }
});
