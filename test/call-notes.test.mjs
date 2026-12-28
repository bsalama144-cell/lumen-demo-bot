// One call, from GoHighLevel's record to the note on the contact (scripts/call-notes.mjs), with a made-up business, a
// made-up call and no network: who is left alone, what is written, what waits for the switch, what goes back to Claude.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LOCATION, ghlFrom, leaveAlone, notesFor, splitBookings } from "../scripts/call-notes.mjs";
import { PROMPT, SCHEMA, SYSTEM, brief } from "../scripts/call-prompt.mjs";
import { SWITCH } from "../worker/src/call-switch.js";
import { ALERT_FIELDS, BARAA, CALENDARS, stamp } from "../worker/src/call-rules.js";

const MIN = 60000, ID = "AbCdEfGhIjKlMnOpQrSt", WHO = "contactcontact000001";
const START = Date.UTC(2027, 0, 5, 20, 0, 0); // Tue 5 Jan 2027, 3:00 PM in New York, 12:00 PM in Los Angeles
const NOW = START + 20 * MIN;
const OFF = { bookings: false, retry: false, line: false, lineField: "" };
const ON = { bookings: true, retry: true, line: true, lineField: "lineFieldId" };

const TALK = `[00:00] Hello?
[00:02] Hey, it's Bara, I sent you the website for the shop.
[00:09] Yeah I saw it. It looks good but I already pay a guy and he never calls me back.
[00:20] Got it. When can I call you to go over it?
[00:24] Call me tomorrow at two, I'll be at the shop.
[00:28] Tomorrow at two works. Talk then.`;
const ANSWER = { kind: "talk", no_recording: false, told_you: 'They saw the site and like it. They already pay someone who "never calls me back".', stopped: "They already pay someone for a site.",
  start_with: "The site they saw, then who answers when they call for a change.",
  next_call: { quote: "Call me tomorrow at two", agreed: "hour", date: "2027-01-06", time: "14:00", zone: "unsaid", sure: true }, line: "I'll show you how quick a change to your site gets done" };

function world({ tags = [], notes = [], events = [], message = {}, contact = {} } = {}) {
  const writes = [], reads = [];
  const ghl = async (method, where, body) => {
    if (method !== "GET") { writes.push({ method, where, body }); return {}; }
    reads.push(where);
    if (where === `/conversations/messages/${ID}`) return { message: { id: ID, contactId: WHO, locationId: LOCATION, messageType: "TYPE_CALL", status: "completed", direction: "outbound", dateAdded: new Date(START).toISOString(), meta: { call: { duration: 300, status: "completed" } }, ...message } };
    if (where === `/contacts/${WHO}`) return { contact: { id: WHO, firstName: "Sam", companyName: "Sam's Test Garage", state: "CA", timezone: "America/Los_Angeles", tags, ...contact } };
    if (where === `/contacts/${WHO}/notes`) return { notes };
    if (where.startsWith("/calendars/events?")) return { events };
    throw new Error("GoHighLevel GET unexpected 404");
  };
  return { ghl, writes, reads };
}
const go = (w, { answers = [ANSWER], transcript = TALK, on = OFF, dry = false } = {}) => {
  const asked = [], log = [];
  let read = 0;
  return notesFor(ID, { ghl: w.ghl, now: NOW, dry, on, log: (l) => log.push(l), read: async () => { read++; return transcript; }, ask: async (m) => { asked.push(m); return answers[asked.length - 1] ?? null; } })
    .then((r) => ({ ...r, asked, log, transcribed: read }));
};

