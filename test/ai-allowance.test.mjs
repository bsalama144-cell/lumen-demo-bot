// Cloudflare's free AI allowance is one for the whole account: the chats on client sites answer from it, and demos draw
// from it. On 30 Dec 2026 test builds had taken most of it while the bot counted 628 of 10,000, and for hours no client's
// chat could answer more than its fixed replies. So a ship job reads Cloudflare's own count first (scripts/ai-used.mjs) and
// scripts/budget.mjs keeps the chats their share. How aiart.mjs keeps to it is in logo-plain.test.mjs, and how a call
// that is transcribed does is in transcribe-call.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, runNode } from "./helpers/fixture.mjs";
import * as budget from "../scripts/budget.mjs";

const WORK = path.join(ROOT, "work/test-ai-allowance");
const NOW = 1_800_000_000, MIN = 60, HOUR = 3600;

// a library folder whose usage.json holds what earlier builds drew
function drew(...rows) {
  const dir = path.join(WORK, "library");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "usage.json"), JSON.stringify(rows) + "\n");
  return dir;
}

test("Cloudflare's count is the whole truth but for the last minutes: only what builds drew just now is added to it", () => {
  const dir = drew([NOW - 20 * HOUR, 700], [NOW - 6 * MIN, 400], [NOW - 3 * MIN, 500]);
  assert.equal(budget.used(budget.load(dir, "6000", NOW)), 6500);
  assert.equal(budget.used(budget.load(drew(), "0", NOW)), 0);
});

test("no count, or one that makes no sense, is never taken for nothing used: the builds' own rows count", () => {
  const dir = drew([NOW - 25 * HOUR, 3000], [NOW - 20 * HOUR, 700], [NOW - 3 * MIN, 500]);
  for (const none of [undefined, null, "", " ", "none", "-5", "Infinity"]) {
    const b = budget.load(dir, none, NOW);
    assert.deepEqual([budget.used(b), b.counted], [1200, null], JSON.stringify(none));
  }
});

// scripts/ai-used.mjs as the ship job runs it, against a stand-in for Cloudflare
const KEY = "not-a-real-key", ACCOUNT = "0123456789abcdef0123456789abcdef";
const counts = (rows) => ({ status: 200, body: { data: { viewer: { accounts: [{ aiInferenceAdaptiveGroups: rows }] } }, errors: null } });
function ask(answers, env = {}) {
  const log = path.join(WORK, "asked.txt");
  fs.mkdirSync(WORK, { recursive: true });
  fs.rmSync(log, { force: true });
  const r = runNode(path.join(ROOT, "scripts/ai-used.mjs"), [], { env: { FAKE_COUNT: JSON.stringify(answers), FAKE_COUNT_LOG: log,
    NODE_OPTIONS: `--import=${pathToFileURL(path.join(ROOT, "test/fixtures/fake-ai-count.mjs")).href}`,
    CLOUDFLARE_API_TOKEN: ` ${KEY}\n`, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, ...env } });
  return { ...r, asked: fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [] };
}

test("the count is Cloudflare's own, for the whole account and a little more than the last 24 hours", () => {
  const r = ask([counts([{ sum: { totalNeurons: 10777.5 } }])]);
  assert.deepEqual([r.status, r.stdout], [0, "used=10778\n"], r.stderr);
  assert.match(r.stderr, /10778 of 10000 neurons/);
  assert.equal(r.asked.length, 1);
  const { url, method, key, query } = r.asked[0];
  assert.deepEqual([url, method, key], ["https://api.cloudflare.com/client/v4/graphql", "POST", `Bearer ${KEY}`]);
  assert.ok(query.includes(`accountTag: "${ACCOUNT}"`), query);
  const [from, to] = ["datetime_geq", "datetime_leq"].map((k) => Date.parse(query.match(new RegExp(`${k}: "([^"]+)"`))[1]));
  assert.ok(Math.abs(to - Date.now()) < 60000, query);
  assert.equal((to - from) / 3600000, 24.5); // refusals of December 2026: it came back 24 hours to 24 hours 20 minutes after it was spent
});

test("nothing used in that time is a count of 0", () => {
  assert.equal(ask([counts([])]).stdout, "used=0\n");
});

test("one bad answer is asked again", () => {
  const r = ask([{ status: 503, body: "busy" }, counts([{ sum: { totalNeurons: 12.2 } }])]);
  assert.deepEqual([r.stdout, r.asked.length], ["used=13\n", 2], r.stderr);
});

test("a count that cannot be read gives no number, says why, never shows the key and never fails the step", () => {
  const cases = {
    "a key that may not read it": [{ status: 200, body: { data: null, errors: [{ message: `not authorized for that account ${KEY}` }] } }],
    "an error": [{ status: 500, body: `<html>${KEY}</html>` }],
    "a network that is down": ["down"],
    "no such account": [{ status: 200, body: { data: { viewer: { accounts: [] } }, errors: null } }],
    "a count that is no number": [counts([{ sum: { totalNeurons: null } }])],
  };
  for (const [what, answers] of Object.entries(cases)) {
    const r = ask(answers);
    assert.deepEqual([r.status, r.stdout], [0, ""], `${what}: ${r.stderr}`);
    assert.match(r.stderr, /::warning title=AI allowance::.*could not be read/, what);
    assert.ok(!r.stderr.includes(KEY), what);
  }
  const none = ask([counts([])], { CLOUDFLARE_API_TOKEN: "" });
  assert.deepEqual([none.status, none.stdout, none.asked], [0, "", []], none.stderr);
});

// the ship job of build-demo.yml, step by step
const YML = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
const job = (name) => YML.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)`))[1];
const steps = job("ship").split(/\n {6}(?=- |# )/).filter((s) => s.startsWith("- "));
const at = (name) => steps.findIndex((s) => s.startsWith(`- name: ${name}\n`));

test("a ship turn reads the count right before it draws, and a count that does not come never holds a demo up", () => {
  const count = at("Read what is left of the free AI allowance"), gate = at("Gate the build");
  assert.ok(count > at("Skip a contact who said stop") && count === gate - 1, `the count is step ${count}, the drawing step ${gate}`);
  assert.match(steps[count], /\n {8}continue-on-error: true\n/);
  assert.match(steps[count], /\n {8}timeout-minutes: 1\n/);
  assert.match(steps[count], /\n {8}run: node scripts\/ai-used\.mjs >> "\$GITHUB_OUTPUT"/);
  const id = steps[count].match(/\n {8}id: (.*)/)[1];
  assert.ok(steps[gate].includes(`AI_USED: \${{ steps.${id}.outputs.used }}`), steps[gate].slice(0, 1200));
});

test("the key that reads the count stays in that step: the drawing step and the job the model runs in never hold it", () => {
  const secrets = (s) => [...s.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
  assert.deepEqual(secrets(steps[at("Read what is left of the free AI allowance")]), ["CLOUDFLARE_API_TOKEN"]);
  assert.ok(!secrets(steps[at("Gate the build")]).includes("CLOUDFLARE_API_TOKEN"));
  assert.doesNotMatch(job("build"), /CLOUDFLARE_API_TOKEN/);
});
