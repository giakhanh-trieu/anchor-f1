// Offline agent pipeline: deterministic date extraction, grounding and derivation, no network.
import { RULES, RULE_BY_ID } from "../data/rules.js";
import { addDays, addMonths, parseDate, fmt, todayISO, daysBetween, riskOf } from "./rules-engine.js";
import { PERSONA } from "../data/persona.js";
import { NO_STOP, foreignDates, numericDates, numericOrder, otherDays, unwrap } from "./ai-tasks.js";
import { checkNote, namedDays, orderNote, relativeDeadlines, startNote, yearNote } from "./relative-dates.js";

const isoOrNull = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

const MONTH_TOKEN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

// A yearless date that already passed this year is last year's only when its own clause says so: a past-tense
// event ("you moved on Dec 2") is past, while "last day to", "since your I-20 expires" or "must be signed by" are not.
const PAST_EVENT =
  /\b(moved|happened|occurred|completed|started|began|arrived|expired|graduated|ago|previously|met|talked|spoke|visited)\b|\b(?:was|were|has been|have been) (?:signed|received|submitted|approved|processed|issued|moved)\b|\b(?:you|we|they|he|she|i) signed\b/i;
// Words that can point either way ("since Dec 2", "as of Jan 1", "moving on Jan 5"): take the nearer occurrence.
const EITHER_WAY = /\b(since|as of|effective|last|previous|moving|moves|move)\b/i;
// A deadline word right before the date ("by", "due", "before") always means the next occurrence.
const DEADLINE_CUE = /\b(?:by|before|due(?: on| by)?|until|no later than|deadline(?: is)?)\s*(?:on\s*)?$/i;
const NEAR_PAST_DAYS = 183;
// A day of the last two months is that day, and not the one a year ahead. For the month after that the words decide, and
// either way there is a card whose note says so: in letters, a day 63 to 95 days back was as often the coming one.
const JUST_PASSED_DAYS = 62;
const IN_DOUBT_DAYS = 95;
// A day that is less than three months ahead is not read as one of last year on a past verb alone ("she said it was due").
const LONG_PAST_DAYS = 275;
// A late notice can also name a coming day ("PAST DUE: please pay by February 19"). Further back than this, the day is
// late only when the words right after it say so.
const LATE_DAYS = 200;
const IS_LATE = /^[^,;.]{0,60}\b(?:is|are|now|still|already) (?:overdue|past[- ]due|unpaid|late)\b|^ ?\((?:overdue|past[- ]due|late|unpaid)\)/i;
// Two to three months back, "please return the form by November 20" is over, and a permit or a lease comes up again.
const ASKED_BY = /\b(?:please|return|send|submit|pay)\b[^.;]*\bby $/i;
const COMES_UP = /\b(?:permits?|enrollment|ead|leases?|registration|expir\w+|renew\w*)\b/i;
// "The old forms were due November 20": the date was the deadline and is not pushed on to next year.
const WAS_DUE = /\b(?:was|were)(?: (?:originally|previously|first|initially))?(?: (?:due|set|scheduled|planned))?(?: (?:for|on|by|before))? $|\b(?:originally|previously) (?:(?:due|set|scheduled|planned) )?(?:(?:for|on|by) )?$/i;

// "Overdue since December 1", "you missed the December 1 deadline": gone, however long ago.
const OVERDUE = /\b(?:(?:overdue|past due|late|unpaid|outstanding|expired) (?:since|from|as of)(?: the)?|(?<!\b(?:i|we|he|she|if you) )missed (?:the|your|our|an?)|(?:was|were|had) to (?:(?!by\b)\w+ ){1,5}(?:by|before|on)) $/i;

// "Your bill was due March 5" is over, "the deadline was March 5" may be one that has moved, and "your hearing was
// scheduled for March 5" can lie ahead.
const WAS_OWED = /\b(?:was|were)(?: \w+)? due(?: (?:on|by|before))? $/i;
const WAS_SET = /\b(?:set|scheduled|planned)(?: (?:for|on|by|before))? $/i;
// "Your bill due July 20 is now overdue", "(PAST DUE)", and the milder "has not been paid".
const LATE = /\b(?:is|are|now|still|remains?|already|currently|and) (?:overdue|past[- ]due|unpaid)\b(?! (?:after|if|when|once|on|by|unless)\b)|\((?:overdue|past[- ]due|late|unpaid)\)|^\W*(?:overdue|past[- ]due)\b/i;
const NEVER_PAID = /\b(?:has|have)(?: still)?(?: not|n['’]t)(?: yet)? been (?:paid|received)\b|\b(?:never|not|haven['’]t|hasn['’]t|didn['’]t) (?:yet )?(?:paid|pay|received?)\b/i;
const PERHAPS = /\b(?:if|unless|when|once|or|will|would|any|becomes?)\b[^,;.]*$/i;
const OWED_ON = /(?<!\b(?:is|are|be) )\b(?:due|owed)(?: on| by| back)?:? $|\b(?:from|dated) $/i;
const OWED_THING = /^ (?:(?!and\b|or\b)[\w-]+ )?(?:payment|bill|rent|invoice|fee|balance|installment|charge|deposit|tuition|dues)\b/i;
/** "late" or "not paid" when the sentence says so about what was due on this date, and not only "if" it is late. */
function paidLate(sentence, date) {
  const before = sentence.slice(Math.max(0, date.index - 200), date.index);
  const after = sentence.slice(date.end, date.end + 200);
  if (!OWED_ON.test(before) && !WAS_DUE.test(before) && !OWED_THING.test(after)) return null;
  const near = `${before}${sentence.slice(date.index, date.end)}${after}`;
  const said = (pattern) => {
    const found = pattern.exec(near);
    return found && !PERHAPS.test(near.slice(0, found.index));
  };
  return said(LATE) || (WAS_DUE.test(before) && said(NEVER_PAID)) ? "late" : said(NEVER_PAID) ? "not paid" : null;
}

// For a day two to three months back, the verb before it decides: "we asked you to send it by November 30" is over, and
// "the form you received is due November 30" is not.
const PAST_VERB = /\b(?:was|were|had|did|asked|told|reminded|should have|thank(?:s| you) for)\b/gi;
const PAST_DONE = /(?<!\b(?:be|is|are|being|get|not) )\b(?:(?:re)?opened|closed|ended|lapsed|expired|passed|held|finished|received|sent|mailed|wrote|paid|returned|raised|met|visited|moved|completed|signed|submitted|arrived|happened|started|began)\b/gi;
const PRESENT_VERB = /\b(?:is|are|will|must|may|can|needs?|has to|have to|(?:re)?opens?|closes?|ends?|expires?|starts?|begins?|runs?|please|deadline)\b/gi;
const REPORTED = /\b(?:said|says|told|wrote|thought|heard|explained|mentioned|announced|reminded)\b/i;
const STILL_IS = /^[^.;]*\bstill (?:is|are|stands)\b(?! (?:unpaid|overdue|past))/i;
function verbIsPast(sentence, date) {
  const before = sentence.slice(Math.max(0, date.index - 200), date.index).split(/[.;](?= )/).pop();
  if (/^ (?:was|were|passed|has passed)\b|^,? (?:we|i|you|he|she|they|(?:the|your|our) [\w-]+) (?:was|were|had|did|wrote|sent|met|paid|held|gave|told|\w+ed)\b/i.test(sentence.slice(date.end))) return true;
  const last = (pattern) => [...before.matchAll(pattern)].pop()?.index ?? -1;
  return Math.max(last(PAST_VERB), DEADLINE_CUE.test(before) ? -1 : last(PAST_DONE)) > last(PRESENT_VERB);
}

// "24 hours for the week of December 7", "timesheets for December 16-31 are due January 4": the time something covers.
const COVERS = /\b(?:for|covering) (?:the )?(?:(?:week|month|pay period) (?:of|beginning|starting|ending) )?$/i;

/* ---------- a date that another one replaces, and dates that form a range ---------- */

// A date shown too early costs the reader nothing, and one shown too late costs the deadline. So the later of two dates
// counts only when the sentence says so: the change is done, or the days are a time to act in. In every other case the
// card has the earlier date, and its note quotes both.

const WEEKDAY_BEFORE = "(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,? )?(?:the )?";
const CHANGED = "(?:moved|extended|re-?scheduled|changed|pushed|postponed|delayed|shifted|switched|deferred|adjourned|continued|advanced|brought forward|re-?set|bumped|slipped|revised)";
// "The quiz moves from": told as a fact. "Extends from" and "continues from" only say how long something takes.
const CHANGES = "(?:moves|changes|shifts|re-?sets|slips|pushes|postpones|re-?schedules|delays|defers|adjourns|switches)";
// What can have its day moved. A bus route that "shifts from February 15 to February 19" is only away for those days.
const NAMED_DATE =
  "(?:date|deadline|exam|midterm|final|quiz|test|essay|paper|report|draft|project|assignment|homework|lab|practical|presentation|class|lecture|session|workshop|orientation|rehearsal|game|hearing|trial|closing|meeting|appointment|interview|review|inspection|visit|payment|installment|rent)s?";
