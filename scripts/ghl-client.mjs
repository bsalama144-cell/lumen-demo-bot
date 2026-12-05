// The three GoHighLevel signals of a client site build (spec section 11). Usage:
//   node ghl-client.mjs draft <contactId> <url> <noteFile>  tags off, writes Draft Link, reads it back, closes old tasks, note, then tag draft-ready
//   node ghl-client.mjs live <contactId> <url> [extra]      closes old tasks, note with the live address and what is still by hand, then tag site-live
//   node ghl-client.mjs failed <contactId> <reason>         note with the reason, then tag site-failed
// A tag is taken off before it is added, so GoHighLevel's "tag added" trigger fires on a second run too.
// Nothing GoHighLevel answers is ever printed: an error carries fixed words and the HTTP status only.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { fail } from "./lib.mjs";
import { TAGS, GHL_LOCATION, DRAFT_LINK_FIELD_NAME, DRAFT_LINK_FIELD_ID, DRAFT_RE, BY_HAND } from "./client-config.mjs";

const ID_RE = /^[A-Za-z0-9]{6,40}$/;
const fieldValue = (f) => (f && typeof f === "object" ? f.value ?? f.field_value ?? f.fieldValue : undefined);
// His GoHighLevel workflows open these tasks; nothing closed them, so a pass left them on his list (Tint Pros, 23 Nov 2026)
const OLD_TASK_RE = /^(?:Client site failed:|Draft ready:)/;

// Marks complete his open "Client site failed:" and "Draft ready:" tasks on this contact. Never deletes and never throws:
// a passing build stays a pass, and what could not be closed is returned as a line for the note.
async function closeOldTasks(id, call) {
  let list;
  try { list = await call("GET", `/contacts/${id}/tasks`); }
  catch (e) { return { closed: 0, warn: `Old "Client site failed" and "Draft ready" tasks were not closed: GoHighLevel would not list this contact's tasks (${e.status ?? "no answer"}). Close them by hand.` }; }
  const open = (Array.isArray(list && list.tasks) ? list.tasks : [])
    .filter((t) => t && !t.completed && OLD_TASK_RE.test(String(t.title ?? "")) && (t.contactId == null || t.contactId === id));
  const missed = [];
  for (const t of open) {
    if (!ID_RE.test(String(t.id ?? ""))) { missed.push("a task id not in the id shape"); continue; }
    try { await call("PUT", `/contacts/${id}/tasks/${t.id}/completed`, { completed: true }); }
    catch (e) { missed.push(`GoHighLevel answered ${e.status ?? "no answer"}`); }
  }
  const closed = open.length - missed.length;
  if (!missed.length) return { closed, warn: "" };
  return { closed, warn: `${missed.length} of ${open.length} old "Client site failed" or "Draft ready" tasks were not closed (${[...new Set(missed)].join(", ")}). Close them by hand.` };
}

async function draftFieldId(url, call, known) {
  if (known) return known;
  let list;
  try { list = await call("GET", `/locations/${GHL_LOCATION}/customFields?model=contact`); }
  catch (e) {
    throw new Error(`The draft is up at ${url} but GoHighLevel would not list the contact fields (${e.status ?? "no answer"}). Put the Draft Link field's id in scripts/client-config.mjs, then add tag build-client.`);
  }
  const found = (Array.isArray(list && list.customFields) ? list.customFields : []).find((f) => f && f.name === DRAFT_LINK_FIELD_NAME && f.id);
  if (!found) throw new Error(`The draft is up at ${url} but GoHighLevel has no contact field named Draft Link. Make the field, then add tag build-client.`);
  return found.id;
}

