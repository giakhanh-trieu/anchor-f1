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
  ["Essay due February 12 - slides now due March 5", "2027-02-12 2027-03-05"],
  ["Gas due February 12 / power now due March 5", "2027-02-12 2027-03-05"],
  ["Lab fee due February 12 (studio fee now due March 5)", "2027-02-12 2027-03-05"],
  ["Your essay is due February 12 with slides now due March 5.", "2027-02-12 2027-03-05"],
  ["Please disregard this reminder if your payment arrives by February 12. Your next payment is due by March 12.", "2027-02-12 2027-03-12"],
  ["Ignore this message if you renew by February 20. To renew online, log in by February 27.", "2027-02-20 2027-02-27"],
  ["Pay the fee by February 12. The February 26 workshop was canceled.", "2027-02-12 2027-02-26"],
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
  ["The deadline for teachers has been extended from February 12 to February 19.", "2027-02-12", "February 19"],
  ["Payments for business accounts were extended from March 1 to March 31.", "2027-03-01", "March 31"],
  ["Students in Hong Kong had their test moved from February 20 to March 6.", "2027-02-20", "March 6"],
  ["Tenants of Building C got their inspection moved from February 9 to February 23.", "2027-02-09", "February 23"],
  ["Biology had its exam moved from February 19 to March 5.", "2027-02-19", "March 5"],
  ["The Oakland office moved its deadline from February 19 to March 5.", "2027-02-19", "March 5"],
  ["My roommate says the rent was moved from March 1 to March 8.", "2027-03-01", "March 8"],
  ["According to a post online, the exam was moved from February 24 to March 3.", "2027-02-24", "March 3"],
  ["The judge vacated the order that extended your deadline from February 22 to March 22.", "2027-02-22", "March 22"],
  ["We take back our email that moved the fee from February 19 to March 5.", "2027-02-19", "March 5"],
  ["The quiz was moved from February 16 to February 23, but it is back on the 16th.", "2027-02-16", "February 23"],
  ["We told you the exam moved from February 16 to February 23. It did not.", "2027-02-16", "February 23"],
  ["Your due date was changed from February 20 to March 20 and then changed back.", "2027-02-20", "March 20"],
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
  ["The deadline for students was moved from February 19 to March 5.", "2027-03-05", "February 19"],
  ["Except for freshmen, the deadline was moved from February 19 to March 5.", "2027-03-05", "February 19"],
  ["Graduate students: your thesis deadline was moved from February 19 to March 5.", "2027-03-05", "February 19"],
  ["Your shuttle orientation shifts from February 13 to February 20.", "2027-02-20", "February 13"],
  ["The essay due February 9 is now due February 16.", "2027-02-16", "February 9"],
  ["Your new court date is April 19, 2027. The March 15 date was vacated.", "2027-04-19", "March 15"],
  ["With apologies, your visit was moved from February 9 to February 16.", "2027-02-16", "February 9"],
  ["With the new schedule, your exam was moved from February 9 to February 16.", "2027-02-16", "February 9"],
  ["The quiz moves from February 9 to February 16 for everyone.", "2027-02-16", "February 9"],
  ["The clinic had its floors painted, so your visit was moved from February 9 to February 16.", "2027-02-16", "February 9"],
  ["Your appointment on February 9 at the clinic was moved to February 23.", "2027-02-23", "February 9"],
  ["The February 12 deadline for the grant was extended to March 12.", "2027-03-12", "February 12"],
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
  ["With a doctor's note, the exam moves from February 18 to February 25.", "2027-02-18", "February 25"],
  ["The exam moves from February 18 to February 25 with the dean's approval.", "2027-02-18", "February 25"],
  ["After an appeal, the deadline moves from March 1 to March 15.", "2027-03-01", "March 15"],
  ["Your renewal date changes from March 2 to April 2 the moment your papers clear.", "2027-03-02", "April 2"],
  ["With a signed waiver, your deadline has been extended from February 19 to March 5.", "2027-02-19", "March 5"],
  ["Your deadline was extended from February 19 to March 5 on the condition that you attend tutoring.", "2027-02-19", "March 5"],
  ["We extended our office hours from February 8 to February 19.", "2027-02-08", "February 19"],
  ["The bus is rerouted and service is delayed from February 9 to February 11.", "2027-02-09", "February 11"],
  ["Have you moved our due date from February 19 to February 26?", "2027-02-19", "February 26"],
];

