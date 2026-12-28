// Notes after a sales call (Baraa, 2026-12-27: "The notes and the three-at-once dialer"). One call in, three lines out:
// what to start the next call with, what they told Baraa, what stopped them.
//   node scripts/call-notes.mjs <GoHighLevel message id> [outDir]
// Started by the Worker's clock (worker/src/calls.js) through .github/workflows/call-notes.yml, one run per call.
//   1. reads the call and the contact; a paying client or someone who said stop is left alone
//   2. turns the recording into text on this machine (scripts/transcribe-call.mjs): free, and the sound goes nowhere
//   3. asks Claude once (scripts/call-prompt.mjs), and once more if the answer breaks a rule (worker/src/call-rules.js)
//   4. writes a note on the contact and the three contact fields that the 10 minute alert shows
//   5. puts the business and the same three lines on this person's next call on the calendar, unless somebody wrote there
//   6. compares the hour they agreed on with the calendar. With the switch off (worker/src/call-switch.js) the note says
//      what it found; with it on, the call is booked or put right, and the line for the hour-before text is saved
// The log of a run is public. It shows outcomes, sizes and status codes, never a name, a number or a word of the call.
// With an outDir nothing is written to GoHighLevel: what would have been written goes into outDir, for a test. The
// workflow seals that folder (scripts/seal.mjs) before it leaves the machine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SCHEMA, SYSTEM, PROMPT, brief } from "./call-prompt.mjs";
import { SWITCH } from "../worker/src/call-switch.js";
import { ALERT_FIELDS, BARAA, CALENDARS, validZone, nextCall, bookingPlan, wordProblems, clean, cleanLine, entryChange, entryIsSeen, entryTitle, fieldLines, fieldText, noteTitle, noteText, nextLine, stamp } from "../worker/src/call-rules.js";

export const LOCATION = "bPeNoF2IkR5JPolb6ofW";
const MODEL = "claude-sonnet-5-6";
const MIN = 60000, HOUR = 60 * MIN;
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- GoHighLevel

