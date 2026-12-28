// The rules behind the notes after a sales call (worker/src/call-rules.js). Every name and sentence here is made up:
// this repository is public, so no real call is ever quoted in it.
import test from "node:test";
import assert from "node:assert/strict";
import { NY, validZone, wall, instant, addDays, dayTable, saidAt, spokenWords, heard, hoursIn, dayFits, nextCall, roomNear,
  bookingPlan, nextTry, wordProblems, lineProblems, cleanLine, clean, fieldLines, fieldText, noteTitle, noteText, nextLine,
  entryTitle, entryChange } from "../worker/src/call-rules.js";

const MIN = 60000, HOUR = 60 * MIN;
const LA = "America/Los_Angeles", CHI = "America/Chicago", PHX = "America/Phoenix";
const ny = (date, time) => instant(NY, date, time);
const START = ny("2026-12-27", "15:02"), END = START + 6 * MIN; // Sunday 27 Dec 2026, 3:02 PM New York, noon in Los Angeles
const call = (words, zone = CHI) => ({ start: START, end: END, zone, transcript: `[00:01] Hello?\n[00:04] ${words}\n[00:20] All right, bye` });
const next = (o) => ({ agreed: "hour", date: "2026-12-28", time: "14:00", zone: "unsaid", quote: "", sure: true, ...o });

test("a wall clock in a zone and back, across the clock changes", () => {
  assert.deepEqual(wall(START, LA), { date: "2026-12-27", time: "12:02", weekday: "Sun", minutes: 722 });
  assert.equal(instant(NY, "2026-12-28", "14:00"), Date.parse("2026-12-28T19:00:00Z"));
  assert.equal(instant(NY, "2027-07-01", "14:00"), Date.parse("2027-07-01T18:00:00Z"));
  assert.equal(instant(LA, "2027-03-14", "09:00"), Date.parse("2027-03-14T16:00:00Z")); // the morning the clocks go forward
  assert.equal(instant("Asia/Kolkata", "2026-12-28", "00:30"), Date.parse("2026-12-27T19:00:00Z"));
  assert.equal(validZone("US/Eastern"), "US/Eastern");
  assert.equal(validZone("Not/AZone"), "");
  assert.equal(validZone(""), "");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(saidAt(START, NY), "Sun 27 Dec, 3:02 PM");
});

test("Claude gets the days ahead by name, in the prospect's own date", () => {
  const late = ny("2026-12-28", "00:30"); // still Sunday evening in Los Angeles
  assert.deepEqual(dayTable(late, LA, 3).split("\n"), ["2026-12-27 Sunday (the day of the call)", "2026-12-28 Monday (tomorrow)", "2026-12-29 Tuesday"]);
});

test("a quote has to be in the call, word for word, and pieces may sit apart", () => {
  const t = "[00:01] Yeah, call me on Monday.\n[00:09] Say, two o’clock? Two p.m. works.";
  assert.equal(spokenWords(t), "yeah call me on monday say two o'clock two pm works");
  assert.ok(heard("call me on Monday ... two o'clock", t));
  assert.ok(heard("Monday. Say, two o'clock", t), "a quote may run over a line break");
  assert.ok(!heard("call me on Tuesday", t));
  assert.ok(!heard("", t));
  assert.ok(!heard("me", t), "one small word proves nothing");
  assert.ok(heard("call me on Monday ... Yeah.", t), "a one word yes may stand beside the words that settle it");
  assert.ok(!heard("Yeah", t) && !heard("Yeah ... Say", t), "a yes to nothing is no quote");
  assert.ok(!heard("call me on Monday ... Yep", t), "that yes has to be in the call too");
  assert.ok(!heard("call me on Monday ... two", t), "and an hour never stands alone");
});

test("the hours a piece of speech can mean", () => {
  const h = (s) => hoursIn(s).map((x) => `${x.h}:${String(x.m).padStart(2, "0")}${x.half}`);
  assert.deepEqual(h("Monday at 2 p.m."), ["2:00pm"]);
  assert.deepEqual(h("2:30 works"), ["2:30"]);
  assert.deepEqual(h("let's say 1230"), ["12:30"]);
  assert.deepEqual(h("ten thirty a.m. is good"), ["10:30am"]);
  assert.deepEqual(h("around noon"), ["12:00pm"]);
  assert.deepEqual(h("half past two"), ["2:00", "2:30"]);
  assert.deepEqual(h("on the 4th, for 3 months, $199"), []);
  assert.ok(h("four o'clock").includes("4:00"));
});

