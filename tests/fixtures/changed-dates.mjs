// Emails with two or more dates, read on February 3, 2027: what belongs together and what does not.

// Two duties with their own dates: each has its card, and no card says that it replaces the other. [text, dates]
export const TWO_DUTIES = [
  ["Don't forget your rent on February 12. The party is March 5.", "2027-02-12 2027-03-05"],
  ["Please do not forget that the FAFSA correction is due February 12. Awards go out March 5.", "2027-02-12 2027-03-05"],
  ["Do not ignore the February 12 deadline. Hearings start March 5.", "2027-02-12 2027-03-05"],
  ["Students often forget the February 19 add deadline. The drop deadline is March 5.", "2027-02-19 2027-03-05"],
  ["Don't forget: tuition is due February 12.\nThe concert is on March 5.", "2027-02-12 2027-03-05"],
  ["Never ignore a court paper: your answer is due February 26, 2027. The trial is June 7, 2027.", "2027-02-26 2027-06-07"],
  ["Please ignore the paint smell on February 9. The window fitting is February 16.", "2027-02-09 2027-02-16"],
  ["As we announced in class, the essay is due February 12. The slides are now due March 5.", "2027-02-12 2027-03-05"],
  ["Professor Kim said the draft is due February 12. The new date for the exam is March 5.", "2027-02-12 2027-03-05"],
  ["The dean announced that petitions are due February 12. The ceremony was moved to March 5.", "2027-02-12 2027-03-05"],
  ["Your officer stated that papers must arrive by February 12. The interview is now March 5.", "2027-02-12 2027-03-05"],
  ["The old deadline for the essay is February 12. The new deadline for the poster is March 5.", "2027-02-12 2027-03-05"],
  ["Part A is due February 12 while part B is now due March 5.", "2027-02-12 2027-03-05"],
  ["Pay by February 12 the amount that is now due March 5 in full.", "2027-02-12 2027-03-05"],
  ["Sign by February 12 to keep the offer that is now March 5.", "2027-02-12 2027-03-05"],
  ["Hand in the lab key by February 9 because the lab cleanup was moved to February 23.", "2027-02-09 2027-02-23"],
  ["The original deadline of February 12 applies to you, and the updated handbook comes out March 5.", "2027-02-12 2027-03-05"],
  ["The prior deadline of February 12 is back in force until the board meets on March 5.", "2027-02-12 2027-03-05"],
  ["The old due date for quiz 1 was February 10. The new due date for quiz 2 is February 24.", "2027-02-10 2027-02-24"],
  ["Essay 1 was due February 12 and essay 2 is now due February 19.", "2027-02-12 2027-02-19"],
  ["Do not ignore the February 12 deadline. The fee is now due March 5.", "2027-02-12 2027-03-05"],
  ["We announced that the essay is due February 12. The essay contest is now open until March 5.", "2027-02-12 2027-03-05"],
  ["Please ignore the email about February 12. The party is March 5.", "2027-02-12 2027-03-05"],
  ["The old deadline is February 12. A scam email claims the new deadline is March 5.", "2027-02-12 2027-03-05"],
  ["Some people think the form is due February 19 instead of February 12.", "2027-02-12 2027-02-19"],
  ["The original date of February 12 applies to you, and the new date is March 5 for the evening group.", "2027-02-12 2027-03-05"],
  ["The prior deadline of February 12 is back in effect, and talks on a new deadline start March 5.", "2027-02-12 2027-03-05"],
  ["The March 5 session is an extra one and is not replacing February 12, which you must attend.", "2027-02-12 2027-03-05"],
];

// A change that is reported as wrong, taken back or meant for somebody else. [text, the date that counts, the other one]
export const NOT_FOR_YOU = [
  ["The website wrongly says the February 18 deadline was extended to February 25.", "2027-02-18", "February 25"],
  ["Ignore the message that said the exam was moved from March 3 to March 10; nothing has changed.", "2027-03-03", "March 10"],
  ["An email sent in error stated that the deadline was moved from February 12 to February 19.", "2027-02-12", "February 19"],
  ["The deadline was moved from February 12 to February 19. That was an error, and the first date applies.", "2027-02-12", "February 19"],
  ["We moved the deadline from February 12 to February 19, then reversed that decision.", "2027-02-12", "February 19"],
  ["Some people think the deadline was extended from February 12 to February 19.", "2027-02-12", "February 19"],
  ["The notice incorrectly listed the deadline as extended from February 12 to February 19.", "2027-02-12", "February 19"],
  ["El aviso decía por error que el plazo se cambió del 12 de febrero al 19 de febrero.", "2027-02-12", "19 de febrero"],
  ["网上说截止日期从2月12日延到2月19日，这是谣言。", "2027-02-12", "2月19日"],
  ["The deadline for law students was moved from February 12 to February 19.", "2027-02-12", "February 19"],
  ["Last year the deadline was moved from February 12 to February 19.", "2027-02-12", "February 19"],
  ["Your roommate's due date was moved from February 12 to February 19, and yours was left alone.", "2027-02-12", "February 19"],
  ["Section 2 had its exam moved from February 12 to February 19.", "2027-02-12", "February 19"],
];

