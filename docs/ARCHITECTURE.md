# Anchor — Architecture

Anchor is a buildless static site (`web/index.html` + ES modules) with an optional Node server
(`server/server.mjs`). The browser pipeline is identical in both modes; only *who* performs
Extract / Classify / Plan changes: the Qoder CLI on the server, or the deterministic extractor
in the browser. Grounding and every legal deadline computation are always local code.

## 1. The pipeline

```mermaid
flowchart TD
    IN["Input - pasted DSO email, offer letter, loan notice, scholarship page"] --> EX
    EX["Extract - dated obligations, amounts, actors"] --> CL
    CL["Classify - immigration / tax / money / scholarship / academic / employment"] --> GR
    GR["Ground - rules.js: 20 official rules, each with a primary source"] --> RS
    RS["Reason - rules-engine.js: federal date math, conflicts, risk"] --> PL
    PL["Plan - 2-3 concrete next steps per item"] --> TL["Timeline + Status Shield + .ics export"]

    subgraph LIVE["Engine A - live, npm start"]
        direction LR
        L1["agent.js: POST /api/agent"] --> L2["server.mjs: buildPrompt() with rule summaries"]
        L2 --> L3["spawn qodercli -p -> strict JSON"]
        L3 --> L4["parseModelJson -> normalizeItems -> crossCheckDates: re-ground ruleId, check every date"]
    end

    subgraph OFFLINE["Engine B - offline, static site"]
        direction LR
        O1["agent.js: runOffline()"] --> O2["extract.js: regex dates, keyword classify, matchRule()"]
        O2 --> O3["derivedItems(): +10d SEVIS, -30d CPT, +12mo signature"]
    end

    EX -. "model reads messy text" .-> L1
    EX -. "deterministic fallback" .-> O1
    GR -. "local source reattached in both" .-> L4
    RS -. "full math runs offline" .-> O3
    RS -. "dates cross-checked live" .-> L4
```

Both engines return the same item schema — `title, date, category, severity, ruleId?, source?,
why, steps[], amount?, evidence` — so `web/app.js` renders, persists (localStorage) and exports
`.ics` without knowing which engine answered.

## 2. One Agent Inbox run, with the server

```mermaid
sequenceDiagram
    autonumber
    actor U as Mei (demo)
    participant W as app.js
    participant A as engine/agent.js
    participant S as server/server.mjs
    participant Q as qodercli -p

    U->>W: paste text, click Run
    W->>A: runAgent(text, today)
    A->>S: GET /api/health
    S->>Q: probe, 30s cap, cached 5 min (browser waits at most 4s)
    Q-->>S: OK
    S-->>A: {engine}
    alt engine = qoder
        A->>S: POST /api/agent {text, today}
        S->>S: loadRules() -> buildPrompt()
        S->>Q: spawn qodercli -p ... -o json (85s cap)
        Q-->>S: items + trace as JSON
        S->>S: parseModelJson -> normalizeItems -> crossCheckDates
        S-->>A: 200 {engine, items, trace}
    else probe failed, POST error or timeout
        A->>A: extractOffline(text) - same schema
    end
    loop 5 steps: Extract, Classify, Ground, Reason, Plan
        A-->>W: onStep(status, detail)
    end
    W->>U: result cards, Add to timeline -> Status Shield
```

The browser animates the five trace steps while the request is in flight (`runLive()` in
`web/engine/agent.js`), then replaces each line with the engine's own trace text. When the live call fails, the
last step says why ("Live agent timed out, used offline extractor"). Offline mode produces its trace from the
extractor's real counts (`extractOffline()` in `web/engine/extract.js`). On the public static site, a built-in
sample replays its recorded run (`web/engine/replay.js`, 15 runs in `web/data/recorded-runs.js`) only when the
request body matches exactly; anything else runs offline.

## 3. The Federal Register watcher

- Route `GET /api/watch` → `getWatch()` in `server/server.mjs`: 10-minute cache, one fetch in flight at a time.
- Two keyless Federal Register queries, `"Optional Practical Training"` and `"F-1" student`, with
  `order=newest`, `per_page=5`, each with a 10 s `AbortSignal`.
- `Promise.allSettled`: one dead feed still yields results; if both fail it logs and returns `[]`
  (HTTP 200, not cached).
- `mapDocument()` scores each hit: base 10 plus weights for `duration of status` 24,
  `practical training` 20, `OPT` 18, `SEVIS` 16, `F-1` 14, `students` 6, clamped 0 to 100. Results are deduped by
  document number, sorted by relevance then date, and kept only at 40 or more, because the F-1 query also returns
  unrelated agency notices.