// An error names the door and the status, never the answer's text: the log is public.
export function ghlFrom(token, fetcher = fetch) {
  return async (method, where, body) => {
    const r = await fetcher("https://services.leadconnectorhq.com" + where, {
      method,
      headers: { Authorization: `Bearer ${token}`, Version: where.startsWith("/contacts") ? "2021-07-28" : "2021-04-15", "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const t = await r.text();
    if (!r.ok) throw Object.assign(new Error(`GoHighLevel ${method} ${where.split("?")[0].replace(/\/[A-Za-z0-9]{15,}/g, "/ID")} ${r.status}`), { status: r.status });
    return t ? JSON.parse(t) : {};
  };
}

export const leaveAlone = (tags) => {
  const have = (tags || []).map((t) => String(t).trim().toLowerCase());
  return ["stop-reply", "paying"].find((t) => have.includes(t)) || "";
};

export function readCall(answer) {
  const m = answer.message || answer;
  return { id: m.id, contactId: m.contactId, start: Date.parse(m.dateAdded), seconds: Number(m.meta?.call?.duration) || 0,
    outbound: m.direction !== "inbound", ok: m.messageType === "TYPE_CALL" && m.locationId === LOCATION && Boolean(m.contactId) && Number.isFinite(Date.parse(m.dateAdded)) };
}

// Bookings split into this person's (a call back or a Google Meet, video) and everyone else's. Cancelled and missed ones
// do not count. made: when the booking was last made or moved.
export function splitBookings(events, contactId) {
  const mine = [], calls = [];
  for (const e of events || []) {
    if (e.deleted || /cancel|noshow|invalid/i.test(e.appointmentStatus || "")) continue;
    const b = { id: e.id, at: Date.parse(e.startTime), end: Date.parse(e.endTime), made: Math.max(Date.parse(e.dateAdded) || 0, Date.parse(e.rescheduledAt) || 0), video: e.calendarId === CALENDARS.video, title: e.title || "", description: e.description || "" };
    if (e.contactId === contactId && Object.values(CALENDARS).includes(e.calendarId)) mine.push(b); else calls.push(b);
  }
  return { mine, calls };
}

// ---------------------------------------------------------------- Claude

// One request, and one more when the answer breaks a rule. ask(messages) resolves with the answer or null.
export async function askNotes({ told, transcript, start, end, zone, ask }) {
  const first = [PROMPT, told];
  const faults = (a) => {
    const wrong = wordProblems(a, transcript);
    if (a.kind === "talk" && a.next_call?.agreed && a.next_call.agreed !== "none") {
      const why = nextCall(a.next_call, { start, end, zone, transcript }).why || "";
      if (/quote|no date|no hour/.test(why)) wrong.push(`next_call: ${why}. Read that part of the call again: the day, the hour and the quote have to fit together`);
    }
    return wrong;
  };
  const a = await ask(first);
  if (!a) return null;
  const wrong = faults(a);
  if (!wrong.length) return { ...a, sentBack: 0, left: 0 };
  const again = await ask([...first, `Your earlier answer is below. It breaks these rules:\n${wrong.map((w) => `- ${w}`).join("\n")}\n\nReturn the whole answer again with only those things fixed.\n\n<earlier_answer>\n${JSON.stringify(a)}\n</earlier_answer>`]);
  const best = again || a;
  return { ...best, sentBack: wrong.length, left: faults(best).length };
}

// Claude through its command line, with no tools (as in ask.mjs). The GoHighLevel key is not in its surroundings.
function once(messages) {
  return (loginEnv) => new Promise((resolve) => {
    const env = { ...loginEnv };
    delete env.GHL_TOKEN;
    const args = ["-p", "--model", process.env.CALL_NOTES_MODEL || MODEL, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      "--tools", "", "--max-turns", "5", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
      "--system-prompt", SYSTEM, "--json-schema", JSON.stringify(SCHEMA)];
    const t0 = Date.now();
    const kid = spawn(process.env.CLAUDE_BIN || "claude", args, { stdio: ["pipe", "pipe", "pipe"], env });
    let out = "", err = "", timedOut = false;
    const timer = setTimeout(() => { timedOut = true; kid.kill("SIGKILL"); }, 240000);
    const end = (r) => { clearTimeout(timer); resolve({ timedOut, secs: Math.round((Date.now() - t0) / 1000), ...r }); };
    kid.on("error", (e) => end({ result: null, limited: false, err: String(e.code || e.name) }));
    kid.stdin.on("error", () => {});
    kid.stdout.on("data", (d) => (out += d));
    kid.stderr.on("data", (d) => (err += d));
    kid.on("close", () => {
      const said = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const result = said.find((m) => m.type === "result") || null;
      const limited = said.some((m) => m.type === "rate_limit_event" && m.rate_limit_info?.status === "rejected")
        || (!result?.structured_output && /rate.?limit|usage limit|hit your limit|429/i.test(`${err} ${result?.result || ""}`));
      end({ result, limited, err: limited ? "limit" : result?.subtype || "no answer" });
    });
    kid.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: messages.join("\n\n") }] } }) + "\n");
  });
}
async function askThrough(messages) {
  const { askClaude } = await import("./claude-login.mjs");
  const r = await askClaude(once(messages), () => console.log("Claude is at a limit; one more try"));
  const a = r.result && !r.result.is_error ? r.result.structured_output : null;
  console.log(`Claude: ${a ? "answered" : `no answer (${r.err})`} in ${r.secs}s, ${r.result?.num_turns ?? 0} turns, ${r.login} login, ${Object.keys(r.result?.modelUsage || {}).join(" ") || "no model"}`);
  return a || null;
}

// ---------------------------------------------------------------- one call

