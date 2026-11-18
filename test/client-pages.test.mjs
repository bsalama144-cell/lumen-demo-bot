import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteProblems } from "../scripts/client-checks.mjs";
import { cleanForm } from "../scripts/client-form.mjs";
import { ROOT, SLUG, PROFILE, FORM, clientAnswer, clientBuild, runNode, needChrome } from "./helpers/fixture.mjs";

const fresh = (name) => { const d = path.join(ROOT, "work", name); fs.rmSync(d, { recursive: true, force: true }); return d; };
const pageOf = (b, pg) => fs.readFileSync(path.join(b.out, pg, "index.html"), "utf8");
// every optional service page field filled on the first service, reviews on the second, and nothing extra on the third.
// Review 5 is not one of the reviews the home page shows.
const fuller = () => {
  const a = clientAnswer();
  Object.assign(a.services.items[0], {
    page_points: ["Repair or replace the heater", "Check the water lines around it", "Haul the old tank away"],
    page_faq: [{ q: "Can an old heater be repaired?", a: "Often it can. We check it first and tell you what it needs." }],
    page_reviews: [1, 5],
    alt: "A new water heater against a green wall.",
  });
  a.services.items[1].page_reviews = [2, 4];
  return a;
};
// a client build takes a while, so the tests that only read a folder share one
const once = (make) => { let b; return () => (b ||= make()); };
const today = () => new Date().toISOString().slice(0, 10);
const plain = once(() => { const before = today(); const b = clientBuild(fresh("test-pages-plain")); return { ...b, days: [before, today()] }; });
const full = once(() => clientBuild(fresh("test-pages-full"), { answer: fuller() }));
const noAddress = once(() => clientBuild(fresh("test-pages-noaddress"), { form: cleanForm({ ...FORM, web_address: "" }) }));

test("each service gets its own page with the service and the town in title and heading", async (t) => {
  const dir = fresh("test-pages");
  const b = clientBuild(dir);
  assert.deepEqual(b.site.pages, ["water-heater-repair", "drain-cleaning", "leak-repair"]);
  const page = fs.readFileSync(path.join(b.out, "water-heater-repair/index.html"), "utf8");
  assert.match(page, /<title>Water heater repair in Dayton, OH \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.match(page, /<h1>Water heater repair in Dayton, OH<\/h1>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/harborline-plumbing\.example\/water-heater-repair\/">/);
  assert.match(page, /href="\.\.\/#faq"/);
  assert.match(page, /href="#request"/);
  assert.match(page, /href="\.\.\/drain-cleaning\/"/);
  assert.match(page, /LUMEN-MARKER quote-form:/);
  assert.doesNotMatch(page, /noindex/);
  const home = fs.readFileSync(path.join(b.out, "index.html"), "utf8");
  assert.match(home, /<li><a href="water-heater-repair\/">Water heater repair<\/a><\/li>/);
  const map = fs.readFileSync(path.join(b.out, "sitemap.xml"), "utf8");
  assert.deepEqual([...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), ["https://harborline-plumbing.example/", "https://harborline-plumbing.example/water-heater-repair/", "https://harborline-plumbing.example/drain-cleaning/", "https://harborline-plumbing.example/leak-repair/"]);
  assert.doesNotMatch(map, /review/);
  assert.deepEqual(siteProblems(b.out, b.site), []);
  const env = needChrome(t) ? {} : { SKIP_BROWSER: "1" };
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, path.join(b.fast, "site.json")], { cwd: dir, env });
  assert.equal(v.status, 0, v.stderr);
});

