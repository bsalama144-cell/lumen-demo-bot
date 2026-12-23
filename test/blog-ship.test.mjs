// The ship job (blog/run-ship.mjs, design 7.4 steps 5 to 10): who gets a post in this run, the write job's handoff
// taken in, the pages built, the deploy proven from outside, the client told once, and a failure raised once.
// GoHighLevel, the client sites and the deployed Worker are stand-ins. The pages are really built.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { who, take, render, prove, signal, fail, rolled, previewKey, cleanPost, lastOf, liveVersion, before } from "../blog/run-ship.mjs";
import { readSite } from "../blog/site.mjs";
import { TAGS, CRONS, LATER, FOOTER_LINK, FIELD_IDS, BARAA_CONTACT } from "../blog/config.mjs";
import { fileOf, makeWeek, writeWeek, readWeek, writeJson, readJson } from "../blog/state.mjs";
import { mergeSitemap, PASS_HEADER } from "../blog-worker/src/logic.js";
import { goodPost, fakeFetch, siteRoutes } from "./blog-fixtures.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "blog-ship-"));
const NOW = new Date("2026-12-07T15:30:00Z");   // Monday, 10:30 AM in New York
const WEEK = "2026-12-07", LAST = "2026-11-30", TODAY = "2026-12-07";
const A = "acmetint.example", B = "otherco.example";
const CA = { domain: A, aliases: ["www.acmetint.example"], contactId: "contactAAAA0000001", shellPath: "/car-tinting/", footerList: 1, staticDirs: ["/styles/*"], otherTowns: [] };
const CB = { domain: B, aliases: [], contactId: "contactBBBB0000002", shellPath: "/car-tinting/", footerList: 1, staticDirs: [], otherTowns: [] };
const CLIENTS = [CA, CB];
const BARAA = "contactBaraa000009";
const IDS = { title: "fldTitle00001", link: "fldLink000001", facebook: "fldFacebook01", instagram: "fldInstagram1" };
const TOKEN = "cf-token-for-tests-000000000000";
const KEY = previewKey(TOKEN);
const PV = "https://lumen-blog.acct.workers.dev";
const HOME_TITLE = "Window Tinting in Springfield, OR | Acme Tint";
const POST = goodPost();
const OLD = goodPost({ slug: "how-to-wash-a-tinted-car", h1: "How to wash a tinted car", title: "How to Wash a Tinted Car", keyword: "can you wash a car after tinting" });
const DRAFT = goodPost({ slug: "is-ceramic-tint-right-for-you", h1: "Is ceramic tint right for you", title: "Is Ceramic Tint Right for You", keyword: "is ceramic tint right for me" });
const linkOf = (domain, post) => `https://${domain}/blog/${post.slug}/`;
const pick = (w, ...keys) => Object.fromEntries(keys.map((k) => [k, w[k]]));
const slugs = (dir) => (fs.existsSync(path.join(dir, "blog")) ? fs.readdirSync(path.join(dir, "blog"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : []);

// ---------- stand-ins ----------

// Each client's own site: the fixture site under his domain.
const routesFor = (domain) => Object.fromEntries(Object.entries(siteRoutes()).map(([u, body]) => [u.replaceAll(A, domain), body.replaceAll(A, domain)]));
const siteReader = (down = []) => async (domain) => { if (down.includes(domain)) throw new Error("the site could not be read (503)"); return readSite(domain, fakeFetch(routesFor(domain))); };
const withLink = (html) => html.replace('<li><a href="#contact">Contact</a></li>', `<li><a href="#contact">Contact</a></li>${FOOTER_LINK}`);

// The deployed Worker, as far as the proof can tell: it serves what the build wrote, for the sites the build marked live,
// adds the link to a site's own pages, stands aside for the pass header, and shows the preview only with the cookies.
// over: { address: answer | (headers) => answer or undefined } replaces single answers.
function edge(w, over = {}) {
  const asked = [];
  const fn = async (url, init = {}) => {
    const u = new URL(String(url)), headers = { ...(init.headers || {}) };
    asked.push({ url: String(url), headers });
    const answer = (status, body = "", type = "text/html; charset=utf-8") => ({ status, ok: status < 400, url: String(url), headers: { get: (k) => (k.toLowerCase() === "content-type" ? type : null) }, text: async () => body });
    let forced = over[String(url)];
    if (typeof forced === "function") forced = forced(headers);
    if (forced !== undefined) return typeof forced === "string" ? answer(200, forced) : answer(forced.status, forced.body || "");
    const hosts = readJson(w.hostsFile, {});
    let domain = u.hostname, files = null;
    if (u.origin === PV) {
      const m = /(?:^|;\s*)lbs=([a-z0-9.-]+)/.exec(headers.cookie || "");
      if (!m || !(headers.cookie || "").includes(`lbk=${KEY}`) || !hosts[m[1]]) return answer(404, "Not found");
      domain = m[1]; files = path.join(w.distDir, "_preview", domain);
    } else if (hosts[domain] && hosts[domain].live === true && headers[PASS_HEADER] !== "pass") files = path.join(w.distDir, domain);
    const own = routesFor(domain)[`https://${domain}${u.pathname}`];
    const read = (rel) => { try { return fs.readFileSync(path.join(files, rel), "utf8"); } catch { return null; } };
    if (files) {
      const post = /^\/blog\/([a-z0-9-]+)\/$/.exec(u.pathname);
      const file = u.pathname === "/blog/" ? read("blog/index.html") : post ? read(`blog/${post[1]}/index.html`) : u.pathname === "/feed.xml" ? read("feed.xml") : null;
      if (file) return answer(200, file, u.pathname === "/feed.xml" ? "application/rss+xml; charset=utf-8" : undefined);
      if (u.pathname === "/sitemap.xml" && own) { const add = read("sitemap-entries.xml"); return answer(200, (add && mergeSitemap(own, add)) || own, "application/xml"); }
      if (own && !u.pathname.endsWith(".xml")) return answer(200, withLink(own));
    }
    return own === undefined ? answer(404, "<html><body>Not found</body></html>") : answer(200, own, /^\s*<\?xml/.test(own) ? "application/xml" : undefined);
  };
  fn.asked = asked;
  return fn;
}

// GoHighLevel: contacts by id, each { phone, email, dnd, tags, fields }. refuse: { "POST /contacts/<id>/notes": [500] }.
function ghl(contacts = {}, refuse = {}) {
  const calls = [];
  const state = new Map(Object.entries(contacts).map(([id, c]) => [id, { phone: c.phone ?? "+15415550134", email: c.email ?? "owner@example.com", dnd: c.dnd, tags: new Set(c.tags || []), fields: new Map(Object.entries(c.fields || {})), notes: [] }]));
  const call = async (method, p, body) => {
    calls.push([method, p, body ?? null]);
    const left = refuse[`${method} ${p}`];
    if (left && left.length) throw Object.assign(new Error(`GoHighLevel answered ${left[0]} (${method} /contacts/ID)`), { status: left.shift() });
    const m = /^\/contacts\/([A-Za-z0-9]+)(?:\/(tags|notes))?$/.exec(p);
    const c = m && state.get(m[1]);
    if (!c) throw Object.assign(new Error(`GoHighLevel answered 404 (${method} /contacts/ID)`), { status: 404 });
    if (!m[2] && method === "GET") return { contact: { id: m[1], phone: c.phone, email: c.email, dnd: c.dnd, tags: [...c.tags], customFields: [...c.fields].map(([id, value]) => ({ id, value })) } };
    if (!m[2] && method === "PUT") { for (const f of body.customFields) c.fields.set(f.id, f.field_value); return {}; }
    if (m[2] === "tags") { for (const t of body.tags) { if (method === "DELETE") c.tags.delete(t); else c.tags.add(t); } return {}; }
    if (m[2] === "notes") { c.notes.push(body.body); return {}; }
    return {};
  };
  return { call, calls, of: (id) => state.get(id), order: () => calls.map((c) => `${c[0]} ${c[1]}`) };
}

function world() {
  const dataDir = tmp(), distDir = path.join(tmp(), "dist"), notesDir = tmp(), incomingDir = tmp(), hostsFile = path.join(tmp(), "hosts.json");
  const base = { dataDir, notesDir, clients: CLIENTS, now: NOW };
  const w = {
    dataDir, distDir, notesDir, incomingDir, hostsFile,
    // A week at a given state. A failed week takes its reason from over.reason.
    week(domain, state, post = POST, over = {}, id = WEEK) {
      const start = state === "failed" ? makeWeek(id, { state: "failed", reason: over.reason || "the writer gave up" }) : { ...makeWeek(id, { state: "written", post }), state, publishedAt: state === "written" ? "" : id };
      writeWeek(dataDir, domain, { ...start, ...over });
    },
    draft: (domain, post = DRAFT) => writeJson(fileOf.draft(dataDir, domain), { writtenAt: "2026-12-05T20:00:00.000Z", post }),
    hand: (domain, body) => writeJson(path.join(incomingDir, `${domain}.json`), { domain, ...body }),
    notes: (name) => { try { return fs.readFileSync(path.join(notesDir, `${name}.txt`), "utf8").trim().split("\n"); } catch { return []; } },
    built: () => readJson(path.join(notesDir, "built.json")),
    take: (args = {}) => take({ ...base, incomingDir, mode: "live", domains: [A, B], ...args }),
    render: (args = {}) => render({ ...base, distDir, hostsFile, mode: "live", ...args, deps: { readSiteFn: siteReader(), shapeFn: async () => [], wait: async () => {}, log: () => {}, ...(args.deps || {}) } }),
    prove: (args = {}) => prove({ ...base, mode: "live", domains: [A, B], previewOrigin: PV, key: KEY, ...args, deps: { fetchFn: edge(w), waitMs: 0, ...(args.deps || {}) } }),
    signal: (args = {}) => signal({ ...base, mode: "live", to: "client", domains: [A, B], baraa: BARAA, previewOrigin: PV, key: KEY, ids: IDS, wait: async () => {}, ...args }),
    fail: (args = {}) => fail({ ...base, mode: "live", domains: [A, B], last: false, results: {}, baraa: BARAA, ...args }),
  };
  return w;
}

// ---------- who ----------

test("a scheduled run is for every tagged client, live, with the client told, and only the day's last run is marked last", async () => {
  const g = ghl({ [CA.contactId]: { tags: ["paying", "Blog-Weekly"] }, [CB.contactId]: { tags: ["paying"] } });
  const first = await who({ event: "schedule", cron: CRONS[0], inputs: { client: B, mode: "dry", signal: "none" }, clients: CLIENTS, call: g.call });
  assert.deepEqual(pick(first, "domains", "mode", "rewrite", "adopt", "signal", "last"), { domains: [A], mode: "live", rewrite: false, adopt: false, signal: "client", last: false });
  assert.deepEqual(g.order(), [`GET /contacts/${CA.contactId}`, `GET /contacts/${CB.contactId}`]);
  assert.equal((await who({ event: "schedule", cron: CRONS.at(-1), clients: CLIENTS, call: g.call })).last, true);
  assert.equal((await who({ event: "schedule", cron: CRONS[1], clients: CLIENTS, call: g.call })).last, false);
  assert.deepEqual(CRONS, ["23 10 * * 1", "23 11 * * 1", "23 13 * * 1"]);
});

test("a start on the clock is the day's last unless it is one of Monday's earlier ones, so a cron line the job does not know never holds a reason back", async () => {
  assert.equal(lastOf("schedule", CRONS[0]), false);
  assert.equal(lastOf("schedule", ` ${CRONS[1]} `), false);
  assert.equal(lastOf("schedule", CRONS[2]), true);
  // GitHub hands the job the cron line that fired. Should it ever word that line another way, every run counts as the last.
  for (const odd of ["", "23 13 * * 1 America/New_York", "0 9 * * 1", undefined, null]) assert.equal(lastOf("schedule", odd), true, String(odd));
  assert.equal(lastOf("push", CRONS[0]), true);
  assert.equal(lastOf("workflow_dispatch", ""), true);
  assert.equal(lastOf("", CRONS[0]), true);
  assert.equal((await who({ event: "schedule", cron: "not a line the job knows", clients: [] })).last, true);
});

test("a Monday start from Cloudflare's clock is a Monday start in every way, and a start line it does not know is refused", async () => {
  const g = ghl({ [CA.contactId]: { tags: ["paying", "Blog-Weekly"] }, [CB.contactId]: { tags: ["paying"] } });
  // The hook Worker sends GitHub the event blog-weekly with the start's own line, at the three New York starts.
  const first = await who({ event: "repository_dispatch", cron: CRONS[0], inputs: { client: B, mode: "dry", signal: "none" }, clients: CLIENTS, call: g.call });
  assert.deepEqual(pick(first, "domains", "mode", "rewrite", "adopt", "signal", "last"), { domains: [A], mode: "live", rewrite: false, adopt: false, signal: "client", last: false });
  assert.equal((await who({ event: "repository_dispatch", cron: CRONS[1], clients: CLIENTS, call: g.call })).last, false);
  assert.equal((await who({ event: "repository_dispatch", cron: ` ${CRONS.at(-1)} `, clients: CLIENTS, call: g.call })).last, true);
  assert.equal(lastOf("repository_dispatch", CRONS[0]), false);
  assert.equal(lastOf("repository_dispatch", CRONS.at(-1)), true);
  // Only the Worker sends this event. A line that is not one of the blog's starts is a fault, never a live run for everyone.
  for (const odd of ["", "0 9 * * 1", "23 13 * * 1 America/New_York", undefined]) {
    await assert.rejects(who({ event: "repository_dispatch", cron: odd, clients: CLIENTS, call: g.call }), /a start from Cloudflare's clock must name one of the blog's starts/, String(odd));
  }
});

test("a start from Tuesday to Friday is a live run for every tagged client too, and it is that day's last", async () => {
  assert.equal(LATER, "23 10 * * 2-5");
  const g = ghl({ [CA.contactId]: { tags: ["paying", "Blog-Weekly"] }, [CB.contactId]: { tags: ["paying"] } });
  for (const event of ["schedule", "repository_dispatch"]) {
    const run = await who({ event, cron: LATER, inputs: { client: B, mode: "dry", signal: "none" }, clients: CLIENTS, call: g.call });
    assert.deepEqual(pick(run, "domains", "mode", "rewrite", "adopt", "signal", "last"), { domains: [A], mode: "live", rewrite: false, adopt: false, signal: "client", last: true }, event);
    assert.equal(lastOf(event, LATER), true, event);
  }
});

test("for all clients, one whose contact cannot be read is left out, and none readable stops the run", async () => {
  const g = ghl({ [CB.contactId]: { tags: [TAGS.weekly] } });   // the other client's contact is not there: 404
  const res = await who({ event: "workflow_dispatch", inputs: { client: "all", mode: "live", signal: "client" }, clients: CLIENTS, call: g.call });
  assert.deepEqual(res.domains, [B]);
  assert.match(res.lines.join("\n"), /acmetint\.example: his contact could not be read \(GoHighLevel answered 404\), so he is left out of this run/);
  await assert.rejects(who({ event: "workflow_dispatch", inputs: { client: "all" }, clients: CLIENTS, call: ghl({}).call }), /no client's contact could be read/);
  await assert.rejects(who({ event: "workflow_dispatch", inputs: { client: "all" }, clients: CLIENTS }), /the GoHighLevel key is not set/);
  assert.deepEqual((await who({ event: "workflow_dispatch", inputs: { client: "all" }, clients: [] })).domains, [], "an empty client list is an empty run, not an error");
});

test("one named client is kept without the tag check, and a name not on the list stops the run", async () => {
  const g = ghl({});
  const res = await who({ event: "workflow_dispatch", inputs: { client: ` ${B.toUpperCase()} `, mode: "preview", signal: "baraa", rewrite: "true" }, clients: CLIENTS, call: g.call });
  assert.deepEqual(pick(res, "domains", "mode", "rewrite", "adopt", "signal", "last"), { domains: [B], mode: "preview", rewrite: true, adopt: false, signal: "baraa", last: true });
  assert.deepEqual(g.calls, [], "GoHighLevel is not asked");
  await assert.rejects(who({ event: "workflow_dispatch", inputs: { client: "nobody.example" }, clients: CLIENTS }), /nobody\.example is not on the client list/);
  await assert.rejects(who({ event: "workflow_dispatch", inputs: { client: "a b\nmode=live" }, clients: CLIENTS }), /the client must be all or a domain on the client list/);
});

test("with nothing asked, a run by hand is a dry run for everyone that tells nobody", async () => {
  const g = ghl({ [CA.contactId]: { tags: [TAGS.weekly] }, [CB.contactId]: { tags: [TAGS.weekly] } });
  const res = await who({ event: "workflow_dispatch", inputs: {}, clients: CLIENTS, call: g.call });
  assert.deepEqual(pick(res, "domains", "mode", "rewrite", "adopt", "signal", "last"), { domains: [A, B], mode: "dry", rewrite: false, adopt: false, signal: "none", last: true });
});

test("a run asked for through the trigger file takes its answers from that file", async () => {
  const res = await who({ event: "push", trigger: { client: A, mode: "live", rewrite: false, adopt: true, signal: "client", run: 3 }, inputs: { mode: "dry" }, clients: CLIENTS });
  assert.deepEqual(pick(res, "domains", "mode", "adopt", "signal", "last"), { domains: [A], mode: "live", adopt: true, signal: "client", last: true });
  await assert.rejects(who({ event: "push", trigger: null, clients: CLIENTS }), /the trigger file \(blog\/trigger\.json\) could not be read/);
  await assert.rejects(who({ event: "push", trigger: [1], clients: CLIENTS }), /the trigger file \(blog\/trigger\.json\) could not be read/);
});

test("answers that do not fit together stop the run before anything is written", async () => {
  const bad = (inputs, re) => assert.rejects(who({ event: "workflow_dispatch", inputs: { client: A, ...inputs }, clients: CLIENTS }), re);
  await bad({ mode: "publish" }, /the mode must be dry, preview or live/);
  await bad({ mode: "live", signal: "everyone" }, /the signal must be client, baraa or none/);
  await bad({ mode: "preview", signal: "client" }, /only a live run tells the client/);
  await bad({ mode: "live", signal: "baraa" }, /only a preview run sends Baraa the sample/);
  await bad({ mode: "dry", adopt: true }, /only a live run takes the draft as the week's post/);
  await bad({ mode: "dry", rewrite: "maybe" }, /rewrite must be true or false/);
  await assert.rejects(who({ event: "release", clients: CLIENTS }), /started in a way the blog job does not know/);
});

// ---------- the preview key and the command line ----------

test("the preview key is made from the Cloudflare token and never changes for one token", () => {
  assert.match(KEY, /^[0-9a-f]{32}$/);
  assert.equal(previewKey(` ${TOKEN}\n`), KEY);
  assert.notEqual(previewKey(`${TOKEN}1`), KEY);
  assert.throws(() => previewKey(""), /the Cloudflare token is not set/);
  assert.throws(() => previewKey("short"), /the Cloudflare token is not set/);
});

test("the command line: who writes its answers as outputs, key writes the secrets file and prints no key", () => {
  const script = fileURLToPath(new URL("../blog/run-ship.mjs", import.meta.url));
  const dir = tmp(), out = path.join(dir, "out.txt"), secrets = path.join(dir, "secrets.json"), list = path.join(dir, "clients.json");
  writeJson(list, CLIENTS);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, BLOG_CLIENTS: list, BLOG_NOTES: path.join(dir, "notes") };
  const run = (args, more = {}) => spawnSync(process.execPath, [script, ...args], { env: { ...env, ...more }, encoding: "utf8" });

  const asked = run(["who", out], { BLOG_EVENT: "workflow_dispatch", BLOG_CLIENT: A, BLOG_MODE: "preview", BLOG_SIGNAL: "baraa", BLOG_REWRITE: "true" });
  assert.equal(asked.status, 0, asked.stderr);
  assert.equal(fs.readFileSync(out, "utf8"), `domains=${A}\nmode=preview\nrewrite=true\nadopt=false\nsignal=baraa\nlast=true\n`);

  const unknown = run(["who", out], { BLOG_EVENT: "workflow_dispatch", BLOG_CLIENT: "nobody.example" });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /nobody\.example is not on the client list/);

  const key = run(["key", secrets], { CLOUDFLARE_API_TOKEN: TOKEN });
  assert.equal(key.status, 0, key.stderr);
  assert.deepEqual(readJson(secrets), { PREVIEW_KEY: KEY });
  assert.equal(fs.statSync(secrets).mode & 0o777, 0o600);
  assert.equal((key.stdout + key.stderr).includes(KEY), false);
  const noToken = run(["key", secrets]);
  assert.equal(noToken.status, 1);
  assert.match(noToken.stderr, /the Cloudflare token is not set/);

  const data = path.join(dir, "data"), incoming = path.join(dir, "incoming");
  fs.mkdirSync(data); fs.mkdirSync(incoming);
  writeJson(path.join(incoming, `${A}.json`), { kind: "draft", domain: A, post: DRAFT });
  const took = run(["take", data, incoming], { BLOG_DOMAINS: A, BLOG_MODE: "preview" });
  assert.equal(took.status, 0, took.stderr);
  assert.match(took.stdout, /acmetint\.example: the draft is in/);
  assert.deepEqual(readJson(fileOf.draft(data, A)).post, DRAFT);

  for (const args of [[], ["publish"], ["take", data], ["render"], ["who"]]) assert.equal(run(args).status, 2, args.join(" "));
  assert.equal(run(["take", data, incoming], { BLOG_DOMAINS: A, BLOG_MODE: "publish" }).status, 2);
});

// ---------- the version that is live before a deploy ----------

const VERSION = "023e105f-2a42-4f8b-a1c1-73f6a2a30c0f", OLDER = "9d2c6a1e-0b7f-4c55-8a3e-5f1b2c3d4e5f";
// Cloudflare's deployments list. answers: one [status, body] per request, the last one repeating. Status 0 is no answer at all.
function cloudflare(...answers) {
  const asked = [];
  const fn = async (url, init = {}) => {
    const [status, body] = answers[Math.min(asked.length, answers.length - 1)];
    asked.push({ url: String(url), headers: { ...(init.headers || {}) } });
    if (status === 0) throw new Error(`fetch failed for ${TOKEN}`);
    return { status, ok: status < 400, json: async () => body, text: async () => JSON.stringify(body) };
  };
  fn.asked = asked;
  return fn;
}
const deployments = (...lists) => ({ success: true, result: { deployments: lists.map((versions, i) => ({ id: `deployment-${i}`, strategy: "percentage", versions })) } });
const full = (id) => [{ percentage: 100, version_id: id }];
const live = (fetchFn, over = {}) => liveVersion({ accountId: "acct123", token: TOKEN, fetchFn, wait: async () => {}, ...over });

test("the version live now is read from Cloudflare before a deploy: the first deployment in its list", async () => {
  const cf = cloudflare([200, deployments(full(VERSION), full(OLDER))]);
  assert.deepEqual(await live(cf), { id: VERSION });
  assert.equal(cf.asked.length, 1);
  assert.equal(cf.asked[0].url, "https://api.cloudflare.com/client/v4/accounts/acct123/workers/scripts/lumen-blog/deployments");
  assert.equal(cf.asked[0].headers.authorization, `Bearer ${TOKEN}`);
});

test("no Worker yet, or one that was never deployed, is a first deploy with nothing to go back to", async () => {
  assert.deepEqual(await live(cloudflare([404, { success: false, errors: [{ code: 10007 }] }])), { first: true });
  assert.deepEqual(await live(cloudflare([200, deployments()])), { first: true });
});

test("a live version that cannot be read stops the deploy: nothing goes out without a way back", async () => {
  const cases = [
    [cloudflare([500, {}]), /^the blog Worker's live version could not be read \(Cloudflare answered 500\), so nothing is deployed$/, 3],
    [cloudflare([403, { success: false }]), /\(Cloudflare answered 403\), so nothing is deployed$/, 1],
    [cloudflare([0]), /\(Cloudflare could not be reached\), so nothing is deployed$/, 3],
    [cloudflare([200, { success: true, result: null }]), /\(Cloudflare's answer was not in the shape expected\), so nothing is deployed$/, 1],
    [cloudflare([200, deployments([{ percentage: 50, version_id: VERSION }, { percentage: 50, version_id: OLDER }])]), /\(the Worker is split between versions\), so nothing is deployed$/, 1],
    [cloudflare([200, deployments(full('x"; rm -rf . #'))]), /\(Cloudflare's answer was not in the shape expected\), so nothing is deployed$/, 1],
  ];
  for (const [cf, re, asks] of cases) {
    await assert.rejects(live(cf), (e) => { assert.match(e.message, re); assert.equal(e.message.includes(TOKEN), false, "the token is never in the reason"); return true; });
    assert.equal(cf.asked.length, asks, String(re));
  }
  await assert.rejects(live(cloudflare([200, deployments()]), { token: " " }), { message: "the Cloudflare token is not set, so the blog Worker's live version cannot be read" });
  await assert.rejects(live(cloudflare([200, deployments()]), { accountId: "" }), { message: "the Cloudflare account is not set, so the blog Worker's live version cannot be read" });
});

test("a read that fails once is asked again before the deploy is given up", async () => {
  const waits = [];
  const cf = cloudflare([502, {}], [0], [200, deployments(full(VERSION))]);
  assert.deepEqual(await live(cf, { wait: async (ms) => { waits.push(ms); } }), { id: VERSION });
  assert.equal(cf.asked.length, 3);
  assert.deepEqual(waits, [2000, 4000]);
});

test("before a deploy, the live version is written down for the step that may have to go back to it", async () => {
  const out = path.join(tmp(), "out.txt");
  fs.writeFileSync(out, "pages=3\n");
  const res = await before({ outFile: out, accountId: "acct123", token: TOKEN, fetchFn: cloudflare([200, deployments(full(VERSION))]), wait: async () => {} });
  assert.equal(fs.readFileSync(out, "utf8"), `pages=3\nprev=${VERSION}\n`, "added to the step's answers, not written over them");
  assert.equal(res.prev, VERSION);
  assert.match(res.lines.join("\n"), new RegExp(`the version live now is ${VERSION}: a failed proof goes back to it`));

  const first = path.join(tmp(), "out.txt");
  const none = await before({ outFile: first, accountId: "acct123", token: TOKEN, fetchFn: cloudflare([404, {}]), wait: async () => {} });
  assert.equal(fs.readFileSync(first, "utf8"), "prev=\n");
  assert.equal(none.prev, "");
  assert.match(none.lines.join("\n"), /has never been deployed, so there is nothing to go back to/);

  const stopped = path.join(tmp(), "out.txt");
  await assert.rejects(before({ outFile: stopped, accountId: "acct123", token: TOKEN, fetchFn: cloudflare([403, {}]), wait: async () => {} }), /so nothing is deployed/);
  assert.equal(fs.existsSync(stopped), false);
});

test("the command line: no deploy starts without the live version, and the alerts step knows a Monday start when the who job said nothing", () => {
  const script = fileURLToPath(new URL("../blog/run-ship.mjs", import.meta.url));
  const dir = tmp(), out = path.join(dir, "out.txt"), list = path.join(dir, "clients.json"), data = path.join(dir, "data");
  writeJson(list, CLIENTS);
  fs.mkdirSync(data);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, BLOG_CLIENTS: list, BLOG_NOTES: path.join(dir, "notes") };
  const run = (args, more = {}) => spawnSync(process.execPath, [script, ...args], { env: { ...env, ...more }, encoding: "utf8" });

  const before = run(["before", out], { CLOUDFLARE_ACCOUNT_ID: "acct123" });
  assert.equal(before.status, 1);
  assert.match(before.stderr, /the ship job stopped: the Cloudflare token is not set, so the blog Worker's live version cannot be read/);
  assert.equal(fs.existsSync(out), false, "and no answer is written for the deploy step");
  assert.equal(run(["before"]).status, 2);

  // The who job stopped before it could say what the run is. A Monday start is a live run all the same: an alert is owed.
  for (const event of ["schedule", "repository_dispatch"]) {
    const monday = run(["fail", data], { BLOG_EVENT: event, BLOG_CRON: CRONS.at(-1), BLOG_RESULTS: '{"who":"failure","write":"skipped","ship":"skipped"}' });
    assert.equal(monday.status, 1, event);
    assert.match(monday.stderr, /the GoHighLevel key is not set, so no alert can be raised/, event);
  }
  // A run somebody started by hand is theirs to watch: its lines, and no alert.
  for (const event of ["push", "workflow_dispatch"]) {
    const byHand = run(["fail", data], { BLOG_EVENT: event, BLOG_RESULTS: '{"who":"failure","write":"skipped","ship":"skipped"}' });
    assert.equal(byHand.status, 0, byHand.stderr);
    assert.match(byHand.stdout, /the whole run: the who job did not finish \(the run on GitHub has the detail\)/);
  }
  // What the who job did say always wins.
  const said = run(["fail", data], { BLOG_EVENT: "schedule", BLOG_CRON: CRONS.at(-1), BLOG_MODE: "dry", BLOG_RESULTS: '{"ship":"failure"}' });
  assert.equal(said.status, 0, said.stderr);
});

// ---------- take ----------

test("live: a handed-over post becomes this week's post, at written, holding only what a post holds", () => {
  const w = world();
  w.hand(A, { kind: "week", week: WEEK, state: "written", post: { ...POST, extra: "<script>x</script>" }, scores: [], requests: 2, alerted: true, publishedAt: "1999-01-04" });
  writeJson(path.join(w.incomingDir, `${A}.pool.json`), { pulledAt: "2026-12-07T15:00:00.000Z", refills: 1, candidates: [{ text: "can you wash a car after tinting", kind: "question", junk: 1 }], junk: 1 });
  const res = w.take();
  assert.deepEqual(readWeek(w.dataDir, A, WEEK), { week: WEEK, state: "written", alerted: false, reason: "", publishedAt: "", post: POST });
  assert.deepEqual(readJson(fileOf.pool(w.dataDir, A)), { pulledAt: "2026-12-07T15:00:00.000Z", refills: 1, candidates: [{ text: "can you wash a car after tinting", kind: "question" }] });
  assert.match(res.lines.join("\n"), /acmetint\.example: this week's post is in \("Signs your window tint is failing"\)/);
  assert.equal(readWeek(w.dataDir, B, WEEK), null);
});

test("a pool's count of pulls about the client's focus is kept, and one that is no whole number turns the pool down", () => {
  const w = world();
  const hand = (over) => { writeJson(path.join(w.incomingDir, `${A}.pool.json`), { pulledAt: "2026-12-07T15:00:00.000Z", refills: 1, candidates: [], ...over }); w.take(); return readJson(fileOf.pool(w.dataDir, A)); };
  w.hand(A, { kind: "later", reason: "no usable search was found" });
  assert.deepEqual(hand({ focusRefills: 2 }), { pulledAt: "2026-12-07T15:00:00.000Z", refills: 1, focusRefills: 2, candidates: [] });
  for (const bad of ["2", -1, 1.5, 10001]) assert.equal(hand({ focusRefills: bad }).focusRefills, 2, `${bad}: the pool of before stays`);
});

test("live: a week the writer gave up on lands as failed, its reason in one plain line", () => {
  const w = world();
  w.hand(A, { kind: "week", week: WEEK, state: "failed", reason: "the post did not pass its checks.\nWhat was wrong last: the title is too long", requests: 8 });
  w.take();
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "alerted", "reason", "post"), { state: "failed", alerted: false, reason: "the post did not pass its checks. What was wrong last: the title is too long", post: null });
});

test("the write job's files are not trusted: anything that does not fit is refused, noted, and writes nothing", () => {
  const week = (over = {}) => ({ kind: "week", week: WEEK, state: "written", post: POST, ...over });
  const cases = [
    [week({ domain: B }), "live", /it names another site/],
    [week({ week: LAST }), "live", /it is for another week/],
    [week(), "preview", /a week's post can only come from a live run/],
    [{ kind: "draft", post: DRAFT }, "live", /a draft can only come from a dry or preview run/],
    [week({ state: "signalled" }), "live", /its state is not written or failed/],
    [week({ state: "failed", post: null, reason: " " }), "live", /it gives no reason/],
    [week({ post: { ...POST, slug: "../../etc" } }), "live", /the post is not in the shape a post must have/],
    [week({ post: { ...POST, service_url: "javascript:alert(1)" } }), "live", /the post is not in the shape a post must have/],
    [week({ post: { ...POST, sections: "none" } }), "live", /the post is not in the shape a post must have/],
    [week({ post: { ...POST, lead: "x".repeat(5000) } }), "live", /the post is not in the shape a post must have/],
    [week({ post: null }), "live", /the post is not in the shape a post must have/],
    [{ kind: "publish", post: POST }, "live", /it is not a kind the ship job knows/],
  ];
  for (const [body, mode, re] of cases) {
    const w = world();
    w.hand(A, body);
    const res = w.take({ mode });
    assert.match(res.lines.join("\n"), re);
    assert.match(w.notes(A).join("\n"), re, "the reason is kept for the failure step");
    assert.equal(readWeek(w.dataDir, A, WEEK), null);
    assert.equal(fs.existsSync(fileOf.draft(w.dataDir, A)), false);
  }
  const broken = world();
  fs.writeFileSync(path.join(broken.incomingDir, `${A}.json`), "{ not json");
  fs.writeFileSync(path.join(broken.incomingDir, `${A}.pool.json`), JSON.stringify({ pulledAt: 5, candidates: "x" }));
  assert.match(broken.take().lines.join("\n"), /it is not readable JSON/);
  assert.equal(fs.existsSync(fileOf.pool(broken.dataDir, A)), false, "a pool that is not a pool is not saved");
});

test("only the clients of this run are taken in", () => {
  const w = world();
  w.hand(A, { kind: "week", week: WEEK, state: "written", post: POST });
  w.hand(B, { kind: "week", week: WEEK, state: "written", post: OLD });
  writeJson(path.join(w.incomingDir, "evil.example.json"), { kind: "week", domain: "evil.example", week: WEEK, state: "written", post: POST });
  const res = w.take({ domains: [B, "evil.example", "../x"] });
  assert.equal(readWeek(w.dataDir, A, WEEK), null);
  assert.equal(readWeek(w.dataDir, B, WEEK).state, "written");
  assert.equal(fs.existsSync(path.join(w.dataDir, "evil.example")), false);
  assert.match(res.lines.join("\n"), /evil\.example: not on the client list, left alone/);
});

test("a week that already has a file is never written over", () => {
  const w = world();
  w.week(A, "failed", null, { reason: "the site could not be read (503)" });
  w.hand(A, { kind: "week", week: WEEK, state: "written", post: POST });
  const res = w.take();
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "failed");
  assert.match(res.lines.join("\n"), /this week already has a file/);
});

test("a new post may not take the address of an earlier one", () => {
  const w = world();
  w.week(A, "signalled", POST, {}, LAST);
  w.hand(A, { kind: "week", week: WEEK, state: "written", post: { ...OLD, slug: POST.slug } });
  const res = w.take();
  assert.equal(readWeek(w.dataDir, A, WEEK), null);
  assert.match(res.lines.join("\n"), /the new post's address is already taken by an earlier post/);
});

test("dry and preview: the handed-over draft becomes the one draft, and a reason or a put-off is noted with nothing stored", () => {
  for (const mode of ["dry", "preview"]) {
    const w = world();
    w.draft(A, OLD);
    w.hand(A, { kind: "draft", post: DRAFT, scores: [], requests: 2 });
    w.hand(B, { kind: "draft", reason: "the post did not pass its checks. What was wrong last: it names a price", requests: 8 });
    const res = w.take({ mode });
    assert.deepEqual(readJson(fileOf.draft(w.dataDir, A)), { writtenAt: NOW.toISOString(), post: DRAFT });
    assert.equal(fs.existsSync(fileOf.draft(w.dataDir, B)), false);
    assert.deepEqual(w.notes(B), ["the post did not pass its checks. What was wrong last: it names a price"]);
    assert.match(res.lines.join("\n"), /acmetint\.example: the draft is in \("Is ceramic tint right for you"\)/);
    assert.match(res.lines.join("\n"), /otherco\.example: no draft\. the post did not pass its checks/);
  }
  const later = world();
  later.hand(A, { kind: "later", reason: "Claude's usage limit was reached", requests: 1 });
  fs.writeFileSync(path.join(later.incomingDir, "run.txt"), "Claude's usage limit was reached\n");
  const res = later.take();
  assert.equal(readWeek(later.dataDir, A, WEEK), null, "nothing is decided about the week");
  assert.deepEqual(later.notes(A), ["Claude's usage limit was reached"]);
  assert.deepEqual(later.notes("run"), ["Claude's usage limit was reached"]);
  assert.match(res.lines.join("\n"), /acmetint\.example: put off to a later run\. Claude's usage limit was reached/);
});

test("adopt moves the draft into this week only when the week is empty", () => {
  const w = world();
  w.draft(A);
  const res = w.take({ adopt: true });
  assert.deepEqual(readWeek(w.dataDir, A, WEEK), { week: WEEK, state: "written", alerted: false, reason: "", publishedAt: "", post: DRAFT });
  assert.equal(fs.existsSync(fileOf.draft(w.dataDir, A)), false, "the draft is moved, not copied");
  assert.match(res.lines.join("\n"), /acmetint\.example: his draft is now this week's post \("Is ceramic tint right for you"\)/);

  const full = world();
  full.draft(A);
  full.week(A, "written", POST);
  full.take({ adopt: true });
  assert.deepEqual(readWeek(full.dataDir, A, WEEK).post, POST, "a week that has a post keeps it");
  assert.ok(fs.existsSync(fileOf.draft(full.dataDir, A)), "and the draft stays where it was");

  const off = world();
  off.draft(A);
  off.take({ adopt: false });
  assert.equal(readWeek(off.dataDir, A, WEEK), null);
  const dry = world();
  dry.draft(A);
  dry.take({ adopt: true, mode: "preview" });
  assert.equal(readWeek(dry.dataDir, A, WEEK), null, "outside a live run adopt means nothing");
  const other = world();
  other.draft(A);
  other.take({ adopt: true, domains: [B] });
  assert.equal(readWeek(other.dataDir, A, WEEK), null, "a client outside this run keeps his draft");
});

test("a post is taken apart and put together again: only its own parts, each of the right kind", () => {
  assert.deepEqual(cleanPost({ ...POST, more: 1, sections: POST.sections.map((s) => ({ ...s, hidden: "x" })) }), POST);
  const styled = (style) => cleanPost({ ...POST, sections: POST.sections.map((s, i) => { const { list_style, ...rest } = s; return i === 0 && style !== undefined ? { ...rest, list_style: style } : i === 0 ? rest : s; }) }).sections[0].list_style;
  assert.equal(styled("steps"), "steps", "numbered steps come through");
  for (const other of [undefined, "ticks", "numbers", 7, null, ["steps"]]) assert.equal(styled(other), "ticks", JSON.stringify(other));
  for (const bad of [null, [], "post", { ...POST, slug: "Has-Capitals" }, { ...POST, slug: "a".repeat(81) }, { ...POST, pattern: "made-up" }, { ...POST, service_url: "//evil.example/" }, { ...POST, service_url: "/a b/" },
    { ...POST, faq: [{ q: "Why?", a: 5 }] }, { ...POST, closing: { h2: "Next" } }, { ...POST, sections: [] }, { ...POST, caption_facebook: "" }]) assert.equal(cleanPost(bad), null);
});

// ---------- render ----------

test("live: this week's post is built into his public folder, in his site's look, and the look is saved", async () => {
  const w = world();
  w.week(A, "written");
  w.week(A, "signalled", OLD, {}, LAST);
  const res = await w.render();
  const pub = path.join(w.distDir, A);
  assert.deepEqual(slugs(pub), [OLD.slug, POST.slug].sort());
  const index = fs.readFileSync(path.join(pub, "blog/index.html"), "utf8");
  assert.ok(index.indexOf(`/blog/${POST.slug}/`) < index.indexOf(`/blog/${OLD.slug}/`), "the new post is listed first");
  assert.match(index, /<header class="site-header">/);
  assert.match(fs.readFileSync(path.join(pub, "blog", POST.slug, "index.html"), "utf8"), /<time datetime="2026-12-07">/, "a post not yet published is dated today, by New York's calendar");
  assert.match(index, /<time datetime="2026-11-30">/);
  assert.deepEqual(readJson(w.hostsFile), { [A]: { aliases: ["www.acmetint.example"], footerList: 1, live: true } });
  assert.deepEqual(w.built(), { week: WEEK, mode: "live", today: TODAY, clients: { [A]: { live: true, weeks: [WEEK, LAST], fresh: [WEEK], draft: false, homeTitle: HOME_TITLE, hasSitemap: true } } });
  const look = readJson(fileOf.shell(w.dataDir, A));
  assert.equal(look.savedAt, NOW.toISOString());
  assert.equal(look.site.origin, `https://${A}`);
  assert.equal(look.site.html, undefined, "the saved look keeps no page sources");
  assert.equal(res.pages, 3);
  assert.equal(res.deploy, true);
  assert.equal(fs.existsSync(path.join(w.distDir, "_preview")), false);
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "written", "building moves no week");
});

test("a preview or dry run never puts a written week or the draft in a public folder", async () => {
  for (const mode of ["preview", "dry"]) {
    const w = world();
    w.week(A, "written");
    w.week(A, "deployed", OLD, {}, LAST);
    w.draft(A);
    await w.render({ mode });
    const pub = path.join(w.distDir, A), pv = path.join(w.distDir, "_preview", A);
    assert.deepEqual(slugs(pub), [OLD.slug]);
    assert.deepEqual(slugs(pv), [DRAFT.slug, OLD.slug].sort());
    const index = fs.readFileSync(path.join(pv, "blog/index.html"), "utf8");
    assert.ok(index.indexOf(`/blog/${DRAFT.slug}/`) < index.indexOf(`/blog/${OLD.slug}/`), "the draft is the newest post on the preview");
    assert.equal(fs.readFileSync(path.join(pub, "blog/index.html"), "utf8").includes(DRAFT.slug), false);
    assert.deepEqual(w.built().clients[A], { live: true, weeks: [LAST], fresh: [], draft: true, homeTitle: HOME_TITLE, hasSitemap: true });
  }
});

test("a client with a draft and no post yet is listed for the preview only", async () => {
  const w = world();
  w.draft(A);
  const res = await w.render({ mode: "preview" });
  assert.deepEqual(readJson(w.hostsFile), { [A]: { aliases: ["www.acmetint.example"], footerList: 1, live: false } });
  assert.equal(fs.existsSync(path.join(w.distDir, A)), false);
  assert.deepEqual(slugs(path.join(w.distDir, "_preview", A)), [DRAFT.slug]);
  assert.deepEqual(pick(w.built().clients[A], "live", "weeks", "fresh", "draft"), { live: false, weeks: [], fresh: [], draft: true });
  assert.equal(res.pages, 2);
});

test("a client with nothing to show is not listed, and his site is not read", async () => {
  const w = world();
  w.week(A, "failed", null, { reason: "the site could not be read (503)" });
  const read = [];
  const res = await w.render({ deps: { readSiteFn: async (d) => { read.push(d); return siteReader()(d); } } });
  assert.deepEqual(readJson(w.hostsFile), {});
  assert.deepEqual(read, []);
  assert.equal(res.pages, 0);
  assert.deepEqual(w.built().clients, {});
});

test("one client's site cannot be read: the other is built, and the reason lands on his week", async () => {
  const w = world();
  w.week(A, "written");
  w.week(B, "written", OLD);
  const waits = [];
  const res = await w.render({ deps: { readSiteFn: siteReader([B]), wait: async (ms) => { waits.push(ms); } } });
  assert.deepEqual(slugs(path.join(w.distDir, A)), [POST.slug]);
  assert.equal(fs.existsSync(path.join(w.distDir, B)), false);
  assert.deepEqual(Object.keys(readJson(w.hostsFile)), [A]);
  assert.deepEqual(pick(readWeek(w.dataDir, B, WEEK), "state", "reason", "alerted"), { state: "written", reason: "his pages could not be built: the site could not be read (503)", alerted: false });
  assert.equal(readWeek(w.dataDir, A, WEEK).reason, "");
  assert.deepEqual(waits, [5000], "one more try after a moment");
  assert.match(res.lines.join("\n"), /otherco\.example: left out of this build\. his pages could not be built: the site could not be read \(503\)/);
});

test("a site that cannot be read just now is built from the look an earlier run saved", async () => {
  const w = world();
  w.week(A, "deployed", OLD, {}, LAST);
  await w.render();
  w.week(A, "written");
  const res = await w.render({ deps: { readSiteFn: siteReader([A]) } });
  assert.deepEqual(slugs(path.join(w.distDir, A)), [OLD.slug, POST.slug].sort());
  assert.equal(readWeek(w.dataDir, A, WEEK).reason, "");
  assert.match(res.lines.join("\n"), /acmetint\.example: his site could not be read just now \(the site could not be read \(503\)\)\. The look saved on 2026-12-07 is used/);
  assert.deepEqual(pick(w.built().clients[A], "live", "fresh", "homeTitle", "hasSitemap"), { live: true, fresh: [WEEK], homeTitle: HOME_TITLE, hasSitemap: true });
});

test("a shell page that lost its footer list fails loudly, and the saved look carries the blog meanwhile", async () => {
  const noList = async (domain) => {
    const routes = routesFor(domain);
    for (const u of Object.keys(routes)) routes[u] = routes[u].replaceAll('class="footer-list"', 'class="links"');
    return readSite(domain, fakeFetch(routes));
  };
  const fresh = world();
  fresh.week(A, "written");
  await fresh.render({ deps: { readSiteFn: noList } });
  assert.equal(fs.existsSync(path.join(fresh.distDir, A)), false);
  assert.match(readWeek(fresh.dataDir, A, WEEK).reason, /his pages could not be built: the footer list was not found on https:\/\/acmetint\.example\/car-tinting\//);

  const w = world();
  w.week(A, "deployed", OLD, {}, LAST);
  await w.render();
  const res = await w.render({ deps: { readSiteFn: noList } });
  assert.deepEqual(slugs(path.join(w.distDir, A)), [OLD.slug]);
  assert.match(res.lines.join("\n"), /the footer list was not found on https:\/\/acmetint\.example\/car-tinting\/\)\. The look saved on 2026-12-07 is used/);
});

test("new pages that fail a check are left out, the earlier posts stay up, and the week says why", async () => {
  const w = world();
  w.week(A, "deployed", OLD, {}, LAST);
  w.week(A, "written");
  const seen = [];
  const shapeFn = async (o) => { seen.push(o); return o.paths.includes(`/blog/${POST.slug}/`) ? [`/blog/${POST.slug}/ at 390px: the page is wider than the screen (500 against 390)`] : []; };
  const res = await w.render({ deps: { shapeFn } });
  const pub = path.join(w.distDir, A);
  assert.deepEqual(pick(seen[0], "origin", "distDir", "paths"), { origin: `https://${A}`, distDir: pub, paths: ["/blog/", `/blog/${POST.slug}/`] });
  assert.deepEqual(slugs(pub), [OLD.slug]);
  assert.equal(fs.readFileSync(path.join(pub, "blog/index.html"), "utf8").includes(POST.slug), false);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason"), { state: "written", reason: `his new pages did not pass the checks: /blog/${POST.slug}/ at 390px: the page is wider than the screen (500 against 390)` });
  assert.deepEqual(pick(w.built().clients[A], "live", "weeks", "fresh"), { live: true, weeks: [LAST], fresh: [] });
  assert.match(res.lines.join("\n"), /acmetint\.example: his new pages were left out/);

  const first = world();
  first.week(A, "written", { ...POST, service_url: "/gone/" });
  await first.render();
  assert.equal(fs.existsSync(path.join(first.distDir, A)), false);
  assert.deepEqual(readJson(first.hostsFile), {}, "with no post that can go up he is not listed");
  assert.match(readWeek(first.dataDir, A, WEEK).reason, /his new pages did not pass the checks: .*the link \/gone\/ is not a page of the site/);
});

test("an earlier post that no longer passes a check stays up, and the run says so", async () => {
  const w = world();
  w.week(A, "signalled", { ...OLD, service_url: "/gone/" }, {}, LAST);
  w.week(A, "written");
  const res = await w.render();
  assert.deepEqual(slugs(path.join(w.distDir, A)), [OLD.slug, POST.slug].sort());
  assert.equal(readWeek(w.dataDir, A, WEEK).reason, "", "the new post is not blamed for an old one");
  assert.deepEqual(w.built().clients[A].fresh, [WEEK]);
  assert.match(res.lines.join("\n"), /acmetint\.example: an earlier post no longer passes a check and stays up: .*the link \/gone\/ is not a page of the site/);
});

test("a draft whose pages fail a check is left off the preview, and the reason is noted", async () => {
  const w = world();
  w.week(A, "deployed", OLD, {}, LAST);
  w.draft(A, { ...DRAFT, service_url: "/gone/" });
  const res = await w.render({ mode: "preview" });
  assert.equal(fs.existsSync(path.join(w.distDir, "_preview", A)), false);
  assert.deepEqual(slugs(path.join(w.distDir, A)), [OLD.slug]);
  assert.deepEqual(pick(w.built().clients[A], "live", "draft"), { live: true, draft: false });
  assert.match(w.notes(A).join("\n"), /his draft's pages did not pass the checks: .*the link \/gone\/ is not a page of the site/);
  assert.match(res.lines.join("\n"), /acmetint\.example: his draft was left off the preview/);

  const taken = world();
  taken.week(A, "deployed", OLD, {}, LAST);
  taken.draft(A, { ...DRAFT, slug: OLD.slug });
  await taken.render({ mode: "preview" });
  assert.match(taken.notes(A).join("\n"), /his draft's address is already taken by one of his posts/);
  assert.equal(taken.built().clients[A].draft, false);
});

test("a client whose public posts cannot be built holds the whole deploy: his blog is never taken down by a build without it", async () => {
  const w = world();
  w.week(A, "signalled", OLD, {}, LAST);     // public, and no look of his site was ever saved
  w.week(B, "written");
  const res = await w.render({ deps: { readSiteFn: siteReader([A]) } });
  assert.deepEqual(res.held, [A]);
  assert.equal(res.deploy, false);
  assert.deepEqual(w.notes("urgent"), ["nothing was deployed: acmetint.example has posts up, and his pages could not be built (the site could not be read (503)). A deploy without them would take his blog down"]);
  assert.match(res.lines.join("\n"), /acmetint\.example: his posts are up but his pages could not be built \(the site could not be read \(503\)\)\. Nothing is deployed in this run/);
  assert.equal(readWeek(w.dataDir, B, WEEK).state, "written");

  const broken = world();
  broken.week(B, "written");
  fs.mkdirSync(path.join(broken.dataDir, A, "weeks"), { recursive: true });
  fs.writeFileSync(fileOf.week(broken.dataDir, A, LAST), "{ not json");
  const errors = [];
  const out = await broken.render({ deps: { log: (m) => errors.push(m) } });
  assert.deepEqual(out.held, [A], "data that cannot be read might hold public posts, so it holds the deploy as well");
  assert.equal(out.deploy, false);
  assert.equal(errors.length, 1, "the detail goes to the job log");

  const fine = world();
  fine.week(A, "written");
  const ok = await fine.render();
  assert.deepEqual(ok.held, []);
  assert.equal(ok.deploy, true);
  fine.week(A, "deployed", OLD, {}, LAST);
  const dry = await fine.render({ mode: "dry" });
  assert.equal(dry.pages, 2, "a dry run builds what is up");
  assert.equal(dry.deploy, false, "and never deploys");
  assert.equal((await fine.render({ mode: "preview" })).deploy, true);
  const empty = world();
  assert.equal((await empty.render()).deploy, false, "nothing to serve, nothing to deploy");
});

test("a waiting draft stays on the preview through a live run, so the private link keeps working", async () => {
  const w = world();
  w.week(A, "written");
  w.draft(A);
  await w.render();
  assert.deepEqual(slugs(path.join(w.distDir, A)), [POST.slug]);
  assert.deepEqual(slugs(path.join(w.distDir, "_preview", A)), [DRAFT.slug, POST.slug].sort());
  assert.deepEqual(pick(w.built().clients[A], "live", "fresh", "draft"), { live: true, fresh: [WEEK], draft: true });

  const bad = world();
  bad.week(A, "written");
  bad.draft(A, { ...DRAFT, service_url: "/gone/" });
  const res = await bad.render();
  assert.equal(fs.existsSync(path.join(bad.distDir, "_preview")), false);
  assert.match(res.lines.join("\n"), /acmetint\.example: his draft was left off the preview/);
  assert.deepEqual(bad.notes(A), [], "in a live run a draft's trouble is not noted as the week's");
  assert.equal(readWeek(bad.dataDir, A, WEEK).reason, "");
});

test("the browser check keeps its pictures per client when a folder is given, the draft's apart from the public pages", async () => {
  const seen = [];
  const shapeFn = async (o) => { seen.push({ dist: path.relative(w.distDir, o.distDir), shots: o.shots }); return []; };
  const w = world();
  w.week(A, "written");
  w.draft(A);
  const shots = path.join(tmp(), "shots");
  await w.render({ deps: { shapeFn, shots } });
  assert.deepEqual(seen, [{ dist: A, shots: path.join(shots, A) }, { dist: path.join("_preview", A), shots: path.join(shots, `${A}-draft`) }]);

  seen.length = 0;
  const plain = world();
  plain.week(A, "written");
  await plain.render({ deps: { shapeFn: async (o) => { seen.push(o.shots); return []; } } });
  assert.deepEqual(seen, [null], "and with no folder given, no picture is kept");
});

test("a build starts from an empty folder, so nothing of an earlier build is deployed by accident", async () => {
  const w = world();
  fs.mkdirSync(path.join(w.distDir, "stale.example", "blog"), { recursive: true });
  fs.writeFileSync(path.join(w.distDir, "stale.example", "blog", "index.html"), "old");
  w.week(A, "written");
  await w.render();
  assert.deepEqual(fs.readdirSync(w.distDir), [A]);
});

// ---------- prove ----------

test("live: a deployed post that proves moves to proven, with its date", async () => {
  const w = world();
  w.week(A, "written", POST, { reason: "his pages could not be built: the site could not be read (503)" });
  await w.render();
  const res = await w.prove();
  assert.equal(res.code, 0);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "publishedAt", "reason"), { state: "proven", publishedAt: TODAY, reason: "" });
  assert.match(res.lines.join("\n"), /acmetint\.example: proven/);
});

test("live: a post whose own proof fails stays at deployed with the reason, and nothing is taken back", async () => {
  const w = world();
  w.week(A, "written");
  await w.render();
  const res = await w.prove({ deps: { fetchFn: edge(w, { [`https://${A}/feed.xml`]: { status: 500 } }) } });
  assert.equal(res.code, 0);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "publishedAt", "reason"), { state: "deployed", publishedAt: TODAY, reason: "the post is up but did not pass its proof: the feed answered 500" });
  assert.deepEqual(w.notes("urgent"), []);
});

test("the roll back step adds its own outcome to the urgent note", () => {
  const w = world();
  rolled({ notesDir: w.notesDir, ok: true });
  assert.deepEqual(w.notes("urgent"), ["The blog Worker was taken back to its last version"]);
  const bad = world();
  fs.writeFileSync(path.join(bad.notesDir, "urgent.txt"), "a home page failed right after the deploy (acmetint.example: the home page answered 500)\n");
  rolled({ notesDir: bad.notesDir, ok: false });
  assert.deepEqual(bad.notes("urgent"), ["a home page failed right after the deploy (acmetint.example: the home page answered 500)", "Taking the blog Worker back did not work. Roll it back by hand in Cloudflare: Workers, lumen-blog, Deployments"]);
});

test("live: a home page the Worker broke means the deploy is taken back: code 3, an urgent note, no week moved", async () => {
  const w = world();
  w.week(A, "written");
  w.week(B, "written", OLD);
  await w.render();
  const broken = { [`https://${A}/`]: (headers) => (headers[PASS_HEADER] === "pass" ? undefined : { status: 500 }) };
  const res = await w.prove({ deps: { fetchFn: edge(w, broken) } });
  assert.equal(res.code, 3);
  assert.deepEqual(w.notes("urgent"), ["a home page failed right after the deploy (acmetint.example: the home page answered 500)"]);
  assert.match(res.lines.join("\n"), /acmetint\.example: the home page answered 500\. His site answers well without the blog Worker, so the Worker is taken back/);
  for (const d of [A, B]) assert.deepEqual(pick(readWeek(w.dataDir, d, WEEK), "state", "publishedAt"), { state: "written", publishedAt: "" }, d);
});

test("live: two Guides links on a home page take the deploy back as well", async () => {
  const w = world();
  w.week(A, "written");
  await w.render();
  const twice = { [`https://${A}/`]: (headers) => (headers[PASS_HEADER] === "pass" ? undefined : withLink(withLink(routesFor(A)[`https://${A}/`]))) };
  const res = await w.prove({ deps: { fetchFn: edge(w, twice) } });
  assert.equal(res.code, 3);
  assert.match(w.notes("urgent")[0], /acmetint\.example: the home page has 2 Guides links, not one/);
});

test("live: a home page that fails with or without the Worker is his site's own trouble, and nothing is taken back", async () => {
  const w = world();
  w.week(A, "written");
  w.week(B, "written", OLD);
  await w.render();
  const res = await w.prove({ deps: { fetchFn: edge(w, { [`https://${A}/`]: { status: 503 } }) } });
  assert.equal(res.code, 0);
  assert.deepEqual(w.notes("urgent"), []);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason"), { state: "deployed", reason: "the post is up but his own home page is failing, with or without the blog: the home page answered 503" });
  assert.equal(readWeek(w.dataDir, B, WEEK).state, "proven", "the other client is not held back");
});

test("live: every live client's home page is checked, also one with no new post", async () => {
  const w = world();
  w.week(A, "signalled", OLD, {}, LAST);
  w.week(B, "written");
  await w.render();
  const f = edge(w, { [`https://${A}/`]: (headers) => (headers[PASS_HEADER] === "pass" ? undefined : { status: 502 }) });
  const res = await w.prove({ deps: { fetchFn: f } });
  assert.equal(res.code, 3);
  assert.equal(readWeek(w.dataDir, B, WEEK).state, "written");
  assert.equal(f.asked.some((a) => a.url === `https://${A}/blog/${OLD.slug}/`), false, "a post proven in its own week is not proven again");
});

test("live: a week left at deployed is proven by a later run, and a week from an earlier Monday is only marked deployed", async () => {
  const w = world();
  w.week(A, "deployed", POST, { reason: "the post is up but did not pass its proof: the feed answered 500" });
  w.week(B, "written", OLD, { reason: "his pages could not be built: the site could not be read (503)" }, LAST);
  await w.render();
  const res = await w.prove();
  assert.equal(res.code, 0);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "publishedAt", "reason"), { state: "proven", publishedAt: WEEK, reason: "" });
  assert.deepEqual(pick(readWeek(w.dataDir, B, LAST), "state", "publishedAt", "reason"), { state: "deployed", publishedAt: TODAY, reason: "" }, "it is up, but its Monday has passed: nobody is told");
});

test("live: a home page with no Guides link keeps the post from being proven, without taking anything back", async () => {
  const w = world();
  w.week(A, "written");
  await w.render();
  const res = await w.prove({ deps: { fetchFn: edge(w, { [`https://${A}/`]: routesFor(A)[`https://${A}/`] }) } });
  assert.equal(res.code, 0);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason"), { state: "deployed", reason: "the post is up but did not pass its proof: the home page has no Guides link" });
});

test("preview: the draft is proven on the private address with the key in cookies, and live sites are still checked", async () => {
  const w = world();
  w.week(B, "signalled", OLD, {}, LAST);
  w.draft(A);
  await w.render({ mode: "preview" });
  const f = edge(w);
  const res = await w.prove({ mode: "preview", domains: [A], deps: { fetchFn: f } });
  assert.equal(res.code, 0);
  assert.deepEqual(readJson(path.join(w.notesDir, "proven.json")), { [A]: true });
  const onPreview = f.asked.filter((a) => a.url.startsWith(PV));
  assert.deepEqual(onPreview.map((a) => a.url), [`${PV}/`, `${PV}/blog/${DRAFT.slug}/`, `${PV}/blog/`, `${PV}/feed.xml`, `${PV}/sitemap.xml`]);
  assert.ok(onPreview.every((a) => a.headers.cookie === `lbk=${KEY}; lbs=${A}`));
  assert.ok(f.asked.some((a) => a.url === `https://${B}/`), "a preview deploy is a deploy: the live client's home page is checked too");
  assert.equal(res.lines.join("\n").includes(KEY), false);

  const bad = edge(w, { [`https://${B}/`]: (headers) => (headers[PASS_HEADER] === "pass" ? undefined : { status: 500 }) });
  assert.equal((await w.prove({ mode: "preview", domains: [A], deps: { fetchFn: bad } })).code, 3);
});

test("preview: a draft that does not prove is noted and not marked proven", async () => {
  const w = world();
  w.draft(A);
  await w.render({ mode: "preview" });
  const res = await w.prove({ mode: "preview", domains: [A], deps: { fetchFn: edge(w, { [`${PV}/blog/${DRAFT.slug}/`]: { status: 404 } }) } });
  assert.equal(res.code, 0);
  assert.deepEqual(readJson(path.join(w.notesDir, "proven.json")), {});
  assert.match(w.notes(A).join("\n"), /his draft did not pass its proof on the preview: the post's address answered 404/);
});

test("the proof needs the build's own record, made in the same mode", async () => {
  const w = world();
  await assert.rejects(w.prove(), /the build's record was not found/);
  w.week(A, "written");
  await w.render();
  await assert.rejects(w.prove({ mode: "preview" }), /the build was made for a live run, not a preview run/);
  await assert.rejects(w.prove({ mode: "dry" }), /a dry run deploys nothing/);
});

test("a deploy whose command stopped is still looked at from outside: a home page it broke takes the Worker back, and no week moves either way", async () => {
  // The command stopped. Whether or not its version went live, nothing is marked up, and the next run deploys again.
  const w = world();
  w.week(A, "written");
  await w.render();
  const f = edge(w);
  const res = await w.prove({ deployed: false, deps: { fetchFn: f } });
  assert.equal(res.code, 1);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "publishedAt", "reason"), { state: "written", publishedAt: "", reason: "" });
  assert.deepEqual(w.notes("urgent"), []);
  assert.deepEqual(res.lines, ["the deploy did not finish, so no week is moved. No live home page is broken by the blog Worker"]);
  assert.ok(f.asked.some((a) => a.url === `https://${A}/`), "his home page is asked all the same");
  assert.equal(f.asked.some((a) => a.url === linkOf(A, POST)), false, "and no post is proven");

  // The command stopped after its version went live, and that version broke a home page: it is taken back.
  const broken = { [`https://${A}/`]: (headers) => (headers[PASS_HEADER] === "pass" ? undefined : { status: 500 }) };
  const bad = await w.prove({ deployed: false, deps: { fetchFn: edge(w, broken) } });
  assert.equal(bad.code, 3);
  assert.deepEqual(w.notes("urgent"), ["a home page failed right after the deploy (acmetint.example: the home page answered 500)"]);
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "written");

  // Preview: no draft is marked proven, so no sample goes out.
  const p = world();
  p.draft(A);
  await p.render({ mode: "preview" });
  const pres = await p.prove({ mode: "preview", domains: [A], deployed: false });
  assert.equal(pres.code, 1);
  assert.equal(fs.existsSync(path.join(p.notesDir, "proven.json")), false);
});

test("the command line: the proof is told how the deploy step ended, and only a deploy that finished moves a week", () => {
  const script = fileURLToPath(new URL("../blog/run-ship.mjs", import.meta.url));
  const dir = tmp(), list = path.join(dir, "clients.json"), data = path.join(dir, "data"), notes = path.join(dir, "notes");
  writeJson(list, CLIENTS);
  fs.mkdirSync(data); fs.mkdirSync(notes);
  // A build with no client in it: the proof has no address to ask, so this test never leaves the machine.
  writeJson(path.join(notes, "built.json"), { mode: "live", today: TODAY, clients: {} });
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, BLOG_CLIENTS: list, BLOG_NOTES: notes, BLOG_MODE: "live" };
  const run = (more = {}) => spawnSync(process.execPath, [script, "prove", data], { env: { ...env, ...more }, encoding: "utf8" });
  for (const how of ["failure", "cancelled", "skipped"]) {
    const stopped = run({ BLOG_DEPLOY: how });
    assert.equal(stopped.status, 1, how);
    assert.match(stopped.stdout, /the deploy did not finish, so no week is moved/, how);
  }
  // Said to have finished, or not said at all (a run of this step by hand): the proof goes on as it always did.
  for (const more of [{ BLOG_DEPLOY: "success" }, {}]) {
    const fine = run(more);
    assert.equal(fine.status, 0, fine.stderr);
    assert.doesNotMatch(fine.stdout, /the deploy did not finish/);
  }
});

// ---------- signal ----------

test("client: a proven post is announced once, with its title, address and captions, and the week moves to signalled", async () => {
  const w = world();
  w.week(A, "proven", POST, { reason: "an earlier trouble" });
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {} });
  const res = await w.signal({ call: g.call });
  const c = g.of(CA.contactId);
  assert.deepEqual(Object.fromEntries(c.fields), { [IDS.title]: POST.h1, [IDS.facebook]: `${POST.caption_facebook} ${linkOf(A, POST)}`, [IDS.instagram]: POST.caption_instagram, [IDS.link]: linkOf(A, POST) });
  assert.ok(c.tags.has(TAGS.posted));
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason"), { state: "signalled", reason: "" });
  assert.match(res.lines.join("\n"), /acmetint\.example: he was told/);
  assert.deepEqual(g.of(CB.contactId).notes, [], "a client with no post this week hears nothing");

  const n = g.calls.length;
  await w.signal({ call: g.call });
  assert.equal(g.calls.length, n, "a second run finds the week signalled and asks GoHighLevel nothing");
});

