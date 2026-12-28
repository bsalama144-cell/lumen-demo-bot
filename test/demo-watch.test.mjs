// The watch on demo builds (worker/src/watch.js). From 18 Dec 2026, 4:23 PM ET GitHub refused to start any job on the
// account (free Actions allowance used up, no card on file), so build-demo failed before its own failure step could
// run: four leads who said yes got nothing and nobody was told for up to 17 hours. These tests hold the alarm that
// runs on Cloudflare instead: a start the Worker made, with no demo 45 minutes later, tags demo-failed with a note.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import worker from "../worker/src/index.js";
import { WATCH_CLOCK, WATCH_AFTER_MS, WATCH_PREFIX, checkBuilds } from "../worker/src/watch.js";

const ID = "gBaZkeo2winZdVx974ju";
const START = Date.UTC(2026, 11, 19, 5, 5, 0); // Slay Tintz's start, 12:05 AM ET on 19 Dec 2026
const MIN = 60 * 1000;

// Cloudflare KV as the Worker uses it: get, put with expirationTtl and metadata, delete, list by prefix in pages.
function kv(pageSize = 1000) {
  const m = new Map();
  return {
    m,
    get: async (k) => (m.has(k) ? m.get(k).v : null),
    put: async (k, v, o = {}) => { m.set(k, { v: String(v), ttl: o.expirationTtl, metadata: o.metadata }); },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix = "", cursor } = {}) => {
      const names = [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
      const from = cursor ? Number(cursor) : 0;
      const keys = names.slice(from, from + pageSize).map((name) => ({ name, metadata: m.get(name).metadata }));
      const done = from + pageSize >= names.length;
      return { keys, list_complete: done, cursor: done ? undefined : String(from + pageSize) };
    },
  };
}

// GoHighLevel as the watch sees it: contacts by id with tags, notes by contact.
function ghlWorld(contacts, notes = {}, { failRead = false } = {}) {
  const calls = [];
  const ghl = async (env, method, path, body) => {
    calls.push({ method, path, body });
    const [, id, rest] = path.match(/^\/contacts\/([^/]+)(\/.*)?$/) || [];
    if (failRead && method === "GET") throw new Error("GoHighLevel GET 503");
    if (method === "GET" && !rest) return { contact: { id, tags: contacts[id] || [] } };
    if (method === "GET" && rest === "/notes") return { notes: notes[id] || [] };
    return {};
  };
  return { calls, ghl, writes: () => calls.filter((c) => c.method !== "GET") };
}

const watchOne = async (env, id = ID, at = START, name = "Slay Tintz") =>
  env.SEEN.put(WATCH_PREFIX + id, String(at), { expirationTtl: 3 * 24 * 3600, metadata: { at, name } });

test("a start GitHub takes is watched, with its time and name; a start GitHub refuses is not", async () => {
  for (const [status, watched] of [[204, true], [403, false]]) {
    const SEEN = kv();
    const env = { GHL_TOKEN: "t", GITHUB_TOKEN: "g", GITHUB_REPO: "o/r", HOOK_SECRET: "s3cret", SEEN };
    const waits = [];
    const f = globalThis.fetch, l = console.log;
    globalThis.fetch = async (url) => (String(url).includes("api.github.com") ? new Response(null, { status }) : Response.json({}));
    console.log = () => {};
    try {
      const res = await worker.fetch(new Request("https://w.example/hook/s3cret", { method: "POST",
        body: JSON.stringify({ contact_id: ID, company_name: "Slay Tintz", google_link: "https://maps.google.com/?cid=1" }) }),
      env, { waitUntil: (p) => waits.push(p) });
      assert.equal(res.status, 202);
      await Promise.all(waits);
    } finally { globalThis.fetch = f; console.log = l; }
    const w = SEEN.m.get(WATCH_PREFIX + ID);
    assert.equal(Boolean(w), watched, `GitHub answered ${status}`);
    if (watched) {
      assert.equal(w.metadata.name, "Slay Tintz");
      assert.ok(Math.abs(Date.now() - w.metadata.at) < 60 * 1000);
      assert.equal(w.ttl, 3 * 24 * 3600);
    }
  }
});

