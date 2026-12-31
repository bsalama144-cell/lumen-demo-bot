// On 2026-12-18 GitHub refused the bot's code downloads for about six minutes and two demos stopped before they were
// built. notify-failure now starts such a demo again by itself (scripts/retry.mjs). These tests check which stops start a
// demo again, what the new run is asked for, that the script talks to GitHub as planned (against a stand-in for GitHub's
// API), and that build-demo.yml wires it in front of the demo-failed tag.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { ROOT } from "./helpers/fixture.mjs";
import { plan, dispatchBody, oneLine, GITHUB_STEPS, TRIES, WAITS, DRY_WAIT } from "../scripts/retry.mjs";

const YML = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
const job = (name) => YML.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)`))[1];
// each step's name as GitHub's API reports it: its own name, or "Run " and what it uses
const stepNames = (name) => job(name).split(/\n {6}- /).slice(1).map((t) => {
  const key = (k) => t.match(new RegExp(`(?:^|\\n {8})${k}: (.*)`))?.[1];
  return key("name") ?? `Run ${key("uses")}`;
});

const step = (name, conclusion = "success") => ({ name, conclusion });
const jobOf = (name, conclusion, steps) => ({ name, conclusion, steps });
const ok = (name) => jobOf(name, "success", [step("Set up job"), step("Run actions/checkout@v4"), step("Complete job")]);
const notify = jobOf("notify-failure", null, [step("Set up job"), step("Start the demo again when GitHub failed", null)]);
// the two runs of 2026-12-18, as GitHub's API reported their jobs
const S10 = [ // 50377808244: both jobs stopped at a checkout
  jobOf("ship", "failure", [step("Set up job"), step("Run actions/checkout@v4"), step("Run actions/checkout@v4", "failure"), step("Run actions/upload-artifact@v4")]),
  jobOf("build", "failure", [step("Set up job"), step("Run actions/checkout@v4", "failure"), step("Package only what ship needs")]),
  notify,
];
const ADDI = [ok("build"), jobOf("ship", "failure", [step("Set up job"), step("Run actions/checkout@v4", "failure")]), notify]; // 50378597213

test("both demos lost on 2026-12-18 start again 5 minutes later, with GitHub's failure named", () => {
  // s10: the build could not get its code, so the build's stop is the one named
  assert.deepEqual(plan(S10), { again: true, wait: 300, next: 1, why: "GitHub failed (build: Run actions/checkout@v4)",
    stopped: "ship: Run actions/checkout@v4; build: Run actions/checkout@v4" });
  assert.deepEqual(plan(ADDI), { again: true, wait: 300, next: 1, why: "GitHub failed (ship: Run actions/checkout@v4)", stopped: "ship: Run actions/checkout@v4" });
});

test("the second try waits 15 minutes, and the third try's failure starts nothing and says so", () => {
  assert.deepEqual([TRIES, WAITS, DRY_WAIT], [3, [300, 900], 10]);
  const second = plan(ADDI, { retry: 1 });
  assert.deepEqual([second.again, second.wait, second.next], [true, 900, 2]);
  const third = plan(ADDI, { retry: 2 });
  assert.equal(third.again, false);
  assert.equal(third.why, "GitHub failed (ship: Run actions/checkout@v4) on all 3 tries");
  assert.equal(plan(ADDI, { retry: 7 }).again, false, "a try number past the last never starts another");
});

test("a dry run starts again within seconds, so the retry can be tested", () => {
  assert.deepEqual([plan(ADDI, { dryRun: true }).wait, plan(ADDI, { retry: 1, dryRun: true }).wait], [10, 10]);
});

test("a stop for any other reason never starts the demo again, and leaves the note as it was", () => {
  for (const name of ["Gate the build", "Check at 390px", "Check the layout", "Deploy demos site", "Prove the live page",
    "Tell GoHighLevel (link first, tag second)"]) {
    const jobs = [ok("build"), jobOf("ship", "failure", [step("Set up job"), step(name, "failure")]), notify];
    assert.deepEqual(plan(jobs), { again: false, why: "", stopped: `ship: ${name}`, note: "ship stopped at a step that does not talk to GitHub" }, name);
  }
  // a build that stops on its own reason hands ship a handoff with no site, and ship stops at the gate
  for (const name of ["Validate input", "Fetch the Google profile and photos", "Pick the slug", "Check for a rate limit"]) {
    const jobs = [jobOf("build", "failure", [step("Set up job"), step(name, "failure"), step("Run actions/upload-artifact@v4")]),
      jobOf("ship", "failure", [step("Gate the build", "failure")]), notify];
    assert.deepEqual([plan(jobs).again, plan(jobs).note], [false, "build stopped at a step that does not talk to GitHub"], name);
  }
});

test("a build that stopped for its own reason never starts again, even when ship then stopped at a step that talks to GitHub", () => {
  // no site to hand off, so its upload failed too, and ship gave up waiting for the build
  const jobs = [jobOf("build", "failure", [step("Pick the slug", "failure"), step("Package only what ship needs"), step("Run actions/upload-artifact@v4", "failure")]),
    jobOf("ship", "failure", [step("Run actions/checkout@v4"), step("Wait for the build", "failure")]), notify];
  assert.deepEqual(plan(jobs), { again: false, why: "", note: "build stopped at a step that does not talk to GitHub",
    stopped: "build: Pick the slug; build: Run actions/upload-artifact@v4; ship: Wait for the build" });
});

test("in the job that decides, the first failed step is the cause, not a step that ran anyway after it", () => {
  const jobs = [jobOf("build", "failure", [step("Run actions/checkout@v4", "failure"), step("Package only what ship needs", "failure"),
    step("Run actions/upload-artifact@v4")]), jobOf("ship", "failure", [step("Gate the build", "failure")]), notify];
  assert.deepEqual([plan(jobs).again, plan(jobs).why], [true, "GitHub failed (build: Run actions/checkout@v4)"]);
});

test("a demo that went out (or a contact who said stop) never starts again, whatever stopped the build", () => {
  const jobs = [jobOf("build", "failure", [step("Run actions/cache@v4", "failure"), step("Run actions/upload-artifact@v4")]), ok("ship"), notify];
  assert.deepEqual([plan(jobs).again, plan(jobs).why, plan(jobs).note], [false, "", "ship finished: the demo went out, or the contact said stop"]);
});

test("GitHub's failure in the build counts even when ship then stopped with a reason of its own", () => {
  // ship gets a nearly empty handoff from a build that could not get its code, and stops at the gate with "no site folder"
  const jobs = [jobOf("build", "failure", [step("Run actions/checkout@v4", "failure")]), jobOf("ship", "failure", [step("Gate the build", "failure")]), notify];
  const p = plan(jobs);
  assert.deepEqual([p.again, p.why, p.stopped], [true, "GitHub failed (build: Run actions/checkout@v4)", "build: Run actions/checkout@v4; ship: Gate the build"]);
});

test("a cancelled run never starts again, whatever stopped it", () => {
  const jobs = [jobOf("build", "cancelled", [step("Fast build", "cancelled")]), jobOf("ship", "failure", [step("Run actions/checkout@v4", "failure")]), notify];
  assert.deepEqual([plan(jobs).again, plan(jobs).why, plan(jobs).note], [false, "", "a job was cancelled or ran out of time"]);
  assert.equal(plan([ok("build"), jobOf("ship", "cancelled", [step("Wait for the ship turn", "cancelled")]), notify]).again, false);
  assert.equal(plan([ok("build"), jobOf("ship", "timed_out", [step("Run actions/checkout@v4", "failure")]), notify]).again, false);
});

test("a job that failed with no failed step (a timeout, a lost runner) does not start again", () => {
  assert.deepEqual(plan([ok("build"), jobOf("ship", "failure", [step("Check the layout", "cancelled")]), notify]),
    { again: false, why: "", stopped: "", note: "ship stopped with no failed step (out of time, or a lost runner)" });
  assert.equal(plan([jobOf("build", "failure", []), jobOf("ship", "failure", [step("Wait for the build", "failure")]), notify]).again, false);
  assert.equal(plan([notify]).again, false, "no jobs read: nothing starts");
  // a rerun of only the failed jobs lists no build when the build had finished: ship's stop decides
  assert.deepEqual(plan([jobOf("ship", "failure", [step("Run actions/checkout@v4", "failure")]), notify]).why, "GitHub failed (ship: Run actions/checkout@v4)");
});

test("every step of build and ship is sorted: the ones that only talk to GitHub, and the rest", () => {
  const github = (n) => GITHUB_STEPS.some((re) => re.test(n));
  const build = stepNames("build"), ship = stepNames("ship");
  assert.deepEqual([...new Set(build.filter(github))], ["Run actions/checkout@v4", "Stop as when GitHub refuses (test only)",
    "Run actions/setup-node@v4", "Run actions/cache@v4", "Run actions/upload-artifact@v4"]);
  assert.deepEqual([...new Set(ship.filter(github))], ["Run actions/checkout@v4", "Run actions/setup-node@v4",
    "Run actions/cache/restore@v4", "Wait for the build", "Run actions/download-artifact@v4", "Wait for the ship turn",
    "Bring the demos copy up to date", "Bring the library up to date", "Save demo", "Run actions/upload-artifact@v4",
    "Run actions/cache/save@v4"]);
  // a new step is sorted on purpose: renamed or added, it fails here until it is put on one side or the other
  assert.deepEqual(build.filter((n) => !github(n)), ["Start installing the fast build tools", "Validate input",
    "Fetch the Google profile and photos", "Fast build", "Find stock photos", "Pick stock photos",
    "Make room for the agent build", "Pick the slug", "Build the demo with Claude", "Check for a rate limit",
    "Build the demo with Claude (retry after a rate limit)", "Package only what ship needs"]);
  assert.deepEqual(ship.filter((n) => !github(n)), ["Start installing Playwright and wrangler", "Name the kept demos copy",
    "Warm the demos copy", "Skip a contact who said stop", "Read what is left of the free AI allowance", "Gate the build",
    "Check at 390px", "Check the layout", "Take site pictures", "Deploy demos site", "Prove the live page", "Give up the ship turn",
    "Tell GoHighLevel (link first, tag second)", "Alert when the logo is plain type", "Tidy the demos copy for keeping"]);
  assert.ok(github("Set up job"));
});

const ENV = { GITHUB_REF_NAME: "main", CONTACT_ID: "W2EjXxBbOwGUhMB29INc", GOOGLE_LINK: "https://www.google.com/maps?cid=8462169124528463152",
  BUSINESS_NAME: `Joe's "Best" Tires & Rims`, CITY: "", STATE: "FL", PHONE: "+17544238573", TRADE: "motorcycle repair", BASE_SLUG: "s10motorsport",
  DRY_RUN: "false", RETRY: "0", FORCE_FAST_FAIL: "", TEST_GITHUB_FAILS: "" };

