// The clock behind the call notes (Baraa, 2026-12-27). Every 10 minutes it looks for sales calls that just ended and
// starts one run on GitHub for each (event "call-notes", .github/workflows/call-notes.yml). The run turns the recording
// into text and writes the notes (scripts/call-notes.mjs). The only thing that leaves this Worker is the message id.
//
// A call counts when it was answered, took 30 seconds or more, in either direction, and ended between 3 minutes and 3
// hours ago (the recording needs a moment). A paying client and someone who said stop are left alone, and what the last
// sales call said comes out of their alert: the next call with a client is about the work, not the sale.
//
// Every call gets one key, call:<message id>, whose metadata says where it stands:
//   sent    a run was started. look: when to look at it. n: how many starts so far
//   done    the run was green
//   skip    a client, or stop-reply
//   failed  four starts and still no green run: one note on the contact says that there are no notes for that call
// GitHub can refuse or lose a run (18 Dec 2026, watch.js), so a start counts only once its run is green.
//
// The log shows ids, outcomes and status codes only. A free Worker may make 50 requests and use 10 ms of computing per
// tick, so a tick starts at most MOST_STARTS runs and leaves the rest to the next one.
import { ALERT_FIELDS, NY, saidAt } from "./call-rules.js";
import { SWITCH } from "./call-switch.js";

const MIN = 60 * 1000;
export const CALL_PREFIX = "call:";
export const WINDOW_MS = 3 * 60 * MIN;
export const MIN_SECONDS = 30;
export const MOST_STARTS = 10;
export const LOOKS = [30 * MIN, 60 * MIN, 120 * MIN, 120 * MIN]; // how long after each start its run is looked at
const SETTLE_MS = 3 * MIN;
const LONGEST_MS = 90 * MIN;
const KEEP_SECONDS = 3 * 24 * 3600;
const LEAVE_ALONE = ["paying", "stop-reply"];

// The calls of an export that are ready for notes, oldest first: [{ id, contactId, start, end }]
export function ended(messages, now) {
  return (messages || []).map((m) => {
    const seconds = Number(m.meta?.call?.duration) || 0, start = Date.parse(m.dateAdded);
    return { id: m.id, contactId: m.contactId, start, end: start + seconds * 1000, seconds, ok: m.messageType === "TYPE_CALL" && m.status === "completed" };
  }).filter((c) => c.ok && c.id && c.contactId && c.seconds >= MIN_SECONDS && c.end <= now - SETTLE_MS && c.end >= now - WINDOW_MS)
    .sort((a, b) => a.end - b.end);
}

// The status in an error of ours ("GoHighLevel GET /contacts/ID 503 ..."), never a number from the address or the answer.
export const code = (e) => (String((e && e.message) || e).match(/^(?:GoHighLevel [A-Z]+(?: \/\S*)?|GitHub runs) ([1-5]\d\d)\b/) || [])[1] || "no answer";
const put = (env, id, metadata) => env.SEEN.put(CALL_PREFIX + id, metadata.s, { expirationTtl: KEEP_SECONDS, metadata });

async function startRun(env, id, fetcher) {
  const r = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "lumen-demo-hook", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ event_type: "call-notes", client_payload: { message_id: id } }),
  });
  if (r.status !== 204) console.log(`calls: GitHub refused a start, ${r.status}`);
  return r.status === 204;
}
// One start and its key. A refused start is looked at again at the next tick, the later ones after their usual wait.
async function start(env, c, n, now, fetcher) {
  const taken = await startRun(env, c.id, fetcher);
  await put(env, c.id, { s: "sent", look: now + (taken || n > 1 ? LOOKS[n - 1] : 5 * MIN), n, c: c.contactId, t: c.start });
  return taken;
}

