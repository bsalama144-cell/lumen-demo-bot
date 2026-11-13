import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteProblems } from "../scripts/client-checks.mjs";
import { cleanForm } from "../scripts/client-form.mjs";
import { ROOT, SLUG, ANSWER, clientBuild, clientAnswer, runNode, needChrome } from "./helpers/fixture.mjs";

const fresh = (name) => { const d = path.join(ROOT, "work", name); fs.rmSync(d, { recursive: true, force: true }); return d; };
const read = (b, f) => fs.readFileSync(path.join(b.out, f), "utf8");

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