// opts.fieldId: the Draft Link field's id. Left out, it is the one in client-config.mjs. An empty string means look it up by name.
export async function signal(cmd, args, call, opts = {}) {
  const id = String(args[0] || "");
  if (!ID_RE.test(id)) throw new Error("the contact id is not 6 to 40 letters and digits");
  const tags = (method, list) => call(method, `/contacts/${id}/tags`, { tags: list });
  const note = (body) => call("POST", `/contacts/${id}/notes`, { body });

  if (cmd === "draft") {
    const [, url, noteText] = args;
    if (!DRAFT_RE.test(String(url || ""))) throw new Error("the draft link is not in the draft link shape");
    await tags("DELETE", [TAGS.draftReady, TAGS.failed, TAGS.build, TAGS.goLive]);
    const fieldId = await draftFieldId(url, call, opts.fieldId ?? DRAFT_LINK_FIELD_ID);
    await call("PUT", `/contacts/${id}`, { customFields: [{ id: fieldId, field_value: url }] });
    const c = await call("GET", `/contacts/${id}`);
    const fields = Array.isArray(c && c.contact && c.contact.customFields) ? c.contact.customFields : [];
    if (!fields.some((f) => fieldValue(f) === url)) throw new Error(`The draft is up at ${url} but the Draft Link field did not read back, so tag draft-ready was not added.`);
    const old = await closeOldTasks(id, call);
    await note("Client site draft: " + url + "\n" + (noteText || "") + (old.warn ? "\n" + old.warn : ""));
    await tags("POST", [TAGS.draftReady]);
    return `Draft Link written and read back, ${old.closed} old tasks closed${old.warn ? " (some not, see the note)" : ""}, note added, tag draft-ready added`;
  }
  if (cmd === "live") {
    const [, url, extra] = args;
    const old = await closeOldTasks(id, call);
    await note("Client site is live: " + url + "\n" + BY_HAND + (extra ? "\n" + extra : "") + (old.warn ? "\n" + old.warn : ""));
    await tags("DELETE", [TAGS.live, TAGS.goLive, TAGS.failed]);
    await tags("POST", [TAGS.live]);
    return `${old.closed} old tasks closed${old.warn ? " (some not, see the note)" : ""}, live note added, tag site-live added`;
  }
  if (cmd === "failed") {
    const [, reason] = args;
    await note("Client site build failed: " + reason);
    await tags("DELETE", [TAGS.failed, TAGS.build, TAGS.goLive]);
    await tags("POST", [TAGS.failed]);
    return "failure note added, tag site-failed added";
  }
  throw new Error("usage: ghl-client.mjs draft <contactId> <url> <noteFile> | live <contactId> <url> [extra] | failed <contactId> <reason>");
}

// Copied from scripts/ghl.mjs (call), except a non 2xx answer throws an Error with .status and no response text, and a
// call that takes over 30 seconds stops with its own sentence.
export function makeCall(token, fetchFn = fetch) {
  const H = { Authorization: `Bearer ${token}`, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" };
  const timedOut = (e) => e && (e.name === "TimeoutError" || e.name === "AbortError");
  return async (method, path, body) => {
    const where = `${method} ${path.split("?")[0].replace(/\/contacts\/[^/]+/, "/contacts/ID")}`;
    const late = () => new Error(`GoHighLevel did not answer within 30 seconds (${where})`);
    let r, t;
    try { r = await fetchFn("https://services.leadconnectorhq.com" + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) }); }
    catch (e) { throw timedOut(e) ? late() : new Error(`GoHighLevel could not be reached (${where})`); }
    if (!r.ok) throw Object.assign(new Error(`GoHighLevel answered ${r.status} (${where})`), { status: r.status });
    try { t = await r.text(); } catch (e) { throw timedOut(e) ? late() : new Error(`GoHighLevel answered ${r.status} with an unreadable body (${where})`); }
    if (!t) return {};
    try { return JSON.parse(t); } catch { throw new Error(`GoHighLevel answered ${r.status} with unreadable JSON (${where})`); }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  const T = (process.env.GHL_TOKEN || "").replace(/\s+/g, "");
  if (!T) fail("GHL_TOKEN not set");
  const call = makeCall(T);
  let args = rest;
  if (cmd === "draft") {
    const [id, url, noteFile] = rest;
    if (!noteFile) fail("usage: ghl-client.mjs draft <contactId> <url> <noteFile>");
    let text;
    try { text = fs.readFileSync(noteFile, "utf8").trim(); } catch { fail(`no draft note at ${noteFile}`); }
    args = [id, url, text];
  }
  try { console.log(await signal(cmd, args, call)); }
  catch (e) { fail(String((e && e.message) || e)); }
}