test("the new run is the same demo: the same inputs, its try number, the same branch, real stays real", () => {
  assert.deepEqual(dispatchBody(ENV, 1), { ref: "main", inputs: { contact_id: "W2EjXxBbOwGUhMB29INc",
    google_link: "https://www.google.com/maps?cid=8462169124528463152", business_name: `Joe's "Best" Tires & Rims`, city: "", state: "FL",
    phone: "+17544238573", trade: "motorcycle repair", slug: "s10motorsport", dry_run: "false", force_fast_fail: "false",
    test_github_fails: "0", retry: "1" } });
  const dry = dispatchBody({ ...ENV, GITHUB_REF_NAME: "claude/a-branch", DRY_RUN: "true", FORCE_FAST_FAIL: "true", TEST_GITHUB_FAILS: "3" }, 2);
  assert.deepEqual([dry.ref, dry.inputs.dry_run, dry.inputs.force_fast_fail, dry.inputs.test_github_fails, dry.inputs.retry], ["claude/a-branch", "true", "true", "3", "2"]);
  assert.equal(dispatchBody({ ...ENV, GITHUB_REF_NAME: "" }, 1).ref, "main");
});

test("the new run sends exactly the inputs build-demo.yml declares, each a value it accepts", () => {
  const block = YML.slice(YML.indexOf("  workflow_dispatch:\n"), YML.indexOf("\nenv:"));
  const declared = [...block.matchAll(/^ {6}([a-z_]+): \{/gm)].map((m) => m[1]);
  assert.deepEqual(Object.keys(dispatchBody(ENV, 1).inputs).sort(), [...declared].sort());
  const options = (k) => JSON.parse(block.match(new RegExp(`\\n {6}${k}: \\{[^\\n]*options: (\\[[^\\]]*\\])`))[1]);
  assert.deepEqual(options("retry"), ["0", "1", "2"]);
  for (const n of [1, 2]) assert.ok(options("retry").includes(dispatchBody(ENV, n).inputs.retry));
  for (const v of ["0", "1", "3"]) assert.ok(options("test_github_fails").includes(dispatchBody({ ...ENV, TEST_GITHUB_FAILS: v }, 1).inputs.test_github_fails));
});

test("a value for $GITHUB_OUTPUT stays on one line", () => {
  assert.equal(oneLine("a\nb\r\nretry=x"), "a b retry=x");
  assert.equal(oneLine(undefined), "");
  assert.equal(oneLine("x".repeat(900)).length, 400);
});

// A stand-in for GitHub's API: the jobs of the run, and the dispatch, answered with the given status
function fakeGitHub({ jobs, jobsStatus = 200, dispatchStatus = [204] }) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      if (req.method === "GET" && /\/actions\/runs\/77\/attempts\/1\/jobs\?per_page=100$/.test(req.url)) {
        res.writeHead(jobsStatus, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ total_count: jobs.length, jobs }));
      }
      if (req.method === "POST" && req.url === "/repos/owner/repo/actions/workflows/build-demo.yml/dispatches") {
        const s = dispatchStatus.length > 1 ? dispatchStatus.shift() : dispatchStatus[0];
        res.writeHead(s);
        return res.end(s === 204 ? "" : JSON.stringify({ message: `refused with ${s}` }));
      }
      res.writeHead(404); res.end("{}");
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