test("client: weeks that are not proven, and weeks that are not this week's, are skipped", async () => {
  const w = world();
  w.week(A, "deployed");
  w.week(B, "proven", OLD, {}, LAST);
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {} });
  const res = await w.signal({ call: g.call });
  assert.deepEqual(g.calls, []);
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "deployed");
  assert.equal(readWeek(w.dataDir, B, LAST).state, "proven");
  assert.match(res.lines.join("\n"), /acmetint\.example: not told \(his week is at deployed\)/);
  assert.match(res.lines.join("\n"), /otherco\.example: not told \(no post this week\)/);
});

test("client: a contact that cannot be told keeps the week at proven with the reason, and nothing is written to him", async () => {
  const w = world();
  w.week(A, "proven");
  const g = ghl({ [CA.contactId]: { phone: "" } });
  const res = await w.signal({ call: g.call });
  assert.deepEqual(g.order(), [`GET /contacts/${CA.contactId}`]);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason", "alerted"), { state: "proven", reason: "the post is live, he could not be told: his contact has no cell number", alerted: false });
  assert.match(res.lines.join("\n"), /acmetint\.example: not told\. the post is live, he could not be told: his contact has no cell number/);
});

test("client: a contact whose card failed is held: the week stays proven with no reason, so no alert, and a later run tells him", async () => {
  const w = world();
  w.week(A, "proven");
  const g = ghl({ [CA.contactId]: { tags: ["blog-weekly", "payment-failed"] } });
  const res = await w.signal({ call: g.call });
  assert.deepEqual(g.order(), [`GET /contacts/${CA.contactId}`], "no field, no tag, no text");
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason", "alerted"), { state: "proven", reason: "", alerted: false });
  assert.match(res.lines.join("\n"), /acmetint\.example: not told: his card failed \(tag payment-failed on his contact\)/);
  const f = await w.fail({ mode: "live", domains: [A], last: true, call: g.call });
  assert.deepEqual(g.of(CA.contactId).notes, [], "a held text is not a failure: Baraa gets no alert");
  assert.doesNotMatch(f.lines.join("\n"), /acmetint\.example/);

  g.of(CA.contactId).tags.delete("payment-failed");
  await w.signal({ call: g.call });
  assert.ok(g.of(CA.contactId).tags.has(TAGS.posted), "told once the tag is off");
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "signalled");
});

