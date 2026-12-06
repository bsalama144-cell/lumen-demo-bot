// The Worker in front of each client site (design 7.2). Runs under plain Node with three stand-ins: the assets binding,
// the origin (globalThis.fetch) and a small HTMLRewriter that knows only the two selectors the Worker uses.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handler } from "../blog-worker/src/index.js";
import { decide, mergeSitemap, hostFor, gate, etagOut, etagIn, pageLike, FOOTER_LINK as WORKER_LINK, PASS_HEADER } from "../blog-worker/src/logic.js";
import { FOOTER_LINK } from "../blog/config.mjs";

const HOSTS = { "acmetint.example": { aliases: ["www.acmetint.example"], footerList: 1, live: true } };
const KEY = "0123456789abcdef0123456789abcdef";
const PAGE = `<!DOCTYPE html><html><head><title>T</title></head><body><main><article class="review"><footer><ul class="footer-list"><li>review</li></ul></footer></article></main>
<footer class="site-footer"><ul class="footer-list"><li><a href="/a/">A</a></li></ul><ul class="footer-list">
<li><a href="/#contact">Contact</a></li>
</ul></footer></body></html>`;
const ENTRIES = "  <url><loc>https://acmetint.example/blog/</loc><lastmod>2026-12-07</lastmod></url>\n  <url><loc>https://acmetint.example/blog/x/</loc><lastmod>2026-12-07</lastmod></url>\n";
const URLSET = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://acmetint.example/</loc></url>\n</urlset>\n`;
const INDEX = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://acmetint.example/s1.xml</loc></sitemap></sitemapindex>`;

// ---------- stand-ins ----------

class FakeRewriter {
  constructor() { this.rules = {}; }
  on(selector, h) {
    if (!['footer.site-footer a[href="/blog/"]', "footer.site-footer ul.footer-list"].includes(selector)) throw new Error(`the test rewriter does not know ${selector}`);
    this.rules[selector] = h; return this;
  }
  transform(res) {
    const rules = this.rules;
    const run = async () => {
      const html = await res.text();
      const f = /<footer\b[^>]*class="[^"]*\bsite-footer\b[^"]*"[^>]*>[\s\S]*?<\/footer>/i.exec(html);
      if (!f) return html;
      const foot = f[0], events = [], inserts = [], waiting = [];
      for (const m of foot.matchAll(/<a\b[^>]*href="\/blog\/"[^>]*>/gi)) events.push({ at: m.index, sel: 'footer.site-footer a[href="/blog/"]' });
      for (const m of foot.matchAll(/<ul\b[^>]*class="[^"]*\bfooter-list\b[^"]*"[^>]*>/gi)) events.push({ at: m.index, sel: "footer.site-footer ul.footer-list", end: foot.indexOf("</ul>", m.index) });
      events.sort((a, b) => a.at - b.at);
      const fire = (upTo) => { for (const w of waiting.filter((x) => x.end <= upTo)) { waiting.splice(waiting.indexOf(w), 1); w.fn({ before: (content, o) => { assert.equal(o?.html, true); inserts.push({ at: w.end, content }); } }); } };
      for (const e of events) {
        fire(e.at);
        rules[e.sel]?.element?.({ onEndTag: (fn) => { if (e.end >= 0) waiting.push({ end: e.end, fn }); } });
      }
      fire(Infinity);
      let out = foot;
      for (const i of inserts.sort((a, b) => b.at - a.at)) out = out.slice(0, i.at) + i.content + out.slice(i.at);
      return html.slice(0, f.index) + out + html.slice(f.index + foot.length);
    };
    const stream = new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(await run())); c.close(); } });
    return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
  }
}