// Everything for one call. read(id) gives the transcript or null; ask(messages) gives Claude's answer or null.
// Resolves with { outcome, record }. dry: nothing is written, and the calendar is read as it stands now.
export async function notesFor(id, { ghl, read, ask, now = Date.now(), dry = false, on = SWITCH, log = console.log }) {
  const call = readCall(await ghl("GET", `/conversations/messages/${id}`));
  if (!call.ok) return { outcome: "not a call in this account" };
  const contact = (await ghl("GET", `/contacts/${call.contactId}`)).contact || {};
  const alone = leaveAlone(contact.tags);
  if (alone && !dry) return { outcome: `left alone, ${alone}` };
  const title = noteTitle(call.start, call.seconds).replace(/ \(\d+ min\)$/, "");
  const notes = ((await ghl("GET", `/contacts/${call.contactId}/notes`)).notes || []).map((n) => ({ at: Date.parse(n.dateAdded) || 0, text: String(n.body || "").replace(/<[^>]+>/g, " ") }));
  if (!dry && notes.some((n) => n.text.includes(title))) return { outcome: "already written" };

  const transcript = await read(id);
  if (!transcript) throw new Error("no transcript");
  const zone = validZone(contact.timezone), end = call.start + call.seconds * 1000;
  const before = notes.filter((n) => /^\s*Call notes, /.test(n.text) && !n.text.includes(title)).sort((a, b) => b.at - a.at)[0];
  const told = brief({ company: contact.companyName, first: contact.firstName, zone, ...call, earlier: before && !dry ? clean(before.text) : "", transcript });
  const a = await askNotes({ told, transcript, start: call.start, end, zone, ask });
  if (!a) throw new Error("no answer from Claude");
  log(`answer: ${a.kind}, ${a.sentBack} things sent back, ${a.left} left`);

  const said = a.kind === "talk" ? nextCall(a.next_call, { start: call.start, end, zone, transcript }) : { at: null, why: "no talk" };
  let plan = { act: "none", why: said.why }, coming, moving;
  if (a.kind === "talk") {
    const q = new URLSearchParams({ locationId: LOCATION, userId: BARAA, startTime: String((dry ? call.start : now) - 12 * HOUR), endTime: String((said.at || said.maybe || now) + 14 * 24 * HOUR) });
    const { mine, calls } = splitBookings((await ghl("GET", `/calendars/events?${q}`)).events, call.contactId);
    coming = mine.filter((b) => b.at > (dry ? end : now)).sort((x, y) => x.at - y.at)[0];
    if (a.next_call?.agreed && a.next_call.agreed !== "none") plan = bookingPlan({ said, mine, calls, zone, start: call.start, now: dry ? end : now });
    if (plan.act === "move") moving = mine.find((b) => b.id === plan.id);
  }
  log(`next call: ${said.at ? "an hour was agreed" : said.why}; calendar: ${plan.act}${plan.why && plan.why !== said.why ? `, ${plan.why}` : ""}`);
  const at = { start: call.start, seconds: call.seconds };
  if (dry) return { outcome: "test, nothing written", record: { id, company: contact.companyName, first: contact.firstName, zone, start: new Date(call.start).toISOString(), seconds: call.seconds,
    answer: a, said: { ...said, at: said.at && new Date(said.at).toISOString() }, plan: { ...plan, at: plan.at && new Date(plan.at).toISOString(), from: plan.from && new Date(plan.from).toISOString() },
    fields: fieldLines(a), entry: coming ? entryChange(coming, contact, a) : null, line: cleanLine(a.line), note: noteText(a, { ...at, next: nextLine({ said, plan, zone }) }), transcript } };

  if (a.no_recording) {
    await ghl("POST", `/contacts/${call.contactId}/notes`, { body: `${title}: they said they don't want to be recorded, so nothing from this call was kept.` });
    return { outcome: "asked not to be recorded, nothing kept" };
  }
  if (a.kind !== "talk") return { outcome: `${a.kind.replace("_", " ")}, nothing to write` };

  let booked = false;
  if (on.bookings && (plan.act === "book" || plan.act === "move")) {
    // A booking that moves stays what it is, a phone call of 15 minutes or a Google Meet of 10.
    const video = moving ? moving.video : Boolean(plan.video);
    const when = { calendarId: video ? CALENDARS.video : CALENDARS.call, startTime: stamp(plan.at), endTime: stamp(plan.at + (video ? 10 : 15) * MIN), assignedUserId: BARAA, ignoreFreeSlotValidation: true, ignoreDateRange: true };
    // GoHighLevel's own reminders text the hour, as they do for a booking made by hand. A move texts it by itself, seconds
    // later, with toNotify false too (seen on five moves in December 2026). A Google Meet gets its link from GoHighLevel and
    // keeps it when it moves; only a booking less than half a minute old gets a new one. The text carries the right link
    // either way (tried on eight test bookings, 28 Dec 2026).
    try {
      if (plan.act === "book") await ghl("POST", "/calendars/events/appointments", { locationId: LOCATION, contactId: call.contactId, title: entryTitle(contact) || (video ? "Google Meet" : "Call back"), ...(entryIsSeen(contact) ? {} : { description: fieldText(a) }), appointmentStatus: "confirmed", toNotify: true, ...when });
      else await ghl("PUT", `/calendars/events/appointments/${plan.id}`, { ...entryChange(moving, contact, a), toNotify: false, ...when });
      booked = true;
    } catch (e) {
      // Refused, so nothing changed: the notes still go out, with the hour that was agreed. After a rate limit or a lost
      // answer the whole run goes again later, and it reads the calendar first.
      if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) throw e;
      log(`booking: refused, ${e.message}`);
    }
  }
  const lines = fieldLines(a);
  const customFields = Object.values(ALERT_FIELDS).map((field, i) => ({ id: field, field_value: lines[i] }));
  if (on.line && on.lineField) customFields.push({ id: on.lineField, field_value: cleanLine(a.line) });
  await ghl("PUT", `/contacts/${call.contactId}`, { customFields });
  // The line stands only in the text before a phone call: the one before a Google Meet has the link instead.
  const meet = booked ? (moving ? moving.video : plan.video) : coming?.video;
  await ghl("POST", `/contacts/${call.contactId}/notes`, { body: noteText(a, { ...at, next: nextLine({ said, plan, zone, done: booked }), line: on.line && on.lineField && !meet ? cleanLine(a.line) : "" }) });
  // Last, because the note above says this call is done. Without an hour or a status in it no reminder starts again (tried on
  // a test booking, 27 Dec 2026). A Google Meet is left alone: his alert before the call has the notes, and a change in the
  // seconds after he booked it would swap the link that the person was just sent.
  const entry = !booked && coming && !coming.video && entryChange(coming, contact, a);
  if (entry) {
    try { await ghl("PUT", `/calendars/events/appointments/${coming.id}`, { ...entry, toNotify: false }); log("calendar entry: written"); }
    catch (e) { log(`calendar entry: ${/^GoHighLevel /.test(e.message) ? e.message : e.name}`); }
  }
  return { outcome: `written${booked ? `, call ${plan.act === "book" ? "booked" : "moved"}` : ""}` };
}

