# Changelog

The version judged at the Berkeley AI Builders Hackathon (Dec 4, 2026) is tagged
[`hackathon-final`](https://github.com/giakhanh-trieu/anchor-f1/tree/hackathon-final). Everything below was added after
Anchor was named a top-10 finalist; the finalist email allowed improvements, bug fixes and polish before the final review.
The core loop is the same one: paste text, the agent turns it into rule-grounded deadlines, the timeline and
Status Shield keep the student in status. The new pages plug into the same rule library and rule engine.

## Scope: what was built at the hackathon vs after

Taken from git: the tag `hackathon-final` (commit e84b4c6, Dec 4, 2026, 8:15 PM Pacific) against the current code
(`git diff --stat hackathon-final..HEAD -- web server tests`).

**Built at the hackathon (in the tag, Dec 4):**

- The core loop: paste text, Qoder extracts on the local server (or the offline extractor in the browser), the rule
  engine checks the dates, and one click puts the plan on the timeline and the Status Shield. The same five steps
  (Extract, Classify, Ground, Reason, Plan) are shown today.
- Six pages: Today, Agent Inbox, What-if, Money, Watcher and How it's built. Also the command palette, the print
  view and the .ics calendar export.
- A library of 14 official rules and the rule engine's date math (OPT window, 10-day address rule, travel signature,
  CPT, 20-hour limit, unemployment clock, tax dates).
- The server with three routes (`/api/health`, `/api/agent`, `/api/watch`), bound to 127.0.0.1, and a first date
  check: a model item took the rule engine's date when the offline reading of the same email found the same rule.
- The Federal Register watcher with a saved snapshot for the static site, the Qoder Automation (its Dec 4 brief is
  in the tag) and 13 tests.

**Added for the finalist round (Dec 7-8, 43 commits after the tag):**

- Four pages: My Documents, Travel check and Ask Anchor (built by Qoder agents) and Calendar (built outside Qoder).
  That makes 10 pages.