- The client starts from `WATCH_SEED` in `web/data/rules.js`: the Nov 16, 2026 court vacatur of the
  duration-of-status rule ("Appeal watch") and the Oct 8, 2026 OPT fee notice (a proposed rule). Every update is
  scored against the student's own profile (`web/engine/watch-score.js`).
- On the static site `/api/watch` does not exist, so `fetchWatch()` (`web/engine/agent.js`) serves the saved
  snapshot `web/data/watch-snapshot.json` (one Federal Register item, saved Dec 4, 2026), and each item carries
  the snapshot's date so the page says when it was saved. A fresh scan of the Federal Register needs the local
  server.

## 4. Rule library (20 rules)

| # | Rule id | Category | Severity | Primary source (status) |
| - | ------- | -------- | -------- | ----------------------- |
| 1 | `opt-window` | employment | critical | Study in the States (DHS) (verified) |
| 2 | `opt-30day-dso` | employment | critical | Study in the States (DHS) (verified) |
| 3 | `opt-unemployment` | employment | critical | 8 CFR 214.2(f)(10)(ii)(E) (verified) |
| 4 | `stem-opt` | employment | critical | Study in the States (DHS) (verified) |
| 5 | `grace-60` | immigration | critical | 8 CFR 214.2(f)(5) (check) |
| 6 | `sevis-address` | immigration | critical | 8 CFR 214.2(f)(17) (verified) |
| 7 | `i20-travel` | immigration | high | Study in the States (DHS) (check) |
| 8 | `full-time` | academic | critical | 8 CFR 214.2(f)(6) (verified) |
| 9 | `cpt-auth` | employment | critical | Study in the States (DHS) (verified) |
| 10 | `cpt-timing` | employment | high | Study in the States (DHS) (verified) |
| 11 | `unauthorized-work` | employment | critical | 8 CFR 214.1(e) (check) |
| 12 | `on-campus-20` | employment | critical | 8 CFR 214.2(f)(9)(i) (verified) |
| 13 | `form-8843` | tax | high | IRS Form 8843 (check) |
| 14 | `1040nr` | tax | high | IRS 1040-NR instructions (verified) |
| 15 | `fafsa` | money | medium | Federal Student Aid (check) |
| 16 | `h1b` | employment | high | USCIS bulletin (verified) |
| 17 | `passport-validity` | immigration | critical | ICE SEVP: Travel (verified) |
| 18 | `visa-stamp` | immigration | critical | ICE SEVP: Travel (verified) |
| 19 | `avr` | immigration | high | ICE SEVP: Travel (verified) |
| 20 | `five-month-absence` | immigration | high | ICE SEVP: Travel (verified) |

`verified` = rule text read on the official page; `check` = widely published, confirm with the DSO.
`deriveDeadlines()` uses 9 of these directly; the rest are grounded by matching in both engines.

## 5. Design decision: the model reads messy text, code does federal date math

Inputs are unstructured prose: emails that say "your flight is on December 19", offers with a bare
start date, statements with two amounts. Extraction, classification and step planning are language
tasks, so a model is the right tool. Deadlines are arithmetic with legal consequences, so a model is
the wrong tool.

- **Model (live engine):** `buildPrompt()` in `server/server.mjs` passes the rule id, title, category and
  summary, wraps the message as untrusted data, and demands strict JSON. The model proposes the obligation,
  category, steps, a `ruleId` and a date.
- **Code:** `web/engine/rules-engine.js` owns calendar math: UTC `addDays`/`addMonths` with month-end clamping,
  the −90/+60-day OPT window, +10-day SEVIS address, 12/6-month travel signature, −30-day CPT, OPT instead of CPT
  for a job that starts after the program ends, the 90-day unemployment clock and the tax dates (April 15, or
  June 15 for Form 8843 with no U.S. wages) in `deriveDeadlines()`, plus `statusShield()` and `riskOf()`, all pure
  and unit-tested.
- **Source integrity:** the model never supplies a citation. The server maps its `ruleId` back through the local
  library (`normalizeItems()`) and drops unknown ids; the offline `matchRule()` (`web/engine/extract.js`) picks
  from the same array.
- **Every live date is checked:** `crossCheckDates()` in `server/server.mjs` runs on every live Agent Inbox reply.
  An item is kept only if (1) its date matches the rule engine's reading of the same email (`extractOffline()`), or
  is corrected to it; (2) its rule is one `deriveDeadlines()` computes for the student's profile, in which case it
  takes the engine's date; or (3) its date is stated in the email, or allowed by its relative wording.