test("client: a link already on his contact means he was told: the week moves on and an earlier reason stays", async () => {
  const w = world();
  const stuck = "The post is live and its fields are written, but tag blog-posted could not be added (GoHighLevel answered 500). He has not been told, and a later run will not tell him: add tag blog-posted to his contact by hand.";
  w.week(A, "proven", POST, { reason: stuck });
  const g = ghl({ [CA.contactId]: { fields: { [IDS.link]: linkOf(A, POST) } } });
  await w.signal({ call: g.call });
  assert.deepEqual(g.order(), [`GET /contacts/${CA.contactId}`], "no field, no tag, no text");
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason"), { state: "signalled", reason: stuck });
});

test("client: a step GoHighLevel refuses keeps the week at proven with the reason, in the job's own words", async () => {
  const w = world();
  w.week(A, "proven");
  const g = ghl({ [CA.contactId]: {} }, { [`PUT /contacts/${CA.contactId}`]: [500] });
  await w.signal({ call: g.call });
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "reason"), { state: "proven", reason: "the post is live, he could not be told: GoHighLevel answered 500 (PUT /contacts/ID)" });
  assert.equal(g.of(CA.contactId).tags.has(TAGS.posted), false);

  const tag = world();
  tag.week(A, "proven");
  const t = ghl({ [CA.contactId]: {} }, { [`POST /contacts/${CA.contactId}/tags`]: [500, 500, 500] });
  await tag.signal({ call: t.call });
  assert.match(readWeek(tag.dataDir, A, WEEK).reason, /^The post is live and its fields are written, but tag blog-posted could not be added \(GoHighLevel answered 500\)/);
  assert.equal(readWeek(tag.dataDir, A, WEEK).state, "proven");
});

