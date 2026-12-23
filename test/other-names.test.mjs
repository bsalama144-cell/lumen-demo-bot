// 22 Dec 2026: 2 of the last 33 demos showed another company's truck in the about section, name and phone number readable:
// a mechanic's demo had another mechanic's van, a towing company's demo two other towing companies' trucks. Those photos
// are on the business's own Google page, and Claude could read the names; nothing told it that such a truck is not theirs.
// Claude now lists whose name is on each photo before it picks any, and the checks keep other companies' off the page.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { check, validate } from "../scripts/fastcheck.mjs";
import { SCHEMA, PROMPT } from "../scripts/fast-schema.mjs";
import { ROOT, SLUG, ANSWER, PROFILE, makeFixture, demoBuild, runNode } from "./helpers/fixture.mjs";

const OTHER = "another company", OWN = "this business", JOB = "customer or brand";
const lettered = (list, f = () => {}) => { const a = structuredClone(ANSWER); a.lettering = list; f(a); return a; };

test("a photo lettered with another company's name is taken out of every spot on the page", () => {
  const a = lettered([1, 2, 5, 7].map((photo) => ({ photo, reads: "QUICKLINE PLUMBING 937-555-0199", whose: OTHER })));
  const r = check(a, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.hero.photo, 0);
  assert.deepEqual(r.answer.services.items.map((it) => it.photo), [0, 3, 4]);
  assert.deepEqual(r.answer.work.tiles.map((t) => t.photo), [6]);
  assert.equal(r.answer.about.photo, 0);
  const second = check(lettered([{ photo: 6, reads: "QUICKLINE", whose: OTHER }], (x) => { x.about.photo2 = 6; x.about.alt2 = "A second van."; x.work.tiles = []; }), PROFILE, 8);
  assert.deepEqual([second.answer.about.photo, second.answer.about.photo2], [7, 0]);
});

test("their own van and a customer's truck on the job stay", () => {
  const a = lettered([{ photo: 7, reads: "Harborline Plumbing (937) 555-0142", whose: OWN }, { photo: 5, reads: "City Bakery", whose: JOB }]);
  const r = check(a, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.about.photo, 7);
  assert.deepEqual(r.answer.work.tiles.map((t) => t.photo), [5, 6]);
});

test("what a truck says is never taken for the site's own words", () => {
  // a phone number, a claim and a star rating would each stop the words if they were copy
  const r = check(lettered([{ photo: 7, reads: "HARBORLINE (937) 555-0142 LICENSED & INSURED 5-STAR", whose: OWN }]), PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.dropped, []);
});

test("an answer saved in a client's folder before this check existed still builds", () => {
  const { lettering, ...saved } = structuredClone(ANSWER);
  const r = check(saved, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.about.photo, 7);
  // Claude itself never gets to leave it out
  assert.ok(SCHEMA.required.includes("lettering"));
});

const DIR = path.join(ROOT, "work/other-names");
let built;
const build = async () => {
  if (!built) { fs.rmSync(DIR, { recursive: true, force: true }); await makeFixture(DIR); built = demoBuild(ROOT, DIR); }
  return built;
};

test("Claude is told the business's own phone number, to know their truck by it", async () => {
  // a towing company's trucks showed only the number large enough to read: without it they were taken for someone else's
  const brief = fs.readFileSync(path.join((await build()).fast, "brief.txt"), "utf8");
  assert.match(brief, /^Phone.*\(937\) 555-0142$/m);
});

test("the photo that stands in for a before and after hero is never another company's", async () => {
  const { fast } = await build();
  const heroOf = (name, lettering) => {
    const inputs = path.join(DIR, `${name}-fast`), out = path.join(DIR, name, SLUG);
    fs.cpSync(fast, inputs, { recursive: true });
    // the hero is a collage and the van (photo 7) is the one photo the page does not use yet
    const a = lettered(lettering, (x) => { x.collages = [1]; x.about.photo = 0; x.about.alt = ""; });
    fs.writeFileSync(path.join(inputs, "answer.json"), JSON.stringify(a));
    const r = runNode(path.join(ROOT, "scripts/fill.mjs"), [inputs, out, SLUG, path.join(DIR, name, "REPORT.md")], { cwd: DIR });
    assert.equal(r.status, 0, r.stderr);
    const van = fs.readFileSync(path.join(inputs, "images/owner-7.webp"));
    return fs.readdirSync(path.join(out, "images")).some((f) => van.equals(fs.readFileSync(path.join(out, "images", f))));
  };
  assert.equal(heroOf("own-van", [{ photo: 7, reads: "Harborline", whose: OWN }]), true, "their own van stands in");
  assert.equal(heroOf("other-van", [{ photo: 7, reads: "Quickline", whose: OTHER }]), false, "another company's van does not");
});

test("the build's report says which photos carry another company's name, and what they read", () => {
  const dir = path.join(ROOT, "work/other-names-report");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  for (let n = 1; n <= 8; n++) fs.writeFileSync(path.join(dir, "images", `owner-${n}.webp`), "");
  fs.writeFileSync(path.join(dir, "profile.json"), JSON.stringify(PROFILE));
  fs.writeFileSync(path.join(dir, "answer.json"), JSON.stringify(lettered([
    { photo: 7, reads: "QUICKLINE PLUMBING", whose: OTHER }, { photo: 5, reads: "City Bakery", whose: JOB }])));
  const r = runNode(path.join(ROOT, "scripts/fastcheck.mjs"), [dir], { cwd: ROOT });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(dir, "REPORT.md"), "utf8"), /another company's name on them: 7 \(QUICKLINE PLUMBING\)/);
});

test("Claude reads the names on the photos before it picks any, and is told whose truck counts as theirs", () => {
  assert.equal(Object.keys(SCHEMA.properties)[0], "lettering"); // the answer is written in this order
  assert.deepEqual(SCHEMA.properties.lettering.items.properties.whose.enum, [OWN, JOB, OTHER]);
  const line = (field) => PROMPT.split("\n").find((l) => l.startsWith(`- ${field}:`)) || "";
  assert.match(line("lettering"), /before you pick/);
  assert.match(line("lettering"), /never used/);
  assert.match(line("lettering"), /"this business": [^"]*phone number/);
  assert.match(line("lettering"), /"another company": [^"]*cannot make out/);
  assert.match(line("about"), /never one that carries another company's name/);
});

test("any photo on the contact sheet can be named: the two photo readers bring up to 30 each", () => {
  // numbers past 30 broke the answer's shape, so on a sheet of 31 or more Claude was asked again, about 20 seconds each time
  const a = lettered([{ photo: 60, reads: "Quickline", whose: OTHER }], (x) => {
    x.hero.photo = 31; x.services.items[0].photo = 32; x.work.tiles[0].photo = 33; x.about.photo = 34; x.about.photo2 = 35;
    x.logo_photo = 36; x.skip_photos = [37, 60]; x.collages = [38]; x.crooked = [39];
  });
  assert.deepEqual(validate(a, SCHEMA), []);
});
