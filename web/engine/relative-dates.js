// Deadlines an email gives without a calendar date: "within 10 days", "30 days after the hearing", "by Friday".
// The server checks the model's dates against this reading and the offline extractor builds its own items from it.
//
// A missed deadline costs far more than an extra card, so a time in the email counts unless the wording shows that it
// can't be the reader's: the sender is the subject of the action it belongs to ("we will reply within 3 days"), the
// sentence tells a past fact ("the library opened 30 days after the renovation"), or it is an amount ("20 hours per
// week"). The word lists for those three may miss a case, which only leaves an extra card. A time counts as `sure`
// when the sentence tells the reader to act and today is its start; every other one is shown with a note to check it.
import { addDays, addMonths, parseDate } from "./rules-engine.js";
import { datesIn, datesOk } from "./ai-tasks.js";

/* ---------- lengths of time ---------- */

const ONES = [
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
  "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const DIGIT = ONES.slice(0, 9).join("|");
const SMALL = `(?:${TENS.join("|")})(?:[- ](?:${DIGIT})\\b)?|${[...ONES].reverse().join("|")}`;
const COUNT = `(?:\\d{1,3}(?:\\.\\d)?|(?:(?:(?:an?|${DIGIT}) )?hundred(?: (?:and )?(?:${SMALL}))?|${SMALL}|(?:an? )?(?:couple(?: of)?|few)|several|an?)(?![a-z]))`;
const ABOUT = "(?:about|approximately|approx\\.?|around|roughly|at most|at least|up to|just|only|a (?:maximum|minimum|total) of)";
const LIMIT = "within|in|inside(?: of)?|(?:no|not) (?:later|more) than|less than|under";
// "10 consecutive business days", but not "20 units per week" or "3 exams this week".
const GAP_STOP = "an?|the|this|that|last|past|next|per|each|every|of|in|on|at|to|for|and|or|is|are|by|with|from|within|after|before";
const GAP_WORD = `(?!(?:${GAP_STOP}|${SMALL}|hundred|few|several|couple)\\b)[a-z-]+`;
const SPAN = new RegExp(
  `(?<!\\d[.,]|[$\u20ac\u00a3])\\b(?:(${LIMIT}|(?:[\\w'\u2019]+ )?(?:has|have)(?: got)?|[\\w]+['\u2019]ve(?: got)?) )?` +
    `(?:${ABOUT} )?(?:(?:the|this|that|your|our|an?(?= \\d)) )?(?:(next|following|coming|first) )?(?:${ABOUT} )?` +
    `(?:(${COUNT})(?: ?\\(${COUNT}\\))?(?: ?(?:[-\u2010-\u2014]|to|or) ?(${COUNT}))?\\+?(?: or (?:fewer|less))?([ \u2010\u2011-]?)((?:${GAP_WORD} ){0,2}))?` +
    `(hour|hr|weekday|day|night|week|wk|fortnight|month|mo|year|yr)s?\\b`,
  "gi",
);
const WITHIN = new RegExp(`^(?:${LIMIT})$`, "i");
const HAVE = /(?:ha(?:s|ve)|['\u2019]ve)(?: got)?$/i;
const UNIT = { hr: "hour", wk: "week", mo: "month", yr: "year", weekday: "day", night: "day" };

// "A few days" is due on the third; it may be read as anything up to seven, so the longer end of the range is 7.
const FEW = /few|several/i;
function countOf(words) {
  const word = words.toLowerCase();
  if (/^\d/.test(word)) return Math.ceil(Number(word));
  if (word.includes("couple")) return 2;
  if (FEW.test(word)) return 3;
  if (word.includes("hundred")) {
    const [before, after] = word.split(/ ?hundred(?: and)? ?/);
    return (before ? countOf(before) : 1) * 100 + (after ? countOf(after) : 0);
  }
  const [tens, ones = ""] = word.split(/[- ]/);
  if (TENS.includes(tens)) return (TENS.indexOf(tens) + 2) * 10 + ONES.indexOf(ones) + 1;
  return ONES.indexOf(word) + 1 || 1; // "a", "an"
}
function addSpan(today, n, unit, business) {
  if (unit === "month" || unit === "year") return addMonths(today, unit === "year" ? n * 12 : n);
  if (unit === "week" || unit === "fortnight") return addDays(today, n * (unit === "week" ? 7 : 14));
  const days = unit === "hour" ? Math.ceil(n / (business ? 8 : 24)) : n;
  if (!business) return addDays(today, days);
  let date = today;
  for (let left = days; left > 0; ) {
    date = addDays(date, 1);
    if (parseDate(date).getUTCDay() % 6) left -= 1;
  }
  return date;
}

// What a length of time counts from: today ("from now", "of receiving this email") or some other date ("of your
// arrival", "of the date of this letter, December 1").
const COUNTED_FROM = /^ (of|from|after|following|since|before|prior to|ahead of)\b/i;
const FROM_TODAY =
  /^ (?:of|from|after|following) (?:today|now|(?:(?:the )?(?:date|day|receipt) (?:of )?|(?:you (?:receive|get|read)|receiving|getting|reading) )*(?:this|our) (?:e-?mail|message|letter|notice|notification)|(?:the )?(?:date of )?(?:receipt|notification))\b/i;
// "You have 30 days to answer after service" and "Once you are served, you have 30 days" may count from today or not.
const STARTS_LATER = /^(?! (?:of|from|after|following) )[^.,;:!?\n]{1,60}? (?:after|following|from|before|prior to|once|when|upon|of receipt|of service)\b/i;
const STARTED_BY = /\b(?:after|following|once|when|from the|upon|as soon as|starting|beginning) [^.;!?\n]*,[^.;!?\n]*$/i;
const NEXT_DATE = /^[ ,(]*(?:(?:dated|on|of) )?(?=\d|[a-z]{3,9}\.? \d)[^.;)]{0,20}/i;

/* ---------- what can't be the reader's deadline ---------- */

// Amounts, rates and ages: "20 hours per week", "10 days of vacation", "a 4-year program", "18 years old", "$20 an hour".
const RATE = /^ ?(?:\/|per|each|every|an?) ?(?:hour|shift|day|week|month|year|semester|term|quarter|class|course|credit|unit|person)\b/i;
const RATED = /(?:\$[\d,.]+|\d|\b(?:once|twice|times|hours?|days?|dollars|cents|units?|credits?)) (?:in )?$/i;
const AGE = /^[ -](?:old|of age)\b/i;
const AMOUNT_OF = /^ (?:of (?:\w+ )?(?:vacation|leave|work|experience|class(?:es)?|training|rest|instruction|study|sleep|travel)|in (?:the|an?|our) (?:lab|library|classroom|field|dorm|gym|studio|city))\b/i;
const DESCRIBES = /^ (?:program(?:me)?|degree|course|college|university|event|conference|trip|weekend)s?\b/i;
const TAKES = /(?<!\byou (?:may|can|will|could|might) )\b(?:takes|(?:will|can|may|might|could|usually|typically|normally) take)(?: us| you)? $/i;
function isAmount(before, { opener, count, joint, phrase }, after) {
  if (RATE.test(after) || AGE.test(after) || TAKES.test(before)) return true;
  if (/^an?$/i.test(count) && RATED.test(before) && (!opener || /^in an? /i.test(phrase))) return true;
  if (joint && joint !== " " && DESCRIBES.test(after)) return true;
  return !WITHIN.test(opener || "") && AMOUNT_OF.test(after) && !/\bafter $/i.test(before) && !/^[^.;!?\n]* to /i.test(after);
}

// The sender as the grammatical subject of a reply, a review or a payment.
const PERSON = "(?:advis[eo]rs?|caseworkers?|representatives?)";
const ORG = `(?:office|staff|team|department|agency|committee|registrar|cent(?:er|re)|desk|bureau|${PERSON})`;
const SENDER = `(?:we|i|your (?:\\w+ )?${PERSON}|(?:our|the|this|an?) (?:(?!(?:the|our|your|this|an?|that|you|we|to|of|and|in|by)\\b)[\\w'\u2019-]+ ){0,3}?${ORG})`;
const AUX =
  "(?:['\u2019]ll| (?:will|can|may|might|could|should|would|usually|typically|normally|generally|always|also|then|still|often|(?:try|aim|hope|expect|strive|plan|intend)s? to|(?:are|is) (?:going|able) to))*";
const RESULT = "(?:repl(?:y|ies)|responses?|answers?|decisions?|refunds?|deposits?|confirmations?|receipts?|updates?|results?|reminders?|calls?|packages?|payments?)";
const SERVICE =
  "(?:repl(?:y|ies)|responds?|answers?|gets? back|writes? back|follows? up|reach(?:es)? out|(?:contacts?|calls?|notif(?:y|ies)|e-?mails?) you|lets? you know|(?:be|is|are) in touch" +
  "|process(?:es)?|reviews?|decides?|investigates?|acknowledges?|confirms?|makes? (?:an?|our|the|its) (?:final )?(?:decision|determination)" +
  `|(?:sends?|e-?mails?|mails?|issues?|returns?|provides?|ships?|refunds?) (?:(?:you|out|back) )?(?:(?:an?|the|your|our|any|all) )?(?:[\\w-]+ ){0,2}?${RESULT})\\b`;
const SENT = new RegExp(` (?:sends?|e-?mails?|mails?|issues?|returns?|provides?|ships?|refunds?|makes?) [^,;]*(?:${RESULT}|determination)$`, "i");
const ONWARD = /^ (?:$|(?:to|by|with|via|for|on|about|regarding|from|in|at|back|once|and) )/i;
// Where the sender's clause may start; "send it so we can process it" and "the letter we send you" are not on the list.
const CLAUSE = "(?:^|[,;:.!?\\n(\u2013\u2014\u2022*-]\\s*|\\b(?:and|but|then|usually|normally|typically|generally|however|also|note|know|aware|remember)(?: that)? )";
const WE_ACT = new RegExp(`${CLAUSE}${SENDER}${AUX} ${SERVICE}`, "gi");
const AND_ACT = new RegExp(`^(.*?) and${AUX} ${SERVICE}`, "i"); // "we will review it and respond"
const REPLY_NOUN = "an? (?:[\\w-]+ )?(?:reply|response|answer|decision)";
const YOU_HEAR = new RegExp(
  `${CLAUSE}(?:you(?:['\u2019]ll| will| should| can| may| can expect to)* (?:hear (?:back )?from (?:us|${SENDER})|(?:receive|get) ${REPLY_NOUN})|(?:please |you (?:can|should|may) )?expect (?:to hear (?:back )?from us|${REPLY_NOUN}))`,
  "gi",
);
const WE_HAVE = new RegExp(`${CLAUSE}${SENDER}${AUX} ha(?:ve|s) $`, "i");
const TO_REVIEW = /^ to (?:review|process|decide|investigate|(?:respond|reply|answer|get back) to you)\b/i;
const ALLOW = /\ballow $/i;
const ALLOW_US = /\ballow us $/i;
const TO_PROCESS = /^ (?:for (?:(?:\w+ )?processing|review|delivery|shipping|mailing|an? (?:reply|response|decision))|(?:for us )?to (?:process|review|hear))\b(?![^.;\n]*\b(?:before|prior)\b)/i;
const WE_ACT_NEXT = new RegExp(
  `^(?: (?:of|from|after|following) (?:(?:receiving|getting|receipt of) (?:an?|the|this|your) [\\w-]+(?: [\\w-]+)?|(?:your|the) [\\w-]+|receipt),)?,?\\s${SENDER}${AUX} ${SERVICE}`,
  "i",
);
const CLAUSE_START = /(?:^|\n|\b(?:and|but) )[\W\d]{0,5}$/i;
// The time belongs to the sender's verb only when nothing between them could own it instead: no participle ("appeals
// filed within"), no "who" or "you send", no new clause, no other time. A noun list is all that may follow "and".
const OWNS_ITSELF = new RegExp(
  "[^\\w\\s'\u2019-]|\\n| - |\\b(?:who|whom|whose|that|which|what|where|when|whenever|if|unless|until|once(?! $)|after|before|upon|provided|while|because|so|but|only|within|we|they|he|she|not|no" +
    "|hours?|days?|weeks?|months?|sent|made|written|paid|brought|given|left|submit|put|done|taken|got|received|lost|told|due|eligible|open|valid|available|outstanding|overdue|late|new)\\b" +
    "|\\bon (?:payment|receipt|submission|condition)\\b|\\bto (?!(?:you|your|us|our|the|an?|this|that|these|those|all|any|every|each|billing|hearing|housing|[\\w-]+[^\\Ws]s)\\b)|\\b(?:and|or) (?![\\w-]+s $)|\\byou (?!(?:with|by|at|about|on|in|via|directly|personally|as|soon|back|again|shortly|an?|the|your|our|regarding|once)\\b|$)" +
    "|\\b\\w+ed\\b|\\b(?!(?:housing|billing|hearing|parking|meeting|booking|building|regarding|concerning|training|writing|processing)\\b)\\w+ing\\b",
  "i",
);
// "We will call you in 10 days unless you pay" is a threat, and its time is the reader's.
const THREAT =
  /\b(?:unless|otherwise|collections?|evict\w*|terminat\w*|cancel\w*|disconnect\w*|suspen\w*|forfeit\w*|penalt\w+|default|late fees?|fail\w*)\b|\bif not\b|\bif (?:you|we|your \w+) (?:\w+ not|\w+n['\u2019]t)\b/i;
function ownedBySender(before, span, after, sentence) {
  if (THREAT.test(sentence)) return false;
  const lead = span.have ? before + span.opener.toLowerCase() + " " : before;
  if (span.have) return WE_HAVE.test(lead) && TO_REVIEW.test(after);
  if (ALLOW.test(before) ? TO_PROCESS.test(after) : ALLOW_US.test(before) && /^ to /.test(after)) return true;
  // A promise reads "within 3 days" or "by Friday"; "we review appeals for 90 days" is how long the reader has.
  if (!(span.named || WITHIN.test(span.opener || "")) || /\bonly\b/i.test(span.phrase)) return false;
  const heard = [...before.matchAll(YOU_HEAR)].pop();
  if (heard) {
    const gap = before.slice(heard.index + heard[0].length);
    if (!OWNS_ITSELF.test(gap) && !/ (?:from (?!us\b|our\b)|to )/i.test(gap)) return true;
  }
  const act = [...before.matchAll(WE_ACT)].pop();
  if (act) {
    let gap = before.slice(act.index + act[0].length);
    const second = AND_ACT.exec(gap);
    if (second && !OWNS_ITSELF.test(second[1])) gap = gap.slice(second[0].length);
    // "a decision final in 30 days": after the thing sent, only "to you", "by mail" and the like may follow.
    if (!OWNS_ITSELF.test(gap) && (!SENT.test(act[0]) || ONWARD.test(gap))) return true;
  }
  return CLAUSE_START.test(before) && WE_ACT_NEXT.test(after);
}

// "The library opened 30 days after the renovation", "Thirty days after the flood, the museum moved". Only verbs that
// take no object, so "the court granted 30 days" stays, and nothing after that speaks of now, later or the reader.
const HAPPENED =
  "(?:(?:re)?opened|closed|(?:re)?moved|ended|started|arrived|departed|died|happened|occurred|launched|finished|graduated|resigned|passed|concluded|returned|replied|responded|joined|entered|retired|began|came|went|met|took place" +
  "|(?:was|were) (?:re)?(?:opened|closed|built|moved|founded|released|published|mailed|sent|entered|completed|repaired|renovated|replaced))";
const NOUNS = "(?:(?!(?:you|your|who|that|which|we)\\b)[\\w'\u2019-]+ )";
const PAST_BEFORE = new RegExp(`(?:^|[,;:\\n\u2022-]\\s*)(?:(?:the|our|an?|his|her|their|its|this|that) ${NOUNS}{1,4}?|(?:we|they|he|she|it|i|judgment|order) )${HAPPENED} $`, "i");
const PAST_AFTER = new RegExp(`^[^.;!?\\n]{0,60}, (?:the|our|an?|we|they|it|\\d+) ${NOUNS}{0,4}?${HAPPENED}\\b`, "i");
const EVENT_ONLY = /^(?: (?:after|before|following|from|of) (?:(?:the|an?|our|its|their|his|her|this|that) [\w'\u2019-]+(?: [\w'\u2019-]+)?|[\w'\u2019-]+)(?: of (?:(?:the|an?|our|its) )?[\w'\u2019-]+)?)?$/i;
const HAD = /\b(?:(?:we|they|he|she|i|it)(?: only| just| still| once)* had|ha(?:s|ve) been) (?:only |just )?$/i;
const NOW = /\b(?:is|are|will|must|may|can|cannot|shall|should|need|needs|have|has|do|does|get|gets|you|your|or)\b|\bto (?!(?:the|an?|our|its|this|that)\b)/i;
const LAST_SPAN = /\b(?:in|over|during|within|for) the (?:last|past|previous) $/i;
function isPast(before, after) {
  const clause = /^[^.;!?\n]*/.exec(after)[0];
  if (/^ ago\b/i.test(after) || (HAD.test(before) && !/\byou\b/i.test(clause)) || (LAST_SPAN.test(before) && !/^ (?:to|of|before)\b/i.test(after))) return true;
  if (PAST_BEFORE.test(before)) {
    const [event] = clause.split(",");
    return EVENT_ONLY.test(event) && !NOW.test(event);
  }
  return CLAUSE_START.test(before) && PAST_AFTER.test(after) && !NOW.test(clause);
}

const REFUND = /^(?:the|this|your|an?) (?:\w+ )?(?:refund|reimbursement|deposit|credit|check|package|order) (?:usually |will )?(?:posts?|arrives?|ships?|(?:is|be) (?:mailed|sent|issued|processed|credited|paid|returned|delivered|shipped)) $/i;
const NO_ACTION = /^no (?:further )?action is (?:needed|required)[.!]?$/i;
const DUE = /\b(?:please|must|shall|should|need|have to|has to|due|deadline|requir\w+|no later than|last day)\b/i;

/* ---------- who must act ---------- */

// These words only decide whether the note is shown, never whether the deadline is.
const ACTION =
  "(?:accept|answer|appeal|apply|appear|ask|book|bring|call|cancel|complete|confirm|contact|dispute|email|enroll|file|finish|leave|mail|move|notify|pay|provide|register|renew|reply|report|request|respond|return|schedule|send|sign|submit|turn in|update|upload|vacate|write)";
const readerActs = (before, phrase, after) => {
  const mineBefore = before.split(/[,;:.!?\n(]/).pop();
  const [rest, following = ""] = after.split(/[,;:.!?\n)]/);
  if (WE.test(mineBefore.split(/ (?:and|but) /).pop()) || /\bby $/i.test(mineBefore)) return false;
  return READER_ACTS.test(`${mineBefore}${phrase}${rest}`.trim()) || (!/[a-z]/i.test(mineBefore) && READER_ACTS.test(following.trim()));
};
const WE = new RegExp(`\\bwe\\b|\\bour (?:\\w+ )?${ORG}\\b`, "i");
const READER_ACTS = new RegExp(
  `${DUE.source}|(?:^|[,;:.\\n\u2022*-] ?|\\b(?:and|then|or|to|may|can|not) )${ACTION}\\b`,
  "i",
);

/* ---------- limits with no length of time ---------- */

const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december)";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const monthEnd = (iso, months = 0) => addDays(addMonths(`${iso.slice(0, 7)}-01`, months + 1), -1);
const toSunday = (today) => (7 - parseDate(today).getUTCDay()) % 7;
// [wording, first date, last date, whether a limit word comes with it]
const NAMED = [
  [/\b(?:today|tonight|immediately|asap|as soon as possible|right away|(?:by|before) (?:noon|midnight|\d{1,2}(?::\d\d)? ?[ap]\.?m\b)|(?:end|close) of (?:the |this )?(?:business )?(?:day|business)|EOD|COB)/gi, (t) => [t, t]],
  [/\btomorrow\b/gi, (t) => [addDays(t, 1), addDays(t, 1)]],
  [/\bthis week\b|\bend of (?:the |this )?week\b/gi, (t) => [t, addDays(t, toSunday(t))]],
  [/\b(?:end of )?next (?:week|mon|tue|wed|thu|fri|sat|sun)\w*/gi, (t) => [addDays(t, toSunday(t) + 1), addDays(t, toSunday(t) + 7)]],
  [/\bthis month\b|\bend of (?:the |this )?month\b|\bmonth[- ]end\b/gi, (t) => [t, monthEnd(t)]],
  [/\b(?:end of )?next month\b/gi, (t) => [addMonths(`${t.slice(0, 7)}-01`, 1), monthEnd(t, 1)]],
  [/\bend of (?:the |this )?(?:calendar )?year\b/gi, (t) => [t, `${t.slice(0, 4)}-12-31`]],
];
const BY_WEEKDAY = new RegExp(`\\b(?:by|before|until|on|this|due|no later than)(?: this)? (${WEEKDAYS.join("|")})\\b(?!,? (?:${MONTH}|\\d))`, "gi");
const BY_EVENT = new RegExp(
  `\\b(?:(?:on or before|(?:no|not) later than|prior to|before|until|upon|as soon as|by the time) (?!(?:and|or|now|then|today|tomorrow|tonight|noon|midnight|next|${MONTH})\\b)(?=[a-z])` +
    `|by (?:the )?(?:(?:end|start|beginning|close|first day|last day|date|deadline)\\b|${MONTH}\\b(?! ?\\d))|(?:early|late|mid|end of|in) ?-?${MONTH}\\b(?! ?\\d)` +
    "|(?:the )?(?:\\d{1,3}(?:st|nd|rd|th)|first|second|third|fifth|tenth|thirtieth|last|very) (?:calendar |business |working )?day (?:of|after|following|from|before)\\b" +
    `|the (?:day|week|month|morning) (?:after|following|before|of(?! ${MONTH}))\\b)[^.,;:!?()\\n]{0,50}(?!\\w)`,
  "gi",
);
// Letters in Spanish, Vietnamese and Chinese: the length of time is read, who must act is not.
const FOREIGN = /(?:(\d{1,3}) ?|(?<=[\p{L} ]))(?:(d[i\u00ed]as?|ng\u00e0y|\u5929|(?<!\u6708 ?\d{0,2})\u65e5\u5185)|(semanas?|tu\u1ea7n|\u5468|\u661f\u671f)|(meses|th\u00e1ng(?! \d)|\u4e2a\u6708)|(horas|gi\u1edd|\u5c0f\u65f6))( h[a\u00e1]biles| l\u00e0m vi\u1ec7c)?(?!\p{L}*[a-z])/giu;

/* ---------- reading a text ---------- */

/**
 * Every deadline a text gives in relative words. `windows` count from today: any date in [from, to] fits, and up to
 * `longest` for a range such as "1-2 weeks" (`to` leaves two days for a holiday after business days; `due` doesn't).
 * `elsewhere` counts from a date the code can't place, so no date can be checked. Both carry the email's `wording`, its
 * place in the text, a `core` that finds the same time in a quote, and `sure` when the reader is told to act.
 */
export function relativeDeadlines(text, today) {
  // One character per run of spaces. A line that doesn't start with a small letter keeps its break: it is a new line or
  // list item, not a wrapped sentence.
  const lines = String(text).replace(/\s+/g, (gap, at, all) => (gap.includes("\n") && !/\p{Ll}/u.test(all[at + gap.length] || "") ? "\n" : " "));
  const flat = lines.replace(/\n/g, " ");
  // The stop in "U.S. " doesn't end a sentence.
  const stops = [0, ...[...lines.matchAll(/(?<!\b[A-Z])[.!?]\s/g)].map((m) => m.index + 2), lines.length];
  const windows = [];
  const elsewhere = [];
  const taken = [];
  let at = 0;
  const around = (index, length) => {
    if (index < stops[at]) at = 0;
    while (at + 2 < stops.length && stops[at + 1] <= index) at += 1;
    const sentence = lines.slice(stops[at], stops[at + 1]).trim();
    return {
      before: lines.slice(Math.max(stops[at], index - 300), index),
      after: lines.slice(index + length, Math.min(Math.max(stops[at + 1], index + length), index + length + 300)),
      sentence: sentence.length > 600 ? lines.slice(Math.max(stops[at], index - 300), index + 300) : sentence,
      next: lines.slice(stops[at + 1], stops[at + 2] || stops[at + 1]).trim(),
    };
  };
  const mine = ({ before, after, sentence, next }, span) =>
    !ownedBySender(before, span, after, sentence) && !isPast(before, after) && !(REFUND.test(before) && NO_ACTION.test(next));

  const yesterday = /\byesterday\b/i.test(flat) ? addDays(today, -1) : today;
  for (const match of flat.matchAll(SPAN)) {
    const [phrase, opener, next, count, longer, joint, kind, unitWord] = match;
    const place = around(match.index, phrase.length);
    const { before, after } = place;
    const have = HAVE.test(opener || "");
    const vague = !count && !next && /^within \w+s$/i.test(phrase); // "within days"
    if (!count && !vague && !(WITHIN.test(opener || "") && (next || /^(?:within|inside) the /i.test(phrase)))) continue; // "the day after", "a school week"
    const span = { opener, have, count, joint, phrase };
    if (isAmount(before, span, after)) continue;
    taken.push([match.index, match.index + phrase.length]);
    if (!mine(place, span)) continue;
    const unit = UNIT[unitWord.toLowerCase()] || unitWord.toLowerCase();
    const n = countOf(count || "a");
    const found = { index: match.index, end: match.index + phrase.length, core: vague ? phrase.toLowerCase() : `${n} ${unit}`, limit: true };
    const rest = flat.slice(found.end, found.end + 200);
    const from = COUNTED_FROM.exec(rest);
    const now = from && FROM_TODAY.exec(rest);
    const written = from ? datesIn((NEXT_DATE.exec(rest.slice((now || from)[0].length)) || [""])[0]) : [];
    if (now) taken.push([found.end, found.end + now[0].length]); // the "today" in "10 days from today"
    if (vague || (from && (written.length ? !datesOk(today, written) : !now))) {
      elsewhere.push({ ...found, sure: false, wording: vague ? phrase : phrase + (now ? now[0] : /^(?:[^.,;:!?()]|\.(?=\S)){0,60}(?!\w)/.exec(rest)[0]).trimEnd() });
      continue;
    }
    const business = /business|working|court|school/i.test(kind) || /^weekday/i.test(unitWord);
    const known = !kind || /^(?:(?:business|working|court|school|calendar|consecutive|full|more|additional|extra) )+$/i.test(kind);
    const sizes = [n, longer ? countOf(longer) : FEW.test(count) ? 7 : n];
    const due = addSpan(today, Math.min(...sizes), unit, business && /day|hour/.test(unit));
    // Two days are left for a holiday.
    const slack = (k) => (business && /day|hour/.test(unit) ? addDays(today, Math.ceil(((unit === "hour" ? Math.ceil(k / 8) : k) * 7) / 5) + 2) : addSpan(today, k, unit, false));
    const later = !from && (STARTS_LATER.test(after) || STARTED_BY.test(before));
    const sure = known && !later && readerActs(before, phrase, after);
    if (later) elsewhere.push({ ...found, sure: false, wording: phrase });
    windows.push({ ...found, from: yesterday, due, to: slack(Math.min(...sizes)), longest: slack(Math.max(...sizes)), sure, wording: phrase });
  }

  const free = (index, end) => !taken.some(([a, b]) => index < b && end > a);
  const named = (match, [from, to], limit) => {
    const end = match.index + match[0].length;
    if (!free(match.index, end)) return;
    const place = around(match.index, match[0].length);
    if (!mine(place, { named: true, opener: "", phrase: match[0] })) return;
    windows.push({ index: match.index, end, core: match[0].toLowerCase(), limit, from, due: to, to, longest: to, sure: readerActs(place.before, match[0], place.after), wording: match[0] });
  };
  for (const [pattern, range] of NAMED) for (const match of flat.matchAll(pattern)) named(match, range(today), /\b(?:end|close|by|before|EOD|COB)\b/i.test(match[0]));
  for (const match of flat.matchAll(BY_WEEKDAY)) {
    const ahead = (WEEKDAYS.indexOf(match[1].toLowerCase()) - parseDate(today).getUTCDay() + 7) % 7;
    named(match, [today, addDays(today, ahead || 7)], true);
  }
  for (const match of flat.matchAll(FOREIGN)) {
    const [phrase, digits, , week, month, hour, business] = match;
    const end = match.index + phrase.length;
    if (!free(match.index, end)) continue;
    const found = { index: match.index, end, core: phrase.toLowerCase(), limit: true, sure: false, wording: phrase.trim() };
    if (!digits) elsewhere.push(found);
    else {
      const to = addSpan(today, Number(digits), week ? "week" : month ? "month" : hour ? "hour" : "day", Boolean(business));
      windows.push({ ...found, from: today, due: to, to: addDays(to, business ? 2 : 0), longest: addDays(to, business ? 2 : 0) });
    }
  }
  // "Before your arrival", "by the end of the semester": only where the sentence has no length of time.
  const spots = [...taken, ...windows.map((w) => [w.index, w.end])];
  for (const match of flat.matchAll(BY_EVENT)) {
    const place = around(match.index, match[0].length);
    const start = stops[at];
    if (spots.some(([a]) => a >= start && a < stops[at + 1])) continue;
    if (!mine(place, { named: true, opener: "", phrase: match[0] })) continue;
    const wording = match[0].trimEnd();
    elsewhere.push({ index: match.index, end: match.index + wording.length, core: wording.toLowerCase(), limit: true, sure: false, wording });
  }
  return { windows, elsewhere };
}

/** The note a card carries when the code can't confirm the date or that the reader is the one who must act. */
export const checkNote = (wording) => `Check this date: the email counts it as "${wording}".`;

/**
 * Whether a quote from the email rules a deadline out: it is there word for word and gives another time or date. A
 * quote cut short ("60 days after the decision") still holds the time, and one with no time in it proves nothing.
 */
export function quoteFits(quote, deadline, text, today) {
  const flat = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const said = flat(quote);
  if (!said || !flat(text).includes(said) || said.includes(deadline.core) || deadline.wording.toLowerCase().includes(said)) return true;
  const spans = [...said.matchAll(SPAN)].filter((m) => m[3]).map((m) => `${countOf(m[3])} ${UNIT[m[7]] || m[7]}`);
  if (spans.includes(deadline.core)) return true;
  const { windows, elsewhere } = relativeDeadlines(said, today);
  return !spans.length && !windows.length && !elsewhere.length && !datesIn(said).length;
}
