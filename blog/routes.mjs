// The Worker routes on each client's own Cloudflare zone (design 7.2 and 7.8). All of a client's addresses go to the
// blog Worker, set to fail open and read back; his site's own static folders get routes with no Worker, so pictures,
// fonts and style files never touch the Worker or its daily allowance. The client list is the truth. This script adds
// what is missing and sets fail open where it is not. It never changes or removes a route that points somewhere else,
// and it takes a blog route off again when that route cannot be made to read fail open, so a site is never left behind
// a route that could show an error page.
// Usage: node blog/routes.mjs
//   BLOG_MODE dry only looks. preview and live set the routes: a client's routes come before his first preview (7.8),
//   and until he has a public post the Worker passes every one of his addresses through untouched, so routes set
//   early change nothing on his site.
// Environment: BLOG_MODE, BLOG_DOMAINS (this run's clients), BLOG_NOTES, BLOG_CLIENTS (another list, for tests),
// CLOUDFLARE_API_TOKEN (never printed). Exit: 0 every client of the run is as he should be (dry: could be read),
// 1 one is not, 2 wrong usage.
// Cloudflare's API pages: developers.cloudflare.com/api/resources/workers/subresources/routes/methods/ list, create,
// get, update (replace) and delete, and /api/resources/zones/methods/list/. The fail open field
// (request_limit_fail_open) is shown on a route's answer (Cloudflare changelog, 15 Apr 2025) but is not on the create
// and replace pages, so it is always read back. Cloudflare's own words are never repeated, only its status and number.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WORKER, readClients } from "./config.mjs";
import { isDomain } from "./state.mjs";
import { oneLine } from "./text.mjs";

