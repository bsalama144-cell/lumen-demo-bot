// The 3 site pictures on the demo text (Baraa, 2026-12-19): the top with the request form, the services, then the
// reviews. GoHighLevel attaches them to the "here it is:" text, so each must be a JPEG small enough for 3 to fit
// in one picture text.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { pickShots, MAX } from "../scripts/pics.mjs";
import { ROOT, SLUG, makeFixture, demoBuild, runNode, needChrome } from "./helpers/fixture.mjs";

test("a full demo gives the top, the services and the reviews, in that order", () => {
  assert.deepEqual(pickShots(["top", "services", "work", "about", "reviews"]), ["top", "services", "reviews"]);
  assert.deepEqual(pickShots(["reviews", "about", "services", "top"]), ["top", "services", "reviews"]);
});

test("a dropped section is stood in for by the next one, never twice", () => {
  assert.deepEqual(pickShots(["top", "work", "about", "reviews"]), ["top", "work", "reviews"]);
  assert.deepEqual(pickShots(["top", "services", "work", "about"]), ["top", "services", "work"]);
  assert.deepEqual(pickShots(["top", "services", "about"]), ["top", "services", "about"]);
  assert.deepEqual(pickShots(["top", "about", "reviews"]), ["top", "about", "reviews"]);
});

test("a page short of sections gives fewer than 3, which stops the pictures", () => {
  assert.deepEqual(pickShots(["top", "services"]), ["top", "services"]);
  assert.deepEqual(pickShots(["services", "reviews"]), ["services", "reviews"]);
  assert.deepEqual(pickShots([]), []);
});

test("a built demo gives 3 JPEGs of the top, the services and the reviews, each small enough for one picture text", async (t) => {
  if (!needChrome(t)) return;
  const dir = path.join(ROOT, "work/test-pics");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir);
  const b = demoBuild(ROOT, dir);
  const out = path.join(dir, "pics");
  const r = runNode(path.join(ROOT, "scripts/pics.mjs"), [path.dirname(b.out), SLUG, out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1\.jpg from #top,[\s\S]*2\.jpg from #services,[\s\S]*3\.jpg from #reviews,[\s\S]*pics ok/);
  let total = 0;
  for (const n of [1, 2, 3]) {
    const f = path.join(out, `${n}.jpg`);
    const meta = await sharp(f).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 1200, 800], f);
    assert.ok(fs.statSync(f).size <= MAX, `${f} is ${fs.statSync(f).size} bytes`);
    total += fs.statSync(f).size;
  }
  // AT&T, the smallest, takes 0.6 MB per picture text (HighLevel help, MMS size table)
  assert.ok(total < 600 * 1024, `the 3 pictures are ${total} bytes together`);
});
