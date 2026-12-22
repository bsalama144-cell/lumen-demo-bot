// Which login pays for a demo's words: the API credit that comes with Baraa's Claude plan (a key in ANTHROPIC_API_KEY),
// and the plan login when the key cannot be used. Without a key everything is as it was.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import sharp from "sharp";
import { ROOT, ANSWER } from "./helpers/fixture.mjs";

const FAKE = path.join(ROOT, "test/fixtures/fake-claude-logins.mjs");
const run = (script, args, cwd, env) => {
  const calls = path.join(cwd, "calls.jsonl"), answer = path.join(cwd, "fake-answer.json");
  if (!fs.existsSync(answer)) fs.writeFileSync(answer, JSON.stringify(ANSWER));
  const clean = { ...process.env };
  delete clean.ANTHROPIC_API_KEY; delete clean.CLAUDE_CODE_OAUTH_TOKEN; delete clean.CLAUDE_CODE_MAX_RETRIES;
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", script), ...args], { cwd, encoding: "utf8",
    env: { ...clean, CLAUDE_BIN: FAKE, FAKE_CALLS: calls, FAKE_CLAUDE_ANSWER: answer, CLAUDE_WAIT_MS: "50", ...env } });
  return { ...r, ms: Date.now() - t, calls: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [] };
};
const words = (env) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "login-"));
  fs.mkdirSync(path.join(cwd, "work/fast"), { recursive: true });
  fs.writeFileSync(path.join(cwd, "work/fast/brief.txt"), "Business name: Harborline\n");
  const r = run("ask.mjs", [], cwd, env);
  return { ...r, wrote: fs.existsSync(path.join(cwd, "work/fast/answer.json")) };
};
const KEY = "sk-ant-test", PLAN = "plan-token";

test("with a key, the key pays and the plan login is not used", () => {
  const r = words({ ANTHROPIC_API_KEY: ` ${KEY}\n`, CLAUDE_CODE_OAUTH_TOKEN: PLAN });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.wrote);
  assert.deepEqual(r.calls.map((c) => [c.key, c.plan]), [[KEY, undefined]]);
  assert.match(r.stdout, /claude ok: .*API credit/);
});

test("without a key it is the plan login, as before, and an empty key counts as none", () => {
  for (const env of [{}, { ANTHROPIC_API_KEY: "" }, { ANTHROPIC_API_KEY: " \n" }]) {
    const r = words({ ...env, CLAUDE_CODE_OAUTH_TOKEN: `${PLAN}\n` });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.calls.map((c) => [c.key, c.plan, c.retries]), [[undefined, PLAN, undefined]]);
    assert.doesNotMatch(r.stdout, /::warning/);
  }
});

for (const [why, words_] of [["bad key", "Invalid API key"], ["no credit", "Credit balance is too low"], ["limit", "hit your limit"]]) {
  test(`a key that cannot be used (${why}) hands over to the plan login at once, and the log says so`, () => {
    const r = words({ ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_OAUTH_TOKEN: PLAN, FAKE_KEY: why, CLAUDE_WAIT_MS: "20000" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.wrote);
    assert.deepEqual(r.calls.map((c) => c.login), ["key", "plan"]);
    assert.ok(r.ms < 10000, `no wait before the plan login (took ${r.ms} ms)`);
    assert.match(r.stdout, new RegExp(`^::warning title=Claude API credit::.*${words_}`, "m"));
    assert.ok(!`${r.stdout}${r.stderr}`.includes(KEY), "the key is never printed");
  });
}

test("the key does not sit through ten tries when Claude is busy: the plan login is quicker", () => {
  const r = words({ ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_OAUTH_TOKEN: PLAN });
  assert.equal(r.calls[0].retries, "2");
});

test("an answer that breaks the shape is not a login problem: no second login is tried", () => {
  const r = words({ ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_OAUTH_TOKEN: PLAN, FAKE_KEY: "bad answer" });
  assert.notEqual(r.status, 0);
  assert.deepEqual(r.calls.map((c) => c.login), ["key"]);
  assert.match(r.stderr, /fast Claude request failed: error_max_turns/);
});

test("the plan login still gets its second try after a limit", () => {
  const r = words({ CLAUDE_CODE_OAUTH_TOKEN: PLAN, FAKE_PLAN: "limit,ok" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls.map((c) => c.login), ["plan", "plan"]);
});

test("both out: the build says so and stops, and nothing is written", () => {
  const r = words({ ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_OAUTH_TOKEN: PLAN, FAKE_KEY: "no credit", FAKE_PLAN: "limit" });
  assert.notEqual(r.status, 0);
  assert.ok(!r.wrote);
  assert.deepEqual(r.calls.map((c) => c.login), ["key", "plan", "plan"]);
  assert.match(r.stderr, /fast Claude request failed \(rate limit\)/);
});

test("the stock photo picks use the same logins", async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "login-"));
  const SD = path.join(cwd, "fast/stock");
  fs.mkdirSync(SD, { recursive: true });
  fs.writeFileSync(path.join(cwd, "fast/checked.json"), JSON.stringify({ answer: { trade: "Plumbing" } }));
  fs.writeFileSync(path.join(SD, "candidates.json"), JSON.stringify({ trade: "plumbing", slots: [{ kind: "service", title: "Leaks", file: "svc-1.webp", cands: [{ n: 1, id: 7, large: "https://pixabay.com/x.jpg" }] }] }));
  await sharp({ create: { width: 30, height: 30, channels: 3, background: "#888" } }).jpeg().toFile(path.join(SD, "sheet-1.jpg"));
  fs.writeFileSync(path.join(cwd, "fake-answer.json"), JSON.stringify({ picks: [{ sheet: 1, photo: 0, why: "none fits" }] }));
  const r = run("stock.mjs", ["pick", "fast"], cwd, { ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_OAUTH_TOKEN: PLAN, FAKE_KEY: "no credit" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls.map((c) => c.login), ["key", "plan"]);
  assert.match(r.stdout, /::warning title=Claude API credit::/);
  assert.match(r.stdout, /0 of 1 spots/);
});

test("the demo build hands the key only to the two steps that ask Claude without tools", () => {
  const y = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
  const steps = y.split(/\n {6}- /).filter((s) => s.includes("secrets.ANTHROPIC_API_KEY")).map((s) => (s.match(/^name: (.+)$/m) || [])[1]);
  assert.deepEqual(steps, ["Fast build", "Pick stock photos"]);
});