const TYPES = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", xml: "application/xml" };
function fakeEnv(files, over = {}) {
  const asked = [];
  return { asked, PREVIEW_KEY: KEY, ASSETS: { async fetch(input, init) {
    const req = input instanceof Request ? input : new Request(input, init);
    const p = new URL(req.url).pathname; asked.push(p);
    if (!(p in files)) return new Response("no such file", { status: 404 });
    return new Response(req.method === "HEAD" ? null : files[p], { status: 200, headers: { "content-type": TYPES[p.split(".").pop()] || "application/octet-stream", etag: '"asset-1"' } });
  } }, ...over };
}
const FILES = {
  "/acmetint.example/blog/index.html": "<html>index</html>", "/acmetint.example/blog/x/index.html": "<html>post x</html>", "/acmetint.example/blog/blog.css": ".a{}",
  "/acmetint.example/feed.xml": "<rss/>", "/acmetint.example/sitemap-entries.xml": ENTRIES,
  "/_preview/acmetint.example/blog/index.html": "<html>draft index</html>", "/_preview/acmetint.example/blog/x/index.html": "<html>draft x</html>",
  "/_preview/acmetint.example/sitemap-entries.xml": ENTRIES,
};

let realFetch, realRewriter, realError, origin, logged;
function setOrigin(fn) {
  origin = { calls: [] };
  globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    origin.calls.push({ url: req.url, method: req.method, headers: Object.fromEntries(req.headers), input, redirect: init?.redirect ?? req.redirect });
    return fn(req);
  };
}
const html = (body = PAGE, headers = {}) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
beforeEach(() => {
  realFetch = globalThis.fetch; realRewriter = globalThis.HTMLRewriter; realError = console.error;
  globalThis.HTMLRewriter = FakeRewriter; logged = []; console.error = (...a) => logged.push(a.join(" "));
  setOrigin(() => html());
});
afterEach(() => { globalThis.fetch = realFetch; globalThis.HTMLRewriter = realRewriter; console.error = realError; });

const ctx = () => { const c = { passed: 0, passThroughOnException() { c.passed++; } }; return c; };
const worker = handler(HOSTS);
const ask = (url, init = {}, env = fakeEnv(FILES), c = ctx()) => { const req = new Request(url, init); return worker.fetch(req, env, c).then((res) => ({ res, env, req, c })); };
const count = (s, needle) => s.split(needle).length - 1;

// ---------- the pure parts ----------

test("decide sorts every address into one of five kinds", () => {
  assert.deepEqual(decide("/blog"), { kind: "redirect", to: "/blog/" });
  assert.deepEqual(decide("/blog/"), { kind: "asset", file: "/blog/index.html" });
  assert.deepEqual(decide("/blog/signs-of-bad-tint"), { kind: "redirect", to: "/blog/signs-of-bad-tint/" });
  assert.deepEqual(decide("/blog/signs-of-bad-tint/"), { kind: "asset", file: "/blog/signs-of-bad-tint/index.html" });
  assert.deepEqual(decide("/blog/blog.css"), { kind: "asset", file: "/blog/blog.css" });
  assert.deepEqual(decide("/feed.xml"), { kind: "feed" });
  assert.deepEqual(decide("/sitemap.xml"), { kind: "sitemap" });
  for (const p of ["/", "/car-tinting/", "/blog/a/b/", "/blog/pic.png", "/blog/Index.html", "/blog/../x/", "/blogs/", "/blog//", "/feed.xml/", "/styles/styles.css"]) assert.deepEqual(decide(p), { kind: "page" }, p);
});

