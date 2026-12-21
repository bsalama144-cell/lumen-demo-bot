import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import worker from "../worker/src/index.js";
import * as client from "../worker/src/client.js";
import { FORM_FIELDS, PHOTOS_FIELD, DRAFT_RE, TAGS, QUOTE_FORM_FIELD, FEEDBACK_FORM_FIELD, SITE_PHONE_FIELD } from "../scripts/client-config.mjs";
import { slugify } from "../scripts/lib.mjs";
import { CRONS, LATER } from "../blog/config.mjs";

const ID = "abcDEF1234567890wxyz";
const DRAFT = "https://d-0123456789abcdef0123.lumen-demos-djs.pages.dev/harborlineplumbingdrain/";
const contact = (tags, extra = []) => ({ contact: { id: ID, companyName: "Harborline Plumbing & Drain", city: "Dayton", state: "OH", phone: "+19375550142", tags,
  customFields: [
    { id: FORM_FIELDS.hours_areas, value: "Mon-Fri 7-6" }, { id: FORM_FIELDS.services, value: "Leak repair" },
    { id: FORM_FIELDS.web_address, value: "harborline-plumbing.example" },
    { id: PHOTOS_FIELD, value: { u1: { url: "https://services.leadconnectorhq.com/documents/download/doc1", meta: { originalname: "a.jpg" } } } },
    { id: "5JsaUKD1KXK4pjcFwnX2", value: "https://maps.google.com/?cid=1" },
    { id: "6YaVS8wkSAfYlub88CRm", value: "https://demo.lumennyc.studio/harborlineplumbingdrain/" },
    { id: "someOtherTextField00", value: "MARKER-TEXT 12-3456789" },
    { id: "someOtherFileField00", value: { u9: { url: "https://services.leadconnectorhq.com/documents/download/MARKER-FILE" } } },
    ...extra] } });

function world(contactBody, { dispatch = 204 } = {}) {
  const calls = [], logs = [], store = new Map(), waits = [];
  const env = { GHL_TOKEN: "t", GITHUB_TOKEN: "g", GITHUB_REPO: "o/r", HOOK_SECRET: "s3cret",
    SEEN: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); } } };
  const fetchMock = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    if (String(url).includes("api.github.com")) return new Response(null, { status: dispatch });
    if ((init.method || "GET") === "GET") return contactBody ? Response.json(contactBody) : new Response("{}", { status: 400 });
    return Response.json({});
  };
  const send = async (path, body, method = "POST") => {
    const res = await worker.fetch(new Request("https://w.example" + path, { method, body: method === "POST" ? JSON.stringify(body) : undefined }), env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return res;
  };
  return { calls, logs, store, env, fetchMock, send };
}
const withMocks = async (w, fn) => {
  const f = globalThis.fetch, l = console.log;
  globalThis.fetch = w.fetchMock; console.log = (...a) => w.logs.push(a.join(" "));
  try { return await fn(); } finally { globalThis.fetch = f; console.log = l; }
};
const github = (w) => w.calls.filter((c) => c.url.includes("api.github.com"));
const writes = (w) => w.calls.filter((c) => c.url.includes("leadconnectorhq") && c.method !== "GET");

