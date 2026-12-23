// The ship job (design 7.4 steps 5 to 10) and the small who job in front of it. No model runs here. This file holds the
// GoHighLevel key and the Cloudflare key, so it trusts nothing the write job hands over: a post is taken apart and put
// together again from the parts a post has, each checked for kind and size, before it is stored.
// Usage: node blog/run-ship.mjs <step> ...
//   who <outFile>              who gets a post in this run, and the run's answers, written as key=value lines
//   take <dataDir> <incoming>  the write job's files into the data folder: this week's post, or the one draft
//   render <dataDir> <dist>    every client's pages, built again from data, checked, and the Worker's host list
//   before <outFile>           the version of the Worker that is live now, written as prev=<id>, so a failed proof can go
//                              back to exactly it. A live version that cannot be read stops the deploy.
//   key <file>                 the preview key, as a secrets file for the deploy (the key itself is never printed)
//   prove <dataDir>            after the deploy: every live home page, then each new post, asked from outside. With
//                              BLOG_DEPLOY not "success" (the deploy command stopped): the home pages only, no week moves.
//   rolled <yes|no>            notes whether taking the Worker back worked
//   signal <dataDir>           the client is told (live), or Baraa gets the sample (preview)
//   fail <dataDir>             what went wrong, raised in GoHighLevel, once
// Environment: BLOG_MODE dry | preview | live, BLOG_DOMAINS (comma list from the who step), BLOG_ADOPT, BLOG_SIGNAL
// client | baraa | none, BLOG_LAST_RUN, BLOG_NOTES (a folder the steps of one run share), BLOG_SHOTS (a folder for the
// browser check's pictures), BLOG_RESULTS (the jobs' results as JSON), BLOG_EVENT and BLOG_CRON (what started the run),
// BLOG_DEPLOY (how the deploy step ended, for the proof),
// BLOG_CLIENTS (another client list, for tests), GHL_TOKEN, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
// Exit: 0 fine, 1 stopped, 2 wrong usage, 3 the Worker must be taken back to its last version.
// The notes folder: run.txt and urgent.txt (the whole run), <domain>.txt (one client), built.json (what render built),
// proven.json (the drafts proven on the preview). Nothing GoHighLevel answers and no key is ever printed.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";
import { TAGS, CRONS, LATER, PATTERNS, FIELD_IDS, BARAA_CONTACT, PREVIEW_ORIGIN, WORKER, HOLD_TAG, readClients } from "./config.mjs";
import { weekOf, dayOf, isDomain, fileOf, readJson, writeJson, readWeek, writeWeek, listWeeks, makeWeek, advance, livePosts } from "./state.mjs";
import { readSite } from "./site.mjs";
import { shellFrom, buildSite, pageProblems } from "./render.mjs";
import { shapeProblems } from "./check-shape.mjs";
import { proveProblems } from "./prove.mjs";
import { readContact, hasBlogTag, signalPosted, signalFailed } from "./ghl-blog.mjs";
import { oneLine } from "./text.mjs";
import { PASS_HEADER } from "../blog-worker/src/logic.js";
import { makeCall } from "../scripts/ghl-client.mjs";