test("the day words of a quote have to fit the date", () => {
  assert.ok(dayFits("Monday at 2", "2026-12-28", "2026-12-27"));
  assert.ok(!dayFits("Monday at 2", "2026-12-29", "2026-12-27"));
  assert.ok(dayFits("tomorrow at 2", "2026-12-28", "2026-12-27"));
  assert.ok(!dayFits("tomorrow at 2", "2026-12-29", "2026-12-27"));
  assert.ok(dayFits("January 4th at noon", "2027-01-04", "2026-12-27"));
  assert.ok(!dayFits("January 4th at noon", "2027-01-05", "2026-12-27"));
  assert.ok(dayFits("not Monday, let's do Tuesday", "2026-12-29", "2026-12-27"));
  assert.ok(dayFits("two o'clock then", "2026-12-29", "2026-12-27"), "no day word: nothing to check");
});

test("an hour with no zone said is the prospect's own time", () => {
  const c = call("Perfect, I'll call you Monday at 2 p.m. then.");
  const r = nextCall(next({ quote: "I'll call you Monday at 2 p.m." }), c);
  assert.equal(r.at, instant(CHI, "2026-12-28", "14:00"));
  assert.equal(wall(r.at, NY).time, "15:00");
});

test("an hour said as New York time is New York time", () => {
  const c = call("Monday at 2 my time, so 1 yours.");
  assert.equal(nextCall(next({ quote: "Monday at 2 my time", zone: "new_york" }), c).at, ny("2026-12-28", "14:00"));
  assert.equal(nextCall(next({ quote: "so 1 yours", time: "13:00", zone: "theirs" }), c).at, ny("2026-12-28", "14:00"));
});

test("a day with no hour is the same time of day as this call, to the quarter hour", () => {
  const c = call("Just give me a call tomorrow, brother.", LA);
  assert.equal(nextCall(next({ agreed: "day", time: "", quote: "give me a call tomorrow" }), c).at, instant(LA, "2026-12-28", "12:00"));
});

test("a day with no hour stays a day: any booking on it fits, and nobody is said to have named an hour", () => {
  const c = call("Just give me a call tomorrow, brother.");
  const said = nextCall(next({ agreed: "day", time: "", quote: "give me a call tomorrow" }), c);
  assert.equal(said.day, true);
  const four = ny("2026-12-28", "16:00"), mine = [{ id: "b1", at: four, end: four + 15 * MIN, made: START - 48 * HOUR }];
  assert.deepEqual(planFor({ said, mine }), { act: "keep", id: "b1", at: four });
  assert.equal(nextLine({ said, zone: CHI, plan: { act: "keep", at: four } }), "They said Mon 28 Dec, no hour. The booking says Mon 28 Dec, 4:00 PM your time (3:00 PM theirs).");
  assert.equal(nextLine({ said, zone: CHI, plan: { act: "book", at: said.at } }), "They said Mon 28 Dec, no hour. Nothing is booked.");
  assert.match(nextLine({ said, zone: CHI, plan: { act: "book", at: said.at }, done: true }), /no hour\. Booked for Mon 28 Dec, 3:00 PM your time \(2:00 PM theirs\), the same time of day as this call\.$/);
});

test("an hour that was not clear, or another time zone, is never booked but is told", () => {
  const c = call("I'll call you Monday at 2 p.m. then."), quote = "Monday at 2 p.m.";
  const maybe = nextCall(next({ quote, sure: false }), c);
  assert.deepEqual(maybe, { at: null, why: "not sure", maybe: at2 });
  const other = nextCall(next({ quote, zone: "other" }), c);
  assert.deepEqual(other, { at: null, why: "another time zone than the one on the contact" });
  const mine = [{ id: "b1", at: at2, end: at2 + 15 * MIN, made: END }];
  assert.deepEqual(planFor({ said: maybe }), { act: "none", why: "not sure" });
  assert.deepEqual(planFor({ said: maybe, mine }), { act: "none", why: "not sure", booked: at2 });
  assert.equal(nextLine({ said: maybe, zone: NY, plan: { act: "none", booked: at2 } }), "Maybe Mon 28 Dec, 3:00 PM, but it was not clear on the call. The booking says Mon 28 Dec, 3:00 PM.");
  assert.equal(nextLine({ said: maybe, zone: NY, plan: { act: "none" } }), "Maybe Mon 28 Dec, 3:00 PM, but it was not clear on the call. Nothing is booked.");
  assert.equal(nextLine({ said: other, zone: NY, plan: { act: "none", booked: at2 } }), "They named another time zone than the one on the contact, so check the hour. The booking says Mon 28 Dec, 3:00 PM.");
});

