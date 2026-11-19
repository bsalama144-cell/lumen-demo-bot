import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteProblems } from "../scripts/client-checks.mjs";
import { cleanForm, formIds } from "../scripts/client-form.mjs";
import { BY_HAND } from "../scripts/client-config.mjs";
import { validate } from "../scripts/fastcheck.mjs";
import { CLIENT_SCHEMA, CLIENT_PROMPT } from "../scripts/client-schema.mjs";
import { checkClient } from "../scripts/client-check.mjs";
import { ROOT, SLUG, ANSWER, PROFILE, FORM, clientBuild, clientAnswer, runNode, needChrome } from "./helpers/fixture.mjs";

const fresh = (name) => { const d = path.join(ROOT, "work", name); fs.rmSync(d, { recursive: true, force: true }); return d; };
const read = (b, f) => fs.readFileSync(path.join(b.out, f), "utf8");
const form = cleanForm(FORM);

// point 1: what Claude may write for a service page, and how the checks treat it
test("the four service page fields are optional and limited", () => {
  const a = clientAnswer();
  assert.deepEqual(validate(a, CLIENT_SCHEMA), []);
  Object.assign(a.services.items[0], { page_points: ["Repair or replace"], page_faq: [{ q: "Can you fix an old heater?", a: "Often, yes. We check it first." }],
    page_reviews: [1], alt: "A new water heater against a green wall." });
  assert.deepEqual(validate(a, CLIENT_SCHEMA), []);
  const over = (key, v) => { const b = structuredClone(a); b.services.items[0][key] = v; return validate(b, CLIENT_SCHEMA).join(" "); };
  assert.match(over("page_points", Array(7).fill("Repair or replace")), /page_points: more than 6 items/);
  assert.match(over("page_faq", Array(4).fill({ q: "Can you fix it?", a: "Often, yes." })), /page_faq: more than 3 items/);
  assert.match(over("page_reviews", [1, 2, 3, 4]), /page_reviews: more than 3 items/);
});

test("the prompt holds the three rules for service pages", () => {
  assert.match(CLIENT_PROMPT, /only from his answers, his Google profile and his reviews/);
  assert.match(CLIENT_PROMPT, /a review number goes on at most 2 service pages/i);
  assert.match(CLIENT_PROMPT, /never repeat a sentence across service pages/i);
});

test("a bad optional line is dropped alone and the service stays", () => {
  const a = clientAnswer();
  Object.assign(a.services.items[0], {
    page_points: ["Repair or replace", "Free estimates on every job"],
    page_faq: [{ q: "Can you fix an old heater?", a: "Often, yes. We check it first." }, { q: "Do you charge to look?", a: "No, we give free estimates." }],
    alt: "Free estimates on a new heater.",
  });
  const r = checkClient(a, PROFILE, form, 11);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.services.items.length, 3);
  const it = r.answer.services.items[0];
  assert.deepEqual(it.page_points, ["Repair or replace"]);
  assert.deepEqual(it.page_faq.map((f) => f.q), ["Can you fix an old heater?"]);
  assert.equal(it.alt, "");
  const said = r.dropped.join(" | ");
  assert.match(said, /page_points\[1\] dropped/);
  assert.match(said, /page_faq\[1\] dropped/);
  assert.match(said, /services\.items\[0\]\.alt dropped/);
});

test("a number the client did not give fails the build from a service page line", () => {
  const a = clientAnswer();
  a.services.items[0].page_points = ["20 years in business"];
  const r = checkClient(a, PROFILE, form, 11);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /years in business: the number 20 is not in his form or listing/);
});

test("a service page review follows the review rules", () => {
  const profile = structuredClone(PROFILE);
  profile.reviews[1].text = "They cleared the drain \u2014 and cleaned up after.";
  const a = clientAnswer();
  a.services.items[0].page_reviews = [1, 2, 30];
  a.services.items[1].page_reviews = [3, 3];
  const r = checkClient(a, profile, form, 11);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.answer.services.items[0].page_reviews, [1]);
  assert.deepEqual(r.answer.services.items[1].page_reviews, [3]);
  const said = r.dropped.join(" | ");
  assert.match(said, /R2 on the Water heater repair page: em or en dash/);
  assert.match(said, /R30 on the Water heater repair page: no such review/);
});

// point 9: his two form ids, from his contact to the build. Made up, in the shape GoHighLevel gives them
const QUOTE = "QuoteFormFixture0001", FEEDBACK = "FeedbackFixture00002";
const SENTENCE = (label) => new RegExp(`the ${label} on his contact is not a GoHighLevel form id \\(20 letters and digits\\)`);