test("the Facebook caption ends with the post's address on the client's own site, in the Monday message and in the sample alike", async () => {
  const w = world();
  w.week(A, "proven", POST);
  const g = ghl({ [CA.contactId]: {} });
  await w.signal({ call: g.call, domains: [A] });
  assert.equal(g.of(CA.contactId).fields.get(IDS.facebook), `${POST.caption_facebook} https://${A}/blog/${POST.slug}/`);

  // The sample shows Baraa the caption his client will get: the address the post will have, never the private link.
  const s = world();
  s.draft(A);
  writeJson(path.join(s.notesDir, "proven.json"), { [A]: true });
  const h = ghl({ [BARAA]: {} });
  await s.signal({ mode: "preview", to: "baraa", call: h.call, domains: [A] });
  const fb = h.of(BARAA).fields.get(IDS.facebook);
  assert.equal(fb, `${DRAFT.caption_facebook} https://${A}/blog/${DRAFT.slug}/`);
  assert.equal(fb.includes(KEY), false, "the key stays out of a caption");
  assert.equal(fb.includes(PV), false, "the preview address stays out of a caption");
});

test("client: only the clients of this run are told", async () => {
  const w = world();
  w.week(A, "proven");
  w.week(B, "proven", OLD);
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {} });
  await w.signal({ call: g.call, domains: [B] });
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "proven");
  assert.equal(readWeek(w.dataDir, B, WEEK).state, "signalled");
  assert.equal(g.of(CA.contactId).tags.has(TAGS.posted), false);
});