test("an hour that was not clear is put right when the same clock time was typed by hand: then two things say it", () => {
  const c = call("I'll call you Monday at 2 p.m. or 3 p.m. then."), quote = "Monday at 2 p.m. or 3 p.m.";
  const maybe = nextCall(next({ quote, sure: false }), c);
  assert.equal(maybe.maybe, at2);
  const typed = ny("2026-12-28", "14:00"), mine = [{ id: "b1", ...slot(typed), made: END + MIN }];
  const plan = planFor({ said: maybe, mine });
  assert.deepEqual(plan, { act: "move", id: "b1", at: at2, from: typed, why: "typed in the wrong time zone" });
  assert.equal(nextLine({ said: maybe, zone: CHI, plan, done: true }), "It sounded like Mon 28 Dec, 3:00 PM your time (2:00 PM theirs). The booking was at Mon 28 Dec, 2:00 PM your time (1:00 PM theirs), so it was moved.");
  assert.equal(nextLine({ said: maybe, zone: CHI, plan }), "Maybe Mon 28 Dec, 3:00 PM your time (2:00 PM theirs), but it was not clear on the call. The booking says Mon 28 Dec, 2:00 PM your time (1:00 PM theirs).");
  // two clocks came up in the words ("4 my time, so 1 yours"): then the hour he typed may be the right one
  const clocks = nextCall(next({ quote, sure: false }), call("I'll call you Monday at 2 p.m. or 3 p.m. then, my time."));
  assert.equal(clocks.maybe, at2);
  assert.deepEqual(planFor({ said: clocks, mine }), { act: "none", why: "not sure", booked: typed });
  // on top of another call it goes to the nearest free time, and with no room it is told
  assert.match(nextLine({ said: maybe, zone: CHI, plan: planFor({ said: maybe, mine, calls: [slot(at2)] }), done: true }), /so it was moved to Mon 28 Dec, 3:15 PM your time \(2:15 PM theirs\), the nearest free time\.$/);
  const full = planFor({ said: maybe, mine, calls: [slot(at2 - HOUR, 150)] });
  assert.deepEqual(full, { act: "tell", id: "b1", at: typed, why: "typed in the wrong time zone" });
  assert.match(nextLine({ said: maybe, zone: CHI, plan: full }), /^Maybe Mon 28 Dec, 3:00 PM your time .* The booking says Mon 28 Dec, 2:00 PM your time \(1:00 PM theirs\)\.$/);
  // another clock time, or a booking from before the call, says nothing about this one
  const five = ny("2026-12-28", "17:00");
  assert.deepEqual(planFor({ said: maybe, mine: [{ id: "b1", ...slot(five), made: END + MIN }] }), { act: "none", why: "not sure", booked: five });
  assert.deepEqual(planFor({ said: maybe, mine: [{ id: "b1", ...slot(typed), made: START - 48 * HOUR }] }), { act: "none", why: "not sure", booked: typed });
});