test("a talk leaves one line in each of the three alert fields and one note, and nothing else is touched while the switch is off", async () => {
  const w = world();
  const r = await go(w);
  assert.equal(r.outcome, "written");
  assert.deepEqual(w.writes.map((x) => `${x.method} ${x.where}`), [`PUT /contacts/${WHO}`, `POST /contacts/${WHO}/notes`]);
  assert.deepEqual(w.writes[0].body, { customFields: [
    { id: ALERT_FIELDS.start_with, field_value: "Start with: The site they saw, then who answers when they call for a change." },
    { id: ALERT_FIELDS.told_you, field_value: 'Told you: They saw the site and like it. They already pay someone who "never calls me back".' },
    { id: ALERT_FIELDS.stopped, field_value: "Stopped it: They already pay someone for a site." }] });
  assert.match(w.writes[1].body.body, /^Call notes, Tue 5 Jan, 3:00 PM \(5 min\)\nTold you: /);
  assert.match(w.writes[1].body.body, /Next call: They said Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\)\. Nothing is booked\.$/);
  assert.equal(r.asked.length, 1);
});

test("a talk with nothing in the way empties that line, so the alert never shows one from an older call", async () => {
  const w = world();
  await go(w, { answers: [{ ...ANSWER, stopped: "" }] });
  assert.deepEqual(w.writes[0].body.customFields[2], { id: ALERT_FIELDS.stopped, field_value: "" });
});

test("the switch in the code is what Baraa said yes to on 27 Dec 2026, and the line has a field of its own", () => {
  assert.deepEqual(SWITCH, { bookings: true, retry: true, line: true, lineField: "qGK4imR3IUg3RTPAIbrz" });
  assert.ok(!Object.values(ALERT_FIELDS).includes(SWITCH.lineField), "the line would overwrite one of the three lines in the alert");
});

test("with the switch on, the agreed hour is booked in their own time zone and the line for the text is saved", async () => {
  const w = world();
  const r = await go(w, { on: ON });
  assert.equal(r.outcome, "written, call booked");
  const b = w.writes[0];
  assert.equal(`${b.method} ${b.where}`, "POST /calendars/events/appointments");
  assert.equal(b.body.startTime, "2027-01-06T17:00:00-05:00");
  assert.equal(b.body.endTime, "2027-01-06T17:15:00-05:00");
  assert.equal(b.body.calendarId, CALENDARS.call);
  assert.equal(b.body.assignedUserId, BARAA);
  assert.equal(b.body.title, "Sam (Sam's Test Garage)");
  assert.equal(b.body.toNotify, true);
  assert.equal(b.body.description, w.writes[1].body.customFields.slice(0, 3).map((f) => f.field_value).join("\n"), "the booking holds the same three lines");
  assert.deepEqual(w.writes[1].body.customFields[3], { id: "lineFieldId", field_value: "I'll show you how quick a change to your site gets done" });
  assert.match(w.writes[2].body.body, /Booked\.\nIn their text an hour before: I'll show you how quick a change to your site gets done\.$/);
  const none = world();
  await go(none, { answers: [{ ...ANSWER, line: "" }], on: ON });
  assert.deepEqual(none.writes[1].body.customFields[3], { id: "lineFieldId", field_value: "" }, "no sentence empties the one from an older call");
  assert.match(none.writes[2].body.body, /Booked\.$/);
});

test("a booking GoHighLevel refuses costs the booking, never the notes; anything else goes again with the next run", async () => {
  const refuse = (w, status) => { const quiet = w.ghl; w.ghl = async (method, where, body) => {
    if (method === "POST" && where === "/calendars/events/appointments") throw Object.assign(new Error(`GoHighLevel POST /calendars/events/appointments ${status}`), { status });
    return quiet(method, where, body); }; return w; };
  const w = refuse(world(), 401);
  const r = await go(w, { on: ON });
  assert.equal(r.outcome, "written");
  assert.deepEqual(w.writes.map((x) => `${x.method} ${x.where}`), [`PUT /contacts/${WHO}`, `POST /contacts/${WHO}/notes`]);
  assert.match(w.writes[1].body.body, /Next call: They said Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\)\. Nothing is booked\./);
  assert.ok(r.log.some((l) => /booking: refused, GoHighLevel POST \/calendars\/events\/appointments 401/.test(l)), "the log says why");
  // a timeout can hide a booking that was made, and a rate limit passes: the next run reads the calendar first
  for (const status of [429, 503, undefined]) {
    const x = refuse(world(), status);
    await assert.rejects(go(x, { on: ON }));
    assert.equal(x.writes.length, 0, "no note yet, or the next run would think this call is done");
  }
});

