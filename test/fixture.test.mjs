import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { check } from "../scripts/fastcheck.mjs";
import { ROOT, SLUG, PROFILE, ANSWER, makeFixture, demoBuild, runNode, needChrome } from "./helpers/fixture.mjs";

test("the fixture answer passes today's checks untouched", () => {
  const r = check(ANSWER, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.reviews.picks.length, 4);
});

test("the fixture builds as a demo and passes the three browser checks", async (t) => {
  const dir = path.join(ROOT, "work/test-fixture");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir);
  const b = demoBuild(ROOT, dir);
  assert.equal(JSON.parse(fs.readFileSync(path.join(b.fast, "photos.json"), "utf8")).length, 8);
  assert.ok(fs.existsSync(path.join(b.out, "index.html")));
  assert.ok(fs.existsSync(path.join(b.fast, "logo.webp")));
  if (!needChrome(t)) return;
  for (const s of ["check-390.mjs", "check-layout.mjs", "check-phone.mjs"]) {
    const r = runNode(path.join(ROOT, "scripts", s), [path.dirname(b.out), SLUG], { cwd: dir });
    assert.equal(r.status, 0, `${s}: ${r.stderr}`);
  }
});