async function runScript(gh, env = {}) {
  const child = spawn(process.execPath, [path.join(ROOT, "scripts/retry.mjs")], { cwd: ROOT, env: { PATH: process.env.PATH, ...ENV,
    GH_TOKEN: "not-a-real-token", GITHUB_REPOSITORY: "owner/repo", GITHUB_RUN_ID: "77", GITHUB_RUN_ATTEMPT: "1", GITHUB_API_URL: gh.url,
    RETRY_WAIT_SCALE: "0", ...env } });
  let stdout = "", stderr = "";
  child.stdout.on("data", (c) => { stdout += c; });
  child.stderr.on("data", (c) => { stderr += c; });
  const status = await new Promise((r) => child.on("close", r));
  gh.server.close();
  return { status, stdout, stderr, outputs: Object.fromEntries(stdout.split("\n").filter(Boolean).map((l) => l.split(/=(.*)/).slice(0, 2))) };
}

test("GitHub failed: the script reads the run's jobs, starts the same demo once, and prints only its two outputs", async () => {
  const gh = await fakeGitHub({ jobs: ADDI });
  const r = await runScript(gh);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.outputs, { started: "true", why: "GitHub failed (ship: Run actions/checkout@v4)" });
  assert.equal(r.stdout, "started=true\nwhy=GitHub failed (ship: Run actions/checkout@v4)\n");
  assert.deepEqual(gh.seen.map((s) => s.method), ["GET", "POST"]);
  assert.ok(gh.seen.every((s) => s.auth === "Bearer not-a-real-token"));
  assert.deepEqual(gh.seen[1].body, dispatchBody(ENV, 1));
  assert.match(r.stderr, /try 2 of 3 starts in 300 seconds/);
});

