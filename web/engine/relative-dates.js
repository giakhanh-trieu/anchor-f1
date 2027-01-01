// Deadlines an email gives without a calendar date: "within 10 days", "30 days after the hearing", "by Friday".
// The server checks the model's dates against this reading and the offline extractor builds its own items from it.
//
// A missed deadline costs far more than an extra card, so a time in the email counts unless its own clause shows that it
// can't be the reader's: the sender is the subject of the action it belongs to ("we will reply within 3 days"), the
// clause tells a finished fact ("the library opened 30 days after the renovation"), or it is a rate ("20 hours per
// week"). Every word list for those three names what may be dropped, so a missing word only leaves an extra card. A time
// counts as `sure` when the clause shows that the reader must act and today is its start; the others carry a note.
import { addDays, addMonths, parseDate } from "./rules-engine.js";
import { NO_STOP, datesIn, datesOk, foreignDates, unwrap } from "./ai-tasks.js";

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
  `(?<!\\d[.,]|[$\u20ac\u00a3]|\\d{4}[-\u2013/])\\b(?:(${LIMIT}|(?:[\\w'\u2019]+ )?(?:has|have)(?: got)?|[\\w]+['\u2019]ve(?: got)?) )?` +
    `(?:${ABOUT} )?(?:(?:the|this|that|your|our|an?(?= \\d)) )?(?:(next|following|coming|first) )?(?:${ABOUT} )?` +
    `(?:(${COUNT})(?: ?\\(${COUNT}\\))?(?: ?(?:[-\u2010-\u2014]|to|or) ?(${COUNT}))?\\+?(?: or (?:fewer|less))?([ \u2010\u2011-]?)((?:${GAP_WORD} ){0,2}))?` +
    `(hour|hr|weekday|day|night|week|wk|fortnight|month|mo|year|yr)s?\\b`,
  "gi",
);
const WITHIN = new RegExp(`^(?:${LIMIT})$`, "i");
const HAVE = /(?:ha(?:s|ve)|['\u2019]ve)(?: got)?$/i;
const HALF = { day: 1, week: 4, month: 15, year: 183 }; // "half a month"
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
const COUNTED_FROM =
  /^ (?:of|from|after|following|since|before|prior(?: to)?|ahead(?: of)?|later|thereafter|afterwards?|beforehand|in advance|earlier)\b/i;
const FROM_TODAY =
  /^ (?:of|from|after|following) (?:today|now|(?:(?:the )?(?:date|day|receipt) (?:of |on )?|(?:you (?:receive|get|read)|receiving|getting|reading) )*(?:this|our) (?:e-?mail|message|letter|notice|notification)|(?:the )?(?:date of )?(?:receipt|notification))\b/i;
// "You have 30 days to answer after service" and "Once you are served, you have 30 days" may count from today or not.
// "30 days upon entry of judgment", "60 days past the end of your program", "30 days, running from entry of the order".
const STARTS_AT =
  /^,? ?\(?(?:(?:past|beyond|upon|on) (?!or\b|(?:\w+ )?\d)(?=[a-z])|(?:(?:as |to be )?(?:measured|counted|counting|running|starting|beginning|calculated|computed|commencing|effective)|(?:starting|beginning)(?= (?:next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)|to run|runs?|starts?|begins?) (?:next|this|(?:mon|tues|wednes|thurs|fri|satur|sun)day|from|on|at|upon|with|when|after|once|as of|the (?:day|date))\b|(?:that|which) (?:starts?|begins?|runs?)\b|(?:when|once|as soon as|as of) )|^['\u2019]? notice (?:before|prior to|ahead of)\b/i;
const STARTS_LATER = /^(?! (?:of|from|after|following) )[^.,;:!?\n]{1,60}? (?:after|following|from|before|prior to|once|when|upon|of receipt|of service)\b/i;
const STARTED_BY = /^\W*(?:\w+ ){0,2}(?:prior to|before|ahead of|after|following|once|when|from the|upon|as soon as|starting|beginning) [^.;!?\n]*,[^.;!?\n]*$/i;
// "We will send you the form; return it within 3 days" starts when it arrives.
const STARTS_ONCE_SENT = /(?:\bwill|['\u2019]ll) (?:(?:send|mail|e-?mail|give|issue|contact|call|notify) you|receive|get)\b[^.;!?\n]*(?:[,;]|\band\b|\bto\b|\byou\b)[^.;!?\n]*$/i;
// A new address is due 10 days from the move, which the text may not date.
const MOVED = /\b(?:new|change of|changed|updated) address\b/i;
const FROM_THIS = /\b(?:this|our) (?:e-?mail|message|letter|notice|notification)\b/i;
const ON_RECEIPT = /\b(?:recei\w+|get|getting|read|reading|today|now|notification of)\b/i;
// The year of a start written without one is the year that puts it closest to today.
const nearest = ({ y, m, d }, today) => {
  if (!m) return null;
  const at = (year) => `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (y) return at(y);
  const away = (iso) => Math.abs(parseDate(iso) - parseDate(today));
  const year = Number(today.slice(0, 4));
  return [year - 1, year, year + 1].map(at).sort((a, b) => away(a) - away(b))[0];
};
const NEXT_DATE = /^[ ,(]*(?:(?:dated|on|of) )?(?=\d|[a-z]{3,9}\.? \d)[^.;)]{0,20}/i;

/* ---------- what can't be the reader's deadline ---------- */

// Rates and ages: "20 hours per week", "$20 an hour", "18 years old". "Within 5 days every month" is a deadline.
const RATE = /^ ?(?:\/|per|each|every|an?) ?(?:hour|shift|day|week|month|year|semester|term|quarter|class|course|credit|unit|person)\b/i;
const RATED = /(?:\$[\d,.]+|\d|\b(?:once|twice|times|hours?|days?|dollars|cents|units?|credits?)) $/i;
// "Student employees may not pass 20 hours", "you logged 24 hours": an amount of work.
const WORKED = /\b(?:work(?:ed|ing|s)?|employees?|workers|shifts?|timesheets?|hours)\b[^.;:]*\b(?:pass|exceed|over|(?<!no )more than|above|up to|limit(?:ed)? (?:of|to)) $|\b(?:work(?:ed)?|logged|entered|clocked) $/i;
const AGE = /^[ -](?:old|of age)\b/i;
const DEADLINE_IN = /^(?:within|in|inside(?: of)?|(?:no|not) later than)$/i;
// "10 days of vacation", "a 4-year program", "the course lasts 15 weeks": how long something is, unless a task follows.
const MEASURES = /^[ -](?:of (?:[\w-]+ )?(?:vacation|leave|experience|class(?:es)?|training|rest|instruction|study|sleep|travel)|in (?:the|an?|our) (?:lab|library|classroom|field|dorm|gym|studio|city)|(?:(?:training|summer|online|degree) )?(?:program(?:me)?|degree|course|college|university|event|conference|trip|weekend)s?)\b(?![^.;!?\n]* (?:to|before|left)\b)/i;
const LASTS = /\b(?:courses?|class(?:es)?|program(?:me)?s?|events?|orientation|semester|quarter|probation|workshops?|sessions?|meetings?|exams?|conference|training|trip|flight|warranty) (?:usually |only |will )?(?:lasts?|runs?|takes?)(?: for)? $|\bsignatures? (?:usually |only )?(?:lasts?|(?:is|are) (?:valid|good))(?: for)? $/i;
function isAmount(before, { opener, have, count, unit }, after) {
  if (AGE.test(after)) return true;
  if (DEADLINE_IN.test(opener || "")) return false;
  if (MEASURES.test(after) || LASTS.test(before)) return true;
  if (!opener && /^h/i.test(unit) && WORKED.test(before)) return true;
  if (RATE.test(after)) return !(have && / to /i.test(after)); // "you have 5 days each month to pay"
  return !opener && /^an?$/i.test(count) && RATED.test(before) && !COUNTED_FROM.test(after);
}

// The sender as the grammatical subject of a reply, a review or a payment.
const PERSON = "(?:advis[eo]rs?|caseworkers?|representatives?)";
const ORG = `(?:office|staff|team|department|agency|committee|registrar|cent(?:er|re)|desk|bureau|court|judge|clinic|county|${PERSON})`;
const SENDER = `(?:we|i|uscis|your (?:\\w+ )?${PERSON}|(?:our|the|this|an?) (?:(?!(?:the|our|your|this|an?|that|you|we|to|of|and|in|by)\\b)[\\w'\u2019-]+ ){0,3}?${ORG})`;
const AUX =
  "(?:['\u2019]ll| (?:will|shall|can|may|might|could|should|would|usually|typically|normally|generally|always|also|then|still|often|(?:try|aim|hope|expect|strive|plan|intend|endeavor)s? to|(?:are|is) (?:going|able) to))*";
const RESULT = "(?:repl(?:y|ies)|responses?|answers?|decisions?|determinations?|refunds?|deposits?|confirmations?|receipts?|updates?|results?|reminders?|calls?|packages?|payments?)";
const SERVICE =
  "(?:repl(?:y|ies)|responds?|answers?|gets? back|writes? back|follows? up|reach(?:es)? out|(?:contacts?|calls?|notif(?:y|ies)|e-?mails?) you|lets? you know(?: (?:its|our|the) (?:choice|decision|answer|results?))?|(?:be|is|are) in touch" +
  "|process(?:es)?|reviews?|decides?|rules?|resolves?|investigates?|acknowledges?|confirms?|makes? (?:an?|our|the|its) (?:final )?(?:decision|determination)" +
  `|(?:sends?|e-?mails?|mails?|issues?|returns?|provides?|ships?|refunds?) (?:(?:you|out|back) )?(?:(?:an?|the|your|our|any|all) )?(?:[\\w-]+ ){0,2}?${RESULT})\\b`;
// Where the sender's clause may start; "send it so we can process it" and "the letter we send you" are not on the list.
const CLAUSE = "(?:^|[,;:.!?\\n(\u2013\u2014\u2022*-]\\s*|\\b(?:and|but|then|usually|normally|typically|generally|however|also|note|know|aware|remember)(?: that)? )";
const WE_ACT = new RegExp(`${CLAUSE}${SENDER}${AUX} ${SERVICE}`, "gi");
const REPLY_NOUN = "an? (?:[\\w-]+ )?(?:reply|response|answer|decision)";
const YOU_HEAR = new RegExp(
  `${CLAUSE}(?:you(?:['\u2019]ll| will| should| can| may| can expect to)* (?:hear (?:back )?from (?:us|${SENDER})|(?:receive|get) ${REPLY_NOUN})|(?:please |you (?:can|should|may) )?expect (?:to hear (?:back )?from us|${REPLY_NOUN}))`,
  "gi",
);
// What may stand between the sender's verb and the time: whom or what the action is for, and how it is done. "Appeals
// filed", "with a deposit", "at your request" and "requests for a hearing" are not here: they may own the time.
const THING =
  "(?:accounts?|appeals?|applications?|appointments?|calls?|cases?|claims?|complaints?|disputes?|documents?|e-?mails?|files?|forms?|inquir(?:y|ies)|letters?|messages?|paperwork|petitions?|questions?|refunds?|renewals?|requests?|submissions?|tickets?)";
const KIND = "(?:(?!(?:late|due|new|on|for|to|by|with|from|made|sent|about|you|your|timely|only)\\b)(?!\\w+ed\\b)[\\w-]+ )?";
const OBJECT = `(?:(?:your|the|our|all|any|every|each|this|these) ${KIND}${THING}|${KIND}(?!paperwork)${THING}(?<=s))`;
const PLAIN_GAP = new RegExp(
  `^(?: with)?(?: (?:to )?you| us)?(?: (?:(?:to|on|about|regarding) )?${OBJECT}(?: and ${THING})?(?: about (?:(?:your|the|our) )?${KIND}${KIND}[\\w-]+s)?)?` +
    `(?: (?:back|again|personally|directly|shortly|promptly|once|either|from us|in writing|by (?:phone|mail|e-?mail|text|letter)|with ${REPLY_NOUN}|in the order (?:they (?:are|were) )?received))*,?(?: (?:usually|typically|normally|generally))? $`,
  "i",
);
const AND_ACT = new RegExp(`^(.*?) and${AUX} ${SERVICE}`, "i"); // "we will review it and respond"
const WE_HAVE = new RegExp(`${CLAUSE}${SENDER}${AUX} ha(?:ve|s) $`, "i");
const TO_REVIEW = /^ to (?:act on your (?:request|application|appeal|claim|case)|review|process|decide|investigate|(?:respond|reply|answer|get back) to you)\b/i;
const ALLOW = /\ballow $/i;
const ALLOW_US = /\ballow us $/i;
const TO_PROCESS = /^ (?:for (?:(?:\w+ )?processing|review|delivery|shipping|mailing|an? (?:reply|response|decision))|(?:for us )?to (?:process|review|hear))\b(?![^.;\n]*\b(?:before|prior)\b)/i;
const PROCESSING_TAKES = new RegExp(`${CLAUSE}(?:the |our )?(?:\\w+ )?(?:processing|review|delivery|shipping)(?: (?:usually|typically|normally|can|may|will))* takes?(?: us)? $`, "i");
const WE_ACT_NEXT = new RegExp(
  `^(?: (?:of|from|after|following) (?:(?:receiving|getting|receipt of) (?:an?|the|this|your) [\\w-]+(?: [\\w-]+)?|(?:your|the) [\\w-]+|receipt),)?,?\\s${SENDER}${AUX} ${SERVICE}`,
  "i",
);
const CLAUSE_START = /(?:^|\n|\b(?:and|but) )[\W\d]{0,5}$/i;
// "We will call you in 10 days unless you pay" is a threat, and its time is the reader's.
const THREAT =
  /\b(?:unless|otherwise|collections?|evict\w*|terminat\w*|cancel\w*|disconnect\w*|suspen\w*|forfeit\w*|penalt\w+|default|late fees?|fail\w*)\b|\bif not\b|\bif (?:it|you|we|(?:your|the) \w+) (?:\w+ not|\w+n['\u2019]t)\b/i;
function ownedBySender(before, span, after, sentence) {
  if (THREAT.test(sentence)) return false;
  const lead = span.have ? before + span.opener.toLowerCase() + " " : before;
  if (span.have) return WE_HAVE.test(lead) && TO_REVIEW.test(after);
  if (ALLOW.test(before) ? TO_PROCESS.test(after) : ALLOW_US.test(before) && /^ to /.test(after)) return true;
  if (PROCESSING_TAKES.test(before)) return true;
  // A promise reads "within 3 days" or "by Friday"; "we review appeals for 90 days" is how long the reader has.
  if (!(span.named || WITHIN.test(span.opener || "")) || /\bonly\b/i.test(span.phrase)) return false;
  for (const verb of [YOU_HEAR, WE_ACT]) {
    const act = [...before.matchAll(verb)].pop();
    if (!act) continue;
    let gap = before.slice(act.index + act[0].length);
    const second = AND_ACT.exec(gap);
    if (second && PLAIN_GAP.test(`${second[1]} `)) gap = gap.slice(second[0].length);
    if (PLAIN_GAP.test(gap)) return true;
  }
  return CLAUSE_START.test(before) && WE_ACT_NEXT.test(after);
}

// "The library opened 30 days after the renovation", "She was approved in 5 days", "Thirty days after the flood, the
// museum moved". The verb is finished, the time follows it as "in ..." or "... after ...", so "the court granted 30
// days" stays, and nothing after that speaks of now, later or the reader.
const HAPPENED = "(?:re)?opened|closed|(?:re)?moved|ruled|decided|answered|ended|started|arrived|departed|died|fell|happened|occurred|launched|finished|graduated|resigned|passed|concluded|returned|replied|responded|joined|entered|retired|began|came|went|met|took place|(?:wrote|called) back|paid";
const DONE = "(?:re)?opened|closed|built|moved|founded|released|published|mailed|sent|filed|entered|completed|repaired|renovated|replaced|received|approved|accepted|paid|resolved|decided|delivered|signed|issued";
const FINISHED = `(?:${HAPPENED}|(?:was|were) (?:${DONE})|(?:received|filed|mailed|sent|approved|accepted|answered|paid) (?:your|the|our|his|her|their|its|an?) (?:[\\w-]+ )?(?:${THING}|rent|bill|fees?|notice|offer))`;
// No helper verb: "the form must be returned within 5 days" is not finished.
const NOUNS = "(?:(?!(?:you|your|who|that|which|we|if|unless|not|to|be|been|is|are|was|were|has|have|had|will|would|must|shall|should|can|could|may|might|needs?|gets?)\\b)[\\w'\u2019-]+ )";
const PAST_BEFORE = new RegExp(`(?:^|[,;:\\n\u2022-]\\s*)(?:(?:the|our|your|an?|his|her|their|its|this|that) ${NOUNS}{1,4}?|(?:we|they|he|she|it|i|you|judgment|order) )${FINISHED} $`, "i");
const RESCHEDULED = /\b(?:deadline|date|hearing|appointment|interview|exam|closing|meeting)s? (?:was |were )?moved $/i;
const PAST_AFTER = new RegExp(`^[^.;!?\\n]{0,60}, (?:the|our|an?|we|they|it|\\d+) ${NOUNS}{0,4}?(?:${HAPPENED}|(?:was|were) (?:${DONE}))\\b`, "i");
const EVENT_ONLY = new RegExp(
  `^(?: (?:after|before|following|from|of) (?:(?:the|an?|our|its|their|his|her|this|that) [\\w'\u2019-]+(?: [\\w'\u2019-]+)?|[\\w'\u2019-]+)(?: of (?:(?:the|an?|our|its) )?[\\w'\u2019-]+)?` +
    `| (?:after|before) (?:it|they|he|she|(?:the|our|your) [\\w-]+) (?:${HAPPENED}|(?:was|were) (?:${DONE})))?(?: and (?:is|was|has been) (?:accepted|approved|closed|complete|timely))?$`,
  "i",
);
const HAD = /\b(?:(?:we|they|he|she|i|it)(?: only| just| still| once)* had|ha(?:s|ve) been) (?:only |just )?$/i;
const HAD_AND_DID = /^ to [^.;!?\n]* (?:and|but) (?:did(?: so| not|n['\u2019]t)?|complied|paid|responded|replied|missed|failed|never)\b/i;
const NOW = /\b(?:is|are|will|must|may|can|cannot|shall|should|need|needs|have|has|do|does|get|gets|you|your|or)\b|\bto (?!(?:the|an?|our|its|this|that)\b)/i;
const LAST_SPAN = /\b(?:in|over|during|within|for) the (?:last|past|previous) $/i;
function isPast(before, after, span) {
  const clause = /^[^.;!?\n]*/.exec(after)[0];
  if (/\b(?:was|were) (?:out of \w+|closed|open|down|absent|away|unavailable) for $/i.test(before) && !/^ [a-z]/i.test(clause)) return true;
  if (/^ ago\b|^ (?:have|has) (?:now )?(?:passed|elapsed|gone by)\b/i.test(after) || (LAST_SPAN.test(before) && !/^ (?:to|of|before)\b/i.test(after))) return true;
  if (HAD.test(before) ? !/\byou\b/i.test(clause) : / had $/i.test(before) && HAD_AND_DID.test(clause)) return true;
  if (PAST_BEFORE.test(before) && !RESCHEDULED.test(before) && (span.named || WITHIN.test(span.opener || "") || COUNTED_FROM.test(after))) {
    const [event] = clause.split(",");
    return EVENT_ONLY.test(event);
  }
  return CLAUSE_START.test(before) && PAST_AFTER.test(after) && !NOW.test(clause);
}

const REFUND = /^(?:the|this|your|an?) (?:\w+ )?(?:refund|reimbursement|deposit|credit|check|package|order) (?:usually |will )?(?:posts?|arrives?|ships?|(?:is|be) (?:mailed|sent|issued|processed|credited|paid|returned|delivered|shipped)) $/i;
const NO_ACTION = /^no (?:further )?action is (?:needed|required)[.!]?$/i;

/* ---------- who must act ---------- */

// These words only decide whether the note is shown, never whether the deadline is.
const ACTION =
  "(?:accept|answer|appeal|apply|appear|ask|change|choose|decide|depart|fix|make|pick|plead|quit|book|bring|call|cancel|clear|complete|confirm|contact|contest|correct|cure|dispute|drop|email|enroll|exchange|file|finish|get back|give|leave|mail|move|notify|object|pay|petition|pick up|protest|provide|reach out|reapply|recertify|register|remit|remove|renew|reopen|reply|report|request|respond|resubmit|return|revert|schedule|send|settle|sign|submit|surrender|turn (?:\\w+ )?in|update|upload|vacate|write)";
const READER = "(?:you|anyone|everyone|applicants?|beneficiar(?:y|ies)|borrowers?|claimants?|clients?|customers?|defendants?|dependents?|employees?|guarantors?|(?:new )?hires|households?|members?|occupants?|parents?|participants?|parties|patients?|petitioners?|recipients?|renters?|residents?|respondents?|seniors|students?|taxpayers?|tenants?)";
const MUST_ACT = new RegExp(
  "\\b(?:please|kindly|must|shall|should|need|have to|has to|due|deadline|requir\\w+|no later than|last day)\\b" +
    `|(?:^|[,;:.\\n\u2022*-] ?|\\b(?:and|then|or|to|may|can|not) )${ACTION}\\b` +
    `|\\b${READER}\\b[^.;\\n]*\\b(?:has|have|gets?|(?:are|is)(?: hereby)? (?:given|allowed|granted|afforded|asked|expected|entitled)|may|can|respond|return|pay|report)s?\\b` +
    "|\\b(?:expires?|expiring|lapses?|closes?|shuts|ends|final|payable|owed|wanted|offered|good for|forfeited|failure to|not received|cure period|notice period|notice (?:is|to)|days['\u2019] notice|to be \\w+ed|to be sent|(?:cut|shut) off|(?:stop|close) your|without the)\\b",
  "i",
);
const LOSES = /\b(?:unless|otherwise|collections?|evict|penalt\w+|late fees?|failure|held in default)\b|\bif not\b|\bif (?:it|you|we|(?:your|the) \w+) (?:\w+ not|\w+n['\u2019]t|get)\b/i;
// The sender names what it is waiting for: "we need the original within 2 weeks".
const WE_WAIT = /\b(?:we|us|i)(?:['\u2019]ll| (?:will|must|can|do|only|still|not))* (?:need|want|ask|require|expect|(?:only )?accept|have|receive|hear|get|hold|like)\b|\bwe(?:['\u2019]re| are) giving\b/i;
const HAVE_TIME = /\b(?:has|have|gets?|['\u2019]ve)(?: got)? [\w ()-]+$/i;
const WE = new RegExp(`\\bwe\\b|\\bour (?:\\w+ )?${ORG}\\b`, "i");
// Someone else owes it: "the landlord must return the deposit", "you should receive your card".
const NOT_READER = new RegExp(
  "\\b(?:the|your|our|this|an?) (?:\\w+ )?(?:agency|bank|court|county|employer|insurer|judge|landlord|lender|owner|school|seller|university)s? (?:must|shall|should|will|has|have|is required|needs) (?!receive|hear|get\\b)" +
    "|\\blandlords? (?:must|shall|gets?|has|have)\\b|\\byou (?:should|will|may|can|(?:do|have) not|don['\u2019]t) (?:receive|get|hear|see)\\b(?!.*\\bto us\\b)|\\b(?:should|will) (?:arrive|ship)\\b(?!.*\\b(?:us|our)\\b)|\\b(?:is|was) extended\\b",
  "i",
);
// A general rule or a time whose start the clause leaves out: "a 14-day cure period applies", "two weeks' notice is
// needed", "the deposit is forfeited after 30 days", "respondent: 28 days to plead".
const NO_START = /\b(?:after|expiration of|reserves? the right to [\w ]+)(?: in| within)? $|\breserves? the right\b/i;
const NO_START_AFTER = /^(?:(?:an?|the|this) )?(?:\S+[-\u2010\u2011]days?\b(?! notice (?:to|that))[^.;\n]* (?:applies|is (?:needed|required|given))|[^.;,\n]*['\u2019]? notice (?:is|are) (?:needed|required|expected))\b/i;
const PAST_FIRST = /\b(?:was|were) (?:mailed|sent|issued|served|posted|delivered)\b[^.!?\n]*[;,][^.!?\n]*$|(?:^|\n)(?:respondent|defendant|plaintiff|tenant|petitioner): $/i;
const readerActs = (before, phrase, after, sentence) => {
  const mineBefore = before.split(/[,;:.!?\n(]/).pop();
  const [rest, following = ""] = after.split(/[,;:.!?\n)]/);
  if (NO_START.test(mineBefore) || NO_START_AFTER.test(phrase + after) || PAST_FIRST.test(before)) return false;
  // "Books can be borrowed for 21 days" doesn't say from when.
  if (/\bby $|(?<!\b(?:good|open|valid|stands|offered|hold)\b.*)\bfor $/i.test(mineBefore) || NOT_READER.test(mineBefore + phrase.replace(/ \d.*$/, " "))) return false;
  // "You have a week to relax": a length of time with a use the list doesn't know.
  if (/\bhad (?:only |just )?$/i.test(before) || /\bwe (?:will|can) .* once you /i.test(before)) return false;
  if (HAVE_TIME.test(mineBefore + phrase) && /^ to /i.test(rest) && !MUST_ACT.test(rest)) return false;
  if (WE.test(mineBefore.split(/ (?:and|but) /).pop())) return WE_WAIT.test(mineBefore + phrase) || LOSES.test(sentence);
  return (
    LOSES.test(sentence) || MUST_ACT.test(`${mineBefore}${phrase}${rest}`.trim()) || (!/[a-z]/i.test(mineBefore) && MUST_ACT.test(following.trim()))
  );
};

/* ---------- limits with no length of time ---------- */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = `(?:${MONTHS.join("|")})`;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WEEKDAY = `(?:${WEEKDAYS.join("|")})`;
const monthEnd = (iso, months = 0) => addDays(addMonths(`${iso.slice(0, 7)}-01`, months + 1), -1);
const toSunday = (today) => (7 - parseDate(today).getUTCDay()) % 7;
const UNTIL = "(?:by|before|until|on|due(?: on| by)?|(?:no|not) later than|on or before)";
const HOUR = "(?:noon|midnight|\\d{1,2}(?::\\d\\d)? ?[ap]\\.?m(?:\\.|\\b(?!\\.))|(?:the )?(?:end|close) of (?:the |this )?(?:business day|day|business(?! day))\\b|(?:EOD|COB)\\b)";
// "5 pm on January 15", "noon tomorrow", "Friday by noon": the day beside the hour is the deadline, not today.
const ZONE = "(?: \\(?(?:[ECMP][SD]?T|GMT|UTC|CET|(?:eastern|central|mountain|pacific|local)|[a-z]+(?= (?:(?:standard|daylight) )?time))(?: (?:(?:standard|daylight) )?time)?\\)?)?";
const DAY_AHEAD = `(?!${ZONE},?(?: on| of)? (?:tomorrow|tonight|today|next|(?:this )?${WEEKDAY}|${MONTH} \\d|(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.? \\d|\\d|the (?:\\d|day|first|last)))`;
const DAY_BEHIND = `(?<!(?:tomorrow|${WEEKDAY}|${MONTH} \\d{1,2}|(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.? \\d{1,2}|\\d(?:st|nd|rd|th)|\\d/\\d{1,2}|, \\d{4}),? (?:at |by |before )?)`;
// [wording, today => first date, last date and, when it is another one, the date to show]
const NAMED = [
  [new RegExp(`\\b(?:(?:by |due )?(?:today|tonight)|immediately|asap|as soon as possible|right away|${DAY_BEHIND}(?:(?:by|before) )?${HOUR}${DAY_AHEAD})`, "gi"), (t) => [t, t]],
  [new RegExp(`\\b(?:${UNTIL} )?(?:${HOUR} )?tomorrow\\b`, "gi"), (t) => [addDays(t, 1), addDays(t, 1)]],
  [/\bthis week\b|\bend of (?:the |this )?week\b(?! \d)/gi, (t) => [t, addDays(t, toSunday(t))]],
  [/\b(?:by|over|this|due) (?:the |this )?weekend\b/gi, (t) => [t, addDays(t, toSunday(t))]],
  [/\bbefore (?:the |this )?weekend\b/gi, (t) => [t, addDays(t, toSunday(t)), addDays(t, Math.max(0, toSunday(t) - 2))]],
  [/\b(?:end of )?next week\b/gi, (t) => [addDays(t, toSunday(t) + 1), addDays(t, toSunday(t) + 7)]],
  [/\bthis month\b|\bend of (?:the |this )?month\b|\bmonth[- ]end\b/gi, (t) => [t, monthEnd(t)]],
  [/\b(?:end of )?next month\b/gi, (t) => [addMonths(`${t.slice(0, 7)}-01`, 1), monthEnd(t, 1)]],
  [/\bend of (?:the |this )?(?:calendar )?year\b/gi, (t) => [t, `${t.slice(0, 4)}-12-31`]],
];
const BY_WEEKDAY = new RegExp(
  `\\b(?:(?:${UNTIL}|this)(?: this)?(?: ${HOUR}(?: on)?,?)? (?:this )?(${WEEKDAYS.join("|")})|(${WEEKDAYS.join("|")}),? (?:by|before) ${HOUR})(?!\\w)(?!,? (?:the \\d|${MONTH}|\\d{1,2}(?!\\d|:|(?::\\d\\d)? ?[ap]\\.?m)))(?:,? (?:of )?next week\\b)?(?!,? (?:(?:of|after|following|preceding) |before (?!${HOUR})))`,
  "gi",
);
// "By the 15th", "by the first of the month", "due on the 5th of each month", "by the last day of the month".
const NEXT_WEEKDAY = new RegExp(`\\b(?:(?:${UNTIL}|this|due)(?: ${HOUR}(?: on)?,?)? )?next (${WEEKDAYS.join("|")})\\b(?!,? (?:the \\d|${MONTH}|\\d{1,2}(?!\\d|:|(?::\\d\\d)? ?[ap]\\.?m)))`, "gi");
const DAY_WORDS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth"];
const BY_DAY = new RegExp(
  `\\b${UNTIL}(?: ${HOUR}(?: on)?,?)?(?: ${WEEKDAY},?)? the (?:(\\d{1,2})(?:st|nd|rd|th)|(${DAY_WORDS.join("|")}|last)(?=(?: day)? of (?:the|this|each|every|next) month\\b|[.,;!?)\\n]|$))(?: day)?` +
    `(?: of (?:(the|this|each|every|next) )?month\\b)?(?! (?:of )?(?:${MONTH}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\b| (?:day|floor|grade|week|month|year|time|anniversary|semester|circuit|district|(?:calendar|business|working) day)\\b)(?!\\w)`,
  "gi",
);
const MONTH_NAME = new RegExp(`\\b${MONTH}\\b`, "i");
const HOLIDAYS = { "new year": "01-01", "new years day": "01-01", "new years eve": "12-31", "valentines day": "02-14", "independence day": "07-04", halloween: "10-31", "veterans day": "11-11", "christmas eve": "12-24", christmas: "12-25", "christmas day": "12-25" };
const BY_HOLIDAY = /\b(?:by|before|until|on|due) (new year(?:['\u2019]?s (?:day|eve))?|valentine['\u2019]?s day|independence day|halloween|veterans day|christmas(?: (?:day|eve))?)\b/gi;
const MONTH_EDGE = new RegExp(`\\b(?:${UNTIL} |at )(?:the )?(end|last day|first(?: day)?|start|beginning) of (${MONTHS.join("|")})(?:,? (\\d{4}))?\\b(?! \\d)`, "gi");
const HOLIDAY_NAME = new RegExp(BY_HOLIDAY.source, "i");
// "By mid-March" stands for the 15th, "early March" for the 5th and "late March" for its last day: [day, last day that fits].
const PART_DAYS = { early: [5, 10], mid: [15, 20], middle: [15, 20], late: [31, 31] };
const MONTH_PART = new RegExp(`\\b(?:${UNTIL}|due (?:in|around)) (?:the )?(early|mid|middle|late)(?: of |[ -])(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b(?:,? (\\d{4})\\b)?(?!\\.? ?\\d)`, "gi");
const MONTH_PART_NAME = new RegExp(MONTH_PART.source, "i");
/**
 * The days that a text names without a number, "the end of January" and "New Year's Day": `next` is the first one that
 * isn't behind, and `last` the one before it, when the text gives no year. "Mid-January" stands for more than one day, and
 * `to` is the last of them.
 */
export function namedDays(text, today) {
  const thisYear = Number(today.slice(0, 4));
  const days = (match, on, year) => {
    const next = year ? on(year) : on(on(thisYear) < today ? thisYear + 1 : thisYear);
    return { match, next, last: year ? null : on(Number(next.slice(0, 4)) - 1) };
  };
  return [
    ...[...text.matchAll(MONTH_EDGE)].map((match) => {
      const first = `-${String(MONTHS.indexOf(match[2].toLowerCase()) + 1).padStart(2, "0")}-01`;
      return days(match, (y) => (/first|start|beginning/i.test(match[1]) ? `${y}${first}` : monthEnd(`${y}${first}`)), Number(match[3]));
    }),
    ...[...text.matchAll(MONTH_PART)].map((match) => {
      const [day, to] = PART_DAYS[match[1].toLowerCase()];
      const month = String(MONTHS.findIndex((name) => name.startsWith(match[2].slice(0, 3).toLowerCase())) + 1).padStart(2, "0");
      const on = (y, d = day) => [`${y}-${month}-${String(d).padStart(2, "0")}`, monthEnd(`${y}-${month}-01`)].sort()[0];
      const found = days(match, on, Number(match[3]));
      return { ...found, to: on(Number(found.next.slice(0, 4)), to) };
    }),
    ...[...text.matchAll(BY_HOLIDAY)].map((match) => days(match, (y) => `${y}-${HOLIDAYS[match[1].toLowerCase().replace(/['\u2019]/g, "")]}`, 0)),
  ];
}
// Case counts: "may" and "march" are words, too.
const MONTH_WORD = new RegExp(`\\b(?:the )?(?:early|mid|middle of|late|(?:end|first|second|third|fourth|last)(?: \\w+)? of)[ -](${MONTHS.map((name) => name[0].toUpperCase() + name.slice(1)).join("|")})\\b(?! (?:i|we|you|be|not|the)\\b)(?!\\.? ?\\d{1,2}(?!\\d))`, "g");
/** The months that a deadline names with no day, "due the second Monday of March": the number of each and its wording. */
export const monthsNamed = (text) => String(text || "").split(/(?<=[.!?])\s+|\n{2,}/).filter((line) => /\b(?:by|before|until|due)\b/i.test(line)).flatMap((line) => [...line.replace(/\s+/g, " ").matchAll(MONTH_WORD)]).map(([wording, name]) => ({ month: MONTHS.indexOf(name.toLowerCase()) + 1, wording }));
const DAY_OF_DATE = new RegExp(`\\b(?:${WEEKDAY}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$`, "i");
const BY_EVENT = new RegExp(
  `\\b(?:(?:on or before|(?:no|not) later than|prior to|before|until|upon|as soon as|by the time) (?!(?:and|or|now|then|today|tomorrow|tonight|noon|midnight|next|${MONTH})\\b)(?=[a-z])` +
    `|by (?:(?:the|your) )?(?:(?:end|start|beginning|close|first day|last day|date|deadline)\\b|${MONTH}\\b(?!\\.? ?\\d)|(?:[\\w'\u2019-]+ ){0,2}?(?:hearing|trial|closing|interview|appointment|exam|departure|arrival|graduation|commencement|semester|quarter|break|holidays?|birthday|move-?(?:in|out)|date|day|eve|time)\\b)|(?:early|late|mid|end of|in) ?-?${MONTH}\\b(?!\\.? ?\\d)` +
    "|(?:the )?(?:\\d{1,3}(?:st|nd|rd|th)|first|second|third|fifth|tenth|thirtieth|last|very) (?:calendar |business |working )?day (?:of(?! ${MONTH})|after|following|from|before)\\b" +
    `|the ${WEEKDAY} (?:after|following|before|of) |(?:in|during) the (?:first|second|third|fourth|last) week of\\b|(?:by|before|in|during|until|due) (?:the )?week (?:\\d{1,2}|${ONES.slice(0, 16).reverse().join("|")})\\b|the (?:day|week|month|morning) (?:after|following|before|of(?! ${MONTH})|your|you|when|that|the|we|it)\\b|${UNTIL} ${WEEKDAY},? (?:(?:of|after|following|preceding) |before (?!${HOUR})))[^.,;:!?()\\n]{0,50}(?!\\w)`,
  "gi",
);

const MONTH_IN_PASSING = new RegExp(`^(?:in|early|late|mid) ?-?${MONTH}\\b`, "i");

/* ---------- Spanish, Vietnamese and Chinese ---------- */

// Only the most common wordings. A time or a limit they don't cover but mention stays with the note.
const FOREIGN_NUMBERS = {
  un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, sesenta: 60, noventa: 90,
  "m\u1ed9t": 1, hai: 2, ba: 3, "b\u1ed1n": 4, "n\u0103m": 5, "s\u00e1u": 6, "b\u1ea3y": 7, "t\u00e1m": 8, "ch\u00edn": 9, "m\u01b0\u1eddi": 10, "m\u01b0\u1eddi l\u0103m": 15, "hai m\u01b0\u01a1i": 20, "ba m\u01b0\u01a1i": 30, "s\u00e1u m\u01b0\u01a1i": 60,
  "\u4e00": 1, "\u4e24": 2, "\u4e09": 3, "\u56db": 4, "\u4e94": 5, "\u516d": 6, "\u4e03": 7, "\u516b": 8, "\u4e5d": 9, "\u5341": 10, "\u5341\u4e94": 15, "\u4e8c\u5341": 20, "\u4e09\u5341": 30, "\u516d\u5341": 60,
};
const FOREIGN_WORDS = Object.keys(FOREIGN_NUMBERS).sort((a, b) => b.length - a.length).join("|");
const FOREIGN = new RegExp(
  `(?:(?<!\\d)(\\d{1,3}|(?<![a-z\u00c0-\u1ef9]|th\u1ee9 )(?:${FOREIGN_WORDS})) ?|(?<=[\\p{L} ]))(?:\\) )?(?:(d[i\u00ed]as?|ng\u00e0y(?! \\d)|\u4e2a?\u5de5\u4f5c\u65e5|\u5929|(?<!\u6708 ?\\d{0,2})\u65e5\u5185)|(semanas?|tu\u1ea7n|\u4e2a?(?:\u5468|\u661f\u671f)(?![\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u65e5\u5929]))|(mes(?:es)?|th\u00e1ng(?! \\d)|\u4e2a\u6708)|(horas?|gi\u1edd|\u4e2a?\u5c0f\u65f6))( h[a\u00e1]biles| l\u00e0m vi\u1ec7c)?(?!\\p{L}{0,20}[a-z])`,
  "giu",
);
const FOREIGN_SPAN = /(?:\b(?:dentro de|plazo de|en|tienen?|trong|c\u00f3)(?: \p{L}+){0,2} |\u5728)$/iu; // "en unos d\u00edas"
const FOREIGN_AFTER = /^\u5185? ?(?:(?:naturales|calendario|consecutivos|contados|siguientes|posteriores) )*(?:despu[e\u00e9]s|a partir|antes|desde|tras|siguientes|posteriores|de (?:la|su|haber|recibir)\b|del\b|sau\b|k\u1ec3 t\u1eeb|t\u00ednh t\u1eeb|t\u1eeb\b|tr\u01b0\u1edbc|\u4e4b?[\u540e\u524d])/iu;
const FOREIGN_BEFORE = /(?:(?:despu[e\u00e9]s de|\btras|una vez|\bcuando|a partir de|\bdesde|\bsau khi|k\u1ec3 t\u1eeb|t\u00ednh t\u1eeb|\bkhi)\b[^.;\n]*|[\u540e\u524d](?:\u7684|\uff0c)?)$/iu;
const FOREIGN_TODAY = /\b(?:hoy|ahora|est[ae] (?:carta|aviso|notificaci[o\u00f3]n|mensaje|correo))\b|h\u00f4m nay|b\u00e2y gi\u1edd|(?:th\u01b0|th\u00f4ng b\u00e1o|email) n\u00e0y|\u4eca\u5929|\u73b0\u5728|\u672c(?:\u4fe1|\u901a\u77e5|\u90ae\u4ef6)/iu;
const FOREIGN_LIMIT = /(?:\b(?:al (?=(?:terminar|finalizar|vencer|concluir|recibir|llegar|mudarse|salir)\b)|antes de(?:l)?|a m[a\u00e1]s tardar(?: el)?|hasta(?: el)?|para el|vence el)|tr\u01b0\u1edbc(?: khi| ng\u00e0y)?|ch\u1eadm nh\u1ea5t(?: l\u00e0)?|tr\u1ec5 nh\u1ea5t(?: l\u00e0)?|h\u1ea1n ch\u00f3t(?: l\u00e0)?|\u6700\u8fdf|\u4e0d\u665a\u4e8e|\u622a\u6b62(?:\u65e5\u671f)?(?:\u662f|\u4e3a)?) ?([^.,;:!?()\n\uff0c\u3002\uff1b]{1,50})|([^.,;:!?()\n\uff0c\u3002\uff1b]{1,20})(?:\u4e4b\u524d|\u4ee5\u524d|(?<![\u76ee\u5f53\u4ece\u5148\u4e4b\u4ee5])\u524d(?![\u5f80\u53f0\u9762\u540e]))/giu;
const FOREIGN_TOMORROW = /(?<!\b(?:la|por la|de la) )(?<!\p{L})ma\u00f1ana(?!\p{L})|ng\u00e0y mai(?!\p{L})|\u660e\u5929/giu;
const FOREIGN_MEET = /\b(?:cita|entrevista|audiencia|examen)\b|h\u1eb9n|ph\u1ecfng v\u1ea5n|\u9762\u8c08|\u9884\u7ea6|\u9762\u8bd5/iu;
const FOREIGN_WEEKDAYS = [
  /^(?:el |este |pr\u00f3ximo )*domingo|ch\u1ee7 nh\u1eadt|(?:\u5468|\u661f\u671f)[\u65e5\u5929]/iu, /^(?:el |este |pr\u00f3ximo )*lunes|th\u1ee9 (?:hai|2)|(?:\u5468|\u661f\u671f)\u4e00/iu,
  /^(?:el |este |pr\u00f3ximo )*martes|th\u1ee9 (?:ba|3)|(?:\u5468|\u661f\u671f)\u4e8c/iu, /^(?:el |este |pr\u00f3ximo )*mi[e\u00e9]rcoles|th\u1ee9 (?:t\u01b0|4)|(?:\u5468|\u661f\u671f)\u4e09/iu,
  /^(?:el |este |pr\u00f3ximo )*jueves|th\u1ee9 (?:n\u0103m|5)|(?:\u5468|\u661f\u671f)\u56db/iu, /^(?:el |este |pr\u00f3ximo )*viernes|th\u1ee9 (?:s\u00e1u|6)|(?:\u5468|\u661f\u671f)\u4e94/iu,
  /^(?:el |este |pr\u00f3ximo )*s[a\u00e1]bado|th\u1ee9 (?:b\u1ea3y|7)|(?:\u5468|\u661f\u671f)\u516d/iu,
];
const FOREIGN_ACT =
  /\b(?:debe[ns]?|deber[a\u00e1]n?|tienen?|puede[ns]?|plazo|vence|pague|presente|entregue|env[i\u00ed]e|responda|firme|complete|devuelva|l\u00edmite)\b|ph\u1ea3i|c\u1ea7n|h\u1ea1n|vui l\u00f2ng|\bxin\b|n\u1ed9p|\u0111\u1ec3|[\u60a8\u4f60]\u6709|\u8bf7|\u5fc5\u987b|\u987b|\u5e94|\u622a\u6b62|\u9700/iu;
const FOREIGN_SENDER = /\b\p{L}{1,20}(?:emos|amos|imos)\b|propietario|arrendador|oficina|agencia|empleador|ch\u00fang t\u00f4i|ch\u1ee7 nh\u00e0|v\u0103n ph\u00f2ng|\u6211\u4eec|\u623f\u4e1c|\u529e\u516c\u5ba4/iu;
// A promise ("le enviaremos", "ch\u00fang t\u00f4i s\u1ebd g\u1eedi", "\u6211\u4eec\u4f1a"), a past fact ("hace 10 d\u00edas") or how long a course lasts.
const FOREIGN_PROMISE = /\b(?:enviar|responder|contestar|contactar|llamar|revisar|procesar|notificar)emos\b[^.,;\n]*$|(?:ch\u00fang t\u00f4i|v\u0103n ph\u00f2ng) s\u1ebd (?:g\u1eedi|tr\u1ea3 l\u1eddi|li\u00ean h\u1ec7|xem x\u00e9t|g\u1ecdi)[^.,;\n]*$/iu;
const FOREIGN_PAST = /\bhace(?: (?:unos|m\u00e1s de))? $|(?:\bcursos?|\bclases?|\bprograma|\beventos?) dura(?:n|r\u00e1)? $|(?:kh\u00f3a h\u1ecdc|ch\u01b0\u01a1ng tr\u00ecnh) k\u00e9o d\u00e0i $|(?:\u8bfe\u7a0b|\u9879\u76ee|\u6d3b\u52a8)\u4e3a\u671f ?$/iu;
const FOREIGN_THREAT = /\b(?:si|no)\b|n\u1ebfu|kh\u00f4ng|\u5982\u679c|\u82e5|\u5426\u5219|\u4e0d/iu;
const foreignNotYours = (before, after, sentence) =>
  FOREIGN_PAST.test(before) ||
  (/\u0111\u00e3 \u0111\u01b0\u1ee3c [^.;\n]*$/iu.test(before) && /^ tr\u01b0\u1edbc[.!]?$/iu.test(after.trimEnd())) ||
  (!FOREIGN_THREAT.test(sentence) &&
    (FOREIGN_PROMISE.test(before) || (/\u6211\u4eec(?:\u4f1a|\u5c06)\u5728 ?$/u.test(before) && /^\u5185? ?(?:\u56de\u590d|\u7b54\u590d|\u8054\u7cfb|\u5904\u7406|\u5ba1\u6838|\u5bc4)/u.test(after))));
// The reader is told to act, even in a sentence that names an office.
const FOREIGN_ORDER = /\b(?:pague|presente|entregue|env[i\u00ed]e|responda|firme|complete|devuelva|traiga|lleve|vaya|venga|vuelva|acuda|llame)\b|vui l\u00f2ng|\bxin\b|h\u00e3y|\u8bf7|\u5fc5\u987b/iu;
const foreignActs = (sentence) => FOREIGN_ACT.test(sentence) && !FOREIGN_SENDER.test(sentence);

/* ---------- reading a text ---------- */

const SENTENCE_STOP = new RegExp(`(?<!\\b[A-Z])[.!?]${NO_STOP}\\s`, "g");

/**
 * Every deadline a text gives in relative words. `windows` count from today: any date in [from, to] fits, and up to
 * `longest` for a range such as "1-2 weeks" (`to` leaves two days for a holiday after business days; `due` doesn't).
 * `elsewhere` counts from a date the code can't place, so no date can be checked. Both carry the email's `wording`, its
 * place in the text, a `core` that finds the same time in a quote, and `sure` when the reader is told to act. A window
 * is `anchored` when its sentence names an event ("Prior to the hearing, ..."), so today may not be its start, and `given` when
 * the email itself says that it counts from today ("10 days from today", "of receiving this letter"). One that is
 * `written` names its month ("by the end of March") and has no start. `letterDay` is the day that the letter gives for
 * itself: "within 30 days of this letter" counts from there and is in `elsewhere`, with its `date` and `letter: true`.
 */
export function relativeDeadlines(text, today, letterDay = null) {
  // One character per run of spaces. The breaks that are left end a line, a list item or a paragraph.
  const lines = unwrap(text).replace(/\s+/g, (gap) => (gap.includes("\n") ? "\n" : " "));
  const flat = lines.replace(/\n/g, " ");
  // The stop in "U.S. " or "Jan. 8" doesn't end a sentence.
  const stops = [0, ...[...lines.matchAll(SENTENCE_STOP)].map((m) => m.index + 2), lines.length];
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
    !ownedBySender(before, span, after, sentence) && !isPast(before, after, span) && !(REFUND.test(before) && NO_ACTION.test(next));

  // A letter that writes an earlier date may be days old, so "this letter" isn't today.
  const dated = datesIn(flat).some((d) => d.y && d.m && `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` < today);
  const yesterday = /\byesterday\b/i.test(flat) ? addDays(today, -1) : today;
  for (const match of flat.matchAll(SPAN)) {
    const [phrase, opener, next, count, longer, joint, kind, unitWord] = match;
    const place = around(match.index, phrase.length);
    const { before, after } = place;
    const have = HAVE.test(opener || "");
    const vague = !count && !next && /^within \w+s$/i.test(phrase); // "within days"
    if (!count && !vague && !(WITHIN.test(opener || "") && (next || /^(?:within|inside) the /i.test(phrase)))) continue; // "the day after", "a school week"
    const span = { opener, have, count, joint, phrase, unit: unitWord || "" };
    if (isAmount(before, span, after) || (/\d(?:st|nd|rd|th) day$/i.test(phrase) && datesIn(phrase + after.slice(0, 20)).some((d) => d.m))) continue;
    taken.push([match.index, match.index + phrase.length]);
    if (!mine(place, span)) continue;
    const unit = UNIT[unitWord.toLowerCase()] || unitWord.toLowerCase();
    const n = countOf(count || "a");
    const found = { index: match.index, end: match.index + phrase.length, core: vague ? phrase.toLowerCase() : `${n} ${unit}`, limit: true };
    const rest = flat.slice(found.end, found.end + 200);
    const from = COUNTED_FROM.exec(rest) || STARTS_AT.exec(rest);
    const now = from && FROM_TODAY.exec(rest);
    const written = from ? datesIn((NEXT_DATE.exec(rest.slice((now || from)[0].length)) || [""])[0]) : [];
    if (now) taken.push([found.end, found.end + now[0].length]); // the "today" in "10 days from today"
    if (letterDay && letterDay < today && !vague && now && !written.length && FROM_THIS.test(now[0]) && !ON_RECEIPT.test(now[0])) {
      const days = /business|working|court|school/i.test(kind) || /^weekday/i.test(unitWord);
      const date = addSpan(letterDay, longer ? Math.min(n, countOf(longer)) : n, unit, days && /day|hour/.test(unit));
      elsewhere.push({ ...found, sure: false, date, start: letterDay, letter: true, wording: phrase + now[0] });
      continue;
    }
    if (vague || (from && (written.length ? !datesOk(today, written) : !now))) {
      // "Within 30 days from January 4": the email gives the start, so the date can be worked out.
      const start = !vague && written.length ? nearest(written[0], today) : null;
      const back = /^ (?:before|prior|ahead|earlier|in advance|beforehand)/i.test(rest);
      const days = /business|working|court|school/i.test(kind) || /^weekday/i.test(unitWord);
      const date = !start || (back && days) ? null : addSpan(start, back ? -n : n, unit, days && /day|hour/.test(unit));
      elsewhere.push({ ...found, sure: false, ...(date && { date, start }), wording: vague ? phrase : phrase + (now ? now[0] : /^(?:[^.,;:!?()]|\.(?=\S)){0,60}(?!\w)/.exec(rest)[0]).trimEnd() });
      continue;
    }
    const business = /business|working|court|school/i.test(kind) || /^weekday/i.test(unitWord);
    const known = !kind || /^(?:(?:business|working|court|school|calendar|consecutive|full|more|additional|extra) )+$/i.test(kind);
    const sizes = [n, longer ? countOf(longer) : FEW.test(count) ? 7 : n];
    const half = /\bhalf $/i.test(before) && HALF[unit];
    const more = /^ and a half\b/i.test(after) && HALF[unit] - (unit === "week" ? 1 : 0); // "a week and a half" is 10 days
    const base = more ? addDays(today, more) : today;
    const due = half ? addDays(today, half) : addSpan(base, Math.min(...sizes), unit, business && /day|hour/.test(unit));
    // Two days are left for a holiday.
    const slack = (k) => (business && /day|hour/.test(unit) ? addDays(base, Math.ceil(((unit === "hour" ? Math.ceil(k / 8) : k) * 7) / 5) + 2) : addSpan(base, k + (more && unit === "day" ? 1 : 0), unit, false));
    const anchored = !from && ((STARTED_BY.test(before) && !FROM_THIS.test(before)) || STARTS_LATER.test(after));
    const sure = known && !anchored && !STARTS_ONCE_SENT.test(before) && !MOVED.test(place.sentence) && readerActs(before, phrase, after, place.sentence);
    if (anchored) elsewhere.push({ ...found, sure: false, wording: phrase });
    windows.push({ ...found, from: yesterday, due, to: slack(Math.min(...sizes)), longest: slack(Math.max(...sizes)), sure, anchored, given: Boolean(now) && !dated && !/\bdate of\b/i.test(now[0]), wording: now ? phrase + now[0] : phrase });
  }

  const free = (index, end) => !taken.some(([a, b]) => index < b && end > a);
  const named = (match, [from, to, due = to], limit, unclear = false) => {
    const end = match.index + match[0].length;
    if (!free(match.index, end)) return;
    const place = around(match.index, match[0].length);
    if (!mine(place, { named: true, opener: "", phrase: match[0] })) return;
    const sure = !unclear && readerActs(place.before, match[0], place.after, place.sentence);
    // "Bring it tomorrow" and "Pay this week" are limits when they tell the reader to act.
    const asked = sure && /^(?:tomorrow|tonight|this (?:week|month)|next (?:mon|tues|wednes|thurs|fri|satur|sun)day)$/i.test(match[0]);
    windows.push({ index: match.index, end, core: match[0].toLowerCase(), limit: limit || asked, part: unclear && MONTH_PART_NAME.test(match[0]), from, due, to, longest: to, sure, given: /\b(?:today|tonight)\b/i.test(match[0]), written: MONTH_NAME.test(match[0]) || HOLIDAY_NAME.test(match[0]), wording: match[0] });
  };
  for (const [pattern, range] of NAMED) for (const match of flat.matchAll(pattern)) named(match, range(today), /\b(?:end|close|by|before|until|on|due|than|EOD|COB)\b/i.test(match[0]));
  const onWeekday = (day) => addDays(today, (day - parseDate(today).getUTCDay() + 7) % 7 || 7);
  const nextWeek = (day) => addDays(today, toSunday(today) + (day || 7));
  for (const match of flat.matchAll(BY_WEEKDAY)) {
    const day = WEEKDAYS.indexOf((match[1] || match[2]).toLowerCase());
    if (/next week$/i.test(match[0])) named(match, [today, nextWeek(day)], true);
    else named(match, [today, onWeekday(day)], true);
  }
  // "Next Friday" can be either of two. The earlier one shows, with the note.
  for (const match of flat.matchAll(NEXT_WEEKDAY)) {
    const day = WEEKDAYS.indexOf(match[1].toLowerCase());
    const later = nextWeek(day);
    const soon = onWeekday(day);
    named(match, [today, later > soon ? later : soon, soon], /^(?!next)/i.test(match[0]), later !== soon);
  }
  for (const match of flat.matchAll(BY_DAY)) {
    const [, digits, word = "", which] = match;
    const day = word.toLowerCase() === "last" ? 31 : Number(digits) || DAY_WORDS.indexOf(word.toLowerCase()) + 1;
    if (day < 1 || day > 31) continue;
    const inMonth = (k) => [monthEnd(today, k), `${monthEnd(today, k).slice(0, 8)}${String(day).padStart(2, "0")}`].sort()[0];
    const start = /next/i.test(which) ? 1 : 0;
    named(match, [today, inMonth(start) < today ? inMonth(start + 1) : inMonth(start)], true);
  }
  // "By the last day of January", "at the end of March 2027", "by mid-March".
  for (const { match, next, to } of namedDays(flat, today)) named(match, to ? [today, to, next] : [today, next], true, Boolean(to));

  const written = foreignDates(flat);
  for (const match of flat.matchAll(FOREIGN)) {
    const [phrase, digits, , week, month, hour, business] = match;
    const end = match.index + phrase.length;
    if (!free(match.index, end) || written.some((d) => match.index < d.end && end > d.index)) continue;
    const { before, after, sentence } = around(match.index, phrase.length);
    const found = { index: match.index, end, core: phrase.toLowerCase(), limit: true, sure: false, wording: phrase.trim() };
    const near = FOREIGN_BEFORE.exec(before)?.[0] || "";
    const event = FOREIGN_AFTER.exec(after);
    if (!digits && !FOREIGN_SPAN.test(before)) continue;
    taken.push([match.index, end + (event?.[0].length || 0)]);
    if (foreignNotYours(before, after, sentence)) continue;
    if (!digits || ((event || near) && !FOREIGN_TODAY.test(near + after.slice(0, 60)))) {
      elsewhere.push(event ? { ...found, wording: phrase + /^[^.,;:!?()\n\uff0c\u3002\uff1b]{0,60}(?!\w)/.exec(after)[0].trimEnd() } : found);
      continue;
    }
    const days = business || /\u5de5\u4f5c\u65e5/.test(phrase);
    const count = Number(digits) || FOREIGN_NUMBERS[digits.toLowerCase()];
    if (!count) continue; // "0 días"
    const to = addSpan(today, count, week ? "week" : month ? "month" : hour ? "hour" : "day", Boolean(days));
    windows.push({ ...found, sure: foreignActs(sentence), given: Boolean(event || near) && !dated, from: today, due: to, to: addDays(to, days ? 2 : 0), longest: addDays(to, days ? 2 : 0) });
  }
  for (const match of flat.matchAll(FOREIGN_LIMIT)) {
    const index = match.index;
    const end = index + match[0].length;
    if (!free(index, end) || written.some((d) => index < d.end && end > d.index) || datesIn(match[0]).length) continue;
    if (/^(?:las? \d|para el )/i.test(match[0].replace(/^antes de /i, "")) && datesIn(around(index, match[0].length).sentence).length) continue; // "antes de las 5 p. m. del 7 de enero"
    const day = FOREIGN_WEEKDAYS.findIndex((pattern) => pattern.test((match[1] || match[2]).trim()));
    const wording = match[0].trim();
    const found = { index, end, core: wording.toLowerCase(), limit: true, wording };
    if (day < 0) {
      elsewhere.push({ ...found, sure: false });
      continue;
    }
    // "\u4e0b\u5468\u4e94" and "th\u1ee9 s\u00e1u tu\u1ea7n sau" are in next week; "el pr\u00f3ximo viernes" can be either Friday.
    const said = match[1] || match[2];
    const inNextWeek = /\u4e0b\u4e2a?(?:\u5468|\u661f\u671f)|tu\u1ea7n (?:sau|t\u1edbi)/iu.test(said);
    const either = /pr\u00f3ximo|que viene|pr\u00f3xima semana/iu.test(said) || /\u4e0b\u4e0b/u.test(said);
    const due = inNextWeek ? nextWeek(day) : onWeekday(day);
    const to = either && addDays(due, 7) > nextWeek(day) ? addDays(due, 7) : either ? nextWeek(day) : due;
    windows.push({ ...found, sure: !either && foreignActs(around(index, match[0].length).sentence), from: today, due, to, longest: to });
  }
  for (const match of flat.matchAll(FOREIGN_TOMORROW)) {
    const index = match.index;
    const end = index + match[0].length;
    if (!free(index, end) || windows.some((w) => index < w.end && end > w.index)) continue;
    const { sentence } = around(index, match[0].length);
    const day = addDays(today, 1);
    windows.push({ index, end, core: match[0].toLowerCase(), limit: foreignActs(sentence) || FOREIGN_ORDER.test(sentence) || FOREIGN_MEET.test(sentence), sure: foreignActs(sentence), from: day, due: day, to: day, longest: day, wording: match[0] });
  }
  // "Before your arrival", "by the end of the semester": only where the sentence has no length of time.
  const spots = [...taken, ...windows.map((w) => [w.index, w.end])];
  for (const match of flat.matchAll(BY_EVENT)) {
    const place = around(match.index, match[0].length);
    const start = stops[at];
    if (spots.some(([a]) => a >= start && a < stops[at + 1]) || datesIn(match[0]).length) continue;
    if (!mine(place, { named: true, opener: "", phrase: match[0] })) continue;
    // "We send the bill in July" is a month in passing, unless the clause tells the reader to act in it.
    if (MONTH_IN_PASSING.test(match[0]) && !readerActs(place.before, match[0], place.after, place.sentence)) continue;
    const wording = match[0].trimEnd();
    if (DAY_OF_DATE.test(wording) && datesIn(wording.slice(-9) + place.after.slice(0, 20)).length) continue; // "no later than Friday, January 8", "end of day Jan. 8"
    elsewhere.push({ index: match.index, end: match.index + wording.length, core: wording.toLowerCase(), limit: true, sure: false, wording });
  }
  return { windows, elsewhere };
}

/** The note a card carries when the code can't confirm the date or that the reader is the one who must act. */
export const checkNote = (wording) => `Check this date: the email counts it as "${wording}".`;
/** The note for a time that counts from today only because the email names no other start. */
export const startNote = (wording, today) => `Check this date: "${wording}" is counted from today, ${today}.`;
/** The note for a day without a year that was put in the year ahead: `last` is the one that passed. */
export const yearNote = (last) => `Check this date: the email gives no year, so it can also mean ${last}.`;
/** The note for a numeric date that reads two ways: `dates` are both readings. */
export const orderNote = (wording, dates) => `Check this date: "${wording}" can mean ${dates.join(" or ")}.`;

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
