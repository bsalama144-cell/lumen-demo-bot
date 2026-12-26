// 21 Dec 2026: a demo in the wide type with "Massachusetts" in its headline ran past the edge of a 320px phone, so the
// phone check stopped it; and that failed check held the ship turn for 5 more minutes, because its .done file was never written.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, SLUG, ANSWER, makeFixture, demoBuild, runNode, needChrome } from "./helpers/fixture.mjs";

const DIR = path.join(ROOT, "work/long-headline");
let fast;
async function build(name, type, h1, em = "") {
  if (!fast) {
    fs.rmSync(DIR, { recursive: true, force: true });
    await makeFixture(DIR);
    fast = demoBuild(ROOT, DIR).fast;
  }
  const inputs = path.join(DIR, `${name}-fast`), parent = path.join(DIR, name);
  fs.cpSync(fast, inputs, { recursive: true });
  const f = path.join(inputs, "answer.json"), a = JSON.parse(fs.readFileSync(f, "utf8"));
  a.look = { ...ANSWER.look, type };
  a.hero.h1 = h1; a.hero.h1_em = em;
  fs.writeFileSync(f, JSON.stringify(a));
  const r = runNode(path.join(ROOT, "scripts/fill.mjs"), [inputs, path.join(parent, SLUG), SLUG, path.join(parent, "REPORT.md")], { cwd: DIR });
  assert.equal(r.status, 0, r.stderr);
  return { parent, html: fs.readFileSync(path.join(parent, SLUG, "index.html"), "utf8") };
}

test("a 13 letter word in a wide headline fits a small phone", async (t) => {
  const b = await build("long", "wide", "Electricians for Your Home in Massachusetts");
  assert.match(b.html, /<html lang="en" data-type="wide" data-long-word>/);
  if (!needChrome(t)) return;
  const r = runNode(path.join(ROOT, "scripts/check-phone.mjs"), [b.parent, SLUG], { cwd: ROOT, env: { ALL: "1" } });
  assert.doesNotMatch(r.stdout, /CUT/);
});

// 26 Dec 2026: "Used Appliances in Manchester, NH" has no word of 12 letters, but its marked words stay on one line, and
// "Manchester, NH" in the wide type ran 20px past the edge of a 320px phone
test("marked words that stay on one line count as one word, so a long town name fits a small phone", async (t) => {
  const b = await build("town", "wide", "Used Appliances in Manchester, NH", "Manchester, NH");
  assert.match(b.html, /<html lang="en" data-type="wide" data-long-word>/);
  assert.match(b.html, /<em class="nw">Manchester, NH<\/em>/);
  if (!needChrome(t)) return;
  const r = runNode(path.join(ROOT, "scripts/check-phone.mjs"), [b.parent, SLUG], { cwd: ROOT, env: { ALL: "1" } });
  assert.doesNotMatch(r.stdout, /CUT/);
});

test("marked words that may wrap, or are short, leave the wide headings as they were", async () => {
  assert.match((await build("wraps", "wide", "Drain Repair in West Carrollton, OH", "West Carrollton, OH")).html, /<html lang="en" data-type="wide">/);
  assert.match((await build("shorttown", "wide", "Drain Repair in Dayton, OH", "Dayton, OH")).html, /<html lang="en" data-type="wide">/);
});

test("only the wide type with a long word is marked; every other page keeps its headings as they were", async () => {
  assert.match((await build("short", "wide", "Plumbing and Drain Repair in Dayton")).html, /<html lang="en" data-type="wide">/);
  assert.match((await build("narrow", "condensed", "Electricians for Your Home in Massachusetts")).html, /<html lang="en" data-type="condensed">/);
});

test("a check that fails still writes its .done file, so the ship turn is not held for 5 minutes", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
  const lines = yml.split("\n").map((l) => l.trim()).filter((l) => /^\( node .*\.done" \)/.test(l));
  assert.equal(lines.length, 2, "the pictures line and the layout and phone line");
  for (const [code, want] of [[1, "1"], [0, "0"]]) for (const [i, line] of lines.entries()) {
    const tmp = path.join(DIR, `done-${code}-${i}`), bin = path.join(tmp, "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "node"), `#!/bin/sh\nexit ${code}\n`, { mode: 0o755 });
    // GitHub runs a step with bash -e
    spawnSync("bash", ["-e", "-c", `c=phone\n${line}\nwait || true`], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: tmp, SLUG: "x" } });
    assert.equal(fs.readFileSync(path.join(tmp, i ? "phone.done" : "pics.done"), "utf8").trim(), want);
  }
});
