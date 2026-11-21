// A business with no hours on Google gets "Call us" and its phone in the last footer column. That phone was a bare link
// 19px tall, so the phone check failed MD Property Solutions' rebuild (2026-11-21). It now sits in a footer list like the
// Services and Company columns, which are 44px tall on a phone.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, SLUG, PROFILE, makeFixture, demoBuild, runNode, needChrome } from "./helpers/fixture.mjs";

test("a business with no hours on Google passes the phone check", async (t) => {
  const dir = path.join(ROOT, "work/test-no-hours");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir);
  fs.writeFileSync(path.join(dir, "work/profile.json"), JSON.stringify({ ...PROFILE, openingHours: [] }, null, 1));
  const b = demoBuild(ROOT, dir);
  const html = fs.readFileSync(path.join(b.out, "index.html"), "utf8");
  assert.match(html, /<h3 class="footer-h">Call us<\/h3>\s*<ul class="footer-list"><li><a href="tel:/);
  if (!needChrome(t)) return;
  const r = runNode(path.join(ROOT, "scripts", "check-phone.mjs"), [path.dirname(b.out), SLUG], { cwd: dir });
  assert.equal(r.status, 0, r.stderr);
});