- Six more features that call MiniMax-M4 through the Qoder CLI (Ask Anchor, Money plan, morning brief, "What it
  means for me", DSO email polish, What-if explanation), all through one gateway, each with an answer check and an
  offline answer. Only Agent Inbox called the model at the hackathon.
- Six more rules (20 today): `cpt-timing`, `unauthorized-work` and four ICE travel rules.
- A much stricter date check on live Agent Inbox replies: every date must match the rule engine's reading of the
  email, take the rule engine's date for the student's profile, or be a date the email states (or allows, like
  "within 30 days"). Anything else is dropped. Dollar figures the email never states are removed, and CPT advice for
  a job after graduation becomes OPT.
- 17 recorded live runs replayed on the public site, source quotes on Inbox cards, the Chinese interface, the light
  design, the demo clock, and 205 more tests (235 today).
- In total: 53 files changed in `web`, `server` and `tests`, 15,969 lines added and 507 removed. 1,594 of the added
  lines are the recorded runs, and the demo video file also sits in `web`.

**What stayed the same:** the core loop and the rule engine are the ones built at the hackathon. They live in the same
files (`web/engine/extract.js`, `web/engine/rules-engine.js`, `web/engine/agent.js`, `server/server.mjs`,
`web/data/rules.js`) and were extended, not replaced: 1,431 lines added and 119 removed across those five files. The
rule engine itself changed by 51 lines added and 14 removed: rule fixes (a job that starts after graduation needs
OPT, not CPT; Form 8843 alone is due June 15 with no U.S. wages; an earlier date to ask for a travel signature; risks
compound in the Status Shield) and one new helper for the What-if trip warning.

## Finalist round (Dec 7-8, 2026)

### Built by Qoder agents (Qoder desktop, Qoder's Cantus model at high effort)

Four Qoder agent tasks ran in parallel in the Anchor workspace. Each wrote its plan and acceptance criteria to
`.qoder/specs/` before writing code, and each owned its own files through a plug-in slot per feature. The prompts
are in `docs/qoder-prompts/07` to `10`.

- **My Documents** (`web/features/docs.js`, `web/engine/documents.js`): passport, visa stamp, I-20, I-94 and EAD
  as ID-style cards with countdowns, plain-English meaning, the official source, inline editing, and deadlines that
  flow into Today and the Status Shield.
- **Travel check** (`web/features/travel.js`, `web/engine/travel.js`): a trip in, a go / no-go verdict out. Checks
  the six-month passport rule (with the U.S. six-month exemption list), the visa stamp versus automatic visa revalidation, the I-20
  travel signature, the five-month absence limit, the program end date and the I-94. Gives a dated fix plan and drafts
  the email to the DSO.
- **Ask Anchor** (`web/features/ask.js`, `web/engine/ask-offline.js`, `/api/ask`): questions in plain words, answers
  only from the rule library and the student's own dates, a citation on every answer. Live answers come from the
  Qoder CLI; the public site and any failure use an offline retrieval engine with the same output.
- **Polish pass**: 15 issues from an independent UI review fixed (progress bars over text, results below the fold,
  toasts under the command chip, skip link, contrast, tap targets), grouped navigation for the pages (nine then, ten with the Calendar), a phone
  "More" sheet and a demo-clock line.

### After the Qoder credits ran out

The 3,500 Qoder credits (300 plan + 3,200 add-on) were used up at about 3:50 PM on Dec 7, partway through the
polish task's final check. The rest was finished outside Qoder. Two prompts in `docs/qoder-prompts/` were written
for Qoder but did not run there: `11-chinese.md` (the Chinese interface) and `12-release-review.md` (the review
behind the fixes below). That work was done outside Qoder.

- **Review fixes** from an independent code and UI review: honest "Offline engine" status when live AI is
  unavailable (no raw error text), one due date per task across pages, no duplicate items when a fix plan is added,
  a Status Shield where risks compound instead of dropping to zero, automatic-revalidation limits (unexpired I-94,
  excluded nationalities), the timeline follows edited documents, and the public site no longer calls a server it
  does not have.
- **中文 / English toggle** for the whole interface. Official terms (F-1, OPT, I-20, SEVIS, DSO...) stay in
  English, and model answers are not machine-translated.
- **Four ICE travel rules** added to the library (18 rules at the time; 20 today), each quoted from https://www.ice.gov/sevis/travel.
- **Demo clock**: the fictional story is pinned to Tue, Dec 8, 2026, so judges see the same situation whenever they
  open the app (`?clock=live` uses the real date).

- **Calmer interface** after a design review: a light paper look by default (dark mode stays one click away),
  plain page titles that match the sidebar, status shown as colored text instead of badges, one timeline list
  instead of separate boxes, no gradients or glows, and wording made consistent across pages.
- **Calendar page**: every deadline on a month view, a day panel with the reason and official source, the next
  30 days, and one-click **Add to Google Calendar** for any deadline (no sign-in), plus **Add all** as a file.
- **Email your DSO** from Today: the most urgent task opens Travel check's drafted email to the advisor.
- **Plain-English terms**: the first DSO, I-20, OPT, SEVIS, D/S, EAD or AIT on a page explains itself on hover.
- **Fixes**: the Status Shield's listed deductions now add up to the score, "Overdue" is readable in the light
  theme, and the countdown colors match the status labels.

### Tests

13 at the hackathon, 100 after this round, all passing (`npm test`).

### Live AI on MiniMax-M4 (Dec 7)

- Every live Qoder call (Agent Inbox, Ask Anchor, health check) now names its model: MiniMax-M4, the model this Qoder account serves. Ask Anchor shows "Qoder · MiniMax-M4" on live answers.
- Fixed: a short "you moved on December 2" email made the rule engine treat the move date as the deadline. It now derives Dec 12 from the 10-day rule; regression test added.
- Done outside Qoder: the Qoder add-on credits were used up, so this change was made outside the Qoder app. The live answers themselves come from Qoder.
- New: **Money plan** on the Money page. "Review with Qoder" sends the open bills, loan and scholarships to MiniMax-M4, which ranks what to do first. Code checks the reply: every action must point at a real item, every dollar figure must be an item amount or a sum of them, and an action that contradicts an item's status (for example reading "Autopay off" as on) is replaced with the rule-based action. The public link uses the same planner offline.
- New: **one Qoder gateway** for every model call, with a per-task reasoning effort (`--reasoning-effort`) and output cap (`--max-output-tokens`), a 15-minute cache for identical requests, and live counters on "How it's built".
- New AI features on MiniMax-M4, each with a validator and an offline answer: the Watcher's morning brief, "What it means for me" on each policy update, "Polish with Qoder" for the DSO email (dates, names, ID numbers, status terms and [placeholders] must survive or the polish is rejected), and "Explain with Qoder" on What-if. 115 tests at this point.

### Review fixes (Dec 7, after the Qoder credits ran out; done outside Qoder)

Three rounds of independent review (a harsh "Qoder CTO" grading plus code reviews) found real problems. All are fixed, each with a regression test (151 tests now, 15 of them for the server gateway against a fake Qoder CLI):

- **Wrong CPT advice fixed.** Mei's internship starts May 26, 2027, after her program ends May 14. CPT only covers work during the program, so the rule engine, the email extractor and the live agent check now say "file for OPT, not CPT". New rule `cpt-timing`, quoted from Study in the States (DHS).
- **New rule `unauthorized-work`** (8 CFR 214.1(e)): self-employment and freelance questions ("Can I sell my art on Etsy?") now get a sourced answer instead of "no rule found".
- **Live AI stays on after one bad reply.** Only a real CLI failure switches features offline; a reply that fails to parse or fails the checks falls back for that request only.
- **Only checked replies are cached**, and every "again" button asks the model for a new answer.
- **Ask Anchor** rejects any date or amount that isn't in the student's data or the cited rules' own text, and is told never to compute a new date.
- **Agent Inbox** drops dollar figures the email never states.
- **Money plan** can no longer read "Autopay off" as "autopay will pay it".
- **Email polish** must keep names, places and ID numbers as well as dates, amounts and status terms.
- **Watcher** "match for you" scores now come from the student's profile (program end, trip, major, work hours), and the two seeded updates are labeled as curated.
- **Server hardening:** at most two calls per feature and four in total, requests only from the app itself (Origin, Host and JSON checks).
- **Round 3:**
  - The rule engine's cross-check can no longer move a correct deadline into the past. For example, a "valid for 24 months" travel signature now keeps its 2027 date.
  - An email with no date gets no invented deadline.
  - Instruction-like text such as "SYSTEM OVERRIDE" or "ignore previous instructions" is dropped before the offline extractor reads any date.
  - What-if gets dates with years and is rejected if it calls a later date "earlier".
  - "What it means for me" is told the real OPT filing window. It is rejected if it says to file after graduation, or treats a proposed rule as in effect.
  - The Watcher's OPT-fee item now says what the Federal Register says: a proposed rule with $70,000 for initial OPT and $30,000 for any later OPT, not in effect.
  - A Money summary that came from the rule engine is labeled that way.
  - Paid or submitted items leave the plan.
  - Ask's offline fallback never claims high confidence.
  - Two citations now point to the exact regulation: 8 CFR 214.2(f)(10)(ii)(E) and (f)(17).
- **Round 3 follow-up:**
  - A slow request (timeout) no longer switches live AI off, and a real outage is re-checked after 30 s.
  - Agent Inbox runs at low effort to keep live runs short. The five recorded Inbox runs on Dec 8 took 17 to 81 s
    (`ms` in `web/data/recorded-runs.js`).
  - Each Inbox card shows one date and its matching explanation, sorted by date.
  - Ask may use dates the rule library computes from the student's own dates (like a signature expiring 12 months after signing). It also knows Taiwan's passport exemption and that visas there come from AIT.
  - Emails with relative dates ("within 30 days", "yesterday") keep their deadlines.
  - The offline extractor drops past dates and no longer tells the student to send an offer "for CPT review".
  - The morning brief can't invent a legal status like "on appeal".
  - The expired visa reads "expired on" in the DSO email.
- **Watcher check fix (found while recording the demo):** a correct live answer that quoted her OPT filing window
  (Feb 13 to Jul 13, 2027) was rejected because the window dates were not on the allowed list. The window's two
  dates are now allowed, the prompt gives the model her actual window, and it is told never to suggest filing
  after graduation. New regression test from the real rejected reply.
- **New demo video (3:35):** a short problem scene (five systems, why it matters) and three live MiniMax-M4 runs
  recorded Dec 7, with the wait sped up and labeled.
- **Final cut, no repeats (Dec 8):** the video is now 1:46 and no clip or claim appears twice. After the cold open,
  one line says what Anchor is and promises the live catch; Mei's story becomes three tagged problems, each followed by
  Anchor's answer; the job-offer problem is a new animated scene; the live Qoder run pays off the promise. Every
  section change has a soft whoosh, and the advisor-email shot has a slow push-in so no shot sits still.
- **Two-minute final cut (Dec 8):** the demo video is now 1:50. It opens with an animated cold open (15 deadlines, 5
  systems, 1 red immigration card), says what Anchor is over real app footage by 0:10, then tells Mei's story and
  walks through the app, the live Qoder runs and how Qoder built it. Sections cross-fade, the "Live on Qoder" labels
  fade in, and captions now actually appear: the earlier cuts built them but never showed them, because a
  single-frame caption image dropped out after its first frame.
- **Final review fixes (independent code and UI reviews, Dec 7 night):**
  - Ask Anchor (offline) answered "How many hours can I work during winter break?" with the travel verdict. Work questions now get the work-hours rule.
  - Agent Inbox's step and item counts now come from the same list the result cards show.
  - The public build says "Ran offline in your browser." instead of "Live agent unavailable".
  - Ask keeps its sample questions visible after an answer.
  - How it's built hides the empty live-stats columns on the public build.
  - Answer checks: an early date such as "after Feb 13" is no longer rejected, and filing after graduation is caught in more phrasings.
  - "I-20" is no longer read as the 20th.
  - "Do nothing about the $412" on an autopay-off loan is caught.
- **Smoother demo video:** recorded at about 29 frames per second (was about 5), with an on-screen cursor, a slightly faster voice, and a title card instead of a black first frame.
- **Demo video, final cut:** recorded at 1920x1200 (the page drawn at full resolution, not upscaled), smooth camera push-ins drawn by the browser instead of a pixel-stepping zoom filter, a problem card that builds as the narration names each system, Siri narration, and fresh live Qoder runs for Agent Inbox, Money and Watcher.

### Judge-panel fixes and recorded live runs (Dec 8, outside Qoder)

A mock judging panel (product, engineering and video reviewers, each scoring the five rubric rows) tried real emails and
probed the code. What it found, and what changed:

- **Every model date is checked.** The live agent's items must match the rule engine's reading of the email, take the
  rule engine's date for the student's profile, or carry a date the email itself states (or allows, like "within 30
  days"). Anything else is dropped and counted on the How it's built page.
- **Pasted emails read correctly.** "Last day to drop a class: January 30" and "Since your I-20 expires soon, request
  an extension by February 1" now produce deadlines. Words like "assistant" or "disregard" no longer trip the
  injection filter, cards are deduplicated, titles come from the email's own sentence, and the critical count matches
  the cards shown.
- **Recorded live runs on the public site.** GitHub Pages has no server, so the built-in samples (5 Inbox emails, 5
  Ask questions, the Money review, the Watcher brief and explanations, the DSO email polish) replay 17 real
  MiniMax-M4 runs recorded on Dec 8 through the Qoder CLI. Each is labeled "Recorded live run" with its real
  duration and date, and replays only for the exact same request. Anything typed runs offline in the browser.
- **Show the source.** Each Inbox result quotes the email sentence it came from, with the date highlighted. Travel
  check rows link their official source.
- **Clearer numbers.** Today and Money show money owed in 30 days apart from scholarships she could win. Passport
  renewal reminders at 12, 9 and 6 months. What-if warns when a trip returns after the program ends.
- **Rule fixes.** Form 8843 is due June 15 when the student had no U.S. wages. Ask points off-topic questions (driver's
  license, SSN, health insurance) to the right office. My Documents and Travel check agree on the travel signature.
- **Demo banner** on every page, with a Reset demo button.

Tests: 215, all passing.

Video (Dec 8, after the judge panel): 1:50. It opens on the calendar instead of reusing a later shot, the countdown
stops at the app's 4 days, the live Qoder run starts on the agent's five steps, chips fade out instead of covering the
screen, transitions dip through dark, the music sits under the voice instead of under the noise floor, and the Qoder
section is drawn from the real Qoder sidebar, a real spec file and the real test run (215 tests).


### Demo video rebuilt and last review fixes (Dec 8, outside Qoder)

- New demo video structure: the problem in the first 8 seconds, the product right after, then one end-to-end story (the internship email read live by Qoder MiniMax-M4, checked by the rule engine, added to the plan), a short tour, the "AI reads, code checks" idea as a diagram, how Qoder built it, and the close. App footage is recorded at 2560x1600 and shown in one browser-window frame, with captions in their own strip.
- Agent Inbox: a quote that doesn't state the card's date is labeled "Based on the email" instead of "From the email". The server's amount guard no longer writes a note into the card text.
- The six-month passport exemption is called "the U.S. six-month exemption list" (it is not an ICE list).
- How it's built: the morning-brief entry now says what the brief did (it flagged that Dec 12 is a Saturday), instead of saying it moved the deadline.
- Money: the "You owe" breakdown reads "loan: $412" instead of "loan ($412)".
- README: an architecture diagram of the AI-reads, code-checks loop.
- Rule engine: a model date that equals one of the rule's own dates is kept, filler words no longer decide which rule date a card gets, and a card about a window opening can never take the closing date (the internship card "File Form I-765 … on the earliest day of the window" had been moved from Feb 13 to Jul 13). New server test; the internship sample was re-recorded live on Qoder.
- Watcher: the in-browser explanation now says whether the update is in effect and what it would change for Mei's own dates, instead of repeating the card's line.
- Public site: the replay badge says that samples replay recorded live runs on the demo data, and that anything typed, added or edited runs in the browser. The "How it's built" entry now says Chinese mode translates the whole interface (agent answers stay in English).
- How it's built: "AI reads, code checks: the record" counts what the rule engine did with every deadline in the recorded live Agent Inbox runs (computed from the recordings so it stays current; 18 returned today: 8 matched a rule, 1 corrected, 8 stated in the email, 1 dropped). The page's stats now also load when it is opened directly.
- Demo video (1:39): the rule-engine, quote and verdict beats now pan across the one OPT card with no zoom-out or page jump; every clip greets Mei at the same time of day; caption changes no longer overlap for a frame.

### Final review round (Dec 8 afternoon, outside Qoder)

- **The internship catch is now real.** Mei's profile no longer lists her internship, so Anchor learns about it only from the offer email. When the Agent Inbox reads that email, "file for OPT, not CPT" is a new deadline, not one already on her timeline. Mei now has 14 deadlines before any email, down from 15.
- **"Checked by code" line on each result card:** it says exactly what the rule engine did with the model's answer ("model said Dec 19 → rule engine set Dec 8", or the model's wording next to the official rule title), instead of a note buried in the explanation.
- **Result summary** ("2 new · 1 already on your timeline"), new cards listed first, and a clearer source label: "From the email", "Date worked out by the rule engine from", or "Related line in the email".
- **Intro on Today** for a first-time visitor: one sentence on what Anchor is, a button that runs the agent on the job-offer email, and a link to How it's built. It can be closed.
- **Offline extractor:** reads relative deadlines ("two weeks before you leave", "within 60 days of your program end") and gives specific titles for CPT, OPT/Form I-765 and tuition emails.
- **Recorded again live on MiniMax-M4 against the new profile:** the five Ask Anchor sample answers and the international office email, so no recording relies on the internship being in the profile.
- **Demo video re-recorded (1:39):** the live Qoder run now shows the OPT card as a new catch with its "Checked by code" line; the live clip's window shows the local server's address (localhost:5173), since that run used the local Qoder server; the narration no longer gives a deadline count and the test card shows 235.
- **Docs:** test counts, the effort table, the architecture risks list and a scope comparison with the hackathon build (above) brought up to date.

Tests: 235, all passing (`npm test`).

### Date and text fixes (Dec 29-30)

- **Relative deadlines without a written date.** "Within 2 weeks", "within 3 months", "within 10 calendar days" and
  number words up to twelve ("within two weeks", "within a month") now keep their deadline. Before, the last date check
  knew only "within N days" and "within N business days", so it dropped every other form. Both date checks now read one
  definition.
- **Month ends.** "Within 1 month" from January 31 stops at the last day of February.
- **Non-English text.** A character split across two chunks of the model's output arrives whole.
- **I-94.** Both travel checks accept the same spellings of "D/S".

- **Deadlines stay unless the wording rules them out.** A time in the email is dropped only when it is the sender's own
  ("we will reply within 3 days"), a past fact or an amount ("20 hours per week"). When the code can't confirm the date
  or who must act, the card says "Check this date". Before, a list of request words decided, so "Respond 30 days after
  service" was lost. The browser extractor now reads "within 10 days" and "by Friday" the same way.

- **Deadlines that depend on an event get a card.** "Appeal within 30 days after the decision" now shows a card with no
  date and the email's own words, sorted last. Before, the browser named it only in the last trace line while the pop-up
  said "No dated obligations found".
- **Fewer deadlines lost, fewer notes.** "Pay the remaining $200 in a week" is no longer read as an amount, and "We can
  confirm your seat with a deposit within 5 days" is no longer the sender's own time. "By the 15th", "no later than noon
  Thursday" and Spanish, Vietnamese and Chinese wording are read too. "Check this date" gives its reason.
- **The results say what Anchor can't promise:** it can miss a deadline, so the letter itself is the authority.
- **Source quote.** A card quotes its own sentence before another line that shares words with its title.

- **"Jan. 8" and "8 January" are read.** The browser extractor ended the sentence at "Jan.", so "Payment is due Jan. 8,
  2027." gave no card. It now reads short months, the day before the month, "2027/1/8", "next Friday" and "tomorrow".
- **No assumed date without a note.** A time counted from today says so. A numeric date such as "05/01/2027" names both
  readings unless the letter settles it, and reads day first in Vietnamese and Spanish text.
- **Times that start at an event.** "Within 30 days upon entry of judgment" and "60 days past the end of your program"
  no longer count from today. "Within 30 days from January 4" counts from January 4.
- **Live answers show undated deadlines too.** The model is asked for dates only, so a deadline that counts from an event
  was missing with no trace. The browser now adds its card.
- **Chinese "next Friday"** was a week early. The note on a card is translated, and a card with no date says that it can't
  be saved instead of showing a button that does nothing.

- **Each card explains its own sentence.** The browser extractor called every sentence it didn't recognize Academic, so a
  parking fee, a housing form and an appeal all said "Dropping below the required units" and "Enroll in a backup course".
  They now get an explanation about payments, or a neutral one with the tag "Other" and Medium instead of High.
- **Official rules only where they apply.** "Drop off your books", "Come to office hours", "Move your car", "Opt out" and
  "Your lease ends" were marked Critical with an F-1 rule. They no longer are.
- **Chinese explanations.** The browser extractor's own explanations and steps are translated. The model's words stay as
  written.

- **Wrapped emails.** A line break inside a date (one line ends in "January", the next starts with "13, 2027") lost the deadline. Lines that only
  wrap a sentence are now joined before reading, in plain, quoted (">") and quoted-printable mail.
- **Ranges and replaced dates.** "January 11–29" is due on its last day and the card names the range. "Extended from
  January 6 to January 20" gives January 20 only.
- **F-1 rules stay where they apply.** "You worked more than 25 hours last week" and "You will fall below 12 if you
  remove CS 61C" get their rule again, and "two units of blood" doesn't. Another subject in the same letter no longer
  changes a card.
- **Travel.** "Pay for your flight by January 20" is a deadline again in a letter that names an I-20 signature. A flight
  in the next three days shows the signature as due today; before, it had no card.
- **Long texts.** 100,000 characters take about 0.25 s at most; a text with only dates took 7 s or more.
- **Filter and Chinese.** A saved card without a category has its own "Other" filter. The agent's steps, the remaining
  explanations and the titles the app writes are translated.

**Earlier date under doubt.** A later date is shown only when the sentence proves it.

- "The April 15 deadline can be extended to October 15" shows April 15 and quotes both dates; "has been extended" shows
  October 15 and quotes the one it replaces.
- "Jury service from March 8 to March 12" shows March 8. A range shows its last day only when the reader acts within it
  ("applications are accepted February 8-12"). "Due Feb 12 - 20 points" is February 12.
- A day that has just passed is no longer shown a year ahead. Dates cut inside their numbers, dates with a time stamp and
  mail quoted with "|" are read.
- Two duties in neighboring sentences are two cards: "Don't forget your rent on February 12. The party is March 5." A
  change that is wrong, taken back or for somebody else keeps the first date, and "Judge Lin continued the hearing from
  March 9 to April 13" counts as done.
- A day that has just passed stays this year's, also in "your next rent payment is due February 1", and the card gives
  next year's date in a note, or the next one of a weekly, biweekly, monthly or quarterly payment. "The end of January" and "New Year's
  Day" follow the same rule. A card that is valid until a day shows that day.
- "Your tuition is overdue since December 1" never becomes next December. "January 30 of next year" and "every January 10"
  are next year's. When a day is three to six months behind, the card shows the coming one and names the one that passed.
- "Open enrollment ends November 15", read in February, is the coming November, and "we asked you to send it by November 30"
  is the last one. Both cards name the other day. "The rent was due on August 1 and is still unpaid" never rolls.
- "By mid-March" has a card for March 15. "Within 30 days of this letter" counts from the letter's own date.
- A card with the later of two dates always names the earlier one, unless the sentence shows that they are two duties.
  "Reserve a spot by February 13 for the talk rescheduled to February 27" keeps February 13.
- A change told by a roommate, made for teachers or tied to a doctor's note keeps the first date. "Disregard this if you
  pay by February 12" and "essay due February 12 - slides now due March 5" keep both. A question makes no task.
- A day that asks nothing of the reader has a card that says so.
- News with a date ("The library opens a new exhibit on March 5") is listed under **Also mentioned**, below the results. It is
  no card, no count and no part of **Add all to timeline**, and one click adds it. Any wording Anchor can't place stays a deadline.

**Cards, pages and wording.**

- When the rule engine overrules the model, the card's text and the trace come from the rule engine. A rule badge needs a
  sentence the rule is about.
- The Status Shield equals 100 minus the penalties it lists.
- The public site says which parts are recorded runs and which are read by code in the browser. The Watcher shows the
  date of its saved scan.
- No page scrolls sideways at 390 or 360 px, and the remaining English lines of the Chinese interface are translated.

Tests: 379, all passing (`npm test`).