test("an hour typed in the wrong time zone right after the call is moved, only with the switch on", async () => {
  const typed = { id: "booking1", contactId: WHO, calendarId: CALENDARS.call, appointmentStatus: "confirmed", startTime: "2027-01-06T14:00:00-05:00", endTime: "2027-01-06T14:15:00-05:00", dateAdded: new Date(START + 6 * MIN).toISOString() };
  const off = world({ events: [typed] });
  await go(off);
  assert.equal(off.writes.length, 3);
  assert.match(off.writes[1].body.body, /The booking says Wed 6 Jan, 2:00 PM your time \(11:00 AM theirs\)\.$/);
  assert.equal(off.writes[2].body.startTime, undefined, "it is not moved");
  const on = world({ events: [typed] });
  assert.equal((await go(on, { on: ON })).outcome, "written, call moved");
  assert.equal(on.writes[0].method + " " + on.writes[0].where, "PUT /calendars/events/appointments/booking1");
  assert.equal(on.writes[0].body.startTime, "2027-01-06T17:00:00-05:00");
  assert.equal(on.writes[0].body.calendarId, CALENDARS.call, "it stays on its calendar");
  assert.equal(on.writes[0].body.toNotify, false, "the reminders text the new hour by themselves");
  assert.equal(on.writes[0].body.appointmentStatus, undefined);
  assert.equal(on.writes.length, 3, "the move carries the notes, so the entry is not written twice");
});

const MEET = { id: "booking1", contactId: WHO, calendarId: CALENDARS.video, appointmentStatus: "confirmed", title: "Sam ", startTime: "2027-01-06T14:00:00-05:00", endTime: "2027-01-06T14:10:00-05:00", dateAdded: new Date(START + 6 * MIN).toISOString() };
const TALK_MEET = TALK.replace("Tomorrow at two works. Talk then.", "Tomorrow at two works. I'll send you the Google Meet link.");
const ANSWER_MEET = { ...ANSWER, next_call: { ...ANSWER.next_call, how: "video" } };

test("a Google Meet typed in the wrong time zone is moved on its own calendar, once", async () => {
  const w = world({ events: [MEET] });
  const r = await go(w, { on: ON, transcript: TALK_MEET, answers: [ANSWER_MEET] });
  assert.equal(r.outcome, "written, call moved");
  assert.deepEqual(w.writes.map((x) => `${x.method} ${x.where}`), ["PUT /calendars/events/appointments/booking1", `PUT /contacts/${WHO}`, `POST /contacts/${WHO}/notes`]);
  const [move, , note] = w.writes.map((x) => x.body);
  assert.equal(move.calendarId, CALENDARS.video);
  assert.equal(move.startTime, "2027-01-06T17:00:00-05:00");
  assert.equal(move.endTime, "2027-01-06T17:10:00-05:00", "ten minutes, like every Meet");
  assert.equal(move.toNotify, false);
  assert.equal(move.address, undefined, "the link stays GoHighLevel's own");
  assert.match(note.body, /on Google Meet\. The booking was at Wed 6 Jan, 2:00 PM your time \(11:00 AM theirs\), so it was moved\.$/);
});