test("baraa: with nothing passed in, the sample goes to the contact and the fields the config names", async () => {
  const w = world();
  w.draft(A);
  writeJson(path.join(w.notesDir, "proven.json"), { [A]: true });
  const g = ghl({ [BARAA_CONTACT]: {}, [CA.contactId]: {} });
  const res = await w.signal({ mode: "preview", to: "baraa", call: g.call, baraa: undefined, ids: undefined, domains: [A] });
  const me = g.of(BARAA_CONTACT);
  assert.equal(me.fields.get(FIELD_IDS.link), `${PV}/blog/${DRAFT.slug}/?k=${KEY}&site=${A}`);
  assert.equal(me.fields.get(FIELD_IDS.title), DRAFT.h1);
  assert.equal(me.fields.get(FIELD_IDS.facebook), `${DRAFT.caption_facebook} ${linkOf(A, DRAFT)}`);
  assert.equal(me.fields.get(FIELD_IDS.instagram), DRAFT.caption_instagram);
  assert.ok(me.tags.has(TAGS.posted));
  assert.equal(res.sample, true);
});

test("baraa: the sample goes to Baraa's own contact with the private link, one sample a run, and the key is never printed", async () => {
  const w = world();
  w.draft(A);
  w.draft(B, OLD);
  writeJson(path.join(w.notesDir, "proven.json"), { [A]: true, [B]: true });
  const g = ghl({ [BARAA]: {}, [CA.contactId]: {}, [CB.contactId]: {} });
  const res = await w.signal({ mode: "preview", to: "baraa", call: g.call });
  const me = g.of(BARAA);
  assert.equal(me.fields.get(IDS.link), `${PV}/blog/${DRAFT.slug}/?k=${KEY}&site=${A}`);
  assert.equal(me.fields.get(IDS.title), DRAFT.h1);
  assert.equal(me.fields.get(IDS.facebook), `${DRAFT.caption_facebook} ${linkOf(A, DRAFT)}`);
  assert.ok(me.tags.has(TAGS.posted));
  assert.deepEqual(g.of(CA.contactId).notes.concat([...g.of(CA.contactId).tags]), [], "the client hears nothing of a sample");
  assert.equal(res.lines.join("\n").includes(KEY), false);
  assert.match(res.lines.join("\n"), /acmetint\.example: the sample went to Baraa's own contact/);
  assert.match(res.lines.join("\n"), /otherco\.example: not sent: one sample a run/);
  assert.ok(fs.existsSync(fileOf.draft(w.dataDir, A)), "the draft stays a draft");

  const again = await w.signal({ mode: "preview", to: "baraa", call: g.call, domains: [A] });
  assert.match(again.lines.join("\n"), /acmetint\.example: Baraa already has this sample, nothing was sent again/);
});

test("baraa: a test contact with no email address still gets the sample, as a text only, and the line says so", async () => {
  const w = world();
  w.draft(A);
  writeJson(path.join(w.notesDir, "proven.json"), { [A]: true });
  const g = ghl({ [BARAA]: { email: "" }, [CA.contactId]: {} });
  const res = await w.signal({ mode: "preview", to: "baraa", call: g.call, domains: [A] });
  const me = g.of(BARAA);
  assert.equal(me.fields.get(IDS.link), `${PV}/blog/${DRAFT.slug}/?k=${KEY}&site=${A}`);
  assert.ok(me.tags.has(TAGS.posted));
  assert.equal(res.sample, true);
  assert.match(res.lines.join("\n"), /acmetint\.example: the sample went to Baraa's own contact as a text only: his contact has no email address, so no email was sent/);
  assert.equal(res.lines.join("\n").includes(KEY), false);
});

test("client: a client with no email address is not told, and his week keeps the reason", async () => {
  const w = world();
  w.week(A, "proven");
  const g = ghl({ [CA.contactId]: { email: "" } });
  const res = await w.signal({ call: g.call, domains: [A] });
  assert.match(res.lines.join("\n"), /acmetint\.example: not told\. the post is live, he could not be told: his contact has no email address/);
  assert.equal(g.of(CA.contactId).tags.has(TAGS.posted), false);
  assert.equal(g.of(CA.contactId).fields.size, 0);
});

test("baraa: a draft that did not prove on the preview is not sent", async () => {
  const w = world();
  w.draft(A);
  writeJson(path.join(w.notesDir, "proven.json"), {});
  const g = ghl({ [BARAA]: {} });
  const res = await w.signal({ mode: "preview", to: "baraa", call: g.call, domains: [A] });
  assert.deepEqual(g.calls, []);
  assert.match(res.lines.join("\n"), /acmetint\.example: not sent: his draft did not pass its proof on the preview/);
});

test("none: nobody is told, and a signal that does not fit the run is refused", async () => {
  const w = world();
  w.week(A, "proven");
  const g = ghl({ [CA.contactId]: {}, [BARAA]: {} });
  await w.signal({ to: "none", call: g.call });
  assert.deepEqual(g.calls, []);
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "proven");
  await assert.rejects(w.signal({ mode: "preview", to: "client", call: g.call }), /only a live run tells the client/);
  await assert.rejects(w.signal({ mode: "live", to: "baraa", call: g.call }), /only a preview run sends Baraa the sample/);
  await assert.rejects(w.signal({ mode: "preview", to: "baraa", baraa: "", call: g.call }), /Baraa's own contact is not set/);
  await assert.rejects(w.signal({ mode: "preview", to: "baraa", key: "", call: g.call }), /the preview key is not set/);
  await assert.rejects(w.signal({ to: "client" }), /the GoHighLevel key is not set/);
  await assert.rejects(w.signal({ to: "everyone", call: g.call }), /the signal must be client, baraa or none/);
});

// ---------- fail ----------

test("a week the writer gave up on is raised at once, and only once", async () => {
  const w = world();
  w.week(A, "failed", null, { reason: "the site could not be read (503)" });
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {}, [BARAA]: {} });
  const res = await w.fail({ call: g.call });
  assert.deepEqual(g.of(CA.contactId).notes, ["Blog post failed: the site could not be read (503)"]);
  assert.ok(g.of(CA.contactId).tags.has(TAGS.failed));
  assert.equal(readWeek(w.dataDir, A, WEEK).alerted, true);
  assert.match(res.lines.join("\n"), /acmetint\.example: Baraa was alerted\. the site could not be read \(503\)/);
  assert.deepEqual(g.of(CB.contactId).notes, [], "a week still at nothing is not raised before the day's last run");
  const n = g.calls.length;
  await w.fail({ call: g.call, last: true, domains: [A] });
  assert.equal(g.calls.length, n);
});

