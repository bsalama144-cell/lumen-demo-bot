// The rules behind the notes after a sales call: which hour was agreed, in whose time zone, whether a booking matches it,
// where a missed call goes next, and what the notes may say. Used on both sides: scripts/call-notes.mjs (GitHub) reads
// the call, calls.js (this Worker) finds the calls and moves a missed one. Nothing here reads the network or the clock:
// every instant comes in as milliseconds since 1970 (UTC).
//
// Why the zones get this much care: on the phone the hour is said in the prospect's time, but it is easily typed into the
// calendar as New York time, and then the reminder texts name an hour nobody agreed on.
export const NY = "America/New_York";
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const CALENDARS = { call: "2BmkJ1KQ1fMc86w4Odtq", video: "KS0ARaPbBiv5VKuidNUn" }; // Call back, Walkthrough
export const BARAA = "ML6IiS5GL474vtA0Z3Vt";

// ---------------------------------------------------------------- clocks

export function validZone(tz) {
  const z = String(tz || "").trim();
  if (!z) return "";
  try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return z; } catch { return ""; }
}

const formats = new Map();
const format = (zone) => {
  if (!formats.has(zone)) {
    formats.set(zone, new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", weekday: "short",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }));
  }
  return formats.get(zone);
};

// What a wall clock in this zone shows: { date: "2026-12-28", time: "14:00", weekday: "Mon", minutes: 840 }
export function wall(ms, zone) {
  const p = Object.fromEntries(format(zone).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

// The instant at which a wall clock in this zone shows this date and time. A time the spring change skips lands an hour on.
export function instant(zone, date, time) {
  const want = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(want)) return NaN;
  let ms = want;
  for (let i = 0; i < 3; i++) {
    const w = wall(ms, zone);
    const off = want - Date.parse(`${w.date}T${w.time}:00Z`);
    if (!off) break;
    ms += off;
  }
  return ms;
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

export function clock12(time) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
// "Mon 28 Dec" and "Mon 28 Dec, 2:00 PM"
export const dayName = (date) => {
  const [, m, d] = date.split("-").map(Number);
  const cap = (s) => s[0].toUpperCase() + s.slice(1, 3);
  return `${cap(WEEKDAYS[weekdayOf(date)])} ${d} ${cap(MONTHS[m - 1])}`;
};
export const saidAt = (ms, zone) => { const w = wall(ms, zone); return `${dayName(w.date)}, ${clock12(w.time)}`; };
// "Mon 28 Dec, 3:00 PM your time (2:00 PM theirs)", or just the hour when both clocks agree
export const bothTimes = (ms, zone) => (!zone || wall(ms, zone).time === wall(ms, NY).time ? saidAt(ms, NY) : `${saidAt(ms, NY)} your time (${clock12(wall(ms, zone).time)} theirs)`);
// GoHighLevel wants the offset inside the time: 2026-12-28T14:00:00-05:00
export function stamp(ms) {
  const w = wall(ms, NY), off = Math.round((Date.parse(`${w.date}T${w.time}:00Z`) - Math.floor(ms / MIN) * MIN) / MIN), a = Math.abs(off);
  return `${w.date}T${w.time}:00${off < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

// The days ahead as Claude gets them, so it never has to work out a date: "2026-12-28 Monday (tomorrow)"
export function dayTable(ms, zone, days = 35) {
  const today = wall(ms, zone).date;
  return Array.from({ length: days }, (_, i) => {
    const d = addDays(today, i), name = WEEKDAYS[weekdayOf(d)];
    return `${d} ${name[0].toUpperCase()}${name.slice(1)}${i === 0 ? " (the day of the call)" : i === 1 ? " (tomorrow)" : ""}`;
  }).join("\n");
}

// ---------------------------------------------------------------- the words of a call

export const plain = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/\ba\.\s?m\b\.?/g, "am").replace(/\bp\.\s?m\b\.?/g, "pm").replace(/[^a-z0-9':]+/g, " ").replace(/\s+/g, " ").trim();
// The transcript as one line of plain words, without the [mm:ss] marks.
export const spokenWords = (transcript) => plain(String(transcript || "").replace(/^\[\d+:\d+\]\s*/gm, " "));

// Is this quote really in the call? Pieces joined with "..." may sit apart; each piece needs two words or a number. The
// other person's one word answer may stand beside such a piece: "I'll put you in for Monday at 3 ... Yep".
const YES = ["yes", "yeah", "yep", "yup", "ok", "okay", "sure", "perfect", "cool", "fine", "great", "good", "right", "correct", "alright", "absolutely", "definitely", "exactly", "deal", "bet"];
export function heard(quote, transcript) {
  const all = ` ${spokenWords(transcript)} `;
  const pieces = String(quote || "").split(/\.{3}|…/).map(plain).filter(Boolean);
  const solid = (p) => p.includes(" ") || /\d/.test(p) || p === "noon" || p === "tomorrow" || WEEKDAYS.includes(p);
  return pieces.some(solid) && pieces.every((p) => (solid(p) || YES.includes(p)) && all.includes(` ${p} `));
}

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
// Every hour a piece of speech could mean: [{ h: 1..12, m, half: "am" | "pm" | "" }]. "the 4th", "2 jobs" and prices are not hours.
export function hoursIn(text) {
  const t = plain(String(text || "").replace(/\$\s?\d+(?:[.,]\d+)?/g, " "));
  const out = [];
  const add = (h, m, half) => { if (h >= 1 && h <= 12 && m >= 0 && m < 60) out.push({ h, m, half: half || "" }); };
  for (const x of t.matchAll(/\b(1[0-2]|0?[1-9])(?::| )?([0-5]\d)?\s?(am|pm|o'?clock)?\b(?!\s?(?:st|nd|rd|th|dollars?|bucks|jobs?|days?|weeks?|months?|years?|minutes?|mins?|hours?|percent)\b)/g)) {
    add(Number(x[1]), Number(x[2] || 0), /^[ap]m$/.test(x[3] || "") ? x[3] : "");
  }
  const w = Object.keys(NUMBER_WORDS).join("|");
  for (const x of t.matchAll(new RegExp(`\\b(${w})(?:\\s(thirty|fifteen|forty five))?\\s?(am|pm|o'?clock)?\\b`, "g"))) {
    add(NUMBER_WORDS[x[1]], { thirty: 30, fifteen: 15, "forty five": 45 }[x[2]] || 0, /^[ap]m$/.test(x[3] || "") ? x[3] : "");
  }
  for (const x of t.matchAll(new RegExp(`\\b(half past|quarter past|quarter after|quarter to|quarter till)\\s(${w}|1[0-2]|[1-9])\\b`, "g"))) {
    const h = NUMBER_WORDS[x[2]] || Number(x[2]);
    if (/to|till/.test(x[1])) add(h === 1 ? 12 : h - 1, 45, ""); else add(h, x[1].startsWith("half") ? 30 : 15, "");
  }
  if (/\b(noon|midday)\b/.test(t)) add(12, 0, "pm");
  return out;
}

const ORDINAL = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
// Does this date fit the day words in the quote? A quote with no day word fits any date. Two days can be in one quote
// ("not Monday, let's do Tuesday"), so of the day names one that fits is enough, and the same for months and for numbers.
export function dayFits(quote, date, callDate) {
  const t = plain(quote), names = [], months = [], numbers = [];
  const [, m, d] = date.split("-").map(Number);
  for (const [i, n] of WEEKDAYS.entries()) if (new RegExp(`\\b${n}\\b`).test(t)) names.push(weekdayOf(date) === i);
  if (/\btomorrow\b/.test(t)) names.push(date === addDays(callDate, 1));
  if (/\b(today|tonight|this (?:afternoon|evening))\b/.test(t)) names.push(date === callDate);
  for (const x of t.matchAll(/\b(\d{1,2})\s?(?:st|nd|rd|th)\b/g)) numbers.push(Number(x[1]) === d);
  for (const [i, n] of MONTHS.entries()) {
    const x = n === "may" ? null : t.match(new RegExp(`\\b${n}(?:\\s(\\d{1,2})\\b|\\s(${Object.keys(ORDINAL).join("|")})\\b)?`));
    if (!x) continue;
    months.push(m === i + 1);
    if (x[1] || x[2]) numbers.push((Number(x[1]) || ORDINAL[x[2]]) === d);
  }
  return [names, months, numbers].every((g) => !g.length || g.some(Boolean));
}

// ---------------------------------------------------------------- the next call

export const DAY_STARTS = 8 * 60, DAY_ENDS = 21 * 60; // a call may start between 8 AM and 9 PM where they are
const quarter = (ms) => Math.round(ms / (15 * MIN)) * 15 * MIN;
const okHour = (ms, zone) => { const m = wall(ms, zone).minutes; return m >= DAY_STARTS && m < DAY_ENDS; };

// Claude's reading of the next call -> { at }, { at, day: true } when a day was said without an hour, or { at: null, why }.
// video: true comes with it when they agreed on a Google Meet. "The video" alone is in many calls that are about a phone
// call, so the words have to name a video call: the person gets a text with a link in it.
//   next: { agreed: "hour" | "day" | "none", date, time, zone: "theirs" | "new_york" | "other" | "unsaid", how: "phone" |
//   "video", quote, sure }
// An hour with no zone said is the prospect's own time. A day with no hour is the same time of day as this call, which is
// how Baraa books it himself ("I'll put you in for tomorrow at the same time"). A third time zone can mean that the one on
// the contact is wrong, so nothing is worked out from it. maybe: an hour that came up without being clear; clocks: true
// comes with it when they spoke about whose time it is ("4 my time, so 1 yours").
const OTHER_ZONE = "another time zone than the one on the contact";
const CLOCKS = /\b(my time|your time|our time|time zone|new york time|eastern|central|mountain|pacific|est|cst|mst|pst)\b/;
const VIDEO_CALL = /\b(google ?me\w*|meet link|zoom|face ?time|video (?:call|chat|meeting|conference))\b/;
export function nextCall(next, { start, end, zone, transcript }) {
  const no = (why) => ({ at: null, why });
  if (!next || next.agreed === "none" || !next.agreed) return no("none agreed");
  if (!zone) return no("no time zone on the contact");
  if (!/^\d{4}-\d\d-\d\d$/.test(next.date || "") || !Number.isFinite(Date.parse(`${next.date}T12:00:00Z`))) return no("no date");
  if (!heard(next.quote, transcript)) return no("the quote is not in the call");
  const here = wall(start, zone);
  if (!dayFits(next.quote, next.date, here.date)) return no("the day does not match the quote");
  if (next.zone === "other") return no(OTHER_ZONE);
  let at;
  const day = next.agreed === "day";
  if (day) {
    at = quarter(instant(zone, next.date, here.time));
  } else {
    const t = String(next.time || "").match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    if (!t) return no("no hour");
    const h24 = Number(t[1]), h = h24 % 12 || 12, m = Number(t[2]), half = h24 < 12 ? "am" : "pm";
    const same = /\bsame time\b/.test(plain(next.quote));
    const hours = hoursIn(next.quote).filter((x) => x.h === h && x.m === m);
    if (!same && !hours.length) return no("the hour does not match the quote");
    if (hours.length && hours.every((x) => x.half && x.half !== half)) return no("morning or evening does not match the quote");
    let where = next.zone === "new_york" ? NY : zone;
    // "3 PM, same time?" said at 3:02 PM in New York to someone in Phoenix (18 Dec 2026): the caller's own clock
    const minutes = h24 * 60 + m, near = (z) => Math.abs(wall(start, z).minutes - minutes) <= 15;
    if (same && next.zone === "unsaid" && near(NY) && !near(zone)) where = NY;
    at = instant(where, next.date, next.time);
  }
  if (at < end + 30 * MIN) return no("already past");
  if (at > end + 75 * DAY) return no("too far ahead");
  if (!okHour(at, zone)) return no("outside 8 AM to 9 PM their time");
  const words = spokenWords(transcript), video = next.how === "video";
  const unclear = next.sure !== true ? "not sure" : video && !VIDEO_CALL.test(words) ? "a video call is not in the words" : "";
  if (unclear) return day ? no(unclear) : { ...no(unclear), maybe: at, ...(CLOCKS.test(words) ? { clocks: true } : {}) };
  return { at, ...(day ? { day } : {}), ...(video ? { video: true } : {}) };
}

const overlaps = (at, len, b) => at < b.end && at + len > b.at;
// The hour itself, or the nearest quarter hour within 45 minutes with no other call on it.
export function roomNear(at, calls, { zone, now, len = 15 * MIN } = {}) {
  for (const off of [0, 15, -15, 30, -30, 45, -45]) {
    const t = at + off * MIN;
    if (t < now + 20 * MIN || (zone && !okHour(t, zone))) continue;
    if (!calls.some((c) => overlaps(t, len, c))) return t;
  }
  return null;
}

// What to do with the calendar after a call.
//   said: nextCall()'s answer; mine: this person's bookings still ahead [{ id, at, end, made, video }], made = when it was
//   last booked or moved, video = a Google Meet; calls: everyone else's booked calls [{ at, end }]; start: when this call began
// A booking Baraa typed after the call is his: it is only put right when it is the said hour typed into the wrong zone, the
// same clock time on New York's clock. An hour that was not clear on the call is clear once he typed that clock time too,
// unless two clocks came up on it.
// A day said without an hour fits any booking on that day.
export function bookingPlan({ said, mine, calls, zone, start, now }) {
  const ahead = mine.filter((b) => b.at > now).sort((a, b) => a.at - b.at);
  const typed = ahead.filter((b) => b.made >= start - 2 * MIN);
  const slipped = (at) => typed.find((b) => { const his = wall(b.at, NY), meant = wall(at, zone); return b.at !== at && his.date === meant.date && his.time === meant.time; });
  const move = (b, at, why) => {
    const room = roomNear(at, calls, { zone, now });
    return room ? { act: "move", id: b.id, at: room, from: b.at, why } : { act: "tell", id: b.id, at: b.at, why };
  };
  const WRONG = "typed in the wrong time zone", FULL = "another call is at that hour";
  if (!said || !said.at) {
    const slip = said && said.maybe && !said.clocks && slipped(said.maybe);
    return slip ? move(slip, said.maybe, WRONG) : { act: "none", why: (said && said.why) || "none agreed", ...(ahead.length ? { booked: ahead[0].at } : {}) };
  }
  const sameDay = (b) => wall(b.at, zone).date === wall(said.at, zone).date;
  const close = ahead.find((b) => (said.day ? sameDay(b) : Math.abs(b.at - said.at) <= 30 * MIN));
  if (close) return { act: "keep", id: close.id, at: close.at };
  const slip = slipped(said.at);
  if (slip) return move(slip, said.at, WRONG);
  const b = typed[0] || ahead[0];
  if (!b) {
    const room = roomNear(said.at, calls, { zone, now });
    return room ? { act: "book", at: room, ...(said.video ? { video: true } : {}) } : { act: "tell", why: FULL };
  }
  if (typed.length) return { act: "tell", id: b.id, at: b.at, why: "booked at another hour by hand" };
  // An older booking goes to the new hour. A phone call does not turn into a Google Meet by itself, nor the other way round.
  const older = ahead.find((x) => Boolean(x.video) === Boolean(said.video));
  return older ? move(older, said.at, "a new time was agreed") : { act: "tell", id: b.id, at: b.at, why: b.video ? "a Google Meet is booked" : "a phone call is booked" };
}

// A booked call nobody answered goes to the next day, in the other half of the day: a morning miss to 5 PM their time, the
// hour at which calls turn into talks most often (counted 27 Dec 2026), an afternoon miss to 10 AM. busy holds every call
// and every private block; the caller's own day is 9 AM to 9 PM New York.
const SHUT = ["12-25", "01-01", "07-04"];
export function nextTry(missedAt, { zone, busy, now, len = 15 * MIN }) {
  const was = wall(missedAt, zone);
  const target = was.minutes < 13 * 60 ? "17:00" : "10:00";
  for (let d = 1; d <= 4; d++) {
    const date = addDays(was.date, d);
    if (SHUT.includes(date.slice(5))) continue;
    const aim = instant(zone, date, target);
    for (const off of [0, 15, 30, 45, 60, -15, -30, -45, 75, 90, -60, 105, 120]) {
      const t = aim + off * MIN, ny = wall(t, NY).minutes;
      if (t < now + 2 * HOUR || !okHour(t, zone) || ny < 9 * 60 || ny + 15 > 21 * 60) continue;
      if (!busy.some((b) => overlaps(t, len, b))) return t;
    }
  }
  return null;
}

// ---------------------------------------------------------------- what the notes may say

export const LIMITS = { start_with: 110, told_you: 280, stopped: 140, line: 95 };
// Two slips seen on 28 Dec 2026: a quote mark written the way code does, \" for ", and "one ninety nine a month", which the
// transcript writes as $1.99.
export const clean = (s) => String(s || "").replace(/\\+(?=["'“”‘’])/g, "").replace(/\$1\.99\b/g, "$$199").replace(/\s*[—–]\s*/g, ", ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const sentence = (s) => { const t = clean(s); return !t || /[.!?]["']?$/.test(t) ? t : t + "."; };

// Reasons to send an answer back to Claude once. The words of the call are never in a reason: the logs are public. A note a
// few characters over is fine as it is; the line for a text is held to its own rules.
export function wordProblems(a, transcript) {
  const out = [];
  for (const [k, max] of Object.entries(LIMITS)) {
    if (k === "line") continue;
    const v = String(a[k] || "");
    if (v.length > max * 1.1) out.push(`${k} has ${v.length} characters, the most is ${max}`);
    if (/[—–]/.test(v)) out.push(`${k} has a long dash: use a comma or a full stop`);
    for (const q of v.matchAll(/["“]([^"”]+)["”]/g)) if (!heard(q[1].replace(/[.,!?]+$/, ""), transcript)) out.push(`${k} quotes words that are not in the call: quote word for word or drop the quote marks`);
  }
  if (a.kind === "talk" && !clean(a.start_with)) out.push("start_with is empty");
  if (a.kind === "talk" && !clean(a.told_you)) out.push("told_you is empty");
  out.push(...lineProblems(a.line));
  return out;
}

// The one sentence that may go into a text. An empty line is always allowed.
export function lineProblems(line) {
  const t = clean(line), out = [];
  if (!t) return out;
  if (t.length > LIMITS.line) out.push(`line has ${t.length} characters, the most is ${LIMITS.line}`);
  if (/[$%@#]|https?:|www\.|\.(?:com|net|org|co)\b/i.test(t)) out.push("line has a price, a link or a sign in it");
  if (/\b\d{2,}\b/.test(t)) out.push("line has a number in it");
  if (/[^\x20-\x7e]/.test(t)) out.push("line has a character outside plain text");
  if (/\b(guarantee\w*|promise\w*|free|discount|deal|ai|bot|record\w*|transcript|notes?|wife|husband|dad|mom|son|daughter)\b/i.test(t)) out.push("line has a word that never goes in a text (a promise, a price word, family, or how the call was written down)");
  if (/\b(google meets?|zoom|facetime|video call|(?:on|over) the phone)\b/i.test(t)) out.push("line says how the call takes place: leave that out");
  if (/^(hey|hi|hello)\b/i.test(t)) out.push("line starts with a greeting: the text already has one");
  return out;
}
export const cleanLine = (line) => (lineProblems(line).length ? "" : clean(line).replace(/[.\s]+$/, "").replace(/^([A-Z])(?=[a-z])/, (m) => m.toLowerCase()).replace(/^i(?=\b)/, "I"));

// The three contact fields under the sentence of the 10 minute alert, in the order it shows them ("Call Start With", "Call
// Told You", "Call Stopped It"). One line each: GoHighLevel prints a line break inside a field as a tag, so the breaks
// stand in the alert's own text (seen 27 Dec 2026). What to start with comes first: a phone shows about four lines.
export const ALERT_FIELDS = { start_with: "1w2g08ky3Ch4ouRNHj0B", told_you: "PZmcZw2T28cmNN8jDIU5", stopped: "otoZRu5dIeD3ks7c5wSl" };
const LABELS = { start_with: "Start with", told_you: "Told you", stopped: "Stopped it" };
// Always three, in that order; a part with nothing in it is "", which empties the field.
export const fieldLines = (a) => Object.keys(ALERT_FIELDS).map((k) => (clean(a[k]) ? `${LABELS[k]}: ${sentence(a[k])}` : ""));
// The same three as one text, for the description of a booking.
export const fieldText = (a) => fieldLines(a).filter(Boolean).join("\n");

// The entry on the calendar: "Dana (Dana's Garage)". GoHighLevel puts only the contact's name there, and nothing at all when
// there is none. Two capitals in front of a small letter are a slip of the shift key ("DAna"); "CJ" and "McKay" are not.
const same = (x, y) => clean(x).toLowerCase() === clean(y).toLowerCase();
export function entryTitle({ firstName, companyName } = {}) {
  const name = clean(firstName).replace(/^[A-Z]{2}(?=[a-z])/, (m) => m[0] + m[1].toLowerCase()).replace(/^[a-z]/, (m) => m.toUpperCase());
  const shop = clean(companyName);
  return name && shop ? `${name} (${shop})` : name || shop;
}
// Google invites an address on file to the entry, so whatever stands there would be read by the person it is about.
export const entryIsSeen = (contact) => Boolean(clean(contact.email) || (contact.additionalEmails || []).length);
// What to change on a booking after a talk: { title, description }, only the parts nobody wrote by hand, or null.
export function entryChange(booking, contact, a) {
  if (!booking || entryIsSeen(contact)) return null;
  const title = entryTitle(contact), text = fieldText(a), had = String(booking.description || "").trim();
  const names = ["", contact.firstName, contact.lastName, `${clean(contact.firstName)} ${clean(contact.lastName)}`, contact.companyName];
  const ours = had.split("\n").every((l) => !l.trim() || Object.values(LABELS).some((k) => l.trim().startsWith(`${k}: `)));
  const out = {
    ...(title && clean(booking.title) !== title && names.some((n) => same(n, booking.title)) ? { title } : {}),
    ...(text && ours && had !== text ? { description: text } : {}),
  };
  return Object.keys(out).length ? out : null;
}

// The first line of the note on the contact. It names the call, so the same call is never written twice.
export const noteTitle = (start, seconds) => `Call notes, ${saidAt(start, NY)} (${Math.max(1, Math.round(seconds / 60))} min)`;

// line: the sentence that goes into their text an hour before the next call, when it is on. He can change it on the contact.
export function noteText(a, { start, seconds, next = "", line = "" }) {
  return [noteTitle(start, seconds), ...[[LABELS.told_you, a.told_you], [LABELS.stopped, a.stopped], [LABELS.start_with, a.start_with], ["Next call", next], ["In their text an hour before", line]]
    .filter(([, v]) => clean(v)).map(([k, v]) => `${k}: ${sentence(v)}`)].join("\n");
}

// One line on the next call for the note: what they said, and what the calendar holds.
export function nextLine({ said, plan, zone, done = false }) {
  const both = (ms) => bothTimes(ms, zone);
  const moved = (to) => `The booking was at ${both(plan.from)}, so it was moved${plan.at === to ? "" : ` to ${both(plan.at)}, the nearest free time`}.`;
  if (!said || !said.at) {
    const at = plan.booked || plan.from || (plan.id && plan.at), booked = at ? `The booking says ${both(at)}.` : "Nothing is booked.";
    if (said && said.maybe && plan.act === "move" && done) return `It sounded like ${both(said.maybe)}. ${moved(said.maybe)}`;
    if (said && said.maybe) return `Maybe ${both(said.maybe)}, but it was not clear on the call. ${booked}`;
    if (said && said.why === OTHER_ZONE) return `They named another time zone than the one on the contact, so check the hour. ${booked}`;
    return "";
  }
  const they = `They said ${said.day ? `${dayName(wall(said.at, zone).date)}, no hour` : both(said.at)}${said.video ? ", on Google Meet" : ""}.`;
  if (plan.act === "keep") return !said.day && Math.abs(plan.at - said.at) < MIN ? `${they} It is booked.` : `${they} The booking says ${both(plan.at)}.`;
  if (plan.act === "book" && done && said.day && plan.at === said.at) return `${they} Booked for ${both(plan.at)}, the same time of day as this call.`;
  if (plan.act === "book") return done ? `${they} Booked${plan.at === said.at ? "" : ` for ${both(plan.at)}, the nearest free time`}.` : `${they} Nothing is booked${said.video ? ": book the Meet" : ""}.`;
  if (plan.act === "move") return `${they} ${done ? moved(said.at) : `The booking says ${both(plan.from)}.`}`;
  if (plan.act === "tell") return plan.id ? `${they} The booking says ${both(plan.at)}.` : `${they} Nothing is booked: ${plan.why}.`;
  return they;
}