test("the one booking that is wrong is moved, not the next one on the calendar", async () => {
  const older = { ...MEET, id: "older", calendarId: CALENDARS.call, title: "Sam: setup call", startTime: "2027-01-06T11:00:00-05:00", endTime: "2027-01-06T11:15:00-05:00", dateAdded: new Date(START - 48 * 60 * MIN).toISOString() };
  const w = world({ events: [older, { ...MEET, calendarId: CALENDARS.call }] });
  await go(w, { on: ON });
  assert.equal(w.writes[0].where, "/calendars/events/appointments/booking1");
  assert.equal(w.writes[0].body.title, "Sam (Sam's Test Garage)", "its own title, not the older one's");
  assert.equal(w.writes[0].body.endTime, "2027-01-06T17:15:00-05:00");
  assert.equal(w.writes.length, 3);
});

test("a client, someone who said stop, and a call already written are left alone before anything is transcribed", async () => {
  for (const [w, outcome] of [[world({ tags: ["Paying"] }), "left alone, paying"], [world({ tags: ["stop-reply"] }), "left alone, stop-reply"],
    [world({ notes: [{ body: "<p>Call notes, Tue 5 Jan, 3:00 PM (5 min)</p>", dateAdded: new Date(NOW).toISOString() }] }), "already written"],
    [world({ message: { messageType: "TYPE_SMS" } }), "not a call in this account"], [world({ message: { locationId: "other" } }), "not a call in this account"]]) {
    const r = await go(w);
    assert.equal(r.outcome, outcome);
    assert.equal(r.transcribed, 0);
    assert.equal(w.writes.length, 0);
  }
});

test("a voicemail writes nothing, so the notes from the last talk stay in the alert", async () => {
  const w = world();
  const r = await go(w, { answers: [{ kind: "voicemail", no_recording: false, told_you: "", stopped: "", start_with: "", line: "", next_call: { quote: "", agreed: "none", date: "", time: "", zone: "unsaid", sure: false } }] });
  assert.equal(r.outcome, "voicemail, nothing to write");
  assert.equal(w.writes.length, 0);
});

test("someone who does not want to be recorded: one line saying so, and nothing they said", async () => {
  const w = world();
  const r = await go(w, { answers: [{ ...ANSWER, no_recording: true }], on: ON });
  assert.equal(r.outcome, "asked not to be recorded, nothing kept");
  assert.equal(w.writes.length, 1);
  assert.equal(w.writes[0].body.body, "Call notes, Tue 5 Jan, 3:00 PM: they said they don't want to be recorded, so nothing from this call was kept.");
});

test("an answer that breaks a rule goes back once, with the reasons and without a second chance after that", async () => {
  const bad = { ...ANSWER, told_you: 'They said "we love it so much".', next_call: { ...ANSWER.next_call, time: "15:00" } };
  let w = world();
  let r = await go(w, { answers: [bad, ANSWER] });
  assert.equal(r.asked.length, 2);
  assert.match(r.asked[1][2], /told_you quotes words that are not in the call/);
  assert.match(r.asked[1][2], /next_call: the hour does not match the quote/);
  assert.match(w.writes[0].body.customFields[1].field_value, /never calls me back/);
  w = world();
  r = await go(w, { answers: [bad, bad] });
  assert.equal(r.asked.length, 2);
  assert.equal(r.outcome, "written");
  assert.doesNotMatch(w.writes[1].body.body, /Next call/, "an hour that does not fit the words is not passed on");
});

test("the notes from the call before go to Claude, the booking on the calendar does not", async () => {
  const w = world({ notes: [{ body: "Call notes, Mon 4 Jan, 3:00 PM (9 min)\nTold you: They have two trucks.", dateAdded: "2027-01-04T20:30:00Z" }, { body: "Demo sent", dateAdded: "2027-01-05T10:00:00Z" }] });
  const r = await go(w);
  assert.match(r.asked[0][1], /They have two trucks/);
  assert.doesNotMatch(r.asked[0][1], /Demo sent|booked for/);
});