test("the Worker's constants match the scripts' constants", () => {
  assert.deepEqual(client.FIELDS, FORM_FIELDS);
  assert.equal(client.PHOTOS_FIELD, PHOTOS_FIELD);
  assert.equal(client.QUOTE_FORM_FIELD, QUOTE_FORM_FIELD);
  assert.equal(client.FEEDBACK_FORM_FIELD, FEEDBACK_FORM_FIELD);
  assert.equal(client.SITE_PHONE_FIELD, SITE_PHONE_FIELD);
  assert.equal(QUOTE_FORM_FIELD, "O8k8kj4n3i0oUfLTp2bU");
  assert.equal(SITE_PHONE_FIELD, "eUKk4YKBjKxexAzpSEZN");
  assert.equal(FEEDBACK_FORM_FIELD, "cduRlDiQqFD6GTRLdpAO");
  assert.equal(client.DRAFT_RE.source, DRAFT_RE.source);
  assert.equal(client.slugFor({ demo_link: "", business_name: "Joe's Towing & Recovery LLC" }), slugify("Joe's Towing & Recovery LLC"));
  const src = fs.readFileSync(new URL("../worker/src/client.js", import.meta.url), "utf8");
  const ids = new Set(src.match(/"[A-Za-z0-9]{20}"/g).map((s) => s.slice(1, -1)));
  assert.deepEqual([...ids].sort(), [...Object.values(FORM_FIELDS), PHOTOS_FIELD, QUOTE_FORM_FIELD, FEEDBACK_FORM_FIELD, SITE_PHONE_FIELD, "5JsaUKD1KXK4pjcFwnX2", "6YaVS8wkSAfYlub88CRm"].sort());
  assert.doesNotMatch(src, /demo-ready|demo-failed/);
  assert.equal(TAGS.failed, "site-failed");
});

test("/client starts a build for a paying contact with form-in, sending only the listed values", async () => {
  const w = world(contact(["Paying ", "form-in"]));
  const res = await withMocks(w, () => w.send("/client", { contact_id: ID }));
  assert.equal(res.status, 202);
  const [g] = github(w);
  assert.equal(g.body.event_type, "build-client");
  assert.deepEqual(Object.keys(g.body.client_payload).sort(), ["business_name", "city", "contact_id", "form", "ghl_forms", "google_link", "photos", "site_phone", "slug", "state"]);
  assert.deepEqual(g.body.client_payload.ghl_forms, { quote: "", feedback: "" });
  assert.equal(g.body.client_payload.site_phone, "");
  assert.equal(g.body.client_payload.slug, "harborlineplumbingdrain");
  assert.deepEqual(g.body.client_payload.form, { hours_areas: "Mon-Fri 7-6", locations: "", services: "Leak repair", web_address: "harborline-plumbing.example", anything_else: "" });
  assert.deepEqual(g.body.client_payload.photos, ["https://services.leadconnectorhq.com/documents/download/doc1"]);
  assert.doesNotMatch(JSON.stringify(w.calls.filter((c) => c.method !== "GET")) + w.logs.join("\n"), /MARKER/);
  assert.deepEqual(writes(w), []);
});

test("/client reads his two form ids and sends them under one key, inside GitHub's limit of 10", async () => {
  const w = world(contact(["paying", "form-in"], [{ id: QUOTE_FORM_FIELD, value: " QuoteFormFixture0001 " }, { id: FEEDBACK_FORM_FIELD, value: "FeedbackFixture00002" }]));
  const res = await withMocks(w, () => w.send("/client", { contact_id: ID }));
  assert.equal(res.status, 202);
  const p = github(w)[0].body.client_payload;
  assert.deepEqual(p.ghl_forms, { quote: "QuoteFormFixture0001", feedback: "FeedbackFixture00002" });
  assert.ok(Object.keys(p).length <= 10, "GitHub refuses a dispatch with more than 10 top-level keys");
});

test("/client sends his Site Phone, and never the contact's own Phone (his cell)", async () => {
  const w = world(contact(["paying", "form-in"], [{ id: SITE_PHONE_FIELD, value: " (937) 555-0199 " }]));
  const res = await withMocks(w, () => w.send("/client", { contact_id: ID }));
  assert.equal(res.status, 202);
  const p = github(w)[0].body.client_payload;
  assert.equal(p.site_phone, "(937) 555-0199");
  assert.equal("phone" in p, false);
  assert.doesNotMatch(JSON.stringify(p), /5550142/);
  assert.ok(Object.keys(p).length <= 10, "GitHub refuses a dispatch with more than 10 top-level keys");
});