// Days of the last two months in a sentence that looks ahead. [text, dates]
export const NEXT_ROUND = [
  ["The next application deadline is January 25.", "2027-01-25", "2028-01-25"],
  ["The next exam registration closes January 22.", "2027-01-22", "2028-01-22"],
  ["The upcoming deadline is January 20.", "2027-01-20", "2028-01-20"],
  ["Applications for this coming winter are due by December 15.", "2026-12-15", "2027-12-15"],
  ["Apply by December 15 for next winter's program.", "2026-12-15", "2027-12-15"],
  ["Fall 2027 housing applications are due January 15.", "2027-01-15", "2028-01-15"],
  ["The deadline is March 1 of next year.", "2028-03-01"],
  ["Early action applications are due October 15 and regular ones January 5.", "2027-01-05 2027-10-15", "2028-01-05"],
  ["Upcoming deadlines: October 15, January 15, and March 15.", "2027-01-15 2027-03-15 2027-10-15", "2028-01-15"],
  ["Your next rent payment is due February 1.", "2027-02-01", "2027-03-01"],
  ["Your next tuition installment is due January 29. Pay online to keep your classes.", "2027-01-29", "2027-02-28"],
  ["Your upcoming car payment of $210 is due January 30.", "2027-01-30", "2027-02-28"],
  ["Rent of $875 is due February 1 each month.", "2027-02-01", "2027-03-01"],
  ["Your personal statement is due January 25.", "2027-01-25", "2028-01-25"],
  ["This is a reminder that your next immigration hearing is on February 2 at 9 a.m.", "2027-02-02", "2028-02-02"],
  ["Pay the deposit by January 31 for next summer's housing.", "2027-01-31", "2028-01-31"],
  ["Sent: January 25, 2027\n\nYour next rent payment is due February 1.", "2027-02-01", "2027-03-01"],
  ["Please send the signed form by the end of January.", "2027-01-31", "2028-01-31"],
  ["Your report is due at the beginning of January.", "2027-01-01", "2028-01-01"],
  ["Cancel your plan by New Year's Day.", "2027-01-01", "2028-01-01"],
  ["The next census date is January 30.", "2027-01-30", "2028-01-30"],
  ["Your next payment is due February 9.", "2027-02-09"],
  ["Your weekly rent is due February 1.", "2027-02-01", "2027-02-08"],
  ["Your next rent payment is due December 1.", "2026-12-01", "2027-03-01"],
  ["Your biweekly car payment is due January 29.", "2027-01-29", "2027-02-12"],
  ["Your fortnightly rent is due January 22.", "2027-01-22", "2027-02-05"],
  ["Your quarterly estimated tax payment is due January 15.", "2027-01-15", "2027-04-15"],
  ["The annual gym fee is due January 12.", "2027-01-12", "2028-01-12"],
  ["Your semiannual insurance payment is due January 16.", "2027-01-16"],
  ["Your bimonthly water bill is due January 16.", "2027-01-16"],
  ["Submit your weekly timesheet by January 29.", "2027-01-29", "2027-02-05"],
  ["Please pay by mid-January.", "2027-01-15", "2028-01-15"],
];

