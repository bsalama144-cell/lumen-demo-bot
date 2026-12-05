// His Site Phone: the number his site shows in place of his Google listing's. A client's Google listing often carries his
// cell; his site should show his GoHighLevel business number. Baraa puts that number in the Site Phone field on his Lumen
// contact; the Worker sends it as site_phone, client-form.mjs checks it into form.json, and checkClient puts it in the
// profile the site is filled from, so every phone on the page follows. Empty changes nothing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cleanForm, sitePhone } from "../scripts/client-form.mjs";
import { checkClient, draftNote, withSitePhone } from "../scripts/client-check.mjs";
import { ROOT, SLUG, PROFILE, FORM, clientBuild, clientAnswer, runNode, needChrome } from "./helpers/fixture.mjs";

const fresh = (name) => { const d = path.join(ROOT, "work", name); fs.rmSync(d, { recursive: true, force: true }); return d; };
const SENTENCE = /the Site Phone on his contact is not a 10 digit US phone number/;
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(html|js|css|json|xml|txt)$/.test(f));

test("sitePhone reads a US number in any common shape and gives it as +1 and ten digits", () => {
  for (const ok of ["(937) 555-0199", "937-555-0199", "937.555.0199", "9375550199", "+1 937 555 0199", "+19375550199", "1-937-555-0199", " (937) 555-0199 "]) {
    assert.equal(sitePhone(ok), "+19375550199", ok);
  }
  assert.equal(sitePhone(""), "");
  assert.equal(sitePhone("   "), "");
  assert.equal(sitePhone(undefined), "");
});

test("sitePhone stops the build in one sentence on anything that is not a US number", () => {
  for (const bad of ["555-0199", "937555019", "93755501990", "(037) 555-0199", "(937) 155-0199", "+44 20 7946 0958", "call me", "937-555-0199 or 937-555-0142"]) {
    assert.throws(() => sitePhone(bad), SENTENCE, bad);
    assert.throws(() => cleanForm({ ...FORM, site_phone: bad }), SENTENCE, bad);
  }
});

test("cleanForm keeps a Site Phone as +1 and ten digits, leaves it out when empty, and cleans twice the same", () => {
  assert.equal("site_phone" in cleanForm(FORM), false);
  assert.equal("site_phone" in cleanForm({ ...FORM, site_phone: "" }), false);
  const clean = cleanForm({ ...FORM, site_phone: "(937) 555-0199" });
  assert.equal(clean.site_phone, "+19375550199");
  // prep cleans the saved form a second time
  assert.deepEqual(cleanForm(clean), clean);
});

test("his Site Phone reaches form.json from the Worker's dispatch and from a run by hand", () => {
  const dir = fresh("test-site-phone-event");
  fs.mkdirSync(dir, { recursive: true });
  const write = (event) => {
    fs.writeFileSync(path.join(dir, "event.json"), JSON.stringify(event));
    fs.rmSync(path.join(dir, "form.json"), { force: true });
    const r = runNode(path.join(ROOT, "scripts/client-form.mjs"), ["write", path.join(dir, "form.json")], { env: { GITHUB_EVENT_PATH: path.join(dir, "event.json") } });
    return { ...r, form: r.status === 0 ? JSON.parse(fs.readFileSync(path.join(dir, "form.json"), "utf8")) : null };
  };
  assert.equal(write({ client_payload: { form: FORM, photos: [], site_phone: "(937) 555-0199" } }).form.site_phone, "+19375550199");
  assert.equal(write({ inputs: { form_json: JSON.stringify(FORM), photos_json: "[]", site_phone: "937-555-0199" } }).form.site_phone, "+19375550199");
  assert.equal("site_phone" in write({ client_payload: { form: FORM, photos: [], site_phone: "" } }).form, false);
  assert.equal("site_phone" in write({ client_payload: { form: FORM, photos: [] } }).form, false);
  const bad = write({ client_payload: { form: FORM, photos: [], site_phone: "555-0199" } });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, SENTENCE);
});