test("a very long paste in the Site Phone field stays small in the dispatch", async () => {
  const w = world(contact(["paying", "form-in"], [{ id: SITE_PHONE_FIELD, value: "9".repeat(70000) }]));
  await withMocks(w, () => w.send("/client", { contact_id: ID }));
  assert.equal(github(w)[0].body.client_payload.site_phone.length, 40);
});

test("a very long paste in a form id field stays small in the dispatch", async () => {
  const w = world(contact(["paying", "form-in"], [{ id: QUOTE_FORM_FIELD, value: "x".repeat(70000) }]));
  await withMocks(w, () => w.send("/client", { contact_id: ID }));
  assert.equal(github(w)[0].body.client_payload.ghl_forms.quote.length, 200);
});

test("build-client works in place of form-in, and a contact with no Demo Link gets a slug from its name", async () => {
  const c = contact(["paying", "build-client"]);
  c.contact.customFields = c.contact.customFields.filter((f) => f.id !== "6YaVS8wkSAfYlub88CRm");
  const w = world(c);
  await withMocks(w, () => w.send("/client", { customData: { contact_id: ID } }));
  assert.equal(github(w)[0].body.client_payload.slug, slugify("Harborline Plumbing & Drain"));
});

test("an id that fails the tag check gets no build, no note and no tag", async () => {
  for (const tags of [["form-in"], ["paying"], []]) {
    const w = world(contact(tags));
    const res = await withMocks(w, () => w.send("/client", { contact_id: ID }));
    assert.equal(res.status, 200);
    assert.deepEqual(github(w), []);
    assert.deepEqual(writes(w), []);
    assert.equal(w.store.size, 0);
  }
  const none = world(null);
  assert.equal((await withMocks(none, () => none.send("/client", { contact_id: ID }))).status, 502);
  assert.deepEqual(writes(none), []);
  const bad = world(contact(["paying", "form-in"]));
  assert.equal((await withMocks(bad, () => bad.send("/client", { contact_id: "x" }))).status, 400);
  assert.deepEqual(bad.calls, []);
});

test("a second start inside 5 minutes is ignored without reading GoHighLevel, and six a day is the cap", async () => {
  const w = world(contact(["paying", "form-in"]));
  await withMocks(w, () => w.send("/client", { contact_id: ID }));
  const n = w.calls.length;
  const res = await withMocks(w, () => w.send("/client", { contact_id: ID }));
  assert.equal((await res.json()).ignored, "repeat within 5 minutes");
  assert.equal(w.calls.length, n);
  w.store.delete("client:" + ID); w.store.set("clientday:" + ID, "6");
  assert.equal((await (await withMocks(w, () => w.send("/client", { contact_id: ID }))).json()).ignored, "6 starts in 24 hours");
});

test("an eligible contact that cannot start gets one plain note and tag site-failed, and may retry", async () => {
  const c = contact(["paying", "form-in"]);
  c.contact.customFields = c.contact.customFields.filter((f) => f.id !== "5JsaUKD1KXK4pjcFwnX2");
  const w = world(c);
  await withMocks(w, () => w.send("/client", { contact_id: ID }));
  const wr = writes(w);
  assert.equal(wr[0].body.body, "Client site build failed: the contact has no Google Link");
  assert.deepEqual(wr[1].body.tags, ["site-failed", "build-client", "go-live"]);
  assert.equal(wr[1].method, "DELETE");
  assert.deepEqual(wr[2].body.tags, ["site-failed"]);
  assert.equal(w.store.has("client:" + ID), false);
});

