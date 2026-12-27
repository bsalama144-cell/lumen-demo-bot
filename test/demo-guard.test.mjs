// Proves later work does not change demo output. It compares with BASE_SHA (test/helpers/fixture.mjs).
// The first later change that means to alter demo output moves BASE_SHA or retires this test.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { ROOT, BASE_SHA, makeFixture, demoBuild, treeHash } from "./helpers/fixture.mjs";

const FROZEN = [".github/workflows/build-demo.yml", ".github/workflows/backfill-pics.yml", "AGENT_BUILD.md", "scripts/ghl.mjs",
  "scripts/facts.mjs", "scripts/fast-rules.mjs", "scripts/fast-schema.mjs", "scripts/forms.mjs", "scripts/live-check.mjs",
  "scripts/check-390.mjs", "scripts/check-layout.mjs", "scripts/check-phone.mjs", "scripts/aiart.mjs", "scripts/stock.mjs",
  "template", "site-root", "reference", "feedback-worker"];

test("files the demo path owns are byte for byte as on main", () => {
  const out = execSync(`git diff --name-only ${BASE_SHA} -- ${FROZEN.join(" ")}`, { cwd: ROOT, encoding: "utf8" }).trim();
  assert.equal(out, "", `changed: ${out}`);
});

test("a demo build gives the same files and sends Claude the same request as on main", async () => {
  const g = path.join(ROOT, "work/guard");
  fs.rmSync(g, { recursive: true, force: true });
  fs.mkdirSync(path.join(g, "base"), { recursive: true });
  execSync(`git archive ${BASE_SHA} scripts template | tar -x -C work/guard/base`, { cwd: ROOT });
  const runs = {};
  for (const [side, root] of [["base", path.join(g, "base")], ["head", ROOT]]) {
    const dir = path.join(g, `run-${side}`);
    await makeFixture(dir);
    const b = demoBuild(root, dir);
    runs[side] = { fast: treeHash(b.fast), out: treeHash(b.out), log: b.log };
  }
  assert.deepEqual(runs.head.log, runs.base.log);
  assert.deepEqual(runs.head.fast, runs.base.fast);
  assert.deepEqual(runs.head.out, runs.base.out);
});
