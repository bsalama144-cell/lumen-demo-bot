// The second try for a booked call nobody answered (worker/src/missed.js), with made-up people: which bookings count, what
// keeps the clock's hands off, that a booking moves once and never twice, and that nothing moves while the switch is off.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import worker from "../worker/src/index.js";
import { WATCH_CLOCK } from "../worker/src/watch.js";
import { FROM_MS, MISS_PREFIX, TO_MS, checkMissed, due, sinceHour, taken } from "../worker/src/missed.js";
import { BARAA, CALENDARS, NY, instant } from "../worker/src/call-rules.js";

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = Date.UTC(2027, 0, 5, 20, 0, 0); // Tue 5 Jan 2027, 3:00 PM in New York, 2:00 PM in Chicago
const AT = NOW - 150 * MIN; // the booked hour: 12:30 PM in New York, 11:30 AM in Chicago
const CHI = "America/Chicago";
const OFF = { retry: false, line: false, lineField: "" };
const ON = { retry: true, line: false, lineField: "" };
const iso = (ms) => new Date(ms).toISOString();

function kv() {
  const m = new Map(), order = [];
  return { m, order, get: async (k) => (m.has(k) ? m.get(k).v : null), put: async (k, v, o = {}) => { m.set(k, { v: String(v), ttl: o.expirationTtl }); order.push(`put ${v}`); },
    delete: async (k) => { m.delete(k); order.push("delete"); }, list: async () => ({ keys: [], list_complete: true }) };
}
const env = (SEEN = kv()) => ({ GHL_TOKEN: "t", GITHUB_TOKEN: "g", GITHUB_REPO: "o/r", GHL_LOCATION_ID: "loc", SEEN });
const booking = (o = {}) => ({ id: "book1", contactId: "c1", calendarId: CALENDARS.call, appointmentStatus: "confirmed", title: "Sam (Sam's Test Garage)", startTime: iso(AT), endTime: iso(AT + 15 * MIN), ...o });
const rang = (after = 5, secs = 4, o = {}) => ({ messageType: "TYPE_CALL", direction: "outbound", source: "app", dateAdded: iso(AT + after * MIN), meta: { call: { duration: secs } }, ...o });
const text = (after, o = {}) => ({ messageType: "TYPE_SMS", direction: "outbound", source: "workflow", dateAdded: iso(AT + after * MIN), body: "words", ...o });

function world({ events = [booking()], slots = [], messages = [rang()], contact = {}, fails = {} } = {}) {
  const asked = [];
  const ghl = async (e, method, path, body) => {
    const where = path.split("?")[0];
    asked.push({ method, path, where, body });
    e.SEEN.order.push(`${method} ${where}`);
    const bad = fails[`${method} ${where}`];
    if (bad) throw new Error(bad);
    if (method !== "GET") return {};
    if (where === "/calendars/events") return { events };
    if (where === "/calendars/blocked-slots") return { events: slots };
    if (where === "/conversations/messages/export") return { messages };
    if (where.startsWith("/contacts/")) return { contact: { id: where.slice(10), firstName: "Sam", timezone: CHI, tags: [], ...contact } };
    throw new Error("GoHighLevel GET unexpected 404");
  };
  return { ghl, asked, writes: () => asked.filter((a) => a.method !== "GET") };
}
const quiet = async (f) => { const l = console.log, said = []; console.log = (...a) => said.push(a.join(" ")); try { await f(); return said.join("\n"); } finally { console.log = l; } };
const tick = (e, w, { on = ON, now = NOW } = {}) => quiet(() => checkMissed(e, now, w.ghl, on));
const kept = (e, id = "book1") => e.SEEN.m.get(MISS_PREFIX + id)?.v;

test("a booking counts when it still stands on the Call back calendar, from 140 to 170 minutes after its hour", () => {
  const ago = (min, o = {}) => booking({ id: `${min}`, startTime: iso(NOW - min * MIN), endTime: iso(NOW - (min - 15) * MIN), ...o });
  assert.deepEqual([FROM_MS, TO_MS], [140 * MIN, 170 * MIN]);
  assert.deepEqual(due([ago(139), ago(169), ago(140), ago(170), ago(-60)], NOW).map((b) => b.id), ["169", "140"], "oldest first");
  assert.deepEqual(due([ago(150, { appointmentStatus: "noshow" }), ago(150, { appointmentStatus: "showed" }), ago(150, { appointmentStatus: "cancelled" }),
    ago(150, { calendarId: CALENDARS.video }), ago(150, { deleted: true }), ago(150, { contactId: "" })], NOW), []);
  assert.deepEqual(due(undefined, NOW), []);
});

