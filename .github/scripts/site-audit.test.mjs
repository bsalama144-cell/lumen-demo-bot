// node --test .github/scripts/site-audit.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPage, sitemapUrls, norm } from "./site-audit.mjs";

const page = (head, body = "<h1>Car tinting in Ukiah, CA</h1>") =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const good = '<title>Car tinting in Ukiah, CA | Tint Pros</title><meta name="description" content="Window tint for cars."><link rel="canonical" href="https://tintprosukiah.com/car-tinting/"><script type="application/ld+json">{"@type":"AutoRepair"}</script>';
const url = "https://tintprosukiah.com/car-tinting/";

test("a clean page has no errors and keeps its internal links", () => {
  const r = checkPage(url, page(good, '<h1>Car tinting</h1><a href="/home-tinting/">Home</a><a href="tel:+17073135363">Call</a><a href="https://google.com/">G</a><img src="a.webp" alt="">'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.links, ["https://tintprosukiah.com/home-tinting"]);
});

test("each missing piece is an error", () => {
  const r = checkPage(url, page('<meta name="robots" content="noindex">', "<h1>a</h1><h1>b</h1><img src=x.webp>"), "noindex");
  assert.ok(r.errors.includes("no title"));
  assert.ok(r.errors.includes("no meta description"));
  assert.ok(r.errors.includes("2 h1 headings"));
  assert.ok(r.errors.includes("no canonical link"));
  assert.ok(r.errors.includes("noindex in the robots tag"));
  assert.ok(r.errors.includes("noindex in the X-Robots-Tag header"));
  assert.ok(r.errors.some((e) => e.startsWith("1 image(s) with no alt text")));
});

test("a canonical to another page and broken business data are errors", () => {
  const r = checkPage(url, page(good.replace("/car-tinting/", "/").replace('{"@type":"AutoRepair"}', "{bad")));
  assert.ok(r.errors.includes("canonical points to https://tintprosukiah.com/"));
  assert.ok(r.errors.some((e) => e.startsWith("business data (JSON-LD) does not parse")));
});

test("commented out markup and Cloudflare's e-mail link are ignored", () => {
  const r = checkPage(url, page(good + "<!-- <h1>old</h1> -->", '<h1>Car tinting</h1><a href="/cdn-cgi/l/email-protection#a1b2">e-mail</a>'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.links, []);
});

test("sitemap addresses and the slash rule", () => {
  assert.deepEqual(sitemapUrls("<urlset><url><loc>https://a.com/</loc></url><url><loc> https://a.com/b/ </loc></url></urlset>"), ["https://a.com/", "https://a.com/b/"]);
  assert.equal(norm("https://a.com/b/"), norm("https://a.com/b"));
  assert.equal(norm("https://a.com/b/index.html"), norm("https://a.com/b/"));
});