test("a reason on a week that may still heal waits for the day's last run", async () => {
  const w = world();
  w.week(A, "proven", POST, { reason: "the post is live, he could not be told: his contact has no cell number" });
  w.week(B, "written", OLD, { reason: "his pages could not be built: the site could not be read (503)" });
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {} });
  const early = await w.fail({ call: g.call });
  assert.deepEqual(g.calls, []);
  assert.match(early.lines.join("\n"), /acmetint\.example: held until the day's last run, in case a later run fixes it\. the post is live, he could not be told/);
  await w.fail({ call: g.call, last: true });
  assert.deepEqual(g.of(CA.contactId).notes, ["Blog post failed: the post is live, he could not be told: his contact has no cell number"]);
  assert.deepEqual(g.of(CB.contactId).notes, ["Blog post failed: his pages could not be built: the site could not be read (503)"]);
  assert.equal(readWeek(w.dataDir, A, WEEK).alerted, true);
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "proven", "an alert moves no week");
});

test("a week with no reason, or one already raised, is left alone", async () => {
  const w = world();
  w.week(A, "signalled");
  w.week(B, "deployed", OLD, { reason: "the post is up but did not pass its proof: the feed answered 500", alerted: true });
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {} });
  await w.fail({ call: g.call, last: true });
  assert.deepEqual(g.calls, []);
});

