// The page maker: a client's own page shell around a post that is only data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shellFrom, renderPost, renderIndex, renderFeed, sitemapEntries, buildSite, pageProblems } from "../blog/render.mjs";
import { readSite } from "../blog/site.mjs";
import { SITE, fakeFetch, siteRoutes, goodPost } from "./blog-fixtures.mjs";

const client = { domain: "acmetint.example", shellPath: "/car-tinting/", footerList: 1 };
const site = await readSite("acmetint.example", fakeFetch(siteRoutes()));
const shell = shellFrom(SITE.service, "https://acmetint.example/car-tinting/", client, site);
const entry = (over = {}, publishedAt = "2026-12-07") => ({ post: goodPost({ service_url: "/car-tinting/", ...over }), publishedAt });
const count = (s, needle) => s.split(needle).length - 1;
const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "blog-render-")); made.push(d); return d; };
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

test("the shell keeps the site's look and drops what belongs to the page it came from", () => {
  for (const keep of ['<meta charset="utf-8">', 'name="viewport"', 'name="theme-color"', 'href="/assets/fonts/anton.woff2"', 'href="/assets/favicon.png"', 'href="/styles/tokens.css?v=1"', 'href="/styles/styles.css?v=2"']) assert.ok(shell.head.includes(keep), keep);
  for (const drop of ["<title", 'name="description"', 'rel="canonical"', "og:", "twitter:", "ld+json", "hero.webp"]) assert.ok(!shell.head.includes(drop), drop);
  assert.match(shell.htmlAttrs, /lang="en"/);
  assert.match(shell.htmlAttrs, /data-type="heavy"/);
  assert.equal(shell.siteName, "Acme Tint");
  assert.equal(shell.ogImage, "https://acmetint.example/images/owner-1.webp");
  assert.deepEqual(shell.phone, { tel: "+15415550134", display: "(541) 555-0134" });
});

test("every address in the shell becomes a root address, and other kinds of link are left alone", () => {
  assert.ok(shell.top.includes('<a class="brand" href="/"'));
  assert.ok(shell.top.includes('src="/images/logo.webp?v=3"'));
  assert.ok(shell.top.includes('srcset="/images/logo.webp 1x, /images/logo-2x.webp 2x"'));
  assert.ok(shell.top.includes('href="/#services"'));
  assert.ok(shell.top.includes('href="tel:+15415550134"'));
  assert.ok(shell.top.includes('href="#main"'), "the skip link still points at this page's main part");
  assert.ok(shell.top.includes('href="/#request"'), "an in-page link points at the home page when the home page has that anchor");
  assert.ok(shell.bottom.includes('src="/scripts/app.js?v=4"'));
  assert.ok(shell.bottom.includes('src="https://chat.example.net/chat.js"'));
  assert.ok(!shell.bottom.includes("cloudflareinsights"), "Cloudflare adds its own tag again on the way out");
  assert.equal(/(?:href|src)="\.\.?\//.test(shell.head + shell.top + shell.bottom), false);
});

test("an in-page link the home page cannot answer points back at the page the shell came from", () => {
  const html = SITE.service.replace('<a class="msg" href="#request">Quote</a>', '<a class="msg" href="#special">Quote</a>');
  const s = shellFrom(html, "https://acmetint.example/car-tinting/", client, site);
  assert.ok(s.bottom.includes('href="/car-tinting/#special"'));
});

test("a one-page site's home page works as the shell", () => {
  const s = shellFrom(SITE.home, "https://acmetint.example/", { ...client, shellPath: "/" }, site);
  assert.ok(s.head.includes('href="/styles/tokens.css?v=1"'));
  assert.ok(s.top.includes('<a class="brand" href="/"'));
  assert.ok(s.top.includes('href="/#services"'));
  assert.ok(s.bottom.includes('href="/car-tinting/"'));
});

test("the Guides link lands once, at the end of the chosen footer list", () => {
  const list = shell.bottom.slice(shell.bottom.indexOf("Company"));
  assert.match(list, /<li><a href="\/#contact">Contact<\/a><\/li>\s*<li><a href="\/blog\/">Guides<\/a><\/li>\s*<\/ul>/);
  assert.equal(count(shell.bottom, 'href="/blog/"'), 1);
  const again = shellFrom(SITE.service.replace('<li><a href="../#contact">Contact</a></li>', '<li><a href="../#contact">Contact</a></li><li><a href="/blog/">Guides</a></li>'), "https://acmetint.example/car-tinting/", client, site);
  assert.equal(count(again.bottom, 'href="/blog/"'), 1, "a page that already carries the link gets no second one");
});

test("a shell without the footer list, the site footer or a main part fails loudly", () => {
  const at = "https://acmetint.example/car-tinting/";
  assert.throws(() => shellFrom(SITE.service, at, { ...client, footerList: 5 }, site), /the footer list was not found on https:\/\/acmetint\.example\/car-tinting\//);
  assert.throws(() => shellFrom(SITE.service.replace('class="site-footer"', 'class="other-footer"'), at, client, site), /the footer list was not found/);
  assert.throws(() => shellFrom(SITE.service.replace(/<main/g, "<div").replace(/<\/main>/g, "</div>"), at, client, site), /no main part/);
  const reviewOnly = SITE.service.replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, "");
  assert.throws(() => shellFrom(reviewOnly, at, client, site), /the footer list was not found/, "a review card's own footer is never used");
});

test("strings from the writer show as text, never as markup", () => {
  const e = entry({ h1: "<script>alert(1)</script> signs", lead: 'Tom & "Jerry" agree. So do we.' });
  e.post.sections[0].paragraphs[0] = "<img src=x onerror=alert(2)> and </main> and </script>";
  e.post.faq[0].q = "Is <b>this</b> bold?";
  const html = renderPost(e, shell, site, []);
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("<b>this</b>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; signs"));
  assert.ok(html.includes("Tom &amp; &quot;Jerry&quot; agree."));
  assert.equal(count(html, "</main>"), 1);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
});

