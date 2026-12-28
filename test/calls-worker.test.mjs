// The clock behind the call notes (worker/src/calls.js): which ended calls start a run on GitHub, that no call starts
// twice, that a client or someone who said stop never does, and that a run GitHub lost is started again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import worker from "../worker/src/index.js";
import { WATCH_CLOCK } from "../worker/src/watch.js";
import { CALL_PREFIX, LOOKS, MOST_STARTS, WINDOW_MS, checkCalls, ended } from "../worker/src/calls.js";
import { ALERT_FIELDS } from "../worker/src/call-rules.js";
import { SWITCH } from "../worker/src/call-switch.js";

const MIN = 60 * 1000, HOUR = 60 * MIN;
const NOW = Date.UTC(2027, 0, 5, 20, 0, 0); // Tue 5 Jan 2027, 3:00 PM in New York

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

// One call as the export gives it: ended this many minutes ago, this long.
const call = (id, { endedAgo = 10, secs = 120, status = "completed", direction = "outbound", contactId = "c-" + id, messageType = "TYPE_CALL" } = {}) =>
  ({ id, contactId, direction, status, messageType, dateAdded: new Date(NOW - endedAgo * MIN - secs * 1000).toISOString(), meta: { call: { duration: secs, status } } });

// GoHighLevel and GitHub as this clock sees them.
function world({ calls = [], tags = {}, fields = {}, runs = [], refuse = 204, exportFails = false, runsFail = false, contactFails = [] } = {}) {
  const asked = [], started = [];
  const ghl = async (env, method, path, body) => {
    asked.push({ method, path, body });
    if (path.startsWith("/conversations/messages/export")) {
      if (exportFails) throw new Error("GoHighLevel GET 500 some words of an answer");
      return { messages: calls };
    }
    const [, id, rest] = path.match(/^\/contacts\/([^/]+)(\/.*)?$/) || [];
    if (contactFails.includes(id)) throw new Error("GoHighLevel GET 503 some words of an answer");
    if (method === "GET" && !rest) return { contact: { id, tags: tags[id] || [], customFields: fields[id] } };
    return {};
  };
  const fetcher = async (url, o = {}) => {
    if (String(url).endsWith("/dispatches")) {
      started.push({ url: String(url), headers: o.headers, body: JSON.parse(o.body) });
      return new Response(null, { status: refuse });
    }
    if (String(url).includes("/actions/workflows/call-notes.yml/runs")) {
      if (runsFail) return new Response("no", { status: 500 });
      return Response.json({ workflow_runs: runs });
    }
    throw new Error("unexpected " + url);
  };
  return { asked, started, ghl, fetcher, notes: () => asked.filter((a) => a.path.endsWith("/notes") && a.method === "POST") };
}
const env = (SEEN = kv()) => ({ GHL_TOKEN: "t", GITHUB_TOKEN: "g", GITHUB_REPO: "o/r", GHL_LOCATION_ID: "loc", SEEN });
const quiet = async (f) => { const l = console.log, said = []; console.log = (...a) => said.push(a.join(" ")); try { return [await f(), said.join("\n")]; } finally { console.log = l; } };
const ids = (w) => w.started.map((s) => s.body.client_payload.message_id);
const state = (e, id) => e.SEEN.m.get(CALL_PREFIX + id)?.metadata;

test("a call counts once it is over, long enough, answered, and recent", () => {
  const list = [
    call("good"), call("inbound", { direction: "inbound" }),
    call("short", { secs: 29 }), call("edge", { secs: 30 }),
    call("justover", { endedAgo: 2 }), call("old", { endedAgo: WINDOW_MS / MIN + 1 }),
    call("noanswer", { status: "no-answer" }), call("voicemail", { status: "voicemail" }),
    call("text", { messageType: "TYPE_SMS" }),
    { ...call("nocontact"), contactId: undefined }, { ...call("nometa"), meta: undefined },
  ];
  assert.deepEqual(ended(list, NOW).map((c) => c.id), ["good", "inbound", "edge"]);
});

test("each ended call starts one run that carries only its message id, and is never started twice", async () => {
  const e = env(), w = world({ calls: [call("aaaaaaaaaa"), call("bbbbbbbbbb")] });
  await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  assert.deepEqual(ids(w).sort(), ["aaaaaaaaaa", "bbbbbbbbbb"]);
  assert.equal(w.started[0].url, "https://api.github.com/repos/o/r/dispatches");
  assert.equal(w.started[0].headers["User-Agent"], "lumen-demo-hook");
  assert.deepEqual(w.started.map((s) => [s.body.event_type, Object.keys(s.body.client_payload)]), [["call-notes", ["message_id"]], ["call-notes", ["message_id"]]]);
  assert.equal(state(e, "aaaaaaaaaa").s, "sent");
  assert.equal(e.SEEN.m.get(CALL_PREFIX + "aaaaaaaaaa").ttl, 3 * 24 * 3600);
  await quiet(() => checkCalls(e, NOW + 10 * MIN, w.ghl, w.fetcher));
  assert.equal(w.started.length, 2, "the next tick starts nothing new");
});