test("a build younger than 45 minutes is left alone, without a call to GoHighLevel", async () => {
  const env = { SEEN: kv() };
  await watchOne(env);
  const g = ghlWorld({ [ID]: [] });
  assert.deepEqual(await checkBuilds(env, START + WATCH_AFTER_MS - MIN, g.ghl), []);
  assert.deepEqual(g.calls, []);
  assert.ok(env.SEEN.m.has(WATCH_PREFIX + ID));
});

test("19 Dec 2026 again: no demo and no word from the bot 45 minutes on: a note, demo-failed, and the watch ends", async () => {
  const env = { SEEN: kv() };
  await watchOne(env);
  const g = ghlWorld({ [ID]: ["cold-sms", "texted", "replied", "build-demo"] });
  assert.deepEqual(await checkBuilds(env, START + 50 * MIN, g.ghl), [[ID, "alarm"]]);
  const w = g.writes();
  assert.equal(w.length, 2);
  assert.deepEqual([w[0].method, w[0].path], ["POST", `/contacts/${ID}/notes`]);
  assert.match(w[0].body.body, /^Demo build failed: no demo link 50 minutes after the build started/);
  assert.match(w[0].body.body, /GitHub is likely refusing to run the demo bot \(billing or an outage\)/);
  assert.deepEqual([w[1].method, w[1].path, w[1].body], ["POST", `/contacts/${ID}/tags`, { tags: ["demo-failed"] }]);
  assert.equal(env.SEEN.m.has(WATCH_PREFIX + ID), false);
  // the next tick has nothing left to say
  assert.deepEqual(await checkBuilds(env, START + 60 * MIN, g.ghl), []);
});

test("a demo that went out, or a lead who said stop, ends the watch quietly", async () => {
  for (const tags of [["replied", "build-demo", "demo-ready"], ["replied", "build-demo", "stop-reply"], ["Demo-Ready "]]) {
    const env = { SEEN: kv() };
    await watchOne(env);
    const g = ghlWorld({ [ID]: tags });
    const done = await checkBuilds(env, START + 46 * MIN, g.ghl);
    assert.equal(done.length, 1, tags.join());
    assert.deepEqual(g.writes(), [], tags.join());
    assert.equal(env.SEEN.m.has(WATCH_PREFIX + ID), false);
  }
});

test("the bot's own failure note after the start means Baraa was told: no second alarm", async () => {
  const env = { SEEN: kv() };
  await watchOne(env);
  const note = { body: "Demo build failed: Apify 402 (https://github.com/o/r/actions/runs/1)", dateAdded: new Date(START + 9 * MIN).toISOString() };
  const g = ghlWorld({ [ID]: ["build-demo", "demo-failed"] }, { [ID]: [note] });
  assert.deepEqual(await checkBuilds(env, START + 46 * MIN, g.ghl), [[ID, "bot alerted"]]);
  assert.deepEqual(g.writes(), []);
});

test("a demo-failed left from an older build is taken off and put back, so the alert workflow fires again", async () => {
  const env = { SEEN: kv() };
  await watchOne(env);
  const old = { body: "Demo build failed: a step stopped before it could say why", dateAdded: new Date(START - 3 * 864e5).toISOString() };
  const other = { body: "Called, no answer", dateAdded: new Date(START + 5 * MIN).toISOString() };
  const g = ghlWorld({ [ID]: ["build-demo", "demo-failed"] }, { [ID]: [old, other] });
  assert.deepEqual(await checkBuilds(env, START + 46 * MIN, g.ghl), [[ID, "alarm"]]);
  assert.deepEqual(g.writes().map((c) => [c.method, c.path.split("/").pop(), c.body.tags || "note"]),
    [["POST", "notes", "note"], ["DELETE", "tags", ["demo-failed"]], ["POST", "tags", ["demo-failed"]]]);
});