const MODES = ["dry", "preview", "live"];
const SIGNALS = ["client", "baraa", "none"];
const MAX_FILE = 512 * 1024;   // a handed-over file larger than this is not read
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s ?? "").trim().toLowerCase();
const msgOf = (e) => oneLine(String((e && e.message) || e), 400);
// GoHighLevel's own words are never repeated: its status, or this job's fixed sentence.
const whyNot = (e) => (e && e.status ? `GoHighLevel answered ${e.status}` : msgOf(e));
const clientOf = (clients, name) => { const d = norm(name); return isDomain(d) ? (clients || []).find((c) => c && c.domain === d) || null : null; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Several notes as one line: "first. Second. Third", with no full stop at the end.
const joinNotes = (parts) => parts.map((p, i) => { const t = String(p).replace(/[.\s]+$/, ""); return i ? cap(t) : t; }).join(". ");

function addNote(notesDir, name, text) {
  const line = oneLine(text, 600);
  if (!notesDir || !line) return;
  fs.mkdirSync(notesDir, { recursive: true });
  fs.appendFileSync(path.join(notesDir, `${name}.txt`), `${line}\n`);
}
function notesOf(notesDir, name) {
  try { return fs.readFileSync(path.join(notesDir, `${name}.txt`), "utf8").split("\n").map((l) => l.trim()).filter(Boolean); } catch { return []; }
}

// ---------- the preview key ----------

// The private preview is opened with this key. It is made from the Cloudflare token, so it needs no secret of its own,
// and the token cannot be worked back from it.
export function previewKey(token) {
  const t = String(token || "").trim();
  if (t.length < 20) throw new Error("the Cloudflare token is not set, so the preview key cannot be made");
  return crypto.createHash("sha256").update(`${t}|lumen-blog-preview`).digest("hex").slice(0, 32);
}

// ---------- a post, taken apart and put together again ----------

const PATTERN_IDS = PATTERNS.map((p) => p.id);
const str = (v, max) => (typeof v === "string" && v.trim() !== "" && v.length <= max ? v : null);
const each = (v, min, max, one) => {
  if (!Array.isArray(v) || v.length < min || v.length > max) return null;
  const out = v.map(one);
  return out.some((x) => x === null) ? null : out;
};
const whole = (o) => (Object.values(o).some((x) => x === null) ? null : o);
const part = (v, make) => (v && typeof v === "object" && !Array.isArray(v) ? whole(make(v)) : null);
const slugOk = (v) => typeof v === "string" && v.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
const pathOk = (v) => typeof v === "string" && v.length <= 200 && /^\/(?:[A-Za-z0-9._~-]+\/?)*$/.test(v) && !v.split("/").some((seg) => seg === "." || seg === "..");

// Only what a post holds, each part of the right kind and size. Null when it does not fit.
export function cleanPost(post) {
  return part(post, (p) => ({
    keyword: str(p.keyword, 200),
    pattern: PATTERN_IDS.includes(p.pattern) ? p.pattern : null,
    title: str(p.title, 200),
    h1: str(p.h1, 200),
    slug: slugOk(p.slug) ? p.slug : null,
    description: str(p.description, 400),
    lead: str(p.lead, 1500),
    service_url: pathOk(p.service_url) ? p.service_url : null,
    service_line: str(p.service_line, 300),
    sections: each(p.sections, 1, 12, (s) => part(s, (x) => ({ h2: str(x.h2, 200), paragraphs: each(x.paragraphs, 1, 8, (t) => str(t, 4000)), list: each(x.list, 0, 12, (t) => str(t, 600)), list_style: x.list_style === "steps" ? "steps" : "ticks" }))),
    closing: part(p.closing, (x) => ({ h2: str(x.h2, 200), paragraphs: each(x.paragraphs, 1, 6, (t) => str(t, 4000)) })),
    faq: each(p.faq, 1, 8, (f) => part(f, (x) => ({ q: str(x.q, 300), a: str(x.a, 2000) }))),
    caption_facebook: str(p.caption_facebook, 2500),
    caption_instagram: str(p.caption_instagram, 2500),
  }));
}

function cleanPool(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (typeof obj.pulledAt !== "string" || obj.pulledAt.length > 40) return null;
  const count = (n) => Number.isInteger(n) && n >= 0 && n <= 10000;
  if (!count(obj.refills) || !(obj.focusRefills === undefined || count(obj.focusRefills))) return null;
  if (!Array.isArray(obj.candidates) || obj.candidates.length > 5000) return null;
  const candidates = obj.candidates
    .filter((c) => c && typeof c.text === "string" && c.text.trim() && c.text.length <= 300 && (c.kind === "question" || c.kind === "related"))
    .map((c) => ({ text: c.text, kind: c.kind }));
  return { pulledAt: obj.pulledAt, refills: obj.refills, ...(obj.focusRefills === undefined ? {} : { focusRefills: obj.focusRefills }), candidates };
}

// ---------- who ----------

function flag(v, name) {
  if (v === true || v === false) return v;
  const s = norm(v);
  if (s === "" || s === "false" || s === "0") return false;
  if (s === "true" || s === "1") return true;
  throw new Error(`${name} must be true or false`);
}

// A start on the clock comes from GitHub's own schedule, or on time from Cloudflare's: the hook Worker
// (worker/src/blog-clock.js) sends the event blog-weekly with the start's line, because GitHub's schedule can start hours
// late. Both may start the same day: a later start does only what is still missing.
const CLOCK = ["schedule", "repository_dispatch"];

// A start on the clock is the day's last unless it is one of Monday's earlier ones: Tuesday to Friday has one a day.
// GitHub hands the job the cron line that fired: should it ever word that line another way, every run counts as the last,
// so a reason is never held for a run that is not coming. A run started by hand or by the trigger file has no later run.
export const lastOf = (event, cron) => !CLOCK.includes(event) || !CRONS.slice(0, -1).includes(String(cron ?? "").trim());

// event is GitHub's name for what started the run. A scheduled run is live for every tagged client. A run by hand takes
// its answers from the form (inputs), and a run asked for by a pushed blog/trigger.json takes them from that file.
export async function who({ event, cron = "", inputs = {}, trigger = null, clients = [], call = null }) {
  let ask, last = true;
  // Only the hook Worker sends this event. A line that is not one of the blog's starts is a fault, never a live run for everyone.
  if (event === "repository_dispatch" && ![...CRONS, LATER].includes(String(cron ?? "").trim())) throw new Error("a start from Cloudflare's clock must name one of the blog's starts");
  if (CLOCK.includes(event)) { ask = { client: "all", mode: "live", signal: "client" }; last = lastOf(event, cron); }
  else if (event === "push") {
    if (!trigger || typeof trigger !== "object" || Array.isArray(trigger)) throw new Error("the trigger file (blog/trigger.json) could not be read");
    ask = trigger;
  } else if (event === "workflow_dispatch") ask = inputs || {};
  else throw new Error("the run was started in a way the blog job does not know");

  const mode = norm(ask.mode) || "dry";
  if (!MODES.includes(mode)) throw new Error("the mode must be dry, preview or live");
  const signal = norm(ask.signal) || "none";
  if (!SIGNALS.includes(signal)) throw new Error("the signal must be client, baraa or none");
  if (signal === "client" && mode !== "live") throw new Error("only a live run tells the client");
  if (signal === "baraa" && mode !== "preview") throw new Error("only a preview run sends Baraa the sample");
  const rewrite = flag(ask.rewrite, "rewrite"), adopt = flag(ask.adopt, "adopt");
  if (adopt && mode !== "live") throw new Error("only a live run takes the draft as the week's post");

  const name = norm(ask.client) || "all";
  const lines = [];
  let domains = [];
  if (name !== "all") {
    if (!isDomain(name)) throw new Error("the client must be all or a domain on the client list");
    if (!clients.some((c) => c && c.domain === name)) throw new Error(`${name} is not on the client list`);
    domains = [name];
  } else if (clients.length) {
    if (!call) throw new Error("the GoHighLevel key is not set, so nobody's blog tag can be read");
    let read = 0;
    for (const c of clients) {
      // A client with no GoHighLevel contact (Joe Towing: Baraa texts him from his own phone) has no tag to read:
      // being on the list is what puts him in the run.
      if (c && c.contactId === null) { domains.push(c.domain); continue; }
      let contact = null;
      try { contact = await readContact(c.contactId, call); }
      catch (e) { lines.push(`${c.domain}: his contact could not be read (${whyNot(e)}), so he is left out of this run`); continue; }
      if (!contact) { lines.push(`${c.domain}: his contact could not be read (GoHighLevel gave no contact), so he is left out of this run`); continue; }
      read++;
      if (hasBlogTag(contact)) domains.push(c.domain);
      else lines.push(`${c.domain}: no ${TAGS.weekly} tag on his contact, so he is not part of this run`);
    }
    if (!read) throw new Error("no client's contact could be read, so nobody can be picked for this run");
  }
  return { domains, mode, rewrite, adopt, signal, last, lines };
}

// ---------- the version that is live before a deploy ----------

const VERSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Read from Cloudflare before every deploy, so a failed proof goes back to exactly what was serving: the first
// deployment in Cloudflare's list is the one serving now. "The version uploaded before" is not good enough, because
// after one deploy was taken back that version is the bad one.
//   No Worker yet, or one never deployed, is a first deploy: { first: true }, nothing to go back to.
//   Anything else that cannot be read stops the deploy: nothing goes out without a way back.
export async function liveVersion({ accountId, token, worker = WORKER, fetchFn = fetch, tries = 3, wait = sleep }) {
  const acct = String(accountId || "").trim(), tok = String(token || "").replace(/\s+/g, "");
  if (!tok) throw new Error("the Cloudflare token is not set, so the blog Worker's live version cannot be read");
  if (!/^[A-Za-z0-9]{1,64}$/.test(acct)) throw new Error("the Cloudflare account is not set, so the blog Worker's live version cannot be read");
  const stop = (why) => new Error(`the blog Worker's live version could not be read (${why}), so nothing is deployed`);
  const odd = "Cloudflare's answer was not in the shape expected";
  let why = "Cloudflare could not be reached";
  for (let i = 0; i < tries; i++) {
    if (i) await wait(2000 * 2 ** (i - 1));
    let res;
    // Cloudflare's own words are never repeated: they could carry the request.
    try { res = await fetchFn(`https://api.cloudflare.com/client/v4/accounts/${acct}/workers/scripts/${worker}/deployments`, { headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(20000) }); }
    catch { why = "Cloudflare could not be reached"; continue; }
    if (res.status === 404) return { first: true };
    if (res.status >= 500 || res.status === 429) { why = `Cloudflare answered ${res.status}`; continue; }
    if (res.status !== 200) throw stop(`Cloudflare answered ${res.status}`);
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    const list = body && body.result && body.result.deployments;
    if (!Array.isArray(list)) throw stop(odd);
    if (!list.length) return { first: true };
    const versions = list[0] && list[0].versions;
    if (!Array.isArray(versions) || !versions.length) throw stop(odd);
    if (versions.length > 1) throw stop("the Worker is split between versions");
    const id = String((versions[0] && versions[0].version_id) || "").toLowerCase();
    if (!VERSION_ID.test(id) || versions[0].percentage !== 100) throw stop(odd);
    return { id };
  }
  throw stop(why);
}

// The deploy step asks this first. The answer is added to the step's own answers as prev=<id>, empty on a first deploy.
export async function before({ outFile, accountId, token, fetchFn, wait }) {
  const res = await liveVersion({ accountId, token, ...(fetchFn ? { fetchFn } : {}), ...(wait ? { wait } : {}) });
  const prev = res.id || "";
  fs.appendFileSync(outFile, `prev=${prev}\n`);
  return { prev, lines: [prev ? `the version live now is ${prev}: a failed proof goes back to it` : "the blog Worker has never been deployed, so there is nothing to go back to"] };
}

// ---------- take ----------

function readHandoff(file) {
  let st;
  try { st = fs.lstatSync(file); } catch { return { missing: true }; }
  if (!st.isFile()) return { why: "it is not a plain file" };
  if (st.size > MAX_FILE) return { why: "it is too large" };
  try { return { obj: JSON.parse(fs.readFileSync(file, "utf8")) }; } catch { return { why: "it is not readable JSON" }; }
}

// The write job's files go into the data folder. In live mode a client's file becomes this week's file, which is never
// written over. In dry and preview mode it becomes his one draft. Only the clients of this run are looked at.
export function take({ dataDir, incomingDir, notesDir, domains = [], mode, adopt = false, clients = [], now = new Date() }) {
  if (!MODES.includes(mode)) throw new Error("the mode must be dry, preview or live");
  const week = weekOf(now), live = mode === "live", lines = [];
  const reasonOf = (v) => oneLine(typeof v === "string" ? v : "", 500);

  for (const raw of domains) {
    const client = clientOf(clients, raw);
    if (!client) { lines.push(`${isDomain(norm(raw)) ? norm(raw) : "(not a domain name)"}: not on the client list, left alone`); continue; }
    const domain = client.domain;
    const say = (s) => lines.push(`${domain}: ${s}`);
    const noted = (s) => { say(s); addNote(notesDir, domain, s); };
    const taken = () => new Set(livePosts(listWeeks(dataDir, domain)).map((w) => w.post.slug));

    // The sample he said was good becomes this week's post, with no second write.
    if (live && adopt && !readWeek(dataDir, domain, week)) {
      const draft = readJson(fileOf.draft(dataDir, domain));
      if (draft && draft.post) {
        const post = cleanPost(draft.post);
        if (!post) noted("his draft is not in the shape a post must have, so it was not taken as this week's post");
        else if (taken().has(post.slug)) noted("his draft's address is already taken by an earlier post, so it was not taken as this week's post");
        else {
          writeWeek(dataDir, domain, makeWeek(week, { state: "written", post }));
          fs.rmSync(fileOf.draft(dataDir, domain), { force: true });
          say(`his draft is now this week's post ("${post.h1}")`);
        }
      }
    }

    const got = readHandoff(path.join(incomingDir, `${domain}.json`));
    if (!got.missing) {
      const refuse = (why) => noted(`the write job's file was refused: ${why}`);
      const obj = got.obj;
      if (got.why) refuse(got.why);
      else if (!obj || typeof obj !== "object" || Array.isArray(obj)) refuse("it is not readable JSON");
      else if (obj.domain !== domain) refuse("it names another site");
      else if (obj.kind === "week") {
        if (!live) refuse("a week's post can only come from a live run");
        else if (obj.week !== week) refuse("it is for another week");
        else if (readWeek(dataDir, domain, week)) refuse("this week already has a file, and a week is never written over");
        else if (obj.state === "written") {
          const post = cleanPost(obj.post);
          if (!post) refuse("the post is not in the shape a post must have");
          else if (taken().has(post.slug)) refuse("the new post's address is already taken by an earlier post");
          else { writeWeek(dataDir, domain, makeWeek(week, { state: "written", post })); say(`this week's post is in ("${post.h1}")`); }
        } else if (obj.state === "failed") {
          const reason = reasonOf(obj.reason);
          if (!reason) refuse("it gives no reason");
          else { writeWeek(dataDir, domain, makeWeek(week, { state: "failed", reason })); say(`no post this week. ${reason}`); }
        } else refuse("its state is not written or failed");
      } else if (obj.kind === "draft") {
        if (live) refuse("a draft can only come from a dry or preview run");
        else if (obj.post !== undefined && obj.post !== null) {
          const post = cleanPost(obj.post);
          if (!post) refuse("the post is not in the shape a post must have");
          else { writeJson(fileOf.draft(dataDir, domain), { writtenAt: now.toISOString(), post }); say(`the draft is in ("${post.h1}")`); }
        } else {
          const reason = reasonOf(obj.reason);
          if (!reason) refuse("it gives neither a post nor a reason");
          else { addNote(notesDir, domain, reason); say(`no draft. ${reason}`); }
        }
      } else if (obj.kind === "later") {
        const reason = reasonOf(obj.reason) || "the write job gave no reason";
        addNote(notesDir, domain, reason);
        say(`put off to a later run. ${reason}`);
      } else refuse("it is not a kind the ship job knows");
    }

    // The searches the write job pulled, kept for the next run.
    const pool = readHandoff(path.join(incomingDir, `${domain}.pool.json`));
    const clean = pool.obj ? cleanPool(pool.obj) : null;
    if (clean) writeJson(fileOf.pool(dataDir, domain), clean);
  }

  // What stopped the write job as a whole, if anything.
  const runFile = path.join(incomingDir, "run.txt");
  let st = null;
  try { st = fs.lstatSync(runFile); } catch { /* the write job had nothing to say */ }
  if (st && st.isFile() && st.size <= 4096) {
    for (const l of fs.readFileSync(runFile, "utf8").split("\n").map((x) => oneLine(x, 500)).filter(Boolean).slice(0, 5)) {
      addNote(notesDir, "run", l);
      lines.push(`the whole run: ${l}`);
    }
  }
  return { lines };
}

// ---------- render ----------

function countPages(dir) {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += countPages(path.join(dir, e.name));
    else if (e.name === "index.html") n++;
  }
  return n;
}