test("a test writes nothing and hands back what it would have written", async () => {
  const w = world({ tags: ["paying"], events: [BOOKED] });
  const r = await go(w, { dry: true, on: ON });
  assert.equal(w.writes.length, 0);
  assert.deepEqual(r.record.entry, { title: "Sam (Sam's Test Garage)", description: LINES });
  assert.equal(r.record.said.at, "2027-01-06T22:00:00.000Z");
  assert.deepEqual(r.record.fields.map((l) => l.split(":")[0]), ["Start with", "Told you", "Stopped it"]);
});

test("an hour that was not clear is told next to the booking, and nothing is booked", async () => {
  const at = "2027-01-06T17:00:00-05:00", booked = { id: "b1", contactId: WHO, calendarId: CALENDARS.call, appointmentStatus: "confirmed", startTime: at, endTime: "2027-01-06T17:15:00-05:00", dateAdded: new Date(START + 6 * MIN).toISOString() };
  const w = world({ events: [booked] });
  const r = await go(w, { on: ON, answers: [{ ...ANSWER, next_call: { ...ANSWER.next_call, sure: false } }] });
  assert.equal(r.outcome, "written");
  assert.deepEqual(w.writes.map((x) => x.method), ["PUT", "POST", "PUT"], "the fields, the note and the notes on the entry");
  assert.deepEqual(Object.keys(w.writes[2].body).sort(), ["description", "title", "toNotify"], "no booking and no move");
  assert.match(w.writes[1].body.body, /Next call: Maybe Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\), but it was not clear on the call\. The booking says Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\)\.\nIn their text /);
});

test("an hour that was not clear is put right when he typed that same clock time after the call", async () => {
  const w = world({ events: [{ ...MEET, calendarId: CALENDARS.call }] });
  const r = await go(w, { on: ON, answers: [{ ...ANSWER, next_call: { ...ANSWER.next_call, sure: false } }] });
  assert.equal(r.outcome, "written, call moved");
  assert.equal(w.writes[0].body.startTime, "2027-01-06T17:00:00-05:00");
  assert.match(w.writes[2].body.body, /Next call: It sounded like Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\)\. The booking was at Wed 6 Jan, 2:00 PM your time \(11:00 AM theirs\), so it was moved\.\n/);
  assert.ok(r.log.includes("next call: not sure; calendar: move, typed in the wrong time zone"), r.log.join("\n"));
});

test("a Google Meet they agreed on and nobody booked is booked in the video calendar, never as a phone call", async () => {
  let w = world();
  let r = await go(w, { on: ON, transcript: TALK_MEET, answers: [ANSWER_MEET] });
  assert.equal(r.outcome, "written, call booked");
  assert.equal(`${w.writes[0].method} ${w.writes[0].where}`, "POST /calendars/events/appointments");
  const b = w.writes[0].body;
  assert.equal(b.calendarId, CALENDARS.video);
  assert.deepEqual([b.startTime, b.endTime], ["2027-01-06T17:00:00-05:00", "2027-01-06T17:10:00-05:00"]);
  assert.equal(b.toNotify, true);
  assert.match(w.writes[2].body.body, /Next call: They said Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\), on Google Meet\. Booked\.$/, "no word of a line: the text before a Meet has the link instead");
  assert.equal(w.writes[1].body.customFields[3].field_value, ANSWER.line, "it waits on the contact for their next phone call");
  // the switch off: only told
  w = world();
  r = await go(w, { transcript: TALK_MEET, answers: [ANSWER_MEET] });
  assert.equal(r.outcome, "written");
  assert.match(w.writes[1].body.body, /on Google Meet\. Nothing is booked: book the Meet\.$/);
  // no video call in the words: nothing is booked, and the note says it was not clear
  w = world();
  r = await go(w, { on: ON, answers: [ANSWER_MEET] });
  assert.equal(r.outcome, "written");
  assert.match(w.writes[1].body.body, /Next call: Maybe Wed 6 Jan, 5:00 PM your time \(2:00 PM theirs\), but it was not clear on the call\. Nothing is booked\.\n/);
});