- **Relative wording:** `relativeDeadlines()` in `web/engine/relative-dates.js` reads "within 30 days", "by Friday" and
  "by the 15th", and the common Spanish, Vietnamese and Chinese forms, for the server and for the offline extractor. A
  missed deadline costs more than an extra card, so a time is left out only when the wording shows it isn't a deadline:
  it is the sender's own action ("we will reply within 3 days"), a past fact ("she was approved in 5 days"), a rate
  ("20 hours per week"), a length ("a 4-year program") or an age ("18 years old"). A date after the time allowed is
  still dropped.
- **Wrapped mail:** `unwrap()` in `web/engine/ai-tasks.js` joins a line break that only wraps a sentence, also in quoted
  (">") and quoted-printable mail. Blank lines, list items and table rows keep their break. The server, the offline
  extractor and the source quote read the same joined text.
- **Ranges and replaced dates:** a date that is too early costs nothing and one that is too late costs the deadline, so
  the later date needs proof in the sentence. "Apply January 11–29" is one card on the last day, because the reader acts
  within it. Any other range ("jury service from March 8 to March 12") shows its first day. "Extended from January 6 to
  January 20" gives January 20, and the card quotes the old date. A change that is only possible ("can be extended to
  October 15") keeps the first date, and the card quotes both. "Due Feb 12 - 20 points" is no range. The server holds the
  model's dates to the same reading.
- **Two duties stay two cards:** one date replaces another only when both belong to the same duty and the text tells the
  change as done. "Don't forget your rent on February 12. The party is March 5." is two cards. A change that the email
  calls wrong, takes back or gives to somebody else ("for law students") keeps the first date.
- **Validity and due columns:** "valid from June 1, 2027 to May 31, 2028" and a range under a "Due" heading show the last day.
- **Days that have passed:** a day of the last two months, written without a year, is never moved to next year. Its card
  says "This date has passed. If the email means next year, it is 2028-01-25." That also holds for "the next deadline is
  January 25", "the end of January" and "New Year's Day". A weekly, biweekly, monthly or quarterly payment names its next day instead.
  "Your appeal was due September 20" stays in the past, however long ago it was. A day counted a year from a passed one,
  such as the end of a travel signature, is not such a day.
- **Days a year ahead:** "January 30 of next year" is next year's. For "every January 10", "spring 2028" and a day that is
  three to six months behind, the card has the coming day, and its note names the one that passed.
- **Two to three months back:** the words decide. "Open enrollment ends November 15" is the coming day, and "please return
  the form by November 30" is the one that passed. Either way there is a card, and its note names the other day. "Your rent
  was due August 1" and "your bill due July 20 is now overdue" stay in the past at any distance.
- **Parts of a month:** "by early March" is March 5, "by mid-March" March 15 and "by late March" March 31, with a note that
  quotes the email. When the model dates "due the second Monday of March", the server can't check the day, so it keeps a day
  in that month and adds the same note.
- **"Within 30 days of this letter":** the time starts on the day that the letter gives for itself, or else today.
- **Two promises about every card:** `keepYear` and `nameEarlier` in `web/engine/extract.js` run last, in the browser and
  on the server's items, whatever rule chose the date. The first holds the line above. The second looks for an earlier
  date in the card's sentence, and adds "The email also gives "February 11";
  check which applies." unless a note names it already, or the words beside the two dates show two duties ("Part A is due
  February 16 and Part B is due March 2").
- **Days that ask nothing:** "Classes resume on April 5" and "We will email your results by February 12" get a
  card that says the email asks for nothing by then.
- **News with a date:** a sentence that is an announcement from its first word to its last (a concert, a holiday, a closed
  office, posted grades) is marked `mentioned` and listed under "Also mentioned" instead of as a card. The shapes are a
  closed list, and a request, an amount, a rule, an unknown sentence beside it or another sentence with the same day keeps
  it a deadline. The server marks the model's items with the same function.