// What the page maker and the proof need of a site, without the page sources.
const slim = (site) => ({
  domain: site.domain, origin: site.origin, siteName: site.siteName, city: site.city, state: site.state,
  homeTitle: site.homeTitle, homeIds: site.homeIds, hasSitemap: site.hasSitemap === true,
  pages: (site.pages || []).map((p) => ({ path: p.path, h1: p.h1, ids: p.ids })),
});

// Every listed client's blog is built again from data (design C12): the posts already up, the posts due to go up
// (live mode, weeks at written), and his one draft on the private preview.
//   A client whose site cannot be read is built from the look an earlier run saved.
//   New pages that fail a check are left out: the week keeps its state and gets the reason. Posts already up stay up.
//   A client who has posts up and whose pages cannot be built holds the whole deploy: the Worker's files are replaced
//   as one, so a deploy without his pages would take his blog down.
export async function render({ dataDir, distDir, hostsFile, notesDir, mode, clients = [], now = new Date(), deps = {} }) {
  if (!MODES.includes(mode)) throw new Error("the mode must be dry, preview or live");
  const readSiteFn = deps.readSiteFn || ((d) => readSite(d));
  const shapeFn = deps.shapeFn || shapeProblems;
  const shots = deps.shots || null;   // a folder for the browser check's pictures, one folder per client
  const wait = deps.wait || sleep;
  const log = deps.log || ((m) => console.error(m));
  const live = mode === "live", week = weekOf(now), today = dayOf(now);
  const lines = [], hosts = {}, built = {}, held = [];
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  for (const client of clients) {
    const domain = client && client.domain;
    if (!isDomain(domain)) { lines.push("an entry of the client list has no usable domain, left alone"); continue; }
    const say = (s) => lines.push(`${domain}: ${s}`);
    const out = path.join(distDir, domain), pv = path.join(distDir, "_preview", domain);
    const drop = (dir) => fs.rmSync(dir, { recursive: true, force: true });
    const hold = (text, line) => { held.push(domain); addNote(notesDir, "urgent", text); say(line); };
    let known = false, base = [], fresh = [];
    try {
      const all = livePosts(listWeeks(dataDir, domain), live ? "written" : "deployed");
      fresh = all.filter((w) => w.state === "written");   // only a live run counts written weeks at all
      base = all.filter((w) => w.state !== "written");
      const saved = readJson(fileOf.draft(dataDir, domain));
      const draft = saved && saved.post ? saved.post : null;
      known = true;
      if (!all.length && !draft) continue;   // nothing to show: he is not listed, and his site is not read

      // The look of his site: read now, or as an earlier run saved it.
      const shellPath = typeof client.shellPath === "string" && client.shellPath.startsWith("/") ? client.shellPath : "/";
      let look = null, why = "";
      try {
        let site;
        try { site = await readSiteFn(domain); } catch { await wait(5000); site = await readSiteFn(domain); }
        const shell = shellFrom(site.html[shellPath], site.origin + shellPath, client, site);
        look = { shell, site: slim(site) };
        writeJson(fileOf.shell(dataDir, domain), { savedAt: now.toISOString(), ...look });
      } catch (e) {
        why = msgOf(e);
        const kept = readJson(fileOf.shell(dataDir, domain));
        if (kept && kept.shell && kept.site && kept.site.origin === `https://${domain}`) {
          look = { shell: kept.shell, site: kept.site };
          const when = Number.isNaN(Date.parse(kept.savedAt)) ? "an earlier day" : dayOf(new Date(kept.savedAt));
          say(`his site could not be read just now (${why}). The look saved on ${when} is used.`);
        }
      }
      if (!look) {
        if (base.length) {
          hold(`nothing was deployed: ${domain} has posts up, and his pages could not be built (${why}). A deploy without them would take his blog down`,
            `his posts are up but his pages could not be built (${why}). Nothing is deployed in this run, so his blog stays as it is.`);
          continue;
        }
        const reason = oneLine(`his pages could not be built: ${why}`, 600);
        for (const w of fresh) writeWeek(dataDir, domain, { ...w, reason });
        if (draft && !live) addNote(notesDir, domain, `his draft's pages could not be built: ${why}`);
        say(`left out of this build. ${reason}`);
        continue;
      }

      const { shell, site } = look;
      const entryOf = (w) => ({ post: w.post, publishedAt: w.publishedAt || today });
      const build = (dir, entries) => { drop(dir); buildSite({ outDir: dir, shell, site, entries }); return pageProblems({ dir, site, shellPath }); };
      const shape = async (o) => {
        try { return await shapeFn(o); }
        catch (e) { log(`${domain}: the browser check could not be run: ${String((e && e.stack) || e)}`); return ["the browser check could not be run"]; }
      };

      // The posts already up, then the same with the new ones. Only what the new pages add counts against them.
      let up = base, kept = [];
      const baseProblems = base.length ? build(out, base.map(entryOf)) : [];
      if (fresh.length) {
        let bad = build(out, [...fresh, ...base].map(entryOf)).filter((p) => !baseProblems.includes(p));
        if (!bad.length) bad = await shape({ origin: site.origin, distDir: out, paths: ["/blog/", ...fresh.map((w) => `/blog/${w.post.slug}/`)], shots: shots ? path.join(shots, domain) : null });
        if (bad.length) {
          const reason = oneLine(`his new pages did not pass the checks: ${bad.join("; ")}`, 600);
          for (const w of fresh) writeWeek(dataDir, domain, { ...w, reason });
          if (base.length) build(out, base.map(entryOf)); else drop(out);
          say(`his new pages were left out. ${reason}`);
        } else { up = [...fresh, ...base]; kept = fresh; }
      }
      if (baseProblems.length) say(`an earlier post no longer passes a check and stays up: ${oneLine(baseProblems.join("; "), 600)}`);

      // His one draft, as the newest post, on the private preview only.
      let draftUp = false;
      if (draft) {
        let problem = "";
        const post = cleanPost(draft);
        if (!post) problem = "his draft is not in the shape a post must have";
        else if (up.some((w) => w.post.slug === post.slug)) problem = "his draft's address is already taken by one of his posts";
        else {
          const upProblems = up.length ? pageProblems({ dir: out, site, shellPath }) : [];
          let bad = build(pv, [{ post, publishedAt: today }, ...up.map(entryOf)]).filter((p) => !upProblems.includes(p));
          if (!bad.length) bad = await shape({ origin: site.origin, distDir: pv, paths: ["/blog/", `/blog/${post.slug}/`], shots: shots ? path.join(shots, `${domain}-draft`) : null });
          if (bad.length) { drop(pv); problem = oneLine(`his draft's pages did not pass the checks: ${bad.join("; ")}`, 600); }
          else draftUp = true;
        }
        if (problem) {
          if (!live) addNote(notesDir, domain, problem);   // in a live run the notes are about the week's post
          say(`his draft was left off the preview. ${problem}`);
        }
      }

      if (!up.length && !draftUp) { drop(out); continue; }
      const ids = (list) => list.map((w) => w.week).sort().reverse();
      hosts[domain] = { aliases: Array.isArray(client.aliases) ? client.aliases.filter(isDomain) : [], footerList: Number.isInteger(client.footerList) ? client.footerList : 0, live: up.length > 0 };
      built[domain] = { live: up.length > 0, weeks: ids(up), fresh: ids(kept), draft: draftUp, homeTitle: site.homeTitle || "", hasSitemap: site.hasSitemap === true };
    } catch (e) {
      // A fault of this job's own, or data that cannot be read. One client's trouble must not cost the others their posts,
      // and it must never take down a blog that is up. The job log holds the detail.
      log(`${domain}: an error of the ship job's own while building: ${String((e && e.stack) || e)}`);
      drop(out); drop(pv);
      delete hosts[domain]; delete built[domain];
      if (!known) hold(`nothing was deployed: ${domain}'s saved weeks could not be read, and a deploy without his pages could take his blog down`, "his saved weeks could not be read. Nothing is deployed in this run, so his blog stays as it is.");
      else if (base.length) hold(`nothing was deployed: ${domain} has posts up, and the ship job hit an error of its own building his pages. A deploy without them would take his blog down`, "his posts are up but the ship job hit an error of its own building his pages. Nothing is deployed in this run, so his blog stays as it is.");
      else {
        const reason = "his pages could not be built: the ship job hit an error of its own";
        try { for (const w of fresh) writeWeek(dataDir, domain, { ...w, reason }); } catch { /* the line below still says it */ }
        say(`left out of this build. ${reason}`);
      }
    }
  }

  const previews = path.join(distDir, "_preview");
  if (fs.existsSync(previews) && !fs.readdirSync(previews).length) fs.rmdirSync(previews);
  writeJson(hostsFile, hosts);
  writeJson(path.join(notesDir, "built.json"), { week, mode, today, clients: built });
  const pages = countPages(distDir);
  return { built, hosts, lines, pages, held, deploy: mode !== "dry" && pages > 0 && !held.length };
}

