// One try of the calendar writes with the real key, on a made-up contact without a phone or an email: nobody can get a
// text from it. It books through call-notes.mjs, then lets the second try (worker/src/missed.js) move that booking with
// the clock set two and a half hours after it. The guard below refuses any write that is not the made-up contact's own.
// This file comes out of the repository again after the try.
import { notesFor, ghlFrom, LOCATION } from "./call-notes.mjs";
import { checkMissed } from "../worker/src/missed.js";

const WHO = "NhuWXFOlETpvweNwrTQF", ID = "trythecalendar0000000", MIN = 60000;
const ON = { bookings: true, retry: true, line: true, lineField: "qGK4imR3IUg3RTPAIbrz" };
const real = ghlFrom(String(process.env.GHL_TOKEN || "").replace(/\s+/g, ""));
const now = Date.now(), start = now - 20 * MIN, mine = new Set();
let missedAt = 0;

const allowed = (method, where, body) => [`/contacts/${WHO}`, `/contacts/${WHO}/notes`].includes(where)
  || (method === "POST" && where === "/calendars/events/appointments" && body.contactId === WHO)
  || (method === "PUT" && where.startsWith("/calendars/events/appointments/") && mine.has(where.split("/").pop()));
const ghl = async (method, where, body) => {
  if (where === `/conversations/messages/${ID}`) return { message: { id: ID, contactId: WHO, locationId: LOCATION, messageType: "TYPE_CALL", direction: "outbound", dateAdded: new Date(start).toISOString(), meta: { call: { duration: 300, status: "completed" } } } };
  if (where.startsWith("/conversations/messages/export?")) return { messages: [{ messageType: "TYPE_CALL", direction: "outbound", dateAdded: new Date(missedAt + MIN).toISOString(), meta: { call: { duration: 0 } } }] };
  if (method !== "GET" && !allowed(method, where, body)) throw new Error("not the made-up contact's own");
  const what = `${method} ${where.split("?")[0].replace(/\/[A-Za-z0-9]{15,}/g, "/ID")}`;
  try {
    // toNotify only decides whether his phone shows "booked": off, because this is a try
    const out = await real(method, where, body && "toNotify" in body ? { ...body, toNotify: false } : body);
    console.log(`${what} ok${method === "GET" && out.events ? `, ${out.events.length} entries` : ""}`);
    if (method === "POST" && where.endsWith("/appointments")) mine.add(out.id || out.appointment?.id || out.event?.id);
    return out;
  } catch (e) { console.log(`${what} ${e.status || e.name}`); throw e; }
};

const answer = { kind: "talk", no_recording: false, told_you: "Made-up contact.", stopped: "Nothing.", start_with: "This is a try, not a call.",
  next_call: { quote: "Call me Thursday at noon", agreed: "hour", date: "2026-12-31", time: "12:00", zone: "unsaid", sure: true }, line: "I'll show you how quick a change to your site gets done" };
const r = await notesFor(ID, { ghl, on: ON, now, read: async () => "[00:01] Call me Thursday at noon.\n[00:03] Thursday at noon works.", ask: async () => answer });
console.log(`notes: ${r.outcome}, ${mine.size} booking made`);

const q = new URLSearchParams({ locationId: LOCATION, userId: "ML6IiS5GL474vtA0Z3Vt", startTime: String(now), endTime: String(now + 7 * 24 * 60 * MIN) });
const b = (await ghl("GET", `/calendars/events?${q}`)).events.find((e) => mine.has(e.id));
missedAt = Date.parse(b.startTime);
console.log(`booked for ${new Date(missedAt).toISOString()}, ${b.appointmentStatus}`);
const kv = new Map();
const env = { GHL_LOCATION_ID: LOCATION, SEEN: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } } };
await checkMissed(env, missedAt + 150 * MIN, (_, ...a) => ghl(...a), ON);
console.log([...kv.values()].join(" | "));
