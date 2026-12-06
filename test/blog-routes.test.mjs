// The routes on each client's own Cloudflare zone (blog/routes.mjs), against a stand-in for Cloudflare's API that keeps
// routes the way Cloudflare's own pages describe them: list, create, get, replace and delete under
// /zones/{zone_id}/workers/routes, and a zone found by its name under /zones. Its error answers carry words and the key,
// so a test can see that neither is ever repeated.
import test from "node:test";
import assert from "node:assert/strict";
import { wanted, plan, routes } from "../blog/routes.mjs";

const TOKEN = "tokAbcdefghijklmnopqrstuvwxyz0123456789";
const ZONE = "0123456789abcdef0123456789abcdef";
const OTHER_ZONE = "fedcba9876543210fedcba9876543210";
const ACME = { domain: "acmetint.example", aliases: ["www.acmetint.example"], contactId: "contactAAAA0000001", shellPath: "/car-tinting/", footerList: 1, staticDirs: ["/styles/*", "/images/*"], otherTowns: [] };
const OTHER = { ...ACME, domain: "otherco.example", aliases: [] };
const nowait = async () => {};

function cloudflare({ zones = { "acmetint.example": ZONE, "otherco.example": OTHER_ZONE }, have = [], keepsFailOpen = true, takesFailOpenLater = true, answers = {} } = {}) {
  let next = 1;
  const newId = () => (next++).toString(16).padStart(32, "0");
  const store = have.map((r) => ({ id: newId(), pattern: r.pattern, script: r.script ?? null, failOpen: r.failOpen === true }));
  const calls = [];
  const reply = (status, result, extra = {}) => new Response(JSON.stringify({
    success: status === 200, result, messages: [], ...extra,
    errors: status === 200 ? [] : [{ code: 10000, message: `Authentication error for ${TOKEN} on acmetint.example` }],
  }), { status, headers: { "content-type": "application/json" } });
  const shown = (r) => ({ id: r.id, pattern: r.pattern, script: r.script, request_limit_fail_open: r.failOpen });
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url), method = init.method || "GET", body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, url: String(url), path: u.pathname, body, headers: init.headers || {} });
    if (answers[`${method} ${u.pathname}`]) return reply(answers[`${method} ${u.pathname}`], null);
    const p = u.pathname.replace(/^\/client\/v4/, "");
    if (p === "/zones" && method === "GET") {
      const name = u.searchParams.get("name");
      const found = zones[name] ? [{ id: zones[name], name, status: "active" }] : [];
      return reply(200, found, { result_info: { page: 1, per_page: 5, count: found.length, total_pages: 1 } });
    }
    const m = p.match(/^\/zones\/([0-9a-f]{32})\/workers\/routes(?:\/([0-9a-f]{32}))?$/);
    if (!m || !Object.values(zones).includes(m[1])) return reply(404, null);
    const id = m[2];
    if (!id && method === "GET") return reply(200, store.map(shown));
    if (!id && method === "POST") {
      if (store.some((r) => r.pattern === body.pattern)) return reply(409, null);
      const r = { id: newId(), pattern: body.pattern, script: body.script ?? null, failOpen: keepsFailOpen && body.request_limit_fail_open === true };
      store.push(r);
      return reply(200, shown(r));
    }
    const r = store.find((x) => x.id === id);
    if (!r) return reply(404, null);
    if (method === "GET") return reply(200, shown(r));
    if (method === "PUT") {
      Object.assign(r, { pattern: body.pattern, script: body.script ?? null, failOpen: takesFailOpenLater ? body.request_limit_fail_open === true : r.failOpen });
      return reply(200, shown(r));
    }
    if (method === "DELETE") { store.splice(store.indexOf(r), 1); return reply(200, { id: r.id }); }
    return reply(405, null);
  };
  return { fetchFn, calls, store, writes: () => calls.filter((c) => c.method !== "GET") };
}

const run = (cf, mode, extra = {}) => routes({ mode, domains: [ACME.domain], clients: [ACME, OTHER], token: TOKEN, fetchFn: cf.fetchFn, wait: nowait, ...extra });

test("the routes a client needs: for each of his host names, his static folders with no Worker first, then everything else to the blog Worker", () => {
  assert.deepEqual(wanted(ACME), [
    { pattern: "acmetint.example/styles/*", script: null },
    { pattern: "acmetint.example/images/*", script: null },
    { pattern: "acmetint.example/*", script: "lumen-blog" },
    { pattern: "www.acmetint.example/styles/*", script: null },
    { pattern: "www.acmetint.example/images/*", script: null },
    { pattern: "www.acmetint.example/*", script: "lumen-blog" },
  ]);
  const p = plan(wanted(OTHER), [{ id: "a", pattern: "otherco.example/styles/*", script: null }, { id: "b", pattern: "otherco.example/*", script: "someone-else" }]);
  assert.deepEqual(p.map((s) => s.do), ["keep", "create", "conflict"]);
  assert.equal(p[2].held, "someone-else");
});