const API = "https://api.cloudflare.com/client/v4";
const ID = /^[0-9a-f]{32}$/;
const MODES = ["dry", "preview", "live"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every route one client needs, in the order they are added: for each of his host names, his static folders with no
// Worker, then everything else to the blog Worker. At Cloudflare the more specific pattern wins, so the folders stay
// with his site.
export function wanted(client, worker = WORKER) {
  const out = [];
  for (const host of [client.domain, ...(client.aliases || [])]) {
    for (const dir of client.staticDirs || []) out.push({ pattern: `${host}${dir}`, script: null });
    out.push({ pattern: `${host}/*`, script: worker });
  }
  return out;
}

// What has to happen for each wanted route, against the routes on his zone now:
//   create    nothing has that pattern
//   keep      it is there and goes where it should
//   conflict  the pattern goes somewhere else: left alone and reported
export function plan(want, have) {
  return want.map((w) => {
    const h = have.find((r) => r.pattern === w.pattern);
    if (!h) return { ...w, do: "create" };
    if ((h.script || null) === w.script) return { ...w, do: "keep", id: h.id, failOpen: h.failOpen };
    return { ...w, do: "conflict", id: h.id, held: h.script || "no Worker" };
  });
}

// Cloudflare's status and number, never its words: they could carry the request.
function why(r) {
  if (!r || !r.status) return "Cloudflare could not be reached";
  const e = r.body && Array.isArray(r.body.errors) ? r.body.errors[0] : null;
  return `Cloudflare answered ${r.status}${e && Number.isInteger(e.code) ? ` (code ${e.code})` : ""}`;
}

// One call to the API. A read is tried again on a busy or failed answer. A write never is: one that went through but
// answered badly would be made twice, so what it did is read back instead.
function apiOf(fetchFn, token, wait) {
  return async (method, p, body) => {
    const tries = method === "GET" ? 3 : 1;
    let last = { status: 0, body: null };
    for (let i = 0; i < tries; i++) {
      if (i) await wait(1000 * 2 ** i);
      let res;
      try {
        res = await fetchFn(`${API}${p}`, {
          method,
          headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(20000),
        });
      } catch { last = { status: 0, body: null }; continue; }
      let json = null;
      try { json = await res.json(); } catch { json = null; }
      last = { status: res.status, body: json };
      if (res.status !== 429 && res.status < 500) break;
    }
    return last;
  };
}

// The zone a client's domain sits in, found by name: his domain, or a shorter name it is part of (www.x.com is in
// x.com). Never a single label. null when the key sees no such zone.
async function zoneOf(domain, api) {
  const labels = domain.split(".");
  for (let i = 0; i + 2 <= labels.length; i++) {
    const name = labels.slice(i).join(".");
    const r = await api("GET", `/zones?name=${encodeURIComponent(name)}&per_page=5`);
    if (r.status !== 200 || !r.body || !Array.isArray(r.body.result)) throw new Error(`the zone list could not be read (${why(r)})`);
    const z = r.body.result.find((x) => x && x.name === name && ID.test(String(x.id)));
    if (z) return { id: z.id, name };
  }
  return null;
}

async function routesOn(zone, api) {
  const r = await api("GET", `/zones/${zone.id}/workers/routes`);
  if (r.status !== 200 || !r.body || !Array.isArray(r.body.result)) throw new Error(`the routes on ${zone.name} could not be read (${why(r)})`);
  if (r.body.result_info && Number(r.body.result_info.total_pages) > 1) throw new Error(`the routes on ${zone.name} come in more than one page, and nothing is done on part of a list`);
  return r.body.result.filter((x) => x && typeof x.pattern === "string")
    .map((x) => ({ id: String(x.id || ""), pattern: x.pattern, script: x.script || null, failOpen: x.request_limit_fail_open }));
}

// A blog route must be fail open: if the account's daily allowance of Worker requests runs out, his site is served
// without the Worker instead of an error page. Read back by its own id; set once more; a route that still does not
// read fail open (or cannot be read) is taken off, so his site goes on exactly as it was.
async function failOpen(zone, s, api, say) {
  if (!ID.test(s.id)) throw new Error(`${s.pattern} has no id in Cloudflare's form, so it cannot be read back`);
  const at = `/zones/${zone.id}/workers/routes/${s.id}`;
  const open = async () => {
    const r = await api("GET", at);
    return r.status === 200 && r.body && r.body.result ? r.body.result.request_limit_fail_open === true : null;
  };
  if ((await open()) === true) return;
  const put = await api("PUT", at, { pattern: s.pattern, script: s.script, request_limit_fail_open: true });
  if (put.status === 200 && (await open()) === true) { say(`${s.pattern} set to fail open`); return; }
  const del = await api("DELETE", at);
  const tried = put.status === 200 ? "Cloudflare took the change but the route still does not read fail open" : `setting it again failed: ${why(put)}`;
  throw new Error(del.status === 200
    ? `${s.pattern} does not read back as fail open (${tried}), so it was taken off again and his site is as it was`
    : `${s.pattern} does not read back as fail open (${tried}) and could not be taken off (${why(del)}): take it off by hand in Cloudflare, ${zone.name}, Workers Routes`);
}

// preview and live: add what is missing (before any write, a pattern held by something else stops this client), make
// each blog route fail open, then read the whole list back.
async function setOne(client, zone, api, worker, say) {
  const steps = plan(wanted(client, worker), await routesOn(zone, api));
  const held = steps.filter((s) => s.do === "conflict");
  if (held.length) throw new Error(`${held.map((s) => `${s.pattern} already goes to ${s.held}`).join("; ")}, so nothing was changed`);
  for (const s of steps) {
    if (s.do === "create") {
      const r = await api("POST", `/zones/${zone.id}/workers/routes`, s.script ? { pattern: s.pattern, script: s.script, request_limit_fail_open: true } : { pattern: s.pattern });
      const id = String((r.body && r.body.result && r.body.result.id) || "");
      if (r.status !== 200 || !ID.test(id)) throw new Error(`${s.pattern} could not be added (${why(r)})`);
      s.id = id;
      say(`${s.pattern} added${s.script ? "" : " (no Worker)"}`);
    }
    if (s.script) await failOpen(zone, s, api, say);
  }
  const off = plan(wanted(client, worker), await routesOn(zone, api)).filter((s) => s.do !== "keep");
  if (off.length) throw new Error(`read back, ${off.map((s) => s.pattern).join(", ")} is not as it should be`);
  say("his routes are in place and read back");
}

// dry: only look, and say what a preview or live run would do.
async function lookOne(client, zone, api, worker, say) {
  const have = await routesOn(zone, api);
  const steps = plan(wanted(client, worker), have);
  say(`zone ${zone.name} found, ${have.length} route${have.length === 1 ? "" : "s"} on it`);
  for (const s of steps) {
    if (s.do === "create") say(`${s.pattern}: missing, a preview or live run adds it`);
    else if (s.do === "conflict") say(`${s.pattern}: already goes to ${s.held}, left alone`);
    else say(`${s.pattern}: in place${!s.script ? "" : s.failOpen === true ? ", fail open" : s.failOpen === false ? ", not fail open yet: a preview or live run sets it" : ", fail open not shown in the list"}`);
  }
  for (const h of have) if (!steps.some((s) => s.pattern === h.pattern)) say(`other route on the zone: ${h.pattern} to ${h.script || "no Worker"}`);
  const held = steps.filter((s) => s.do === "conflict");
  if (held.length) throw new Error(held.map((s) => `${s.pattern} already goes to ${s.held}`).join("; "));
}

// The run's clients, one by one. One client's trouble never stops another's. bad: [domain, reason] for each client
// who is not as he should be.
export async function routes({ mode, domains = [], clients = [], token, fetchFn = fetch, wait = sleep, worker = WORKER }) {
  if (!MODES.includes(mode)) throw new Error("the mode must be dry, preview or live");
  const tok = String(token || "").replace(/\s+/g, "");
  if (!tok) throw new Error("the Cloudflare token is not set, so no route can be read or set");
  const api = apiOf(fetchFn, tok, wait);
  const set = mode !== "dry";
  const lines = [], bad = [];
  for (const raw of domains) {
    const d = String(raw || "").trim().toLowerCase();
    const client = isDomain(d) ? (clients || []).find((c) => c && c.domain === d) : null;
    if (!client) continue;
    const say = (s) => lines.push(`${d}: ${s}`);
    try {
      const zone = await zoneOf(d, api);
      if (!zone) throw new Error(`no Cloudflare zone for ${d} can be seen with the bot's key`);
      for (const h of [d, ...(client.aliases || [])]) if (h !== zone.name && !h.endsWith(`.${zone.name}`)) throw new Error(`${h} is not inside the zone ${zone.name}`);
      await (set ? setOne : lookOne)(client, zone, api, worker, say);
    } catch (e) {
      const text = `his routes could not be ${set ? "set" : "checked"}: ${oneLine(String((e && e.message) || e), 500)}`;
      say(text);
      bad.push([d, text]);
    }
  }
  return { lines, bad };
}

async function main() {
  const env = process.env;
  const mode = String(env.BLOG_MODE || "").trim().toLowerCase();
  if (!MODES.includes(mode)) { console.error("usage: BLOG_MODE=dry|preview|live node blog/routes.mjs"); process.exitCode = 2; return; }
  const domains = String(env.BLOG_DOMAINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const res = await routes({ mode, domains, clients: readClients(env.BLOG_CLIENTS || undefined), token: env.CLOUDFLARE_API_TOKEN });
  const lines = res.lines.length ? res.lines : ["no client is in this run"];
  for (const l of lines) console.log(l);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `### Blog: routes\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\n`);
  // A client whose routes could not be set cannot be reached on his own address: raised with the run.
  if (mode !== "dry" && res.bad.length) {
    const dir = env.BLOG_NOTES || path.join(process.cwd(), "blog-notes");
    fs.mkdirSync(dir, { recursive: true });
    for (const [d, text] of res.bad) fs.appendFileSync(path.join(dir, "urgent.txt"), `${oneLine(`${d}: ${text}`, 600)}\n`);
  }
  if (res.bad.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`the routes step stopped: ${oneLine(String((e && e.message) || e), 400)}`); process.exitCode = 1; });
}
