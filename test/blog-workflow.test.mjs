// The Monday job file (.github/workflows/blog-weekly.yml) and the file that starts a run before the merge
// (blog/trigger.json). The file is read as text, the way test/workflows.test.mjs reads the others.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CRONS, ZONE, TAGS, readClients } from "../blog/config.mjs";
import { who } from "../blog/run-ship.mjs";

const y = fs.readFileSync(new URL("../.github/workflows/blog-weekly.yml", import.meta.url), "utf8");
const JOBS = ["who", "write", "ship", "notify-failure"];

// One job's text, from its name to the next job's.
function job(name) {
  const start = y.indexOf(`\n  ${name}:\n`);
  assert.ok(start > 0, `the ${name} job is there`);
  const later = JOBS.map((n) => y.indexOf(`\n  ${n}:\n`)).filter((i) => i > start);
  return y.slice(start, later.length ? Math.min(...later) : y.length);
}
// A job's steps, each as its own text.
const steps = (text) => text.split(/\n      - /).slice(1);
// The one step that holds a piece of text.
function step(text, needle) {
  const found = steps(text).filter((s) => s.includes(needle));
  assert.equal(found.length, 1, `one step holds "${needle}"`);
  return found[0];
}
// Every key directly under an env: block, block or flow style.
function envKeys(text) {
  const keys = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*(?:- )?)env:\s*(.*)$/);
    if (!m) continue;
    if (m[2].startsWith("{")) { for (const k of m[2].matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)) keys.push(k[1]); continue; }
    let child = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim() || /^\s*#/.test(lines[j])) continue;
      const ind = lines[j].match(/^\s*/)[0].length;
      if (ind <= m[1].length) break;
      if (child < 0) child = ind;
      const k = ind === child && lines[j].match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/);
      if (k) keys.push(k[1]);
    }
  }
  return keys;
}
// The text of every run block, single line or "run: |".
function runBlocks(text) {
  const out = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*(?:- )?)run:\s*(.*)$/);
    if (!m) continue;
    if (!/^[|>]/.test(m[2])) { out.push(m[2]); continue; }
    const body = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() && lines[j].match(/^\s*/)[0].length <= m[1].length) break;
      body.push(lines[j]);
    }
    out.push(body.join("\n"));
  }
  return out;
}
const secretsIn = (text) => [...new Set([...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))].sort();
const inOrder = (text, parts) => {
  const at = parts.map((p) => text.indexOf(p));
  assert.ok(at.every((i) => i >= 0), `all there: ${parts.filter((p, i) => at[i] < 0).join(", ") || "yes"}`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b), `in this order: ${parts.join(" > ")}`);
};

test("the readers of this file see what they should: keys at every level, every run block, one job at a time", () => {
  const sample = "    env: { B: 2, C: 3 }\n    steps:\n      - name: s\n        env:\n          D: x\n        run: |\n          echo one\n          echo two\n      - env:\n          E: y\n        run: echo hi\n";
  assert.deepEqual(envKeys(sample).sort(), ["B", "C", "D", "E"]);
  assert.deepEqual(runBlocks(sample).map((s) => s.trim().replace(/\s+/g, " ")), ["echo one echo two", "echo hi"]);
  assert.equal(steps(sample).length, 2);
  assert.deepEqual([...y.matchAll(/\n  ([a-z-]+):\n    (?:name|needs|runs-on|if)/g)].map((m) => m[1]), JOBS, "the four jobs, and no fifth one this file does not look at");
  for (const name of JOBS) assert.ok(job(name).length > 200, name);
});