test("missed means: he rang, nobody picked up, and nobody has written since", () => {
  const say = (...m) => sinceHour(m, AT);
  assert.equal(say(rang(5, 4)), "");
  assert.equal(say(rang(-3, 6), rang(20, 0), text(-60)), "", "the reminder an hour before is not him writing");
  assert.match(say(), /did not ring/);
  assert.match(say(rang(-30, 4)), /did not ring/, "a call half an hour early is another call");
  assert.match(say(rang(5, 4), rang(60, 240)), /answered/);
  assert.match(say(rang(5, 12)), /answered/, "ten seconds can be a few words");
  assert.match(say(rang(5, 4), text(-90, { direction: "inbound", source: "app" })), /wrote or rang/);
  assert.match(say(rang(5, 4), rang(30, 0, { direction: "inbound" })), /wrote or rang/);
  assert.match(say(rang(5, 4), text(40, { source: "app" })), /typed a text/);
  assert.equal(say(rang(5, 4), text(-100, { source: "app" })), "", "a text he typed before the hour changes nothing");
  assert.equal(say(rang(5, 4), text(-130, { direction: "inbound", source: "app" })), "");
  // "ok" to the text an hour before is a yes to the call, not a message that waits for him; anything else is
  for (const body of ["Ok", "yes", "Sounds good!", "ok thanks", "\u{1F44D}", "Yep, talk then."]) assert.equal(say(rang(5, 4), text(-50, { direction: "inbound", source: "app", body })), "", body);
  for (const body of ["ok but call at 5", "I can't today", "yes?", "who is this"]) assert.match(say(rang(5, 4), text(-50, { direction: "inbound", source: "app", body })), /wrote or rang/, body);
  assert.match(say(rang(5, 4), text(15, { direction: "inbound", source: "app", body: "ok" })), /wrote or rang/, "after the hour every word of theirs counts");
  assert.equal(say(rang(5, 4), { messageType: "TYPE_ACTIVITY_APPOINTMENT", direction: "inbound", dateAdded: iso(AT) }), "", "GoHighLevel's own entries are nobody's words");
});

test("the hours that are taken come from his own calendar: a work block and a day-long entry are free, and no title is kept", () => {
  const s = (title, from, hours, o = {}) => ({ title, startTime: iso(NOW + from * HOUR), endTime: iso(NOW + (from + hours) * HOUR), ...o });
  assert.deepEqual(taken([s("Something private", 1, 1), s("Lumen", 2, 3), s(" lumen ", 2, 3), s("Lumen with somebody", 6, 1), s("A day", 0, 24), s("Gone", 1, 1, { deleted: true })]),
    [{ at: NOW + HOUR, end: NOW + 2 * HOUR }, { at: NOW + 6 * HOUR, end: NOW + 7 * HOUR }]);
  assert.deepEqual(taken(undefined), []);
});

test("a missed booking moves once: the other half of the next day, one request that carries no status, then one note", async () => {
  const e = env(), w = world({ messages: [rang(5, 4), rang(90, 2), text(-60)] });
  await tick(e, w);
  const [move, note, ...rest] = w.writes();
  assert.equal(rest.length, 0);
  assert.equal(`${move.method} ${move.path}`, "PUT /calendars/events/appointments/book1");
  // missed at 11:30 AM their time, so 5 PM their time the next day, 6 PM in New York
  assert.deepEqual(move.body, { calendarId: CALENDARS.call, assignedUserId: BARAA, title: "Sam (Sam's Test Garage)", startTime: "2027-01-06T18:00:00-05:00", endTime: "2027-01-06T18:15:00-05:00",
    toNotify: false, ignoreFreeSlotValidation: true, ignoreDateRange: true });
  assert.equal(`${note.method} ${note.path}`, "POST /contacts/c1/notes");
  assert.equal(note.body.body, "Nobody picked up on Tue 5 Jan, 12:30 PM (2 tries). The call is now Wed 6 Jan, 6:00 PM your time (5:00 PM theirs), and they got the usual booking text. If they miss this one too, mark it No show.");
  assert.equal(kept(e), "moved to Wed 6 Jan, 6:00 PM");
  assert.equal(e.SEEN.m.get(MISS_PREFIX + "book1").ttl, 30 * DAY / 1000);
  const o = e.SEEN.order;
  assert.ok(o.indexOf("put moving") >= 0 && o.indexOf("put moving") < o.indexOf("PUT /calendars/events/appointments/book1"), "the key stands before the move");
});