test("a stop for another reason starts nothing and asks GitHub nothing more", async () => {
  const gh = await fakeGitHub({ jobs: [ok("build"), jobOf("ship", "failure", [step("Check the layout", "failure")]), notify] });
  const r = await runScript(gh);
  assert.deepEqual([r.status, r.outputs, gh.seen.map((s) => s.method)], [0, { started: "false", why: "" }, ["GET"]]);
});

test("the third try's failure starts nothing, and its note says GitHub failed on all 3 tries", async () => {
  const gh = await fakeGitHub({ jobs: ADDI });
  const r = await runScript(gh, { RETRY: "2" });
  assert.deepEqual([r.outputs, gh.seen.length], [{ started: "false", why: "GitHub failed (ship: Run actions/checkout@v4) on all 3 tries" }, 1]);
});

test("when GitHub will not start the next try, the note says so and the demo-failed tag still goes on", async () => {
  const refused = await fakeGitHub({ jobs: ADDI, dispatchStatus: [422] });
  const r = await runScript(refused);
  assert.equal(r.outputs.started, "false");
  assert.match(r.outputs.why, /^GitHub failed \(ship: Run actions\/checkout@v4\); the next try could not be started: HTTP 422 /);
  assert.equal(refused.seen.filter((s) => s.method === "POST").length, 1, "a refusal is not asked again");
  const busy = await fakeGitHub({ jobs: ADDI, dispatchStatus: [503, 503, 204] });
  const b = await runScript(busy);
  assert.deepEqual([b.outputs.started, busy.seen.filter((s) => s.method === "POST").length], ["true", 3], "a busy GitHub is asked 3 times");
  const down = await fakeGitHub({ jobs: ADDI, dispatchStatus: [503] });
  const d = await runScript(down);
  assert.deepEqual([d.outputs.started, down.seen.length], ["false", 4]);
});