test("withSitePhone puts his number in a copy of the listing and leaves the listing alone", () => {
  const before = structuredClone(PROFILE);
  const p = withSitePhone(PROFILE, "+19375550199");
  assert.equal(p.phone, "(937) 555-0199");
  assert.equal(p.phoneUnformatted, "+19375550199");
  assert.deepEqual(PROFILE, before);
  assert.deepEqual(withSitePhone(PROFILE, ""), PROFILE);
  assert.deepEqual(withSitePhone(PROFILE, undefined), PROFILE);
  assert.throws(() => withSitePhone(PROFILE, "555-0199"), SENTENCE);
});

test("checkClient fills from his Site Phone when he has one, and from the listing when he has none", () => {
  const withIt = checkClient(clientAnswer(), PROFILE, cleanForm({ ...FORM, site_phone: "(937) 555-0199" }), 11);
  assert.equal(withIt.ok, true, withIt.errors.join("; "));
  assert.equal(withIt.profile.phoneUnformatted, "+19375550199");
  const without = checkClient(clientAnswer(), PROFILE, cleanForm(FORM), 11);
  assert.equal(without.profile.phoneUnformatted, "+19375550142");
  // a listing with no phone at all still builds when his Site Phone is there
  const noPhone = { ...PROFILE, phone: "", phoneUnformatted: "" };
  assert.equal(checkClient(clientAnswer(), noPhone, cleanForm({ ...FORM, site_phone: "9375550199" }), 11).profile.phoneUnformatted, "+19375550199");
});

test("the draft note says which number the site shows and where it came from", () => {
  const base = { hoursFrom: "google", hoursLines: [], areas: [], emergency: false, domain: "", webAnswer: "", ownSent: 0, ownUsed: 0, forms: {}, flags: [] };
  assert.match(draftNote({ ...base, phoneDisplay: "(937) 555-0199", phoneFrom: "site" }), /^Phone on the site: \(937\) 555-0199, his Site Phone$/m);
  assert.match(draftNote({ ...base, phoneDisplay: "(937) 555-0142", phoneFrom: "google" }),
    /^Phone on the site: \(937\) 555-0142, from his Google listing\. No Site Phone on his contact: if that is his cell, put his business number in Site Phone and tag build-client\.$/m);
});

test("a client build with a Site Phone shows only that number: links, words, page data and checks", async (t) => {
  const dir = fresh("test-site-phone");
  const b = clientBuild(dir, { form: { ...FORM, site_phone: "(937) 555-0199" } });
  assert.equal(b.site.phoneTel, "+19375550199");
  const home = fs.readFileSync(path.join(b.out, "index.html"), "utf8");
  const tels = [...home.matchAll(/href="(tel:[^"]*)"/g)].map((m) => m[1]);
  assert.ok(tels.length > 3, "the home page has its call links");
  assert.deepEqual([...new Set(tels)], ["tel:+19375550199"]);
  assert.match(home, /\(937\) 555-0199/);
  assert.match(home, /"telephone":\s*"\+1-937-555-0199"/);
  for (const f of filesIn(b.out)) assert.doesNotMatch(fs.readFileSync(path.join(b.out, f), "utf8"), /555[\s.)-]*0142|5550142/, f);
  assert.match(b.note, /^Phone on the site: \(937\) 555-0199, his Site Phone$/m);
  const env = needChrome(t) ? {} : { SKIP_BROWSER: "1" };
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, path.join(b.fast, "site.json")], { cwd: dir, env });
  assert.equal(v.status, 0, v.stderr);
});

test("a client build with no Site Phone is as before: the listing's number, and the note says so", () => {
  const b = clientBuild(fresh("test-site-phone-none"));
  assert.equal(b.site.phoneTel, "+19375550142");
  assert.match(b.note, /^Phone on the site: \(937\) 555-0142, from his Google listing\./m);
});