test("mergeSitemap adds the entries before the last closing urlset, and leaves anything else alone", () => {
  const out = mergeSitemap(URLSET, ENTRIES);
  assert.ok(out.includes(`${ENTRIES}</urlset>`));
  assert.equal(count(out, "</urlset>"), 1);
  assert.ok(out.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.equal(mergeSitemap(INDEX, ENTRIES), null);
  assert.equal(mergeSitemap("<html>not found</html>", ENTRIES), null);
  assert.equal(mergeSitemap(URLSET, ""), null);
  assert.equal(mergeSitemap(URLSET, "   \n"), null);
  assert.equal(mergeSitemap(out, ENTRIES), null, "a sitemap that already lists the blog is not given the entries twice");
});

test("hostFor finds a site by its name or an alias, whatever the case", () => {
  assert.deepEqual(hostFor("acmetint.example", HOSTS), { site: "acmetint.example", cfg: HOSTS["acmetint.example"] });
  assert.equal(hostFor("WWW.AcmeTint.example", HOSTS).site, "acmetint.example");
  assert.equal(hostFor("other.example", HOSTS), null);
  assert.equal(hostFor("evil-acmetint.example", HOSTS), null);
  assert.equal(hostFor("toString", HOSTS), null);
  assert.equal(hostFor("acmetint.example", {}), null);
});

test("gate lets the preview through only with the key and a listed site", async () => {
  const u = (s) => new URL(`https://lumen-blog.x.workers.dev${s}`);
  assert.deepEqual(await gate(u("/blog/"), "", KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u(`/blog/x/?k=${KEY}&site=acmetint.example&a=1`), "", KEY, HOSTS), { kind: "set", site: "acmetint.example", to: "/blog/x/?a=1" });
  assert.deepEqual(await gate(u(`/?k=${KEY}&site=acmetint.example`), "", KEY, HOSTS), { kind: "set", site: "acmetint.example", to: "/" });
  assert.deepEqual(await gate(u(`/?k=${KEY}&site=other.example`), "", KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u(`/?k=${KEY}&site=www.acmetint.example`), "", KEY, HOSTS), { kind: "deny" }, "an alias is not a site of its own");
  assert.deepEqual(await gate(u(`/?k=${KEY}`), "", KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u(`/?k=wrong&site=acmetint.example`), `lbk=${KEY}; lbs=acmetint.example`, KEY, HOSTS), { kind: "deny" }, "a wrong key in the address is never rescued by a cookie");
  assert.deepEqual(await gate(u("/blog/"), `a=b; lbk=${KEY}; lbs=acmetint.example`, KEY, HOSTS), { kind: "ok", site: "acmetint.example" });
  assert.deepEqual(await gate(u("/blog/"), `lbk=${KEY}; lbs=other.example`, KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u("/blog/"), `lbk=${KEY.slice(0, -1)}0; lbs=acmetint.example`, KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u("/blog/"), `lbk=${KEY}`, KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u("/?k=&site=acmetint.example"), "lbk=; lbs=acmetint.example", "", HOSTS), { kind: "deny" }, "no key set means no preview at all");
  assert.deepEqual(await gate(u("/"), "lbk=undefined; lbs=acmetint.example", undefined, HOSTS), { kind: "deny" });
});

test("a full stop taken into the end of the private link still opens the preview", async () => {
  // The Monday text ends the link with a full stop ("...is up: LINK. captions..."). A phone that takes the stop as part
  // of the link asks for site=acmetint.example. (a host name with one dot at its end names the same host).
  const u = (s) => new URL(`https://lumen-blog.x.workers.dev${s}`);
  assert.deepEqual(await gate(u(`/blog/x/?k=${KEY}&site=acmetint.example.`), "", KEY, HOSTS), { kind: "set", site: "acmetint.example", to: "/blog/x/" });
  assert.deepEqual(await gate(u(`/?k=${KEY}&site=other.example.`), "", KEY, HOSTS), { kind: "deny" });
  assert.deepEqual(await gate(u(`/?k=${KEY}&site=acmetint.example..`), "", KEY, HOSTS), { kind: "deny" }, "one dot, not two");
  assert.deepEqual(await gate(u(`/?k=${KEY}.&site=acmetint.example`), "", KEY, HOSTS), { kind: "deny" }, "the key is never trimmed");
  assert.deepEqual(await gate(u(`/?k=${KEY}&site=.`), "", KEY, HOSTS), { kind: "deny" });
});

test("the Worker's own tag marks a page it changed, and only its own tag is turned back into the site's", () => {
  assert.equal(etagOut('"abc"'), 'W/"abc-lb1"');
  assert.equal(etagOut('W/"abc"'), 'W/"abc-lb1"');
  assert.equal(etagOut(null), null);
  assert.equal(etagOut("abc"), null);
  assert.equal(etagIn('W/"abc-lb1"'), '"abc"');
  assert.equal(etagIn('"abc-lb1"'), '"abc"');
  assert.equal(etagIn('"zzz", W/"abc-lb1"'), '"abc"');
  assert.equal(etagIn('"abc"'), null, "a copy saved before the Worker was there is not one of ours");
  assert.equal(etagIn("*"), null);
  assert.equal(etagIn(null), null);
});

test("pageLike tells a page address from a file address", () => {
  for (const p of ["/", "/car-tinting/", "/car-tinting", "/about.html", "/blog/x/", "/a.b/"]) assert.equal(pageLike(p), true, p);
  for (const p of ["/robots.txt", "/favicon.ico", "/styles/styles.css", "/site.webmanifest", "/images/a.webp", "/sitemap.xml"]) assert.equal(pageLike(p), false, p);
});

test("the Worker and the page maker add the very same footer link", () => {
  assert.equal(WORKER_LINK, FOOTER_LINK);
  assert.equal(PASS_HEADER, "x-lumen-blog");
});

// ---------- on a client's own address ----------

test("an address the Worker has no settings for passes through and never touches the files", async () => {
  const { res, env, req, c } = await ask("https://other.example/blog/x/");
  assert.equal(await res.text(), PAGE);
  assert.deepEqual(env.asked, []);
  assert.equal(origin.calls.length, 1);
  assert.equal(origin.calls[0].input, req, "the very same request goes to the site");
  assert.equal(c.passed, 1, "fail open is switched on first");
});

test("a site with no public post yet is left exactly as it is: no link, no blog address, no sitemap lines", async () => {
  // Listed for the private preview only. Its routes may already be on, and its pages must not point at a blog that is not there.
  for (const cfg of [{ aliases: ["www.acmetint.example"], footerList: 1, live: false }, { aliases: ["www.acmetint.example"], footerList: 1 }]) {
    const quiet = handler({ "acmetint.example": cfg });
    for (const url of ["https://acmetint.example/car-tinting/", "https://www.acmetint.example/", "https://acmetint.example/blog/", "https://acmetint.example/blog/x/", "https://acmetint.example/feed.xml", "https://acmetint.example/sitemap.xml"]) {
      setOrigin(() => html());
      const env = fakeEnv(FILES), req = new Request(url);
      const res = await quiet.fetch(req, env, ctx());
      assert.equal(await res.text(), PAGE, url);
      assert.deepEqual(env.asked, [], url);
      assert.equal(origin.calls.length, 1, url);
      assert.equal(origin.calls[0].input, req, "the very same request goes to the site");
    }
  }
});

test("the preview shows a site that is not live yet", async () => {
  const quiet = handler({ "acmetint.example": { aliases: [], footerList: 1, live: false } });
  const headers = { cookie: `lbk=${KEY}; lbs=acmetint.example` };
  const post = await quiet.fetch(new Request("https://lumen-blog.example.workers.dev/blog/x/", { headers }), fakeEnv(FILES), ctx());
  assert.equal(await post.text(), "<html>draft x</html>");
  const page = await quiet.fetch(new Request("https://lumen-blog.example.workers.dev/car-tinting/", { headers }), fakeEnv(FILES), ctx());
  assert.equal(count(await page.text(), FOOTER_LINK), 1, "the real page shows with the link, as it will once live");
});

test("a POST passes through untouched", async () => {
  setOrigin(() => new Response("thanks", { status: 200, headers: { "content-type": "text/html" } }));
  const { res, env, req } = await ask("https://acmetint.example/blog/x/", { method: "POST", body: "a=1", headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(await res.text(), "thanks");
  assert.deepEqual(env.asked, []);
  assert.equal(origin.calls[0].input, req);
});

test("a POST the site cannot take ends in a plain 502, not a second try without its body", async () => {
  setOrigin(() => { throw new Error("connection reset"); });
  const { res } = await ask("https://acmetint.example/contact", { method: "POST", body: "a=1" });
  assert.equal(res.status, 502);
  assert.equal(origin.calls.length, 1);
  assert.ok(logged.some((l) => /connection reset/.test(l)));
});

test("a request with the pass header is returned untouched", async () => {
  const { res, env, req } = await ask("https://acmetint.example/car-tinting/", { headers: { "x-lumen-blog": "pass" } });
  assert.equal(await res.text(), PAGE, "no link added");
  assert.equal(origin.calls[0].input, req);
  assert.deepEqual(env.asked, []);
  const blog = await ask("https://acmetint.example/blog/x/", { headers: { "x-lumen-blog": "pass" } });
  assert.deepEqual(blog.env.asked, [], "even a blog address goes to the site");
});

test("the short blog addresses redirect to the slash form and keep the query", async () => {
  const a = await ask("https://acmetint.example/blog");
  assert.equal(a.res.status, 301);
  assert.equal(a.res.headers.get("location"), "https://acmetint.example/blog/");
  const b = await ask("https://acmetint.example/blog/x?utm=1");
  assert.equal(b.res.status, 301);
  assert.equal(b.res.headers.get("location"), "https://acmetint.example/blog/x/?utm=1");
  assert.equal(origin.calls.length, 0);
});

test("blog addresses answer from the site's own folder of files", async () => {
  const post = await ask("https://acmetint.example/blog/x/");
  assert.equal(post.res.status, 200);
  assert.equal(await post.res.text(), "<html>post x</html>");
  assert.deepEqual(post.env.asked, ["/acmetint.example/blog/x/index.html"]);
  assert.equal(origin.calls.length, 0);
  assert.equal(post.res.headers.get("x-robots-tag"), null, "a public post is never marked noindex");

  const viaAlias = await ask("https://www.acmetint.example/blog/");
  assert.equal(await viaAlias.res.text(), "<html>index</html>");
  assert.deepEqual(viaAlias.env.asked, ["/acmetint.example/blog/index.html"]);

  const css = await ask("https://acmetint.example/blog/blog.css?v=1");
  assert.equal(await css.res.text(), ".a{}");
  assert.match(css.res.headers.get("content-type"), /text\/css/);

  const feed = await ask("https://acmetint.example/feed.xml");
  assert.equal(await feed.res.text(), "<rss/>");
  assert.deepEqual(feed.env.asked, ["/acmetint.example/feed.xml"]);
  assert.match(feed.res.headers.get("content-type"), /application\/rss\+xml/);

  const head = await ask("https://acmetint.example/blog/x/", { method: "HEAD" });
  assert.equal(head.res.status, 200);
  assert.equal(await head.res.text(), "");
});

test("a blog address with no file falls through to the site, so its own 404 page shows", async () => {
  setOrigin(() => new Response("<h1>Site 404</h1>", { status: 404, headers: { "content-type": "text/html" } }));
  const { res, env } = await ask("https://acmetint.example/blog/gone/");
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "<h1>Site 404</h1>");
  assert.deepEqual(env.asked, ["/acmetint.example/blog/gone/index.html"]);
  const feed = await ask("https://acmetint.example/feed.xml", {}, fakeEnv({}));
  assert.equal(feed.res.status, 404);
});

test("the sitemap gains the blog's entries, asked for fresh every time", async () => {
  setOrigin(() => new Response(URLSET, { status: 200, headers: { "content-type": "application/xml", etag: '"sm-1"', "last-modified": "Mon, 01 Dec 2026 00:00:00 GMT", "content-length": String(URLSET.length) } }));
  const { res, env } = await ask("https://acmetint.example/sitemap.xml", { headers: { "if-none-match": '"sm-1"', "if-modified-since": "Mon, 01 Dec 2026 00:00:00 GMT" } });
  const xml = await res.text();
  assert.equal(res.status, 200);
  assert.ok(xml.includes("<loc>https://acmetint.example/</loc>"));
  assert.ok(xml.includes(`${ENTRIES}</urlset>`));
  assert.match(res.headers.get("content-type"), /xml/);
  assert.equal(res.headers.get("etag"), null, "the site's tag no longer describes this file");
  assert.equal(res.headers.get("last-modified"), null);
  assert.equal(res.headers.get("content-length"), null);
  assert.equal(origin.calls[0].headers["if-none-match"], undefined, "or a crawler would be told nothing changed after a new post");
  assert.equal(origin.calls[0].headers["if-modified-since"], undefined);
  assert.deepEqual(env.asked, ["/acmetint.example/sitemap-entries.xml"]);
});

test("a sitemap index, a missing sitemap, an oversized one or a site with no posts goes out byte for byte", async () => {
  setOrigin(() => new Response(INDEX, { status: 200, headers: { "content-type": "application/xml", etag: '"i"' } }));
  const idx = await ask("https://acmetint.example/sitemap.xml");
  assert.equal(await idx.res.text(), INDEX);
  assert.equal(idx.res.headers.get("etag"), '"i"');

  setOrigin(() => new Response("<h1>404</h1>", { status: 404, headers: { "content-type": "text/html" } }));
  const none = await ask("https://acmetint.example/sitemap.xml");
  assert.equal(none.res.status, 404);
  assert.equal(await none.res.text(), "<h1>404</h1>");

  const big = `${URLSET.replace("</urlset>", "")}${"<!-- pad -->".repeat(200000)}</urlset>`;
  setOrigin(() => new Response(big, { status: 200, headers: { "content-type": "application/xml" } }));
  const large = await ask("https://acmetint.example/sitemap.xml");
  assert.equal((await large.res.text()).length, big.length);
  assert.equal(count(big, "/blog/"), 0);

  setOrigin(() => new Response(URLSET, { status: 200, headers: { "content-type": "application/xml" } }));
  const noPosts = await ask("https://acmetint.example/sitemap.xml", {}, fakeEnv({}));
  assert.equal(await noPosts.res.text(), URLSET);
});

test("a page from the site gets the Guides link once, at the end of the chosen footer list", async () => {
  const { res } = await ask("https://acmetint.example/car-tinting/");
  const out = await res.text();
  assert.equal(count(out, FOOTER_LINK), 1);
  assert.ok(out.includes(`<li><a href="/#contact">Contact</a></li>\n${FOOTER_LINK}</ul></footer>`), out);
  assert.ok(out.includes('<ul class="footer-list"><li><a href="/a/">A</a></li></ul>'), "the first list is left alone");
  assert.ok(out.includes('<footer><ul class="footer-list"><li>review</li></ul></footer>'), "a review card's footer is never touched");
  assert.equal(res.headers.get("content-length"), null);
});

test("a page that already carries the link, has no such list, or is not a page goes out unchanged", async () => {
  const linked = PAGE.replace('<li><a href="/#contact">Contact</a></li>', `<li><a href="/#contact">Contact</a></li>${FOOTER_LINK}`);
  setOrigin(() => html(linked));
  assert.equal(await (await ask("https://acmetint.example/")).res.text(), linked);

  const oneList = PAGE.replace('<ul class="footer-list"><li><a href="/a/">A</a></li></ul>', "");
  setOrigin(() => html(oneList));
  assert.equal(await (await ask("https://acmetint.example/")).res.text(), oneList, "the chosen list is not there: no guess at another");

  setOrigin(() => new Response(PAGE, { status: 404, headers: { "content-type": "text/html" } }));
  const missing = await ask("https://acmetint.example/nope/");
  assert.equal(missing.res.status, 404);
  assert.equal(await missing.res.text(), PAGE);

  setOrigin(() => new Response(PAGE, { status: 200, headers: { "content-type": "text/plain" } }));
  assert.equal(await (await ask("https://acmetint.example/notes")).res.text(), PAGE);

  setOrigin(() => new Response(null, { status: 200, headers: { "content-type": "text/html" } }));
  const head = await ask("https://acmetint.example/car-tinting/", { method: "HEAD" });
  assert.equal(head.res.status, 200);
  assert.equal(await head.res.text(), "");
});

test("a changed page carries the Worker's tag, and a browser that holds that copy still gets its 304", async () => {
  setOrigin((req) => (req.headers.get("if-none-match") === '"p1"' ? new Response(null, { status: 304, headers: { etag: '"p1"' } }) : html(PAGE, { etag: '"p1"', "last-modified": "Mon, 01 Dec 2026 00:00:00 GMT" })));
  const first = await ask("https://acmetint.example/car-tinting/");
  assert.equal(first.res.headers.get("etag"), 'W/"p1-lb1"');
  assert.equal(first.res.headers.get("last-modified"), null);
  assert.equal(count(await first.res.text(), FOOTER_LINK), 1);

  const again = await ask("https://acmetint.example/car-tinting/", { headers: { "if-none-match": 'W/"p1-lb1"', "if-modified-since": "Mon, 01 Dec 2026 00:00:00 GMT" } });
  assert.equal(again.res.status, 304);
  assert.equal(again.res.headers.get("etag"), 'W/"p1-lb1"');
  assert.equal(origin.calls.at(-1).headers["if-none-match"], '"p1"');
  assert.equal(origin.calls.at(-1).headers["if-modified-since"], undefined);

  const old = await ask("https://acmetint.example/car-tinting/", { headers: { "if-none-match": '"p1"' } });
  assert.equal(old.res.status, 200, "a copy saved before the Worker has no link: it must be sent the page again");
  assert.equal(origin.calls.at(-1).headers["if-none-match"], undefined);
  assert.equal(count(await old.res.text(), FOOTER_LINK), 1);
});

test("a file that is not a page keeps its own conditional request, and its 304 comes back as it is", async () => {
  setOrigin(() => new Response(null, { status: 304, headers: { etag: '"r1"' } }));
  const { res, req } = await ask("https://acmetint.example/robots.txt", { headers: { "if-none-match": '"r1"' } });
  assert.equal(res.status, 304);
  assert.equal(res.headers.get("etag"), '"r1"');
  assert.equal(origin.calls[0].input, req);
});

test("an error inside the Worker ends in the site's own answer", async () => {
  const env = fakeEnv(FILES, { ASSETS: { fetch() { throw new Error("files are down"); } } });
  setOrigin(() => new Response("<h1>Site 404</h1>", { status: 404, headers: { "content-type": "text/html" } }));
  const { res, req, c } = await ask("https://acmetint.example/blog/x/", {}, env);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "<h1>Site 404</h1>");
  assert.equal(origin.calls.at(-1).input, req);
  assert.equal(c.passed, 1);
  assert.ok(logged.some((l) => /files are down/.test(l) && /acmetint\.example/.test(l)), "the failure is logged, not hidden");

  globalThis.HTMLRewriter = class { on() { throw new Error("rewriter broke"); } };
  setOrigin(() => html());
  const page = await ask("https://acmetint.example/car-tinting/");
  assert.equal(await page.res.text(), PAGE, "the page still goes out, without the link");
});

// ---------- on the Worker's own address: the private preview ----------

const PV = "https://lumen-blog.acct.workers.dev";
const cookie = `lbk=${KEY}; lbs=acmetint.example`;

test("the preview answers nothing without the key", async () => {
  for (const [url, init, env] of [
    [`${PV}/blog/x/`, {}, fakeEnv(FILES)],
    [`${PV}/blog/x/?k=wrong&site=acmetint.example`, {}, fakeEnv(FILES)],
    [`${PV}/?k=${KEY}&site=other.example`, {}, fakeEnv(FILES)],
    [`${PV}/blog/x/`, { headers: { cookie: `lbk=${KEY}; lbs=other.example` } }, fakeEnv(FILES)],
    [`${PV}/blog/x/?k=&site=acmetint.example`, { headers: { cookie: "lbk=; lbs=acmetint.example" } }, fakeEnv(FILES, { PREVIEW_KEY: "" })],
    [`${PV}/blog/x/`, { headers: { cookie: "lbk=undefined; lbs=acmetint.example" } }, fakeEnv(FILES, { PREVIEW_KEY: undefined })],
  ]) {
    const { res, env: e } = await ask(url, init, env);
    assert.equal(res.status, 404, url);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(e.asked, []);
  }
  assert.equal(origin.calls.length, 0);
});

test("the key in the address sets two cookies and sends the browser on without it", async () => {
  const { res, env } = await ask(`${PV}/blog/x/?k=${KEY}&site=acmetint.example`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/blog/x/");
  const cookies = res.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.some((c) => c.startsWith(`lbk=${KEY};`)) && cookies.some((c) => c.startsWith("lbs=acmetint.example;")));
  for (const c of cookies) for (const part of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", "Max-Age=604800"]) assert.ok(c.includes(part), `${c} lacks ${part}`);
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(env.asked, []);
});

test("with the cookies the preview shows the draft files in front of the real site", async () => {
  const post = await ask(`${PV}/blog/x/`, { headers: { cookie, "if-none-match": '"asset-1"' } });
  assert.equal(post.res.status, 200);
  assert.equal(await post.res.text(), "<html>draft x</html>");
  assert.deepEqual(post.env.asked, ["/_preview/acmetint.example/blog/x/index.html"]);
  assert.equal(post.res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(post.res.headers.get("cache-control"), "no-store");
  assert.equal(origin.calls.length, 0);

  const page = await ask(`${PV}/car-tinting/?a=1`, { headers: { cookie, "user-agent": "t", "if-none-match": '"p1"' } });
  assert.equal(count(await page.res.text(), FOOTER_LINK), 1, "the real page shows with the link, as it will once live");
  assert.equal(page.res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(page.res.headers.get("cache-control"), "no-store");
  const call = origin.calls.at(-1);
  assert.equal(call.url, "https://acmetint.example/car-tinting/?a=1");
  assert.equal(call.headers["x-lumen-blog"], "pass", "so a Worker already routed on the site does not add a second link");
  assert.equal(call.headers.cookie, undefined, "the key never travels to the site");
  assert.equal(call.headers["if-none-match"], undefined);
  assert.equal(call.redirect, "manual");

  setOrigin(() => new Response(".x{}", { status: 200, headers: { "content-type": "text/css", "cache-control": "public, max-age=3600" } }));
  const css = await ask(`${PV}/styles/styles.css?v=9`, { headers: { cookie } });
  assert.equal(await css.res.text(), ".x{}");
  assert.equal(css.res.headers.get("cache-control"), "no-store");
  assert.equal(origin.calls.at(-1).url, "https://acmetint.example/styles/styles.css?v=9");

  setOrigin(() => new Response(URLSET, { status: 200, headers: { "content-type": "application/xml" } }));
  const sm = await ask(`${PV}/sitemap.xml`, { headers: { cookie } });
  assert.ok((await sm.res.text()).includes(`${ENTRIES}</urlset>`));
  assert.deepEqual(sm.env.asked, ["/_preview/acmetint.example/sitemap-entries.xml"]);
});

test("the preview never posts to the real site and keeps the browser on the preview after a redirect", async () => {
  const post = await ask(`${PV}/contact`, { method: "POST", body: "a=1", headers: { cookie } });
  assert.equal(post.res.status, 405);
  assert.equal(origin.calls.length, 0);

  setOrigin(() => new Response(null, { status: 308, headers: { location: "https://acmetint.example/car-tinting/" } }));
  const moved = await ask(`${PV}/car-tinting`, { headers: { cookie } });
  assert.equal(moved.res.status, 308);
  assert.equal(moved.res.headers.get("location"), "/car-tinting/");

  setOrigin(() => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/x" } }));
  const away = await ask(`${PV}/out`, { headers: { cookie } });
  assert.equal(away.res.headers.get("location"), "https://elsewhere.example/x");
});

test("a preview page the site cannot give ends in a private 502, and the failure is logged", async () => {
  setOrigin(() => { throw new Error("connection refused"); });
  const { res } = await ask(`${PV}/car-tinting/`, { headers: { cookie } });
  assert.equal(res.status, 502);
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.ok(logged.some((l) => /connection refused/.test(l) && /car-tinting/.test(l)), "the failure is logged, not hidden");
  assert.ok(!logged.some((l) => l.includes(KEY)), "the key never reaches a log line");
});

// ---------- the settings file ----------

test("the Worker's settings carry no routes and keep every request behind the Worker", () => {
  const raw = fs.readFileSync(new URL("../blog-worker/wrangler.jsonc", import.meta.url), "utf8");
  const cfg = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, ""));
  assert.equal(cfg.name, "lumen-blog");
  assert.equal(cfg.main, "src/index.js");
  assert.match(cfg.compatibility_date, /^\d{4}-\d\d-\d\d$/);
  assert.equal(cfg.workers_dev, true);
  assert.equal(cfg.preview_urls, false);
  assert.deepEqual(cfg.assets, { directory: "./dist", binding: "ASSETS", run_worker_first: true, html_handling: "none", not_found_handling: "none" });
  assert.equal("routes" in cfg || "route" in cfg, false, "routes are kept by a script from the client list, never by a deploy");
  assert.equal("vars" in cfg, false, "the preview key is a secret passed at deploy, never written here");
  assert.equal(cfg.observability.enabled, true);
  assert.equal(cfg.observability.redact_query_string, true, "the preview key travels in the address once: it stays out of the logs");
  assert.equal(cfg.observability.traces.enabled, true);
  assert.doesNotMatch(raw, /[0-9a-f]{32}/i);
  const hosts = JSON.parse(fs.readFileSync(new URL("../blog-worker/src/hosts.json", import.meta.url), "utf8"));
  assert.equal(typeof hosts, "object");
});
