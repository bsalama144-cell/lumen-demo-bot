// A drawn logo that is taller than wide is 41 to 43px wide in the header, under the 44px a thumb needs, and the phone
// check stopped two demos for it (December 2026). The link around it is now never narrower than 44px.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ROOT, SLUG, makeFixture, demoBuild, runNode, needChrome } from "./helpers/fixture.mjs";

const DIR = path.join(ROOT, "work/narrow-logo");

test("a narrow drawn logo in the header is still 44px wide to tap", async (t) => {
  if (!needChrome(t)) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  await makeFixture(DIR);
  const { fast } = demoBuild(ROOT, DIR);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420"><rect x="20" y="20" width="260" height="380" rx="40" fill="#1d4f91"/></svg>';
  await sharp(Buffer.from(svg)).webp().toFile(path.join(fast, "logo.webp"));
  fs.writeFileSync(path.join(fast, "logo.json"), JSON.stringify({ art: true, w: 300, h: 420 }));
  const parent = path.join(DIR, "narrow");
  const r = runNode(path.join(ROOT, "scripts/fill.mjs"), [fast, path.join(parent, SLUG), SLUG, path.join(parent, "REPORT.md")], { cwd: DIR });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(parent, SLUG, "index.html"), "utf8"), /class="brand__logo is-art"/);
  const check = runNode(path.join(ROOT, "scripts/check-phone.mjs"), [parent, SLUG], { cwd: ROOT, env: { ALL: "1" } });
  assert.doesNotMatch(check.stdout + check.stderr, /TAP target/);
});
