import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanForm, domainOf, numbersIn, pageSlugs } from "../scripts/client-form.mjs";
import { ROOT, runNode } from "./helpers/fixture.mjs";

test("domainOf keeps a plain domain and nothing else", () => {
  assert.equal(domainOf("HTTPS://WWW.Site.com/"), "site.com");
  assert.equal(domainOf("https://www.Harborline-Plumbing.example/"), "harborline-plumbing.example");
  assert.equal(domainOf("joes plumbing dot com"), "");
  assert.equal(domainOf("I want joesplumbing"), "");
  assert.equal(domainOf("site.com/contact"), "");
  assert.equal(domainOf(""), "");
});
test("numbersIn reads digits and number words", () => {
  assert.deepEqual([...numbersIn("Mon-Fri 07:30 to six, noon Sat")].sort(), ["12", "30", "6", "7"]);
});
test("cleanForm fills gaps, trims, and stops on a very long answer", () => {
  const f = cleanForm({ hours_areas: "  9 to 5 ", photos: ["https://a/b.jpg", "ftp://x", 7] });
  assert.deepEqual(f, { hours_areas: "9 to 5", locations: "", services: "", web_address: "", anything_else: "", photos: ["https://a/b.jpg"] });
  assert.throws(() => cleanForm({ services: "x".repeat(6001) }), /his services answer is longer than 6,000 characters/);
  assert.deepEqual(cleanForm(null).photos, []);
});
test("pageSlugs are url safe, unique and never a reserved folder", () => {
  assert.deepEqual(pageSlugs(["AC repair", "A/C Repair", "Review", "Tile & stone"]), ["ac-repair", "a-c-repair", "review-2", "tile-and-stone"]);
  assert.deepEqual(pageSlugs(["Leak repair", "Leak repair"]), ["leak-repair", "leak-repair-2"]);
});


// The form and photo links come from the event file, never from env, so nothing from a contact is in a step's env.
function writeFromEvent(event, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "event-"));
  fs.writeFileSync(path.join(dir, "event.json"), JSON.stringify(event));
  const r = runNode(path.join(ROOT, "scripts", "client-form.mjs"), ["write", path.join(dir, "form.json")],
    { env: { GITHUB_EVENT_PATH: path.join(dir, "event.json"), FORM_JSON: undefined, PHOTOS_JSON: undefined, ...env } });
  return { ...r, form: r.status === 0 ? JSON.parse(fs.readFileSync(path.join(dir, "form.json"), "utf8")) : null };
}
const PHOTO = "https://services.leadconnectorhq.com/documents/download/doc1";

test("client-form write reads a Worker run's form and photos from the event file", () => {
  const r = writeFromEvent({ client_payload: { contact_id: "abcDEF123456", form: { services: "Leak repair" }, photos: [PHOTO] } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.form.services, "Leak repair");
  assert.deepEqual(r.form.photos, [PHOTO]);
});
test("client-form write reads a manual run's inputs from the event file, and env values are ignored", () => {
  const r = writeFromEvent({ inputs: { contact_id: "abcDEF123456", form_json: JSON.stringify({ services: "Drain cleaning" }), photos_json: JSON.stringify([PHOTO]) } },
    { FORM_JSON: JSON.stringify({ services: "FROM-ENV" }), PHOTOS_JSON: "[]" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.form.services, "Drain cleaning");
  assert.deepEqual(r.form.photos, [PHOTO]);
  const blank = writeFromEvent({ inputs: { contact_id: "abcDEF123456" } });
  assert.equal(blank.status, 0, blank.stderr);
  assert.deepEqual(blank.form.photos, []);
});
test("client-form write fails in one sentence when the event file has no form", () => {
  assert.match(writeFromEvent({ client_payload: { contact_id: "abcDEF123456" } }).stderr, /^FAIL: the form answers did not arrive as JSON$/m);
  assert.match(writeFromEvent({ inputs: { form_json: "not json" } }).stderr, /^FAIL: the form answers did not arrive as JSON$/m);
  const none = runNode(path.join(ROOT, "scripts", "client-form.mjs"), ["write", path.join(os.tmpdir(), "x.json")], { env: { GITHUB_EVENT_PATH: undefined } });
  assert.equal(none.status, 1);
});
