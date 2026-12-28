// The second try for a booked call nobody answered (Baraa, 2026-12-27). His own rule for one (Lumen OS, Start here): call
// once more, and if there is still nothing, pick a new time and move the booking there. This does the moving when he has
// not: to the next day, in the other half of the day (nextTry in call-rules.js), once. GoHighLevel's reminders then text the
// new hour by themselves, as they do when he moves a booking by hand.
//
// It waits 140 minutes, because he often rings a second and a third time first, and it stops at 170, because 3 hours after
// the hour another workflow hands the person to the slow follow-up. In between it looks three times.
//
// Everything a person touched stays as it is: a booking marked no show, showed or cancelled, a video call (its entry holds
// a link), a later booking, a call of ten seconds or more, a text or a call from them, a text he typed. And when he did not
// ring at all, it was not them who missed it. A paying client and someone who said stop are left alone.
//
// Each booking gets one key, miss:<booking id>, in plain words, so the list of keys reads as a report:
//   left: <why>          it stays as it is
//   would move to <when> the switch is off (call-switch.js): nothing was changed
//   moving               written before the move. When GoHighLevel's answer gets lost, the booking is never moved again
//   moved to <when>      done. The second miss is Baraa's: he marks it No show, and another workflow takes it from there
// The log shows booking ids, outcomes and status codes only. GoHighLevel calls an unanswered call "completed" too, so its
// length decides: of 51 booked hours that were rung without a talk, 47 had no call over 9 seconds, and 4 had one of 12 to
// 23, which can be a few words (counted 27 Dec 2026).
import { BARAA, CALENDARS, bothTimes, nextTry, saidAt, stamp, validZone, NY } from "./call-rules.js";
import { SWITCH } from "./call-switch.js";
import { code } from "./calls.js";

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const MISS_PREFIX = "miss:";
export const FROM_MS = 140 * MIN;
export const TO_MS = 170 * MIN;
const MOST_MOVES = 2; // a tick
const TALK_SECONDS = 10;
const LOOK_DAYS = 5; // nextTry looks at the next four
const KEEP_LOOKED = 3 * DAY / 1000, KEEP_MOVED = 30 * DAY / 1000;
const LEAVE_ALONE = ["paying", "stop-reply"];

const gone = (e) => e.deleted || /cancel|noshow|invalid/i.test(e.appointmentStatus || "");

// The bookings that still stand although their hour passed long enough ago, oldest first.
export function due(events, now) {
  return (events || []).filter((e) => e.calendarId === CALENDARS.call && e.appointmentStatus === "confirmed" && !e.deleted && e.contactId)
    .map((e) => ({ id: e.id, contactId: e.contactId, title: e.title || "", at: Date.parse(e.startTime), end: Date.parse(e.endTime) }))
    .filter((b) => now - b.at >= FROM_MS && now - b.at < TO_MS).sort((a, b) => a.at - b.at);
}

// "ok" to the text an hour before is a yes to the call, so it does not stand in the way of a second try.
const YES = /^(?:(?:ok(?:ay)?|k|yes|yep|yup|yeah|sure|sounds good|good|great|perfect|cool|got it|will do|thanks?|thank you|talk (?:then|soon)|see you(?: then)?)[\s,.!]*)+$|^\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s]*$/iu;

// What this person's calls and texts say about a booked hour: "" when they missed it, or why the booking stays.
export function sinceHour(messages, at) {
  const list = (messages || []).filter((m) => !/ACTIVITY/.test(m.messageType || ""))
    .map((m) => ({ t: Date.parse(m.dateAdded), call: m.messageType === "TYPE_CALL", in: m.direction === "inbound", secs: Number(m.meta?.call?.duration) || 0, source: m.source, yes: YES.test(String(m.body || "").trim()) }));
  const calls = list.filter((m) => m.call && m.t >= at - 10 * MIN);
  if (calls.some((m) => m.secs >= TALK_SECONDS)) return "a call was answered";
  if (list.some((m) => m.in && m.t >= at - 2 * HOUR && !(m.yes && m.t < at))) return "they wrote or rang";
  if (list.some((m) => !m.in && !m.call && m.source !== "workflow" && m.t >= at)) return "he typed a text";
  if (!calls.some((m) => !m.in)) return "he did not ring";
  return "";
}
const tries = (messages, at) => messages.filter((m) => m.messageType === "TYPE_CALL" && m.direction !== "inbound" && Date.parse(m.dateAdded) >= at - 10 * MIN).length;

// The hours his own calendar takes, as GoHighLevel holds it. Only the hours are read. "Lumen" is his work block, the time
// for calls, and an entry of half a day or more is a reminder, not an appointment.
export const taken = (slots) => (slots || []).filter((s) => !s.deleted && !/^\s*lumen\s*$/i.test(s.title || ""))
  .map((s) => ({ at: Date.parse(s.startTime), end: Date.parse(s.endTime) })).filter((s) => s.end > s.at && s.end - s.at < 12 * HOUR);