// The transcript, from a second process that has no Claude login. null when it cannot be had.
function transcribe(id) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.CLAUDE_CODE_OAUTH_TOKEN;
  try {
    const r = spawnSync(process.execPath, [path.join(HERE, "transcribe-call.mjs"), id, dir], { env, stdio: ["ignore", "inherit", "inherit"] });
    return r.status === 0 ? fs.readFileSync(path.join(dir, "transcript.txt"), "utf8") : null;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function main() {
  const [id, outDir] = process.argv.slice(2);
  if (!/^[A-Za-z0-9]{8,40}$/.test(id || "")) { console.error("usage: node call-notes.mjs <GoHighLevel message id> [outDir]"); process.exit(2); }
  const token = String(process.env.GHL_TOKEN || "").replace(/\s+/g, "");
  if (!token) throw new Error("GHL_TOKEN not set");
  const { outcome, record } = await notesFor(id, { ghl: ghlFrom(token), read: transcribe, ask: askThrough, dry: Boolean(outDir) });
  if (record) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(record, null, 1));
  }
  console.log(`outcome: ${outcome}`);
}
// a TypeError can carry a piece of the data it tripped on, so only its name is shown
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) await main().catch((e) => { console.error(`FAIL: ${/^(GoHighLevel|no |GHL_TOKEN)/.test(e.message) ? e.message : e.name}`); process.exit(1); });