test("on a zone with none of them, each is added in that order, the Worker routes ask for fail open and are read back by their own id, and the key goes in the Authorization header only", async () => {
  const cf = cloudflare();
  const res = await run(cf, "live");
  assert.deepEqual(res.bad, []);
  assert.deepEqual(cf.calls[0].url, "https://api.cloudflare.com/client/v4/zones?name=acmetint.example&per_page=5");
  const posts = cf.calls.filter((c) => c.method === "POST");
  assert.deepEqual(posts.map((c) => c.body), wanted(ACME).map((w) => (w.script ? { pattern: w.pattern, script: w.script, request_limit_fail_open: true } : { pattern: w.pattern })));
  assert.deepEqual(cf.store.map((r) => [r.pattern, r.script, r.failOpen]), wanted(ACME).map((w) => [w.pattern, w.script, Boolean(w.script)]));
  for (const r of cf.store.filter((x) => x.script)) assert.ok(cf.calls.some((c) => c.method === "GET" && c.path.endsWith(`/workers/routes/${r.id}`)), r.pattern);
  for (const c of cf.calls) {
    assert.equal(c.headers.authorization, `Bearer ${TOKEN}`);
    assert.ok(!c.url.includes(TOKEN));
  }
  // a client who is not in this run is not looked at
  assert.ok(!cf.calls.some((c) => c.url.includes("otherco") || c.url.includes(OTHER_ZONE)));
  assert.ok(res.lines.some((l) => l === "acmetint.example: his routes are in place and read back"));
  assert.ok(!JSON.stringify(res).includes(TOKEN));
});

test("routes that are already right are left as they are: nothing is written", async () => {
  const cf = cloudflare({ have: wanted(ACME).map((w) => ({ ...w, failOpen: Boolean(w.script) })) });
  const res = await run(cf, "preview");
  assert.deepEqual(res.bad, []);
  assert.deepEqual(cf.writes(), []);
});

test("a pattern another Worker holds is never touched, and nothing at all is changed for that client", async () => {
  const cf = cloudflare({ have: [{ pattern: "acmetint.example/*", script: "someone-else", failOpen: true }] });
  const res = await run(cf, "live");
  assert.deepEqual(cf.writes(), []);
  assert.equal(res.bad.length, 1);
  assert.equal(res.bad[0][0], "acmetint.example");
  assert.match(res.bad[0][1], /^his routes could not be set: acmetint\.example\/\* already goes to someone-else, so nothing was changed$/);
  // and a host name outside his zone is refused before anything is written
  const away = cloudflare();
  const res2 = await routes({ mode: "live", domains: [ACME.domain], clients: [{ ...ACME, aliases: ["acme-tint.example"] }], token: TOKEN, fetchFn: away.fetchFn, wait: nowait });
  assert.deepEqual(away.writes(), []);
  assert.match(res2.bad[0][1], /acme-tint\.example is not inside the zone acmetint\.example/);
});

test("a Worker route that will not read fail open is set once more, and taken off again when it still does not: his site stays as it was", async () => {
  const cf = cloudflare({ keepsFailOpen: false, takesFailOpenLater: false });
  const res = await run(cf, "live");
  assert.equal(res.bad.length, 1);
  assert.match(res.bad[0][1], /acmetint\.example\/\* does not read back as fail open \(Cloudflare took the change but the route still does not read fail open\), so it was taken off again and his site is as it was/);
  assert.ok(cf.calls.some((c) => c.method === "PUT" && c.body.request_limit_fail_open === true), "it was tried once more first");
  assert.equal(cf.store.filter((r) => r.script).length, 0, "no Worker route is left on his zone");
  // set on the second try is enough
  const later = cloudflare({ keepsFailOpen: false, takesFailOpenLater: true });
  const ok = await run(later, "live");
  assert.deepEqual(ok.bad, []);
  assert.ok(later.store.filter((r) => r.script).every((r) => r.failOpen === true));
  assert.ok(ok.lines.includes("acmetint.example: acmetint.example/* set to fail open"));
});

test("a dry run only looks: nothing is written, and it says what is missing, what is in place and what else is on the zone", async () => {
  const cf = cloudflare({ have: [{ pattern: "acmetint.example/styles/*", script: null }, { pattern: "shop.acmetint.example/*", script: "shop-worker", failOpen: true }] });
  const res = await run(cf, "dry");
  assert.deepEqual(cf.writes(), []);
  assert.deepEqual(res.bad, []);
  for (const line of [
    "acmetint.example: zone acmetint.example found, 2 routes on it",
    "acmetint.example: acmetint.example/styles/*: in place",
    "acmetint.example: acmetint.example/*: missing, a preview or live run adds it",
    "acmetint.example: other route on the zone: shop.acmetint.example/* to shop-worker",
  ]) assert.ok(res.lines.includes(line), `${line}\n${res.lines.join("\n")}`);
});

test("Cloudflare's own words and the key never reach a line, only its status and number; a zone the key cannot see is said plainly; no key, no run", async () => {
  const denied = cloudflare({ answers: { "GET /client/v4/zones": 403 } });
  const res = await run(denied, "live");
  assert.equal(res.bad.length, 1);
  assert.match(res.bad[0][1], /the zone list could not be read \(Cloudflare answered 403 \(code 10000\)\)/);
  assert.ok(!JSON.stringify(res).includes(TOKEN));
  assert.doesNotMatch(JSON.stringify(res), /Authentication error/);
  const none = await run(cloudflare({ zones: {} }), "dry");
  assert.match(none.bad[0][1], /^his routes could not be checked: no Cloudflare zone for acmetint\.example can be seen with the bot's key$/);
  await assert.rejects(run(cloudflare(), "live", { token: " " }), /the Cloudflare token is not set/);
  await assert.rejects(run(cloudflare(), "all"), /the mode must be dry, preview or live/);
});