test("a list of steps is numbered, and every other list keeps the site's ticks", () => {
  const e = entry();
  e.post.sections[0].list = ["Wash the lens.", "Mask the paint & trim.", "Sand it wet."];
  e.post.sections[0].list_style = "steps";
  e.post.sections[1].list = ["A purple cast."];
  e.post.sections[1].list_style = "ticks";
  delete e.post.sections[2].list_style;
  e.post.sections[3].list = [];
  e.post.sections[3].list_style = "steps";
  e.post.sections[4].list_style = "made-up";
  const html = renderPost(e, shell, site, []);
  assert.ok(html.includes('<ol class="blog-steps"><li>Wash the lens.</li><li>Mask the paint &amp; trim.</li><li>Sand it wet.</li></ol>'));
  assert.equal(count(html, '<ol class="blog-steps">'), 1, "an empty list of steps draws nothing");
  assert.ok(html.includes('<ul class="ticks"><li>A purple cast.</li></ul>'));
  assert.equal(count(html, '<ul class="ticks">'), 3, "ticks, no style and an unknown style all draw ticks");
});

test("the blog's own stylesheet numbers the steps in the site's accent colour", () => {
  const dir = tmp();
  buildSite({ outDir: dir, shell, site, entries: [entry()] });
  const css = fs.readFileSync(path.join(dir, "blog/blog.css"), "utf8");
  assert.match(css, /\.blog-steps \{[^}]*list-style: decimal/);
  assert.match(css, /\.blog-steps li::marker \{[^}]*color: var\(--c-accent-ink/);
});

test("a post page carries its own head, the page data the standard allows, and the parts in order", () => {
  const earlier = ["a", "b", "c", "d"].map((x, i) => entry({ slug: `earlier-post-${x}`, h1: `Earlier post ${x}`, title: `Earlier ${x}` }, `2026-11-${10 + i}`));
  const html = renderPost(entry(), shell, site, earlier);
  assert.ok(html.startsWith("<!DOCTYPE html>\n<html "));
  assert.ok(html.includes("<title>Signs Your Window Tint Is Failing | Acme Tint</title>"));
  assert.ok(html.includes('<link rel="canonical" href="https://acmetint.example/blog/signs-your-window-tint-is-failing/">'));
  assert.ok(html.includes('<meta property="og:type" content="article">'));
  assert.ok(html.includes('<meta property="og:image" content="https://acmetint.example/images/owner-1.webp">'));
  assert.ok(html.includes('href="/blog/blog.css'));
  assert.equal(count(html, "<h1"), 1);
  assert.equal(/noindex/i.test(html), false);
  const types = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])["@type"]);
  assert.deepEqual(types, ["BlogPosting", "BreadcrumbList"]);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld.datePublished, "2026-12-07");
  assert.equal(ld.publisher.name, "Acme Tint");
  assert.equal(ld.mainEntityOfPage, "https://acmetint.example/blog/signs-your-window-tint-is-failing/");
  const order = ['aria-label="Breadcrumb"', "<h1", "Failing tint shows itself", '<a href="/car-tinting/">See how Tint Pros handles car window tinting</a>', '<time datetime="2026-12-07">December 7, 2026</time>', "On this page", '<h2 id="s1">', "What to do next", '<a class="btn btn--accent" href="tel:+15415550134">', "More guides", "Questions people ask", "<h3>Can "].map((s) => html.indexOf(s));
  assert.ok(order.every((x) => x > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(html.includes('<a href="#s5">') && html.includes('<h2 id="s5">'));
  assert.equal(count(html, 'href="/blog/earlier-post-'), 3, "up to three earlier posts");
  assert.ok(html.includes("(541) 555-0134"));
  assert.ok(html.indexOf("</main>") < html.indexOf('class="closer"'), "the site's own closing band and footer follow the post");
});