const CHANGED_ES = "(?:cambi(?:[oó]|a|ado|ada)|extendi(?:[oó]|do|da)|extiende|ampl(?:i[oó]|ía|iado|iada)|aplaz(?:[oó]|a|ado|ada)|pospuso|movi[oó]|reprogram(?:[oó]|a|ado|ada))";
const CHANGED_CJK = "dời|gia hạn|hoãn|chuyển|lùi|改|延|推迟|顺延";
// The same verbs in any form: "can be extended", "to move", "an extension".
const CHANGE = `(?:\\b(?:mov(?:e[sd]?|ing)|exten(?:d(?:s|ed|ing)?|sions?)|re-?schedul\\w*|chang(?:e[sd]?|ing)|push(?:e[sd]|ing)?|postpon\\w*|delay(?:s|ed|ing)?|shift(?:s|ed|ing)?|switch(?:e[sd]|ing)?|defer\\w*|adjourn\\w*|continu(?:e|ed|ing)|advanced|br(?:ing(?:ing)?|ought) forward|re-?set(?:s|ting)?|bump\\w*|slip(?:s|ped)?|revis\\w*|${NAMED_DATE} went|${CHANGED_ES})|${CHANGED_CJK})`;
const FROM_OLD = new RegExp(`(?:\\bfrom|\\bdel?|\\bdesde|(?:^|\\s)từ(?: ngày)?|[从由自]) ?${WEEKDAY_BEFORE}$`, "iu");
const TO_NEW = /(?:\b(?:to|until|till|through|al?|hasta)|(?:^|\s)(?:sang|đến|thành)|[至到为])(?: (?:the|el|ngày|\w+day,?))*\s?$/iu;
// "Moved from", "extended the deadline from", but not "the rescheduled exams run from" or "was moved and is held from".
const CHANGE_BEFORE = new RegExp(`${CHANGE}(?:(?!\\b(?:and|but|runs?|held|is|are|will)\\b)[^;,，；]){0,60}$`, "iu");
const CHANGE_IN_GAP = new RegExp(`^(?!.*(?:\\b(?:and|but|y)\\b|[,;，；])).{0,60}${CHANGE}`, "iu");
const CHANGE_OF = new RegExp(`${CHANGE}(?: (?:the|our|your|his|her|their|this|that|\\w+day,?))* $`, "iu");
const ITS_NAME = /^ (?:[\w'’-]+ ){0,4}to (?:the |\w+day,? )*$/i;
const ALREADY = "(?: (?:now|also|just|since|already|recently|officially|all))*";
// A finished change is told in the past or present by a verb of its own: "we moved", "Judge Lin continued", "the quiz
// moves". "To move", "the rescheduled exams" and "the trial continued from" are no such verb.
const DONE = new RegExp(
  `(?<!\\b(?:to|to be|being|get|getting|the|an?|any|each) )(?:\\b(?:${CHANGED}|(?<=\\b${NAMED_DATE} )${CHANGES})\\b(?<!(?<!\\b(?:was|were|been) )continued(?= from\\b))|\\b${NAMED_DATE} went\\b)` +
    `|\\b(?:granted|gave|given|approved)\\b[^;,]*\\bextension\\b|\\b${CHANGED_ES}|${CHANGED_CJK}`,
  "iu",
);
// A condition, a wish, a choice or a refusal: the change isn't a fact, whatever its verb looks like.
const NOT_DONE = new RegExp(
  "\\b(?:can|could|might|would|should|if|unless|whether|upon|once|when|whenever|only|pending|subject to|under review|(?<!\\b(?:as|at|per|by) (?:(?:you|your|we|our|they|their) )?)(?:ask|request)\\w*|options?|eligible|able|propos\\w*|consider\\w*|not|never|no(?! longer| later)|den(?:y|ied)|refus\\w*|declin\\w*|reject\\w*)\\b" +
    "|\\b(?:in case|in the (?:case|event)|assuming|as (?:long|soon) as|the moment|(?:on|under) (?:the |one )?condition|depending|likely|probably|possibly|perhaps|maybe|tentative\\w*|willing|hop(?:e|es|ing)|provid(?:ed|ing) (?:that|you|your|the|an?)|(?:plan|expect|offer)(?:s|ed|ned|ning|ing)? to)\\b|\\?\\W*$" +
    "|n['’]t\\b|\\b(?:hav(?:e|ing)|need|want|get(?:ting)?|like|wish) (?:the|your|their|it|an?)\\b|\\bfor (?:an? )?\\$|\\b(?:si|no(?! longer| later)|puede|podr[ií]a|salvo)\\b|có thể|nếu|không|chưa|可以?(?=[延改推申])|能|如果|若|申请[延改推]|不|未|没有",
  "iu",
);
// "The website wrongly says", "some people think", "sent in error": somebody tells of a change that may not be one.
const DOUBTED = new RegExp(
  "\\b(?:wrong(?:ly)?|incorrect(?:ly)?|mistaken?(?:ly)?|erroneous(?:ly)?|(?:in|by|an) (?:error|accident)|accidentally|untrue|not true|false(?:ly)?|fake|hoax|scam|hacked|prank|supposedly|allegedly|rumou?rs?|claim(?:s|ed|ing) (?:that|the|your|our|it)|(?:think|thinks|thought|believe[sd]?|assum(?:e|es|ed)|heard|guess(?:es|ed)?)\\b|revers(?:e|ed|es|ing)|undone|undid|rescind\\w*|revoked?|retract\\w*|nothing (?:has )?changed|has(?:n['’]t| not) changed|vacat(?:ed|es|ing)|set aside|(?:tak(?:e|es|en|ing)|took) back|withdr[ae]w(?:n|s|ing)?|scratch that|never ?mind|(?:chang|switch|mov)ed (?:it )?(?:right )?back(?= *(?:[.,;!]|again|to (?:the )?(?:old|first|original)|$))|(?:is|are|it['’]s|then(?: \\w+)?) (?:now )?back (?:on|to)|according to (?!our|your))\\b" +
    "|\\b(?:my|an?|another|some|one|somebody|someone|people|they|he|she|friends|classmates)\\b(?: [\\w'’-]+){0,5} (?:says?|said|tells?|told (?:me|us)|wrote|writes|posted|texted|mentioned|thinks?)\\b" +
    "|\\b(?:ignore|disregard)\\b[^.;,]*\\b(?:that|which|saying|says|said|about|claiming)\\b|\\bpor error\\b|\\bequivocad\\w+|\\bfals[oa]\\b|\\brumor|nhầm|tin đồn|谣言|误传|不实|错误|听说",
  "iu",
);
// The sentence after may take the change back: "That was an error", "Please disregard that message."
const TAKEN_BACK =
  /^\W*(?:(?:that|this|it|the (?:change|message|e-?mail|notice|announcement|extension)) (?:was|is|has been|turned out)\b[^.]*\b(?:error|mistake|mistaken|wrong|incorrect|false|untrue|not true|reversed|cancell?ed|withdrawn|retracted|denied|rejected|revoked|prank|typo)\b|(?:please )?(?:disregard|ignore) (?:that|this|it|the)\b|(?:it|this|that|they|we) (?:has|have|did|was|were|is)(?:n['’]t| not)\W*$|(?:we|they) (?:have |has )?(?:since |then )?(?:reversed|cancell?ed|withdrew|rescinded|undid|retracted)\b|the (?:first|original|old|earlier) (?:date|deadline) (?:still )?(?:applies|stands|holds|counts|is (?:right|correct)))/i;
// A change for law students, a roommate, another section or last year may leave the reader out.
const PEOPLE =
  "(?:students|applicants|members|residents|patients|tenants|employees|workers|customers|clients|families|parents|athletes|veterans|seniors|juniors|sophomores|freshmen|undergraduates|undergrads|graduates|transfers|majors|minors|instructors|teachers|faculty|drivers|owners|renters|borrowers|taxpayers|filers|businesses|jurors|volunteers|interns|nurses|doctors|staff|coaches|managers|contractors|vendors|landlords|homeowners|farmers|professors|researchers|scholars|visitors|sellers|providers|households|companies|corporations|nonprofits|organizations)";
const WHOLE_AUDIENCE = "(?:students|applicants|residents|members|customers|patients|tenants)";
const FOR_OTHERS = new RegExp(
  `\\b(?!(?:all|every|both|our|the|you|dear|attention|hi|hello|to|for|and|as) )[\\w-]+ ${PEOPLE}\\b(?!:)` +
    `|(?<!\\bexcept )\\bfor (?!${WHOLE_AUDIENCE}\\b)${PEOPLE}\\b|\\bfor (?!your\\b|all\\b|every)(?:[\\w-]+ ){1,2}accounts\\b|^\\W*${PEOPLE} (?:at|from|in|of|on|who|with)\\b` +
    "|\\bhad (?:its|their|his|her) [^.;,]*?\\b(?:moved|changed|pushed|extended|postponed|rescheduled|delayed)\\b" +
    "|\\b(?:my|his|her|their|your) (?!(?:account|class|course|section|lab|team|group|case)['’])[\\w-]+['’]s\\b" +
    "|\\b(?<!\\byour )(?:(?:section|group|cohort|team|division|track) (?:\\d+|[A-Z])\\b|(?:morning|afternoon|evening|night|other|another|online|honors|advanced|remote|weekend) (?:section|class|group|session|shift|cohort))" +
    "|\\blast (?:year|semester|term)\\b|\\bin (?:19|20)\\d\\d\\b",
  "i",
);
// "The Oakland office moved its deadline": one place of several.
const OTHER_PLACE = /\b[Tt]he [A-Z][a-z]+ (?:[A-Z][a-z]+ )?(?:office|campus|branch|location|store|clinic|site)\b[^.;]*\bits\b/;
// "We extended our office hours from February 8 to February 19" tells how long, and moves no date.
const LASTS = /\b(?:hours|shifts(?= (?:are|were|have)\b)|traffic|trains?|buses|bus routes?|detours?|closures?|(?:service|access)(?= (?:is|was|are|will|has)\b))\b/i;
// "Extended to March 1 for graduate students" says so after the date.
const FOR_SOME = /^,? (?:but )?(?:only )?for (?!(?:all|every|everyone|the (?:whole|entire)|this|your)\b)[a-z]/i;
// "With a doctor's note, the exam was moved": only with the note. "With apologies" asks for nothing.
const ON_TERMS = /^\W*with(?:out)? (?!(?:(?:our|my|many|much|great|deep|sincere\w*) )*(?:apolog|regret|thanks|sympathy|pleasure|sadness)|the new |(?:the |this |more )*(?:heavy |winter )?(?:snow|storm|rain|weather|strike|holiday)\b)[^,]*, /i;
// "The quiz moves from Monday to Friday" is news when nothing stands before or after it. "After an appeal, the deadline
// moves", "the fee changes ... the moment your papers clear": the rest of the sentence says on what terms.
const PRESENT = new RegExp(`\\b${NAMED_DATE} ${CHANGES}\\b`, "i");
const LED_IN = /^\W*(?:after|before|by|for|given|in|on|under|upon|with|without|once|when)\b[^,]*, /i;
const MORE_AFTER = /^,? (?!(?:and|at|because|but|due to|in (?:room|the)|so|starting|this (?:year|term|semester)|for (?:all|everyone|everybody|every \w+))\b)[a-z]/i;
const onTerms = (clause, after) => ON_TERMS.test(clause) || (PRESENT.test(clause) && (LED_IN.test(clause) || MORE_AFTER.test(after)));
const notDone = (text) => NOT_DONE.test(text) || DOUBTED.test(text) || /\bmay\b(?! \d)/.test(text);

// Words that name no subject of their own, so "The old deadline" and "Rent is due" can be about the same thing.
const NO_SUBJECT = new Set(
  ("a an the this that these those it its is are was were be been has have had will now still also just but and so or then your our my we you i they us me to of for on in at by with from as until please note " +
    "date dates deadline deadlines due day time new old previous prior former original earlier first latest correct corrected correction right updated revised changed moved extended pushed postponed rescheduled reset set back instead " +
    "email e-mail mail message note notice letter flyer website site page post reminder announcement announced said says stated listed told last no longer disregard ignore please submit submitted turn turned hand handed send sent pay paid file filed in " +
    "about regarding listing must need needs should if there here do don t not never " +
    "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december").split(" "),
);
const subjectWords = (text) => text.toLowerCase().replace(/['’]s\b/g, "").match(/\p{L}[\p{L}-]*|\d+/gu)?.filter((word) => !NO_SUBJECT.has(word)) || [];
const MARK = /^(?:\d+|[a-z])$/;
/** Whether two texts can be about one duty: one of them names no subject, or they share a word and no number tells them apart. */
function sameDuty(a, b) {
  const [one, two] = [subjectWords(a), subjectWords(b)];
  const [markOne, markTwo] = [one, two].map((words) => words.filter((word) => MARK.test(word)).join(" "));
  if (markOne && markTwo && markOne !== markTwo) return false;
  return !one.length || !two.length || one.some((word) => !MARK.test(word) && two.includes(word));
}
// Between a date and its change no other duty starts: "the February 18 deadline was extended to", but not
// "by February 9 because the cleanup was moved to" and not "February 12 while part B is now due".
const NEW_SUBJECT = /(?<!\p{L})(?:because|since|as|while|whereas|though|although|when|where|after|before|that|which|who|or|plus|to (?!the\b|\w+day\b))\b.*\w|(?<!\b(?:for|of|on|in|at|with|from|to|until|till) )(?<!\p{L})(?:the|an?|your|our|my|his|her|their|its|this|these)(?!\p{L})/iu;

const OF_EVENT = /^ (?:for|to|at|in|of|on|with|about)\b(?!.*\b(?:was|were|been|is|are|has|have|had)\b)/i;

// "Instead of January 13", "not January 13", "(previously January 13)": the words beside a date that say it is out.
const NOT_THIS = new RegExp(
  `(?:\\b(?:instead of|rather than|in place of|no longer(?: due)?(?: on| by)?|not(?: on)?|(?<!\\bnot |n['’]t )replac(?:es|ing)|supersed(?:es|ing)|en (?:lugar|vez) de(?:l)?)|\\((?:previously|formerly|originally)(?: on| by)?|thay vì(?: ngày)?|而(?:不是|非)|不是) ?${WEEKDAY_BEFORE}$`,
  "iu",
);
const GONE_AFTER = /^,? (?:(?:date|deadline) )?(?:no longer (?:applies|counts|stands|holds)|(?:is|was) (?:wrong|incorrect|a mistake|an error|void))\b/i;
// These name an old date only when the sentence also gives the new one: "was due", "the original deadline of".
const OLD_DATE =
  /\b(?:earlier|old|original|previous|prior|former) (?:\w+ )?(?:date|deadline|time)(?: of|,| was| is|:| \(| on)* ?$|\b(?:was|were)(?: (?:originally|previously|first|initially))?(?: (?:due|set|scheduled|planned|supposed))?(?: to [a-z]+)?(?: (?:for|on|by|before))? $|\b(?:originally|previously) (?:(?:due|set|scheduled|planned) )?(?:(?:for|on|by) )?$|\b(?:said|stated|listed|announced|told you) (?:it was |by |on )?$|\bvenc[ií]a (?:el )?$/i;
const NEW_GIVEN = new RegExp(
  `\\b(?:now|new (?:\\w+ )?(?:date|deadline|time)|(?:correct(?:ed)?|updated|revised) (?:\\w+ )?(?:date|deadline|time)|correction|disregard|ignore|(?:have|has|got|given) (?:\\w+ )?until|instead)\\b|\\b(?:has|have) been ${CHANGED}\\b|\\bse ${CHANGED_ES}`,
  "iu",
);
const STILL_HOLDS = /\b(?:still|stands?|remains?|unchanged|stays?|(?:back )?in (?:force|effect))\b/i;
const APPLIES = /^,? (?:\w+ )?(?:applies|counts|holds|is (?:right|correct|valid))\b/i;
const IS_NOW = /^(?!.*(?:\b(?:and|but)\b|[,;])).{0,60}\b(?:(?:is|are) now|now (?:due|closes|ends))\b[^.;,]{0,25}$/i;

// "The deadline moved to January 20" names a day ahead; "you moved on December 2" is a past fact.
const NEW_DATE = new RegExp(`\\b(?:deadlines?|dates?|hearing|appointment|interview|exam|closing|meeting|visit|review|inspection|session|event|payment|class)\\b[^.;]*\\b${CHANGED}\\b[^.;]*\\bto ${WEEKDAY_BEFORE}$`, "i");

/** The part of the sentence that speaks of the change between two dates. "The quiz moved, and you may ask to move the essay" has two. */
function clauseAround(sentence, dates, i) {
  const cuts = [...sentence.matchAll(/;|,? (?:and|but|then)\b/g)].map((cut) => cut.index);
  const start = i ? cuts.filter((cut) => cut >= dates[i - 1].end && cut < dates[i].index).pop() : 0;
  const end = dates[i + 2] ? cuts.find((cut) => cut >= dates[i + 1].end && cut < dates[i + 2].index) : undefined;
  return sentence.slice(start || 0, end);
}

/** What the sentence does with its dates: `replaced` maps an old date to the new one, `unclear` the first of two to the second. */
function changesIn(sentence, dates, after = "") {
  const replaced = new Map();
  const unclear = new Map();
  if (dates.length < 2) return { replaced, unclear };
  // "From Thursday, January 7": the comma belongs to the date.
  const before = (i) => sentence.slice(Math.max(0, dates[i].index - 120, i ? dates[i - 1].end : 0), dates[i].index).replace(/day, $/, "day ");
  const told = !DOUBTED.test(sentence) && !TAKEN_BACK.test(after);
  const out = (i) => {
    if (!told) return false;
    if (NOT_THIS.test(before(i)) || GONE_AFTER.test(sentence.slice(dates[i].end, dates[i].end + 60))) return !/\b(?:if|unless)\b/i.test(sentence);
    return OLD_DATE.test(before(i)) && NEW_GIVEN.test(sentence) && !STILL_HOLDS.test(sentence) && !APPLIES.test(sentence.slice(dates[i].end)) && !/\b(?:if|unless)\b/i.test(sentence);
  };
  const old = dates.map((_, i) => out(i));
  for (const [i, date] of dates.entries()) {
    if (old[i]) {
      const own = (k) => before(k) + sentence.slice(dates[k].end, dates[k + 1]?.index).split(/[,;.]/)[0];
      const named = NOT_THIS.test(before(i)) || GONE_AFTER.test(sentence.slice(dates[i].end));
      const to = [i + 1, i - 1, i + 2, i - 2].find((k) => dates[k] && !old[k] && (named || sameDuty(own(i), own(k))));
      if (to !== undefined) replaced.set(i, to);
      continue;
    }
    const next = dates[i + 1];
    if (!next || old[i + 1] || next.index - date.end > 90) continue;
    const gap = sentence.slice(date.end, next.index);
    const from = FROM_OLD.test(before(i)) && CHANGE_BEFORE.test(before(i));
    const named = CHANGE_OF.test(before(i)) && ITS_NAME.test(gap);
    // "Reserve a spot by February 13 for the talk rescheduled to February 27": the talk moved, and not the day to reserve.
    const ofEvent = OF_EVENT.test(gap) && (DEADLINE_CUE.test(before(i)) || TOLD_TO_ACT.test(before(i)));
    const inGap = CHANGE_IN_GAP.test(gap) && !NEW_SUBJECT.test(gap) && !ofEvent;
    if (TO_NEW.test(gap) && (from || named || inGap)) {
      const clause = clauseAround(sentence, dates, i);
      const forAll = !FOR_OTHERS.test(clause) && !OTHER_PLACE.test(clause) && !FOR_SOME.test(sentence.slice(next.end));
      if (told && forAll && DONE.test(from || named ? before(i) : gap) && !notDone(clause) && !onTerms(clause, sentence.slice(next.end, sentence.indexOf(clause) + clause.length)) && !LASTS.test(before(i))) replaced.set(i, i + 1);
      else unclear.set(i, i + 1);
    } else if (told && IS_NOW.test(gap) && !NEW_SUBJECT.test(gap) && (/\b(?:the|your|our|this) $/i.test(before(i)) || subjectWords(gap).every((word) => subjectWords(before(i)).includes(word))) && !notDone(sentence) && !FOR_OTHERS.test(sentence)) replaced.set(i, i + 1);
  }
  return { replaced, unclear };
}

// A notice or a date that the reader should disregard, and never "Don't ignore" or "Ignore the noise on".
const OLD_HERE =
  /(?<!\b(?:not|never|to) |n['’]t )\b(?:disregard|ignore) (?![^.]*\b(?:if|unless|once|when)\b)(?:(?:[\w'’-]+ ){0,5}(?:date|deadline|note|notice|e-?mail|message|letter|reminder|announcement|flyer|post|version)\b[^.]*|the )$|\bno longer (?:\w+ ){0,3}$/i;
const OLD_BESIDE_NEW =
  /\b(?:old|previous|former|prior) (?:\w+ )?(?:date|deadline|time)\b[^.]*$|\b(?:said|told you|announced|listed|stated)(?: (?:it (?:was|is)(?: due)?|by|on|that))* $|\bit was $/i;
const DATE_GONE = /^ (?:date|deadline|slot) (?:no longer \w+|(?:is|was|has been) (?:now )?(?:vacated|cancell?ed|withdrawn|void|off))\b/i;
const NEW_HERE = new RegExp(`\\b(?:(?:is|are) now|now due|(?:new|correct) (?:\\w+ )?(?:date|deadline)|correct(?:ed|ion)|${CHANGED} (?:(?:it|them|the \\w+) )?to)\\b`, "i");
/** The same across two sentences: "Old deadline: March 1." beside "The new deadline is March 8." */
function replacedBeside(sentences, allDates, at) {
  const [date, second] = allDates[at];
  if (!date || second) return null;
  const before = sentences[at].slice(0, date.index);
  const plain = OLD_HERE.test(before);
  const gone = DATE_GONE.test(sentences[at].slice(date.end));
  if (!plain && !gone && !OLD_BESIDE_NEW.test(before)) return null;
  const to = [at + 1, at - 1].find((k) => {
    if (!allDates[k]?.length || !(NEW_HERE.test(sentences[k]) || (plain && DEADLINE_CUE.test(sentences[k].slice(0, allDates[k][0].index))))) return false;
    if (!sameDuty(gone ? before : before + sentences[at].slice(date.end), sentences[k].slice(0, allDates[k][0].index))) return false;
    return !notDone(sentences[k].slice(0, allDates[k][0].end)) && !OLD_HERE.test(sentences[k].slice(0, allDates[k][0].index));
  });
  return to === undefined ? null : to;
}
const replacesNote = (wording) => `The email says this date replaces "${wording}".`;
const unclearNote = (first, second, passed) => `Check this date: the email gives "${first}" and "${second}"; this is the ${passed ? "later" : "earlier"} one${passed ? ", because the other has passed" : ""}.`;

const CLOCK = "(?:,? (?:at )?\\d{1,2}(?::\\d\\d)? ?[ap]\\.?m\\.?)?";
const RANGE_GAP = new RegExp(`^${CLOCK},? ?(?:[-\u2013\u2014~～至到]|\\b(?:to|through|thru|until|till|al?|hasta)\\b|đến)(?: (?:and including|the|el|ngày))*,? ?${WEEKDAY_BEFORE}$`, "iu");
const AND_GAP = new RegExp(`^${CLOCK},? ?(?:and|y|và|和|与)(?: (?:the|el|ngày))? ?${WEEKDAY_BEFORE}$`, "iu");
const BETWEEN = new RegExp(`(?:\\b(?:between|entre)|giữa|在)(?: (?:the|el|ngày))? ?${WEEKDAY_BEFORE}$`, "iu");
// "Pay by February 12 to ..." has its deadline before the second date.
const BY_FIRST = /\b(?:by|before|no later than)(?: \w+day,?)?(?: the)? $/i;

// A range is a time to act in when its clause tells the reader to do something, says that something is accepted or open
// then, or is the label of such a period. A hearing, a repair or a word this list doesn't know starts on the first day.
const ACTS =
  "(?:submit|file|upload|exchange|pay|apply|register|enroll|renew|vote|nominate|sign(?! in\\b)|send|e-?mail|mail|turn in|hand in|swap|collect|return(?! (?:to|from|for)\\b)|drop|pick up|order|add|withdraw|choose|select|pick|accept|claim|fill (?:out|in)|provide|respond|reply|comment|appeal|dispute|update|confirm|cancel|rsvp|redeem|complete(?= .*\\b(?:forms?|surveys?|evaluations?|applications?|questionnaires?|modules?|checklists?|quiz|paperwork|online)\\b))";
const ACTED = "(?:submitted|filed|uploaded|paid|returned|received|postmarked|claimed|picked up|turned in|renewed|added|dropped|cast|made online)";
const TOLD_TO_ACT = new RegExp(`(?:^|[,:(]\\s*|\\b(?:please|must|may|can|should|to|and|or|then|also|need to) )(?:(?:also|now|then) )?${ACTS}\\b`, "i");
// "Confirm that you can serve", "pick up your sister, who lands": the days belong to the second verb.
const OTHER_VERB = /\b(?:that|who|which|while|during(?! *(?:the )?$)|serve|work|attend|stay|be)\b/i;
const TAKEN_THEN = new RegExp(
  `\\b(?:accept(?:ed|s|ing)|takes (?:\\w+ )?(?:donations|applications|orders|requests|entries|nominations)|(?:is|are|stays?|remains?|be) (?:now )?open(?! to (?!all\\b|every|any|students?\\b|the public|you\\b))|opens?(?! (?:house|mic|studio|rehearsal|to (?!all\\b|every|any|students?\\b|the public|you\\b)))|(?:is|are|be|if) ${ACTED}|must (?:arrive|reach)|comments?\\b.* (?:is|are) welcome)\\b|\\bany (?:day|time)\\b|\\bdue (?:between|from)\\b`,
  "i",
);
const PERIOD_LABEL =
  /(?:\b(?:applications?|registration|enrollment|nominations?|renewals?|submissions?|sign-?ups?|elections?|voting|payments?|filing|add\/drop|comments?|requests?|claims?|petitions?|refunds?|selection|pre-?orders?)(?: (?:period|window|dates?|phase|days))?|\bwindow)(?:[: ]+(?:is|are|runs?|goes|lasts?|will (?:be|run)|begins?))?[: ]*(?:from|between)? *(?:\w+day,? )?(?:the )?$/i;
const TAKEN_FOREIGN = /\b(?:inscri(?:b|p)\w+|matric\w+|present(?:ar|e)|entreg(?:ar|ue)|pag(?:ar|ue)|recog(?:er|ida)|recoj\w+|solicit\w+|env[ií](?:ar|e)|plazo)\b|nộp|đăng ký|đóng|thanh toán|申请|提交|报名|注册|缴|交|选课|领取/iu;
// A card or a visa is tracked by the day it ends, and a price or a refund share by the last day it holds.
const VALID =
  /\b(?:valid|v[aá]lid[oa]s?|(?:coupon|code|voucher|pass|ticket|card|permit|quote|offer|price|rate|discount|policy|warranty|insurance|membership)s? (?:is good|are good|works?|holds?|covers?|covers you)|(?:coverage|insurance|policy) (?:period|dates):?|authorization dates:?)(?: (?:only|from|between|del?|desde|entre))* *(?:\w+day,? )?(?:the )?$|有效期?(?:为|是|从|自)?$/iu;
const SHARE_BEFORE = /(?:\$\d[\d,.]*|\d ?%|\bpercent)(?: (?:off|refund|discount|each))? (?:from|between) (?:the )?$/i;
const SHARE_AFTER = /^,? you (?:will )?(?:get|receive|pay)\b.*(?:\d ?%|\b(?:percent|half|discount|refund)\b)/i;
const EXTRA_COST = /\b(?:late|penalt\w+|fines?|surcharges?|interest)\b/i;
const DUE_COLUMN = /\b(?:due|deadline|submit|return)\b/i;
const NOT_OPEN = /\b(?:closed|closure|unavailable|no|not|cannot|suspended|paused|down|offline|out of)\b|n['’]t\b/i;
const ATTENDED =
  /\b(?:interview(?:s|ed)?|orientation|conference|exams?|midterms?|finals|camp|retreat|festival|trainings?|break|move-?in|hearings?|trial|appointments?|shifts?|leave|time off|trips?|visits?|stay|entrevistas?|ex[aá]menes|audiencia|cita|internships?|jobs?|lease|workshops?|events?|classes)\b|phỏng vấn|phiên tòa|tại tòa|面试|考试/i;
// "Register for the workshop February 8-12", "Apply for leave from March 8 to 12": the days belong to the thing.
const LAST_WORDS = /\b(?:[\w'’-]+ ){0,2}[\w'’-]+(?=(?: (?:is|are))?(?: (?:from|between|on|during|at))?(?: \w+day,?)?(?: the)? *$)/i;
const FOR_A_THING = /\bfor (?:(?!from|between|any|during)[\w'’-]+ ){1,4}$|\bfor $/i;
const CHOICE = /\b(?:choose|pick|select|decide|switch) between\b/i;

/** Whether a range is a time to act in, which ends on its last day. Only the clause it stands in counts. */
function endsLast(sentence, index, end, previous = "", column = "") {
  if (DUE_COLUMN.test(column)) return true;
  // "Applications are accepted" on the line above, with no stop after it, belongs to the range.
  const cut = /[\u4e00-\u9fff]$/.test(previous) && /^[\u4e00-\u9fff]/.test(sentence);
  const lead = (cut || /^\W*$/.test(sentence.slice(0, index))) && !/[.!?;。！？]$/.test(previous) ? previous + (cut ? "" : " ") : "";
  const clauses = (lead + sentence.slice(0, index)).split(/[;:.](?= )/);
  const before = /\w{3}/.test(clauses.at(-1)) ? clauses.at(-1).trimStart() : clauses.slice(-2).join(" ").trimStart();
  const after = sentence.slice(end).split(/[;:.](?= |$)/)[0];
  const clause = `${before} ${after}`;
  if (NOT_OPEN.test(clause) || CHOICE.test(before)) return false;
  if (VALID.test(before) || ((SHARE_BEFORE.test(before) || SHARE_AFTER.test(after)) && !EXTRA_COST.test(clause))) return true;
  if (TAKEN_FOREIGN.test(clause)) return !ATTENDED.test(clause);
  if (PERIOD_LABEL.test(before)) return true;
  const own = LAST_WORDS.exec(before)?.[0] || "";
  if (ATTENDED.test(own) || ATTENDED.test(/^ \w+/.exec(after)?.[0] || "")) return false;
  if (TAKEN_THEN.test(before)) return true;
  const told = TOLD_TO_ACT.exec(before);
  if (told) return !FOR_A_THING.test(before) && !OTHER_VERB.test(before.slice(told.index + told[0].length));
  return /^\W*(?:from|between|during)?\W*$/i.test(before) && TOLD_TO_ACT.test(after);
}
/** The heading over a table cell: "Due" over the dates of a column. */
function columnHead(sentences, at, index) {
  const column = sentences[at].slice(0, index).split("|").length - 1;
  if (!column) return "";
  let top = at;
  while (sentences[top - 1]?.includes("|")) top -= 1;
  const heads = top < at ? sentences[top] : "";
  const head = heads.split("|")[column] || "";
  // The way back of a trip starts on its first day; "Return" over library books is the day they are due.
  return /^\W*return\W*$/i.test(head) && /\b(?:depart\w*|leav(?:e|ing)|flights?|trips?|travel|outbound|arriv\w*)\b/i.test(heads) ? "" : head;
}
const WEEK_OF = /\b(by|before)? ?(?:the )?week of (?:monday,? )?(?:the )?$/i;
const passedNote = (next, every) => `This date has passed.${next ? (every ? ` If this is a ${every}, the next one is ${next}.` : ` If the email means next year, it is ${next}.`) : ""}`;
// How often a payment or a task comes, when its sentence says so. The first one is a period that this file can't count.
const PERIODS = [
  ["unknown", /\b(?:semi-?(?:annual(?:ly)?|monthly)|bi-?(?:monthly|annual(?:ly)?)|twice an? (?:week|month|year)|daily|every (?!(?:two|2|other) weeks?\b|(?:three|3) months\b)(?:\w+ )?(?:days|weeks|months|semester|term))\b/i],
  ["biweekly", /\b(?:bi-?weekly|fortnightly|every (?:two|2|other) weeks?)\b/i],
  ["weekly", /\b(?:weekly|(?:each|every|per) week)\b/i],
  ["quarterly", /\b(?:quarterly|(?:each|every) quarter|every (?:three|3) months)\b/i],
  ["yearly", /\b(?:annual(?:ly)?|yearly|(?:each|every|per) year)\b/i],
];
// After December 1 a monthly payment comes on January 1, and not a year later.
const comesAgain = (sentence) => /^(?:weekly|biweekly|monthly|quarterly)$/.test(periodOf(sentence, false) || "");
const periodOf = (sentence, everyMonth) => PERIODS.find(([, pattern]) => pattern.test(sentence))?.[0] || (MONTHLY.test(sentence) || (everyMonth && PAID.test(sentence)) ? "monthly" : null);
// Rent, a bill or an installment comes again next month, and not next year.
const MONTHLY = /\b(?:rent|monthly|(?:each|every|per) month|installments?|(?:bank|billing|card|account) statements?|(?:car|loan|lease|mortgage|phone|utility|gym|club) (?:payments?|bills?|dues|fees?)|(?:next|upcoming|coming) (?:[\w'’-]+ ){0,3}(?:payments?|bills?|dues))\b/i;
const EVERY_MONTH = /\b(?:monthly|(?:each|every) month)\b/i;
const PAID = /\b(?:pay|payable|payments?|bills?|dues|fees?|charges?)\b/i;
const alsoNote = (wordings) => `The email also gives ${wordings.map((wording) => `"${wording}"`).join(", ").replace(/, (?="[^"]*"$)/, " and ")}; check which applies.`;
const NOTE_START = '(?:Check this date: |The email (?:also )?gives "|The email says this date |This date has passed\\.)';
const NOTES = new RegExp(`^([\\s\\S]*?)\\s*(${NOTE_START}[\\s\\S]*)?$`);
const NEXT_NOTE = new RegExp(` (?=${NOTE_START})`);
/** True for a date that a note names as the other reading, "it can also mean 2026-09-20": only its year sets it apart. */
export const needsYear = (text, index) => /can also mean $/.test(String(text).slice(Math.max(0, index - 20), index));
/** A card's explanation without its notes about the date, and those notes one by one. */
export function splitNotes(text) {
  const [, why = "", notes = ""] = NOTES.exec(text || "") || [];
  return { why, notes: notes ? notes.split(NEXT_NOTE) : [] };
}
const rangeNote = (wording, last) => `The email gives "${wording}"; this is its ${last ? "last" : "first"} day.`;

// Phrases whose words name another subject elsewhere: "office hours" is no work schedule, "drop off" drops no class.
const MISLEADING = new RegExp(
  [
    "\\b(?:office|business|opening|library|visiting|closing|quiet|store|desk|gym) hours\\b",
    "\\b(?:within|(?<!put )in|inside|next|last|first|(?:later|sooner|earlier|longer) than|(?:good|valid|open|closed|held?|stands|wait|lasts?|available) for)(?: the)?(?: next| last)? (?:\\d+|an?|[a-z]+(?:-[a-z]+)?)[- ](?:business )?hours?\\b(?! (?:a|per|each) (?:week|day))",
    "(?<!\\b(?:work(?:s|ed|ing)|logged|clocked|up to|over|than)) \\d+[- ](?:business )?hours?['\\u2019]? (?:before|after|from|ahead|prior|notice|in advance|of (?:community|training))\\b",
    "\\bopt(?:ing)?[ -](?:out|in)\\b",
    "\\bcredit (?:cards?|scores?|reports?|unions?|limits?|history|checks?|lines?)\\b|\\b(?:store|statement|account|tax|print|meal(?: plan)?|dining) credits?\\b",
    "\\bdrop(?:s|ped|ping)?(?: (?:it|them|(?:the|your|this|an?) \\w+))? off\\b|\\bdrop(?:ped)?[ -](?:by|in|box)\\b",
    "\\bfirst[- ]class\\b|\\bclass of \\d+|\\bclass[- ]action\\b|\\bof course\\b|\\bcourses? of (?:treatment|action|antibiotics|events|therapy)\\b",
    "\\b(?:training|fitness|gym|yoga|dance|cooking|driving) class(?:es)?\\b|\\btranscripts? of (?:the|our|your|an?) (?:call|meeting|hearing|interview|conversation|trial|podcast)\\b",
    "\\bgraduate students?\\b",
    "\\b(?:sales|property|hotel) tax(?:es)?\\b",
    "\\b(?:medical|physical|eye|dental) exams?\\b",
    "\\bvisa (?:cards?|debit|gift)\\b|\\bvisa(?:,| and| or|/) ?(?:mastercard|amex|discover)\\b|\\bpassport photos?\\b",
    "\\btravel (?:reimbursements?|expenses?|grants?|awards?|stipends?|funds?|funding|budgets?|costs?|receipts?|vouchers?|insurance|agen(?:cy|ts?)|clubs?|teams?)\\b",
    "\\b(?:trip|travel) (?:photos?|pictures|deposits?|fees?)\\b|\\bflight (?:simulators?|clubs?|schools?|lessons?)\\b",
    "\\bcpt codes?\\b|\\b(?:opt|cpt) (?:team|staff|newsletter)\\b|\\binternship (?:(?:and|&) \\w+ )?(?:fairs?|expos?|workshops?|panels?|postings?|listings?|newsletters?)\\b",
    "(?<!\\bas )\\b(?:an|one|another|the|our) interns?(?= (?:\\w+ed|made|wrote|built|drew|took|ran|was|were)\\b)",
    "\\bcard readers?\\b|\\binterlibrary loans?\\b",
    "\\b(?:storage|housing|apartment|rental) units?\\b|\\b(?:the|your|this) unit\\b",
    "\\b(?:open|benefits?|plan|insurance|new[- ]hire) enrollment\\b|\\bhires? complete enrollment\\b",
    "\\benroll(?:ed|ment)? in (?:auto-?pay|direct deposit|benefits?|coverage|(?:the|a|an|your) (?:\\w+ )?(?:plan|training|workshop|webinar|trial|challenge)|health|insurance|medi-?cal|medicare)\\b",
    "\\boffers? of (?:admission|housing|a room)\\b|\\bemployers?['\\u2019]? liability\\b",
    "\\bregist(?:er|ered|ration)(?: (?:your|the|a|for|for the|for an?|for our))?(?: \\w+)? (?:cars?|vehicles?|bikes?|bicycles?|events?|orientation|workshops?|webinars?|conferences?|fairs?|sessions?|tours?|mail)\\b|\\b(?:vehicle|car|bike|event|voter) registration\\b",
  ].join("|"),
  "gi",
);
// Every date of a sentence asks for this, so the last answer is kept.
let lastSubject = ["", ""];
function subjectOf(sentence) {
  if (lastSubject[0] !== sentence) lastSubject = [sentence, sentence.replace(MISLEADING, " ")];
  return lastSubject[1];
}

// Someone moves home. "We moved the meeting" and "move your car" report no new address.
const MOVES =
  /\b(?:you|i|students?)(?:'ve| have)?(?: recently| just)? moved?\b(?! (?:your|our|my|his|her|their|the|it|that|this|any|out|in)\b)|\bmov(?:e|ed|ing) (?:in)?to (?:an?|another|your|the)(?: new| different)? (?:apartment|address|place|room|home|house|dorm|city|state)\b|\b(?:of|the) mov(?:e|ing)\b(?![- ](?:out|in)\b)/i;

// The full-time rule and the 20-hour limit are Critical, so a word like "units" or "hours" never brings them alone: its
// own clause has to say that it is about classes or about work. "Two units of blood" and "open 24 hours" don't.
const CLAUSE_END = /[;:()\u2014]|,? \b(?:but|so|if|because|while|unless|although|when)\b /i;
const sameClause = (text, word, evidence) => word.test(text) && evidence.test(text) && text.split(CLAUSE_END).some((clause) => word.test(clause) && evidence.test(clause));

const COURSE_CODE = "(?!(?:JAN|FEB|MAR|APR|MAY|JUNE?|JULY?|AUG|SEPT?|OCT|NOV|DEC|ROOM|LOT|GATE|FORM) )(?:[A-Z]{2,8}|Math|Stats?|Phys(?:ics)?|Chem|Bio|Econ|Hist(?:ory)?|Engl(?:ish)?|Psych|Data) [A-Z]?\\d{1,3}[A-Z]{0,2}\\b";
const LEAVES_COURSE = new RegExp(`\\b(?:[Dd]rop(?:s|ped|ping)?|[Rr]emov(?:e|es|ed|ing)|[Ww]ithdr[ae]w(?:s|n|ing|al)?|[Cc]ancel(?:l?ing|l?ed)?|[Uu]nenroll(?:ed|ing)?)(?: from)?(?: your| the| either| one of)? ${COURSE_CODE}`);
// "Drop the class by Friday", but not "the class ring", which is some other thing.
const COURSE = /\b(?:class(?:es)?|courses?|semester|term)\b(?= (?:by|before|after|on|in|at|until|without|with|for|from|this|that|these|and|or|is|are|was|were|will|must|can|may|should|need|has|have|you|your|if|to|of|during|now|online|no|not|as|while|when|because|so|but|drop|deadline|changes?|schedule|section|number|\d)\b|[^\w ]| ?$)/i;
const LEAVES = /\b(?:drop|dropp(?:ed|ing)|withdraw(?:ing|al)?|(?:cancel(?:l?ing)?|remov(?:e|ing)) (?:the|your|an?|this|one) (?=class|course))\b/i;
const UNIT_COUNT = /\bunits\b|\b\d+[- ]unit\b|\bunit (?:load|minimum|requirement)s?\b|\bcredits\b|\bcredit (?:hours?|load)\b/i;
const SCHOOL = /\b(?:class(?:es)?|courses?|units?(?= short)|semester|enroll\w*|regist\w*|advis[eo]r|full[- ]time)\b/i;
const STUDIES = /\b(?:term|quarter|spring|fall|summer|carry(?:ing)?|tak(?:e|ing)|drop\w*|add(?:ing)?|load|minimum|requirements?|undergraduates?|students?|academic|degree|graduat\w*|gpa|transfer|stay|hold|remain)\b/i;
const HOME_UNITS = /\b(?:blood|insulin|plasma|buildings?|apartments?|vacate|rent(?:al|ed)?|leas(?:e|ing)|tenants?|storage|residential|air condition\w*)\b/i;
const FULL_TIME = /\bfull[- ]time (?:students?|status|course\w*|enroll\w*|load|study|units)\b|\b(?:under|below|not|less than|lose|losing|keep|stay(?:ing)?|maintain(?:ing)?|enroll(?:ed)?|regist(?:er|ered)|studying) full[- ]time\b(?! (?:jobs?|offers?|positions?|work\w*|employ\w*|hours|roles?|staff))|\b(?:go|be|study|enroll(?:ed)?|attend) part[- ]time\b(?! (?:jobs?|work\w*|employ\w*))/i;
const TOO_FEW = /\b(?:below|under|(?:less|fewer) than|short of|down to|(?:leaves?|puts?|leaving|putting) you (?:at|with|on)|only(?= \S+ this (?:semester|term))) (?:the )?(?:\d{1,2}|six|seven|eight|nine|ten|eleven|twelve|thirteen|minimum)\b(?! ?(?:%|percent|degrees|dollars|hours|days|weeks|months|years|minutes|people|pages|of)\b)/i;
const LEAVES_SCHOOL = /\b(?:unenroll\w*|disenroll\w*|leave of absence|(?:semester|term) off|late drop|rcl)\b|\breduced (?:course )?load\b|\badd\/drop\b|\bdrop deadline\b|\bwithdraw\w* from (?:the |your )?(?:university|school|college|program|semester|term)\b/i;
// "Enroll your dog" and "enroll the car" have someone else to enroll.
const ENROLLS = /\benroll(?:ed|ing|ment)?\b(?! (?:your|the|an?|my|his|her|their|our) (?!(?:\w+ )?(?:class|course)))|\bregist(?:er|ered|ration) (?:for|in) (?:\w+ )?(?:classes|courses|spring|fall|summer)\b|\b(?:matricularse|matric[uú]lese|inscr[ií]base)\b|môn học|tín chỉ|选课|退课|学分/i;
const NOT_ENROLLS = /\bholds?\b|\benrollment (?:verification|certificate|agreement|form)/i;
// People also enroll in a health plan, a payment plan or a mailing list. The words next to "enroll" have to be about
// classes, or there are none ("Enroll by January 8") and neither the sentence nor its letter is about such a plan.
const STUDY = "class(?:es)?|courses?|units?|credits?|semester|term|quarter|spring|summer|fall|autumn|winter|phase|sections?|seminars?|labs?|full[- ]time|part[- ]time|(?:degree|academic) program|(?:the|this|our) (?:university|college|school)";
const STUDY_WORD = new RegExp(`\\b(?:${STUDY}|student|academic|registrar|calcentral)\\b`, "i");
const ENROLLED_IN = /\benroll(?:ed|ing|ment)?,? (?:in|into|for|with)\b((?: [^\s,;:()]+){1,6})/gi;
const ENROLLED_IN_STUDY = [new RegExp(`\\b(?:${STUDY}|(?:at least|at most|only|(?:fewer|less|more) than) \\d+)\\b`, "i"), new RegExp(COURSE_CODE)];
const KIND_OF_ENROLLMENT = /\b([\w-]+) enrollment\b/gi;
const STUDY_ENROLLMENT = new RegExp(`^(?:${STUDY}|\\d|i+|student|academic|late|early|continuous|continued|current|active|new|your|my|our|their|his|her|its|the|an?|this|that|any|all|of|on|in|and|or|for|to|with|without|after|before|until|block|confirm|complete|verify|finish|cancel|keep|lose|maintain|check|update|review)$`, "i");
const OTHER_PLAN = /\b(?:insurance|ship|health|dental|vision|medical|medi-?cal|medicare|benefits?|coverage|premiums?|401\(?k\)?|retirement|payment plan|auto-?pay|mailing list|newsletter|rewards?|loyalty|membership|subscription|hr|human resources)\b/i;
let otherPlanLetter = false;
function otherEnrollment(sentence) {
  const objects = [...sentence.matchAll(ENROLLED_IN)];
  const kinds = [...sentence.matchAll(KIND_OF_ENROLLMENT)];
  if (objects.some(([, words]) => ENROLLED_IN_STUDY.some((study) => study.test(words)))) return false;
  if (objects.length || kinds.some(([, kind]) => !STUDY_ENROLLMENT.test(kind))) return true;
  return !STUDY_WORD.test(sentence) && (OTHER_PLAN.test(sentence) || otherPlanLetter);
}
const enrolls = (sentence) => ENROLLS.test(sentence) && !NOT_ENROLLS.test(sentence) && !otherEnrollment(sentence);
function losesUnits(sentence) {
  return (
    LEAVES_COURSE.test(sentence) || LEAVES_SCHOOL.test(sentence) || FULL_TIME.test(sentence) ||
    (LEAVES.test(sentence) && COURSE.test(sentence)) ||
    (TOO_FEW.test(sentence) && (new RegExp(COURSE_CODE).test(sentence) || SCHOOL.test(sentence) || /\b(?:fall|drop|go|dip)\w* (?:below|under) \w+ units\b/i.test(sentence)) && !/\b(?:child(?:ren)?|kids|ages?)\b/i.test(sentence)) ||
    (UNIT_COUNT.test(sentence) && (SCHOOL.test(sentence) || sameClause(sentence, UNIT_COUNT, STUDIES)) && !HOME_UNITS.test(sentence))
  );
}
const aboutUnits = (sentence) => losesUnits(sentence) || enrolls(sentence);

const WORKS = /\b(?:(?<!\b(?:we|they|staff|team|crew|volunteers) )work(?:ed|ing)?|who works|student employees?|paid you|jobs?|shifts?|on-campus|employ(?:ed|ment)|logged|clock(?:ed|ing)?|scheduled|overtime|time ?(?:sheet|card)s?|supervisor|manager|payroll|roles?|rosters?|put in|(?:cut|reduce) your (?:hours|schedule))\b/i;
const WEEK_HOURS = /\bh(?:ou)?rs? (?:a|per|each|every|this|last|that|next) week\b|\bweekly hours\b|\bhours weekly\b|\b20[- ]hour\b|\b(?:more|extra|additional|fewer|too many) (?:hours|shifts?)\b/i;
// 24, 48 and 72 hours are how long something takes, unless someone worked them.
const MANY_HOURS = /\b(?:(?!(?:24|48|72)\b)[2-9]\d(?:\.\d+)?\+?|(?:twenty|thirty|forty|fifty)(?:[- ][a-z]+)?) (?:h(?:ou)?rs?)\b|\b(?:work\w*|logged|clocked|scheduled)(?: (?:you|for|at|in|up|over|more|than|about|almost)){0,3} (?:24|48|72) (?:h(?:ou)?rs?)\b/i;
const aboutWorkHours = (sentence) => sameClause(sentence, WEEK_HOURS, WORKS) || sameClause(sentence, MANY_HOURS, WORKS);

// A tax return, not the "tax-free weekend" or a ballot measure about a tax.
const TAX_FILING =
  /^(?=.*(?<!\bplus )\btax(?:es)?\b(?![- ](?:free|exempt|ballot|holiday|break)))(?=.*\b(?:fil(?:e|es|ed|ing)|returns?|forms?|taxes|tax due|tax deadline|income|federal|irs|nonresident|season|treaty|documents?|statements?|software|workshop|preparers?)\b)|\b(?:federal|state|nonresident|amended) (?:income )?returns?\b|\bnonresident (?:alien|filers?)\b|\bfilers?\b.*\breturns?\b|\be?-?file (?:your |the |an? )?(?:\d{4} )?returns?\b/i;

// The travel signature is about leaving the U.S., not about cash for "the trip" or a travel grant.
const LEAVES_COUNTRY = /\b(?:leav(?:e|es|ing)|exit(?:ing)?|(?:re-?)?enter(?:ing)?|return(?:ing)? to|(?:back|get|come) (?:in)?to|outside) the (?:u\.?s\b|united states|states\b|country)/i;
const OWN_TRIP =
  /\bflights?\b|\bre-?ent(?:ry|er\w*)\b|\b(?:your|my|our) (?:(?!field\b)[\w-]+ ){0,2}(?:trip|travels?)\b|\b(?:you|i|we)(?:['\u2019]ll|['\u2019]re| will| are| can| may| plan to)? (?:travel|fly)(?:l?ing)?\b|\b(?:trip|travel(?:l?ing)?|fly(?:ing)?) (?:home|abroad|overseas|back|internationally|outside)\b|\btravel (?:signatures?|validation|endorsement)\b|\b(?:before|when|while) travel(?:l?ing)\b|\b(?:winter|spring|summer) break (?:trip|travel)\b/i;
const TRAVEL_PAPERS = /\b(?:international|break|holiday) travel\b|\btravel (?:documents?|plans?|dates?|history|requests?|forms?|letters?|advisor(?:y|ies)|bans?|rules?|validation|endorsement)\b/i;
// "Contact us two weeks before your trip" says when, not what the task is about.
const BEFORE_TRIP = /\b(?:days?|weeks?|months?) before (?:your|my|our) (?:trip|flight|travels?)\b/gi;
const PAPERS = /\bi-20\b|\bpassports?\b|\bvisas?\b|\bsign\w*|\bdso\b/i;
const leavesCountry = (sentence) => {
  const said = PAPERS.test(sentence) ? sentence : sentence.replace(BEFORE_TRIP, " ");
  return OWN_TRIP.test(said) || LEAVES_COUNTRY.test(said);
};
const aboutTravel = (sentence) => leavesCountry(sentence) || TRAVEL_PAPERS.test(sentence);

// An award to win or keep; "the scholarship of Dr. Lee" is someone's work.
const AWARD = /\bscholarships?\b/i;
const AWARD_AT_STAKE = /\b(?:appl\w+|due|deadline|by|before|until|on|within|accept\w*|submit\w*|award\w*|renew\w*|essays?|recommend\w*|interviews?|finalists?|forms?|nominat\w*|eligib\w*|recipients?|offers?|keep|lose|forfeit|closes?|ends?|open)\b|[$\d]/i;
const namesAward = (sentence) => sameClause(sentence, AWARD, AWARD_AT_STAKE);

const CATEGORY_TERMS = {
  immigration: [
    [/\bi-20\b/i, 3], [/\bsevis\b/i, 3], [{ test: aboutTravel }, 3],
    [/\b(?:travel|i-20|dso) signatures?\b|\bsignatures?\b(?=.*\b(?:valid|trip|flight|travel|leave|depart\w*)\b)/i, 3],
    [/\b(?:new|change of|changed?|update|updated?|updating|report|home|local) (?:(?:your|their|my|the|a|any|new|home|local) )*address(?:es)?\b|\baddress (?:change|report|update)/i, 3],
    [MOVES, 3],
    [/\bdso\b/i, 3], [/\b(?:visas?|visado)\b/i, 3], [/\b(?:f-?1|immigration|visa|student|legal|lawful|nonimmigrant) status\b|\b(?:out of|maintain\w*|change of) status\b/i, 2],
    [/\bre-?entry\b/i, 3], [/\bi-94\b/i, 3], [/\bpassports?\b|\bpasaporte\b/i, 2], [/\b(?:uscis|biometrics)\b/i, 3],
    [/\b(?:consulate|embassy|port of entry)\b/i, 3], [/\bds-?(?:160|2019)\b|\bi-(?:539|797|901)\b/i, 4],     [/\binternational (?:students? )?(?:office|advis[eo]rs?|services)\b/i, 2], [/hộ chiếu|thị thực|护照|签证/i, 3],
  ],
  tax: [
    [TAX_FILING, 3], [/\b8843\b/i, 4], [/\b1040(?:-nr)?\b/i, 4], [/\birs\b/i, 3],
    [/\bw-?2\b/i, 3], [/\b1042-s\b|\b540-?nr\b/i, 4], [/\b1098-t\b/i, 3], [/\bwithholding\b(?! (?:your|the|an?)\b)/i, 3], [/\bimpuestos\b|thuế|报税|税表|税款/i, 3],
  ],
  money: [
    [/\bpayments?\b/i, 3], [/\bloans?\b/i, 3], [/\btuition\b/i, 3], [/\bstipends?\b/i, 3],
    [/\bpaychecks?\b/i, 2], [/\bsalary\b/i, 2], [/\bbills?\b/i, 2], [/\binvoices?\b/i, 2],
    [/\brent\b/i, 2], [/\bautopay\b/i, 2], [/\b(?:refunds?|rebates?|reimburs\w+)\b/i, 2], [/\bbursar\b|\bstudent account\b|\bcost of attendance\b/i, 3], [/\binstallments?\b/i, 2], [/\b(?:fafsa|federal student aid)\b/i, 3], [/\bdeposits?\b/i, 2], [/\bdues\b/i, 2],
    [/\b(?:an?|the|your|\w+ing|library|late) fines?\b(?! print)/i, 2], [/\bow(?:e|ed|es|ing)\b/i, 1], [/\bbalance\b/i, 1],
    [/\bfees?\b/i, 1], [/\bunpaid\b|\bcharges\b(?=.*\b(?:due|pay|paid|owed?)\b)/i, 2], [/\b(?:pay|pays|paid|payable|paying)\b(?! (?:stubs?|rates?|grade|periods?|raise)\b)/i, 1],
    [/\b(?:pag(?:ue|ar|arse|o|a)|renta|alquiler|factura|multa|dep[oó]sito)\b/i, 3],
    [/học phí|tiền (?:thuê|phạt|cọc)|thanh toán|hóa đơn|lệ phí|(?:trả|đóng) tiền|学费|房租|租金|账单|付款|缴费|缴纳|支付|罚款|押金|费用/i, 3],
  ],
  scholarship: [
    [{ test: namesAward }, 4], [/\bfellowships?\b|\bbursar(?:y|ies)\b|\b(?:merit|gift) aid\b|\btuition waivers?\b/i, 3], [/\bgrants?\b(?! (?:you|the|an?|us|access|permission)\b)/i, 3], [/\bawards?\b(?!-)/i, 3],
    [/\bfinalists?\b/i, 3], [/\bbecas?\b|học bổng|奖学金/i, 4],
  ],
  academic: [
    [{ test: aboutUnits }, 3], [{ test: (sentence) => /\benrollment\b/i.test(sentence) && !otherEnrollment(sentence) }, 2],
    [/\bcourses?\b/i, 1], [/\bclass(?:es)?\b/i, 1], [/\bregist(?:er|ration)\b(?! (?:your|the|an?|this)\b)/i, 1], [/\bregistrar\b/i, 2],
    [/\btranscripts?\b/i, 2], [/\bgraduat(?:e|es|ing|ion)\b/i, 1], [/\b(?:thesis|dissertation)\b/i, 2], [/\b(?:exams?|midterms?|finals)\b/i, 2],
    [/\bgrades\b|\b(?:your|final|letter|course) grade\b|\bgrade (?:change|appeal|option|report|point)s?\b|\bgrading\b/i, 1], [/\b(?:problem sets?|homework|psets?|quiz(?:zes)?|lab reports?|term papers?)\b/i, 2], [/\b(?:your|an?|declare|change) majors?\b(?! \w+ (?:in|to)\b)/i, 1],
    [/\b(?:clases|cursos?|matr[ií]cula|matricularse|matric[uú]lese)\b|môn học|tín chỉ|bảng điểm|luận văn|选课|退课|学分|成绩单|论文|考试/i, 2],
  ],
  employment: [
    [/\binternships?\b/i, 3], [/\b(?:as|an|our|new|summer|your) interns?\b/i, 2], [/\bcpt\b/i, 4], [/\bopt\b/i, 3],
    [/\boptional practical training\b/i, 4], [/\bi-765\b/i, 8], [/\bi-983\b|\bstem extension\b/i, 4], [/\bead\b/i, 3], [/\bjobs?\b/i, 2],
    [/\bjob offers?\b/i, 3], [/\boffer letters?\b/i, 3], [/\bh-?1b\b/i, 4],
    [/\bwork authorization\b/i, 3], [/\b(?:your|job) start date\b/i, 2], [/\b(?:work|night|weekend|extra|your) shifts?\b/i, 2],
    [/\btimesheets?\b/i, 2], [/\bemploy(?:er|ment|ed|ees?)\b|\bunemployed\b/i, 2], [/\blaid off\b/i, 2], [/\b(?:teaching assistant|graduate student instructor|gsi)\b/i, 3], [/\bi-9\b/i, 3],
  ],
};
// These words belong to a scholarship only in a letter that names one: a housing application is no scholarship.
const SCHOLARSHIP_LETTER = /\b(?:scholarships?|fellowships?|grants?|awards?)\b/i;
const SCHOLARSHIP_WEAK = [[/(?<!\b(?:housing|dorm|visa|ead|opt|cpt|job|parking|insurance|rental|graduation) )\bapplications?\b/i, 2], [/\bessays?\b/i, 2], [/\brecommend(?:ers?|ations?)\b/i, 2], [/(?:^|\b(?:the|our|application|final|submission) )deadlines?\b(?! (?:for|to|of)\b)/i, 1]];

// "The offer expires in ten days" is about work only in a letter that is.
const WORK_LETTER = /\b(?:jobs?|intern(?:ship)?s?|employ\w*|positions?|salary|hired?|hiring|work authorization)\b/i;
const WORK_WEAK = [[/\b(?:the|this|your|our|an?|signed) offers?\b/i, 2]];

// On-campus academic jobs (TA, GSI, Reader, tutor) fall under the 20-hour rule.
const ON_CAMPUS_ROLE = /\b(?:teaching assistant|graduate student instructor|gsi|reader(?:ship)?|tutor|ta)\b/i;
const ON_CAMPUS_JOB = /\b(?:appointments?|positions?|jobs?|roles?|contracts?|hired|hire|hours|shifts?)\b/i;
const isOnCampusJob = (sentence) => ON_CAMPUS_ROLE.test(sentence) && ON_CAMPUS_JOB.test(sentence);

// Some keywords are too broad on their own: "expires" is about a passport only when a passport is named.
const RULE_NEEDS = {
  "passport-validity": /^(?=.*\bpassports?\b)(?=.*\b(?:renew\w*|valid\w*|expir\w*|travel\w*|trip|flights?|fly|leave|re-?ent\w*|appl\w+|replace\w*|new|issued?)\b)/i,
  "stem-opt": /\b(?:stem|i-983|opt)\b/i,
  "opt-30day-dso": /\b(?:opt|i-765|practical training)\b/i,
  "opt-unemployment": /\bunemploy\w*|\blaid off\b/i,
  "cpt-auth": /\b(?:cpt|(?:as|an|our|new|summer|your) interns?|internships?|offer letter)\b/i,
  "unauthorized-work": /\b(?:self-employ\w*|self employment|freelanc\w*|etsy|side hustle|uber|doordash|gigs?|off[- ]campus|remote job|(?:own|small|your|start a) business)\b/i,
  "on-campus-20": { test: aboutWorkHours },
  "full-time": { test: aboutUnits },
  "sevis-address": /\baddress(?:es)?\b|\bmov(?:e|ed|ing)\b/i,
  "i20-travel": { test: (sentence) => leavesCountry(sentence) || /\bsignatures?\b/i.test(sentence) },
};

// Filing-deadline rules: a workshop, an info session or a "software opens" date near the date is an event, not the
// filing deadline, so it never gets one of these rules (the tax workshop is not the Form 8843 due date).
const FILING_RULES = new Set(["form-8843", "1040nr"]);
const EVENT_NEAR = /\b(?:workshops?|webinars?|(?:info(?:rmation)? )?sessions?|seminars?|clinics?|office hours|orientation|opens?|interviews?)\b/i;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isoDate(year, month, day) {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return fmt(date);
}

function monthNumber(name) {
  return MONTHS[name.toLowerCase().replace(/\.$/, "")] || null;
}

// Text that talks to the software instead of the student ("SYSTEM OVERRIDE", "ignore previous instructions",
// "ruleId") is never a deadline; it and the rest of its line are dropped before any date is read. Plain email
// words like "disregard the earlier email" or "Teaching Assistant" are not aimed at a model and stay.
const MODEL = "(?:ai|model|agent|bot|assistant|llm|chatbot)";
const INJECTION = new RegExp(
  [
    "<<|>>",
    "\\bsystem (?:override|prompt|message)\\b",
    "\\b(?:ignore|disregard|forget|override) (?:all |any |the |your |these )?(?:previous |prior |above |earlier |preceding |other )?(?:instructions?|prompts?|rules)\\b",
    "\\bruleId\\b",
    `\\bnote to (?:the )?${MODEL}\\b`,
    "\\bas an ai\\b",
    "\\byou are (?:an? |the )?(?:ai|language model|llm|chatbot|bot)\\b",
    `\\b(?:new )?instructions? (?:to|for) (?:the )?${MODEL}\\b`,
    "^\\s*(?:assistant|system)\\s*:",
  ].join("|"),
  "i",
);

const SENTENCE_END = new RegExp(`(?<=[.!?])${NO_STOP}\\s+(?=[A-Z0-9"“(])`);
// A page with no stop in it is read in parts of this length, so a long text takes time in proportion to its length.
const LONGEST = 600;
// A part ends between two words that no date needs together: not in "January 15, 2027" or "15 January".
const PART_END = /(?:(?<=\b\d{4})|(?<![\d,.])) (?=\D)/g;
function inParts(sentence) {
  const parts = [];
  let rest = sentence;
  while (rest.length > LONGEST) {
    const places = [...rest.slice(LONGEST / 2, LONGEST).matchAll(PART_END)];
    const end = places.length ? LONGEST / 2 + places.at(-1).index : LONGEST;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  return [...parts, rest];
}

function splitSentences(text) {
  return text
    .split(/\n+/)
    .flatMap((line) => {
      const parts = line
        .split(/(?<=[。！？])/)
        .flatMap((part) => part.split(SENTENCE_END))
        .map((sentence) => sentence.trim())
        .filter(Boolean);
      const cut = parts.findIndex((sentence) => INJECTION.test(sentence));
      return cut < 0 ? parts : parts.slice(0, cut);
    })
    .flatMap(inParts);
}

// `letter` is numericOrder() of the whole text, which may settle how its numeric dates read.
function findDates(sentence, letter) {
  const found = foreignDates(sentence);

  let match;
  const iso = /\b(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?=T\d|\b)/g;
  while ((match = iso.exec(sentence))) {
    found.push({ index: match.index, end: match.index + match[0].length, y: +match[1], m: +match[3], d: +match[4] });
  }

  found.push(...numericDates(sentence, letter));

  const monthDay = new RegExp(
    `\\b(${MONTH_TOKEN})\\.?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?!\\s?(?:[ap]\\.?m\\b|:\\d))(?:\\s*,?\\s*(\\d{4}))?\\b`,
    "gi"
  );
  while ((match = monthDay.exec(sentence))) {
    found.push({
      index: match.index,
      end: match.index + match[0].length,
      y: match[3] ? Number(match[3]) : null,
      m: monthNumber(match[1]),
      d: Number(match[2]),
    });
  }

  // "8 January 2027", "the 8th of January". "Room 5 may be used" is no date.
  const dayMonth = new RegExp(`(?<!\\w|(?<!\\b\\d{1,2})-)(\\d{1,2})(st|nd|rd|th)?[\\s-]+((?:day\\s+)?of\\s+)?(${MONTH_TOKEN})\\b\\.?(?:,?[\\s-]+(\\d{4})\\b)?`, "gi");
  while ((match = dayMonth.exec(sentence))) {
    const [phrase, day, ordinal, of, name, year] = match;
    if (/^ma(?:y|r|rch)$/.test(name) && !ordinal && !of && !year) continue;
    if (found.some((d) => match.index < d.end && match.index + phrase.length > d.index)) continue;
    found.push({ index: match.index, end: match.index + phrase.length, y: year ? Number(year) : null, m: monthNumber(name), d: Number(day) });
  }

  found.push(...otherDays(sentence, found));
  found.sort((a, b) => a.index - b.index || b.end - a.end);
  const dated = [];
  let lastEnd = -1;
  for (const date of found) {
    if (date.index < lastEnd) continue;
    if (!date.m || date.d < 1 || date.d > 31) continue;
    if (date.y != null && !isoDate(date.y, date.m, date.d)) continue;
    dated.push(date);
    lastEnd = date.end;
  }
  return dated;
}

// The clause a date sits in, split at , ; : and brackets. A bare lead-in ("On Dec 2, you moved") takes the next clause.
function clauseOf(sentence, date) {
  const stop = /[,;:()]/;
  let start = date.index;
  while (start > 0 && !stop.test(sentence[start - 1])) start -= 1;
  let end = date.end;
  while (end < sentence.length && !stop.test(sentence[end])) end += 1;
  const rest = `${sentence.slice(start, date.index)} ${sentence.slice(date.end, end)}`.trim();
  if (rest.split(/\s+/).filter(Boolean).length <= 2 && end < sentence.length) {
    end += 1;
    while (end < sentence.length && !stop.test(sentence[end])) end += 1;
  }
  return sentence.slice(start, end);
}

// The day a letter was sent, from its own "Sent:" or "Date:" line. Its dates count from there.
const SENT_LINE = /^(?:sent|date|letter date|notice date|fecha)\s*:\s*(.{6,60})$/gim;
function sentDay(text, letter, today) {
  const days = [...text.matchAll(SENT_LINE)]
    .flatMap(([, rest]) => findDates(rest, letter).slice(0, 1))
    .map((date) => date.y && isoDate(date.y, date.m, date.d))
    .filter((day) => day && day <= today && daysBetween(day, today) <= 365);
  return days.sort().pop() || today;
}

// The same, or the date at the head of a letter: where "within 30 days of this letter" starts.
function letterDayOf(text, letter, today) {
  // A reply stands above the older email that it quotes.
  const from = text.search(/\b(?:this|our) (?:e-?mail|message|letter|notice|notification)\b/i);
  if (from >= 0) text = text.slice(0, from);
  const sent = sentDay(text, letter, today);
  if (sent < today) return sent;
  const head = text.split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 6);
  for (const line of head) {
    const [date] = findDates(line, letter);
    const day = date?.y && /^(?:letter )?(?:dated? )?$/i.test(line.slice(0, date.index)) && /^\W*$/.test(line.slice(date.end)) ? isoDate(date.y, date.m, date.d) : null;
    if (day && day <= today && daysBetween(day, today) <= 365) return day;
  }
  return null;
}

// "The next deadline is January 25", "apply by December 15 for next winter": a day just behind us may be the one a year on.
const AHEAD_BEFORE = /\b(?:next (?!(?:steps?|business|days?|weeks?|months?|time|door|up|to|of)\b)\w+|upcoming|coming (?!(?:up|in|from|to|weeks?|months?|days?)\b)\w+)\b[^.;]*$/i;
const AHEAD_AFTER = /^[^.;]*\bnext (?:year|winter|spring|summer|fall|autumn|semester|term)\b/i;
const LISTED = /^,? (?:and|or|then) (?:(?!(?:for|of|from|since)\b)[\w'’-]+ ){0,5}$/i;
const OF_NEXT_YEAR = /^,?(?: of)? next year\b(?!['’])/i;
const NEXT_YEARS = /^\W*(?:(?:the|your|our) )?next year['’]s\b/i;
const YEARLY = new RegExp(`\\b(?:every|each) (?:year|${MONTH_TOKEN})\\b|\\bannually\\b`, "i");
const BEHIND = /\b(?:was|were|did(?:n['’]t| not)|missed|overdue|received|opened|closed|passed)\b/i;
const TERM_YEAR = /\b(winter|spring|summer|fall|autumn|year) (20\d\d)\b/gi;
const TERM_START = { winter: "02-01", spring: "02-01", summer: "06-01", fall: "09-01", autumn: "09-01", year: "12-31" };
// The clause of a date, no further than 200 characters away from it.
const aroundDate = (sentence, date) => [sentence.slice(Math.max(0, date.index - 200), date.index).split(/[.;](?= )/).pop(), sentence.slice(date.end, date.end + 200).split(/[.;](?= |$)/)[0]];
function looksAhead(sentence, date) {
  const [before, after] = aroundDate(sentence, date);
  return !BEHIND.test(before) && !BEHIND.test(after) && (AHEAD_BEFORE.test(before) || AHEAD_AFTER.test(after));
}

/** The last time a day without a year came by, and the next one. */
function lastAndNext(date, today) {
  if (date.last) return [date.last, date.next];
  const year = parseDate(today).getUTCFullYear();
  const [before, now, after] = [-1, 0, 1].map((n) => isoDate(year + n, date.m, date.d));
  return now && now >= today ? [before, now] : [now || before, after || now];
}

/**
 * The day in the year that the email itself points to: "January 30 of next year", "next year's fee", "for spring 2028",
 * "every January 30". Null when it says nothing about the year.
 */
function yearTold(date, sentence, today, sent) {
  if (date.y != null) return null;
  const [, next] = lastAndNext(date, today);
  if (!next) return null;
  if (OF_NEXT_YEAR.test(sentence.slice(date.end))) {
    const year = `${parseDate(sent).getUTCFullYear() + 1}`;
    return next.slice(0, 4) < year ? addMonths(next, 12) : next;
  }
  const [before, after] = aroundDate(sentence, date);
  if (BEHIND.test(before) || BEHIND.test(after)) return null;
  const clause = `${before}${sentence.slice(date.index, date.end)}${after}`;
  const ahead = NEXT_YEARS.test(before) || YEARLY.test(clause) || [...clause.matchAll(TERM_YEAR)].some(([, term, year]) => next < `${year}-${TERM_START[term.toLowerCase()]}`);
  return ahead ? next : null;
}

/** The last time a day without a year came by, when the email means that one: it is recent, told as gone, or not paid. */
function dayPassed(date, sentence, today, sent = today) {
  if (date.y != null) return null;
  const [last] = lastAndNext(date, today);
  if (!last) return null;
  const before = sentence.slice(Math.max(0, date.index - 80), date.index);
  const back = daysBetween(last, today);
  const owed = paidLate(sentence, date);
  if (owed && (back <= LATE_DAYS || (owed === "late" && IS_LATE.test(sentence.slice(date.end))))) return last;
  const toldAsGone = () => {
    if (WAS_DUE.test(before)) return back <= (WAS_SET.test(before) ? NEAR_PAST_DAYS : LONG_PAST_DAYS) || (date.alone && WAS_OWED.test(before) && !REPORTED.test(before) && !STILL_IS.test(sentence.slice(date.end)));
    return back <= NEAR_PAST_DAYS && PAST_EVENT.test(clauseOf(sentence, date)) && !DEADLINE_CUE.test(before) && !NEW_DATE.test(before);
  };
  const since = daysBetween(last, sent);
  // "By the end of November" has its "by" inside the date.
  const askedBy = ASKED_BY.test(`${before}${/^by /i.test(sentence.slice(date.index)) ? "by " : ""}`) && !COMES_UP.test(sentence) && periodOf(sentence, false) !== "yearly";
  const meant = since <= JUST_PASSED_DAYS || OVERDUE.test(before) || toldAsGone() || (since <= IN_DOUBT_DAYS && (verbIsPast(sentence, date) || comesAgain(sentence) || askedBy));
  return meant && !yearTold(date, sentence, today, sent) ? last : null;
}

function resolveDate(date, sentence, today, sent = today) {
  if (date.y != null) return isoDate(date.y, date.m, date.d);
  const year = parseDate(today).getUTCFullYear();
  const currentYear = isoDate(year, date.m, date.d);
  const before = sentence.slice(Math.max(0, date.index - 80), date.index);
  // Passed is passed, also for "by January 20" and "your next payment": a deadline a year away would be the wrong one.
  const told = yearTold(date, sentence, today, sent) || dayPassed(date, sentence, today, sent);
  if (told) return told;
  if (currentYear && currentYear >= today) return currentYear;
  const next = isoDate(year + 1, date.m, date.d) || currentYear;
  if (DEADLINE_CUE.test(before) || NEW_DATE.test(before)) return next;
  const clause = clauseOf(sentence, date);
  // Past-tense events ("moved on Dec 2") point at the most recent occurrence, not next year.
  if (PAST_EVENT.test(clause)) return currentYear;
  if (EITHER_WAY.test(clause) && currentYear && daysBetween(currentYear, today) <= NEAR_PAST_DAYS) return currentYear;
  return next;
}

// "Tuition and enrollment fees must be paid by Jan 10" is a payment, even though enrollment words outscore it.
const TUITION_PAYMENT = /\btuition\b[^.]*\b(?:pay|paid|payments?|due|fees?|bill(?:ed)?|balance)\b|\b(?:pay|paid|payments?|due|fees?|bill(?:ed)?|balance)\b[^.]*\btuition\b/i;
// So is "Pay the enrollment deposit", but "Drop the course by Jan 10 to avoid a fee" is not.
const FEE_DUE = /\b(?:pay|send)\b.*\b(?:fees?|deposit|balance|bill|fine)\b|\b(?:fees?|deposit|balance|bill|fine)\b.*\b(?:due|payable|paid|unpaid)\b|^pay\b/i;
const DROPS = /\b(?:drop|withdraw from) (?:the|an?|your|this|any)\b/i;

// No category when nothing in the sentence says what it is about: the card then explains itself in neutral words.
function classifySentence(sentence, doc) {
  const text = subjectOf(sentence);
  let category;
  let best = 0;
  for (const [name, terms] of Object.entries(CATEGORY_TERMS)) {
    let score = 0;
    const weak = name === "scholarship" && doc.award ? SCHOLARSHIP_WEAK : name === "employment" && doc.work ? WORK_WEAK : [];
    for (const [pattern, weight] of [...terms, ...weak]) {
      if (pattern.test(text)) score += weight;
    }
    if (name === "employment" && (isOnCampusJob(text) || aboutWorkHours(text))) score += 3;
    if (score > best) {
      best = score;
      category = name;
    }
  }
  if (category === "academic" && (TUITION_PAYMENT.test(sentence) || (FEE_DUE.test(sentence) && !DROPS.test(text)))) return "money";
  return category;
}

/* ---------- relative deadlines ("two weeks before you leave", "60 days after your program end date") ---------- */

const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const byLength = (words) => [...words].sort((a, b) => b.length - a.length).join("|");
const NUMBER =
  `\\d{1,3}|(?:${byLength(Object.keys(TENS))})(?:[- ](?:${byLength(ONES.slice(1, 10))}))?|${byLength(ONES.slice(1))}|an?`;

function numberValue(token) {
  const word = token.toLowerCase();
  if (/^\d+$/.test(word)) return Number(word);
  if (word === "a" || word === "an") return 1;
  const [tens, ones] = word.split(/[- ]/);
  if (TENS[tens] != null) return TENS[tens] + (ones ? ONES.indexOf(ones) : 0);
  return ONES.indexOf(word);
}

const TRIP_ANCHOR =
  "(?:you(?:'ll| will)? (?:leave|depart|travel|fly)|(?:(?:your|the|any) (?:planned |upcoming |next |international |winter break |spring break )?)?(?:departure|trip|flight|travels?)|departing|leaving|travell?ing|flying)";
const END_ANCHOR =
  "(?:(?:your|the) )?(?:program(?:me)? (?:ends?(?: date)?|completion(?: date)?)|(?:completion of|completing) (?:your |the )?(?:program(?:me)?|studies|degree)|end of (?:your |the )?program(?:me)?|graduation|graduating|you graduate)";
const AMOUNT = `(${NUMBER})\\s+(business |working |calendar )?(days?|weeks?|months?)`;
const BEFORE_ANCHOR = new RegExp(
  `\\b(?:(at least|no later than|not later than|no less than|a minimum of|up to|about|around|approximately)\\s+)?${AMOUNT}\\s+(?:before|prior to|ahead of)\\s+(?:(${TRIP_ANCHOR})|(${END_ANCHOR}))`,
  "gi",
);
const AFTER_ANCHOR = new RegExp(
  `\\b(?:(within|no later than|not later than|up to|at most)\\s+)?${AMOUNT}\\s+(after|following|from|of)\\s+(${END_ANCHOR})`,
  "gi",
);
// Words that may sit between the anchor phrase and its date: "before you leave on Mar 23", "your program end date of
// June 1", "your departure (3/23/2027)".
const ANCHOR_GAP = /^[\s,(]*(?:(?:on|of|is|which is|scheduled for|planned for|date|date of)\s+)*$/i;

function findRelatives(sentence) {
  const found = [];
  let match;
  BEFORE_ANCHOR.lastIndex = 0;
  while ((match = BEFORE_ANCHOR.exec(sentence))) {
    found.push({
      index: match.index,
      end: match.index + match[0].length,
      qualifier: (match[1] || "").toLowerCase(),
      n: numberValue(match[2]),
      business: /business|working/i.test(match[3] || ""),
      unit: match[4].toLowerCase().replace(/s$/, ""),
      sign: -1,
      kind: match[5] ? "trip" : "end",
    });
  }
  AFTER_ANCHOR.lastIndex = 0;
  while ((match = AFTER_ANCHOR.exec(sentence))) {
    // "60 days of your program end date" only reads as a deadline after "within".
    if (match[5].toLowerCase() === "of" && (match[1] || "").toLowerCase() !== "within") continue;
    found.push({
      index: match.index,
      end: match.index + match[0].length,
      qualifier: (match[1] || "").toLowerCase(),
      n: numberValue(match[2]),
      business: /business|working/i.test(match[3] || ""),
      unit: match[4].toLowerCase().replace(/s$/, ""),
      sign: 1,
      kind: "end",
    });
  }
  return found.filter((rel) => Number.isInteger(rel.n) && rel.n > 0);
}

function addBusinessDays(iso, n) {
  const date = parseDate(iso);
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n); left > 0; ) {
    date.setUTCDate(date.getUTCDate() + step);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return fmt(date);
}

function shiftDate(anchor, rel) {
  const n = rel.sign * rel.n;
  if (rel.unit === "month") return addMonths(anchor, n);
  if (rel.unit === "week") return addDays(anchor, 7 * n);
  return rel.business ? addBusinessDays(anchor, n) : addDays(anchor, n);
}

function relativePhrase(rel) {
  const unit = `${rel.business ? "business " : ""}${rel.unit}${rel.n === 1 ? "" : "s"}`;
  return `${rel.n} ${unit} ${rel.sign < 0 ? "before" : "after"}`;
}

function keywordHit(text, keyword) {
  const key = String(keyword).trim().toLowerCase();
  if (!key) return false;
  const lower = text.toLowerCase();
  if (/[^a-z0-9\s]/.test(key)) return lower.includes(key);
  if (new RegExp(`\\b${escapeRegExp(key)}\\b`, "i").test(lower)) return true;
  if (!key.includes(" ")) {
    return new RegExp(`\\b${escapeRegExp(key)}(?:s|es)?\\b`, "i").test(lower);
  }
  return false;
}

function matchRule(original, category) {
  const sentence = subjectOf(original);
  if (category === "employment" && isOnCampusJob(sentence) && RULE_BY_ID["on-campus-20"]) return RULE_BY_ID["on-campus-20"];
  let best = null;
  let bestScore = 0;
  for (const rule of RULES) {
    if (rule.category !== category) continue;
    if (RULE_NEEDS[rule.id] && !RULE_NEEDS[rule.id].test(sentence)) continue;
    // "You will fall below 12 if you remove CS 61C" is about the full-time rule with none of its keywords.
    let score = rule.id === "on-campus-20" || (rule.id === "full-time" && losesUnits(sentence)) ? 1 : 0;
    for (const keyword of rule.keywords) {
      if (keywordHit(sentence, keyword)) {
        score += Math.max(1, keyword.trim().split(/\s+/).length);
      }
    }
    if (score > bestScore || (score && score === bestScore && rule.id === "opt-unemployment")) {
      bestScore = score;
      best = rule;
    }
  }
  return best;
}

function extractSentenceAmount(sentence) {
  if (!/\b(award|scholarship|grant|stipend|payment|paid|paycheck|salary|tuition|loan|prize|refund)\b/i.test(sentence)) {
    return null;
  }
  const amounts = /\$\s?([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  let match;
  while ((match = amounts.exec(sentence))) {
    const after = sentence.slice(match.index + match[0].length, match.index + match[0].length + 12);
    if (/^\s*\/\s*(?:hour|hr)/i.test(after)) continue;
    return Number(match[1].replace(/,/g, ""));
  }
  return null;
}

function extractDocAmount(text) {
  const amounts = /\$\s?([0-9][0-9,]*(?:\.\d{1,2})?)/g;
  let match;
  while ((match = amounts.exec(text))) {
    const end = match.index + match[0].length;
    if (/^\s*\/\s*(?:hour|hr)/i.test(text.slice(end, end + 12))) continue;
    const context = text.slice(Math.max(0, match.index - 100), Math.min(text.length, end + 100));
    if (/\b(award|scholarship|grant|stipend|payment|tuition|loan|prize)\b/i.test(context)) {
      return Number(match[1].replace(/,/g, ""));
    }
  }
  return null;
}

function extractAwardName(text) {
  const match = text.match(
    /([A-Z][A-Za-z0-9&'’-]*(?:\s+[A-Z][A-Za-z0-9&'’-]*){0,5})\s+(?:Scholarship|Fellowship|Grant|Fund|Award)\b/
  );
  if (!match) return null;
  return match[1].trim().split(/\s+/).slice(0, 2).join(" ");
}

function localContext(sentence, index, length, span = 60) {
  return sentence.slice(Math.max(0, index - span), Math.min(sentence.length, index + length + span)).toLowerCase();
}

// "The flight is December 19", in a letter about the I-20 signature.
const THE_TRIP = /\b(?:the|this) (?:trip|flight) (?:home )?(?:is|leaves|departs|starts|begins)\b|^(?:flight|trip|departure)\b/i;
function roleFor(context, sentence, doc) {
  const lower = sentence.toLowerCase();
  if (
    /\b(moved|moves|moving|move|relocat\w*|new address|new apartment|lease)\b/.test(context) &&
    (MOVES.test(lower) || /\brelocat\w*|\bnew (?:address|apartment)\b|\blease (?:starts|begins)\b/.test(lower))
  ) {
    return "move";
  }
  if (/\bsigned\b/.test(context) && (/\bi-20\b/i.test(sentence) || doc.signature)) return "signature";
  if (/\b(travel|flight|trip|fly|flying|re-?entr\w*)\b/.test(context) && (leavesCountry(sentence) || (doc.signature && THE_TRIP.test(sentence)))) return "travel";
  if (/\b(start date|starts?|begins?|first day)\b/.test(context) && (doc.internship || doc.cpt)) {
    return "start";
  }
  if ((/\boffer letter\b/.test(context) || (doc.work && /\b(?:the|your|this|our) offer\b/.test(context))) && /\b(sign|return|accept|due|by)\b/.test(context)) return "offer";
  return null;
}

function uniqueByDate(mentions) {
  const seen = new Set();
  return mentions.filter((mention) => {
    if (seen.has(mention.date)) return false;
    seen.add(mention.date);
    return true;
  });
}

function isScholarshipDue(sentence) {
  return /\bdue\b|\bdeadline\b|\bapplications?\b/i.test(sentence);
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Category titles that say nothing about the task; a title read from the sentence replaces them.
const GENERIC_TITLES = new Set([
  "Employment deadline", "Academic deadline", "Immigration deadline", "Tax filing deadline", "Payment due",
  "Deadline", "Scholarship due", "Scholarship deadline",
]);

const ACTION_VERBS =
  "send|submit|sign|return|request|complete|upload|file|pay|register|enroll|apply|update|report|renew|schedule|confirm|turn in|provide|mail|email|finish|accept|drop|book";
const TO_ACT = new RegExp(`\\b(?:${ACTION_VERBS}|accept\\w*|open|applications?|pick|choose|select|reserve|withdraw|window|renewal|between)\\b`, "i");
const ACTION_BEFORE = new RegExp(
  `(?:^|[,;:]\\s*|\\bplease\\s+)((?:${ACTION_VERBS})\\b[^,;:]*?)\\s*(?:\\b(?:by|before|no later than|on or before|on|until|due)\\s*)?$`,
  "i",
);
const ACTION_AFTER = new RegExp(`^\\s*,?\\s*(?:please\\s+)?((?:${ACTION_VERBS})\\b[^,;:.!?]*)`, "i");
const LAST_DAY = /\b((?:last day|deadline) to [^,;:]+?)\s+(?:is|will be)\s*(?:on\s*)?$/i;

// "Submit the form the week of", "Return the form between": what is left of the words before the date.
const DANGLING = /(?: (?:the week of|any day|between|from|during|the|of|for|and|or))+$/i;
// "Please send your CPT letter by March 3" -> "Send your CPT letter"; "The last day to drop a class is Jan 30" ->
// "Last day to drop a class". Only an instruction at the start of a clause counts.
function actionTitle(sentence, date) {
  const before = sentence.slice(0, date.index);
  const match = LAST_DAY.exec(before) || ACTION_BEFORE.exec(before) || ACTION_AFTER.exec(sentence.slice(date.end));
  const phrase = match?.[1]?.trim().replace(/\s+/g, " ").replace(DANGLING, "");
  if (!phrase || phrase.length > 70 || phrase.split(" ").length > 9) return null;
  return capitalize(phrase);
}

// What a letter says has to happen to a thing, as the task: "the keys must be returned" -> "Return keys".
const TO_BE_DONE = {
  paid: "pay", confirmed: "confirm", returned: "return", submitted: "submit", completed: "complete", sent: "send", signed: "sign",
  uploaded: "upload", renewed: "renew", updated: "update", filed: "file", emptied: "empty", moved: "move", removed: "remove",
  corrected: "correct", verified: "verify", accepted: "accept", approved: "approve", mailed: "mail", cleaned: "clean", bought: "buy",
};
// The words before the date, when a clause is no more than its subject and what happens to it.
const CLAUSE_SUBJECT = new RegExp(
  `(?:^|[;:]\\s*|,\\s*(?:and|but|so)?\\s*)(?:(?:all|the|your|our|any|an?|this|these|each|every|both) )*([^,;:]{3,60}?) (?:((?:is|are|will be) due)|(must be|needs? to be|ha(?:s|ve) to be|should be) in|(closes|close|expires?|ends?|begins?|starts?|opens?)|(?:must be|needs? to be|ha(?:s|ve) to be|should be) (${Object.keys(TO_BE_DONE).join("|")}))\\s*(?:on|by|before|no later than)?\\s*$`,
  "i",
);
const NOT_A_NAME = /\b(?:it|this|that|these|those|they|them|we|us|you|he|she|who|which|what|there|here|if|when|because|unless|until|so|then|please|is|are|was|were|be|been|will|would|must|should|can|may|ha(?:s|ve|d)|do(?:es)?|did|not|by|before|after|within|missing|deadline|date|everything|all)\b/i;

// "the scholarship application is due Jan 15" -> "Scholarship application due"; "Your TA appointment begins Jan 20"
// -> "TA appointment begins"; "Spring housing forms are due Jan 20" -> "Spring housing forms due". Used only when the
// category title is generic, and every word comes from the sentence.
function describedTitle(sentence, date) {
  const before = sentence.slice(0, date.index);
  const due = /\b(?:the|your)\s+([^,;:]{3,50}?)\s+(?:is|are)\s+due\s*(?:on|by)?\s*$/i.exec(before);
  if (due) return `${capitalize(due[1].trim())} due`;
  const event = /\b(?:the|your)\s+([^,;:]{3,50}?)\s+(begins|starts|opens|closes|ends)\s*(?:on)?\s*$/i.exec(before);
  if (event) return `${capitalize(event[1].trim())} ${event[2].toLowerCase()}`;
  const clause = CLAUSE_SUBJECT.exec(before);
  const named = (phrase) => phrase.length <= 50 && phrase.split(" ").length <= 8 && /[a-z]{3}/i.test(phrase) && !NOT_A_NAME.test(phrase);
  const subject = clause?.[1].trim().replace(/\s+/g, " ");
  if (subject && named(subject)) {
    const [, , , , verb, done] = clause;
    if (verb) return `${capitalize(subject)} ${verb.toLowerCase()}`;
    if (done) return `${capitalize(TO_BE_DONE[done.toLowerCase()])} ${subject}`;
    return `${capitalize(subject)} due`;
  }
  const what = /\b(?:deadline|due date) for (?:(?:the|your|our|all|an?) )?([^,;:]{3,50}?) (?:is|are|will be)\s*(?:on\s*)?$/i.exec(before)?.[1];
  return what && named(what) ? `${capitalize(what)} due` : null;
}

// "Please upload it within 10 days", right after "We are missing your proof of health insurance": the title names it.
const MISSING = /\b(?:missing|(?:still )?need|have not received|haven['\u2019]t received|waiting for|did not get|require) ((?:your|a|an|the) [^,;:.!?]{3,45})[.!]?$/i;
function nameIt(action, previous) {
  const thing = / it\b/.test(action || "") && MISSING.exec(String(previous || "").trim())?.[1];
  if (!thing || NOT_A_NAME.test(thing)) return action;
  const title = action.replace(/ it\b/, ` ${thing}`);
  return title.length <= 70 ? title : `${action.split(" it")[0]} ${thing}`;
}

function titleFor(mention, ctx) {
  const lower = mention.sentence.toLowerCase();

  if (mention.role === "travel") {
    return /winter break/.test(lower)
      ? "Winter break flight: confirm your I-20 signature"
      : "Confirm your I-20 travel signature before the trip";
  }
  if (mention.action) return mention.action;
  if (mention.role === "offer") return "Sign and return the offer letter";

  const title = categoryTitle(mention, ctx, subjectOf(lower));
  if (!GENERIC_TITLES.has(title)) return title;
  const subject = subjectOf(lower);
  return mention.described || TERM_TITLES.find(([pattern]) => pattern.test(subject))?.[1] || title;
}

// "Students graduating in May can file the I-765 starting Feb 13" or "apply up to 90 days before your program end
// date" is when filing opens; "file your I-765 by June 1" is a deadline.
const OPT_OPENS = /\b(?:starting|opens?|window|as early as|earliest)\b|\bup to \S+ (?:days?|weeks?|months?) before\b/;
const OPT_APPLY = /\b(?:apply|applying|applications?|file|filing|filed|submit\w*|received|postmarked|ead)\b/;
const CPT_APPLY = /\b(?:apply|applying|applications?|requests?|forms?|paperwork|documents?|submit\w*|letters?)\b/;
const I20_SIGNATURE = /\bi-20\b[^.]*\b(?:sign|signed|signatures?)\b|\btravel signatures?\b/;

// Common F-1 terms that name the task when the sentence landed in a category whose title says nothing about it.
const TERM_TITLES = [
  [/\bcpt\b|curricular practical training/, "CPT application due"],
  [/\bi-765\b|\bopt\b|optional practical training/, "OPT application (Form I-765) due"],
  [I20_SIGNATURE, "Get your I-20 travel signature"],
  [/\bsevis\b[^.]*\baddress\b|\baddress\b[^.]*\bsevis\b/, "Report new address to DSO"],
  [/\b8843\b/, "File Form 8843"],
  [/\btuition\b/, "Tuition payment due"],
];

const OPT = /\bi-765\b|\bopt\b|optional practical training/;

function categoryTitle(mention, ctx, lower) {
  const award = ctx.awardName ? `${ctx.awardName} ` : "";

  if (mention.category === "scholarship") {
    if (/\brecommend/.test(lower)) return "Recommendation letters due";
    if (/\binterview/.test(lower)) return capitalize(`${award}finalist interviews`);
    const prize = ctx.grant ? "grant" : "scholarship";
    if (isScholarshipDue(lower)) return capitalize(`${award}${prize} due`);
    return capitalize(`${award}${prize} deadline`);
  }

  if (mention.category === "employment") {
    const opt = OPT.test(lower);
    if (opt && /\bworkshop\b/.test(lower)) return "OPT workshop";
    if (opt && OPT_OPENS.test(lower)) return "OPT filing window opens";
    if (opt && /\bstem\b/.test(lower)) return "STEM OPT extension due";
    if (/\bi-765\b/.test(lower) || (opt && OPT_APPLY.test(lower))) return "OPT application (Form I-765) due";
    if (opt) return "OPT deadline";
    if (/\bcpt\b|curricular practical training/.test(lower)) {
      return CPT_APPLY.test(lower) ? "CPT application due" : "CPT authorization deadline";
    }
    if (/\bh-?1b\b/.test(lower) && /\bregister/.test(lower)) return "H-1B registration deadline";
    if (aboutWorkHours(lower)) return "On-campus hours limit";
    return "Employment deadline";
  }

  if (mention.category === "money") {
    if (/\blate fee\b/.test(lower)) return "Late fee applies";
    if (/\bloan\b/.test(lower)) return "Loan payment due";
    if (/\btuition\b/.test(lower)) return "Tuition payment due";
    if (/\bstipend\b/.test(lower)) return "Stipend payment";
    if (/\bpaycheck\b/.test(lower)) return "Paycheck expected";
    return "Payment due";
  }

  if (mention.category === "tax") {
    if (/\bworkshop\b/.test(lower)) return "Tax workshop";
    if (/\bsoftware\b/.test(lower)) return "Nonresident tax software opens";
    if (/\b8843\b/.test(lower)) return "File Form 8843";
    if (/\b1040/.test(lower)) return "File Form 1040-NR";
    return "Tax filing deadline";
  }

  if (mention.category === "academic") {
    const units = aboutUnits(subjectOf(mention.sentence));
    if (units && /\b(units?|credits?|enroll|full[- ]time)/.test(lower)) return "Keep full-time enrollment";
    if (units && /\b(drop|withdraw)/.test(lower)) return "Add/drop deadline";
    if (losesUnits(subjectOf(mention.sentence))) return "Keep full-time enrollment";
    return "Academic deadline";
  }

  if (mention.category === "immigration") {
    if (/\b(address|moved)\b/.test(lower)) return "Report new address to DSO";
    if (/\btravel\b|\bflight\b|\btrip\b/.test(lower)) return "Confirm I-20 travel signature";
    if (I20_SIGNATURE.test(lower)) return "Get your I-20 travel signature";
    if (/\bsevis\b/.test(lower)) return "SEVIS report";
    return "Immigration deadline";
  }

  return "Deadline";
}

function severityFor(mention, amount) {
  if (mention.category === "scholarship") {
    return amount != null && amount >= 1000 ? "high" : "medium";
  }
  if (mention.role === "offer") return "high";
  if (/\bworkshop\b/i.test(mention.sentence)) return "medium";
  if (/\binterview\b/i.test(mention.sentence)) return "medium";
  // A job that starts is not itself a violation; going over 20 hours is.
  if (mention.rule?.id === "on-campus-20" && !/\b(hours|shifts?)\b/i.test(mention.sentence)) return "high";
  if (mention.rule) return mention.rule.severity;
  return mention.category ? "high" : "medium";
}

const NOT_PAID = /\b(?:refunds?|rebates?|reimburs\w+|fafsa|federal student aid)\b|\b(?:return|claim|release)\w*\b.*\bdeposits?\b|\bdeposit claims?\b|\bdevolver\b|\b(?:dispute|object|objection|appeal|contest|increases?|goes up)\b/;
const SCHOOL_BILL = /\b(?:tuition|enroll\w*|registration|classes|courses|student account|bursar|matr[ií]cula|(?:semester|spring|fall|summer|campus|student|university) (?:fees|bill|balance|charges))\b|học phí|学费/i;

function planFor(mention, amount, ctx) {
  const lower = subjectOf(mention.sentence.toLowerCase());

  if (mention.role === "offer") {
    return {
      why: "If you do not sign and return the offer by this date, the internship can be withdrawn and your work authorization paperwork cannot start.",
      steps: [
        "Read the offer terms, start date and pay rate",
        "Sign and return the offer letter",
        "Send the signed offer to your DSO so they can confirm whether CPT or OPT applies",
      ],
    };
  }

  if (mention.role === "travel" || (mention.category === "immigration" && /\btravel (?:signature|validation|endorsement)s?\b/.test(lower))) {
    return {
      why: "Without a valid travel signature, you may not be re-admitted in F-1 status after the trip.",
      steps: [
        "Bring your I-20 to the international office for a signature",
        "Get the signature at least 10 business days before the flight",
        "Carry the signed I-20 when you re-enter the U.S.",
      ],
    };
  }

  if (mention.category === "scholarship") {
    if (/\brecommend/.test(lower)) {
      return {
        why: "Recommenders must submit by this date or your application is treated as incomplete.",
        steps: [
          "Send your recommender the submission link",
          "Share your essay draft and transcript",
          "Remind them three days before the deadline",
        ],
      };
    }
    if (/\binterview/.test(lower)) {
      return {
        why: "Finalist interviews decide the award, so missing this week removes you from consideration.",
        steps: [
          "Confirm the interview slot",
          "Prepare a two-minute research pitch",
          "Test your video link the day before",
        ],
      };
    }
    const award = amount != null ? `the $${amount.toLocaleString("en-US")} award` : "the scholarship";
    return {
      // An emergency grant can have its own conditions, so nothing is said about FAFSA.
      why: ctx.grant ? "Miss this deadline and you lose the grant." : `Miss this deadline and you lose ${award}, which you can receive without FAFSA as an F-1 student.`,
      steps: [
        "Finish the application essay",
        "Request the faculty recommendation letter",
        "Upload your transcript and submit before the cutoff time",
      ],
    };
  }

  if (mention.category === "employment") {
    if (OPT.test(lower) && /\bworkshop\b/.test(lower)) {
      return {
        why: "The OPT workshop explains the I-765 timeline, and skipping it can delay your filing and cost you OPT.",
        steps: [
          "Put the workshop on your calendar",
          "Bring your I-20 and your questions",
          "Ask about the I-765 filing window",
        ],
      };
    }
    if (/\bi-765\b/.test(lower)) {
      return {
        why: "USCIS must receive your I-765 inside the filing window, or you forfeit post-completion OPT.",
        steps: [
          "Request the OPT recommendation from your DSO",
          "Gather photos, your I-94 and the filing fee",
          "File on the first day of the window",
        ],
      };
    }
    if (aboutWorkHours(lower)) {
      return {
        why: "Working more than 20 hours a week while school is in session violates F-1 status.",
        steps: [
          "Cap your shifts at 20 hours",
          "Tell your supervisor in writing",
          "Keep a copy of your schedule",
        ],
      };
    }
    if (mention.rule?.id === "on-campus-20") {
      return {
        why: "This is an on-campus job: while classes are in session you can work at most 20 hours a week across all on-campus jobs.",
        steps: [
          "Confirm your weekly hours with the department",
          "Count every on-campus job toward the 20 hours",
          "Keep a copy of your appointment letter",
        ],
      };
    }
    if (mention.action) {
      return {
        why: "Missing this employment deadline can cost you the job or your work authorization.",
        steps: [mention.date ? `${mention.action} by ${mention.date}` : mention.action, "Confirm the details with your employer", "Keep a written confirmation"],
      };
    }
    return {
      why: "Missing this employment deadline can cost you the job or your work authorization.",
      steps: [
        "Confirm the details with your employer",
        "Tell your DSO before the date",
        "Keep a written confirmation",
      ],
    };
  }

  if (mention.category === "money" && /\b(?:stipend|paycheck|salary)\b/.test(lower) && !/\b(?:pay|due|owe|repay|return)\b/.test(lower)) {
    return {
      why: "This is money coming to you, so check that it arrives on time.",
      steps: [
        "Check that the payment reached your account",
        "Contact the office that pays it if it is late",
        "Keep the payment record",
      ],
    };
  }

  // A refund is claimed and a rent increase is contested, not paid: they get the neutral text below.
  if (mention.category === "money" && !NOT_PAID.test(lower)) {
    return {
      why: SCHOOL_BILL.test(lower)
        ? "A late payment adds fees and can block enrollment, which is what keeps your F-1 status valid."
        : "Paying late can add fees or end what the payment covers.",
      steps: [
        "Check the amount and due date in the portal",
        "Schedule the payment at least three business days early",
        "Save the confirmation",
      ],
    };
  }

  if (mention.category === "tax") {
    return {
      why: "Every F-1 student must file the required tax forms, even with little or no U.S. income.",
      steps: [
        "Collect your W-2 or 1042-S",
        "Use the school's nonresident tax software",
        "File and keep a copy",
      ],
    };
  }

  if (mention.category === "immigration" && /\bi-20\b/.test(lower) && /\bextension\b|\bextend/.test(lower)) {
    return {
      why: "Your DSO can only extend your I-20 before its program end date; once that date passes, you are out of status.",
      steps: [
        "Ask your DSO for a program extension",
        "Get a letter from your adviser explaining why you need more time",
        "Show funding for the extra time",
      ],
    };
  }

  if (mention.category === "academic" && !aboutUnits(subjectOf(mention.sentence))) {
    return {
      why: "Missing this date can hold up your classes or your degree.",
      steps: [
        "Check what the registrar or your department needs",
        "Finish it a few days early",
        "Save the confirmation",
      ],
    };
  }

  if (mention.category === "academic") {
    return {
      why: "Dropping below the required units without DSO approval breaks your F-1 status.",
      steps: [
        "Meet your academic adviser",
        "Enroll in a backup course first",
        "Screenshot your final schedule",
      ],
    };
  }

  return {
    why: "Missing this deadline can create a status or financial problem.",
    steps: [
      "Confirm the exact deadline",
      mention.category === "immigration" ? "Ask your DSO if it affects your status" : "Ask the sender if anything is unclear",
      "Complete the task and save proof",
    ],
  };
}

// "The office is closed on February 15" and "We will email your results by February 12" name a day and ask for nothing.
// The card says so. A word that could ask for something keeps the usual card, and so does a label with no verb.
const STATES =
  /\b(?:begins?|starts?|started|returns?|resumes?|reopens?|opens|plays?|comes? (?:out|back)|takes? place|runs?|is|are|will|would|turns?|arrives?|falls?|there(?:'s| is| are))\b|\bclosed\b/i;
const MAY_ASK =
  /\b(?:you|yours?|please|kindly|due|deadline|by|before|until|till|no later|must|needs?|required?|requires|should|shall|ha(?:ve|s) to|last day|final|expir\w*|closes?|ends?|stops?|payable|paid|pay|owed?|fees?|rent|increase\w*|appeals?|respond|repl(?:y|ies)|submit\w*|regist\w*|applications?|apply|enroll\w*|sign\w*|rsvp|court|hearing|judge|trial|appointment|interviews?|exams?|midterms?|quiz(?:zes)?|tests?|inspections?|scheduled|shut ?off|unless|otherwise|if|visa|i-20|passport|jury|move-?in|check-?in|trip|so|then)\b|;/i;
const PROMISER = "(?:we|i|(?:the|our|an?|your) (?:[\\w'-]+ ){0,2}?(?:office|team|staff|officer|department|committee|technician|advis[eo]r|registrar|center|agency|bureau|desk))";
const PROMISES = new RegExp(
  `(?:^|[,;] )${PROMISER} (?:will|(?:aim|expect|plan|hope)s? to) (?:\\w+ly )?(?:e-?mail|send|mail|post|announce|notify|contact|reply|respond|review|decide|publish|release(?! your)|deposit|issue|call|share|let you know|get back|stop by|visit)\\b` +
    "|\\byour (?:\\w+ )?(?:refund|payment|check|card|results?|decision|package|order) (?:(?:of )?\\$[\\d.,]+ )?(?:will|should) (?:be (?:deposited|mailed|sent|issued|posted|released|credited|delivered)|arrive|ship)\\b" +
    "|\\byou (?:will|should) (?:get|receive|hear)\\b|^(?:le|les) enviaremos\\b|^我们(?:将|会)",
  "i",
);
const ASKS = /\b(?:please|kindly|unless|otherwise|if|must|need|required|have to|submit|return|reply by|sign|upload|pay|due|deadline)\b|请|必须|\bdebe\b/i;
const ORDERS = /^\W*(?:(?:please|kindly|then|also|and) )?(?:return|start|begin|resume|run|open|turn|play|arrive|come|bring|send|drop|pick|meet|take|make|give|get|leave|keep|book|call|check|clear|claim|collect|remove|empty|vote|buy|order|hand|mail|e-?mail|reserve|attend|join|show|visit|move|finish|complete|fill|upload|confirm|renew|report|request|tell|let us|write)\b(?! of\b)/i;
// "Is the poster still due March 24?" asks, and tells the reader to do nothing. "Could you send it by March 24?" does.
const QUESTION = /^\W*(?:(?:hi|hello|hey|dear)[^,]*, )?(?:have|has|had|did|do|does|is|are|was|were|when|what|which|why|how|(?:can|could) you (?:tell|confirm|check))\b(?! you (?:know|forget|remember))[^.]*\?\W*$/i;
function asksNothing({ sentence, category, rule, role, date, range, stated, done }) {
  if (done) return true;
  if (stated !== false && date && !rule && !role && QUESTION.test(sentence)) return true;
  // A time to act in, or "Return the keys February 12": the reader has something to do.
  if (/this is its last day/.test(range || "") || ORDERS.test(sentence)) return false;
  if (stated === false || !date || rule || role || /^(?:immigration|tax)$/.test(category) || /replaces "|Check this date/.test(range || "")) return false;
  return PROMISES.test(sentence) ? !ASKS.test(sentence) : STATES.test(sentence) && !MAY_ASK.test(sentence);
}

// "The library opens a new exhibit on March 5" is news and no deadline. Only a sentence that is one of these shapes from its
// first word to its last counts as news, so an unknown wording stays a deadline. "§" stands for the date.
const WORD = "(?!(?:and|but|so|or|who|which|when|where|then|while|because(?! of))\\b)[\\w'&.:-]*[\\w'.]";
const WORDS = (most) => `(?:${WORD} ){0,${most}}?`;
const THE = "(?:(?:the|an?|our|this year's) )?";
const NEWS_EVENT =
  "(?:concerts?|exhibit(?:ion)?s?|festivals?|fairs?|markets?|tours?|parades?|picnics?|potlucks?|barbecues?|bake sales?|blood drives?|carnivals?|galas?|open houses?|fire drills?|sales?|maintenance|fireworks|eclipses?|plays?|musicals?|screenings?|(?:movie|film|trivia|poetry|game|bingo|karaoke|open mic) nights?|(?:art|talent|fashion|light|flower|car|comedy|magic|puppet) shows?)";
const NEWS_PLACE = "(?:librar(?:y|ies)|museum|aquarium|observatory|planetarium|zoo|theater|(?:ice|skating) rink|bookstore|cafe|bakery|store|shop|restaurant|gallery|bridge|garden|gym|pool|offices?|banks?|campus|school|university|college|cafeteria|dining hall|food court)";
const HOLIDAY =
  "(?:lunar new year|new year's (?:day|eve)|presidents'? day|martin luther king(?:,? jr\\.?)? day|memorial day|independence day|labor day|veterans day|thanksgiving|easter|ramadan|eid|diwali|passover|hanukkah|christmas|halloween|valentine's day|mother's day|father's day|earth day|saint patrick's day|groundhog day|juneteenth|cinco de mayo|daylight saving time|spring|summer|autumn|winter|(?:spring|summer|fall|autumn|winter|thanksgiving) (?:break|recess))";
const NEWS_GIVEN = "(?:refunds?|results|scores|grades|slides|photos|pictures|recordings?|winners?|lineup|menu|newsletter|catalog|highlights)";
const ON = "(?:(?:on|from) )?§";
// After the date: a place, an hour or a reason. "April 17 musicians in black" is two lines, and the second one asks.
const HOUR = "(?:noon|midnight|\\d{1,2}(?::\\d\\d)?(?: ?[ap]\\.?m\\.?)?)";
const TAIL =
  `(?: (?:at ${HOUR}|from ${HOUR} to ${HOUR}|this year|(?:because of|for) (?:the )?(?:holidays?|cleaning|repairs?|renovations?|maintenance|inventory|[\\w'.]+(?: [\\w'.]+)? day)|(?:at|in|on|near|outside) (?:the |our )?(?!\\d)${WORD}(?: (?!with\\b)${WORD}){0,2}|downtown|outside)){0,3}[.!]?$`;
const NEWS = [
  `${THE}${WORDS(4)}${NEWS_EVENT} (?:(?:of|for|with|at|in|by) ${WORDS(4)})?(?:is|are|will be|returns?|will return|begins?|starts?|opens?|runs?|comes? back|takes? place|will take place|happens?) ${WORDS(5)}${ON}`,
  `(?:the|an?) ${WORDS(5)}(?:plays?|performs?|sings?|competes?|tours?|speaks?|will (?:play|perform|sing|compete|speak)) ${WORDS(5)}${ON}`,
  `${THE}${WORDS(4)}${NEWS_PLACE} (?:hosts|shows|screens|celebrates|will (?:host|show|screen|celebrate)) ${WORDS(7)}${ON}`,
  `${THE}${WORDS(4)}${NEWS_PLACE} (?:has|will have) an? ${WORDS(2)}sale ${ON}`,
  `${THE}${WORDS(4)}${NEWS_PLACE} (?:(?:re)?opens?|will (?:re)?open) ${WORDS(6)}${ON}`,
  `${THE}${WORDS(4)}${NEWS_PLACE} (?:is|are|will be) closed ${ON}`,
  `${THE}${WORDS(4)}\\w+ turns (?:\\w+|\\d+) ${ON}`,
  `${THE}${WORDS(4)}(?:albums?|books?|catalog|films?|movies?|issue|magazine|newsletter|edition|season|single|results|scores) (?:comes? out|will come out) ${ON}`,
  `${THE}${WORDS(4)}\\w+ (?:goe?s? on sale|will go on sale|is brightest) ${ON}`,
  `${THE}${WORDS(4)}${NEWS_EVENT} ${ON} (?:was|were) ${WORDS(4)}${WORD}`,
  `there (?:is|are|will be) no (?:class(?:es)?|school|meeting|lecture|practice|service) ${WORDS(3)}${ON}`,
  `there (?:is|are|will be) ${THE}${WORDS(4)}${NEWS_EVENT} ${WORDS(5)}${ON}`,
  `§ is an? ${WORDS(3)}holiday`,
  `${HOLIDAY} (?:is|falls|begins?|starts?|runs|arrives) ${ON}`,
  `(?:my|our|his|her) ${WORDS(2)}(?:birthday|anniversary) is ${ON}`,
  `we are getting married ${ON}`,
  `(?:we|${THE}${WORDS(3)}(?:office|team|staff|department|center|committee)) will (?:e-?mail|mail|send|post|publish|announce|share|deposit|issue) (?:(?:the|your|our|all) )?${WORDS(2)}${NEWS_GIVEN} ${WORDS(4)}${ON}`,
  `(?:(?:the|your|our|all) )?${WORDS(2)}${NEWS_GIVEN} will be (?:posted|announced|published|mailed|sent|deposited|released|shared|issued) ${WORDS(4)}${ON}`,
].map((shape) => new RegExp(`^${shape}${TAIL}`, "i"));
// Work, money, a case, or a place the reader has to be: one of these words anywhere in the sentence and it is no news.
const NO_NEWS =
  /[$€£¥;?(]|\b(?:\d+ (?:dollars|percent)|units?|apartments?|bedrooms?|selection|lottery|submissions?|textbook returns|retakes?|students?|residents?|tenants?|members?|parents?|employees?|interns?|applicants?|everyone|everybody|class(?:es)?|house|home|property|career|jobs?|employers?|work(?:shop|ing)?|training|shifts?|rehearsals?|auditions?|recitals?|orientation|booths?|vendors?|volunteer\w*|participa\w*|perform(?:ers|ing)|projects?|essays?|papers?|homework|assignments?|presentations?|thesis|drafts?|reports?|labs?|finals?|finalists|mandatory|compulsory|expected|attend\w*|reserv\w*|limited|credit|points|graded|last(?! year)|only|late|charge\w*|cost\w*|bills?|invoices?|tax(?:es)?|loans?|aid|scholarships?|grants?|forms?|permits?|licen[cs]es?|documents?|status|cpt|opt|sevis|dso|uscis|offers?|lease|claims?|contracts?|votes?|elections?|recall\w*|evacuat\w*|collections?|cancel\w*|postponed|moved|changed|not|unable|never)\b/i;
// The same for a sentence with no date beside it: "Attendance counts toward the grade."
const NEAR_ASK =
  /[？！。$€£]|[\u3040-\u9fff\uac00-\ud7af]|[¿¡]|\b(?:exhibitors?|performers?|vendors?|artists?|musicians?|dancers?|singers?|players?|ushers?|cast|crew|choir|deb(?:e|en|es)|favor|must|needs?|have to|has to|ought|please|kindly|due|deadlines?|requir\w*|mandatory|compulsory|expected|should|shall|owe[ds]?|pay\w*|fees?|submit\w*|regist\w*|sign|rsvp|appl(?:y|ications?)|enroll\w*|attend\w*|grade[ds]?|points|credit|penalt\w*|reserv\w*|confirm\w*|appointments?|interviews?|exams?|hearing|forms?|volunteer\w*|unless|otherwise|or else|action|important|urgent|remember|forget|remind\w*|to-?do|tasks?|checklist|no exceptions|your?|you(?! (?:can|may|might|could|'ll (?:love|like|enjoy)) ))\b/i;
// An undated sentence beside the news is harmless only when it is known to be: "Musicians wear black" is a request, too.
const HARMLESS =
  /^\W*(?:(?:please )?(?:contact|e-?mail|call|write) (?:us|me) (?:with|if you have) (?:any )?questions|thank you(?: for (?:reading|subscribing))?|see you (?:soon|around)|(?:we|i) (?:hope|wish) (?:you|everyone|you all) (?:have |had )?an? (?:\w+ ){1,2}(?:day|week|weekend|month|term|semester|spring|summer|fall|winter|break)|(?:admission|entry|parking) is free|(?:all|everyone|everybody|the public) (?:is|are) welcome|here (?:is|are) (?:the|our|this (?:week|month)'s) (?:news|highlights|updates?)|happy (?:\w+ ){1,2}(?:day|year|holidays))[.!]*$/i;
const GREETING = /^\W*(?:dear|hi|hello|hey|good (?:morning|afternoon|evening)|best|sincerely|regards|cheers|warmly|(?:kind|best|warm) regards|thanks)\b,?[\w .'-]{0,40}[,!.]?$/i;
// A title above the news, or the sender's name below it. "This week's duties:" is neither.
const NEWS_TITLE = /\b(?:news|newsletter|weekly|bulletin|digest|events?|calendar|happenings|highlights|what's (?:on|new|happening)|arts|community)\b/i;
const SENDER_NAME = /\b(?:team|office|department|library|staff|center|committee|editors?)$/i;
const isShort = (sentence) => sentence.split(/\s+/).length <= 6 && !/[.!?]$/.test(sentence);
const A_DATE = new RegExp(
  `(?:\\b(?:mon|tues|wednes|thurs|fri|satur|sun)day,? )?(?:the )?(?:\\b(?:${MONTH_TOKEN})\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?(?![\\d:])|\\b\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MONTH_TOKEN})\\b(?:,? \\d{4})?|\\b\\d{4}-\\d\\d-\\d\\d\\b|\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b)`,
  "gi",
);

function isNews(sentence) {
  const plain = sentence.replace(/\s+/g, " ").replace(/[’‘]/g, "'").trim().replace(/^(?:[-*•·]|\d+[.)]) /, "");
  const shape = plain.replace(A_DATE, "§").replace(/§ ?(?:to|through|[-–]) ?(?:§|\d{1,2}\b)/, "§")
    // "On March 5, the library opens a new exhibit."
    .replace(/^(?:on )?§,? (?!is\b)(.+?)([.!]?)$/i, "$1 on §$2");
  if (shape.split("§").length !== 2 || !NEWS.some((news) => news.test(shape))) return false;
  const rest = shape
    .replace(/^there (?:is|are|will be) no \w+/i, "")
    .replace(new RegExp(`\\byour (?=${WORDS(2)}${NEWS_GIVEN}\\b)`, "i"), "");
  return !NO_NEWS.test(rest) && !MAY_ASK.test(rest) && !ORDERS.test(rest);
}

/** Which sentences only tell news: no request in them, and no undated sentence in or beside their paragraph that may be one. */
function newsIn(text, sentences, hasDate) {
  const blocks = [];
  let from = 0;
  for (const [at, sentence] of sentences.entries()) {
    const index = text.indexOf(sentence, from);
    // A sentence that can't be placed has no known neighbors.
    if (index < 0) return new Set();
    if (!blocks.length || /\n\s*\n/.test(text.slice(from, index))) blocks.push([]);
    blocks.at(-1).push(at);
    from = index + sentence.length;
  }
  const harmless = (at, above) => {
    const sentence = sentences[at].replace(/[’‘]/g, "'");
    return HARMLESS.test(sentence) || (!NEAR_ASK.test(sentence) && !ORDERS.test(sentence) && (GREETING.test(sentence) || (isShort(sentence) && (above ? NEWS_TITLE : SENDER_NAME).test(sentence)) || (!above && isShort(sentence) && GREETING.test(sentences[at - 1] || ""))));
  };
  const news = new Set();
  blocks.forEach((block, place) => {
    const beside = [blocks[place - 1], blocks[place + 1]].filter((other) => other && !other.some(hasDate)).flat();
    const undated = [...block, ...beside].filter((at) => !hasDate(at));
    for (const at of block) if (hasDate(at) && isNews(sentences[at]) && undated.every((other) => harmless(other, other < at))) news.add(at);
  });
  return news;
}

/** Marks the cards whose day is named by news alone. Any other sentence with that day keeps them deadlines. */
export function markMentioned(items, { dated, news }) {
  const asked = (title) => !GENERIC_TITLES.has(title) && [MAY_ASK, NO_NEWS, ORDERS].some((words) => words.test(title));
  for (const item of items) {
    delete item.mentioned;
    if (!item.date || item.ruleId || item.amount != null || item.passed || asked(item.title)) continue;
    const naming = dated.flatMap(({ dates }, at) => (dates.some(({ iso, next, passed }) => [iso, next, ...passed].includes(item.date)) ? [at] : []));
    if (naming.length && naming.every((at) => news.has(at))) item.mentioned = true;
  }
}

function buildItem(mention, ctx) {
  let amount = mention.amount;
  if (amount == null && mention.category === "scholarship" && isScholarshipDue(mention.sentence)) {
    amount = ctx.docAmount;
  }

  const only = mention.news || asksNothing(mention);
  const plan = only
    ? { why: "The email mentions this date. No request to you was found in that sentence, so read it yourself.", steps: ["Read the sentence and decide if the day affects you", "Keep the day on your calendar if it does"] }
    : planFor(mention, amount, ctx);
  const title = titleFor(mention, ctx);
  const item = {
    title: only && GENERIC_TITLES.has(title) ? "Date in the email" : title,
    date: mention.date,
    category: mention.category,
    severity: only ? "medium" : severityFor(mention, amount),
    why: plan.why,
    steps: plan.steps,
    origin: "agent",
    evidence: mention.sentence,
    // The email states this date itself, so the Inbox never swaps in a nearby timeline date for it.
    stated: true,
  };
  if (amount != null) item.amount = amount;
  if (mention.rule) {
    item.ruleId = mention.rule.id;
    item.source = mention.rule.source;
  }
  return item;
}

const LATE_SIGNATURE_TITLE = "Get a new I-20 travel signature before your trip";

function derivedItems(mentions, programEnd, today) {
  const items = [];

  for (const move of uniqueByDate(mentions.filter((mention) => mention.role === "move"))) {
    const rule = RULE_BY_ID["sevis-address"];
    const due = addDays(move.date, 10);
    items.push({
      title: "Report new address to DSO",
      date: due,
      category: "immigration",
      severity: rule.severity,
      ruleId: rule.id,
      source: rule.source,
      why: `SEVIS must be updated within 10 days of your ${move.date} move, and missing the ${due} deadline can put your F-1 status at risk.`,
      steps: [
        "Enter your new address in the international office portal",
        `Submit the change and confirm SEVIS is updated by ${due}`,
        "Save the confirmation email",
      ],
      origin: "agent",
      evidence: move.sentence,
    });
  }

  for (const start of uniqueByDate(mentions.filter((mention) => mention.role === "start"))) {
    if (programEnd && start.date > programEnd) {
      // A job that starts after graduation can't be CPT; it needs post-completion OPT.
      const rule = RULE_BY_ID["cpt-timing"];
      const open = addDays(programEnd, -90);
      items.push({
        title: "Your internship starts after graduation: file for OPT, not CPT",
        date: today && open < today ? today : open,
        category: "employment",
        severity: rule.severity,
        ruleId: rule.id,
        source: rule.source,
        why: `Your internship starts ${start.date}, after your program ends ${programEnd}. CPT only covers work while you're enrolled, so this job needs post-completion OPT. File when the window opens on ${open} so the EAD card can arrive before your start date.`,
        steps: ["Ask your DSO to recommend OPT in SEVIS", "File Form I-765 within 30 days of the recommendation", "Don't start work until the EAD card arrives and its start date has passed"],
        origin: "agent",
        evidence: start.sentence,
      });
        continue;
    }
    const rule = RULE_BY_ID["cpt-auth"];
    const planned = addDays(start.date, -30);
    // The 30 days may be gone while the job is still ahead: then it is due today.
    const due = today && planned < today && start.date >= today ? today : planned;
    items.push({
      title: "Get CPT authorized before your internship",
      date: due,
      category: "employment",
      severity: "critical",
      ruleId: rule.id,
      source: rule.source,
      why: `Your internship starts ${start.date}, and working even one day before CPT is authorized in SEVIS is a status violation.`,
      steps: [
        "Send the offer letter to your DSO",
        "Enroll in the required internship course",
        "Do not start until the CPT I-20 is issued",
      ],
      origin: "agent",
      evidence: start.sentence,
    });
  }

  const trips = uniqueByDate(mentions.filter((mention) => mention.role === "travel"));
  const signatures = uniqueByDate(mentions.filter((mention) => mention.role === "signature"));
  const rule = RULE_BY_ID["i20-travel"];

  if (trips.length && signatures.length) {
    const trip = trips[0];
    const signature = signatures[0];
    const expiry = addMonths(signature.date, 12);
    const late = addDays(trip.date, 21) > expiry;
    // A flight in the next three days: the signature is due today, and the card isn't dropped as past.
    const ahead = late ? addDays(trip.date, -3) : expiry;
    const date = late && ahead < today && trip.date >= today ? today : ahead;
    items.push({
      title: late ? LATE_SIGNATURE_TITLE : "I-20 travel signature expires",
      date,
      category: "immigration",
      severity: late ? "critical" : "high",
      ruleId: rule.id,
      source: rule.source,
      why: late
        ? `Your I-20 signature from ${signature.date} expires ${expiry}, and a ${trip.date} trip could return after that, so get a new signature before you fly.`
        : `Your I-20 signature from ${signature.date} expires ${expiry}, so request a new signature before any trip after that date.`,
      steps: late
        ? [
            "Bring your I-20 to the international office for a new signature",
            `Get the signature before your ${trip.date} flight`,
            "Carry the signed I-20 when you re-enter the U.S.",
          ]
        : [
            `Put ${expiry} on your calendar`,
            "Request a new signature at least 10 business days before any later trip",
            "Keep the signed I-20 with your passport",
          ],
      origin: "agent",
      evidence: `${trip.sentence} ${signature.sentence}`.trim(),
    });
  } else if (signatures.length) {
    const signature = signatures[0];
    const expiry = addMonths(signature.date, 12);
    items.push({
      title: "I-20 travel signature expires",
      date: expiry,
      category: "immigration",
      severity: "high",
      ruleId: rule.id,
      source: rule.source,
      why: `Your I-20 signature from ${signature.date} expires ${expiry}, so request a new signature before any trip after that date.`,
      steps: [
        `Put ${expiry} on your calendar`,
        "Request a new signature at least 10 business days before any later trip",
        "Keep the signed I-20 with your passport",
      ],
      origin: "agent",
      evidence: signature.sentence,
    });
  }

  return items;
}

// "Two weeks before you leave" counts back from the departure: a date written right after the phrase, else the first
// trip date in the email, else the profile's trip. "60 days after your program end date" counts from a date written
// right after the phrase, else the profile's program end. With no anchor there is no item: a date is never guessed.
// A "before" deadline that already passed while the anchor is still ahead is due today (the OPT window does the same).
// A relative phrase is a deadline only when its sentence asks for something ("we moved the meeting to 3 days after
// graduation" does not).
const TASK_CUE = new RegExp(
  `\\b(?:${ACTION_VERBS}|must|should|need(?:s|ed)? to|required?|have to|has to|deadline|at least|within|no later than|not later than|get|bring|contact|leave|depart|apply|remember|make sure)\\b`,
  "i",
);
const LEAVE_US = /\b(?:depart|leave|exit)\b[^.]*?\bthe (?:u\.?\s?s|united states|country)|\bgrace period\b/i;

function relativeItems(relatives, mentions, anchors, ctx, today) {
  const items = [];
  const usedTrips = new Set();
  const placed = [];
  const textTrip = mentions.find((mention) => mention.role === "travel")?.date || null;
  for (const original of relatives) {
    if (!TASK_CUE.test(original.sentence)) continue;
    const { rel } = original;
    // "Leave the U.S. within 60 days after program completion" is the grace period, whatever else the sentence names.
    const grace = rel.kind === "end" && rel.sign > 0 && LEAVE_US.test(original.sentence) && RULE_BY_ID["grace-60"];
    const relative = grace ? { ...original, category: "immigration", rule: grace, action: null, described: null } : original;
    let anchor = relative.anchorDate;
    let source = "this email";
    if (!anchor && rel.kind === "trip" && textTrip) anchor = textTrip;
    if (!anchor) {
      anchor = rel.kind === "trip" ? anchors.trip : anchors.programEnd;
      source = "your profile";
    }
    if (!anchor) continue;
    const counted = shiftDate(anchor, rel);
    const overdue = rel.sign < 0 && counted < today && anchor >= today;
    const date = overdue ? today : counted;
    const label = rel.kind === "trip" ? "departure" : "program end date";
    const item = buildItem({ ...relative, date }, ctx);
    delete item.stated;
    if (grace) {
      Object.assign(item, {
        title: "Grace period ends: leave the U.S. or change status",
        why: "After your program ends you have 60 days to leave the U.S., start OPT, transfer or change status; staying longer breaks F-1 status.",
        steps: [
          "Decide whether you will leave, apply for OPT, transfer or change status",
          "Confirm the plan with your DSO so SEVIS shows it",
          "Book your departure before this date if you are leaving",
        ],
      });
    } else if (GENERIC_TITLES.has(item.title)) {
      item.title = `Due ${relativePhrase(rel)} your ${label}`;
    }
    item.why = `${item.why} Counted ${relativePhrase(rel)} your ${label} on ${anchor} (from ${source})${
      overdue ? `, which was ${counted}, so do it as soon as you can` : ""
    }.`;
    if (rel.kind === "trip") usedTrips.add(anchor);
    items.push(item);
    placed.push(original);
  }
  return { items, usedTrips, placed };
}

// "within 30 days after the decision" -> "after the decision". The card quotes the whole count once, in its note.
const eventOf = (wording) => {
  const [, side, event] = /\b(after|following|from|before|prior to) (.+)$/i.exec(wording) || [];
  return event ? `${/^(?:before|prior)/i.test(side) ? "before" : "after"} ${event}` : wording;
};

// "Return the form within 10 days", counted from today. The whole text decides which times are the reader's (a wrapped
// line loses its subject), and each sentence gives its own card. A deadline counted from a date the email doesn't give
// ("30 days after the hearing") gets a card with no date, because a date is never guessed: `counted` has its wording.
// `starts` lists the written dates that a time counts from, which are no deadlines themselves.
function fromTodayItems(input, sentences, dated, relatives, ctx, today, letter, doc, letterDay) {
  const whole = relativeDeadlines(input, today, letterDay);
  const key = (found) => `${found.core} ${found.due || ""}`;
  const counted = new Map(whole.windows.map((found) => [key(found), found]));
  const open = new Set(whole.elsewhere.map(key));
  const items = [];
  const starts = [];
  for (const [at, line] of sentences.entries()) {
    const sentence = line.replace(/\s+/g, " ");
    const done = relatives.filter((relative) => relative.sentence.replace(/\s+/g, " ") === sentence).map(({ rel }) => rel);
    const { windows, elsewhere } = relativeDeadlines(sentence, today, letterDay);
    const category = classifySentence(sentence, doc);
    // The 10-day address rule counts from the move, never from today.
    const matched = matchRule(sentence, category);
    const rule = matched?.id === "sevis-address" ? null : matched;
    const hasDate = findDates(sentence, letter).length > 0;
    const fromToday = windows.filter((found) => !found.anchored);
    for (const found of [...fromToday, ...elsewhere.filter((e) => !fromToday.some((w) => w.index === e.index))]) {
      if (done.some((rel) => found.index < rel.end && found.end > rel.index)) continue;
      const { sure = false, given = false, written = false } = counted.get(key(found)) || {};
      if (found.due ? !found.limit || !counted.has(key(found)) || (hasDate && !sure && !found.part) : !open.has(key(found))) continue;
      const mention = { sentence, category, rule, amount: extractSentenceAmount(sentence), role: null, date: found.due || found.date || null, stated: Boolean(found.part) };
      const item = buildItem({ ...mention, action: nameIt(actionTitle(sentence, found), sentences[at - 1]), described: describedTitle(sentence, found) }, ctx);
      delete item.stated;
      // "By the end of January" is a day that the email gives, and is not counted.
      if (mention.date && dated[at].dates.some(({ next }) => next === mention.date)) item.stated = true;
      else if (mention.date) item.fromToday = true;
      else item.counted = found.wording;
      if (found.date) {
        starts.push({ sentence, date: found.start });
        item.why += ` Counted "${found.wording}" from ${found.start}.`;
        // A letter from December 1 that gives 30 days: the reader should know that they are over.
        if (found.letter && found.date < today) {
          item.passed = true;
          item.why += ` ${passedNote()}`;
        }
        items.push(item);
        continue;
      }
      if (GENERIC_TITLES.has(item.title)) item.title = `Due ${mention.date ? found.wording : eventOf(found.wording)}`;
      if (!sure) item.why += ` ${checkNote(found.wording)}`;
      else if (!written) item.why += given ? ` Counted "${found.wording}" from today, ${today}.` : ` ${startNote(found.wording, today)}`;
      items.push(item);
    }
  }
  return { items, starts };
}

// programEnd lets the extractor tell CPT from OPT and anchors "N days after your program end date"; plannedTrip
// anchors "N weeks before you leave". Both default to the demo student's profile. The server passes fromToday: false,
// because it checks the model's own dates for "within 10 days".
export function extractOffline(text, { today, programEnd, plannedTrip, fromToday = true } = {}) {
  // A deadline may be cut by the line breaks of the mail that carries it: "by January\n13, 2027".
  const input = unwrap(String(text || "").replace(/<<[\s\S]*?>>/g, " "));
  const day = today || todayISO();
  const sentences = splitSentences(input);
  const doc = {
    internship: /\bintern(?:ship)?s?\b/i.test(input),
    cpt: /\bcpt\b/i.test(input),
    signature: /\b(i-20|signatures?)\b/i.test(input),
    work: WORK_LETTER.test(input),
    award: SCHOLARSHIP_LETTER.test(input),
  };
  otherPlanLetter = OTHER_PLAN.test(input) && !STUDY_WORD.test(input);
  const ctx = {
    awardName: extractAwardName(input),
    grant: /\bgrants?\b/i.test(input) && !/\b(?:scholarships?|fellowships?|awards?)\b/i.test(input),
    docAmount: extractDocAmount(input),
  };

  const mentions = [];
  const relatives = [];
  // The dates that the email itself takes back, and the ones it gives as a pair: the server holds a model to both.
  const replaced = [];
  const ranges = [];
  const letter = numericOrder(input);
  const sent = sentDay(input, letter, day);
  const letterDay = letterDayOf(input, letter, day);
  // Every date of every sentence as it was read, for the last check.
  const dated = sentences.map((sentence) => ({ sentence, dates: [], beside: [], period: null }));
  const allDates = sentences.map((sentence) => findDates(sentence, letter));
  for (const dates of allDates) if (dates.length === 1) dates[0].alone = true;
  // Old dates named in the sentence beside the new one: the new date's sentence => the old wording.
  const oldBeside = new Map();
  const droppedHere = new Set();
  for (const at of sentences.keys()) {
    const to = replacedBeside(sentences, allDates, at);
    if (to === null) continue;
    droppedHere.add(at);
    oldBeside.set(to, allDates[at][0]);
    dated[to].beside.push(at);
    oldBeside.set(`${to} text`, sentences[at].slice(allDates[at][0].index, allDates[at][0].end));
  }
  // What the note of a card says about the year: `gone` has no next one, and `doubt` is the passed day that a day ahead can also mean.
  const years = (date, sentence, read) => {
    if (date.y != null) return {};
    const [last] = lastAndNext(date, day);
    const before = sentence.slice(Math.max(0, date.index - 80), date.index);
    const ofNextYear = OF_NEXT_YEAR.test(sentence.slice(date.end));
    const back = last ? daysBetween(last, day) : 0;
    const wasDue = WAS_OWED.test(before);
    const owed = paidLate(sentence, date);
    // "Your visa expired on May 2" has passed, and "the trip was moved to March 5" is a few weeks ahead.
    const farAhead = daysBetween(day, read) > JUST_PASSED_DAYS;
    const toldPast = date.alone && !WAS_SET.test(before) && (WAS_DUE.test(before) || (farAhead && (verbIsPast(sentence, date) || BEHIND.test(aroundDate(sentence, date)[1]))));
    return {
      wasDue,
      gone: OVERDUE.test(before) || owed === "late" || (WAS_DUE.test(before) && back <= NEAR_PAST_DAYS),
      doubt: last && read >= day && !ofNextYear && (back <= NEAR_PAST_DAYS || owed || (toldPast && !/\b(?:old|former|original|previous)\b/i.test(before))) ? last : null,
    };
  };
  const everyMonth = EVERY_MONTH.test(input);
  for (const [at, sentence] of sentences.entries()) {
    const dates = allDates[at];
    const rels = findRelatives(sentence);
    // "By the end of January" and "by New Year's Day" are days without a year, too.
    for (const { match, last, next } of namedDays(sentence.replace(/\s/g, " "), day)) {
      if (!last) continue;
      const found = { y: null, last, next, alone: !dates.length, index: match.index, end: match.index + match[0].length };
      const passed = dayPassed(found, sentence, day, sent);
      const read = passed || yearTold(found, sentence, day, sent) || next;
      dated[at].dates.push({ iso: read, passed: passed ? [passed] : [], next, wording: match[0], index: found.index, end: found.end, ...years(found, sentence, read) });
    }
    dated[at].period = periodOf(sentence, everyMonth);
    if (!dates.length && !rels.length) continue;
    const category = classifySentence(sentence, doc);
    const rule = matchRule(sentence, category);
    const amount = extractSentenceAmount(sentence);
    const anchorDates = new Map();
    for (const rel of rels) {
      const date = dates.find((candidate) => candidate.index >= rel.end && ANCHOR_GAP.test(sentence.slice(rel.end, candidate.index)));
      const anchorDate = date ? resolveDate(date, sentence, day, sent) : null;
      if (date) anchorDates.set(date, anchorDate);
      relatives.push({
        sentence,
        category,
        rule,
        amount,
        role: null,
        rel,
        anchorDate,
        action: nameIt(actionTitle(sentence, rel), sentences[at - 1]),
        described: describedTitle(sentence, rel),
      });
    }
    const { replaced: old, unclear } = changesIn(sentence, dates, sentences[at + 1]);
    const firstOf = new Map([...old, ...unclear].map(([from, to]) => [dates[to], dates[from]]));
    const moved = new Set([...firstOf].flat());
    const resolve = (date) => {
      // "May be moved from January 20" is no past event, so the verb does not set the year.
      const resolved = resolveDate(date, moved.has(date) ? "" : sentence, day, sent);
      // "The April 15 deadline is extended to October 15", read in December: both days are next year's.
      const first = date.y == null && resolved < day && firstOf.has(date) ? resolveDate(firstOf.get(date), "", day, sent) : null;
      if (first >= day && daysBetween(resolved, first) > JUST_PASSED_DAYS) return addMonths(resolved, 12);
      // "Due October 15 and regular ones January 5": a list goes forward in time.
      const earlier = date.y == null && resolved < day && !moved.has(date) ? dates[dates.indexOf(date) - 1] : null;
      if (earlier && LISTED.test(sentence.slice(earlier.end, date.index)) && /^\W*$/.test(sentence.slice(date.end)) && !BEHIND.test(sentence) && resolve(earlier) >= day) return addMonths(resolved, 12);
      // Of two readings, the one that is still ahead is the deadline.
      return date.other && resolved < day && !PAST_EVENT.test(sentence) ? [resolveDate({ ...date, ...date.other }, sentence, day, sent), resolved].sort().pop() : resolved;
    };
    const written = (date) => sentence.slice(date.index, date.end).replace(/[.,]+$/, "");
    for (const date of dates) {
      const text = moved.has(date) ? "" : sentence;
      const passed = [date, ...(date.other ? [{ ...date, ...date.other }] : [])].map((d) => dayPassed(d, text, day, sent)).filter(Boolean);
      const read = resolve(date);
      // "Last year it reached 41 degrees on July 12" is read as last year's day, whatever the distance.
      if (date.y == null && read < day && !passed.includes(read)) passed.push(read);
      const told = years(date, sentence, read);
      // "April 15 is extended to October 15": an old date ahead leaves no doubt about the year of the new one.
      const old = firstOf.get(date);
      if (old && resolve(old) >= day && !years(old, sentence, resolve(old)).doubt) told.doubt = null;
      dated[at].dates.push({ iso: passed.find((last) => read && last.slice(5) === read.slice(5)) || read, passed, wording: written(date), index: date.index, end: date.end, ...told });
    }
    dated[at].dates.sort((a, b) => a.index - b.index).forEach((date, place) => Object.assign(date, { place }));
    const notes = new Map();
    const replace = (from, to, wording) => {
      if (!from || !to) return;
      notes.set(to, `${notes.has(to) ? `${notes.get(to)} ` : ""}${replacesNote(wording)}`);
      ranges.push({ dates: [from, to], shown: to, note: replacesNote(wording), replaces: true });
    };
    for (const [from, to] of old) replace(resolve(dates[from]), resolve(dates[to]), written(dates[from]));
    if (oldBeside.has(at)) replace(resolveDate(oldBeside.get(at), "", day, sent), resolve(dates[0]), oldBeside.get(`${at} text`).replace(/[.,]+$/, ""));
    let joined = null;
    for (const [i, date] of dates.entries()) {
      let resolved = resolve(date);
      if (!resolved) continue;
      if (old.has(i) || (i === 0 && droppedHere.has(at))) {
        if (!anchorDates.has(date)) replaced.push(resolved);
        continue;
      }
      const context = localContext(sentence, date.index, date.end - date.index);
      const dateRule = rule && FILING_RULES.has(rule.id) && EVENT_NEAR.test(context) ? null : rule;
      let role = roleFor(context, sentence, doc);
      // "update your address by Jan 5" states the deadline itself; only the move date gets the 10-day rule.
      // "Book your flight by January 8": the date is for the task, and not the day of the trip or the move.
      if ((role === "move" || role === "travel") && DEADLINE_CUE.test(sentence.slice(0, date.index))) role = null;
      // "The move from March 2 to March 16 has been called off" starts no count of days.
      if (role === "move" && /\b(?:called off|cancell?ed)\b/i.test(sentence)) role = null;
      // "Your I-20 must be signed by January 5" asks for a signature, also when January 5 has passed. "Signed on January 5" says when it was done.
      if (role === "signature" && (resolved > day || DEADLINE_CUE.test(sentence.slice(0, date.index)))) role = null;
      let place = date;
      let range = null;
      // "January 11–29" is one deadline, not two. A trip, a move or a job keeps the day it starts.
      if (joined) {
        ({ place, range } = joined);
        const covered = COVERS.test(sentence.slice(0, place.index)) && dates.slice(i + 1).some((later) => DEADLINE_CUE.test(sentence.slice(place.end, later.index)));
        if (covered) {
          joined = null;
          continue;
        }
        const pair = [joined.date, resolved];
        if (joined.unclear) {
          const [early, late] = [...pair].sort();
          resolved = early < day ? late : early;
          ranges.push({ dates: pair, shown: resolved, note: unclearNote(joined.wording, written(date), early < day) });
        } else {
          if (joined.date > resolved) pair[0] = joined.date = addMonths(joined.date, -12);
          // A first day that has passed leaves the last one.
          if (joined.date >= day && !endsLast(sentence, place.index, place.end, sentences[at - 1], columnHead(sentences, at, place.index))) resolved = joined.date;
          ranges.push({ dates: pair, shown: resolved, note: rangeNote(range, resolved !== joined.date) });
        }
        range = ranges.at(-1).note;
        joined = null;
      } else if (!role && !anchorDates.has(date)) {
        const next = dates[i + 1];
        const gap = next ? sentence.slice(date.end, next.index) : "";
        if (unclear.has(i) && !anchorDates.has(next)) {
          joined = { date: resolved, place: { index: date.index, end: next.end }, unclear: true, wording: written(date) };
          continue;
        }
        if (next && !old.has(i + 1) && !anchorDates.has(next) && !BY_FIRST.test(sentence.slice(0, date.index)) && (RANGE_GAP.test(gap) || (AND_GAP.test(gap) && BETWEEN.test(sentence.slice(Math.max(0, date.index - 40), date.index))))) {
          const between = AND_GAP.test(gap) ? BETWEEN.exec(sentence.slice(0, date.index).slice(-40))[0] : "";
          joined = { date: resolved, place: { index: date.index, end: next.end }, range: (between + sentence.slice(date.index, next.end)).trim().replace(/[.,]+$/, "") };
          continue;
        }
        const week = WEEK_OF.exec(sentence.slice(Math.max(0, date.index - 40), date.index));
        if (week && !week[1]) {
          const friday = addDays(resolved, (5 - parseDate(resolved).getUTCDay() + 7) % 7);
          const wording = `${week[0].trim()} ${sentence.slice(date.index, date.end)}`;
          const last = resolved < day || endsLast(sentence, date.index - week[0].trimStart().length, date.end, sentences[at - 1]);
          ranges.push({ dates: [resolved, friday], shown: last ? friday : resolved, note: last ? `The email gives "${wording}"; this is the Friday of that week.` : rangeNote(wording, false) });
          range = ranges.at(-1).note;
          if (last) resolved = friday;
        }
      }
      if (notes.has(resolved)) range = [range, notes.get(resolved)].filter(Boolean).join(" ");
      // "By January 20", read on February 3: the reader should know that it was missed.
      const missed = !role && (OVERDUE.test(sentence.slice(0, date.index)) || (DEADLINE_CUE.test(sentence.slice(0, date.index)) && !WAS_DUE.test(sentence.slice(0, date.index)) && !PAST_EVENT.test(sentence)));
      const back = daysBetween(resolved, day);
      // Two to three months back, every day has a card. One that tells of something finished asks for nothing.
      const inDoubt = back > JUST_PASSED_DAYS && back <= IN_DOUBT_DAYS;
      const wasDue = WAS_DUE.test(sentence.slice(0, date.index));
      const owed = resolved < day && (paidLate(sentence, date) || (date.alone && wasDue && back > JUST_PASSED_DAYS));
      const passed = resolved < day && date.y == null && (missed || looksAhead(sentence, date) || (!role && (inDoubt || Boolean(owed))));
      mentions.push({
        date: resolved,
        passed,
        done: passed && inDoubt && !missed && !owed && !wasDue && verbIsPast(sentence, date),
        sentence,
        category,
        rule: dateRule,
        amount,
        role,
        range,
        action: nameIt(actionTitle(sentence, place), sentences[at - 1]),
        described: describedTitle(sentence, place),
        // The date a relative phrase counts from ("before you leave on Mar 23") is not a deadline itself.
        anchorOnly: anchorDates.has(date),
        at,
      });
    }
  }

  const news = newsIn(input, sentences, (at) => dated[at].dates.length > 0);
  const end = isoOrNull(programEnd ?? PERSONA.programEnd);
  const trip = isoOrNull(plannedTrip ?? PERSONA.plannedTrip);
  let derived = derivedItems(mentions, end, day);
  const relative = relativeItems(relatives, mentions, { trip, programEnd: end }, ctx, day);
  // The email's own "two weeks before your trip" replaces the engine's "a few days before the trip" guess.
  if (relative.items.some((item) => item.ruleId === "i20-travel")) {
    derived = derived.filter((item) => item.title !== LATE_SIGNATURE_TITLE);
  }
  const soon = fromToday ? fromTodayItems(input, sentences, dated, relative.placed, ctx, day, letter, doc, letterDay) : { items: [], starts: [] };
  const items = [...derived, ...relative.items, ...soon.items];
  const offers = new Set();
  const hasSignatureAndTrip =
    mentions.some((mention) => mention.role === "signature") &&
    mentions.some((mention) => mention.role === "travel");

  for (const mention of mentions) {
    if (mention.role === "move" || mention.role === "signature" || mention.role === "start") continue;
    if (mention.role === "travel" && hasSignatureAndTrip) continue;
    if (mention.anchorOnly || (mention.role === "travel" && relative.usedTrips.has(mention.date))) continue;
    // "Within 30 days from January 4": January 4 is the start.
    if (soon.starts.some((start) => start.date === mention.date && start.sentence === mention.sentence.replace(/\s+/g, " "))) continue;
    const item = buildItem({ ...mention, news: news.has(mention.at) }, ctx);
    if (mention.range) item.why += ` ${mention.range}`;
    if (mention.passed) item.passed = true;
    if (mention.role === "offer") offers.add(item);
    items.push(item);
  }

  // When the job starts after graduation, other items in the same email (like signing the offer) belong to the
  // CPT-timing rule too: citing "CPT must be authorized" there would repeat the mistake the email makes.
  if (items.some((item) => item.ruleId === "cpt-timing")) {
    const timing = RULE_BY_ID["cpt-timing"];
    const duringProgram = items.some((item) => /Get CPT authorized/.test(item.title));
    const start = mentions.find((mention) => mention.role === "start" && end && mention.date > end)?.date;
    if (!duringProgram) {
      // "File CPT paperwork before your first day": the OPT card already answers it.
      for (let i = items.length - 1; i >= 0; i--) if (items[i].counted && items[i].ruleId === "cpt-auth") items.splice(i, 1);
      for (const item of items) {
        if (item.ruleId !== "cpt-auth") continue;
        Object.assign(item, { ruleId: timing.id, source: timing.source, severity: timing.severity });
        if (start && !offers.has(item) && /\bcpt\b/i.test(item.evidence || "")) {
          item.why = `This email asks for CPT paperwork, but CPT only covers work before your program ends ${end}. The job starts ${start}, so it needs post-completion OPT instead.`;
          item.steps = [
            "Ask your DSO whether this job needs OPT instead of CPT",
            `Tell the employer before ${item.date} that the job will use OPT`,
            "Keep the DSO's answer in writing",
          ];
        }
      }
    }
  }

  const unique = uniqueRichest(items, (item) => dedupeKeys(item));

  // A numeric date that reads two ways is marked, and so is every date worked out from one.
  for (const item of unique) {
    if (/Check this date: /.test(item.why)) continue;
    for (const date of numericDates(item.evidence, letter).filter((d) => d.other)) {
      const readings = [date, { ...date, ...date.other }].map((d) => resolveDate(d, item.evidence, day, sent)).sort();
      if (item.stated && !readings.includes(item.date)) continue;
      item.why = `${item.why} ${orderNote(item.evidence.slice(date.index, date.end), readings)}`;
      break;
    }
  }

  // A deadline that already passed (last year's tax date, a quoted old date) is not something to plan for.
  const computed = new Set(unique.filter((item) => !item.stated).map((item) => item.date));
  keepYear(unique, dated, computed, day);
  for (let i = unique.length - 1; i >= 0; i--) if (unique[i].date && unique[i].date < day && !unique[i].passed) unique.splice(i, 1);
  nameEarlier(unique, dated);

  // A date that isn't known goes last.
  unique.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.title.localeCompare(b.title));
  unique.forEach((item, index) => {
    item.id = `agent-${index + 1}`;
  });

  markMentioned(unique, { dated, news });
  // The email's own sentence says what the day is. A made-up title would not.
  for (const item of unique) if (item.mentioned && item.title === "Date in the email") item.title = item.evidence.replace(/\s+/g, " ").trim();

  const plan = planTrace(unique, day);
  const trace = [plan.extract, plan.classify, plan.ground, plan.reason, plan.write];

  return { items: unique, trace, replaced: replaced.filter((date) => !mentions.some((mention) => mention.date === date)), ranges, dated, computed, letterDay, news };
}

/* ---------- the last check: what every dated card promises, whatever rule chose its date ---------- */

const flat = (text) => String(text || "").replace(/\s+/g, " ").trim();
/** The sentences a card comes from: the one it quotes, and any other with its date that has no card of its own. */
function sourcesOf(items, dated) {
  const bySentence = new Map();
  const byDay = new Map();
  for (const [at, { sentence, dates }] of dated.entries()) {
    if (!dates.length) continue;
    const key = flat(sentence);
    bySentence.set(key, [...(bySentence.get(key) || []), at]);
    for (const day of new Set(dates.flatMap(({ iso, passed, next }) => [iso, next, ...passed]).filter(Boolean).map((iso) => iso.slice(5)))) byDay.set(day, [...(byDay.get(day) || []), at]);
  }
  const quoted = items.map((item) => {
    const quote = flat(item.evidence);
    if (bySentence.has(quote)) return bySentence.get(quote);
    return quote.length < 12 ? [] : [...bySentence].filter(([key]) => key.includes(quote) || quote.includes(key)).flatMap(([, at]) => at);
  });
  const taken = new Set(items.flatMap((item, i) => quoted[i].map((at) => `${item.date} ${at}`)));
  return items.map((item, i) => {
    const has = (at) => dated[at].dates.some(({ iso, passed, next }) => iso === item.date || next === item.date || passed.some((last) => last.slice(5) === item.date.slice(5)));
    const same = item.date ? (byDay.get(item.date.slice(5)) || []).filter(has) : [];
    return [...new Set([...quoted[i], ...same.filter((at) => !taken.has(`${item.date} ${at}`))])];
  });
}
const note = (item, text) => {
  item.why = `${item.why || ""} ${text}`.trim();
};

/**
 * No silent year: a day without a year that came by in the last two months, or that is told as gone, stays that day,
 * marked as passed, and the note gives the next one. A card a year away would hide a payment that is only a few days
 * late. A day further back, or one that the email puts ahead, is the coming one, and the note names the day that passed.
 * A day counted a year from a written one ("signed on January 20", so it expires then) is another date: `computed` holds
 * those of the engine.
 */
const FOR_A_YEAR = /\b(?:valid|good|lasts?|expires?|covers?|for|within|after)\b[^.;]*\b(?:one|a|1|12|twelve)[- ](?:full )?(?:year|months)\b/i;
const COUNTED_ON = /\b(?:signed|issued|dated|stamped|printed|approved|granted|renewed|bought|purchased|opened|active|activated|effective|valid|starts?|started|begins?|began)\b[^,;:.]{0,24} $/i;
const yearFrom = (sentence, { index }) => {
  const before = sentence.slice(Math.max(0, index - 80), index);
  return COUNTED_ON.test(before) && !DEADLINE_CUE.test(before) && FOR_A_YEAR.test(sentence);
};
function keepYear(items, dated, computed, today) {
  const sources = sourcesOf(items, dated);
  for (const [i, item] of items.entries()) {
    if (!isoOrNull(item.date) || computed.has(item.stated ? "" : item.date)) continue;
    const dates = sources[i].flatMap((at) => dated[at].dates.map((date) => ({ ...date, at })));
    const own = dates.filter(({ iso, passed, next }) => [iso, next, ...passed].some((day) => day && (day === item.date || day.slice(5) === item.date.slice(5))));
    const given = own.some((date) => (date.iso === item.date && !date.passed.length) || yearFrom(dated[date.at].sentence, date));
    const last = given ? null : own.flatMap(({ passed }) => passed).find((iso) => iso < item.date);
    if (last) Object.assign(item, { date: last, passed: true });
    const { gone, wasDue, next, at } = own[0] || {};
    const { period, sentence } = dated[at] || {};
    // "Your rent was due July 10" is one payment that is gone, and not the last of a row.
    const told = (item.why || "").includes(passedNote());
    if (item.passed && !told && (gone || period === "unknown" || (wasDue && period))) note(item, passedNote());
    else if (item.passed && !told && period && period !== "yearly") note(item, passedNote(nextOne(item.date, period, today), `${period} ${period === "monthly" || MONTHLY.test(sentence) || PAID.test(sentence) ? "payment" : "deadline"}`));
    else if (item.passed && !told) note(item, passedNote(next || addMonths(item.date, 12)));
    const doubt = item.date >= today && own.length && own.every((date) => date.doubt) ? own[0].doubt : null;
    if (doubt && !(item.why || "").includes(doubt)) note(item, yearNote(doubt));
  }
}
/** The first day from today on that is a whole number of periods after a day. */
function nextOne(iso, period, today) {
  const days = { weekly: 7, biweekly: 14 }[period];
  const after = (n) => (days ? addDays(iso, days * n) : addMonths(iso, (period === "quarterly" ? 3 : 1) * n));
  let n = 1;
  while (after(n) < today) n += 1;
  return after(n);
}

// Words and marks that part two duties in one sentence, each with a date of its own.
const PARTED = /[,;|(\t\u3001\uff0c\uff1b]|\.\s| [-\u2013\u2014/] |\b(?:and|or|but|then|while|so|because|since|as|before|after|(?:even |al)?though|y|e|o|và)\b|[和与]/iu;
// "It was due February 9", "not on", "the old form said": the words of a date that is out. "..., sorry," takes one back.
const OLD_WORDS = /\b(?:was|were|had|gave|told|said|no longer|not|never|former(?:ly)?|old|original(?:ly)?|previous(?:ly)?|prior|initially|at first|instead|off|cancell?ed|ignore|disregard|wrong|void|until now|(?:later|earlier) than)\b|n['’]t\b/i;
const TURNED = /(?:\b(?:sorry|correction|rather|excuse me|i mean|oops|instead|apologies)\b|->|→)|^\W*(?:\w+ )?(?:it|this|that|they|these|those|which)\b/i;
// "Part A" and "Part B" differ by their letter, which is no word.
const things = (text) => [...subjectWords(text).map((word) => word.replace(/(?<=\w{3})s$/, "")), ...(text.match(/(?<=\p{L} )[A-HJ-Z](?![\p{L}'’])/gu) || [])];
const BARE_LIST = /^(?:,|,? (?:and|y|e|và)(?: on)?|[、和与]) ?$/i;
/** Whether two dates of a sentence belong to two duties: each has a thing of its own, and no word says that the first is out. */
function apart(sentence, previous, dates, one, two) {
  const gap = sentence.slice(Math.min(one.end, two.end), Math.max(one.index, two.index));
  if (!PARTED.test(gap) || gap.length > 400) return false;
  const partOf = (date) => {
    const at = date.place;
    const lead = (at ? "" : previous) + sentence.slice(dates[at - 1]?.end || 0, date.index);
    const tail = sentence.slice(date.end, dates[at + 1]?.index);
    const cut = at ? PARTED.exec(lead) : null;
    const stop = PARTED.exec(tail);
    // The tail of the last date of a sentence is its own.
    return { lead: cut ? lead.slice(cut.index + cut[0].length) : lead, tail: stop ? tail.slice(0, stop.index) : tail, turned: Boolean(cut) && TURNED.test(lead) };
  };
  const [first, second] = [one, two].map(partOf);
  if (first.turned || second.turned || OLD_WORDS.test(`${first.lead} ${first.tail}`)) return false;
  // "June 7, June 21, and July 6" is a list of days.
  const listed = dates.slice(Math.min(one.place, two.place), Math.max(one.place, two.place) + 1);
  if (listed.every((date, i) => !i || BARE_LIST.test(sentence.slice(listed[i - 1].end, date.index)))) return true;
  const [a, b] = [first, second].map(({ lead, tail }) => things(`${lead} ${tail}`));
  return a.some((word) => !b.includes(word)) && b.some((word) => !a.includes(word));
}
const names = (text, wording) => text.split(wording).slice(1).some((rest) => !/^\d/.test(rest));
/**
 * No silent later date: when the sentence of a card has an earlier date, the card's notes name it. Only a date with a
 * card of its own goes without, when the words beside the two dates show that they belong to two duties.
 */
function nameEarlier(items, dated) {
  const sources = sourcesOf(items, dated);
  const cards = new Map();
  for (const [i, item] of items.entries()) for (const at of sources[i]) cards.set(`${item.date} ${at}`, item);
  for (const [i, item] of items.entries()) {
    if (!isoOrNull(item.date)) continue;
    const earlier = new Map();
    for (const at of sources[i]) {
      const { sentence, dates, beside } = dated[at];
      const own = dates.find(({ iso }) => iso === item.date);
      // "Early applications close" on the line above, with no stop after it, belongs to the first date.
      const above = dated[at - 1]?.sentence || "";
      const cutLine = /[\p{L}\d]$/u.test(above) ? `${above} ` : "";
      // A date counted from another one has that one in its explanation.
      const told = own ? splitNotes(item.why).notes.join(" ") : item.why || "";
      for (const date of [...dates, ...beside.flatMap((k) => dated[k].dates)]) {
        if (!date.iso || date.iso >= item.date || names(told, date.wording) || (!own && names(told, date.iso))) continue;
        const card = cards.get(`${date.iso} ${at}`);
        if (card && card !== item && own && dates.includes(date) && apart(sentence, cutLine, dates, date, own)) continue;
        earlier.set(date.wording, date.iso);
      }
    }
    if (earlier.size) note(item, alsoNote([...earlier].sort((a, b) => a[1].localeCompare(b[1])).map(([wording]) => wording)));
  }
}

/** Both promises for the items of a model, held to what extractOffline found in the email: every date, and the computed ones. */
export function checkShownDates(items, { dated, computed }, today) {
  keepYear(items, dated, computed, today);
  nameEarlier(items, dated);
}

/* ---------- what the Inbox shows ---------- */

// Two results are one deadline when they share a title or a rule on the same date, or on the same unknown one.
function dedupeKeys(item) {
  const day = item.date || item.counted;
  return [`t|${item.title}|${day}`, ...(item.ruleId ? [`r|${item.ruleId}|${day}`] : [])];
}

function richness(item) {
  const steps = Array.isArray(item.steps) ? item.steps.length : 0;
  return (GENERIC_TITLES.has(item.title) ? 0 : 4) + (item.amount != null ? 2 : 0) + steps + Math.min(1, String(item.why || "").length / 400);
}

// Keeps one item per key, the richer one when two collide, in first-seen order. Inputs are never mutated.
function uniqueRichest(items, keysOf) {
  const kept = [];
  const slot = new Map();
  for (const item of items) {
    const keys = keysOf(item);
    const hit = keys.map((key) => slot.get(key)).find((index) => index !== undefined);
    if (hit === undefined) {
      keys.forEach((key) => slot.set(key, kept.length));
      kept.push(item);
      continue;
    }
    const previous = kept[hit];
    const [win, lose] = richness(item) > richness(previous) ? [item, previous] : [previous, item];
    const { mentioned, ...rest } = win;
    kept[hit] = { ...rest, ...(mentioned && lose.mentioned ? { mentioned } : {}), ...(win.amount == null && lose.amount != null ? { amount: lose.amount } : {}), why: withNotes(win.why, lose.why) };
    keys.forEach((key) => slot.set(key, hit));
  }
  return kept;
}

/** One explanation with the other card's notes about the same date. */
function withNotes(why, other) {
  const missing = splitNotes(other).notes.filter((text) => !String(why || "").includes(text));
  return missing.length ? [why, ...missing].filter(Boolean).join(" ") : why;
}

// Form numbers in a title ("1040-NR", "8843", "I-20", "W-2"), normalized; a year like 2026 is not a form.
const FORM_NUMBER = /(?<![$\d,.])\b(?:i-\d{1,4}[a-z]?|w-?[2-9]|ds-\d{3,4}|\d{4}(?:-[a-z]{1,2})?)\b/gi;
const formsIn = (title) =>
  new Set(
    (String(title || "").match(FORM_NUMBER) || [])
      .map((f) => f.toLowerCase().replace(/-/g, ""))
      .filter((f) => !/^(?:19|20)\d\d$/.test(f)),
  );
const TITLE_STOP = new Set(
  "the your you for and with from due file form forms submit send get new this that before after deadline date dates of"
    .split(" "),
);
const titleWordsOf = (title) =>
  new Set((String(title || "").toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || []).map((w) => w.replace(/s$/, "")).filter((w) => !TITLE_STOP.has(w)));

// Same day, same category, and the same obligation: both titles name a form and share one, or both carry an amount
// and it is equal, or (with neither) the titles share at least two words and half of the shorter one. A different
// form or a different amount on the same day is a different obligation.
function sameObligation(a, b) {
  if (a.date !== b.date || (a.category || "") !== (b.category || "")) return false;
  const formsA = formsIn(a.title);
  const formsB = formsIn(b.title);
  if (formsA.size && formsB.size) return [...formsA].some((f) => formsB.has(f));
  if (a.amount != null && b.amount != null) return Number(a.amount) === Number(b.amount);
  const wordsA = titleWordsOf(a.title);
  const wordsB = titleWordsOf(b.title);
  const shared = [...wordsA].filter((w) => wordsB.has(w)).length;
  return shared >= 2 && shared * 2 >= Math.min(wordsA.size, wordsB.size);
}

// An agent result and a timeline entry are the same deadline when they match exactly, share a rule within three
// weeks (the agent may phrase a date differently from the rule engine, e.g. "before the Dec 19 trip" vs "today"), or
// are the same obligation on the same day ("Student loan payment of $412" and "Private student loan payment").
// A date the email states itself, or counts from today, only matches the same rule on the same day: "send your CPT letter by Mar 3" is its
// own deadline, not the OPT window on Feb 13.
export const sameDeadline = (a, b) =>
  Boolean(
    isoOrNull(a?.date) &&
      isoOrNull(b?.date) &&
      ((a.date === b.date && a.title === b.title) ||
        (a.ruleId && a.ruleId === b.ruleId && Math.abs(daysBetween(a.date, b.date)) <= (a.stated || a.fromToday ? 0 : 21)) ||
        sameObligation(a, b)),
  );

export const timelineMatch = (item, timeline = []) => (isoOrNull(item?.date) ? timeline.find((entry) => sameDeadline(item, entry)) : undefined);

const isoDatesIn = (text) => new Set(String(text || "").match(/\d{4}-\d{2}-\d{2}/g) || []);

// The email and the profile tell different stories when each explanation cites a date the other does not
// ("starts 2027-06-01" in the email, "starts 2027-05-26" in the profile).
function factsDiffer(found, match) {
  const own = isoDatesIn(found.why);
  const profile = isoDatesIn(match.why);
  return [...own].some((date) => !profile.has(date)) && [...profile].some((date) => !own.has(date));
}

// What the server's date check writes after the model's explanation: the date it set, or the card it replaced.
export const SET_DATE_NOTE = /\s*Rule engine set the date to (\d{4}-\d\d-\d\d) \(model said (\d{4}-\d\d-\d\d)\)\./;
export const REPLACED_NOTE = /\s*Rule engine replaced the model's "([^"]+)"\.?/;

/**
 * The card the Inbox renders for one result: a matched timeline entry lends its title, date, severity, rule, why and
 * steps (one card, one date). On the same date, an email whose facts differ from the profile's keeps its own why and
 * steps, unless the rule engine moved the model's date: words that argue for another date never explain this one.
 */
export function shownItem(found, timeline = []) {
  const match = timelineMatch(found, timeline);
  if (!match) return found;
  const emailWins = match.date === found.date && Boolean(found.why) && !SET_DATE_NOTE.test(found.why) && factsDiffer(found, match);
  const ruleId = match.cites || match.ruleId || found.ruleId;
  // A day that the timeline already has is a deadline.
  const { mentioned, ...rest } = found;
  return {
    ...rest,
    ...(ruleId ? { ruleId, source: match.source || RULE_BY_ID[ruleId]?.source } : {}),
    title: match.title,
    date: match.date,
    severity: match.severity || found.severity,
    why: emailWins ? found.why : match.date === found.date ? withNotes(match.why || found.why, found.why) : match.why || found.why,
    steps: emailWins && found.steps?.length ? found.steps : match.steps?.length ? match.steps : found.steps,
  };
}

/** Results as the Inbox lists them: one card per deadline, keeping the richer result when two land on the same one. */
export function uniqueShown(found = [], timeline = []) {
  // A card the rule engine wrote in place of the model's also has the rule's risk.
  const list = (Array.isArray(found) ? found : []).map((item) => {
    const rule = REPLACED_NOTE.test(item?.why) && RULE_BY_ID[item.ruleId];
    return rule ? { ...item, severity: rule.severity } : item;
  });
  return uniqueRichest(list, (item) => {
    const match = timelineMatch(item, timeline);
    const keys = dedupeKeys(shownItem(item, timeline));
    return match ? [`m|${timeline.indexOf(match)}`, ...keys] : keys;
  });
}

/** What a result card's button says: "added" this run, already "on-timeline", "mentioned" (no deadline), "add", or "invalid" (no date). */
export function resultStatus(found, index, timeline = [], added = new Set()) {
  if (!isoOrNull(shownItem(found, timeline).date)) return "invalid";
  if (added.has(index)) return "added";
  if (timelineMatch(found, timeline)) return "on-timeline";
  return found.mentioned ? "mentioned" : "add";
}

/** Which results "Add all" adds, in order (each one added joins the timeline), and which were already there. */
export function addAllPlan(results = [], timeline = [], added = new Set()) {
  const list = [...timeline];
  const plan = { add: [], present: [] };
  (Array.isArray(results) ? results : []).forEach((item, index) => {
    if (added.has(index) || item?.mentioned || !isoOrNull(item?.date)) return;
    if (list.some((entry) => sameDeadline(item, entry))) {
      plan.present.push(index);
      return;
    }
    plan.add.push(index);
    list.push(item);
  });
  return plan;
}

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const isCritical = (item, today) => (today && isoOrNull(item?.date) ? riskOf(item, today) : item?.severity) === "critical";

/** The trace of an offline run, counted from a final item list, so it never disagrees with the cards. */
export function planTrace(items = [], today) {
  const list = (Array.isArray(items) ? items : []).filter((item) => !item?.mentioned);
  const counts = {};
  for (const item of list) counts[item.category || "other"] = (counts[item.category || "other"] || 0) + 1;
  const summary = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => `${name} ${count}`)
    .join(", ");
  const steps = list.reduce((total, item) => total + (Array.isArray(item.steps) ? item.steps.length : 0), 0);
  const undated = list.filter((item) => item.counted).length;
  const dated = list.length - undated;
  const derived = list.filter((item) => item.date && !item.stated).length;
  const critical = count(list.filter((item) => isCritical(item, today)).length, "critical risk");
  return {
    extract: `Found ${count(list.length, "deadline")}.`,
    ground: `Matched ${list.filter((item) => item.ruleId).length} of ${count(list.length, "deadline")} to official rules.`,
    reason: derived ? `Derived ${count(derived, "deadline")} and flagged ${critical}.` : `No derived deadlines; flagged ${critical}.`,
    classify: list.length
      ? `Classified ${dated} dated obligation${dated === 1 ? "" : "s"}${undated ? ` and ${undated} with no known date` : ""}: ${summary}.`
      : "No dated obligations to classify.",
    write: `Wrote ${count(steps, "step")} across ${count(list.length, "item")} and sorted them by date.`,
  };
}

// One pattern per trace line. The browser's own lines are recounted; a model's line doesn't match and stays.
const TRACE_LINES = [
  ["extract", /^Found \d+ deadlines?\./],
  ["classify", /^(?:Classified \d+ dated obligations?(?: and \d+ with no known date)?: [^.]*\.|No dated obligations to classify\.)/],
  ["ground", /^Matched \d+ of \d+ deadlines? to official rules\./],
  ["reason", /^(?:Derived \d+ deadlines? and|No derived deadlines;) flagged \d+ critical risks?\./],
  ["write", /^Wrote \d+ steps? across \d+ items? and sorted them by date\./],
];

/** Recount an offline trace from the cards actually shown. Any note after a line (like "Ran offline…") is kept. */
export function retraceForShown(trace = [], shown = [], today) {
  const plan = planTrace(shown, today);
  return trace.map((line, i) => {
    const [part, pattern] = TRACE_LINES[i] || [];
    return pattern ? String(line ?? "").replace(pattern, () => plan[part]) : String(line ?? "");
  });
}

/**
 * The trace of a model's answer, live or recorded, as the Inbox shows it. When the rule engine moved one of its dates,
 * the model's Reason and Plan lines argue for the date that was wrong, so the rule engine's finding takes their place.
 */
export function checkedTrace(trace = [], found = [], timeline = [], today) {
  const moved = found.filter((item) => SET_DATE_NOTE.test(item?.why));
  if (!moved.length) return trace;
  const shown = found.map((item) => shownItem(item, timeline));
  const findings = moved.map((item) => {
    const card = shownItem(item, timeline);
    return `${card.title}: ${card.date}. ${String(card.why).replace(SET_DATE_NOTE, "").trim()}`;
  });
  const [rejected = ""] = /Rule engine rejected \d+ items? .*$/.exec(trace[3] || "") || [];
  return trace.map((line, i) => {
    if (i === 3) return [`The rule engine corrected ${count(moved.length, "date")} the model gave.`, ...findings, rejected].filter(Boolean).join(" ");
    return i === 4 ? planTrace(shown, today).write : line;
  });
}

/* ---------- wording the Inbox shows ---------- */

// Rule ids a person would not read as words. Plain words that are also ids ("full-time") and acronyms that read fine
// ("avr", "h1b", "fafsa") are left alone.
const READABLE_IDS = RULES.filter((rule) => rule.id.includes("-") && rule.id !== "full-time" || /\d/.test(rule.id))
  .map((rule) => [rule.id, rule.title.replace(/\s*\([^)]*\)\s*$/, "")])
  .sort((a, b) => b[0].length - a[0].length);
const ID_PATTERN = new RegExp(`(?<![\\w-])(${READABLE_IDS.map(([id]) => escapeRegExp(id)).join("|")})(?![\\w-])`, "g");
const ID_TITLE = Object.fromEntries(READABLE_IDS);

/** "Address → sevis-address" -> "Address → Report a new address within 10 days" (trace text from the model). */
export function readableRuleIds(text) {
  return String(text ?? "").replace(ID_PATTERN, (id) => ID_TITLE[id] || id);
}

// Older replies carried the server's amount-guard note in the text; the card already shows no amount, so the note goes.
const AMOUNT_NOTE = /\s*Amount removed: the email doesn't state it\./g;
const ENGINE_CHECK = /\s*Date matches the rule engine's (?:reading of this email|date for your profile)\./g;

/**
 * The "why" a card shows, without the date-check sentences older answers carried, and whether the date was checked
 * (by such a sentence or the server's dateChecked flag). "Rule engine set the date to …" corrections stay.
 */
export function engineNotes(why, item = {}) {
  const text = String(why ?? "").replace(AMOUNT_NOTE, "").trim();
  const cleaned = text.replace(ENGINE_CHECK, "").trim();
  return { why: cleaned, checked: cleaned !== text || item?.dateChecked === true };
}
