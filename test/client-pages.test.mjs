import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteProblems, pageScore, samePairs } from "../scripts/client-checks.mjs";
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

// Tint Pros, 2026-12-05: Claude's title_lead "Window Tinting in Ukiah" went live as "Window Tinting in Ukiah in Ukiah, CA"
const townAnswer = () => {
  const a = clientAnswer();
  a.title_lead = "Plumbing & Drain Repair in Dayton";
  a.services.items[2].title = "Leak repair in {CITY}";
  return a;
};

test("a title Claude already ended on the town names the town once, with the state", () => {
  const b = clientBuild(fresh("test-pages-town"), { answer: townAnswer() });
  const home = fs.readFileSync(path.join(b.out, "index.html"), "utf8");
  assert.match(home, /<title>Plumbing &amp; Drain Repair in Dayton, OH \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.match(home, /<meta property="og:title" content="Harborline Plumbing &amp; Drain \| Plumbing &amp; Drain Repair in Dayton, OH">/);
  const page = pageOf(b, b.site.pages[2]);
  assert.match(page, /<title>Leak repair in Dayton, OH \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.match(page, /<h1>Leak repair in Dayton, OH<\/h1>/);
  assert.deepEqual(siteProblems(b.out, b.site), []);
});

test("a title that names the town twice is caught", () => {
  const b = plain();
  const dir = fresh("test-pages-town-twice");
  fs.cpSync(b.out, dir, { recursive: true });
  const swap = (pg, title) => {
    const f = path.join(dir, pg, "index.html");
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`));
  };
  swap(".", "Plumbing in Dayton in Dayton, OH | Harborline Plumbing &amp; Drain");
  swap("drain-cleaning", "Drain cleaning in Dayton in Dayton, OH | Harborline Plumbing &amp; Drain");
  const said = siteProblems(dir, b.site).join(" | ");
  assert.match(said, /(?:^| \| )index\.html title names the town twice/);
  assert.match(said, /drain-cleaning\/index\.html title names the town twice/);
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
  const rich = pageOf(b, "water-heater-repair"), bare = pageOf(b, "leak-repair");
  assert.match(rich, /<blockquote class="review reveal s\d+"[^>]*>[\s\S]*?Our water heater quit on a cold morning/);
  assert.match(rich, /<div class="quotes g12">/);
  assert.match(rich, /<details class="faq"><summary>Can an old heater be repaired\?<\/summary><p>Often it can\. We check it first and tell you what it needs\.<\/p><\/details>/);
  assert.match(rich, /<div class="faq-list/);
  assert.doesNotMatch(bare, /class="review |class="faq"|class="quotes/);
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

// point 6: what stops a build, and what only reaches the note
const problemsAfter = (b, file, edit) => {
  const f = path.join(b.out, file), html = fs.readFileSync(f, "utf8");
  fs.writeFileSync(f, edit(html));
  const p = siteProblems(b.out, b.site).join(" | ");
  fs.writeFileSync(f, html);
  return p;
};
const addLd = (data) => (h) => h.replace("</head>", `<script type="application/ld+json">${JSON.stringify(data)}</script>\n</head>`);

test("a service page without JSON-LD, or with JSON-LD that does not parse, fails", () => {
  const b = plain();
  assert.deepEqual(siteProblems(b.out, b.site), []);
  assert.match(problemsAfter(b, "leak-repair/index.html", (h) => h.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g, "")), /leak-repair\/index\.html has no JSON-LD/);
  assert.match(problemsAfter(b, "leak-repair/index.html", (h) => h.replace('"@type": "Service"', '"@type": "Service",,')), /leak-repair\/index\.html has JSON-LD that does not parse/);
  assert.match(problemsAfter(b, "index.html", (h) => h.replace('"@type": "WebSite"', '"@type": "WebSite",,')), /index\.html has JSON-LD that does not parse/);
});

test("without a web address a service page may not carry JSON-LD", () => {
  const b = noAddress();
  assert.deepEqual(siteProblems(b.out, b.site), []);
  assert.match(problemsAfter(b, "leak-repair/index.html", addLd({ "@type": "Service" })), /leak-repair\/index\.html has JSON-LD but the site has no web address/);
});

test("FAQPage, Review and AggregateRating fail on any page", () => {
  const b = plain();
  assert.match(problemsAfter(b, "index.html", addLd({ "@type": "FAQPage" })), /index\.html carries FAQPage schema/);
  assert.match(problemsAfter(b, "drain-cleaning/index.html", addLd({ "@graph": [{ "@type": ["Service", "Review"] }] })), /drain-cleaning\/index\.html carries Review schema/);
  assert.match(problemsAfter(b, "leak-repair/index.html", addLd({ "@type": "https://schema.org/AggregateRating" })), /leak-repair\/index\.html carries AggregateRating schema/);
  assert.match(problemsAfter(b, "leak-repair/index.html", addLd({ "@type": "Service", review: { author: "Maria" } })), /leak-repair\/index\.html carries Review schema/);
  assert.match(problemsAfter(b, "review/index.html", (h) => h.replace("<main", '<div itemscope itemtype="https://schema.org/Review"></div><main')), /review\/index\.html carries Review schema/);
  // a key that only looks like a built-in name is not a banned one
  assert.equal(problemsAfter(b, "leak-repair/index.html", addLd({ "@type": "Service", constructor: "plain text" })), "");
  // the words Reviews and FAQ on a page are not schema: the built pages use them and pass
  assert.match(fs.readFileSync(path.join(b.out, "index.html"), "utf8"), />Reviews<[\s\S]*>FAQ</);
  assert.deepEqual(siteProblems(b.out, b.site), []);
});

test("a review on three service pages fails, on two passes", () => {
  const a = clientAnswer();
  for (const it of a.services.items) it.page_reviews = [1];
  const b = clientBuild(fresh("test-pages-repeat"), { answer: a });
  assert.match(siteProblems(b.out, b.site).join(" | "), /a review \("our water heater quit on a cold morning\."\) shows on 3 service pages/);
  assert.deepEqual(problemsAfter(b, "leak-repair/index.html", (h) => h.replace(/<blockquote class="review[\s\S]*?<\/blockquote>/g, "")), "");
});

test("a keywords tag fails", () => {
  const b = plain();
  assert.match(problemsAfter(b, "drain-cleaning/index.html", (h) => h.replace("</head>", '<meta name="keywords" content="drain cleaning">\n</head>')), /drain-cleaning\/index\.html carries a keywords tag/);
});

test("the score counts shared runs over all runs, inside main only", () => {
  const words = (n, from = 0) => Array.from({ length: n }, (_, i) => `w${i + from}`).join(" ");
  const page = (main, around = "") => `<html><body><header>${around}</header><nav>${around}</nav><main><form><label>${around}</label></form><p>${main}</p><footer>${around}</footer></main><footer>${around}</footer></body></html>`;
  assert.equal(pageScore(page(words(10)), page(words(10))), 1);
  assert.equal(pageScore(page(words(10)), page(words(10, 100))), 0);
  // ten words make 6 runs a page; sharing the first seven words gives 3 shared runs of the 9 on the two pages together
  assert.equal(pageScore(page(words(10)), page(`${words(7)} ${words(3, 100)}`)), 3 / 9);
  assert.equal(pageScore(page(words(10), words(50, 200)), page(words(10, 100), words(50, 200))), 0);
  assert.equal(pageScore(page("only four words here"), page("only four words here")), 0);
});

test("look-alike service pages reach the note and do not fail the build", () => {
  const dir = fresh("test-pages-alike");
  const b = clientBuild(dir);
  assert.deepEqual(samePairs(b.out, b.site.pages), []);
  const [one, two] = ["water-heater-repair", "drain-cleaning"].map((pg) => path.join(b.out, pg, "index.html"));
  const main = fs.readFileSync(one, "utf8").match(/<main[\s\S]*<\/main>/)[0];
  fs.writeFileSync(two, fs.readFileSync(two, "utf8").replace(/<main[\s\S]*<\/main>/, () => main));
  const note = path.join(b.fast, "note.txt"), before = fs.readFileSync(note, "utf8");
  const checks = () => runNode(path.join(ROOT, "scripts/client-checks.mjs"), [b.out, path.join(b.fast, "site.json")]);
  let r = checks();
  assert.equal(r.status, 0, r.stderr);
  const said = fs.readFileSync(note, "utf8");
  assert.equal(said, `Service pages that read alike (score over 0.50): water-heater-repair and drain-cleaning 1.00\n${before}`);
  // a second run leaves the one line
  r = checks();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(note, "utf8"), said);
  // the go-live run has no note beside site.json, and none is made
  fs.rmSync(note);
  assert.equal(checks().status, 0);
  assert.equal(fs.existsSync(note), false);
});

// point 9: his own GoHighLevel forms. The ids are made up, and nothing here reaches GoHighLevel or submits a form
const QUOTE = "QuoteFormFixture0001", FEEDBACK = "FeedbackFixture00002";
const withForms = (ghl_forms) => cleanForm({ ...FORM, ghl_forms });
const both = once(() => clientBuild(fresh("test-forms-both"), { form: withForms({ quote: QUOTE, feedback: FEEDBACK }) }));
const quoteOnly = once(() => clientBuild(fresh("test-forms-quote"), { form: withForms({ quote: QUOTE }) }));
const feedbackOnly = once(() => clientBuild(fresh("test-forms-feedback"), { form: withForms({ feedback: FEEDBACK }) }));
const SERVICES = ["water-heater-repair", "drain-cleaning", "leak-repair"];
const fileOf = (b, f) => fs.readFileSync(path.join(b.out, f), "utf8");
const htmlFiles = (b) => fs.readdirSync(b.out, { recursive: true }).map((f) => String(f).split(path.sep).join("/")).filter((f) => f.endsWith(".html"));
const frames = (html) => [...html.matchAll(/<iframe\b[^>]*\bdata-form-id="([^"]*)"[^>]*>/g)].map((m) => ({ id: m[1], tag: m[0] }));

test("his form: every quote form on the site is his, with its heading and call line kept", () => {
  const b = both();
  for (const [file, n] of [["index.html", 2], ...SERVICES.map((pg) => [`${pg}/index.html`, 1])]) {
    const html = fileOf(b, file), quote = frames(html).filter((f) => f.id === QUOTE);
    assert.equal(quote.length, n, file);
    for (const f of quote) {
      assert.equal(f.id, QUOTE, file);
      assert.match(f.tag, new RegExp(`\\sid="inline-${QUOTE}"`), file);
      assert.match(f.tag, /\stitle="Quote request"/, file);
      assert.doesNotMatch(f.tag, /\ssrc=/, file);
    }
    assert.doesNotMatch(html, /data-kind="quote"|class="consent"|LUMEN-MARKER quote-form/, file);
    assert.equal(html.match(/<p class="form__note">Prefer to talk\? Call <a href="tel:\+19375550142">/g).length, n, file);
  }
  const home = fileOf(b, "index.html");
  assert.match(home, /<h2>Get a quote<\/h2>\s*<div class="ghl-form">/);
  assert.match(home, /<h3>Request a callback<\/h3>\s*<p>[^<]*<\/p>\s*<div class="ghl-form">/);
  assert.match(fileOf(b, "drain-cleaning/index.html"), /<h2>Get a quote<\/h2>\s*<div class="ghl-form">/);
});

test("his form: the 1 to 3 star form on the review page is his, and the stars and the Google link stay", () => {
  const b = both();
  const review = fileOf(b, "review/index.html"), list = frames(review);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, FEEDBACK);
  assert.match(list[0].tag, new RegExp(`\\sid="inline-${FEEDBACK}"`));
  assert.doesNotMatch(list[0].tag, /\ssrc=/);
  assert.ok(review.indexOf('data-panel="bad"') < review.indexOf("<iframe"), "the form sits in the 1 to 3 star panel");
  assert.doesNotMatch(review, /data-kind="feedback"|LUMEN-MARKER feedback-form/);
  assert.match(review, /<h2>We are sorry\. What happened\?<\/h2>/);
  assert.match(review, /This goes to the owner privately, not to Google\./);
  assert.equal(review.match(/class="rate__star"/g).length, 5);
  assert.match(review, /js-rate-google" href="https:\/\/search\.google\.com\/local\/writereview\?placeid=ChIJfixture0000000000000000"/);
});

test("his form: the home page's star section carries his 1 to 3 star form too", () => {
  const home = fileOf(both(), "index.html"), list = frames(home).filter((f) => f.id === FEEDBACK);
  assert.equal(list.length, 1);
  assert.match(list[0].tag, new RegExp(`\\sid="inline-${FEEDBACK}"`));
  assert.doesNotMatch(list[0].tag, /\ssrc=/);
  assert.ok(home.indexOf('data-panel="bad"') < home.indexOf(list[0].tag), "the form sits in the 1 to 3 star panel");
  assert.doesNotMatch(home, /data-kind="feedback"|LUMEN-MARKER feedback-form/);
  assert.match(home, /<h3>We are sorry\. What happened\?<\/h3>/);
  assert.match(home, /This goes to the owner privately, not to Google\./);
  assert.equal(home.match(/class="rate__star"/g).length, 5);
  assert.match(home, /js-rate-google" href="https:\/\/search\.google\.com\/local\/writereview\?placeid=ChIJfixture0000000000000000"/);
});

test("his form: the address and the script stay out of every page and wait in app.js", () => {
  const b = both();
  for (const file of htmlFiles(b)) assert.doesNotMatch(fileOf(b, file), /form_embed|msgsndr\.com|leadconnectorhq\.com/i, file);
  const js = fileOf(b, "scripts/app.js");
  assert.equal(js.match(/form_embed\.js/g).length, 1);
  assert.equal(js.match(/https:\/\/link\.msgsndr\.com\/js\/form_embed\.js/g).length, 1);
  assert.equal(js.match(/https:\/\/api\.leadconnectorhq\.com\/widget\/form\//g).length, 1);
  assert.match(fileOf(b, "styles/styles.css"), /\.ghl-form__room \{ --ghl-h: 811px; min-height: var\(--ghl-h\); \}/);
  assert.deepEqual(b.site.forms, { quote: QUOTE, feedback: FEEDBACK });
});

test("his form: with only the quote id, the star form stays the site's own", () => {
  const b = quoteOnly();
  assert.equal(frames(fileOf(b, "index.html")).length, 2);
  assert.deepEqual(frames(fileOf(b, "review/index.html")), []);
  assert.match(fileOf(b, "review/index.html"), /data-kind="feedback"/);
  assert.match(fileOf(b, "index.html"), /data-kind="feedback"/);
  assert.deepEqual(b.site.forms, { quote: QUOTE, feedback: "" });
});

test("his form: with only the feedback id, the quote forms stay the site's own", () => {
  const b = feedbackOnly();
  assert.deepEqual(frames(fileOf(b, "index.html")).map((f) => f.id), [FEEDBACK]);
  assert.equal(fileOf(b, "index.html").match(/data-kind="quote"/g).length, 2);
  assert.equal(fileOf(b, "drain-cleaning/index.html").match(/data-kind="quote"/g).length, 1);
  assert.equal(frames(fileOf(b, "review/index.html")).length, 1);
  assert.deepEqual(b.site.forms, { quote: "", feedback: FEEDBACK });
});

test("his form: a client with neither id gets today's forms, script and styles", () => {
  const b = plain();
  assert.equal("forms" in b.site, false);
  assert.equal(fileOf(b, "styles/styles.css"), fs.readFileSync(path.join(ROOT, "template/styles.css"), "utf8"));
  assert.doesNotMatch(fileOf(b, "scripts/app.js"), /ghl-form|form_embed|leadconnectorhq/);
  for (const file of htmlFiles(b)) assert.deepEqual(frames(fileOf(b, file)), [], file);
  assert.equal(fileOf(b, "index.html").match(/data-kind="quote"/g).length, 2);
  assert.match(fileOf(b, "index.html"), /data-kind="feedback"/);
  assert.match(fileOf(b, "review/index.html"), /data-kind="feedback"/);
});

test("his form: the draft note says which form each place has", () => {
  assert.match(both().note, /^Quote forms: his GoHighLevel form$/m);
  assert.match(both().note, /^1 to 3 star form: his GoHighLevel form on the home page and the review page$/m);
  assert.match(both().note, /^His forms: the room held on the page fits the snapshot's forms\. If his have other fields, look for a jump on the draft\.$/m);
  assert.match(plain().note, /^Quote forms: the site's own form \(no Quote Form ID on his contact\)$/m);
  assert.match(plain().note, /^1 to 3 star form: the site's own form \(no Feedback Form ID on his contact\)$/m);
  assert.doesNotMatch(plain().note, /^His forms:/m);
});

test("his form: a bad id that reaches the ship job stops the fill with its sentence", () => {
  const b = plain();
  const file = path.join(b.fast, "form.json"), keep = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(keep), ghl_forms: { quote: "not a form id", feedback: "" } }));
  try {
    const r = runNode(path.join(ROOT, "scripts/fill.mjs"), ["work/fast", `out-bad/${SLUG}`, SLUG], { cwd: path.resolve(b.fast, "../.."), env: { CLIENT_MODE: "1" } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the Quote Form ID on his contact is not a GoHighLevel form id \(20 letters and digits\)/);
  } finally { fs.writeFileSync(file, keep); }
});

test("his form: only a client site may name GoHighLevel's two hosts in its script", () => {
  const b = both(), copy = fresh("test-forms-hosts");
  fs.cpSync(b.out, path.join(copy, SLUG), { recursive: true });
  const run = (env) => runNode(path.join(ROOT, "scripts/postprocess.mjs"), [path.join(copy, SLUG), SLUG], { env: { PHONE: "+19375550142", CITY: "Dayton", ...env } });
  const client = run({ CLIENT_MODE: "1", DOMAIN: b.site.domain });
  assert.equal(client.status, 0, client.stderr);
  const demo = run({ CLIENT_MODE: undefined, WEB3FORMS_DEMO_KEY: "testkey" });
  assert.equal(demo.status, 1);
  assert.match(demo.stderr, /reaches api\.leadconnectorhq\.com/);
  assert.match(demo.stderr, /reaches link\.msgsndr\.com/);
});

// what stops a build on his forms
const noFrame = (h) => h.replace(/<iframe\b[^>]*data-form-id[^>]*><\/iframe>/g, "");

test("his form: a clean build passes the folder checks with both ids, one id or neither", () => {
  for (const b of [both(), quoteOnly(), feedbackOnly(), plain()]) assert.deepEqual(siteProblems(b.out, b.site), []);
  // a draft saved before his forms existed has no forms in its site.json, like the build with neither id
  assert.equal("forms" in plain().site, false);
});

test("his form: a page without his quote form fails, and so does a site form left beside it", () => {
  const b = both();
  assert.match(problemsAfter(b, "leak-repair/index.html", noFrame), /leak-repair\/index\.html does not carry his quote form/);
  assert.match(problemsAfter(b, "index.html", noFrame), /index\.html does not carry his quote form/);
  // the home page has two quote forms, and both are his
  assert.match(problemsAfter(b, "index.html", (h) => h.replace(/<iframe\b[^>]*data-form-id[^>]*><\/iframe>/, "")), /index\.html does not carry his quote form/);
  assert.match(problemsAfter(b, "leak-repair/index.html", (h) => h.replaceAll(` id="inline-${QUOTE}"`, ' id="inline-other"')), /leak-repair\/index\.html does not carry his quote form/);
  assert.match(problemsAfter(b, "drain-cleaning/index.html", (h) => h.replace("</main>", '<form class="form js-lead-form" data-kind="quote"></form></main>')), /drain-cleaning\/index\.html still has the site's own quote form/);
});

test("his form: a home page or review page without his 1 to 3 star form fails", () => {
  const b = both();
  const tagOf = (h) => `${frames(h).find((f) => f.id === FEEDBACK).tag}</iframe>`;
  for (const [file, name] of [["review/index.html", /review\/index\.html/], ["index.html", /(?<![/\w])index\.html/]]) {
    const says = (what) => new RegExp(`${name.source} ${what}`);
    assert.match(problemsAfter(b, file, (h) => h.replace(tagOf(h), "")), says("does not carry his 1 to 3 star form"), file);
    assert.match(problemsAfter(b, file, (h) => h.replace("</main>", '<form class="form js-lead-form" data-kind="feedback"></form></main>')), says("still has the site's own 1 to 3 star form"), file);
    // his form has to be in the 1 to 3 star panel, not earlier on the page and not in a later section
    assert.match(problemsAfter(b, file, (h) => h.replace(tagOf(h), "").replace('<main id="main">', `<main id="main">${tagOf(h)}`)), says("does not carry his 1 to 3 star form"), file);
    assert.match(problemsAfter(b, file, (h) => h.replace(tagOf(h), "").replace("</main>", `<section>${tagOf(h)}</section></main>`)), says("does not carry his 1 to 3 star form"), file);
  }
});

test("his form: the script or a form address in a page's HTML fails, with or without his ids", () => {
  for (const b of [both(), plain()]) {
    for (const bad of ['<script src="https://link.msgsndr.com/js/form_embed.js"></script>', `<iframe src="https://api.leadconnectorhq.com/widget/form/${QUOTE}"></iframe>`, `<iframe data-src="https://api.leadconnectorhq.com/widget/form/${QUOTE}"></iframe>`]) {
      assert.match(problemsAfter(b, "drain-cleaning/index.html", (h) => h.replace("</body>", `${bad}</body>`)), /drain-cleaning\/index\.html has form_embed\.js or a GoHighLevel form address in its HTML/);
    }
  }
});

test("his form: a frame that loads with the page fails", () => {
  const b = both();
  assert.match(problemsAfter(b, "index.html", (h) => h.replace("<iframe style", '<iframe src="about:blank" style')), /index\.html has a form frame that loads with the page/);
});

test("his form: a form that is not one of his fails", () => {
  assert.match(problemsAfter(both(), "index.html", (h) => h.replaceAll(QUOTE, "SomeoneElsesForm0001")), /index\.html carries a GoHighLevel form that is not one of his \(SomeoneElsesForm0001\)/);
  const added = (h) => h.replace("</main>", `<div class="ghl-form"><iframe id="inline-${QUOTE}" data-form-id="${QUOTE}"></iframe></div></main>`);
  assert.match(problemsAfter(plain(), "index.html", added), /index\.html carries a GoHighLevel form that is not one of his/);
});

test("his form: the loader and the room for the form have to be there, and only when he has a form", () => {
  const b = both();
  assert.match(problemsAfter(b, "scripts/app.js", (s) => s.replaceAll("form_embed.js", "gone.js")), /scripts\/app\.js does not load his GoHighLevel forms/);
  assert.match(problemsAfter(b, "styles/styles.css", (s) => s.replaceAll(".ghl-form__room", ".gone")), /styles\/styles\.css holds no room for his GoHighLevel forms/);
  assert.match(problemsAfter(plain(), "scripts/app.js", (s) => `${s}\n// https://link.msgsndr.com/js/form_embed.js`), /scripts\/app\.js loads GoHighLevel forms he does not have/);
});

// In Chrome. The site is served from a made-up address and GoHighLevel is answered by stand-ins, so no real form opens.
// Every request to GoHighLevel is recorded, and one that is not a GET is refused and fails the test: nothing can be submitted
const ORIGIN = "https://draft.lumen-test.example";
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp", ".woff2": "font/woff2" };
async function inChrome(b, run, { width = 390, height = 844, hold = 0 } = {}) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  const ghl = [];
  try {
    const context = await browser.newContext({ viewport: { width, height } });
    await context.route("**/*", async (route) => {
      const req = route.request(), url = new URL(req.url());
      if (url.hostname === "127.0.0.1") return route.continue();
      if (url.origin === ORIGIN) {
        const rel = decodeURIComponent(url.pathname).replace(/^\//, "").replace(/(^|\/)$/, "$1index.html");
        const file = path.join(b.out, rel);
        if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
        if (hold && rel.endsWith(".webp")) await new Promise((r) => setTimeout(r, hold)); // a slow picture holds up the load event
        return route.fulfill({ status: 200, contentType: MIME[path.extname(rel)] || "application/octet-stream", body: fs.readFileSync(file) });
      }
      if (/(^|\.)(leadconnectorhq\.com|msgsndr\.com)$/.test(url.hostname)) {
        ghl.push({ method: req.method(), url: req.url(), at: Date.now() });
        if (req.method() !== "GET") return route.abort();
        if (url.hostname === "link.msgsndr.com") return route.fulfill({ status: 200, contentType: "text/javascript", body: "window.__embed = (window.__embed || 0) + 1;" });
        return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><p>Stand-in form</p>" });
      }
      if (url.hostname === "search.google.com") return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><p>Stand-in review box</p>" });
      return route.abort(); // nothing else leaves the test: no map
    });
    const page = await context.newPage();
    await run(page, ghl);
    assert.deepEqual(ghl.filter((r) => r.method !== "GET"), [], "nothing but a GET ever goes to GoHighLevel");
  } finally { await browser.close(); }
}
const addresses = (page) => page.evaluate(() => [...document.querySelectorAll(".ghl-form iframe")].map((f) => f.getAttribute("src")));
const started = (page) => page.waitForFunction(() => window.__embed === 1);
const privateForm = (page) => page.locator(".rate__panel iframe").getAttribute("src");
const STAR_PAGES = ["/review/", "/"]; // the review page and the home page's star section follow the same rules

test("his form: nothing goes to GoHighLevel before the load event, and each quote form loads after it", async (t) => {
  if (!needChrome(t)) return;
  await inChrome(both(), async (page, ghl) => {
    await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" });
    assert.notEqual(await page.evaluate(() => document.readyState), "complete", "the slow picture is still holding up the load event");
    assert.deepEqual(await addresses(page), [null, null, null]);
    assert.deepEqual(ghl, []);
    await started(page);
    const loadAt = await page.evaluate(() => performance.timing.loadEventStart);
    assert.ok(loadAt > 0);
    assert.ok(ghl.length >= 2);
    for (const r of ghl) assert.ok(r.at >= loadAt, `${r.url} went out before the load event`);
    const quote = `https://api.leadconnectorhq.com/widget/form/${QUOTE}`;
    assert.deepEqual(await addresses(page), [quote, null, quote], "the private form waits for a star");
    assert.equal(ghl.filter((r) => r.url === "https://link.msgsndr.com/js/form_embed.js").length, 1, "the script loads once");
  }, { hold: 1200 });
});

test("his form: a load event that is held up starts the forms after 6 seconds", async (t) => {
  if (!needChrome(t)) return;
  await inChrome(both(), async (page) => {
    await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__embed === 1, null, { timeout: 7500 });
    assert.notEqual(await page.evaluate(() => document.readyState), "complete");
  }, { hold: 9000 });
});

test("his form: 1 to 3 stars load the private form with the count, and 4 and 5 stars do not", async (t) => {
  if (!needChrome(t)) return;
  const form = `https://api.leadconnectorhq.com/widget/form/${FEEDBACK}`;
  for (const at of STAR_PAGES) {
    await inChrome(both(), async (page, ghl) => {
      await page.goto(`${ORIGIN}${at}`, { waitUntil: "load" });
      await started(page);
      assert.equal(await privateForm(page), null, at);
      await page.click('.rate__star[data-rating="2"]');
      assert.equal(await privateForm(page), `${form}?stars=2`, at);
      await page.click('.rate__star[data-rating="3"]');
      assert.equal(await privateForm(page), `${form}?stars=3`, at);
      await page.waitForTimeout(150);
      assert.ok(ghl.some((r) => r.url === `${form}?stars=3`), at);
      await page.goto(`${ORIGIN}${at}`, { waitUntil: "load" });
      await started(page);
      for (const n of [4, 5]) {
        await page.click(`.rate__star[data-rating="${n}"]`);
        assert.equal(await privateForm(page), null, `${at} ${n} stars`);
      }
      assert.equal(await page.locator(".js-rate-google").getAttribute("href"), "https://search.google.com/local/writereview?placeid=ChIJfixture0000000000000000");
    });
  }
});

test("his form: a customer who goes from 2 stars to 3 to 5 gets the new count, then Google", async (t) => {
  if (!needChrome(t)) return;
  const form = `https://api.leadconnectorhq.com/widget/form/${FEEDBACK}`;
  for (const at of STAR_PAGES) {
    await inChrome(both(), async (page) => {
      await page.goto(`${ORIGIN}${at}`, { waitUntil: "load" });
      await started(page);
      await page.click('.rate__star[data-rating="2"]');
      assert.equal(await privateForm(page), `${form}?stars=2`, at);
      await page.click('.rate__star[data-rating="3"]');
      assert.equal(await privateForm(page), `${form}?stars=3`, at);
      const [google] = await Promise.all([page.waitForEvent("popup"), page.click('.rate__star[data-rating="5"]')]);
      await google.waitForLoadState();
      assert.equal(google.url(), "https://search.google.com/local/writereview?placeid=ChIJfixture0000000000000000", at);
      assert.equal(await page.locator('[data-panel="bad"]').isHidden(), true, at);
      assert.equal(await privateForm(page), `${form}?stars=3`, `${at}: 5 stars leaves the private form alone`);
    });
  }
});

test("his form: the 1 to 3 star panel opens with its heading clear of the header", async (t) => {
  if (!needChrome(t)) return;
  for (const at of STAR_PAGES) for (const [width, height] of [[390, 844], [390, 664], [360, 640], [1280, 800]]) {
    await inChrome(both(), async (page) => {
      await page.goto(`${ORIGIN}${at}`, { waitUntil: "load" });
      await page.click('.rate__star[data-rating="2"]');
      await page.waitForTimeout(1000); // the page glides to the panel
      const { top, header } = await page.evaluate(() => ({ top: document.querySelector(".rate__panel h2, .rate__panel h3").getBoundingClientRect().top, header: document.querySelector(".site-header").getBoundingClientRect().bottom }));
      assert.ok(top >= header, `${at} at ${width}x${height}: the heading is at ${Math.round(top)}px, under the header that ends at ${Math.round(header)}px`);
    }, { width, height });
  }
});

test("his form: a star picked before the page has loaded waits for the page", async (t) => {
  if (!needChrome(t)) return;
  await inChrome(both(), async (page) => {
    await page.goto(`${ORIGIN}/review/`, { waitUntil: "domcontentloaded" });
    await page.click('.rate__star[data-rating="2"]');
    assert.notEqual(await page.evaluate(() => document.readyState), "complete");
    assert.deepEqual(await addresses(page), [null]);
    await started(page);
    assert.deepEqual(await addresses(page), [`https://api.leadconnectorhq.com/widget/form/${FEEDBACK}?stars=2`]);
  }, { hold: 1200 });
});

test("his form: the room held for the form does not change when the form arrives", async (t) => {
  if (!needChrome(t)) return;
  for (const width of [390, 1280]) {
    await inChrome(both(), async (page) => {
      const room = () => page.evaluate(() => [...document.querySelectorAll(".quote-card .ghl-form, .card-form .ghl-form")].map((e) => Math.round(e.getBoundingClientRect().height))); // a card rising into view measures a hair off
      await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" });
      const before = await room();
      assert.equal(before.length, 2);
      for (const h of before) assert.ok(h >= 811, `${width}px: only ${h}px is held for the form`);
      await started(page);
      assert.deepEqual(await room(), before, `${width}px`);
    }, { width, hold: 800 });
  }
});

// the height GoHighLevel gave the snapshot's forms at each screen width, measured on LG Depot's real forms on 18 Nov 2026
test("his form: the room held is the form's real height at every screen width", async (t) => {
  if (!needChrome(t)) return;
  const rooms = (page, where) => page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => Math.round(e.getBoundingClientRect().height)), where);
  for (const [width, hero, callback] of [[320, 1251, 1271], [360, 1151, 1151], [390, 1091, 1091], [430, 1011, 1011], [480, 971, 971], [640, 871, 891], [820, 831, 831], [1024, 1051, 1091], [1280, 971, 971]]) {
    await inChrome(both(), async (page) => {
      await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" });
      assert.deepEqual(await rooms(page, ".quote-card .ghl-form__room, .card-form .ghl-form__room"), [hero, callback], `${width}px wide`);
    }, { width });
  }
  for (const at of STAR_PAGES) for (const [width, panel] of [[320, 754], [390, 725], [430, 696], [1280, 696]]) {
    await inChrome(both(), async (page) => {
      await page.goto(`${ORIGIN}${at}`, { waitUntil: "load" });
      await page.click('.rate__star[data-rating="2"]');
      assert.deepEqual(await rooms(page, ".rate__panel .ghl-form__room"), [panel], `${at} at ${width}px wide`);
    }, { width });
  }
});

test("his form: the build's own browser checks never open his real form", async (t) => {
  if (!needChrome(t)) return;
  const { serve } = await import("../scripts/lib.mjs");
  const b = both(), server = await serve(path.dirname(b.out));
  try {
    await inChrome(b, async (page, ghl) => {
      await page.goto(`http://127.0.0.1:${server.address().port}/${SLUG}/`, { waitUntil: "load" });
      await page.waitForTimeout(800);
      assert.deepEqual(await addresses(page), [null, null, null]);
      assert.deepEqual(ghl, []);
    });
  } finally { server.close(); }
});

test("his form: a site with his forms passes every browser check", async (t) => {
  if (!needChrome(t)) return;
  const dir = fresh("test-forms-verify");
  const b = clientBuild(dir, { form: withForms({ quote: QUOTE, feedback: FEEDBACK }) });
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, path.join(b.fast, "site.json")], { cwd: dir });
  assert.equal(v.status, 0, v.stderr);
});