test("a Google Meet they agreed on is booked as one, unless something else is on the calendar for them", () => {
  const quote = "a Google Meet on Monday at 2 p.m.", c = call(`I'll put you in for ${quote} then.`);
  const said = nextCall(next({ quote, how: "video" }), c);
  assert.deepEqual(said, { at: at2, video: true });
  assert.deepEqual(nextCall(next({ quote, how: "phone" }), c), { at: at2 });
  assert.deepEqual(planFor({ said }), { act: "book", at: at2, video: true });
  assert.equal(nextLine({ said, zone: CHI, plan: planFor({ said }), done: true }), "They said Mon 28 Dec, 3:00 PM your time (2:00 PM theirs), on Google Meet. Booked.");
  assert.equal(nextLine({ said, zone: CHI, plan: planFor({ said }) }), "They said Mon 28 Dec, 3:00 PM your time (2:00 PM theirs), on Google Meet. Nothing is booked: book the Meet.");
  const none = planFor({ said, calls: [slot(at2 - HOUR, 150)] });
  assert.deepEqual(none, { act: "tell", why: "another call is at that hour" });
  assert.match(nextLine({ said, zone: CHI, plan: none }), /on Google Meet\. Nothing is booked: another call is at that hour\.$/);
  // a phone call booked for another hour before this talk is not turned into a Meet, he sorts that out; nor the other way round
  const four = at2 + HOUR, mine = [{ id: "b1", at: four, end: four + 15 * MIN, made: START - 48 * HOUR }];
  assert.deepEqual(planFor({ said, mine }), { act: "tell", id: "b1", at: four, why: "a phone call is booked" });
  assert.equal(nextLine({ said, zone: CHI, plan: planFor({ said, mine }) }), "They said Mon 28 Dec, 3:00 PM your time (2:00 PM theirs), on Google Meet. The booking says Mon 28 Dec, 4:00 PM your time (3:00 PM theirs).");
  assert.deepEqual(planFor({ mine: [{ ...mine[0], video: true }] }), { act: "tell", id: "b1", at: four, why: "a Google Meet is booked" });
  // he booked it himself while they talked
  assert.deepEqual(planFor({ said, mine: [{ id: "b2", at: at2, end: at2 + 10 * MIN, made: END, video: true }] }), { act: "keep", id: "b2", at: at2 });
});

test("a Google Meet typed in the wrong time zone, or agreed on for a new hour, moves like a phone call", () => {
  const said = { at: at2, video: true }, typed = ny("2026-12-28", "14:00"), old = ny("2026-12-30", "11:00");
  const slip = planFor({ said, mine: [{ id: "b1", ...slot(typed, 10), made: END + MIN, video: true }] });
  assert.deepEqual(slip, { act: "move", id: "b1", at: at2, from: typed, why: "typed in the wrong time zone" });
  assert.deepEqual(planFor({ said, mine: [{ id: "b1", ...slot(old, 10), made: START - 48 * HOUR, video: true }] }), { act: "move", id: "b1", at: at2, from: old, why: "a new time was agreed" });
  assert.deepEqual(planFor({ said, mine: [{ id: "b1", ...slot(ny("2026-12-28", "18:00"), 10), made: END + MIN, video: true }] }).act, "tell", "another hour by hand is his own choice");
});

test("what he typed after the call counts before an older booking", () => {
  const typed = ny("2026-12-28", "14:00"), older = { id: "old", ...slot(ny("2026-12-28", "11:00")), made: START - 48 * HOUR };
  assert.deepEqual(planFor({ mine: [older, { id: "new", ...slot(typed), made: END + MIN }] }), { act: "move", id: "new", at: at2, from: typed, why: "typed in the wrong time zone" });
  const six = ny("2026-12-28", "18:00");
  assert.deepEqual(planFor({ mine: [older, { id: "new", ...slot(six), made: END + MIN }] }), { act: "tell", id: "new", at: six, why: "booked at another hour by hand" });
});

test("a video call counts only when the words of the call name one", () => {
  const quote = "Monday at 2 p.m.", said = (words) => nextCall(next({ quote, how: "video" }), call(words));
  for (const words of ["I'll send the Google Meet link for Monday at 2 p.m.", "Monday at 2 p.m., on a Google meeting", "a video call, Monday at 2 p.m.", "a Zoom, Monday at 2 p.m.", "We can FaceTime Monday at 2 p.m."]) {
    assert.deepEqual(said(words), { at: at2, video: true }, words);
  }
  for (const words of ["I'll call you Monday at 2 p.m.", "Did you watch the video? Monday at 2 p.m. then", "your Google page, Monday at 2 p.m."]) {
    assert.deepEqual(said(words), { at: null, why: "a video call is not in the words", maybe: at2 }, words);
  }
});

test("'3 PM, same time' said at 3 PM in New York is the caller's own clock", () => {
  const c = call("Okay, Monday, 3 p.m., same time?", PHX);
  assert.equal(nextCall(next({ time: "15:00", quote: "Monday, 3 p.m., same time" }), c).at, ny("2026-12-28", "15:00"));
  // the same hour with no "same time" stays the prospect's
  const d = call("Okay, Monday, 3 p.m. works.", PHX);
  assert.equal(nextCall(next({ time: "15:00", quote: "Monday, 3 p.m. works" }), d).at, instant(PHX, "2026-12-28", "15:00"));
});