// ---------- prove ----------

// After a deploy. First every live client's home page, on his own address: a home page the Worker broke means the
// deploy is taken back (code 3) and no week moves. Then, live: the weeks the deploy made public are marked deployed,
// and this week's post is proven (deployed to proven). Preview: each draft of this run is proven on the preview address.
// deployed false: the deploy command stopped. Its version may be live all the same, so the home pages still get their
// look, and one it broke is taken back; but no week moves and no draft is proven on a deploy that did not finish (code 1).
export async function prove({ dataDir, notesDir, mode, domains = [], clients = [], now = new Date(), previewOrigin = PREVIEW_ORIGIN, key = "", deployed = true, deps = {} }) {
  if (mode === "dry") throw new Error("a dry run deploys nothing, so there is nothing to prove");
  if (mode !== "preview" && mode !== "live") throw new Error("the mode must be dry, preview or live");
  const built = readJson(path.join(notesDir, "built.json"));
  if (!built || typeof built.clients !== "object" || !built.clients) throw new Error("the build's record was not found (built.json), so nothing can be proven");
  if (built.mode !== mode) throw new Error(`the build was made for a ${built.mode} run, not a ${mode} run`);
  if (mode === "preview" && !key) throw new Error("the preview key is not set");
  const fetchFn = deps.fetchFn || fetch, waitMs = deps.waitMs ?? 60000;
  const week = weekOf(now), lines = [];
  const listed = (clients || []).filter((c) => c && isDomain(c.domain) && built.clients[c.domain]);

  // 1. Every live home page.
  const homes = {};
  for (const c of listed) {
    const b = built.clients[c.domain];
    if (!b.live) continue;
    const origin = `https://${c.domain}`;
    const first = await proveProblems({ origin, homeTitle: b.homeTitle, links: 1 }, fetchFn, Math.min(waitMs, 20000));
    if (!first.home.length) continue;
    // Is it the Worker, or his site? The pass header gives his site's own answer.
    const own = await proveProblems({ origin, homeTitle: b.homeTitle, headers: { [PASS_HEADER]: "pass" }, links: null }, fetchFn, 0);
    homes[c.domain] = { by: own.home.length ? "site" : "worker", problems: first.home };
  }
  const broke = Object.entries(homes).filter(([, h]) => h.by === "worker");
  if (broke.length) {
    addNote(notesDir, "urgent", `a home page failed right after the deploy (${broke.map(([d, h]) => `${d}: ${h.problems.join(", ")}`).join("; ")})`);
    for (const [d, h] of broke) lines.push(`${d}: ${h.problems.join(", ")}. His site answers well without the blog Worker, so the Worker is taken back to its last version and no week is moved.`);
    return { code: 3, lines };
  }
  if (!deployed) return { code: 1, lines: ["the deploy did not finish, so no week is moved. No live home page is broken by the blog Worker"] };

  // 2. Live: what the deploy made public, and this week's post.
  if (mode === "live") {
    for (const c of listed) {
      const d = c.domain, b = built.clients[d];
      const say = (s) => lines.push(`${d}: ${s}`);
      for (const id of Array.isArray(b.fresh) ? b.fresh : []) {
        const w = readWeek(dataDir, d, id);
        if (w && w.state === "written") writeWeek(dataDir, d, { ...advance(w, "deployed"), publishedAt: built.today, reason: "" });
      }
      const cur = readWeek(dataDir, d, week);
      if (!cur || cur.state !== "deployed" || !cur.post) continue;
      if (homes[d]) {
        const reason = oneLine(`the post is up but his own home page is failing, with or without the blog: ${homes[d].problems.join(", ")}`, 600);
        writeWeek(dataDir, d, { ...cur, reason });
        say(`not proven. ${reason}`);
        continue;
      }
      const res = await proveProblems({ origin: `https://${d}`, post: cur.post, homeTitle: b.homeTitle, hasSitemap: b.hasSitemap === true, links: 1 }, fetchFn, waitMs);
      const problems = [...res.home, ...res.post];
      if (problems.length) {
        const reason = oneLine(`the post is up but did not pass its proof: ${problems.join(", ")}`, 600);
        writeWeek(dataDir, d, { ...cur, reason });
        say(`not proven. ${reason}`);
      } else {
        writeWeek(dataDir, d, { ...advance(cur, "proven"), reason: "" });
        say(`proven. https://${d}/blog/${cur.post.slug}/`);
      }
    }
    return { code: 0, lines };
  }

  // 3. Preview: the drafts of this run, on the private address. The key travels in cookies and is never printed.
  const proven = {};
  for (const raw of domains) {
    const c = clientOf(clients, raw);
    const b = c && built.clients[c.domain];
    if (!b || !b.draft) continue;
    const d = c.domain;
    const post = (readJson(fileOf.draft(dataDir, d)) || {}).post;
    if (!post) continue;
    const res = await proveProblems({ origin: previewOrigin, siteOrigin: `https://${d}`, post, homeTitle: b.homeTitle, hasSitemap: b.hasSitemap === true, headers: { cookie: `lbk=${key}; lbs=${d}` }, links: 1 }, fetchFn, waitMs);
    const problems = [...res.home, ...res.post];
    if (problems.length) {
      const text = oneLine(`his draft did not pass its proof on the preview: ${problems.join(", ")}`, 600);
      addNote(notesDir, d, text);
      lines.push(`${d}: ${text}`);
    } else { proven[d] = true; lines.push(`${d}: his draft is up on the preview`); }
  }
  writeJson(path.join(notesDir, "proven.json"), proven);
  return { code: 0, lines };
}