test("his form ids: a good id is kept, and an empty one leaves the site's own form alone", () => {
  assert.deepEqual(formIds({ quote: ` ${QUOTE} `, feedback: "" }), { quote: QUOTE, feedback: "" });
  assert.deepEqual(formIds(undefined), { quote: "", feedback: "" });
  assert.equal("ghl_forms" in cleanForm(FORM), false);
  assert.equal("ghl_forms" in cleanForm({ ...FORM, ghl_forms: { quote: "", feedback: "" } }), false);
  const clean = cleanForm({ ...FORM, ghl_forms: { quote: QUOTE, feedback: FEEDBACK } });
  assert.deepEqual(clean.ghl_forms, { quote: QUOTE, feedback: FEEDBACK });
  // prep cleans the saved form a second time
  assert.deepEqual(cleanForm(clean), clean);
});

test("his form ids: anything but a form id stops the build with one plain sentence", () => {
  for (const bad of [`https://api.leadconnectorhq.com/widget/form/${QUOTE}`, "Quote request", QUOTE.slice(1), `${QUOTE}1`, `<iframe src="${QUOTE}">`]) {
    assert.throws(() => formIds({ quote: bad }), SENTENCE("Quote Form ID"), bad);
    assert.throws(() => formIds({ feedback: bad }), SENTENCE("Feedback Form ID"), bad);
    assert.throws(() => cleanForm({ ...FORM, ghl_forms: { quote: bad } }), SENTENCE("Quote Form ID"), bad);
  }
});

test("his form ids: they reach form.json from the Worker's dispatch and from a run by hand", () => {
  const dir = fresh("test-forms-event");
  fs.mkdirSync(dir, { recursive: true });
  const write = (event) => {
    fs.writeFileSync(path.join(dir, "event.json"), JSON.stringify(event));
    fs.rmSync(path.join(dir, "form.json"), { force: true });
    const r = runNode(path.join(ROOT, "scripts/client-form.mjs"), ["write", path.join(dir, "form.json")], { env: { GITHUB_EVENT_PATH: path.join(dir, "event.json") } });
    return { ...r, form: r.status === 0 ? JSON.parse(fs.readFileSync(path.join(dir, "form.json"), "utf8")) : null };
  };
  const ids = { quote: QUOTE, feedback: FEEDBACK };
  assert.deepEqual(write({ client_payload: { form: FORM, photos: [], ghl_forms: ids } }).form.ghl_forms, ids);
  assert.deepEqual(write({ inputs: { form_json: JSON.stringify({ ...FORM, ghl_forms: ids }), photos_json: "[]" } }).form.ghl_forms, ids);
  assert.equal("ghl_forms" in write({ client_payload: { form: FORM, photos: [], ghl_forms: { quote: "", feedback: "" } } }).form, false);
  const bad = write({ client_payload: { form: FORM, photos: [], ghl_forms: { quote: "not a form id", feedback: "" } } });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, SENTENCE("Quote Form ID"));
});

test("the by-hand list claims his forms only when his contact had no id for them", () => {
  assert.match(BY_HAND, /^Still by hand: his GoHighLevel quote form if his contact had no Quote Form ID, his line in lumen-mail for the private feedback form if his contact had no Feedback Form ID, /);
});

test("dry run: a client folder is built with no network and no Claude, and passes every check", async (t) => {
  const dir = fresh("test-client");
  const b = clientBuild(dir);
  const home = read(b, "index.html"), js = read(b, "scripts/app.js");
  assert.match(home, /<link rel="canonical" href="https:\/\/harborline-plumbing\.example\/">/);
  assert.match(home, /7 AM to 6 PM/);
  assert.doesNotMatch(home, /8 AM to 5 PM/);
  assert.match(home, /Dayton, Kettering and Beavercreek/);
  assert.match(home, /Emergency calls taken after hours\./);
  assert.equal(home.match(/LUMEN-MARKER quote-form:/g).length, 2);
  assert.match(home, /LUMEN-MARKER feedback-form: posts to lumen-mail as site harborlineplumbingdrain\./);
  assert.match(home, /LUMEN-MARKER review-link: built from his Google place id/);
  assert.match(home, /15 years/);
  assert.doesNotMatch(home + js, /demo\.lumennyc\.studio|lumen-demo-feedback|web3forms|37 reviews|aggregateRating|ratingValue|reviewCount/i);
  assert.match(js, /var FEEDBACK_URL = 'https:\/\/lumen-mail\.bsalama144\.workers\.dev\/send';/);
  assert.match(js, /site: "harborlineplumbingdrain", kind: 'feedback', hp: '', ms: Math\.round\(performance\.now\(\)\)/);
  assert.match(read(b, "review/index.html"), /noindex/);
  assert.deepEqual(b.site, { slug: SLUG, name: "Harborline Plumbing & Drain", city: "Dayton", state: "OH", phoneTel: "+19375550142", domain: "harborline-plumbing.example", pages: b.site.pages });
  assert.match(b.note, /Hours on the site \(from his form\): Mon to Fri: 7 AM to 6 PM; Sat: 8 AM to 12 PM; Sun: Closed/);
  assert.match(b.note, /His own photos: 3 sent, \d on the site/);
  const siteJson = path.join(b.fast, "site.json");
  const env = needChrome(t) ? {} : { SKIP_BROWSER: "1" };
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, siteJson], { cwd: dir, env });
  assert.equal(v.status, 0, v.stderr);
  assert.equal(fs.existsSync(path.join(b.out, "404")), false, "the folder lent to the 404 page checks is gone");
});