test("the second miss is his: the same booking never moves again", async () => {
  const e = env();
  await tick(e, world());
  const later = NOW + DAY, w = world({ events: [booking({ startTime: iso(later - 150 * MIN), endTime: iso(later - 135 * MIN) })], messages: [rang(DAY / MIN + 5, 4)] });
  await tick(e, w, { now: later });
  assert.equal(w.writes().length, 0);
  assert.equal(kept(e), "moved to Wed 6 Jan, 6:00 PM", "and the key keeps saying so");
});

test("with the switch off it only looks, and the key says what it would have done", async () => {
  const e = env(), w = world();
  await tick(e, w, { on: OFF });
  assert.equal(w.writes().length, 0);
  assert.equal(kept(e), "would move to Wed 6 Jan, 6:00 PM");
  await tick(e, w, { on: ON, now: NOW + 10 * MIN });
  assert.equal(w.writes().length, 2, "what was only looked at can still move once the switch is on");
});

test("everything a person touched stays as it is, and the key says why", async () => {
  const stays = async (o, why) => {
    const e = env(), w = world(o);
    await tick(e, w);
    assert.equal(w.writes().length, 0, String(why));
    assert.match(kept(e) || "", why);
  };
  await stays({ contact: { tags: ["Paying "] } }, /^left: paying/);
  await stays({ contact: { tags: ["stop-reply"] } }, /^left: stop-reply/);
  await stays({ contact: { timezone: "" } }, /^left: no time zone/);
  await stays({ messages: [] }, /^left: he did not ring/);
  await stays({ messages: [rang(5, 300)] }, /^left: a call was answered/);
  await stays({ messages: [rang(5, 4), text(30, { direction: "inbound", source: "app" })] }, /^left: they wrote or rang/);
  await stays({ events: [booking(), booking({ id: "later", startTime: iso(NOW + 3 * HOUR), endTime: iso(NOW + 4 * HOUR) })] }, /^left: another call is booked/);
  await stays({ events: [booking(), booking({ id: "later", calendarId: CALENDARS.video, startTime: iso(NOW + 9 * DAY), endTime: iso(NOW + 9 * DAY + HOUR) })] }, /^left: another call is booked/);
  // every hour of the next days taken
  await stays({ slots: Array.from({ length: 12 }, (_, i) => ({ title: "Taken", startTime: iso(NOW + i * 11 * HOUR), endTime: iso(NOW + (i + 1) * 11 * HOUR) })) }, /^left: no free hour/);
});

test("a cancelled later booking and somebody else's are no reason to stay", async () => {
  const e = env(), w = world({ events: [booking(), booking({ id: "x", appointmentStatus: "cancelled", startTime: iso(NOW + DAY) }), booking({ id: "y", contactId: "c2", startTime: iso(NOW + DAY), endTime: iso(NOW + DAY + HOUR) })] });
  await tick(e, w);
  assert.equal(w.writes().length, 2);
});

test("the new hour keeps clear of other calls and of his own calendar", async () => {
  const six = instant(NY, "2027-01-06", "18:00");
  const e = env(), w = world({ events: [booking(), booking({ id: "y", contactId: "c2", startTime: iso(six), endTime: iso(six + 15 * MIN) })],
    slots: [{ title: "Dinner", startTime: iso(six + 15 * MIN), endTime: iso(six + 45 * MIN) }, { title: "Lumen", startTime: iso(six), endTime: iso(six + 3 * HOUR) }] });
  await tick(e, w);
  assert.equal(w.writes()[0].body.startTime, "2027-01-06T18:45:00-05:00");
  const q = new URL("https://x" + w.asked.find((a) => a.where === "/calendars/blocked-slots").path).searchParams;
  assert.equal(q.get("userId"), BARAA);
  assert.ok(Number(q.get("endTime")) - NOW >= 4 * DAY);
});

test("a move GoHighLevel refuses is tried again at the next tick; one whose answer was lost is not", async () => {
  const where = "PUT /calendars/events/appointments/book1";
  let e = env();
  let said = await tick(e, world({ fails: { [where]: "GoHighLevel PUT /calendars/events/appointments/book1 422 some words of an answer" } }));
  assert.equal(kept(e), undefined);
  assert.match(said, /422/);
  assert.doesNotMatch(said, /some words/);
  const again = world();
  await tick(e, again, { now: NOW + 10 * MIN });
  assert.equal(again.writes().length, 2);

  e = env();
  await tick(e, world({ fails: { [where]: "network lost" } }));
  assert.equal(kept(e), "moving");
  const after = world();
  await tick(e, after, { now: NOW + 10 * MIN });
  assert.equal(after.writes().length, 0);
});