// A change that is told as done, whoever did it and in whatever verb. [text, the new date, the old one]
export const DONE_CHANGES = [
  ["The clerk reset your answer date from February 24, 2027 to March 10, 2027.", "2027-03-10", "February 24, 2027"],
  ["Judge Lin continued the hearing from March 9 to April 13, 2027.", "2027-04-13", "March 9"],
  ["As you asked, we changed your move-out inspection from February 26 to March 3.", "2027-03-03", "February 26"],
  ["The quiz moves from February 9 to February 11.", "2027-02-11", "February 9"],
  ["Professor Ortiz pushed the midterm from February 18 to February 25.", "2027-02-25", "February 18"],
  ["Campus Housing rescheduled your room check from February 8 to February 15.", "2027-02-15", "February 8"],
  ["Coach Rivera postponed tryouts from February 20 to February 27.", "2027-02-27", "February 20"],
  ["Our flyer had the wrong day. It said February 15. The correct date is February 22.", "2027-02-22", "February 15"],
  ["El plazo del 15 de abril se amplía hasta el 15 de octubre.", "2027-10-15", "15 de abril"],
  ["The bid date went from February 25 to March 4.", "2027-03-04", "February 25"],
];

// The same verbs as an offer, a condition or a plan: the first date, and a note that quotes both. [text, date, the other one]
export const ONLY_OFFERED = [
  ["The clerk can reset your answer date from February 24 to March 10.", "2027-02-24", "March 10"],
  ["Judge Lin may continue the hearing from March 9 to April 13.", "2027-03-09", "April 13"],
  ["If approved, the quiz moves from February 9 to February 11.", "2027-02-09", "February 11"],
  ["In case of snow, the quiz moves from February 9 to February 11.", "2027-02-09", "February 11"],
  ["Provided your adviser signs, the review moves from February 9 to February 11.", "2027-02-09", "February 11"],
  ["Having your exam moved from February 9 to February 11 costs $20.", "2027-02-09", "February 11"],
  ["Shuttle service shifts from February 15 to February 19 to the north lot.", "2027-02-15", "February 19"],
  ["The museum trial continued from March 1 to March 5.", "2027-03-01", "March 5"],
  ["Was your exam moved from February 9 to February 11?", "2027-02-09", "February 11"],
  ["Want your exam moved from February 9 to February 11?", "2027-02-09", "February 11"],
  ["We extended the deadline from March 1 to March 8, but only if you emailed us.", "2027-03-01", "March 8"],
];

// Days of the last two months in a sentence that looks ahead. [text, dates]
export const NEXT_ROUND = [
  ["The next application deadline is January 25.", "2028-01-25"],
  ["The next exam registration closes January 22.", "2028-01-22"],
  ["The upcoming deadline is January 20.", "2028-01-20"],
  ["Applications for this coming winter are due by December 15.", "2027-12-15"],
  ["Apply by December 15 for next winter's program.", "2027-12-15"],
  ["For spring 2028 admission, apply by January 15.", "2028-01-15"],
  ["File again no later than January 30 of next year.", "2028-01-30"],
  ["The deadline is March 1 of next year.", "2028-03-01"],
  ["Early action applications are due October 15 and regular ones January 5.", "2027-10-15 2028-01-05"],
  ["Upcoming deadlines: October 15, January 15, and March 15.", "2027-03-15 2027-10-15 2028-01-15"],
];

// The first day of something that is attended, and the last day of a time to act in or of a validity. [text, date, "first" or "last"]
export const FIRST_OR_LAST = [
  ["Sign in with the jury clerk February 22 through February 26.", "2027-02-22", "first"],
  ["Please confirm that you can serve February 22 to February 26.", "2027-02-22", "first"],
  ["Pick up your sister, who lands between February 20 and February 21.", "2027-02-20", "first"],
  ["You must order your own meals during your hospital days, March 9 to March 12.", "2027-03-09", "first"],
  ["The pool is open to inspectors February 16 to February 18, so remove your things.", "2027-02-16", "first"],
  ["You are to add your name to the roster and work February 15 through February 19.", "2027-02-15", "first"],
  ["From February 13 to February 26, 2027 you get 50% of the fee back.", "2027-02-26", "last"],
  ["Tickets cost $15 from February 8 to February 19.", "2027-02-19", "last"],
  ["From February 13 to February 26, 2027 you pay a 5% late fee.", "2027-02-13", "first"],
  ["Your EAD card is valid from June 1, 2027 to May 31, 2028.", "2028-05-31", "last"],
  ["| Task | Due |\n| Entrance survey | February 8 - February 12, 2027 |", "2027-02-12", "last"],
];