// points 7 and 8: the pages the bot makes, and the 404 page
const pagesIn = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => String(f).split(path.sep).join("/")).filter((f) => f.endsWith(".html")).sort();

test("a client site has a 404 page marked noindex, with a way home", () => {
  const b = clientBuild(fresh("test-404"));
  const page = read(b, "404.html");
  assert.match(page, /<meta name="robots" content="noindex">/);
  assert.match(page, /<title>Page not found \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.match(page, /<h1>That page is not here<\/h1>/);
  assert.match(page, /<div class="footer-actions">\s*<a class="btn btn--accent" href="\.\/">Go to the home page<\/a>/);
  assert.match(page, /class="btn btn--ghost" href="tel:\+19375550142"/);
  assert.doesNotMatch(page, /rel="canonical"|class="skip-link"|hero__actions/);
  assert.doesNotMatch(read(b, "sitemap.xml"), /404/);
  // point 7: the home page, the review page, the 404 page and one page per service, and nothing for an area
  assert.deepEqual(pagesIn(b.out), ["404.html", "drain-cleaning/index.html", "index.html", "leak-repair/index.html", "review/index.html", "water-heater-repair/index.html"]);
  assert.match(read(b, "index.html"), /Dayton, Kettering and Beavercreek/);
});

test("noindex belongs on the review page and the 404 page only", () => {
  const b = clientBuild(fresh("test-noindex"));
  assert.deepEqual(siteProblems(b.out, b.site), []);
  const after = (file, edit) => {
    const f = path.join(b.out, file), html = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, edit(html));
    const p = siteProblems(b.out, b.site).join(" | ");
    fs.writeFileSync(f, html);
    return p;
  };
  const tag = '<meta name="robots" content="noindex">';
  assert.match(after("drain-cleaning/index.html", (h) => h.replace("<head>", `<head>${tag}`)), /drain-cleaning\/index\.html is marked noindex/);
  assert.match(after("index.html", (h) => h.replace("<head>", '<head><meta content="noindex, nofollow" name="robots">')), /index\.html is marked noindex/);
  // the word in a comment is not the tag: the review page's own comment says noindex
  assert.equal(after("drain-cleaning/index.html", (h) => h.replace("</body>", "<!-- noindex --></body>")), "");
  assert.match(read(b, "review/index.html"), /<!--[^>]*noindex[^>]*-->/);
  assert.match(after("review/index.html", (h) => h.replace(tag, "")), /review\/index\.html is not marked noindex/);
  assert.match(after("404.html", (h) => h.replace(tag, "")), /404\.html is not marked noindex/);
  fs.rmSync(path.join(b.out, "404.html"));
  assert.match(siteProblems(b.out, b.site).join(" | "), /404\.html is missing/);
});

