// Two checks from the outside (design 7.4 steps 5 and 8): the proof that a post is live on the client's own address
// with his site still whole (blog/prove.mjs), and the look of a built page in a real browser (blog/check-shape.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { proveProblems } from "../blog/prove.mjs";
import { shapeProblems } from "../blog/check-shape.mjs";
import { readSite } from "../blog/site.mjs";
import { shellFrom, buildSite } from "../blog/render.mjs";
import { FOOTER_LINK } from "../blog/config.mjs";
import { mergeSitemap, PASS_HEADER } from "../blog-worker/src/logic.js";
import { UA } from "../scripts/lib.mjs";
import { goodPost, SITE, fakeFetch, siteRoutes } from "./blog-fixtures.mjs";
import { needChrome } from "./helpers/fixture.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "blog-prove-"));
const ORIGIN = "https://acmetint.example";
const CLIENT = { domain: "acmetint.example", shellPath: "/car-tinting/", footerList: 1 };
const POST = goodPost();
const OLD = goodPost({ slug: "how-to-wash-a-tinted-car", h1: "How to wash a tinted car", title: "How to Wash a Tinted Car", keyword: "can you wash a car after tinting" });
const withLink = (html) => html.replace('<li><a href="#contact">Contact</a></li>', `<li><a href="#contact">Contact</a></li>${FOOTER_LINK}`);

// The client's site as the Worker serves it once the post is live: his own home page with the link, the blog's pages,
// the feed, and his sitemap with the blog's lines.
let BUILT = null;
async function served(over = {}, origin = ORIGIN) {
  if (!BUILT) {
    const site = await readSite(CLIENT.domain, fakeFetch(siteRoutes()));
    const shell = shellFrom(SITE.service, `${ORIGIN}/car-tinting/`, CLIENT, site);
    const dir = tmp();
    buildSite({ outDir: dir, shell, site, entries: [{ post: POST, publishedAt: "2026-12-07" }, { post: OLD, publishedAt: "2026-11-30" }] });
    BUILT = { site, dir, read: (rel) => fs.readFileSync(path.join(dir, rel), "utf8") };
  }
  const { read } = BUILT;
  return {
    [`${origin}/`]: withLink(SITE.home),
    [`${origin}/blog/`]: read("blog/index.html"),
    [`${origin}/blog/${POST.slug}/`]: read(`blog/${POST.slug}/index.html`),
    [`${origin}/blog/${OLD.slug}/`]: read(`blog/${OLD.slug}/index.html`),
    [`${origin}/feed.xml`]: { status: 200, type: "application/rss+xml; charset=utf-8", body: read("feed.xml") },
    [`${origin}/sitemap.xml`]: mergeSitemap(SITE.sitemap, read("sitemap-entries.xml")),
    ...over,
  };
}
const HOME_TITLE = "Window Tinting in Springfield, OR | Acme Tint";
const ask = (over = {}) => ({ origin: ORIGIN, post: POST, homeTitle: HOME_TITLE, hasSitemap: true, ...over });
const prove = async (routes, over = {}) => { const f = fakeFetch(routes); return { out: await proveProblems(ask(over), f, 0), f }; };

// ---------- the proof ----------

test("a post that is live, with the site whole around it, has nothing against it", async () => {
  const { out, f } = await prove(await served());
  assert.deepEqual(out, { home: [], post: [] });
  assert.deepEqual(f.asked, [`${ORIGIN}/`, `${ORIGIN}/blog/${POST.slug}/`, `${ORIGIN}/blog/`, `${ORIGIN}/feed.xml`, `${ORIGIN}/sitemap.xml`]);
  for (const s of f.sent) {
    assert.equal(s.headers["user-agent"], UA);
    assert.equal(s.headers[PASS_HEADER], undefined, "the proof asks the way a visitor does, through the Worker");
  }
});

test("a home page with two Guides links is a home problem, and a wrong heading is a post problem", async () => {
  const two = await prove(await served({ [`${ORIGIN}/`]: withLink(withLink(SITE.home)) }));
  assert.deepEqual(two.out.post, []);
  assert.equal(two.out.home.length, 1);
  assert.match(two.out.home[0], /the home page has 2 Guides links, not one/);

  const page = BUILT.read(`blog/${POST.slug}/index.html`).replace(`<h1>${POST.h1}</h1>`, "<h1>Another heading</h1>");
  const wrong = await prove(await served({ [`${ORIGIN}/blog/${POST.slug}/`]: page }));
  assert.deepEqual(wrong.out.home, []);
  assert.equal(wrong.out.post.length, 1);
  assert.match(wrong.out.post[0], /does not show its heading/);
});