test("a paying client and someone who said stop are left alone, and are not asked about again", async () => {
  const e = env(), w = world({ calls: [call("payingcall", { contactId: "p" }), call("stoppedcall", { contactId: "s" }), call("normalcall", { contactId: "n" })],
    tags: { p: ["Paying "], s: ["stop-reply"], n: ["demo-ready"] } });
  await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  assert.deepEqual(ids(w), ["normalcall"]);
  assert.equal(state(e, "payingcall").s, "skip");
  const before = w.asked.length;
  await quiet(() => checkCalls(e, NOW + 10 * MIN, w.ghl, w.fetcher));
  assert.equal(w.asked.length - before, 1, "only the export is read again");
});

test("the call on which someone became a client takes the sales notes out of their alert, once", async () => {
  const old = Object.values(ALERT_FIELDS).map((id) => ({ id, value: "Start with: The payment link." }));
  const e = env(), w = world({ calls: [call("payingcall", { contactId: "p" }), call("clientcall", { contactId: "q" })], tags: { p: ["paying"], q: ["paying"] },
    fields: { p: [{ id: "someOtherField", value: "stays" }, ...old], q: [{ id: "someOtherField", value: "stays" }] } });
  await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  const puts = w.asked.filter((a) => a.method === "PUT");
  assert.deepEqual(puts, [{ method: "PUT", path: "/contacts/p", body: { customFields: [...Object.values(ALERT_FIELDS), SWITCH.lineField].map((id) => ({ id, field_value: "" })) } }]);
  assert.equal(state(e, "payingcall").s, "skip");
  assert.equal(w.started.length, 0);
  // the sentence for the text an hour before goes too, also when it stands there alone
  const e2 = env(), w2 = world({ calls: [call("payingcall", { contactId: "p" })], tags: { p: ["paying"] }, fields: { p: [{ id: "lineFieldId", value: "I'll show you the page" }] } });
  await quiet(() => checkCalls(e2, NOW, w2.ghl, w2.fetcher, { lineField: "lineFieldId" }));
  assert.deepEqual(w2.asked.filter((a) => a.method === "PUT").map((a) => a.body.customFields.at(-1)), [{ id: "lineFieldId", field_value: "" }]);
});

test("a busy hour is spread over the ticks, oldest call first", async () => {
  const many = Array.from({ length: MOST_STARTS + 3 }, (_, i) => call("call" + String(i).padStart(6, "0"), { endedAgo: 100 - i }));
  const e = env(), w = world({ calls: [...many].reverse() });
  await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  assert.deepEqual(ids(w), many.slice(0, MOST_STARTS).map((c) => c.id));
  await quiet(() => checkCalls(e, NOW + 10 * MIN, w.ghl, w.fetcher));
  assert.equal(new Set(ids(w)).size, MOST_STARTS + 3);
});

test("a contact GoHighLevel will not read is left for the next tick, and the others still start", async () => {
  const e = env(), w = world({ calls: [call("unreadable1", { contactId: "x" }), call("readable001")], contactFails: ["x"] });
  const [, said] = await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  assert.deepEqual(ids(w), ["readable001"]);
  assert.equal(state(e, "unreadable1"), undefined);
  assert.doesNotMatch(said, /some words of an answer/);
});

test("the log tells the status GoHighLevel answered, not a number from the address", async () => {
  const said = async (message) => (await quiet(() => checkCalls(env(), NOW, async () => { throw new Error(message); }, async () => Response.json({}))))[1];
  assert.match(await said("GoHighLevel GET /conversations/messages/export?limit=300&channel=Call 503 some 404 words"), /\(503\)/);
  assert.match(await said("the network is gone 500 miles away"), /\(no answer\)/);
});

test("a green run closes the call", async () => {
  const e = env(), first = world({ calls: [call("aaaaaaaaaa")] });
  await quiet(() => checkCalls(e, NOW, first.ghl, first.fetcher));
  const w = world({ runs: [{ display_title: "call notes aaaaaaaaaa", status: "completed", conclusion: "success", created_at: new Date(NOW + 1000).toISOString() }] });
  await quiet(() => checkCalls(e, NOW + 20 * MIN, w.ghl, w.fetcher));
  assert.equal(state(e, "aaaaaaaaaa").s, "sent", "not looked at before its half hour");
  await quiet(() => checkCalls(e, NOW + LOOKS[0] + MIN, w.ghl, w.fetcher));
  assert.equal(state(e, "aaaaaaaaaa").s, "done");
  assert.equal(w.started.length, 0);
});