test("a note that fails does not undo the move, and one person's trouble does not stop the next", async () => {
  const e = env(), w = world({ events: [booking({ id: "bad", contactId: "broken" }), booking({ id: "book1" })], fails: { "GET /contacts/broken": "GoHighLevel GET /contacts/broken 503 words", "POST /contacts/c1/notes": "GoHighLevel POST 500 words" } });
  const said = await tick(e, w);
  assert.equal(kept(e), "moved to Wed 6 Jan, 6:00 PM");
  assert.match(said, /bad .*503/);
});

test("two moves a tick at the most, the rest at the next one", async () => {
  const e = env(), w = world({ events: ["a1", "a2", "a3"].map((id, i) => booking({ id, contactId: "p" + i, startTime: iso(AT + i * MIN), endTime: iso(AT + (15 + i) * MIN) })) });
  await tick(e, w);
  assert.deepEqual(w.asked.filter((a) => a.method === "PUT").map((a) => a.path.split("/").pop()), ["a1", "a2"]);
  const hours = w.asked.filter((a) => a.method === "PUT").map((a) => a.body.startTime);
  assert.notEqual(hours[0], hours[1], "the second one does not land on the first");
  await tick(e, w, { now: NOW + 10 * MIN });
  assert.equal(w.asked.filter((a) => a.method === "PUT").length, 3);
  const e2 = env();
  await tick(e2, w, { on: OFF });
  assert.deepEqual(["a1", "a2", "a3"].map((id) => /^would move/.test(kept(e2, id))), [true, true, true], "only looking has no such limit");
});

test("the line for the text an hour before is not said twice: the move empties it", async () => {
  const e = env(), w = world({ contact: { customFields: [{ id: "lineFieldId", value: "I'll show you the page" }] } });
  await tick(e, w, { on: { retry: true, line: true, lineField: "lineFieldId" } });
  assert.deepEqual(w.writes().map((x) => `${x.method} ${x.path}`), ["PUT /calendars/events/appointments/book1", "PUT /contacts/c1", "POST /contacts/c1/notes"]);
  assert.deepEqual(w.writes()[1].body, { customFields: [{ id: "lineFieldId", field_value: "" }] });
});

test("nothing due: one request, and nothing written anywhere", async () => {
  const e = env(), w = world({ events: [booking({ startTime: iso(NOW + HOUR), endTime: iso(NOW + 2 * HOUR) })] });
  await tick(e, w);
  assert.equal(w.asked.length, 1);
  assert.equal(e.SEEN.m.size, 0);
  const q = new URL("https://x" + w.asked[0].path).searchParams;
  assert.equal(q.get("locationId"), "loc");
  assert.equal(q.get("userId"), BARAA);
  assert.ok(Number(q.get("startTime")) <= NOW - TO_MS);
  assert.ok(Number(q.get("endTime")) >= NOW + 30 * DAY);
});

test("a calendar that cannot be read leaves one key that says so", async () => {
  const e = env();
  const said = await tick(e, world({ fails: { "GET /calendars/events": "GoHighLevel GET /calendars/events?limit=100&x 401 some words" } }));
  assert.match(said, /401/);
  assert.doesNotMatch(said, /some words/);
  assert.deepEqual(e.SEEN.m.get(MISS_PREFIX + "trouble"), { v: "the calendar could not be read (401)", ttl: 3600 }, "gone an hour after the trouble is");
});

test("the tick runs it last, asks the calendar with the calendar's own version, and trouble there stops nothing", async () => {
  const e = env(), f = globalThis.fetch, seen = [];
  e.SEEN.list = async () => ({ keys: [], list_complete: true });
  globalThis.fetch = async (url, o = {}) => {
    seen.push({ url: String(url), version: o.headers?.Version });
    if (String(url).includes("/calendars/")) return new Response("some words of an answer", { status: 500 });
    return Response.json({ messages: [] });
  };
  try {
    const said = await quiet(() => worker.scheduled({ cron: WATCH_CLOCK, scheduledTime: NOW }, e));
    assert.match(seen.at(-1).url, /\/calendars\/events\?/);
    assert.equal(seen.at(-1).version, "2021-04-15");
    assert.equal(seen.find((s) => s.url.includes("/conversations/")).version, "2021-07-28");
    assert.doesNotMatch(said, /some words of an answer/);
  } finally { globalThis.fetch = f; }
});

test("the log holds booking ids and outcomes, no names, numbers or words", () => {
  const src = fs.readFileSync(new URL("../worker/src/missed.js", import.meta.url), "utf8");
  for (const line of src.split("\n").filter((l) => l.includes("console.log"))) assert.doesNotMatch(line, /companyName|firstName|phone|title|body\b|e\.message/);
});