// A day that the email itself puts in the year ahead. The third entry is the passed day that the note names.
export const NEXT_YEAR = [
  ["File again no later than January 30 of next year.", "2028-01-30"],
  ["Your lease ends January 31 next year.", "2028-01-31"],
  ["Send the form by the end of January next year.", "2028-01-31"],
  ["Send the form by the end of January 2028.", "2028-01-31"],
  ["For spring 2028 admission, apply by January 15.", "2028-01-15", "2027-01-15"],
  ["Next year's fee is due January 15.", "2028-01-15", "2027-01-15"],
  ["Renew your license every year by January 10.", "2028-01-10", "2027-01-10"],
  ["The membership fee is due each January 5.", "2028-01-05", "2027-01-05"],
  ["The form is due November 1.", "2027-11-01", "2026-11-01"],
  ["Open enrollment ends November 15.", "2027-11-15", "2026-11-15"],
  ["Your next visit is November 9.", "2027-11-09", "2026-11-09"],
  ["Respond to the records request by November 12.", "2027-11-12", "2026-11-12"],
  ["Please renew your parking permit by November 12.", "2027-11-12", "2026-11-12"],
  ["Submit your lease renewal by November 12.", "2027-11-12", "2026-11-12"],
  ["Your flight credit must be used by November 30.", "2027-11-30", "2026-11-30"],
  ["The portal opens December 1.", "2027-12-01", "2026-12-01"],
  ["Winter housing closes December 2.", "2027-12-02", "2026-12-02"],
  ["The form you received is due November 20.", "2027-11-20", "2026-11-20"],
  ["We told you that the form is due November 20.", "2027-11-20", "2026-11-20"],
  ["The form is due July 1.", "2027-07-01"],
];

// Told as gone: no later day, however long ago it was. [text, the card's day if there is one, next year's day if the note gives it]
export const TOLD_AS_GONE = [
  ["Your bill due May 20 is now overdue.", "2026-05-20"],
  ["Payment due: May 20 (PAST DUE)", "2026-05-20"],
  ["Your appeal was due November 25.", "2026-11-25"],
  ["Your appeal was due September 20.", "2026-09-20"],
  ["Your appeal was due July 20.", "2026-07-20", "2027-07-20"],
  ["Your appeal was due March 5.", "2026-03-05", "2027-03-05"],
  ["The rent was due on August 1 and is still unpaid.", "2026-08-01"],
  ["The rent was due on March 1 and is still unpaid.", "2026-03-01"],
  ["The rent was due on January 4 and is still unpaid.", "2027-01-04"],
  ["Your bill due July 20 is now overdue.", "2026-07-20"],
  ["Payment due: July 20 (PAST DUE)", "2026-07-20"],
  ["Your October 20 payment is past due.", "2026-10-20"],
  ["Second notice: your fee due July 20 has not been paid.", "2026-07-20", "2027-07-20"],
  ["Your tuition was due on July 10 and has not been paid.", "2026-07-10"],
  ["Your rent was due July 10.", "2026-07-10"],
  ["We asked you to send the papers by November 30.", "2026-11-30", "2027-11-30"],
  ["You should have returned the book by November 24.", "2026-11-24", "2027-11-24"],
  ["Your hearing was held on November 16.", "2026-11-16", "2027-11-16"],
  ["On November 14 we wrote to you about your parking permit.", "2026-11-14", "2027-11-14"],
  ["Thank you for your payment on November 20.", "2026-11-20", "2027-11-20"],
  ["Your tuition is overdue since December 1.", "2026-12-01"],
  ["Your tuition has been overdue since April 20.", "2026-04-20"],
  ["You missed the October 9 deadline, so call us.", "2026-10-09"],
  ["Your dispute letter had to reach us by September 18.", "2026-09-18"],
  ["I missed the December 15 deadline because I was traveling.", ""],
  ["If you missed the January 20 session, watch the video.", ""],
  ["We met your family on October 12.", ""],
];

// A day ahead stays, with past words or words about late payment beside it. [text, date]
export const STILL_AHEAD = [
  ["If your bill due July 20 is overdue, call us.", "2027-07-20"],
  ["A late fee applies when your rent due August 1 is still unpaid.", "2027-08-01"],
  ["The essay was due February 20 and still is.", "2027-02-20"],
  ["She said the form was due February 12.", "2027-02-12"],
  ["Payments made after July 20 are overdue.", "2027-07-20"],
  ["If your bill is not paid by July 20, it is overdue.", "2027-07-20"],
  ["Your account is past due, so pay by February 20.", "2027-02-20"],
  ["We have not received the deposit due February 20.", "2027-02-20"],
  ["Your hearing was scheduled for March 5.", "2027-03-05"],
  ["The deadline was February 20.", "2027-02-20"],
  ["The trip was moved to March 5.", "2027-03-05"],
];