test("nothing is taken as agreed unless the words back it", () => {
  const c = call("I'll call you Monday at 2 p.m. then.");
  const why = (o, d = c) => { const r = nextCall(next({ quote: "Monday at 2 p.m.", ...o }), d); assert.equal(r.at, null); return r.why; };
  assert.equal(why({ quote: "Monday at 3 p.m.", time: "15:00" }), "the quote is not in the call");
  assert.equal(why({ time: "15:00" }), "the hour does not match the quote");
  assert.equal(why({ time: "02:00" }), "morning or evening does not match the quote");
  assert.equal(why({ date: "2026-12-29" }), "the day does not match the quote");
  assert.equal(why({ sure: false }), "not sure");
  assert.equal(why({ date: "someday" }), "no date");
  assert.equal(why({ time: "" }), "no hour");
  assert.equal(why({ agreed: "none" }), "none agreed");
  assert.equal(why({}, { ...c, zone: "" }), "no time zone on the contact");
  assert.equal(why({ quote: "Sunday at 2", date: "2026-12-27" }, call("call me Sunday at 2")), "already past", "2 PM in Chicago is 3 PM in New York");
  assert.equal(why({ quote: "Monday at 7", time: "07:00" }, call("yeah Monday at 7")), "outside 8 AM to 9 PM their time");
  assert.equal(why({ quote: "March 28th at 2", date: "2027-03-28" }, call("call me March 28th at 2")), "too far ahead");
});

const at2 = instant(CHI, "2026-12-28", "14:00"); // 3 PM New York
const slot = (at, len = 15) => ({ at, end: at + len * MIN });
const planFor = (o) => bookingPlan({ said: { at: at2 }, mine: [], calls: [], zone: CHI, start: START, now: END + 10 * MIN, ...o });

test("nothing booked: the call is booked at the hour they said, never on top of another call", () => {
  assert.deepEqual(planFor({}), { act: "book", at: at2 });
  assert.deepEqual(planFor({ calls: [slot(at2)] }), { act: "book", at: at2 + 15 * MIN });
  assert.deepEqual(planFor({ calls: [slot(at2, 30)] }), { act: "book", at: at2 - 15 * MIN });
  const full = slot(at2 - HOUR, 150);
  assert.deepEqual(planFor({ calls: [full] }), { act: "tell", why: "another call is at that hour" });
  assert.deepEqual(planFor({ said: { at: null, why: "not sure" } }), { act: "none", why: "not sure" });
});

test("a booking within half an hour of what they said is left alone", () => {
  assert.deepEqual(planFor({ mine: [{ id: "b1", ...slot(at2 + 30 * MIN), made: END }] }), { act: "keep", id: "b1", at: at2 + 30 * MIN });
});

test("the said hour typed as New York time is moved to their time", () => {
  const typed = ny("2026-12-28", "14:00");
  const p = planFor({ mine: [{ id: "b1", ...slot(typed), made: END + MIN }] });
  assert.deepEqual(p, { act: "move", id: "b1", at: at2, from: typed, why: "typed in the wrong time zone" });
});

test("another hour typed by hand after the call is Baraa's own choice: it is told, never moved", () => {
  const typed = ny("2026-12-28", "18:00");
  assert.deepEqual(planFor({ mine: [{ id: "b1", ...slot(typed), made: END + MIN }] }), { act: "tell", id: "b1", at: typed, why: "booked at another hour by hand" });
});

test("a booking from before the call moves to the new time they agreed", () => {
  const old = ny("2026-12-30", "11:00");
  assert.deepEqual(planFor({ mine: [{ id: "b1", ...slot(old), made: START - 48 * HOUR }] }), { act: "move", id: "b1", at: at2, from: old, why: "a new time was agreed" });
  // a booking that is over does not count
  assert.deepEqual(planFor({ mine: [{ id: "b0", ...slot(START - HOUR), made: START - 48 * HOUR }] }), { act: "book", at: at2 });
});

test("the nearest free quarter hour stays inside the calling day and never lands in the past", () => {
  const nine = instant(CHI, "2026-12-28", "20:45");
  assert.equal(roomNear(nine, [slot(nine)], { zone: CHI, now: END }), nine - 15 * MIN, "9 PM is already too late");
  assert.equal(roomNear(at2, [slot(at2)], { zone: CHI, now: at2 - 25 * MIN }), at2 + 15 * MIN);
});