test("the 404 page finds its files at a deep address, live and on the draft", async (t) => {
  if (!needChrome(t)) return;
  const { chromium } = await import("playwright");
  const { serve } = await import("../scripts/lib.mjs");
  const b = clientBuild(fresh("test-404-deep"));
  fs.mkdirSync(path.join(b.out, "old/page"), { recursive: true });
  fs.copyFileSync(path.join(b.out, "404.html"), path.join(b.out, "old/page/index.html"));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const [root, at, home] of [[path.dirname(b.out), `/${SLUG}/old/page/`, `/${SLUG}/`], [b.out, "/old/page/", "/"]]) {
      const server = await serve(root);
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}${at}`, { waitUntil: "load" });
      const seen = await page.evaluate(() => ({
        sheets: [...document.styleSheets].filter((s) => s.cssRules.length).length,
        pictures: [...document.images].every((i) => i.complete && i.naturalWidth > 0),
        button: getComputedStyle(document.querySelector(".footer-actions .btn--accent")).backgroundColor,
        home: new URL(document.querySelector(".footer-actions .btn--accent").href).pathname,
      }));
      assert.equal(seen.sheets, 2, at);
      assert.equal(seen.pictures, true, at);
      assert.notEqual(seen.button, "rgba(0, 0, 0, 0)", at);
      assert.equal(seen.home, home, at);
      await page.close();
      server.close();
    }
  } finally { await browser.close(); }
});

test("the 404 page goes through the phone check, and the check leaves nothing behind", async (t) => {
  if (!needChrome(t)) return;
  const dir = fresh("test-404-phone");
  const b = clientBuild(dir);
  const f = path.join(b.out, "404.html");
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/<div class="mobile-bar">[\s\S]*?<\/div>/, ""));
  // with no service pages listed the run reaches the 404 page sooner
  const siteFile = path.join(dir, "site-no-pages.json");
  fs.writeFileSync(siteFile, JSON.stringify({ ...b.site, pages: [] }));
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, siteFile], { cwd: dir });
  assert.notEqual(v.status, 0);
  assert.match(v.stderr, /BARS the call bar is missing/);
  assert.equal(fs.existsSync(path.join(b.out, "404")), false);
});

test("a blank form gives a Google-only client site that still passes the folder checks", async () => {
  const a = clientAnswer();
  a.client = { hours: [], areas: [], emergency: false };
  a.about.paragraphs[0] = ANSWER.about.paragraphs[0];
  const b = clientBuild(fresh("test-client-blank"), { form: cleanForm({}), answer: a });
  const home = read(b, "index.html");
  assert.match(home, /8 AM to 5 PM/);
  assert.doesNotMatch(home, /rel="canonical"|og:url|Emergency calls taken/);
  assert.equal(b.site.domain, "");
  assert.match(b.note, /from Google/);
  assert.deepEqual(siteProblems(b.out, b.site), []);
});

test("the folder checks catch what must never ship", async () => {
  const b = clientBuild(fresh("test-client-bad"));
  const f = path.join(b.out, "index.html");
  const html = fs.readFileSync(f, "utf8");
  const bad = (edit) => { fs.writeFileSync(f, edit(html)); const p = siteProblems(b.out, b.site); fs.writeFileSync(f, html); return p.join(" | "); };
  assert.match(bad((h) => h.replace(/tel:\+19375550142/, "tel:+19375550199")), /index\.html has a phone link that is not his number/);
  assert.match(bad((h) => h.replace("<head>", '<head><meta name="robots" content="noindex">')), /index\.html is marked noindex/);
  assert.match(bad((h) => h.replace("</body>", "<p>Rated 4.9 stars from 37 reviews</p></body>")), /shows a review count or a star rating/);
  assert.match(bad((h) => h.replace("</body>", '<a href="missing-page/">x</a></body>')), /missing-page/);
  assert.match(bad((h) => h.replace("</body>", "<!-- api.web3forms.com --></body>")), /web3forms/i);
  fs.writeFileSync(path.join(b.out, "robots.txt"), "User-agent: *");
  assert.match(siteProblems(b.out, b.site).join(" | "), /robots\.txt must not ship/);
});

// one client build, then fill run again on a changed copy of its fast folder
test("fill in client mode: no AI or stock pictures, and the after-hours line only beside real hours", async () => {
  const dir = fresh("test-client-refill");
  const b = clientBuild(dir);
  const keep = path.join(dir, "work/fast-original");
  fs.cpSync(b.fast, keep, { recursive: true });
  const refill = (edit) => {
    fs.rmSync(b.fast, { recursive: true, force: true });
    fs.cpSync(keep, b.fast, { recursive: true });
    edit();
    const out = path.join(dir, "out-refill", SLUG);
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
    const r = runNode(path.join(ROOT, "scripts/fill.mjs"), ["work/fast", `out-refill/${SLUG}`, SLUG], { cwd: dir, env: { CLIENT_MODE: "1" } });
    const home = fs.existsSync(path.join(out, "index.html")) ? fs.readFileSync(path.join(out, "index.html"), "utf8") : "";
    const note = fs.existsSync(path.join(b.fast, "note.txt")) ? fs.readFileSync(path.join(b.fast, "note.txt"), "utf8") : "";
    return { ...r, home, note };
  };
  const json = (f, change) => { const file = path.join(b.fast, f); const v = JSON.parse(fs.readFileSync(file, "utf8")); change(v); fs.writeFileSync(file, JSON.stringify(v)); };

  // a stray ai/ folder stops the build before anything is written
  const ai = refill(() => { fs.mkdirSync(path.join(b.fast, "ai")); fs.copyFileSync(path.join(b.fast, "images/owner-1.webp"), path.join(b.fast, "ai/hero.webp")); });
  assert.equal(ai.status, 1);
  assert.match(ai.stderr, /^FAIL: the fast folder holds AI or stock pictures \(ai\/\), and a client site may carry neither$/m);
  assert.ok(!fs.existsSync(path.join(dir, "out-refill", SLUG)));

  // a listing open 24 hours: no after-hours line, though his form says he takes such calls
  const allDay = refill(() => {
    json("answer.json", (a) => { a.client.hours = []; });
    json("profile.json", (p) => { p.openingHours = p.openingHours.map((h) => ({ day: h.day, hours: "Open 24 hours" })); });
  });
  assert.equal(allDay.status, 0, allDay.stderr);
  assert.match(allDay.home, /open 24 hours/i);
  assert.doesNotMatch(allDay.home, /Emergency calls taken after hours/);
  assert.match(allDay.note, /After-hours line: not shown/);

  // no hours anywhere: the line is left out with a todo that reaches the note
  const none = refill(() => {
    json("answer.json", (a) => { a.client.hours = []; });
    json("profile.json", (p) => { p.openingHours = []; });
  });
  assert.equal(none.status, 0, none.stderr);
  assert.doesNotMatch(none.home, /Emergency calls taken after hours/);
  assert.match(none.home, /TODO: his form says he takes after-hours calls, but there are no hours to show/);
  assert.match(none.note, /Flags: .*his form says he takes after-hours calls, but there are no hours to show/);
});

// points 1 to 8 again, for a client with both form ids and a client with neither: his forms must not cost the site standard
const ldTypes = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])["@type"]);
for (const [who, ids] of [["both form ids", { quote: QUOTE, feedback: FEEDBACK }], ["neither form id", null]]) {
  test(`the site standard holds for a client with ${who}`, () => {
    const a = clientAnswer();
    Object.assign(a.services.items[0], {
      page_points: ["Repair or replace the heater", "Haul the old tank away"],
      page_faq: [{ q: "Can an old heater be repaired?", a: "Often it can. We check it first and tell you what it needs." }],
      page_reviews: [1, 5],
      alt: "A new water heater against a green wall.",
    });
    const b = clientBuild(fresh(`test-standard-${ids ? "both" : "neither"}`), { answer: a, form: cleanForm({ ...FORM, ...(ids ? { ghl_forms: ids } : {}) }) });
    const home = read(b, "index.html"), page = read(b, "water-heater-repair/index.html");
    // points 1 and 2: the page shows what was written for it
    assert.match(page, /<ul class="ticks"><li>Repair or replace the heater<\/li><li>Haul the old tank away<\/li><\/ul>/);
    assert.match(page, /<details class="faq"><summary>Can an old heater be repaired\?<\/summary>/);
    assert.match(page, /<blockquote class="review reveal s\d+"/);
    assert.match(page, /<p>Also see <a href="\.\.\/leak-repair\/">Leak repair<\/a> and <a href="\.\.\/drain-cleaning\/">Drain cleaning<\/a>\.<\/p>/);
    assert.match(page, /<img class="hero__media" src="[^"]+" alt="A new water heater against a green wall\."/);
    // point 3: schema, with no FAQ, review or rating in it
    assert.deepEqual(ldTypes(page), ["Service", "BreadcrumbList"]);
    assert.deepEqual(ldTypes(home), ["Plumber", "WebSite"]);
    assert.doesNotMatch(home + page, /FAQPage|AggregateRating|"@type": "Review"/);
    // point 4: head tags
    for (const tag of [/property="og:description"/, /property="og:image"/, /property="og:site_name"/, /name="twitter:card"/]) assert.match(page, tag);
    assert.match(home, /property="og:site_name"/);
    assert.doesNotMatch(home + page, /name="keywords"/);
    // point 5: the sitemap
    const map = read(b, "sitemap.xml");
    assert.equal(map.match(/<url>/g).length, 4);
    assert.equal(map.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g).length, 4);
    // point 7: no page for an area
    assert.deepEqual(pagesIn(b.out), ["404.html", "drain-cleaning/index.html", "index.html", "leak-repair/index.html", "review/index.html", "water-heater-repair/index.html"]);
    // point 8: noindex on the review page and the 404 page only
    const noindex = pagesIn(b.out).filter((f) => /<meta name="robots" content="noindex">/.test(read(b, f)));
    assert.deepEqual(noindex, ["404.html", "review/index.html"]);
    // point 6: every folder check passes
    assert.deepEqual(siteProblems(b.out, b.site), []);
  });
}