test("it starts three times on Monday in New York time, by hand, or when the trigger file is pushed on the blog branch", () => {
  const on = y.slice(y.indexOf("\non:\n"), y.indexOf("\nconcurrency:\n"));
  const starts = [...on.matchAll(/\n    - cron: "([^"]+)"\n      timezone: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(starts, CRONS.map((c) => [c, ZONE]), "the same three lines the job's own list holds, each in New York time");
  assert.equal((on.match(/cron:/g) || []).length, 3);
  assert.equal((on.match(/timezone:/g) || []).length, 3);
  // before the merge, a push of the one file on the one branch
  assert.match(on, /\n  push:\n    branches: \[weekly-blog\]\n    paths: \[blog\/trigger\.json\]\n/);
  assert.equal((on.match(/branches:/g) || []).length, 1);
  assert.equal((on.match(/paths:/g) || []).length, 1);
  assert.doesNotMatch(on, /pull_request|repository_dispatch|workflow_run|branches-ignore|tags:/);
  // the form: five answers, and with nothing filled in it is a dry run for everyone that tells nobody
  const form = on.slice(on.indexOf("\n  workflow_dispatch:\n"), on.indexOf("\n  push:\n"));
  assert.deepEqual([...form.matchAll(/\n      ([a-z]+):/g)].map((m) => m[1]), ["client", "mode", "rewrite", "adopt", "signal"]);
  assert.match(form, /\n      client: \{[^}]*default: all\b/);
  assert.match(form, /\n      mode: \{[^}]*type: choice, options: \[dry, preview, live\], default: dry \}/);
  assert.match(form, /\n      signal: \{[^}]*type: choice, options: \[none, baraa, client\], default: none \}/);
  for (const name of ["rewrite", "adopt"]) assert.match(form, new RegExp(`\\n      ${name}: \\{[^}]*type: boolean, default: false \\}`));
});

test("one run at a time, waiting its turn: a second start never runs beside the first, and none is thrown away", () => {
  const head = y.slice(0, y.indexOf("\njobs:\n"));
  assert.match(head, /\nconcurrency:\n  group: blog-weekly\n  queue: max\n/);
  assert.doesNotMatch(y, /cancel-in-progress/);
  assert.equal((y.match(/\n\s*concurrency:/g) || []).length, 1, "no job sets a rule of its own");
});