// The roll back step says how it went, for the alert.
export function rolled({ notesDir, ok }) {
  addNote(notesDir, "urgent", ok ? "The blog Worker was taken back to its last version" : `Taking the blog Worker back did not work. Roll it back by hand in Cloudflare: Workers, ${WORKER}, Deployments`);
}

// ---------- signal ----------

// The Facebook caption ends with the post's address (design C14). The writer leaves the address out, so it is added
// here, where it is known. It is always the address on the client's own site: the sample shows Baraa the caption his
// client will get, and the private link, which holds the key, never goes into a caption.
const facebookOf = (post, domain) => `${String(post.caption_facebook).trim()} https://${domain}/blog/${post.slug}/`;

// to "client" (live): each client of this run whose week is proven is told once. The contact fields and the tag start
// his GoHighLevel workflow. A client who cannot be told keeps his post: the week stays at proven with the reason.
// to "baraa" (preview): the first proven draft of the run goes to Baraa's own contact, with the private link.
export async function signal({ dataDir, notesDir, mode, to, domains = [], clients = [], now = new Date(), call = null, baraa = BARAA_CONTACT, previewOrigin = PREVIEW_ORIGIN, key = "", ids = FIELD_IDS, wait }) {
  if (!SIGNALS.includes(to)) throw new Error("the signal must be client, baraa or none");
  if (to === "none") return { lines: ["nobody is told in this run"], sample: false };
  if (to === "client" && mode !== "live") throw new Error("only a live run tells the client");
  if (to === "baraa" && mode !== "preview") throw new Error("only a preview run sends Baraa the sample");
  if (to === "baraa" && !baraa) throw new Error("Baraa's own contact is not set (BARAA_CONTACT in blog/config.mjs)");
  if (to === "baraa" && !key) throw new Error("the preview key is not set");
  if (!call) throw new Error("the GoHighLevel key is not set");
  const week = weekOf(now), lines = [];

  if (to === "client") {
    for (const raw of domains) {
      const client = clientOf(clients, raw);
      if (!client) continue;
      const d = client.domain;
      const say = (s) => lines.push(`${d}: ${s}`);
      const w = readWeek(dataDir, d, week);
      if (!w) { say("not told (no post this week)"); continue; }
      if (w.state === "signalled") { say("already told"); continue; }
      if (w.state !== "proven" || !w.post) { say(`not told (his week is at ${w.state})`); continue; }
      const stay = (why) => {
        const reason = oneLine(/^The post is live\b/.test(why) ? why : `the post is live, he could not be told: ${why}`, 600);
        writeWeek(dataDir, d, { ...w, reason });
        say(`not told. ${reason}`);
      };
      // No contact: the run cannot tell him, and that is no fault, so no reason is kept and no alert follows. Baraa's
      // 4-week update, sent from his own phone, names the new posts.
      if (client.contactId === null) { say("not told by the run: he has no GoHighLevel contact, and his 4-week update names his new posts"); continue; }
      let res;
      try { res = await signalPosted(client.contactId, { title: w.post.h1, link: `https://${d}/blog/${w.post.slug}/`, facebook: facebookOf(w.post, d), instagram: w.post.caption_instagram }, call, ids, wait); }
      catch (e) { stay(msgOf(e)); continue; }
      if (res === "sent") { writeWeek(dataDir, d, { ...advance(w, "signalled"), reason: "" }); say("he was told: the text and the email are with GoHighLevel now"); }
      else if (res === "already") { writeWeek(dataDir, d, advance(w, "signalled")); say("his contact already holds this post's link, so nothing was sent again"); }
      // No reason is kept: his card is not a fault of the run, so the day's last run raises no alert for it.
      else if (res === "held") say(`not told: his card failed (tag ${HOLD_TAG} on his contact), and a reply would end Card Failed Follow-up. A later run tells him once the tag is off.`);
      else stay(res);
    }
    return { lines, sample: false };
  }

  const proven = readJson(path.join(notesDir, "proven.json"), {}) || {};
  let sample = false, sent = false;
  for (const raw of domains) {
    const client = clientOf(clients, raw);
    if (!client) continue;
    const d = client.domain;
    const say = (s) => lines.push(`${d}: ${s}`);
    const post = cleanPost((readJson(fileOf.draft(dataDir, d)) || {}).post);
    if (!post) { say("not sent: he has no draft"); continue; }
    if (proven[d] !== true) { say("not sent: his draft did not pass its proof on the preview"); continue; }
    if (sent) { say("not sent: one sample a run"); continue; }
    let res;
    // The sample does not wait for an email address on Baraa's own contact: with none, the text still goes.
    try { res = await signalPosted(baraa, { title: post.h1, link: `${previewOrigin}/blog/${post.slug}/?k=${key}&site=${d}`, facebook: facebookOf(post, d), instagram: post.caption_instagram }, call, ids, wait, { needEmail: false }); }
    catch (e) { say(`the sample could not be sent: ${msgOf(e)}`); continue; }
    if (res === "sent") { sent = true; sample = true; say("the sample went to Baraa's own contact"); }
    else if (res === "sent-text-only") { sent = true; sample = true; say("the sample went to Baraa's own contact as a text only: his contact has no email address, so no email was sent"); }
    else if (res === "already") { sample = true; say("Baraa already has this sample, nothing was sent again"); }
    else say(`the sample could not be sent: ${res}`);
  }
  return { lines, sample };
}