test("when GoHighLevel can't be read, the watch stays for the next tick; a write that fails keeps it too", async () => {
  const env = { SEEN: kv() };
  await watchOne(env);
  const l = console.log; const logs = []; console.log = (...a) => logs.push(a.join(" "));
  try {
    assert.deepEqual(await checkBuilds(env, START + 46 * MIN, ghlWorld({}, {}, { failRead: true }).ghl), []);
    assert.ok(env.SEEN.m.has(WATCH_PREFIX + ID));
    const broken = ghlWorld({ [ID]: [] });
    const ghl = async (e, method, path, body) => { if (method === "POST") throw new Error("GoHighLevel POST 500"); return broken.ghl(e, method, path, body); };
    assert.deepEqual(await checkBuilds(env, START + 56 * MIN, ghl), []);
    assert.ok(env.SEEN.m.has(WATCH_PREFIX + ID));
  } finally { console.log = l; }
  assert.ok(logs.some((s) => /kept for the next tick: GoHighLevel GET 503/.test(s)));
});

test("every watch is read, page after page, and each lead gets his own answer", async () => {
  const env = { SEEN: kv(2) };
  const leads = { a1: ["demo-ready"], a2: [], a3: ["stop-reply"], a4: [], a5: [] };
  for (const id of Object.keys(leads)) await watchOne(env, id, START, id);
  await watchOne(env, "young", START + 40 * MIN, "young");
  const g = ghlWorld({ ...leads, young: [] });
  const done = await checkBuilds(env, START + 46 * MIN, g.ghl);
  assert.deepEqual(done, [["a1", "demo out"], ["a2", "alarm"], ["a3", "said stop"], ["a4", "alarm"], ["a5", "alarm"]]);
  assert.deepEqual([...env.SEEN.m.keys()], [WATCH_PREFIX + "young"]);
});

test("Cloudflare wakes the Worker every 10 minutes for the watch, and the blog has its own line", async () => {
  assert.equal(WATCH_CLOCK, "*/10 * * * *");
  assert.equal(WATCH_AFTER_MS, 45 * MIN);
  const toml = fs.readFileSync(new URL("../worker/wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /\n\[triggers\]\ncrons = \["23 14-18 \* \* mon-fri", "\*\/10 \* \* \* \*"\]\n/);
  // the watch line reads the watches and starts no blog; the blog's line reads no watch
  const SEEN = kv();
  await watchOne({ SEEN });
  const seen = [];
  const f = globalThis.fetch, l = console.log;
  globalThis.fetch = async (url, init = {}) => { seen.push(`${init.method || "GET"} ${url}`); return Response.json({ contact: { tags: ["demo-ready"] } }); };
  console.log = () => {};
  try {
    const env = { SEEN, GHL_TOKEN: "t", GITHUB_TOKEN: "g", GITHUB_REPO: "o/r" };
    await worker.scheduled({ cron: "23 14-18 * * mon-fri", scheduledTime: Date.UTC(2026, 11, 21, 14, 23), type: "scheduled" }, env, { waitUntil() {} });
    assert.equal(seen.length, 0);
    assert.ok(SEEN.m.has(WATCH_PREFIX + ID));
    await worker.scheduled({ cron: WATCH_CLOCK, scheduledTime: START + 46 * MIN, type: "scheduled" }, env, { waitUntil() {} });
  } finally { globalThis.fetch = f; console.log = l; }
  // since 27 Dec 2026 the same tick then asks for the calls that just ended (src/calls.js) and for the bookings (src/missed.js)
  assert.equal(seen[0], `GET https://services.leadconnectorhq.com/contacts/${ID}`);
  assert.equal(seen.length, 3);
  assert.match(seen[1], /^GET https:\/\/services\.leadconnectorhq\.com\/conversations\/messages\/export\?.*channel=Call/);
  assert.match(seen[2], /^GET https:\/\/services\.leadconnectorhq\.com\/calendars\/events\?/);
  assert.equal(SEEN.m.has(WATCH_PREFIX + ID), false);
});

test("the deploy job runs these tests before it puts the Worker live", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/deploy-worker.yml", import.meta.url), "utf8");
  assert.ok(y.indexOf("test/demo-watch.test.mjs") > 0 && y.indexOf("test/demo-watch.test.mjs") < y.indexOf("wrangler@4 deploy"));
});