test("a listing with no town: pages carry no town and nothing demands one", async () => {
  const b = clientBuild(fresh("test-pages-notown"), { profile: { ...PROFILE, city: "", address: "Ohio" } });
  const page = fs.readFileSync(path.join(b.out, "leak-repair/index.html"), "utf8");
  assert.match(page, /<h1>Leak repair<\/h1>/);
  assert.match(page, /<title>Leak repair \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.equal(b.site.city, "");
  assert.deepEqual(siteProblems(b.out, b.site), []);
});

test("a missing or mistitled service page is caught", async () => {
  const b = clientBuild(fresh("test-pages-bad"));
  const f = path.join(b.out, "drain-cleaning/index.html");
  const html = fs.readFileSync(f, "utf8");
  fs.writeFileSync(f, html.replace(/<title>[^<]*<\/title>/, "<title>Plumbing in Dayton, OH | Harborline Plumbing &amp; Drain</title>"));
  assert.match(siteProblems(b.out, b.site).join(" | "), /drain-cleaning\/index\.html title does not name/);
  fs.writeFileSync(f, html.replace(/<h1>[^<]*<\/h1>/, "<h1>Drain cleaning</h1>"));
  assert.match(siteProblems(b.out, b.site).join(" | "), /drain-cleaning\/index\.html heading does not name/);
  fs.writeFileSync(f, html);
  fs.rmSync(path.join(b.out, "leak-repair"), { recursive: true });
  assert.match(siteProblems(b.out, b.site).join(" | "), /leak-repair/);
});

test("the canonical tags and the sitemap must match his web address, or be absent without one", async () => {
  const b = clientBuild(fresh("test-pages-canon"));
  const map = path.join(b.out, "sitemap.xml");
  const xml = fs.readFileSync(map, "utf8");
  fs.writeFileSync(map, xml.replace(/\s*<url><loc>[^<]*leak-repair\/<\/loc>.*?<\/url>/, ""));
  assert.match(siteProblems(b.out, b.site).join(" | "), /sitemap\.xml/);
  fs.writeFileSync(map, xml);
  const f = path.join(b.out, "leak-repair/index.html");
  const html = fs.readFileSync(f, "utf8");
  fs.writeFileSync(f, html.replace(/<link rel="canonical"[^>]*>/, ""));
  assert.match(siteProblems(b.out, b.site).join(" | "), /leak-repair\/index\.html has no canonical tag for its own address/);
  fs.writeFileSync(f, html);
  assert.deepEqual(siteProblems(b.out, b.site), []);
  const none = { ...b.site, domain: "" };
  const p = siteProblems(b.out, none).join(" | ");
  assert.match(p, /sitemap\.xml must not ship without his web address/);
  assert.match(p, /index\.html has a canonical tag but he has no web address/);
});

// point 2: the service page shows the new blocks with the parts it already has
test("page points replace the card's bullets, and a page with none keeps them", () => {
  const b = full();
  const ticks = (pg) => (pageOf(b, pg).match(/<ul class="ticks">([\s\S]*?)<\/ul>/) || [, ""])[1];
  assert.match(ticks("water-heater-repair"), /<li>Repair or replace the heater<\/li><li>Check the water lines around it<\/li><li>Haul the old tank away<\/li>/);
  assert.doesNotMatch(ticks("water-heater-repair"), /Old heater hauled away/);
  assert.match(ticks("leak-repair"), /<li>Sinks and supply lines<\/li><li>Hidden wall leaks<\/li>/);
});

test("reviews use the review card and questions use the FAQ block", () => {
  const b = full();
  const full = pageOf(b, "water-heater-repair"), plain = pageOf(b, "leak-repair");
  assert.match(full, /<blockquote class="review reveal s\d+"[^>]*>[\s\S]*?Our water heater quit on a cold morning/);
  assert.match(full, /<div class="quotes g12">/);
  assert.match(full, /<details class="faq"><summary>Can an old heater be repaired\?<\/summary><p>Often it can\. We check it first and tell you what it needs\.<\/p><\/details>/);
  assert.match(full, /<div class="faq-list/);
  assert.doesNotMatch(plain, /class="review |class="faq"|class="quotes/);
});

test("a review the home page does not show is packed and shown on a service page", () => {
  const b = full();
  const extra = /hauled the old one away/;
  assert.doesNotMatch(fs.readFileSync(path.join(b.out, "index.html"), "utf8"), extra);
  assert.match(pageOf(b, "water-heater-repair"), new RegExp(`<blockquote class="review reveal s\\d+"[^>]*>(?:(?!</blockquote>)[\\s\\S])*${extra.source}`));
});

test("each page links by name to the service before and after it, wrapping round", () => {
  const b = plain();
  assert.match(pageOf(b, "water-heater-repair"), /<p>Also see <a href="\.\.\/leak-repair\/">Leak repair<\/a> and <a href="\.\.\/drain-cleaning\/">Drain cleaning<\/a>\.<\/p>/);
  assert.match(pageOf(b, "drain-cleaning"), /<p>Also see <a href="\.\.\/water-heater-repair\/">Water heater repair<\/a> and <a href="\.\.\/leak-repair\/">Leak repair<\/a>\.<\/p>/);
  assert.match(pageOf(b, "leak-repair"), /<p>Also see <a href="\.\.\/drain-cleaning\/">Drain cleaning<\/a> and <a href="\.\.\/water-heater-repair\/">Water heater repair<\/a>\.<\/p>/);
});

test("the hero photo uses the service's alt", () => {
  const b = full();
  assert.match(pageOf(b, "water-heater-repair"), /<img class="hero__media" src="[^"]+" alt="A new water heater against a green wall\."/);
  assert.match(pageOf(b, "leak-repair"), /<img class="hero__media" src="[^"]+" alt=""/);
});

test("the closing band on a service page carries no review, and the home page keeps its quote", () => {
  const b = plain();
  const band = (html) => html.match(/<section class="closer"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(band(pageOf(b, "drain-cleaning")), /<blockquote/);
  assert.match(band(fs.readFileSync(path.join(b.out, "index.html"), "utf8")), /<blockquote>/);
});

test("full service pages pass every browser check, with a long title in the widest type", async (t) => {
  if (!needChrome(t)) return;
  const a = fuller();
  a.look.type = "wide";
  a.services.items[2].title = "Whole house water heater replacement job"; // 40 letters, the longest a title may be
  const dir = fresh("test-pages-long");
  const b = clientBuild(dir, { answer: a });
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, path.join(b.fast, "site.json")], { cwd: dir });
  assert.equal(v.status, 0, v.stderr);
});

// points 3, 4 and 5: schema, head tags and the sitemap
const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const metaOf = (html, key) => (html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`)) || [])[1];
const HOME = "https://harborline-plumbing.example/";

test("the home page names the business and the website", () => {
  const b = plain();
  const ld = ldOf(fs.readFileSync(path.join(b.out, "index.html"), "utf8"));
  assert.equal(ld.length, 2);
  assert.equal(ld[0]["@type"], "Plumber");
  assert.equal(ld[0]["@id"], `${HOME}#business`);
  assert.equal(ld[0].url, HOME);
  assert.deepEqual(ld[1], { "@context": "https://schema.org", "@type": "WebSite", name: "Harborline Plumbing & Drain", url: HOME });
});