test("the index lists every post, newest first, under the heading from the design", () => {
  const entries = [entry({}, "2026-12-07"), entry({ slug: "older-one-here", h1: "Older one" }, "2026-11-30")];
  const html = renderIndex(entries, shell, site);
  assert.ok(html.includes("<h1>Guides &amp; Resources</h1>"));
  assert.ok(html.includes("<title>Guides &amp; Resources | Acme Tint</title>"));
  assert.ok(html.includes('<link rel="canonical" href="https://acmetint.example/blog/">'));
  assert.ok(html.indexOf("/blog/signs-your-window-tint-is-failing/") < html.indexOf("/blog/older-one-here/"));
  assert.ok(html.includes("November 30, 2026") && html.includes("Failing tint shows itself"));
  assert.equal(count(html, "<h1"), 1);
});

test("the feed and the sitemap entries name every post", () => {
  const entries = [entry({ h1: "Tom & Jerry" }, "2026-12-07"), entry({ slug: "older-one-here", h1: "Older one" }, "2026-11-30")];
  const feed = renderFeed(entries, site);
  assert.ok(feed.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(feed.includes("<title>Tom &amp; Jerry</title>"));
  assert.ok(feed.includes("<link>https://acmetint.example/blog/signs-your-window-tint-is-failing/</link>"));
  assert.ok(feed.includes("<pubDate>Mon, 07 Dec 2026"));
  const sm = sitemapEntries(entries, site);
  assert.ok(sm.includes("<url><loc>https://acmetint.example/blog/</loc><lastmod>2026-12-07</lastmod></url>"));
  assert.ok(sm.includes("<url><loc>https://acmetint.example/blog/older-one-here/</loc><lastmod>2026-11-30</lastmod></url>"));
  assert.equal(sitemapEntries([], site), "");
});

test("buildSite writes the blog's files and they pass the page checks", () => {
  const dir = tmp();
  const entries = [entry({}, "2026-12-07"), entry({ slug: "older-one-here", h1: "Older one", title: "Older One" }, "2026-11-30")];
  const files = buildSite({ outDir: dir, shell, site, entries });
  for (const f of ["blog/index.html", "blog/signs-your-window-tint-is-failing/index.html", "blog/older-one-here/index.html", "blog/blog.css", "feed.xml", "sitemap-entries.xml"]) {
    assert.ok(files.includes(f), f);
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  assert.deepEqual(pageProblems({ dir, site, shellPath: "/car-tinting/" }), []);
});

test("buildSite with no posts writes nothing, so a client with no post has no blog", () => {
  const dir = tmp();
  assert.deepEqual(buildSite({ outDir: dir, shell, site, entries: [] }), []);
  assert.equal(fs.existsSync(path.join(dir, "blog")), false);
});

test("the page checks catch a dead link, a forbidden page data type, a second h1, a long dash and a relative address", () => {
  const build = (mutate) => {
    const dir = tmp();
    buildSite({ outDir: dir, shell, site, entries: [entry()] });
    const f = path.join(dir, "blog/signs-your-window-tint-is-failing/index.html");
    fs.writeFileSync(f, mutate(fs.readFileSync(f, "utf8")));
    return pageProblems({ dir, site, shellPath: "/car-tinting/" });
  };
  const has = (list, re) => assert.ok(list.some((p) => re.test(p)), `expected ${re} in ${JSON.stringify(list)}`);
  has(build((h) => h.replace('<a href="/car-tinting/">See how', '<a href="/gone/">See how')), /\/gone\//);
  has(build((h) => h.replace('href="/#services"', 'href="/#nowhere"')), /#nowhere/);
  has(build((h) => h.replace('"@type":"BlogPosting"', '"@type":"FAQPage"')), /FAQPage/);
  has(build((h) => h.replace("<h2 id=\"s1\">", "<h1>Second</h1><h2 id=\"s1\">")), /one h1/);
  has(build((h) => h.replace("On this page", "On this page \u2014 quick")), /long dash/);
  has(build((h) => h.replace('href="/styles/tokens.css?v=1"', 'href="../styles/tokens.css?v=1"')), /relative address/);
  has(build((h) => h.replace("</head>", '<meta name="robots" content="noindex">\n</head>')), /noindex/);
  const link = '<li><a href="/blog/">Guides</a></li>';   // the breadcrumb holds the same markup; the footer's is the last one
  has(build((h) => h.slice(0, h.lastIndexOf(link)) + h.slice(h.lastIndexOf(link) + link.length)), /Guides link/);
});