const BOOKED = { id: "booking1", contactId: WHO, calendarId: CALENDARS.call, appointmentStatus: "confirmed", title: "Sam ", startTime: "2027-01-06T17:00:00-05:00", endTime: "2027-01-06T17:15:00-05:00", dateAdded: new Date(START + 6 * MIN).toISOString() };
const LINES = `Start with: The site they saw, then who answers when they call for a change.
Told you: They saw the site and like it. They already pay someone who "never calls me back".
Stopped it: They already pay someone for a site.`;

test("the booking on the calendar says who it is and holds the three lines, and that change is a quiet one", async () => {
  const w = world({ events: [BOOKED, { ...BOOKED, id: "later", startTime: "2027-01-08T17:00:00-05:00", endTime: "2027-01-08T17:15:00-05:00" }, { ...BOOKED, id: "past", startTime: "2027-01-05T15:00:00-05:00", endTime: "2027-01-05T15:15:00-05:00" }] });
  const r = await go(w);
  assert.equal(r.outcome, "written");
  assert.equal(w.writes.length, 3);
  assert.equal(`${w.writes[2].method} ${w.writes[2].where}`, "PUT /calendars/events/appointments/booking1", "the next one, once");
  assert.deepEqual(w.writes[2].body, { title: "Sam (Sam's Test Garage)", description: LINES, toNotify: false }, "no hour and no status, so no reminder starts again");
});

test("a booking with a title or words somebody wrote keeps them; the lines of an older call are replaced", async () => {
  const change = async (extra) => (await (async () => { const w = world({ events: [{ ...BOOKED, ...extra }] }); await go(w); return w; })()).writes[2]?.body;
  assert.deepEqual(await change({ title: "Sam: setup call", description: "Bring the payment link." }), undefined);
  assert.deepEqual(await change({ title: "Sam: setup call" }), { description: LINES, toNotify: false });
  assert.deepEqual(await change({ description: "Start with: the price.\nBaraa: call the shop line" }), { title: "Sam (Sam's Test Garage)", toNotify: false });
  assert.deepEqual(await change({ title: "Sam (Sam's Test Garage)", description: "Start with: The price.\nTold you: They have two trucks." }), { description: LINES, toNotify: false });
  assert.deepEqual(await change({ title: "Sam (Sam's Test Garage)", description: LINES }), undefined, "nothing to change");
});

test("Google invites an address on file to the entry, so then the notes stay off it, also on one made here", async () => {
  let w = world({ events: [BOOKED], contact: { email: "sam@example.com" } });
  await go(w);
  assert.equal(w.writes.length, 2);
  w = world({ contact: { additionalEmails: [{ email: "sam@example.com" }] } });
  await go(w, { on: ON });
  assert.equal(w.writes[0].where, "/calendars/events/appointments");
  assert.equal(w.writes[0].body.description, undefined);
  assert.equal(w.writes[0].body.title, "Sam (Sam's Test Garage)");
});

test("a Google Meet that stays where it is, is left alone: a change right after it was booked swaps the link the person was just sent", async () => {
  const w = world({ events: [{ ...BOOKED, calendarId: CALENDARS.video }] });
  await go(w, { on: ON });
  assert.equal(w.writes.length, 2);
  assert.doesNotMatch(w.writes[1].body.body, /In their text/);
});

test("an entry that can't be changed does not undo a call that is written down", async () => {
  const w = world({ events: [BOOKED] }), quiet = w.ghl;
  w.ghl = async (method, where, body) => { if (method === "PUT" && where.startsWith("/calendars/")) throw Object.assign(new Error("GoHighLevel PUT /calendars/events/appointments/ID 422"), { status: 422 }); return quiet(method, where, body); };
  const r = await go(w);
  assert.equal(r.outcome, "written");
  assert.match(r.log.join("\n"), /calendar entry: GoHighLevel PUT \/calendars\/events\/appointments\/ID 422/);
});