test("a service page carries Service and BreadcrumbList", () => {
  const b = plain();
  const url = `${HOME}drain-cleaning/`;
  assert.deepEqual(ldOf(pageOf(b, "drain-cleaning")), [
    { "@context": "https://schema.org", "@type": "Service", name: "Drain cleaning", serviceType: "Drain cleaning", provider: { "@id": `${HOME}#business` }, areaServed: ["Dayton", "Kettering", "Beavercreek"], url },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: HOME },
      { "@type": "ListItem", position: 2, name: "Drain cleaning", item: url },
    ] },
  ]);
});

test("a service title with an ampersand stays plain text in the schema", () => {
  const a = clientAnswer();
  a.services.items[1].title = "Drain & sewer cleaning";
  const b = clientBuild(fresh("test-ld-amp"), { answer: a });
  const [service, crumbs] = ldOf(pageOf(b, "drain-and-sewer-cleaning"));
  assert.equal(service.name, "Drain & sewer cleaning");
  assert.equal(crumbs.itemListElement[1].name, "Drain & sewer cleaning");
});

test("without a web address the service pages carry no JSON-LD and the home page no WebSite", () => {
  const b = noAddress();
  assert.deepEqual(ldOf(pageOf(b, "drain-cleaning")), []);
  const ld = ldOf(fs.readFileSync(path.join(b.out, "index.html"), "utf8"));
  assert.equal(ld.length, 1);
  assert.equal(ld[0]["@type"], "Plumber");
  assert.equal(ld[0]["@id"], undefined);
});

test("head tags on service pages and the home page, and no keywords tag", () => {
  const b = plain();
  const home = fs.readFileSync(path.join(b.out, "index.html"), "utf8"), page = pageOf(b, "drain-cleaning");
  assert.equal(metaOf(home, "og:site_name"), "Harborline Plumbing &amp; Drain");
  assert.equal(metaOf(page, "og:site_name"), "Harborline Plumbing &amp; Drain");
  assert.equal(metaOf(page, "og:description"), metaOf(page, "description"));
  assert.ok(metaOf(page, "og:description").length > 20);
  assert.equal(metaOf(page, "og:image"), `${HOME}images/owner-1.webp`);
  assert.equal(metaOf(page, "og:image"), metaOf(home, "og:image"));
  assert.equal(metaOf(page, "twitter:card"), "summary_large_image");
  for (const html of [home, page, fs.readFileSync(path.join(b.out, "review/index.html"), "utf8")]) assert.doesNotMatch(html, /name="keywords"/);
});

test("no share picture on the home page means none on a service page", () => {
  const b = noAddress();
  assert.equal(metaOf(fs.readFileSync(path.join(b.out, "index.html"), "utf8"), "og:image"), undefined);
  const page = pageOf(b, "drain-cleaning");
  assert.equal(metaOf(page, "og:image"), undefined);
  assert.equal(metaOf(page, "twitter:card"), "summary_large_image");
});

test("every sitemap entry carries the build date", () => {
  const b = plain();
  const entries = [...fs.readFileSync(path.join(b.out, "sitemap.xml"), "utf8").matchAll(/<url>(.*?)<\/url>/g)].map((m) => m[1]);
  assert.equal(entries.length, 4);
  for (const e of entries) {
    const day = (e.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/) || [])[1];
    assert.ok(b.days.includes(day), e);
  }
});