export async function checkMissed(env, now, ghl, on = SWITCH) {
  const loc = env.GHL_LOCATION_ID;
  const say = async (id, value, ttl = KEEP_LOOKED) => env.SEEN.put(MISS_PREFIX + id, value, { expirationTtl: ttl });
  let events;
  try {
    const q = new URLSearchParams({ locationId: loc, userId: BARAA, startTime: String(now - 4 * HOUR), endTime: String(now + 45 * DAY) });
    events = (await ghl(env, "GET", `/calendars/events?${q}`)).events || [];
  } catch (e) {
    console.log(`missed: the calendar could not be read (${code(e)})`);
    const why = `the calendar could not be read (${code(e)})`;
    if (await env.SEEN.get(MISS_PREFIX + "trouble") !== why) await say("trouble", why, 3600);
    return;
  }
  let room = MOST_MOVES, busy = null;
  for (const b of due(events, now)) {
    if (room <= 0) break;
    try {
      const was = await env.SEEN.get(MISS_PREFIX + b.id);
      if (/^mov(ing|ed)/.test(was || "")) continue;
      const stay = async (why) => { if (was !== `left: ${why}`) await say(b.id, `left: ${why}`); console.log(`missed: ${b.id} stays, ${why}`); };
      if (events.some((e) => e.id !== b.id && e.contactId === b.contactId && !gone(e) && Date.parse(e.startTime) > b.at)) { await stay("another call is booked"); continue; }
      const who = (await ghl(env, "GET", `/contacts/${b.contactId}`)).contact || {};
      const tags = (who.tags || []).map((t) => String(t).trim().toLowerCase()), alone = LEAVE_ALONE.find((t) => tags.includes(t));
      if (alone) { await stay(alone); continue; }
      const zone = validZone(who.timezone);
      if (!zone) { await stay("no time zone on the contact"); continue; }
      const q = new URLSearchParams({ locationId: loc, contactId: b.contactId, limit: "100", sortBy: "createdAt", sortOrder: "desc", startDate: new Date(b.at - 2 * HOUR).toISOString() });
      const messages = (await ghl(env, "GET", `/conversations/messages/export?${q}`)).messages || [];
      const why = sinceHour(messages, b.at);
      if (why) { await stay(why); continue; }

      if (!busy) {
        const s = new URLSearchParams({ locationId: loc, userId: BARAA, startTime: String(now), endTime: String(now + LOOK_DAYS * DAY) });
        busy = [...taken((await ghl(env, "GET", `/calendars/blocked-slots?${s}`)).events),
          ...events.filter((e) => !gone(e)).map((e) => ({ at: Date.parse(e.startTime), end: Date.parse(e.endTime) }))];
      }
      const len = b.end > b.at ? b.end - b.at : 15 * MIN;
      const to = nextTry(b.at, { zone, busy, now, len });
      if (!to) { await stay("no free hour in the next four days"); continue; }
      busy.push({ at: to, end: to + len });
      if (!on.retry) {
        const would = `would move to ${saidAt(to, NY)}`;
        if (was !== would) await say(b.id, would);
        console.log(`missed: ${b.id} would move, the switch is off`);
        continue;
      }

      room--;
      await say(b.id, "moving", KEEP_MOVED);
      try {
        // the same request that moved bookings by hand on 16 and 26 Dec 2026: one booking text each, seconds later
        await ghl(env, "PUT", `/calendars/events/appointments/${b.id}`, { calendarId: CALENDARS.call, assignedUserId: BARAA, ...(b.title ? { title: b.title } : {}),
          startTime: stamp(to), endTime: stamp(to + len), toNotify: false, ignoreFreeSlotValidation: true, ignoreDateRange: true });
      } catch (e) {
        if (/^4/.test(code(e))) await env.SEEN.delete(MISS_PREFIX + b.id); // refused, so nothing moved
        throw e;
      }
      await say(b.id, `moved to ${saidAt(to, NY)}`, KEEP_MOVED);
      console.log(`missed: ${b.id} moved`);
      // the sentence for the text an hour before was already sent once: the second time they get the plain text
      if (on.line && on.lineField) await ghl(env, "PUT", `/contacts/${b.contactId}`, { customFields: [{ id: on.lineField, field_value: "" }] });
      const n = tries(messages, b.at);
      await ghl(env, "POST", `/contacts/${b.contactId}/notes`, { body: `Nobody picked up on ${saidAt(b.at, NY)} (${n} ${n === 1 ? "try" : "tries"}). The call is now ${bothTimes(to, zone)}, and they got the usual booking text. If they miss this one too, mark it No show.` });
    } catch (e) { console.log(`missed: ${b.id} had trouble (${code(e)})`); }
  }
}