// ---------- fail ----------

// Baraa is alerted once per client per week, and the state records that the alert went out (design 7.4 step 10).
//   A week the writer gave up on is raised at once. A reason on a week that a later run may still mend waits for the
//   day's last run, and so does a client whose week never started.
//   The whole run, on Baraa's own contact, once a week: a deploy that was taken back or held is raised at once, a
//   stopped run or a job that did not finish at the day's last run.
//   No alert leaves a dry or preview run: its lines are for the person who started it.
export async function fail({ dataDir, notesDir, mode, domains = [], last = false, results = {}, clients = [], now = new Date(), call = null, baraa = BARAA_CONTACT }) {
  if (!MODES.includes(mode)) throw new Error("the mode must be dry, preview or live");
  const week = weekOf(now), lines = [];
  const stopped = Object.entries(results && typeof results === "object" ? results : {})
    .filter(([name, r]) => /^[a-z][a-z-]{0,30}$/.test(name) && ["failure", "cancelled", "timed_out"].includes(r)).map(([name]) => name);
  const jobs = stopped.length ? [`the ${stopped.length > 1 ? `${stopped.slice(0, -1).join(", ")} and ${stopped.at(-1)} jobs` : `${stopped[0]} job`} did not finish (the run on GitHub has the detail)`] : [];
  const urgent = notesOf(notesDir, "urgent"), runNotes = [...notesOf(notesDir, "run"), ...jobs];

  if (mode !== "live") {
    for (const raw of domains) {
      const client = clientOf(clients, raw);
      if (client) for (const n of notesOf(notesDir, client.domain)) lines.push(`${client.domain}: ${n}`);
    }
    if (urgent.length || runNotes.length) lines.push(`the whole run: ${joinNotes([...urgent, ...runNotes])}`);
    return { lines };
  }
  if (!call) throw new Error("the GoHighLevel key is not set, so no alert can be raised");

  const alerts = readJson(fileOf.runAlerts(dataDir), {}) || {};
  // The week's last start is Friday's: before that day (in New York), another one is still coming.
  const again = dayOf(now) < new Date(Date.parse(week) + 4 * 864e5).toISOString().slice(0, 10);
  let changed = false;
  for (const raw of domains) {
    const client = clientOf(clients, raw);
    if (!client) continue;
    const d = client.domain;
    const say = (s) => lines.push(`${d}: ${s}`);
    // A client with no contact is raised on Baraa's own contact, with his site named.
    const raise = async (reason) => {
      if (client.contactId === null && !baraa) { say(`the alert could not be raised (he has no contact, and Baraa's own is not set). ${reason}`); return false; }
      try { await signalFailed(client.contactId ?? baraa, client.contactId === null ? `${d}: ${reason}` : reason, call); return true; }
      catch (e) { say(`the alert could not be raised (${whyNot(e)}). The next run tries again. ${reason}`); return false; }
    };
    const w = readWeek(dataDir, d, week);
    if (w) {
      if (!w.reason || w.alerted) continue;
      if (w.state !== "failed" && !last) { say(`held until the day's last run, in case a later run fixes it. ${w.reason}`); continue; }
      if (await raise(w.reason)) { writeWeek(dataDir, d, { ...w, alerted: true }); say(`Baraa was alerted. ${w.reason}`); }
    } else if (last && !alerts[`${week} ${d}`]) {
      const why = notesOf(notesDir, d).at(-1) || "the run gave no reason";
      const reason = again ? `no post yet this week: ${why}. The blog tries again each morning until Friday` : `no post was written this week: ${why}`;
      if (await raise(reason)) { alerts[`${week} ${d}`] = true; changed = true; say(`Baraa was alerted. ${reason}`); }
    }
  }

  const now_ = [...urgent, ...(last ? runNotes : [])];
  if (now_.length) {
    const text = joinNotes(now_);
    if (alerts[week]) lines.push(`the whole run: already raised this week. ${text}`);
    else if (!baraa) lines.push(`the whole run: not raised, Baraa's own contact is not set (BARAA_CONTACT in blog/config.mjs). ${text}`);
    else {
      try { await signalFailed(baraa, `the weekly blog run: ${text}`, call); alerts[week] = true; changed = true; lines.push(`the whole run: Baraa was alerted. ${text}`); }
      catch (e) { lines.push(`the whole run: the alert could not be raised (${whyNot(e)}). The next run tries again. ${text}`); }
    }
  } else if (runNotes.length) lines.push(`the whole run: held until the day's last run, in case a later run gets past it. ${joinNotes(runNotes)}`);
  if (changed) writeJson(fileOf.runAlerts(dataDir), alerts);
  return { lines };
}

