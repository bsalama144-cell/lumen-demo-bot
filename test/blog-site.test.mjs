// Reading a client's live site into the facts the writer and the page maker work from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSitemap, pageFacts, readSite } from "../blog/site.mjs";
import { SITE, fakeFetch, siteRoutes } from "./blog-fixtures.mjs";
import { PASS_HEADER } from "../blog-worker/src/logic.js";

test("parseSitemap lists the addresses of a sitemap and nothing for an index or junk", () => {
  assert.equal(parseSitemap(SITE.sitemap).length, 7);
  assert.deepEqual(parseSitemap('<?xml version="1.0"?><sitemapindex><sitemap><loc>https://a.example/s1.xml</loc></sitemap></sitemapindex>'), []);
  assert.deepEqual(parseSitemap("<html>not a sitemap</html>"), []);
});

test("pageFacts reads a page's title, heading, own words, page data and anchors", () => {
  const f = pageFacts(SITE.service, "https://acmetint.example/car-tinting/");
  assert.equal(f.path, "/car-tinting/");
  assert.equal(f.title, "Car tinting in Springfield, OR | Acme Tint");
  assert.equal(f.h1, "Car tinting in Springfield, OR");
  assert.ok(f.text.includes("20 plus years") && f.text.includes("cars & trucks"));
  assert.ok(!f.text.includes("Your name"), "a form label is not the business speaking");
  assert.ok(!f.text.includes("Great pricing"), "a customer's review is not the business speaking");
  assert.deepEqual(f.types, ["Service", "BreadcrumbList"]);
  assert.equal(f.noindex, false);
  assert.equal(f.siteName, "Acme Tint");
  assert.ok(f.ids.includes("request") && f.ids.includes("main"));
  assert.equal(pageFacts(SITE.review, "https://acmetint.example/review/").noindex, true);
});

test("readSite keeps the site's own indexable pages and reads the business off the home page", async () => {
  const fetchFn = fakeFetch(siteRoutes());
  const site = await readSite("acmetint.example", fetchFn);
  assert.deepEqual(site.pages.map((p) => p.path), ["/", "/car-tinting/", "/privacy/"]);
  assert.equal(site.siteName, "Acme Tint");
  assert.equal(site.city, "Springfield");
  assert.equal(site.state, "OR");
  assert.equal(site.hasSitemap, true);
  assert.equal(site.homeTitle, "Window Tinting in Springfield, OR | Acme Tint");
  assert.ok(site.homeIds.includes("request") && site.homeIds.includes("services"));
  assert.deepEqual(site.phone, { tel: "+15415550134", display: "(541) 555-0134" });
  assert.ok(site.siteText.includes("Open 24 hours") && !site.siteText.includes("Best in town"));
  assert.equal(site.html["/car-tinting/"], SITE.service);
  assert.ok(!fetchFn.asked.some((u) => u.includes("elsewhere.example") || u.includes("/blog/")), "never leaves the site, never reads the blog");
});

// LG Depot's site has 37 pages since 23 Dec 2026, and his next towns take it past forty: a page left unread is one the
// writer cannot link, and whose words it takes for something the site never says.
test("readSite reads a site of more than forty pages whole, and stops at eighty", async () => {
  const many = (n) => {
    const paths = Array.from({ length: n - 1 }, (_, i) => `/page-${i + 1}/`);
    const routes = { "https://acmetint.example/": SITE.home, "https://acmetint.example/sitemap.xml": `<urlset>${["/", ...paths].map((p) => `<url><loc>https://acmetint.example${p}</loc></url>`).join("")}</urlset>` };
    for (const p of paths) routes[`https://acmetint.example${p}`] = SITE.service;
    return routes;
  };
  assert.equal((await readSite("acmetint.example", fakeFetch(many(60)))).pages.length, 60);
  assert.equal((await readSite("acmetint.example", fakeFetch(many(90)))).pages.length, 80);
});

test("readSite fails in one plain sentence when the home page cannot be read", async () => {
  await assert.rejects(readSite("acmetint.example", fakeFetch({ "https://acmetint.example/": { status: 403, body: "blocked" } })), /the site could not be read \(403\)/);
  await assert.rejects(readSite("acmetint.example", fakeFetch({ "https://acmetint.example/": { status: 200, type: "application/json", body: "{}" } })), /the site could not be read/);
});

test("a business with no street address gets its city from the area it serves", async () => {
  const home = SITE.home.replace(/"address": \{[\s\S]*?\}/, '"areaServed": ["Eugene OR"]');
  const site = await readSite("acmetint.example", fakeFetch({ "https://acmetint.example/": home }));
  assert.equal(site.city, "Eugene");
  assert.equal(site.state, "OR");
});

// The page builder writes each area as a place with a name (Smc Towing since 10 Dec 2026). His Monday post failed on it.
test("a business with no street address gets its city from the first area it serves when the areas are named places", async () => {
  const home = SITE.home.replace(/"address": \{[\s\S]*?\}/, '"areaServed": [{"@type": "City", "name": "Dayton, OH"}, {"@type": "City", "name": "Kettering, OH"}]');
  const site = await readSite("acmetint.example", fakeFetch({ "https://acmetint.example/": home }));
  assert.equal(site.city, "Dayton");
  assert.equal(site.state, "OH");
});

test("readSite works from the home page alone when there is no sitemap", async () => {
  const site = await readSite("acmetint.example", fakeFetch({ "https://acmetint.example/": SITE.home }));
  assert.deepEqual(site.pages.map((p) => p.path), ["/"]);
  assert.equal(site.hasSitemap, false);
});

test("every read of the site asks the blog Worker to stand aside, so the site's own pages come back", async () => {
  const fetchFn = fakeFetch(siteRoutes());
  await readSite(SITE.domain, fetchFn);
  assert.ok(fetchFn.sent.length >= 4, "the home page, the sitemap and the pages");
  for (const s of fetchFn.sent) assert.equal(s.headers[PASS_HEADER], "pass", s.url);
});