test("a missed morning call goes to 5 PM the next day, a missed afternoon call to 10 AM", () => {
  const go = (missed, zone = CHI, busy = []) => nextTry(missed, { zone, busy, now: missed + 110 * MIN });
  assert.equal(go(instant(CHI, "2026-12-28", "10:00")), instant(CHI, "2026-12-29", "17:00"));
  assert.equal(go(instant(CHI, "2026-12-28", "15:00")), instant(CHI, "2026-12-29", "10:00"));
  const five = instant(CHI, "2026-12-29", "17:00");
  assert.equal(go(instant(CHI, "2026-12-28", "10:00"), CHI, [slot(five, 30)]), five + 30 * MIN);
  // 5 PM in Los Angeles is 8 PM in New York and fits; in Hawaii it is 10 PM, so the earliest hour that fits is used
  assert.equal(go(instant(LA, "2026-12-28", "10:00"), LA), instant(LA, "2026-12-29", "17:00"));
  assert.equal(go(instant("Pacific/Honolulu", "2026-12-28", "10:00"), "Pacific/Honolulu"), null);
  // New Year's Day is skipped
  assert.equal(go(instant(CHI, "2026-12-31", "15:00")), instant(CHI, "2027-01-02", "10:00"));
});

const T = "[00:01] My site broke when I quit the last guy.\n[00:09] I own the domain. I'll pay you and you can fix it.";
const good = { kind: "talk", start_with: "The domain login", told_you: "The site broke when they quit the last company. Owns the domain", stopped: 'Wanted to look first, then "I\'ll pay you and you can fix it"', line: "Have your domain login handy and I'll get the site back up" };

test("good notes pass; long lines, dashes and made-up quotes go back once", () => {
  assert.deepEqual(wordProblems(good, T), []);
  const p = (o) => wordProblems({ ...good, ...o }, T).join(" | ");
  assert.match(p({ start_with: "" }), /start_with is empty/);
  assert.match(p({ told_you: "Broke — badly" }), /told_you has a long dash/);
  assert.match(p({ told_you: "x".repeat(320) }), /told_you has 320 characters/);
  assert.equal(p({ told_you: "x".repeat(300) }), "", "a few characters over are not worth a second request");
  assert.equal(p({ line: "x".repeat(96) }).match(/line has/g).length, 1, "the line for a text is held to its limit, and told once");
  assert.match(p({ stopped: 'Said "I will think about it"' }), /stopped quotes words that are not in the call/);
  assert.doesNotMatch(p({ stopped: 'Said "I will think about it"' }), /think/, "a reason never repeats the words of a call");
});

test("the line that may go in a text has no price, link, promise, family or greeting in it", () => {
  assert.deepEqual(lineProblems("I'll show you a live one I did for a shop like yours"), []);
  assert.deepEqual(lineProblems(""), []);
  for (const bad of ["it's $199", "look at example.com", "I guarantee it works", "after you talk to your wife", "hey it's me", "I read my notes", "2 for 1 on 12 pages", "see you — soon ✅", "I'll show you the site on a short Google Meet", "we can go over it on the phone"]) {
    assert.ok(lineProblems(bad).length, bad);
    assert.equal(cleanLine(bad), "", bad);
  }
  assert.equal(cleanLine("Have the login handy and I'll get it back up."), "have the login handy and I'll get it back up");
  assert.equal(cleanLine("I'll have the link ready"), "I'll have the link ready");
  assert.deepEqual(lineProblems("I'll go over the business phone number you asked about"), []);
});