test("the job that holds the model holds no deploy key, no GoHighLevel key, and cannot write to the repository", () => {
  const w = job("write");
  assert.doesNotMatch(w, /CLOUDFLARE_API_TOKEN|GHL_TOKEN|contents: write|wrangler|run-ship|data\.mjs save/);
  assert.match(w, /\n    permissions:\n      contents: read\n/);
  assert.deepEqual(secretsIn(w), ["APIFY_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]);
  // the step that runs the model: its two keys, and nothing else is handed to it
  const model = step(w, "run-write.mjs");
  assert.deepEqual(envKeys(model).sort(), ["APIFY_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"]);
  assert.doesNotMatch(model, /github\.token|GH_TOKEN/);
  assert.match(model, /run: CLAUDE_BIN="\$RUNNER_TEMP\/cc\/bin\/claude" node blog\/run-write\.mjs blog-data handoff\n/);
  assert.match(model, /\n        timeout-minutes: \d+\n/, "the step ends before the job does, so what was written is still handed over");
  // one fixed version of the tool, installed the way the client build installs it
  assert.match(w, /npm i -g --prefix "\$RUNNER_TEMP\/cc" --cache "\$RUNNER_TEMP\/cc-cache" --no-audit --no-fund @anthropic-ai\/claude-code@2\.1\.337 /);
  // what it wrote is handed over whatever happened, as plain files at the top of the artifact
  const hand = step(w, "upload-artifact");
  assert.match(hand, /if: always\(\)/);
  assert.match(hand, /\n          name: handoff\n/);
  assert.match(hand, /\n          path: handoff\/\*\n/);
  inOrder(w, ["data.mjs get blog-data", "run-write.mjs", "upload-artifact"]);
});

test("the jobs that hold the deploy key and the GoHighLevel key have no model in them", () => {
  for (const name of ["who", "ship", "notify-failure"]) assert.doesNotMatch(job(name), /claude|anthropic|run-write|ask\.mjs/i, name);
  assert.deepEqual(secretsIn(job("who")), ["GHL_TOKEN"]);
  assert.deepEqual(secretsIn(job("ship")), ["CLOUDFLARE_API_TOKEN", "GHL_TOKEN"]);
  assert.deepEqual(secretsIn(job("notify-failure")), ["GHL_TOKEN"]);
  assert.deepEqual(secretsIn(y), ["APIFY_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "CLOUDFLARE_API_TOKEN", "GHL_TOKEN"], "four keys in the whole file");
  // a key sits on the one step that needs it, never on a whole job or the whole file
  const top = y.slice(0, y.indexOf("\njobs:\n"));
  assert.doesNotMatch(top, /secrets\.|github\.token/);
  for (const name of JOBS) {
    const j = job(name), before = j.slice(0, j.indexOf("\n    steps:\n"));
    assert.doesNotMatch(before, /secrets\.|github\.token/, name);
  }
  // only the jobs that save data may write to the repository
  assert.match(job("who"), /\n    permissions:\n      contents: read\n/);
  assert.match(job("ship"), /\n    permissions:\n      contents: write\n/);
  assert.match(job("notify-failure"), /\n    permissions:\n      contents: write\n/);
  assert.doesNotMatch(y, /\n\s+(?:actions|id-token|pull-requests|issues|packages|deployments): /, "and nothing else is asked of GitHub");
});

test("nothing from outside is written into a command: values reach scripts through the environment only", () => {
  const runs = runBlocks(y);
  assert.ok(runs.length >= 12);
  for (const r of runs) assert.doesNotMatch(r, /\$\{\{/, r.trim().slice(0, 80));
  assert.doesNotMatch(y, /set -[a-wyz]*x|set -o xtrace/, "and no step prints its own commands");
  // the form's answers reach the who job only, and every later job takes what the who job worked out
  const first = step(job("who"), "run-ship.mjs who");
  for (const [key, from] of [["BLOG_CLIENT", "inputs.client"], ["BLOG_MODE", "inputs.mode"], ["BLOG_REWRITE", "inputs.rewrite"], ["BLOG_ADOPT", "inputs.adopt"], ["BLOG_SIGNAL", "inputs.signal"]]) assert.match(first, new RegExp(`\\n          ${key}: \\$\\{\\{ ${from.replace(".", "\\.")} \\}\\}\\n`));
  assert.match(first, /run: node blog\/run-ship\.mjs who "\$GITHUB_OUTPUT"\n/);
  assert.equal((y.match(/inputs\./g) || []).length, 5, "the form is read in that one step");
  for (const name of ["write", "ship", "notify-failure"]) {
    const j = job(name);
    assert.match(j, /\n      BLOG_DOMAINS: \$\{\{ needs\.who\.outputs\.domains \}\}\n/, name);
    assert.match(j, /\n      BLOG_MODE: \$\{\{ needs\.who\.outputs\.mode \}\}\n/, name);
  }
  assert.match(job("write"), /\n      BLOG_REWRITE: \$\{\{ needs\.who\.outputs\.rewrite \}\}\n/);
  assert.match(job("write"), /\n      BLOG_ADOPT: \$\{\{ needs\.who\.outputs\.adopt \}\}\n/);
  assert.match(job("ship"), /\n      BLOG_ADOPT: \$\{\{ needs\.who\.outputs\.adopt \}\}\n/);
  assert.match(job("ship"), /\n      BLOG_SIGNAL: \$\{\{ needs\.who\.outputs\.signal \}\}\n/);
  // what started the run, for every job
  const top = y.slice(0, y.indexOf("\njobs:\n"));
  assert.match(top, /\n  BLOG_EVENT: \$\{\{ github\.event_name \}\}\n/);
  assert.match(top, /\n  BLOG_CRON: \$\{\{ github\.event\.schedule \}\}\n/);
  // and the who job hands on all six answers
  for (const name of ["domains", "mode", "rewrite", "adopt", "signal", "last"]) assert.match(job("who"), new RegExp(`\\n      ${name}: \\$\\{\\{ steps\\.who\\.outputs\\.${name} \\}\\}\\n`));
});

test("ship: take in, build, save, and only then deploy, prove and tell, with the last save and the notes kept whatever happens", () => {
  const s = job("ship");
  inOrder(s, ["data.mjs get blog-data", "name: handoff", "run-ship.mjs take blog-data incoming", "run-ship.mjs render blog-data blog-worker/dist", 'data.mjs save blog-data "taken in and built"', "run-ship.mjs before", "run-ship.mjs key", "wrangler@4 deploy", "run-ship.mjs prove blog-data", "wrangler@4 rollback", "run-ship.mjs rolled yes", "run-ship.mjs rolled no", "run-ship.mjs signal blog-data", 'data.mjs save blog-data "after the deploy"', "name: evidence"]);
  // it runs when the write job stopped (what was written is still taken in), never when the who job did
  assert.match(s, /\n    needs: \[who, write\]\n    if: \$\{\{ !cancelled\(\) && needs\.who\.result == 'success' \}\}\n/);
  // a missing handoff is an empty one, not a stop
  assert.match(step(s, "name: handoff"), /continue-on-error: true/);
  assert.match(step(s, "run-ship.mjs take"), /mkdir -p incoming/);
  // both saves, the notes and the pictures happen whatever the steps before them did
  for (const needle of ['data.mjs save blog-data "taken in and built"', 'data.mjs save blog-data "after the deploy"', "name: evidence", "name: pictures"]) assert.match(step(s, needle), /\n        if: always\(\)\n/, needle);
  // the steps of one run share one notes folder, and the browser check keeps its pictures
  assert.match(s, /\n      BLOG_NOTES: \$\{\{ github\.workspace \}\}\/blog-notes\n/);
  assert.match(s, /\n      BLOG_SHOTS: \$\{\{ github\.workspace \}\}\/blog-shots\n/);
  assert.match(step(s, "name: evidence"), /\n          path: blog-notes\/\*\n/);
  assert.match(step(s, "name: pictures"), /\n          path: blog-shots\/\*\n/);
});

test("ship: nothing is deployed or announced unless the build said deploy, and the proof follows every deploy that was tried", () => {
  const s = job("ship");
  assert.match(step(s, "run-ship.mjs render"), /\n        id: render\n/);
  // With no status word in it, a step's condition also asks that every step before it went well.
  for (const needle of ["wrangler@4 deploy", "run-ship.mjs signal"]) {
    const one = step(s, needle);
    assert.match(one, /\n        if: steps\.render\.outputs\.deploy == 'true'\n/, needle);
    assert.doesNotMatch(one, /always\(\)|failure\(\)|cancelled\(\)|continue-on-error/, needle);
  }
  // The proof runs whenever the deploy step ran to an end, also when its command stopped: the new version may be live all
  // the same, and a home page it broke has to be seen. It never runs when the deploy step was skipped.
  const proof = step(s, "run-ship.mjs prove");
  assert.match(proof, /\n        if: \$\{\{ !cancelled\(\) && \(steps\.deploy\.outcome == 'success' \|\| steps\.deploy\.outcome == 'failure'\) \}\}\n/);
  assert.doesNotMatch(proof, /always\(\)|failure\(\)|continue-on-error/);
  assert.equal(steps(s).filter((one) => one.includes("wrangler@4")).length, 2, "the deploy step and the proof step, and no other step touches the Worker");
});

test("ship: each client's routes are looked at (dry) or set (preview, live) after the build is saved and before the deploy, with the Cloudflare key only, and never stop the job", () => {
  const s = job("ship");
  inOrder(s, ['data.mjs save blog-data "taken in and built"', "run: node blog/routes.mjs", "wrangler@4 deploy"]);
  const r = step(s, "node blog/routes.mjs");
  assert.deepEqual(envKeys(r), ["CLOUDFLARE_API_TOKEN"]);
  assert.match(r, /\n        continue-on-error: true\n/);
  assert.match(r, /\n        timeout-minutes: \d+\n/);
  // like the deploy after it, it runs only when every step before it went well
  assert.doesNotMatch(r, /\n        if: /);
  assert.match(r, /\n        run: node blog\/routes\.mjs\n/);
});

test("ship: the deploy reads the live version first, hands the preview key over in a file, and removes that file", () => {
  const d = step(job("ship"), "wrangler@4 deploy");
  assert.match(d, /\n        id: deploy\n/);
  assert.deepEqual(envKeys(d), ["CLOUDFLARE_API_TOKEN"]);
  inOrder(d, ["tr -d '[:space:]'", 'run-ship.mjs before "$GITHUB_OUTPUT"', 'run-ship.mjs key "$RUNNER_TEMP/blog-key.json"', 'wrangler@4 deploy --config blog-worker/wrangler.jsonc --secrets-file "$RUNNER_TEMP/blog-key.json"', 'rm -f "$RUNNER_TEMP/blog-key.json"', 'exit "$rc"']);
  assert.doesNotMatch(d, /--var\b|PREVIEW_KEY|echo .*KEY|cat .*blog-key/, "the key is never on a command line and never printed");
  // a step that stops at once on a failed read, so no deploy starts without a way back
  assert.match(d, /\n          set -e\n/);
  assert.doesNotMatch(job("ship"), /wrangler@4 (?:pages|secret|versions|delete|route)/);
  assert.match(y.slice(0, y.indexOf("\njobs:\n")), /\n  CLOUDFLARE_ACCOUNT_ID: 112b9ef02ba28c6d9154166325dcbebb\n/);
});

test("ship: a failed home page takes the Worker back to the version read before the deploy, says how that went, and fails the job", () => {
  const p = step(job("ship"), "run-ship.mjs prove");
  assert.deepEqual(envKeys(p).sort(), ["BLOG_DEPLOY", "BLOG_PREV", "CLOUDFLARE_API_TOKEN"]);
  assert.match(p, /\n          BLOG_PREV: \$\{\{ steps\.deploy\.outputs\.prev \}\}\n/);
  // how the deploy step ended: only a deploy that finished moves a week
  assert.match(p, /\n          BLOG_DEPLOY: \$\{\{ steps\.deploy\.outcome \}\}\n/);
  inOrder(p, ["rc=0; node blog/run-ship.mjs prove blog-data || rc=$?", 'if [ "$rc" = 3 ]; then', 'if [ -n "$BLOG_PREV" ] && npx --yes wrangler@4 rollback "$BLOG_PREV" --config blog-worker/wrangler.jsonc --message ', "node blog/run-ship.mjs rolled yes", "else", "node blog/run-ship.mjs rolled no", "exit 1", 'exit "$rc"']);
  // never "the version before the newest": after one deploy was taken back, that one is the bad one
  assert.equal((p.match(/wrangler@4 rollback/g) || []).length, 1);
  assert.match(p, /wrangler@4 rollback "\$BLOG_PREV" /);
});

test("ship: the client is told last, by the step that holds the GoHighLevel key", () => {
  const s = job("ship");
  const t = step(s, "run-ship.mjs signal");
  assert.deepEqual(envKeys(t).sort(), ["CLOUDFLARE_API_TOKEN", "GHL_TOKEN"]);
  assert.equal(steps(s).filter((one) => one.includes("secrets.GHL_TOKEN")).length, 1, "the GoHighLevel key is on that step alone");
  assert.ok(s.indexOf("run-ship.mjs signal") > s.indexOf("run-ship.mjs prove"));
  // the build and the proof never hold it
  for (const needle of ["run-ship.mjs take", "run-ship.mjs render", "wrangler@4 deploy", "run-ship.mjs prove"]) assert.doesNotMatch(step(s, needle), /GHL_TOKEN/, needle);
});

test("the alerts job runs after every run, knows how each job ended, and saves what it raised", () => {
  const n = job("notify-failure");
  assert.match(n, /\n    needs: \[who, write, ship\]\n    if: always\(\)\n/);
  assert.match(n, /\n      BLOG_LAST_RUN: \$\{\{ needs\.who\.outputs\.last \}\}\n/);
  assert.match(n, /\n      BLOG_RESULTS: '\{"who":"\$\{\{ needs\.who\.result \}\}","write":"\$\{\{ needs\.write\.result \}\}","ship":"\$\{\{ needs\.ship\.result \}\}"\}'\n/);
  assert.match(n, /\n      BLOG_NOTES: \$\{\{ github\.workspace \}\}\/blog-notes\n/);
  inOrder(n, ["data.mjs get blog-data", "name: evidence", "run-ship.mjs fail blog-data", 'data.mjs save blog-data "alerts"']);
  assert.match(step(n, "name: evidence"), /continue-on-error: true/);
  assert.match(step(n, "name: evidence"), /\n          path: blog-notes$/, "into the folder the alerts step reads");
  assert.deepEqual(envKeys(step(n, "run-ship.mjs fail")), ["GHL_TOKEN"]);
  assert.match(step(n, 'data.mjs save blog-data "alerts"'), /\n        if: always\(\)\n/);
});

// The repository's own rules for the files a run keeps (test/workflows.test.mjs, written after the storage filled up
// and every run died on it): each is deleted after one day, a failed handoff upload fails its job because the next job
// needs it, and no other failed upload ever fails a job. The names are the repository's own, so those rules apply.
test("the files a run keeps: three, each for one day; only a failed handoff upload fails its job", () => {
  const ups = JOBS.flatMap((name) => steps(job(name)).filter((one) => one.includes("actions/upload-artifact@")).map((one) => [name, one]));
  assert.deepEqual(ups.map(([name, one]) => `${name}:${one.match(/\n          name: ([a-z-]+)\n/)[1]}`), ["write:handoff", "ship:evidence", "ship:pictures"]);
  for (const [, one] of ups) {
    assert.match(one, /\n          retention-days: 1\n/);
    assert.match(one, /\n          if-no-files-found: ignore\n/, "a run with nothing to keep is not a failed run");
    assert.match(one, /\n        if: always\(\)\n/);
  }
  const [hand, notes, shots] = ups.map(([, one]) => one);
  assert.doesNotMatch(hand, /continue-on-error/);
  for (const one of [notes, shots]) assert.match(one, /\n        continue-on-error: true\n/);
  // and what is kept is fetched under the same names
  const downs = JOBS.flatMap((name) => steps(job(name)).filter((one) => one.includes("actions/download-artifact@")).map((one) => `${name}:${one.match(/\n          name: ([a-z-]+)\n/)[1]}`));
  assert.deepEqual(downs, ["ship:handoff", "notify-failure:evidence"]);
});

test("the saved data is fetched and saved by the one script that knows the branch rules, with the run's own token on that step only", () => {
  assert.doesNotMatch(y, /ref: blog-data|git (?:push|clone|commit|init)|extraheader|base64/, "no step does git by hand");
  const gets = y.match(/node blog\/data\.mjs get blog-data\n/g) || [], saves = y.match(/node blog\/data\.mjs save blog-data "[a-z ]+"\n/g) || [];
  assert.equal(gets.length, 3, "write, ship and the alerts job each fetch it");
  assert.equal(saves.length, 3, "ship saves twice and the alerts job once");
  let tokens = 0;
  for (const name of JOBS) for (const one of steps(job(name))) {
    if (!one.includes("github.token")) continue;
    tokens++;
    assert.match(one, /node blog\/data\.mjs (?:get|save) blog-data/, "the token is only on a data step");
    assert.deepEqual(envKeys(one), ["GH_TOKEN"]);
  }
  assert.equal(tokens, 6);
  // the code itself is checked out without a token left behind
  const checkouts = y.match(/uses: actions\/checkout@v4\n\s+with: \{ persist-credentials: false \}/g) || [];
  assert.equal(checkouts.length, 4);
  assert.equal((y.match(/actions\/checkout/g) || []).length, 4);
});

test("every job has an end: a time limit, a fixed machine, and actions at a fixed major version", () => {
  for (const name of JOBS) {
    const j = job(name);
    assert.match(j, /\n    runs-on: ubuntu-24\.04\n/, name);
    assert.match(j, /\n    timeout-minutes: \d+\n/, name);
  }
  for (const m of y.matchAll(/uses: ([^\s]+)/g)) assert.match(m[1], /^actions\/(?:checkout|setup-node|upload-artifact|download-artifact)@v4$/, m[1]);
  assert.equal((y.match(/node-version: 22/g) || []).length, 4);
  // the three Monday starts are an hour or more apart: the write job's own limit keeps the first out of the second's way
  const limit = Number(job("write").match(/\n    timeout-minutes: (\d+)\n/)[1]);
  assert.ok(limit <= 60, String(limit));
});

test("the trigger file holds the form's five answers and a counter, and the who job accepts it", async () => {
  const t = JSON.parse(fs.readFileSync(new URL("../blog/trigger.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(t).sort(), ["adopt", "client", "mode", "rewrite", "run", "signal"]);
  assert.ok(Number.isInteger(t.run) && t.run >= 0);
  // every client's contact answers with the blog tag, so "all" means all of the list
  const res = await who({ event: "push", trigger: t, clients: readClients(), call: async () => ({ contact: { id: "x", tags: [TAGS.weekly] } }) });
  assert.ok(["dry", "preview", "live"].includes(res.mode));
  assert.equal(res.last, true);
});