test("GoHighLevel's error text never reaches the answer or the logs", async () => {
  const marker = (status) => new Response(JSON.stringify({ message: "MARKER-ERR Harborline 9375550142" }), { status });
  const readFails = world(contact(["paying", "form-in"]));
  readFails.fetchMock = async (url, init = {}) => { readFails.calls.push({ url: String(url), method: init.method || "GET" }); return marker(422); };
  const res = await withMocks(readFails, () => readFails.send("/client", { contact_id: ID }));
  assert.equal(res.status, 502);
  assert.doesNotMatch((await res.text()) + readFails.logs.join("\n"), /MARKER/);
  const c = contact(["paying", "form-in"]);
  c.contact.customFields = c.contact.customFields.filter((f) => f.id !== "5JsaUKD1KXK4pjcFwnX2");
  const writeFails = world(c);
  const base = writeFails.fetchMock;
  writeFails.fetchMock = async (url, init = {}) => ((init.method || "GET") === "GET" ? base(url, init) : (writeFails.calls.push({ url: String(url), method: init.method }), marker(422)));
  const res2 = await withMocks(writeFails, () => writeFails.send("/client", { contact_id: ID }));
  assert.equal(res2.status, 202);
  assert.ok(writeFails.logs.some((l) => l.includes("GoHighLevel answered 422")));
  assert.doesNotMatch((await res2.text()) + writeFails.logs.join("\n"), /MARKER/);
  const notJson = world(c);
  notJson.fetchMock = async (url, init = {}) => ((init.method || "GET") === "GET" ? base(url, init) : (notJson.calls.push({ url: String(url), method: init.method }), new Response("<html>MARKER-HTML 9375550142", { status: 200 })));
  const res3 = await withMocks(notJson, () => notJson.send("/client", { contact_id: ID }));
  assert.equal(res3.status, 202);
  assert.ok(notJson.logs.some((l) => l.includes("GoHighLevel answered 200 with unreadable JSON")));
  assert.doesNotMatch((await res3.text()) + notJson.logs.join("\n"), /MARKER/);
});