- **"Check this date":** the card carries this note when the code had to assume something. A time counted from today says
  so, unless the email itself names today or this letter as the start. A numeric date that reads two ways ("05/01/2027")
  names both, unless another date in the letter or the weekday beside it settles the order. The note also shows when the
  email leaves open when the time starts or who must act. A time counted from an event with no known date ("30 days after
  the decision") gets a card with no date, last in the list, with the email's own words; the live agent's answer gets
  that card from the same code (`withUndated()` in `web/engine/agent.js`). Anchor can still miss a deadline, and the
  results say so.
- **What a card says:** `classifySentence()` in `web/engine/extract.js` picks a category only from words in the sentence,
  after it takes out phrases that mean something else ("office hours", "drop off", "opt out"). With no such word the card
  has no category: the app shows "Other" and Medium, a neutral explanation and no official rule. The full-time and
  the 20-hour rule need evidence in the same clause (units and a class, hours and work), so "two units of blood" gets
  neither. A transcript or an exam gets a general academic explanation.
- **What happens to the rest:** anything else is dropped and counted. `bestMatch()` picks the engine date that fits
  the item's title (a window-opening item never takes the closing date), and `redate()` records "Rule engine set the
  date to … (model said …)" in the item. The same pass removes dollar figures the email never states and replaces CPT
  advice with the OPT item when the job starts after graduation.
- **Why:** a fabricated citation or an off-by-one legal date is catastrophic and unauditable; code is
  testable (379 tests), reproducible offline, and identical on the static link, so the demo cannot
  give a different answer because the venue Wi-Fi died.

## 6. Testing

`npm test` runs `node --test tests/*.test.mjs`: 16 files, 379 tests, all passing, exit code 0.

| File | Tests | Covers |
| ---- | ----- | ------ |
| `tests/rules-engine.test.mjs` | 15 | OPT window, SEVIS address +10, travel signature, CPT, 20-hour limit, month-end clamp, Status Shield; the demo profile has no internship until the offer email arrives |
| `tests/extract.test.mjs` | 100 | The offline extractor on the built-in samples, plus relative deadlines ("two weeks before you leave", "within 60 days of your program end") specific titles (CPT, OPT/I-765, tuition), the same wording table as the server tests, wrapped mail, ranges, replaced dates, whole letters, what each card explains, and the time a long text takes |
| `tests/inbox-email.test.mjs` | 27 | Pasted emails: stated deadlines, titles from the email, dedupe, injection filter |
| `tests/provenance.test.mjs` | 12 | Source quotes: which email sentence each card came from |
| `tests/date-guarantees.test.mjs` | 2 | 7,000 sentences built from templates and read on days all over the year, in the browser and through the server: no card hides an earlier date, and no day that has just passed turns into next year's |
| `tests/server.test.mjs` | 65 | The server gateway against a fake Qoder CLI: cache, fallback, busy limits, Origin and Host checks, date checks, and every row of `tests/fixtures/deadline-wording.mjs` (how letters word a deadline, and what must happen to it) |
| `tests/ai-tasks.test.mjs` | 18 | Answer checks for the brief, policy explanation, DSO email polish and What-if |
| `tests/money-review.test.mjs` | 12 | Money plan checks |
| `tests/ask.test.mjs` | 22 | Ask Anchor answers and citations |
| `tests/documents.test.mjs` | 28 | My Documents |
| `tests/travel.test.mjs` | 21 | Travel check |
| `tests/calendar.test.mjs` | 12 | Calendar month view and grouping |
| `tests/recorded-runs.test.mjs` | 13 | Replay of the recorded live runs on the static site, and undated cards beside a live answer |
| `tests/i18n.test.mjs` | 20 | The Chinese interface |
| `tests/i18n-coverage.test.mjs` | 2 | Every line the code passes to the translator has a Chinese version |
| `tests/card-consistency.test.mjs` | 10 | A card's title, text and trace agree for every sample, and a rule badge appears only where the rule applies |

## 7. Demo-readiness review: where each item stands

A Qoder CLI review on Dec 4 listed ten demo risks. This is where each one stands in the current code.

| # | Risk found on Dec 4 | Status today |
| - | ------------------- | ------------ |
| 1 | Cold start: the first run after `npm start` can show "Offline agent" while the first probe runs | Partly open. The browser waits at most 4 s for `/api/health` and caches the answer for 60 s; the server's first probe can take up to 30 s |
| 2 | The client only POSTs when the health check says `qoder` | Still the design. After a CLI failure the server probes again in 30 s instead of waiting the full 5 minutes, and the browser re-asks after its 60 s cache |
| 3 | A live failure silently switched to the offline extractor | Fixed. The last trace step says why ("Live agent timed out, used offline extractor") |
| 4 | Up to about 90 s of waiting if `qodercli` hangs | Still bounded, not shorter: the server stops the CLI at 85 s and the browser gives the whole run 95 s, keeping 5 s for the offline answer |
| 5 | Live dates came from the model without a rule-engine check | Fixed. `crossCheckDates()` checks every live date (section 5) |
| 6 | `npm test` exited 1 | Fixed. `npm test` exits 0 with 379 passing tests |
| 7 | `qodercli` floats at `^1.1.106` and the CLI output parser is heuristic | Open. The parser is covered by the server tests against a fake Qoder CLI |
| 8 | On the static link the watcher returned `[]` | Fixed. The static site serves the saved Federal Register snapshot (section 3) |
| 9 | The server bound every interface | Fixed. `server.listen(PORT, "127.0.0.1")`, and POST requests must come from the app itself (Origin and Host checks) |
| 10 | Without `today` in the request, the server used the UTC date | Fixed. The server falls back to the local date (`localISODate()`) |