test("a run that failed or never came is started again, four times in all, then one note says there are no notes", async () => {
  const e = env();
  let w = world({ calls: [call("aaaaaaaaaa", { contactId: "c1" })] });
  await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  let t = NOW, starts = 1;
  for (const [i, wait] of LOOKS.entries()) {
    t += wait + MIN;
    const failed = { display_title: "call notes aaaaaaaaaa", status: "completed", conclusion: "failure", created_at: new Date(t - wait).toISOString() };
    w = world({ runs: i % 2 ? [] : [failed] });
    await quiet(() => checkCalls(e, t, w.ghl, w.fetcher));
    if (i < LOOKS.length - 1) {
      assert.deepEqual(ids(w), ["aaaaaaaaaa"], `look ${i + 1}`);
      assert.equal(state(e, "aaaaaaaaaa").n, ++starts);
      assert.equal(w.notes().length, 0);
    }
  }
  assert.equal(starts, 4);
  assert.equal(w.started.length, 0);
  assert.equal(state(e, "aaaaaaaaaa").s, "failed");
  assert.equal(w.notes().length, 1);
  assert.equal(w.notes()[0].path, "/contacts/c1/notes");
  assert.match(w.notes()[0].body.body, /^No call notes for Tue 5 Jan, 2:48 PM: /);
  await quiet(() => checkCalls(e, t + HOUR, w.ghl, w.fetcher));
  assert.equal(w.notes().length, 1, "said once");
});

test("a run still at work is waited for", async () => {
  const e = env(), first = world({ calls: [call("aaaaaaaaaa")] });
  await quiet(() => checkCalls(e, NOW, first.ghl, first.fetcher));
  const w = world({ runs: [{ display_title: "call notes aaaaaaaaaa", status: "in_progress", conclusion: null }] });
  await quiet(() => checkCalls(e, NOW + LOOKS[0] + MIN, w.ghl, w.fetcher));
  assert.equal(state(e, "aaaaaaaaaa").s, "sent");
  assert.equal(w.started.length, 0);
});

test("when GitHub's list cannot be read nothing is started again and nobody is told anything false", async () => {
  const e = env(), first = world({ calls: [call("aaaaaaaaaa")] });
  await quiet(() => checkCalls(e, NOW, first.ghl, first.fetcher));
  const w = world({ runsFail: true });
  await quiet(() => checkCalls(e, NOW + 5 * HOUR, w.ghl, w.fetcher));
  assert.equal(w.started.length, 0);
  assert.equal(w.notes().length, 0);
  assert.equal(state(e, "aaaaaaaaaa").s, "sent");
});

test("a start GitHub refuses is tried again at the next tick", async () => {
  const e = env();
  const [, said] = await quiet(async () => { const w = world({ calls: [call("aaaaaaaaaa")], refuse: 403 }); await checkCalls(e, NOW, w.ghl, w.fetcher); });
  assert.match(said, /403/);
  const w = world({ runs: [] });
  await quiet(() => checkCalls(e, NOW + 10 * MIN, w.ghl, w.fetcher));
  assert.deepEqual(ids(w), ["aaaaaaaaaa"]);
});

test("the tick runs both watches, and trouble in this one never stops the demo watch", async () => {
  const e = env(), f = globalThis.fetch, seen = [];
  await e.SEEN.put("watch:demo1", "0", { metadata: { at: NOW - 60 * MIN, name: "Somebody" } });
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).includes("/conversations/messages/export")) return new Response("some words of an answer", { status: 500 });
    return Response.json({ contact: { tags: ["demo-ready"] } });
  };
  try {
    const [, said] = await quiet(() => worker.scheduled({ cron: WATCH_CLOCK, scheduledTime: NOW }, e));
    assert.equal(e.SEEN.m.has("watch:demo1"), false, "the demo watch did its work");
    assert.ok(seen.some((u) => u.includes("/conversations/messages/export")));
    assert.doesNotMatch(said, /some words of an answer/);
  } finally { globalThis.fetch = f; }
});

test("the export asks for calls only, of this account, from the start of the window", async () => {
  const e = env(), w = world();
  await quiet(() => checkCalls(e, NOW, w.ghl, w.fetcher));
  const q = new URL("https://x" + w.asked[0].path).searchParams;
  assert.equal(q.get("locationId"), "loc");
  assert.equal(q.get("channel"), "Call");
  assert.equal(Date.parse(q.get("startDate")), NOW - WINDOW_MS - 90 * MIN, "a long call began before the window");
});

test("the log of a tick holds ids and outcomes, no names, numbers or words", () => {
  const src = fs.readFileSync(new URL("../worker/src/calls.js", import.meta.url), "utf8");
  for (const line of src.split("\n").filter((l) => l.includes("console.log"))) assert.doesNotMatch(line, /companyName|firstName|phone|body\b|e\.message/);
});