test("a client with no contact: in every run for all without a read, never told, and an alert about him goes on Baraa's own contact", async () => {
  const CN = { ...CB, domain: "nocontact.example", contactId: null };
  const g = ghl({ [CA.contactId]: { tags: [TAGS.weekly] }, [BARAA]: {} });
  const picked = await who({ event: "schedule", cron: CRONS[0], clients: [CA, CN], call: g.call });
  assert.deepEqual(picked.domains, [A, CN.domain]);
  assert.deepEqual(g.order(), [`GET /contacts/${CA.contactId}`], "his has no contact to read");

  const w = world();
  w.week(CN.domain, "proven");
  const res = await w.signal({ call: g.call, clients: [CA, CN], domains: [CN.domain] });
  assert.match(res.lines.join("\n"), /nocontact\.example: not told by the run: he has no GoHighLevel contact/);
  assert.deepEqual(pick(readWeek(w.dataDir, CN.domain, WEEK), "state", "reason"), { state: "proven", reason: "" }, "no reason, so no alert");
  assert.equal(g.calls.length, 1, "GoHighLevel is asked nothing about him");

  const none = world();
  fs.writeFileSync(path.join(none.notesDir, `${CN.domain}.txt`), "no search could be pulled (Apify did not answer)\n");
  await none.fail({ call: g.call, clients: [CA, CN], domains: [CN.domain], last: true });
  assert.deepEqual(g.of(BARAA).notes, ["Blog post failed: nocontact.example: no post yet this week: no search could be pulled (Apify did not answer). The blog tries again each morning until Friday"]);
  assert.ok(g.of(BARAA).tags.has(TAGS.failed));
});