test("a failed contact read is logged with its status only and answered 502; a missing contact stays a quiet 200", async () => {
  for (const status of [401, 429, 500, 503]) {
    const w = world(contact(["paying", "form-in"]));
    w.fetchMock = async (url, init = {}) => { w.calls.push({ url: String(url), method: init.method || "GET" }); return new Response("MARKER-ERR Harborline 9375550142", { status }); };
    const res = await withMocks(w, () => w.send("/client", { contact_id: ID }));
    assert.equal(res.status, 502);
    assert.deepEqual(w.logs, [`contact read failed ${status}`]);
    assert.doesNotMatch(await res.text(), /MARKER|Harborline|9375550142/);
    assert.deepEqual(github(w), []);
    assert.deepEqual(writes(w), []);
    assert.equal(w.store.size, 0);
  }
  const gone = world(contact(["paying", "form-in"]));
  gone.fetchMock = async (url, init = {}) => { gone.calls.push({ url: String(url), method: init.method || "GET" }); return new Response("MARKER", { status: 404 }); };
  const res = await withMocks(gone, () => gone.send("/golive", { contact_id: ID }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ignored, "not eligible");
  assert.deepEqual(gone.logs, []);
});

test("a key store error on the retry key still leaves the note and tag site-failed", async () => {
  const c = contact(["paying", "form-in"]);
  c.contact.customFields = c.contact.customFields.filter((f) => f.id !== "5JsaUKD1KXK4pjcFwnX2");
  const w = world(c);
  w.env.SEEN.delete = async () => { throw new Error("store down"); };
  assert.equal((await withMocks(w, () => w.send("/client", { contact_id: ID }))).status, 202);
  const wr = writes(w);
  assert.equal(wr[0].body.body, "Client site build failed: the contact has no Google Link");
  assert.deepEqual(wr[2].body.tags, ["site-failed"]);
  assert.equal(wr[2].method, "POST");
});

test("/golive needs the go-live tag and a draft link in the bot's own shape", async () => {
  const ok = world(contact(["go-live"], [{ id: "theDraftLinkField000", value: DRAFT }]));
  assert.equal((await withMocks(ok, () => ok.send("/golive", { contact_id: ID }))).status, 202);
  assert.deepEqual(github(ok)[0].body, { event_type: "client-go-live", client_payload: { contact_id: ID, draft_link: DRAFT, business_name: "Harborline Plumbing & Drain" } });
  const noTag = world(contact(["paying"], [{ id: "theDraftLinkField000", value: DRAFT }]));
  await withMocks(noTag, () => noTag.send("/golive", { contact_id: ID }));
  assert.deepEqual(github(noTag), []);
  assert.deepEqual(writes(noTag), []);
  const noDraft = world(contact(["go-live"]));
  await withMocks(noDraft, () => noDraft.send("/golive", { contact_id: ID }));
  assert.deepEqual(github(noDraft), []);
  assert.equal(writes(noDraft)[0].body.body, "Client site build failed: tag go-live was added but this contact has no Draft Link yet");
});

test("the demo route behaves as before", async () => {
  const w = world(contact([]));
  assert.equal((await withMocks(w, () => w.send("/hook/wrong", { contact_id: ID }))).status, 404);
  assert.equal((await withMocks(w, () => w.send("/client", null, "GET"))).status, 404);
  const res = await withMocks(w, () => w.send("/hook/s3cret", { contact_id: ID, company_name: "Harborline Plumbing & Drain", google_link: "https://maps.google.com/?cid=1", city: "Dayton", state: "OH", phone: "+19375550142", trade: "Plumber" }));
  assert.equal(res.status, 202);
  assert.deepEqual(github(w)[0].body, { event_type: "build-demo", client_payload: { contact_id: ID, google_link: "https://maps.google.com/?cid=1", business_name: "Harborline Plumbing & Drain", city: "Dayton", state: "OH", phone: "+19375550142", trade: "Plumber", slug: "harborlineplumbingdrain" } });
  assert.equal((await (await withMocks(w, () => w.send("/hook/s3cret", { contact_id: ID }))).json()).ignored, "repeat within 30 minutes");
});

test("the deploy job tests first, deploys the one Worker, and proves the new code is live", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/deploy-worker.yml", import.meta.url), "utf8");
  assert.match(y, /paths:\s*\[?\s*["']?worker\/\*\*/);
  assert.ok(y.indexOf("node --test test/worker.test.mjs") < y.indexOf("wrangler@4 deploy"));
  assert.match(y, /https:\/\/lumen-demo-hook\.bsalama144\.workers\.dev\/client/);
  assert.doesNotMatch(y, /secret put|pages deploy/);
  // a hand run from another branch must not put that branch's Worker live
  assert.match(y, /\n  deploy:\n(    .*\n)*?    if: github\.ref == 'refs\/heads\/main'\n/);
});

// ---------- Monday's blog start, on Cloudflare's clock ----------
// GitHub's own schedule started the blog's Monday runs of 7 Dec 2026 about 13 hours late. Cloudflare's clock starts them
// on time: the Worker wakes on Mondays and, at the blog job's own three starts in New York, asks GitHub for the run.

const BLOG_CLOCK_LINE = "23 14-18 * * mon-fri";
const MON_WINTER = (h, m = 23) => Date.UTC(2026, 11, 14, h, m); // Monday 14 Dec 2026: New York is 5 hours behind UTC
const MON_SUMMER = (h, m = 23) => Date.UTC(2026, 6, 6, h, m); // Monday 6 Jul 2026: New York is 4 hours behind UTC

function clockWorld(status = 204) {
  const calls = [];
  const env = { GITHUB_TOKEN: "g", GITHUB_REPO: "o/r" };
  const fetchMock = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    return new Response(null, { status });
  };
  const tick = async (cron, scheduledTime) => {
    const f = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try { return await worker.scheduled({ cron, scheduledTime, type: "scheduled" }, env, { waitUntil() {} }); } finally { globalThis.fetch = f; }
  };
  return { calls, tick };
}

test("the Worker wakes at 23 past each hour from 14:00 to 18:00 UTC from Monday to Friday, which holds the blog's New York starts all year", async () => {
  const { BLOG_CLOCK, blogStartAt } = await import("../worker/src/blog-clock.js");
  assert.equal(BLOG_CLOCK, BLOG_CLOCK_LINE);
  // Cloudflare runs cron lines on UTC, and its weekdays run 1 = Sunday to 7 = Saturday, so the day is named, not numbered.
  const toml = fs.readFileSync(new URL("../worker/wrangler.toml", import.meta.url), "utf8");
  // the second line is the watch on demo builds (worker/src/watch.js, test/demo-watch.test.mjs)
  assert.match(toml, /\n\[triggers\]\ncrons = \["23 14-18 \* \* mon-fri", "\*\/10 \* \* \* \*"\]\n/);
  // Every Monday for three years, in summer time and in winter time: the blog job's own three starts, in their order.
  // Tuesday to Friday: the one morning start. The weekend: none.
  const due = (t) => [14, 15, 16, 17, 18].map((h) => blogStartAt(t + h * 36e5 + 23 * 6e4)).filter(Boolean);
  let mondays = 0;
  for (let t = Date.UTC(2026, 0, 5); t < Date.UTC(2029, 0, 1); t += 7 * 864e5) {
    const day = (n) => new Date(t + n * 864e5).toISOString().slice(0, 10);
    assert.deepEqual(due(t), CRONS, day(0));
    for (const n of [1, 2, 3, 4]) assert.deepEqual(due(t + n * 864e5), [LATER], day(n));
    for (const n of [5, 6]) assert.deepEqual(due(t + n * 864e5), [], day(n));
    mondays++;
  }
  assert.equal(mondays, 156);
  // the morning start is 10:23 in New York, in winter time and in summer time
  assert.equal(blogStartAt(Date.UTC(2026, 11, 15, 15, 23)), LATER);
  assert.equal(blogStartAt(Date.UTC(2026, 6, 14, 14, 23)), LATER);
  // never at another minute
  assert.equal(blogStartAt(MON_WINTER(15, 0)), null);
  assert.equal(blogStartAt(MON_WINTER(15, 24)), null);
});

test("at each start the Worker asks GitHub for one blog run naming that start, and at the other hours it asks for nothing", async () => {
  const w = clockWorld();
  const plan = [[MON_WINTER(14), null], [MON_WINTER(15), CRONS[0]], [MON_WINTER(16), CRONS[1]], [MON_WINTER(17), null], [MON_WINTER(18), CRONS[2]],
    [MON_SUMMER(14), CRONS[0]], [MON_SUMMER(15), CRONS[1]], [MON_SUMMER(16), null], [MON_SUMMER(17), CRONS[2]], [MON_SUMMER(18), null]];
  for (const [t, line] of plan) {
    const before = w.calls.length;
    await w.tick(BLOG_CLOCK_LINE, t);
    const made = w.calls.slice(before);
    const at = new Date(t).toISOString();
    if (!line) { assert.equal(made.length, 0, at); continue; }
    assert.equal(made.length, 1, at);
    assert.equal(made[0].url, "https://api.github.com/repos/o/r/dispatches");
    assert.equal(made[0].method, "POST");
    assert.equal(made[0].headers.Authorization, "Bearer g");
    assert.equal(made[0].headers["User-Agent"], "lumen-demo-hook");
    assert.deepEqual(made[0].body, { event_type: "blog-weekly", client_payload: { cron: line } }, at);
  }
  // a cron line that is not the blog's starts nothing
  await w.tick("0 15 * * *", MON_WINTER(15, 0));
  await w.tick("23 15 * * mon", MON_WINTER(15));
  assert.equal(w.calls.length, 6);
  // the day after, at 10:23 in New York: one run, naming the weekday start
  await w.tick(BLOG_CLOCK_LINE, MON_WINTER(15) + 864e5);
  assert.equal(w.calls.length, 7);
  assert.deepEqual(w.calls[6].body, { event_type: "blog-weekly", client_payload: { cron: LATER } });
});

test("a start GitHub refuses fails the Worker's cron run, so Cloudflare's list of past cron runs shows it", async () => {
  await assert.rejects(clockWorld(401).tick(BLOG_CLOCK_LINE, MON_WINTER(15)), /GitHub refused the blog start "23 10 \* \* 1": 401/);
});