test("the log never holds a name or a word of the call", async () => {
  const r = await go(world());
  assert.doesNotMatch(r.log.join("\n"), /Sam|Garage|two trucks|calls me back|tomorrow/i);
  const token = ghlFrom("t", async () => new Response("Sam's Test Garage said no", { status: 422 }));
  await assert.rejects(token("GET", `/contacts/${WHO}/notes?x=1`), (e) => e.message === "GoHighLevel GET /contacts/ID/notes 422");
});

test("times carry New York's offset, winter and summer", () => {
  assert.equal(stamp(Date.UTC(2027, 0, 6, 22, 0)), "2027-01-06T17:00:00-05:00");
  assert.equal(stamp(Date.UTC(2027, 6, 6, 21, 30)), "2027-07-06T17:30:00-04:00");
});

test("bookings: this person's, everyone else's, and none that were cancelled or missed", () => {
  const e = (id, contactId, extra = {}) => ({ id, contactId, calendarId: CALENDARS.call, appointmentStatus: "confirmed", startTime: "2027-01-06T14:00:00-05:00", endTime: "2027-01-06T14:15:00-05:00", dateAdded: "2027-01-05T20:00:00Z", ...extra });
  const { mine, calls } = splitBookings([e("a", WHO), e("b", "x"), e("c", WHO, { appointmentStatus: "cancelled" }), e("d", WHO, { appointmentStatus: "noshow" }), e("e", WHO, { calendarId: "other" }), e("f", "y", { deleted: true })], WHO);
  assert.deepEqual([mine.map((b) => b.id), calls.map((b) => b.id)], [["a"], ["b", "e"]]);
  assert.equal(leaveAlone(["Demo-Ready", " PAYING "]), "paying");
});

test("the run itself: no tools, the schema, no GoHighLevel key near Claude, and a quiet failure", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cn-"));
  const script = fileURLToPath(new URL("../scripts/call-notes.mjs", import.meta.url));
  const bad = spawnSync(process.execPath, [script, "../etc"], { encoding: "utf8" });
  assert.equal(bad.status, 2);
  const none = spawnSync(process.execPath, [script, ID], { encoding: "utf8", env: { ...process.env, GHL_TOKEN: "" } });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /FAIL: GHL_TOKEN not set/);
  const src = fs.readFileSync(script, "utf8");
  assert.match(src, /delete env\.GHL_TOKEN/);
  assert.match(src, /"--tools", ""/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the prompt and the schema agree, and hold no long dash", () => {
  for (const k of SCHEMA.required) if (k !== "no_recording") assert.match(PROMPT, new RegExp(`(^|\\n)(- )?${k}\\b|${k} to true`), k);
  assert.match(PROMPT, /no_recording to true/);
  assert.doesNotMatch(PROMPT + SYSTEM + JSON.stringify(SCHEMA), /[—–]/);
  assert.deepEqual(SCHEMA.properties.next_call.properties.zone.enum, ["theirs", "new_york", "other", "unsaid"]);
  assert.deepEqual(SCHEMA.properties.next_call.properties.how.enum, ["phone", "video"]);
  for (const k of SCHEMA.properties.next_call.required) assert.match(PROMPT, new RegExp(`\\n- ${k}\\b`), k);
  const told = brief({ company: "Sam's Test Garage", first: "", zone: "America/Los_Angeles", start: START, seconds: 300, outbound: true, earlier: "", transcript: TALK });
  assert.match(told, /First name: not on file\nTheir time zone: America\/Los_Angeles\n/);
  assert.doesNotMatch(told, /State:/, "a state on file can be wrong, and the zone is what the hours need");
  assert.match(told, /It began Tue 5 Jan, 12:00 PM their time, Tue 5 Jan, 3:00 PM in New York and took 5 min 0 s/);
  assert.match(told, /2027-01-06 Wednesday \(tomorrow\)/);
});