test("what the alert shows and what the note says", () => {
  assert.equal(fieldText(good), 'Start with: The domain login.\nTold you: The site broke when they quit the last company. Owns the domain.\nStopped it: Wanted to look first, then "I\'ll pay you and you can fix it".');
  assert.equal(fieldText({ ...good, stopped: "" }).split("\n").length, 2);
  const lines = fieldLines({ ...good, stopped: "", told_you: "One.\nTwo" });
  assert.deepEqual(lines, ["Start with: The domain login.", "Told you: One. Two.", ""], "always three, each on one line: a break inside a field prints as a tag");
  assert.equal(noteTitle(START, 371), "Call notes, Sun 27 Dec, 3:02 PM (6 min)");
  const n = noteText(good, { start: START, seconds: 371, next: "They said Mon 28 Dec, 3:00 PM. It is booked." });
  assert.equal(n.split("\n")[0], "Call notes, Sun 27 Dec, 3:02 PM (6 min)");
  assert.match(n, /\nStart with: The domain login\.\nNext call: They said Mon 28 Dec, 3:00 PM\. It is booked\.$/);
  assert.equal(clean("wait – what’s “that”"), "wait, what's \"that\"");
  assert.equal(clean('Says it is \\"pretty good\\" now'), 'Says it is "pretty good" now'); // a quote mark written the way code does
  assert.equal(clean('You said $1.99 a month. "I can\'t do the $1.99"'), 'You said $199 a month. "I can\'t do the $199"');
  assert.equal(clean("$1.995 and $11.99"), "$1.995 and $11.99", "no other price is touched");
});

test("the line on the next call says what they said and what the calendar holds", () => {
  const said = { at: at2 };
  const typed = ny("2026-12-28", "14:00");
  assert.equal(nextLine({ said, zone: CHI, plan: { act: "keep", at: at2 } }), "They said Mon 28 Dec, 3:00 PM your time (2:00 PM theirs). It is booked.");
  assert.equal(nextLine({ said, zone: CHI, plan: { act: "move", at: at2, from: typed } }), "They said Mon 28 Dec, 3:00 PM your time (2:00 PM theirs). The booking says Mon 28 Dec, 2:00 PM your time (1:00 PM theirs).");
  assert.match(nextLine({ said, zone: CHI, plan: { act: "move", at: at2, from: typed }, done: true }), /The booking was at Mon 28 Dec, 2:00 PM your time \(1:00 PM theirs\), so it was moved\.$/);
  assert.match(nextLine({ said, zone: CHI, plan: { act: "book", at: at2 } }), /Nothing is booked\.$/);
  assert.match(nextLine({ said, zone: CHI, plan: { act: "book", at: at2 }, done: true }), /Booked\.$/);
  assert.equal(nextLine({ said: { at: null }, zone: CHI, plan: { act: "none" } }), "");
  assert.equal(nextLine({ said: { at: typed }, zone: NY, plan: { act: "keep", at: typed } }), "They said Mon 28 Dec, 2:00 PM. It is booked.");
});

test("the title of a calendar entry is the person and the business, and a slip of the shift key is put right", () => {
  assert.equal(entryTitle({ firstName: "DAna", companyName: "Dana's Test Garage" }), "Dana (Dana's Test Garage)");
  assert.equal(entryTitle({ firstName: " dana ", companyName: "" }), "Dana");
  assert.equal(entryTitle({ firstName: "", companyName: "Dana's Test Garage" }), "Dana's Test Garage");
  assert.equal(entryTitle({}), "");
  for (const same of ["CJ", "McKay", "LeAnn", "Jo-Ann"]) assert.equal(entryTitle({ firstName: same }), same);
});

test("what changes on a calendar entry: only what nobody wrote by hand", () => {
  const who = { firstName: "DAna", lastName: "Reed", companyName: "Dana's Test Garage" };
  const lines = fieldText(good), all = { title: "Dana (Dana's Test Garage)", description: lines };
  for (const title of ["", " ", "DAna ", "dana reed", "Reed", undefined]) assert.deepEqual(entryChange({ title }, who, good), all, String(title));
  assert.deepEqual(entryChange({ title: "Dana: setup call", description: "" }, who, good), { description: lines });
  assert.deepEqual(entryChange({ title: "Dana (Dana's Test Garage)", description: "Told you: Old news.\n\nStopped it: Old too." }, who, good), { description: lines });
  assert.equal(entryChange({ title: "Dana: setup call", description: "Card for the call: https://example.com" }, who, good), null);
  assert.equal(entryChange({ title: "Dana (Dana's Test Garage)", description: lines }, who, good), null);
  assert.deepEqual(entryChange({ title: "" }, { firstName: "", companyName: "" }, good), { description: lines });
  assert.equal(entryChange({ title: "" }, { ...who, email: "dana@example.com" }, good), null, "Google would show it to them");
  assert.equal(entryChange({ title: "" }, { ...who, additionalEmails: [{ email: "dana@example.com" }] }, good), null);
  assert.equal(entryChange(undefined, who, good), null);
});