// GitHub's own list of the runs: message id -> "green", "at work" or "failed", the newest run of each call.
async function runsSince(env, since, fetcher) {
  const r = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/call-notes.yml/runs?per_page=50&created=${encodeURIComponent(">=" + new Date(since).toISOString().slice(0, 19) + "Z")}`, {
    headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "lumen-demo-hook", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (!r.ok) throw new Error(`GitHub runs ${r.status}`);
  const out = new Map();
  for (const x of (await r.json()).workflow_runs || []) {
    const id = (String(x.display_title || "").match(/^call notes (\S+)$/) || [])[1];
    if (id && !out.has(id)) out.set(id, x.status !== "completed" ? "at work" : x.conclusion === "success" ? "green" : "failed");
  }
  return out;
}

export async function checkCalls(env, now, ghl, fetcher = (...a) => fetch(...a), on = SWITCH) {
  const known = new Map();
  let cursor;
  do {
    const page = await env.SEEN.list({ prefix: CALL_PREFIX, cursor });
    for (const k of page.keys) known.set(k.name.slice(CALL_PREFIX.length), k.metadata || {});
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  let room = MOST_STARTS;

  // the runs already started whose time to look has come
  const due = [...known].filter(([, m]) => m.s === "sent" && m.look <= now);
  if (due.length) {
    let runs = null;
    try { runs = await runsSince(env, Math.min(...due.map(([, m]) => m.look)) - LOOKS[3] - 60 * MIN, fetcher); }
    catch (e) { console.log(`calls: GitHub's list of runs could not be read (${code(e)}), ${due.length} left for the next tick`); }
    for (const [id, m] of runs ? due : []) {
      const run = runs.get(id) || "missing";
      if (run === "green") { await put(env, id, { ...m, s: "done" }); console.log(`calls: ${id} done`); continue; }
      if (run === "at work") { await put(env, id, { ...m, look: now + 30 * MIN }); continue; }
      if (m.n >= LOOKS.length) {
        try {
          await ghl(env, "POST", `/contacts/${m.c}/notes`, { body: `No call notes for ${saidAt(m.t, NY)}: the recording could not be turned into notes, ${m.n} tries.` });
          await put(env, id, { ...m, s: "failed" });
          console.log(`calls: ${id} given up after ${m.n} starts, last run ${run}`);
        } catch (e) { console.log(`calls: ${id} could not be reported (${code(e)}), left for the next tick`); }
        continue;
      }
      if (room <= 0) continue;
      room--;
      await start(env, { id, contactId: m.c, start: m.t }, m.n + 1, now, fetcher);
      console.log(`calls: ${id} started again, start ${m.n + 1}, last run ${run}`);
    }
  }

  // the calls that ended since
  const q = new URLSearchParams({ locationId: env.GHL_LOCATION_ID, channel: "Call", limit: "300", sortBy: "createdAt", sortOrder: "desc", startDate: new Date(now - WINDOW_MS - LONGEST_MS).toISOString() });
  let list;
  try { list = ended((await ghl(env, "GET", `/conversations/messages/export?${q}`)).messages, now).filter((c) => !known.has(c.id)); }
  catch (e) { console.log(`calls: the calls could not be read (${code(e)})`); return; }
  for (const c of list) {
    if (room <= 0) break;
    try {
      const who = (await ghl(env, "GET", `/contacts/${c.contactId}`)).contact || {};
      const tags = (who.tags || []).map((t) => String(t).trim().toLowerCase());
      if (LEAVE_ALONE.some((t) => tags.includes(t))) {
        const ours = [...Object.values(ALERT_FIELDS), ...(on.lineField ? [on.lineField] : [])];
        if ((who.customFields || []).some((f) => ours.includes(f.id) && f.value)) {
          await ghl(env, "PUT", `/contacts/${c.contactId}`, { customFields: ours.map((id) => ({ id, field_value: "" })) });
        }
        await put(env, c.id, { s: "skip" });
        continue;
      }
      room--;
      if (await start(env, c, 1, now, fetcher)) console.log(`calls: ${c.id} started`);
    } catch (e) { console.log(`calls: ${c.id} left for the next tick (${code(e)})`); }
  }
}