test("the last run raises a client whose week never started, with the reason the run gave, once", async () => {
  const w = world();
  fs.writeFileSync(path.join(w.notesDir, `${A}.txt`), "no search could be pulled (Apify did not answer)\nClaude's usage limit was reached\n");
  const g = ghl({ [CA.contactId]: {}, [CB.contactId]: {} });
  await w.fail({ call: g.call });
  assert.deepEqual(g.calls, [], "not before the last run");
  await w.fail({ call: g.call, last: true });
  assert.deepEqual(g.of(CA.contactId).notes, ["Blog post failed: no post yet this week: Claude's usage limit was reached. The blog tries again each morning until Friday"]);
  assert.deepEqual(g.of(CB.contactId).notes, ["Blog post failed: no post yet this week: the run gave no reason. The blog tries again each morning until Friday"]);
  assert.deepEqual(readJson(fileOf.runAlerts(w.dataDir)), { [`${WEEK} ${A}`]: true, [`${WEEK} ${B}`]: true });
  const n = g.calls.length;
  await w.fail({ call: g.call, last: true });
  assert.equal(g.calls.length, n, "once");
});

test("an alert says another start is coming until Thursday, and on Friday that the week has no post", async () => {
  const LIMIT = "Claude's usage limit was reached";
  const said = async (now) => {
    const w = world();
    fs.writeFileSync(path.join(w.notesDir, `${A}.txt`), `${LIMIT}\n`);
    const g = ghl({ [CA.contactId]: {} });
    await w.fail({ call: g.call, last: true, domains: [A], now: new Date(now) });
    return g.of(CA.contactId).notes;
  };
  const again = [`Blog post failed: no post yet this week: ${LIMIT}. The blog tries again each morning until Friday`];
  assert.deepEqual(await said("2026-12-07T18:30:00Z"), again, "Monday's last run");
  assert.deepEqual(await said("2026-12-10T15:30:00Z"), again, "Thursday");
  assert.deepEqual(await said("2026-12-11T04:30:00Z"), again, "still Thursday in New York");
  assert.deepEqual(await said("2026-12-11T15:30:00Z"), [`Blog post failed: no post was written this week: ${LIMIT}`], "Friday, the week's last start");
});

test("a deploy that was taken back is raised on Baraa's own contact at once; other run trouble waits for the last run; once a week", async () => {
  const w = world();
  w.week(A, "signalled");
  w.week(B, "signalled", OLD);
  fs.writeFileSync(path.join(w.notesDir, "run.txt"), "Claude's usage limit was reached\n");
  const g = ghl({ [BARAA]: {}, [CA.contactId]: {}, [CB.contactId]: {} });
  await w.fail({ call: g.call });
  assert.deepEqual(g.calls, [], "trouble a later run may get past is not raised yet");

  fs.writeFileSync(path.join(w.notesDir, "urgent.txt"), "a home page failed right after the deploy (acmetint.example: the home page answered 500)\nThe blog Worker was taken back to its last version\n");
  const res = await w.fail({ call: g.call });
  assert.deepEqual(g.of(BARAA).notes, ["Blog post failed: the weekly blog run: a home page failed right after the deploy (acmetint.example: the home page answered 500). The blog Worker was taken back to its last version"]);
  assert.ok(g.of(BARAA).tags.has(TAGS.failed));
  assert.deepEqual(readJson(fileOf.runAlerts(w.dataDir)), { [WEEK]: true });
  assert.match(res.lines.join("\n"), /the whole run: Baraa was alerted/);
  const n = g.calls.length;
  await w.fail({ call: g.call, last: true });
  assert.equal(g.calls.length, n, "one whole-run alert a week");
});

test("at the last run, the run's own word or a failed job is raised on Baraa's contact", async () => {
  const w = world();
  w.week(A, "signalled");
  fs.writeFileSync(path.join(w.notesDir, "run.txt"), "Claude's usage limit was reached\n");
  const g = ghl({ [BARAA]: {}, [CA.contactId]: {} });
  await w.fail({ call: g.call, last: true, domains: [A] });
  assert.deepEqual(g.of(BARAA).notes, ["Blog post failed: the weekly blog run: Claude's usage limit was reached"]);

  const jobs = world();
  jobs.week(A, "signalled");
  const j = ghl({ [BARAA]: {}, [CA.contactId]: {} });
  await jobs.fail({ call: j.call, last: true, domains: [A], results: { who: "success", write: "failure", ship: "cancelled" } });
  assert.deepEqual(j.of(BARAA).notes, ["Blog post failed: the weekly blog run: the write and ship jobs did not finish (the run on GitHub has the detail)"]);

  const both = world();
  both.week(A, "signalled");
  fs.writeFileSync(path.join(both.notesDir, "run.txt"), "Claude's usage limit was reached\n");
  const b = ghl({ [BARAA]: {}, [CA.contactId]: {} });
  await both.fail({ call: b.call, last: true, domains: [A], results: { who: "success", write: "failure", ship: "skipped" } });
  assert.deepEqual(b.of(BARAA).notes, ["Blog post failed: the weekly blog run: Claude's usage limit was reached. The write job did not finish (the run on GitHub has the detail)"]);

  const fine = world();
  fine.week(A, "signalled");
  const f = ghl({ [BARAA]: {}, [CA.contactId]: {} });
  await fine.fail({ call: f.call, last: true, domains: [A], results: { who: "success", write: "success", ship: "success" } });
  assert.deepEqual(f.calls, []);
});

test("no alert leaves a dry or preview run", async () => {
  for (const mode of ["dry", "preview"]) {
    const w = world();
    fs.writeFileSync(path.join(w.notesDir, `${A}.txt`), "his draft's pages did not pass the checks: x\n");
    fs.writeFileSync(path.join(w.notesDir, "urgent.txt"), "a home page failed right after the deploy (otherco.example: the home page answered 500)\nThe blog Worker was taken back to its last version\n");
    const g = ghl({ [BARAA]: {}, [CA.contactId]: {} });
    const res = await w.fail({ mode, call: g.call, last: true, results: { ship: "failure" } });
    assert.deepEqual(g.calls, []);
    assert.match(res.lines.join("\n"), /acmetint\.example: his draft's pages did not pass the checks: x/);
    assert.match(res.lines.join("\n"), /the whole run: a home page failed right after the deploy \(otherco\.example: the home page answered 500\)\. The blog Worker was taken back to its last version\. The ship job did not finish/);
    assert.equal(fs.existsSync(fileOf.runAlerts(w.dataDir)), false, "and nothing is marked as raised");
  }
});

test("an alert GoHighLevel refuses is tried again by the next run", async () => {
  const w = world();
  w.week(A, "failed", null, { reason: "the site could not be read (503)" });
  const g = ghl({ [CA.contactId]: {} }, { [`POST /contacts/${CA.contactId}/notes`]: [500] });
  const res = await w.fail({ call: g.call, domains: [A] });
  assert.equal(readWeek(w.dataDir, A, WEEK).alerted, false);
  assert.match(res.lines.join("\n"), /acmetint\.example: the alert could not be raised \(GoHighLevel answered 500\)/);
  await w.fail({ call: g.call, domains: [A] });
  assert.equal(readWeek(w.dataDir, A, WEEK).alerted, true);
});

test("without Baraa's own contact the whole-run alert is skipped with a line, and client alerts still go", async () => {
  const w = world();
  w.week(A, "failed", null, { reason: "the site could not be read (503)" });
  fs.writeFileSync(path.join(w.notesDir, "urgent.txt"), "The blog Worker was taken back to its last version\n");
  const g = ghl({ [CA.contactId]: {} });
  const res = await w.fail({ call: g.call, baraa: "", domains: [A] });
  assert.equal(readWeek(w.dataDir, A, WEEK).alerted, true);
  assert.match(res.lines.join("\n"), /the whole run: not raised, Baraa's own contact is not set/);
  assert.equal(fs.existsSync(fileOf.runAlerts(w.dataDir)), false);
});

// ---------- the steps together ----------

test("one Monday, start to finish: the post goes up once and he is told once, however many runs follow", async () => {
  const w = world();
  const g = ghl({ [CA.contactId]: { tags: [TAGS.weekly] }, [CB.contactId]: {}, [BARAA]: {} });
  w.week(A, "signalled", OLD, {}, LAST);

  // 10:23 AM: the write job handed over a post.
  w.hand(A, { kind: "week", week: WEEK, state: "written", post: POST, scores: [], requests: 2 });
  w.take({ domains: [A] });
  await w.render();
  assert.equal((await w.prove({ domains: [A] })).code, 0);
  await w.signal({ call: g.call, domains: [A] });
  await w.fail({ call: g.call, domains: [A] });
  assert.equal(readWeek(w.dataDir, A, WEEK).state, "signalled");
  const told = g.calls.filter((c) => c[0] === "POST" && c[1].endsWith("/tags") && c[2].tags.includes(TAGS.posted)).length;
  assert.equal(told, 1);

  // 11:23 AM and 1:23 PM: nothing new is handed over, everything is built and proven again.
  for (const last of [false, true]) {
    fs.rmSync(path.join(w.incomingDir, `${A}.json`), { force: true });
    w.take({ domains: [A] });
    await w.render();
    assert.equal((await w.prove({ domains: [A] })).code, 0);
    await w.signal({ call: g.call, domains: [A] });
    await w.fail({ call: g.call, domains: [A], last });
  }
  assert.equal(g.calls.filter((c) => c[0] === "POST" && c[1].endsWith("/tags") && c[2].tags.includes(TAGS.posted)).length, 1, "never a second text");
  assert.equal(g.of(CA.contactId).tags.has(TAGS.failed), false);
  assert.deepEqual(g.of(BARAA).notes, []);
  assert.deepEqual(pick(readWeek(w.dataDir, A, WEEK), "state", "publishedAt", "reason", "alerted"), { state: "signalled", publishedAt: TODAY, reason: "", alerted: false });
});
