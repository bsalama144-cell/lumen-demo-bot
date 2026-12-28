// The build's step "Fetch the Google profile and photos", run as GitHub runs it: when the paid reader gives nothing, the
// build goes on with the facts the page visit took off the business's own Google page. On 2026-12-12 the paid reader's free
// credit was used up and a demo stopped right there; on 2026-12-28 a paying client's draft did too.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "./helpers/fixture.mjs";

function step(yml) {
  const lines = fs.readFileSync(path.join(ROOT, ".github/workflows", yml), "utf8").split("\n");
  const at = lines.findIndex((l) => l.trim() === "- name: Fetch the Google profile and photos");
  const from = lines.findIndex((l, i) => i > at && l.trim() === "run: |") + 1;
  return lines.slice(from, from + lines.slice(from).findIndex((l) => l.trim() && !l.startsWith("          "))).map((l) => l.slice(10)).join("\n");
}
const DEMO = step("build-demo.yml"), CLIENT = step("build-client.yml");

const PAGE = { title: "Harborline Plumbing & Drain", placeId: "ChIJfixture0000000000000000", phone: "(937) 555-0142", reviews: [{ name: "Maria Lopez", stars: 5, text: "Fixed it." }] };
// paid: the exit code of the paid reader's stand-in; page: what the page visit saved
function run(paid, page, STEP = DEMO) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-")), tmp = path.join(cwd, "tmp");
  for (const d of ["scripts", "work", "reason", "tmp"]) fs.mkdirSync(path.join(cwd, d));
  for (const f of ["gpage.mjs", "apify-credit.mjs"]) fs.copyFileSync(path.join(ROOT, "scripts", f), path.join(cwd, "scripts", f));
  fs.writeFileSync(path.join(cwd, "scripts/scrape.mjs"), paid
    ? 'console.error("FAIL: Apify: 403 Monthly usage hard limit exceeded"); process.exit(1);'
    : 'import fs from "node:fs"; fs.writeFileSync("work/profile.json", JSON.stringify({ title: "From the paid reader" })); console.log("profile saved");');
  if (page) fs.writeFileSync(path.join(cwd, "work/gprofile.json"), JSON.stringify(page));
  fs.writeFileSync(path.join(tmp, "gphotos.done"), "0\n");
  const r = spawnSync("bash", ["-e", "-c", STEP], { cwd, encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP: tmp, GOOGLE_LINK: "https://www.google.com/maps?cid=1" } });
  const read = (f) => (fs.existsSync(path.join(cwd, f)) ? fs.readFileSync(path.join(cwd, f), "utf8") : null);
  return { ...r, profile: JSON.parse(read("work/profile.json")), reason: read("reason/build.txt") };
}

test("the paid reader worked: its answer is used, and the log has one line on its credit", () => {
  const r = run(0, PAGE);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.profile.title, "From the paid reader");
  assert.equal(r.reason, null);
  assert.match(r.stdout, /^paid Google reader: /m);
  assert.doesNotMatch(r.stdout, /::warning/);
});

test("the paid reader gave nothing: the demo goes on with the page's facts", () => {
  const r = run(1, PAGE);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.profile.title, "Harborline Plumbing & Drain");
  assert.equal(r.reason, null, "a reason would stop the demo later on");
  assert.match(r.stdout, /::warning title=Google reader::/);
});

test("neither one gave anything: the demo stops, and the note says why for both", () => {
  const r = run(1, null);
  assert.notEqual(r.status, 0);
  assert.match(r.reason, /Monthly usage hard limit exceeded/);
  assert.match(r.reason, /no facts were read off the business's Google page/);
});

test("a paying client's draft goes on the same way, and stops only when neither reader gave anything", () => {
  assert.equal(run(0, PAGE, CLIENT).profile.title, "From the paid reader");
  const r = run(1, PAGE, CLIENT);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.profile.title, "Harborline Plumbing & Drain");
  assert.equal(r.reason, null, "a reason would stop the draft later on");
  const none = run(1, null, CLIENT);
  assert.notEqual(none.status, 0);
  assert.match(none.reason, /Monthly usage hard limit exceeded/);
  assert.match(none.reason, /no facts were read off the business's Google page/);
});