// A part of a month stands for one of its days, and the note quotes it. [text, date, wording]
export const PART_OF_MONTH = [
  ["Please pay by mid-March.", "2027-03-15", "by mid-March"],
  ["Your form is due mid-March.", "2027-03-15", "due mid-March"],
  ["Turn in the log by mid February.", "2027-02-15", "by mid February"],
  ["The report is due by the middle of March.", "2027-03-15", "due by the middle of March"],
  ["Please pay by early March.", "2027-03-05", "by early March"],
  ["Please pay by late February.", "2027-02-28", "by late February"],
  ["Your report is due in mid-April 2028.", "2028-04-15", "due in mid-April 2028"],
  ["Send the slides before late Sept.", "2027-09-30", "before late Sept"],
];

// "Of this letter" counts from the day of the letter. [text, date, the day it counts from]
export const SINCE_LETTER = [
  ["Date: January 20, 2027\nReply within 30 days of this letter.", "2027-02-19", "2027-01-20"],
  ["Notice date: January 20, 2027\nYou must appeal within 30 days of this notice.", "2027-02-19", "2027-01-20"],
  ["Sent: January 28, 2027\n\nPlease pay within 10 days of this email.", "2027-02-07", "2027-01-28"],
  ["January 20, 2027\n\nDear Ms. Tran,\n\nYou have 30 days from the date of this letter to appeal.", "2027-02-19", "2027-01-20"],
  ["Letter dated January 20, 2027\nRequest a hearing within 30 days of the date on this letter.", "2027-02-19", "2027-01-20"],
  ["Date: January 27, 2027\nRespond within 5 business days of this message.", "2027-02-03", "2027-01-27"],
  ["Date: December 1, 2026\nYou must appeal within 30 days of this letter.", "2026-12-31", "2026-12-01"],
  ["Date: January 20, 2027\nReply within 30 days of receiving this letter.", "2027-03-05", ""],
  ["Reply within 30 days of this letter.", "2027-03-05", ""],
];

// An act before an event that has moved keeps its own deadline. [text, date]
export const MOVED_EVENT = [
  ["Reserve a spot by February 13 for the talk rescheduled to February 27.", "2027-02-13"],
  ["RSVP by February 9 to the dinner moved to February 20.", "2027-02-09"],
  ["Pay before February 12 for the class postponed to March 1.", "2027-02-12"],
  ["Submit questions by February 10 for our hearing continued to March 10.", "2027-02-10"],
  ["Register February 11 for the workshop moved to March 6.", "2027-02-11"],
];

// One duty that is named twice has the earlier day in the note of the later one. [text, later day, the earlier one]
export const SAME_DUTY = [
  ["February 15 is no longer your due date, February 22 is.", "2027-02-22", "February 15"],
  ["We had set the hearing for February 16, but it will be held on March 2.", "2027-03-02", "February 16"],
  ["Submit the form by February 26 (the old form said February 12).", "2027-02-26", "February 12"],
  ["Your visit on February 11 is off, and your visit is on February 25.", "2027-02-25", "February 11"],
  ["The quiz will not be on February 17 but on February 24.", "2027-02-24", "February 17"],
  ["Pay the bill by February 12, sorry, by February 19.", "2027-02-19", "February 12"],
  ["Your interview was February 9; Ms. Hall can only see you on February 23, so come then.", "2027-02-23", "February 9"],
  ["Pay the fine by February 11, or by March 11 at the latest.", "2027-03-11", "February 11"],
  ["Your lease signing is on February 20, a week later than February 13.", "2027-02-20", "February 13"],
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
  ["The food bank takes donations from February 8 to February 20.", "2027-02-20", "last"],
  ["Exchange your uniform at the store Feb 15-26.", "2027-02-26", "last"],
  ["The coupon works February 5 to February 28.", "2027-02-28", "last"],
  ["Insurance coverage period: February 15, 2027 to August 14, 2027", "2027-08-14", "last"],
  ["Ana works February 5 to February 28.", "2027-02-05", "first"],
];