// ---------- the command line ----------

function show(title, lines) {
  for (const l of lines) console.log(l);
  if (process.env.GITHUB_STEP_SUMMARY && lines.length) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\n`);
}
const output = (pairs) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, pairs.map(([k, v]) => `${k}=${v}\n`).join("")); };

async function main() {
  const [cmd, a, b] = process.argv.slice(2);
  const env = process.env;
  const usage = () => {
    console.error("usage: node blog/run-ship.mjs who <outFile> | take <dataDir> <incomingDir> | render <dataDir> <distDir> | before <outFile> | key <file> | prove <dataDir> | rolled <yes|no> | signal <dataDir> | fail <dataDir>, with BLOG_MODE one of dry, preview, live");
    process.exitCode = 2;
  };
  const need = { who: 1, before: 1, key: 1, take: 2, render: 2, prove: 1, signal: 1, fail: 1, rolled: 1 }[cmd];
  if (!need || !a || (need === 2 && !b)) return usage();
  const event = String(env.BLOG_EVENT || "");
  // The who job says what the run is. Only the alerts step can run when that job stopped before it said anything:
  // a start on the clock is a live run all the same, so its alert is still owed.
  const mode = norm(env.BLOG_MODE) || (cmd === "fail" && CLOCK.includes(event) ? "live" : "dry");
  if (["take", "render", "prove", "signal", "fail"].includes(cmd) && !MODES.includes(mode)) return usage();
  const notesDir = env.BLOG_NOTES || path.join(process.cwd(), "blog-notes");
  const clients = () => readClients(env.BLOG_CLIENTS || undefined);
  const domains = String(env.BLOG_DOMAINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const on = (name) => /^(?:1|true)$/i.test(String(env[name] || "").trim());
  const token = String(env.GHL_TOKEN || "").replace(/\s+/g, "");
  const call = token ? makeCall(token) : null;

  if (cmd === "who") {
    let trigger = null;
    if (event === "push") { try { trigger = JSON.parse(fs.readFileSync(new URL("./trigger.json", import.meta.url), "utf8")); } catch { trigger = null; } }
    const res = await who({ event, cron: env.BLOG_CRON || "", inputs: { client: env.BLOG_CLIENT, mode: env.BLOG_MODE, rewrite: env.BLOG_REWRITE, adopt: env.BLOG_ADOPT, signal: env.BLOG_SIGNAL }, trigger, clients: clients(), call });
    fs.appendFileSync(a, `domains=${res.domains.join(",")}\nmode=${res.mode}\nrewrite=${res.rewrite}\nadopt=${res.adopt}\nsignal=${res.signal}\nlast=${res.last}\n`);
    const how = [`mode ${res.mode}`, `signal ${res.signal}`, ...(res.rewrite ? ["the draft is written again"] : []), ...(res.adopt ? ["the draft becomes this week's post"] : []), ...(res.last ? [] : ["a later run today picks up what this one cannot finish"])];
    show("Blog: who is in this run", [how.join(", "), res.domains.length ? `clients: ${res.domains.join(", ")}` : "no client is in this run", ...res.lines]);
    return;
  }
  if (cmd === "before") {
    show("Blog: before the deploy", (await before({ outFile: a, accountId: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN })).lines);
    return;
  }
  if (cmd === "key") {
    const key = previewKey(env.CLOUDFLARE_API_TOKEN);
    fs.writeFileSync(a, `${JSON.stringify({ PREVIEW_KEY: key })}\n`, { mode: 0o600 });
    fs.chmodSync(a, 0o600);
    console.log("the preview key is written for the deploy");
    return;
  }
  if (cmd === "rolled") {
    if (a !== "yes" && a !== "no") return usage();
    rolled({ notesDir, ok: a === "yes" });
    return;
  }
  if (cmd === "take") {
    show("Blog: taken in", take({ dataDir: a, incomingDir: b, notesDir, domains, mode, adopt: on("BLOG_ADOPT"), clients: clients() }).lines);
    return;
  }
  if (cmd === "render") {
    const res = await render({ dataDir: a, distDir: b, hostsFile: fileURLToPath(new URL("../blog-worker/src/hosts.json", import.meta.url)), notesDir, mode, clients: clients(), deps: env.BLOG_SHOTS ? { shots: env.BLOG_SHOTS } : {} });
    output([["pages", res.pages], ["deploy", res.deploy]]);
    const tail = res.deploy ? "" : mode === "dry" ? " (a dry run deploys nothing)" : res.held.length ? " (nothing is deployed)" : " (nothing to deploy)";
    show("Blog: pages built", [...res.lines, `${res.pages} page${res.pages === 1 ? "" : "s"} built${tail}`]);
    if (res.held.length) process.exitCode = 1;
    return;
  }
  if (cmd === "prove") {
    // How the deploy step ended, in GitHub's word. Only "success" is a deploy that finished; nothing said is a run by hand.
    const ended = norm(env.BLOG_DEPLOY);
    const res = await prove({ dataDir: a, notesDir, mode, domains, clients: clients(), key: mode === "preview" ? previewKey(env.CLOUDFLARE_API_TOKEN) : "", deployed: !ended || ended === "success" });
    show("Blog: proof from outside", res.lines);
    process.exitCode = res.code;
    return;
  }
  if (cmd === "signal") {
    const to = norm(env.BLOG_SIGNAL) || "none";
    const res = await signal({ dataDir: a, notesDir, mode, to, domains, clients: clients(), call, key: to === "baraa" ? previewKey(env.CLOUDFLARE_API_TOKEN) : "" });
    show("Blog: who was told", res.lines);
    if (to === "baraa" && !res.sample) process.exitCode = 1;
    return;
  }
  let results = {};
  try { results = JSON.parse(env.BLOG_RESULTS || "{}"); } catch { results = {}; }
  const last = String(env.BLOG_LAST_RUN || "").trim() ? on("BLOG_LAST_RUN") : lastOf(event, env.BLOG_CRON);
  show("Blog: alerts", (await fail({ dataDir: a, notesDir, mode, domains, last, results, clients: clients(), call })).lines);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`the ship job stopped: ${msgOf(e)}`); process.exitCode = 1; });
}
