import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/install-ffmpeg.sh", import.meta.url));

// Runs the script with made-up commands: nothing is installed and no file of this machine is touched. bad: how many
// "apt-get update" calls go wrong first.
function run({ bad = 0, has = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ffmpeg-"));
  const cmd = (name, body) => fs.writeFileSync(path.join(dir, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  // sudo writes down what it was asked, and passes on only the commands with a time limit
  cmd("sudo", `echo "$*" >> "${dir}/asked"; [ "$1" = timeout ] || exit 0; shift 4; exec "$@"`);
  cmd("apt-get", `[ "$1" = update ] || exit 0; n=0; [ -f "${dir}/n" ] && read -r n < "${dir}/n"; n=$((n + 1)); echo $n > "${dir}/n"; [ $n -gt ${bad} ]`);
  if (has) cmd("ffmpeg", "exit 0");
  const r = spawnSync("/bin/bash", [SCRIPT], { env: { PATH: dir }, encoding: "utf8" });
  const asked = fs.existsSync(path.join(dir, "asked")) ? fs.readFileSync(path.join(dir, "asked"), "utf8").trim().split("\n") : [];
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: r.status, out: r.stdout + r.stderr, updates: asked.filter((a) => / apt-get update /.test(a)), installs: asked.filter((a) => / apt-get install /.test(a)), other: asked.filter((a) => /^(sed|dpkg)/.test(a)) };
}

test("ffmpeg goes on in one try, with a time limit on both steps", () => {
  const r = run({});
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.updates, ["timeout -k 5 60 apt-get update -qq"]);
  assert.deepEqual(r.installs, ["timeout -k 5 120 apt-get install -y -qq --no-install-recommends ffmpeg"]);
  assert.deepEqual(r.other, []);
});

test("a try that did not finish is made again from Ubuntu's own archive", () => {
  const r = run({ bad: 1 });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.updates.length, 2);
  assert.equal(r.installs.length, 1);
  assert.deepEqual(r.other, ["sed -i /azure/d /etc/apt/apt-mirrors.txt", "dpkg --configure -a"]);
});

test("three tries that did not finish fail the run, so it is started again", () => {
  const r = run({ bad: 9 });
  assert.equal(r.status, 1);
  assert.equal(r.updates.length, 3);
  assert.equal(r.installs.length, 0);
});

test("a machine that has ffmpeg is left as it is", () => {
  const r = run({ has: true });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([...r.updates, ...r.installs, ...r.other], []);
});

test("both runs that listen to calls put ffmpeg on this way", () => {
  for (const n of ["call-notes.yml", "transcribe-call.yml"]) {
    const y = fs.readFileSync(new URL(`../.github/workflows/${n}`, import.meta.url), "utf8");
    assert.match(y, /bash scripts\/install-ffmpeg\.sh/, n);
    assert.doesNotMatch(y, /apt-get/, n);
  }
});