// Two to three months back, a request is over, and the note gives the coming day. [text, the passed day, next year's]
export const REQUEST_PASSED = [
  ["Please return the signed form by November 20.", "2026-11-20", "2027-11-20"],
  ["Submit your expense report by December 1.", "2026-12-01", "2027-12-01"],
  ["Pay invoice 4471 by November 25.", "2026-11-25", "2027-11-25"],
  ["Send the form by the end of November.", "2026-11-30", "2027-11-30"],
];

// A late notice that names a coming day: the earlier payment is late, and this one is not.
export const LATE_NOTICES = [
  ["PAST DUE NOTICE: please pay the amount due by February 19.", "2027-02-19"],
  ["Your account is past due. Please pay $210 by February 22.", "2027-02-22"],
  ["FINAL NOTICE: your account is overdue, and full payment is due by February 26.", "2027-02-26"],
  ["Your tuition balance is past due; the minimum payment due February 17 will keep your classes.", "2027-02-17"],
  ["Your electric bill is now overdue with $84 due by February 15.", "2027-02-15"],
  ["Your rent is late, and the full amount is due February 12.", "2027-02-12"],
  ["Your account is past due - payment due March 1 to avoid shutoff.", "2027-03-01"],
  ["Your phone bill is still unpaid, with the final amount due February 21.", "2027-02-21"],
  ["(PAST DUE) Your next installment, due March 5, will include a $15 fee.", "2027-03-05"],
  ["Your health insurance premium is past due. Coverage ends unless we get the payment due by February 28.", "2027-02-28"],
  ["Your loan is past due and a payment plan starts with $50 due March 15.", "2027-03-15"],
  ["Overdue: 2 books. Replacement fee due March 10 if not returned.", "2027-03-10"],
  ["Your fine is unpaid, and the city set a new date: due February 25.", "2027-02-25"],
  ["Your account has a past due balance of $60, due by March 3.", "2027-03-03"],
  ["Your invoice is overdue (new total due by February 18).", "2027-02-18"],
  ["We have not received your deposit due May 1. Please send it soon.", "2027-05-01"],
  ["Your enrollment fee, due May 15, has not been paid yet.", "2027-05-15"],
  ["You still have not paid the program fee due April 30.", "2027-04-30"],
  ["The college has not received your final transcript, due July 1.", "2027-07-01"],
  ["Our records show your health form, due June 15, has not been received.", "2027-06-15"],
];

// A reply above an older email: "this email" is the reply, and not the one that is quoted. [text, date]
export const REPLY_ABOVE_QUOTE = [
  ["Hi An,\n\nYou can appeal within 14 days of this email.\n\nFrom: Aid Office\nSent: November 30, 2026\n\nYour aid was reviewed.", "2027-02-17"],
  ["Please upload the form within 5 days of this message.\n\nBegin forwarded message:\nFrom: HR\nDate: December 20, 2026\n\nWelcome to the team.", "2027-02-08"],
  ["Dear student,\n\nPay within 21 days of this notice.\n\n________________________________\nFrom: Billing\nSent: January 4, 2027\n\nYour bill is ready.", "2027-02-24"],
  ["Please confirm within 3 days of this email.\n\n> Date: December 1, 2026\n> Your seat is being held.", "2027-02-06"],
  ["Reply within 7 days of this email.\n\nOn Dec 1, 2026, at 9:00 AM, Registrar wrote:\n> Your file is open.", "2027-02-10"],
];

// Past words about a day more than six months back leave a note, when they don't settle the year. [text, date, the passed day]
export const LONG_GONE = [
  ["Your library book was due back May 20.", "2027-05-20", "2026-05-20"],
  ["The April 30 deadline has already passed.", "2027-04-30", "2026-04-30"],
  ["Your visa stamp expired on May 2.", "2027-05-02", "2026-05-02"],
  ["The July 1 due date has passed.", "2027-07-01", "2026-07-01"],
  ["Your insurance lapsed on June 30.", "2027-06-30", "2026-06-30"],
  ["Your form was supposed to be in by May 10.", "2027-05-10", "2026-05-10"],
];