test("when the run's jobs cannot be read, nothing starts and the tag goes on as before", async () => {
  const gh = await fakeGitHub({ jobs: ADDI, jobsStatus: 500 });
  const r = await runScript(gh);
  assert.deepEqual([r.status, r.outputs], [0, { started: "false", why: "" }]);
});

test("build-demo.yml: the retry runs before the tag, the tag only when nothing started, and only notify-failure may start a run", () => {
  const n = job("notify-failure"), names = stepNames("notify-failure");
  assert.ok(names.indexOf("Start the demo again when GitHub failed") < names.indexOf("Tag demo-failed with the reason"));
  const again = n.slice(n.indexOf("- name: Start the demo again when GitHub failed"), n.indexOf("- name: Tag demo-failed"));
  assert.match(again, /\n {8}id: again\n {8}continue-on-error: true\n/);
  assert.match(again, /run: node scripts\/retry\.mjs >> "\$GITHUB_OUTPUT"/);
  assert.match(n, /- name: Tag demo-failed with the reason\n {8}if: steps\.again\.outputs\.started != 'true'\n/);
  assert.match(n, /\n {4}permissions:\n {6}contents: read\n {6}actions: write\n/);
  for (const j of ["build", "ship"]) assert.doesNotMatch(job(j), /actions: write/, j);
  assert.match(YML, /\n {2}RETRY: \$\{\{ inputs\.retry \|\| '0' \}\}\n/);
  // the test stop is for dry runs only, and stops a try only while it is below the number asked for
  assert.match(job("build"), /- name: Stop as when GitHub refuses \(test only\)\n {8}if: env\.DRY_RUN == 'true' && fromJSON\(inputs\.test_github_fails \|\| '0'\) > fromJSON\(env\.RETRY\)\n {8}run: exit 1\n/);
});

// the tag step's own shell, as a dry run runs it: what the demo-failed note would say
function note({ why = "", ship = "", build = "" }) {
  const n = job("notify-failure");
  const run = n.slice(n.indexOf("- name: Tag demo-failed with the reason")).match(/\n {8}run: \|\n((?: {10}.*\n?| *\n)+)/)[1].replace(/^ {10}/gm, "");
  fs.mkdirSync(path.join(ROOT, "work"), { recursive: true });
  const dir = fs.mkdtempSync(path.join(ROOT, "work/test-retry-")), put = (f, t) => { if (t) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } };
  put("arts/evidence/reason/ship.txt", ship);
  put("arts/handoff/reason/build.txt", build);
  const r = spawnSync("bash", ["-e", "-c", run], { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, DRY_RUN: "true", GITHUB_WHY: why,
    GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "owner/repo", GITHUB_RUN_ID: "77" } });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().replace("dry run: GoHighLevel not called. Would add a note and tag demo-failed on DRYRUN0000001: ", "");
}

test("the demo-failed note: GitHub's failure first, then any reason a step gave, and as before when GitHub is not named", () => {
  const URL = "(https://github.com/owner/repo/actions/runs/77)";
  assert.equal(note({ why: "GitHub failed (build: Run actions/checkout@v4) on all 3 tries", ship: "the build produced no site folder" }),
    `GitHub failed (build: Run actions/checkout@v4) on all 3 tries; then: the build produced no site folder ${URL}`);
  assert.equal(note({ why: "GitHub failed (ship: Save demo) on all 3 tries" }), `GitHub failed (ship: Save demo) on all 3 tries ${URL}`);
  assert.equal(note({ ship: "the layout check failed" }), `the layout check failed ${URL}`);
  assert.equal(note({ build: "Apify 402" }), `Apify 402 ${URL}`);
  assert.equal(note({}), `a step stopped before it could say why ${URL}`);
});