test("a home page that does not answer, answers an error, or shows another title is a home problem", async () => {
  const down = await prove(await served({ [`${ORIGIN}/`]: { status: 503, body: "<html><head><title>Error</title></head></html>" } }));
  assert.match(down.out.home.join(" | "), /the home page answered 503/);

  const other = await prove(await served({ [`${ORIGIN}/`]: withLink(SITE.home).replace(HOME_TITLE, "Something Else") }));
  assert.match(other.out.home.join(" | "), /the home page's title is "Something Else", not "Window Tinting in Springfield, OR \| Acme Tint"/);

  const routes = await served();
  const dead = async (url, init) => { if (String(url) === `${ORIGIN}/`) throw new Error("socket hang up"); return fakeFetch(routes)(url, init); };
  const gone = await proveProblems(ask(), dead, 0);
  assert.match(gone.home.join(" | "), /the home page could not be reached/);
  assert.doesNotMatch(gone.home.join(" | "), /socket/, "what the network said is never repeated");
});

test("a home page with no Guides link fails the proof but is no reason to roll back", async () => {
  const { out } = await prove(await served({ [`${ORIGIN}/`]: SITE.home }));
  assert.deepEqual(out.home, [], "the page itself is whole: taking the Worker back would change nothing on it");
  assert.match(out.post.join(" | "), /the home page has no Guides link/);
});

test("a link in the page body does not count: only the site footer is looked at", async () => {
  const body = withLink(SITE.home).replace("<h2>What we do</h2>", '<h2>What we do</h2><p><a href="/blog/">Our guides</a></p>');
  const { out } = await prove(await served({ [`${ORIGIN}/`]: body }));
  assert.deepEqual(out, { home: [], post: [] });
});

test("the post's own address must answer 200 and name itself as the canonical address", async () => {
  const missing = await prove(await served({ [`${ORIGIN}/blog/${POST.slug}/`]: { status: 404, body: "<html>no</html>" } }));
  assert.match(missing.out.post.join(" | "), /the post's address answered 404/);
  assert.deepEqual(missing.out.home, []);

  const page = BUILT.read(`blog/${POST.slug}/index.html`).replace(`<link rel="canonical" href="${ORIGIN}/blog/${POST.slug}/">`, `<link rel="canonical" href="${ORIGIN}/blog/">`);
  const canon = await prove(await served({ [`${ORIGIN}/blog/${POST.slug}/`]: page }));
  assert.match(canon.out.post.join(" | "), /the post's canonical address is https:\/\/acmetint\.example\/blog\/, not https:\/\/acmetint\.example\/blog\/signs-your-window-tint-is-failing\//);
});

test("the blog's front page must list the post first, and the feed and the sitemap must carry it", async () => {
  const older = await prove(await served(), { post: OLD });
  assert.match(older.out.post.join(" | "), /the blog's front page does not list the post first/);

  const noFeed = await prove(await served({ [`${ORIGIN}/feed.xml`]: { status: 200, type: "application/rss+xml", body: "<rss><channel></channel></rss>" } }));
  assert.match(noFeed.out.post.join(" | "), /the feed does not carry the post/);

  const plain = await prove(await served({ [`${ORIGIN}/sitemap.xml`]: SITE.sitemap }));
  assert.match(plain.out.post.join(" | "), /the sitemap does not carry the post/);

  const none = await prove(await served({ [`${ORIGIN}/sitemap.xml`]: { status: 404, body: "" } }), { hasSitemap: false });
  assert.deepEqual(none.out, { home: [], post: [] });
  assert.equal(none.f.asked.includes(`${ORIGIN}/sitemap.xml`), false, "a site with no sitemap of its own is not asked for one");
});

test("on the private preview the pages are asked there, with the cookies, and still name the real site", async () => {
  const PV = "https://lumen-blog.acct.workers.dev";
  const cookie = "lbk=0123456789abcdef0123456789abcdef; lbs=acmetint.example";
  const f = fakeFetch(await served({}, PV));
  const out = await proveProblems(ask({ origin: PV, siteOrigin: ORIGIN, headers: { cookie } }), f, 0);
  assert.deepEqual(out, { home: [], post: [] });
  assert.ok(f.asked.every((u) => u.startsWith(`${PV}/`)));
  assert.ok(f.sent.every((s) => s.headers.cookie === cookie));

  const same = await proveProblems(ask({ origin: PV, headers: { cookie } }), fakeFetch(await served({}, PV)), 0);
  assert.match(same.post.join(" | "), /canonical address/, "without the real site's address the preview's own would be expected");
});

test("with no post to prove only the home page is asked, and the link count can be left out", async () => {
  const f = fakeFetch(await served());
  assert.deepEqual(await proveProblems(ask({ post: null }), f, 0), { home: [], post: [] });
  assert.deepEqual(f.asked, [`${ORIGIN}/`]);

  // The site's own answer, with the Worker standing aside: no link is expected, and none is counted.
  const own = fakeFetch({ [`${ORIGIN}/`]: SITE.home });
  assert.deepEqual(await proveProblems(ask({ post: null, links: null, headers: { [PASS_HEADER]: "pass" } }), own, 0), { home: [], post: [] });
  assert.equal(own.sent[0].headers[PASS_HEADER], "pass");
});

test("the proof is tried again until it is clean or the time is up", async () => {
  const good = await served(), bad = { ...good, [`${ORIGIN}/blog/${POST.slug}/`]: { status: 404, body: "" } };
  let n = 0;
  const slow = async (url, init) => fakeFetch(++n <= 5 ? bad : good)(url, init);   // the first round of five requests sees the old Worker
  assert.deepEqual(await proveProblems(ask({ every: 5 }), slow, 2000), { home: [], post: [] });
  assert.equal(n, 10, "two rounds, then it stops");

  let m = 0;
  const never = async (url, init) => { m++; return fakeFetch(bad)(url, init); };
  const out = await proveProblems(ask({ every: 5 }), never, 40);
  assert.match(out.post.join(" | "), /answered 404/);
  assert.ok(m >= 10 && m % 5 === 0, `kept trying in whole rounds (${m} requests)`);

  let once = 0;
  await proveProblems(ask({ every: 5 }), async (url, init) => { once++; return fakeFetch(bad)(url, init); }, 0);
  assert.equal(once, 5, "no time allowed means one round");
});

// ---------- the look, in a real browser ----------

const page = (head, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title>${head}</head><body>${body}</body></html>`;
function shapeDir() {
  const dir = tmp();
  const put = (rel, html) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), html); };
  put("blog/index.html", page('<link rel="stylesheet" href="/styles/site.css?v=2"><link rel="stylesheet" href="/blog/blog.css">', '<main><h1 class="styled">Guides</h1><img src="/images/logo.png" alt="" width="10" height="10"><script src="/scripts/app.js"></script><script src="https://third.example/chat.js"></script></main>'));
  put("blog/blog.css", "h1{margin:0}");
  put("blog/wide/index.html", page("", '<main><h1>Wide</h1><div style="width:2000px;height:20px;background:#ccc"></div></main>'));
  put("blog/throws/index.html", page("", "<main><h1>Throws</h1><script>throw new Error('boom from the page')</script></main>"));
  put("blog/unstyled/index.html", page('<link rel="stylesheet" href="/styles/missing.css">', "<main><h1>No style</h1></main>"));
  return dir;
}
// The client's live site, as far as the pages need it.
function siteFetch() {
  const asked = [];
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
  const fn = async (url, init = {}) => {
    const u = new URL(String(url));
    asked.push({ url: String(url), headers: { ...(init.headers || {}) } });
    if (u.pathname === "/styles/site.css") return new Response(".styled{color:rgb(1, 2, 3)}", { status: 200, headers: { "content-type": "text/css" } });
    if (u.pathname === "/scripts/app.js") return new Response("window.siteScriptRan = true;", { status: 200, headers: { "content-type": "text/javascript" } });
    if (u.pathname === "/images/logo.png") return new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
    return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
  };
  fn.asked = asked;
  return fn;
}

test("a good page passes at phone and desktop width, with the site's own files loaded behind it", async (t) => {
  if (!needChrome(t)) return;
  const fetchFn = siteFetch(), shots = tmp();
  const out = await shapeProblems({ origin: ORIGIN, distDir: shapeDir(), paths: ["/blog/"], fetchFn, shots });
  assert.deepEqual(out, []);
  const paths = fetchFn.asked.map((a) => new URL(a.url).pathname + new URL(a.url).search);
  assert.ok(paths.includes("/styles/site.css?v=2") && paths.includes("/scripts/app.js") && paths.includes("/images/logo.png"), paths.join(" "));
  assert.ok(fetchFn.asked.every((a) => a.url.startsWith(`${ORIGIN}/`)), "only the client's own site is asked, never a third party");
  assert.ok(fetchFn.asked.every((a) => a.headers[PASS_HEADER] === "pass" && a.headers["user-agent"] === UA));
  assert.equal(paths.some((p) => p.startsWith("/blog/")), false, "the blog's own files come from the build, not from the site");
  assert.deepEqual(fs.readdirSync(shots).sort(), ["blog-1280.png", "blog-390.png"], "a picture of each width is kept when asked for");
});

test("a page wider than the screen, a page whose script throws and a style file that is missing are each reported", async (t) => {
  if (!needChrome(t)) return;
  const out = await shapeProblems({ origin: ORIGIN, distDir: shapeDir(), paths: ["/blog/wide/", "/blog/throws/", "/blog/unstyled/", "/blog/nowhere/"], widths: [390], fetchFn: siteFetch() });
  const all = out.join(" | ");
  assert.match(all, /\/blog\/wide\/ at 390px: the page is wider than the screen \(2\d\d\d against 390\)/);
  assert.match(all, /\/blog\/throws\/ at 390px: a script on the page failed \(boom from the page\)/);
  assert.match(all, /\/blog\/unstyled\/ at 390px: \/styles\/missing\.css answered 404/);
  assert.match(all, /\/blog\/nowhere\/ at 390px: the page answered 404/);
  assert.equal(out.length, 4, all);
});

test("the shape check needs the built folder and at least one page", async () => {
  await assert.rejects(shapeProblems({ origin: ORIGIN, distDir: path.join(tmp(), "none"), paths: ["/blog/"] }), /the built pages were not found/);
  assert.deepEqual(await shapeProblems({ origin: ORIGIN, distDir: shapeDir(), paths: [] }), []);
});
