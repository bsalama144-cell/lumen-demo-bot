// When GitHub itself stops a demo, the demo starts again by itself. On 2026-12-18, 3:03 to 3:09 PM ET, github.com refused
// the bot's code downloads (refused connections, then 503) and two demos stopped before they were built: each one waited
// for a rerun by hand. notify-failure in build-demo.yml runs this first:
//   node scripts/retry.mjs >> "$GITHUB_OUTPUT"   prints started=true|false, and why=<GitHub's part of the demo-failed note>
// It asks GitHub which steps stopped this run attempt (plan). Only a step that talks to GitHub counts (GITHUB_STEPS), and
// only when it is what stopped the demo: a site the checks refused, a failed scrape, a demo that went out or a cancelled
// run never starts again. The same demo then starts again as a
// workflow_dispatch of build-demo.yml with the same inputs on the same branch, so a dry run stays a dry run and a real run
// stays real: 5 minutes later, and if GitHub fails that one too, once more 15 minutes after that (WAITS). After the third
// try, or when the next one cannot be started, nothing starts: the run tags demo-failed as before, GitHub's failure first.
// env: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_REF_NAME, GITHUB_API_URL, DRY_RUN, RETRY (0 on
// the first try), and the demo's inputs: CONTACT_ID, GOOGLE_LINK, BUSINESS_NAME, CITY, STATE, PHONE, TRADE, BASE_SLUG,
// FORCE_FAST_FAIL, TEST_GITHUB_FAILS. Tests: RETRY_WAIT_SCALE (0: no waiting).
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// Steps that only talk to GitHub: setting up the job, getting the code, Node, the caches and the files the jobs hand each
// other, waiting on the build, the ship turn, the demos and library copies, and saving the demo. A step that fails under
// continue-on-error is reported by GitHub as a success, so only steps that stopped their job are ever seen here.
export const GITHUB_STEPS = [
  /^Set up job$/,
  /^Run actions\/(checkout|setup-node|cache|download-artifact|upload-artifact)(\/[a-z]+)?@v\d+$/,
  /^(Wait for the build|Wait for the ship turn|Bring the demos copy up to date|Bring the library up to date|Save demo)$/,
  /^Stop as when GitHub refuses \(test only\)$/, // dry runs only (input test_github_fails)
];
export const TRIES = 3; // the first try and 2 more
export const WAITS = [300, 900]; // seconds before the second and the third try
export const DRY_WAIT = 10; // a dry run is a test: it starts again at once

// jobs: this attempt's jobs as GitHub's API gives them; retry: how many times this demo has already started again.
// One job decides: the build when it did not finish, otherwise ship (whose stop then has a cause of its own). In that job,
// the first step that failed is what stopped it: a step after it that runs anyway (if: always()) only failed because of
// it. A ship job that finished means the demo went out, or the contact said stop, so nothing starts again, and neither
// does a run with a job cancelled or out of time (no step failed there, GitHub did not refuse anything).
export function plan(jobs, { retry = 0, dryRun = false } = {}) {
  const others = jobs.filter((j) => j.name !== "notify-failure");
  const stopped = others.filter((j) => j.conclusion === "failure")
    .flatMap((j) => (j.steps || []).filter((s) => s.conclusion === "failure").map((s) => `${j.name}: ${s.name}`)).join("; ");
  const no = (note) => ({ again: false, why: "", stopped, note });
  if (others.some((j) => j.conclusion === "cancelled" || j.conclusion === "timed_out")) return no("a job was cancelled or ran out of time");
  const named = (n) => others.find((j) => j.name === n);
  if (named("ship")?.conclusion === "success") return no("ship finished: the demo went out, or the contact said stop");
  const build = named("build"); // missing from a rerun of only the failed jobs, when it had finished the first time
  const decides = !build || build.conclusion === "success" ? named("ship") : build;
  const first = (decides?.steps || []).find((s) => s.conclusion === "failure");
  if (!first) return no(`${decides?.name || "build"} stopped with no failed step (out of time, or a lost runner)`);
  if (!GITHUB_STEPS.some((re) => re.test(first.name))) return no(`${decides.name} stopped at a step that does not talk to GitHub`);
  const why = `GitHub failed (${decides.name}: ${first.name})`;
  if (retry + 1 >= TRIES) return { again: false, why: `${why} on all ${TRIES} tries`, stopped, note: "that was the last try" };
  return { again: true, wait: dryRun ? DRY_WAIT : WAITS[retry], next: retry + 1, why, stopped };
}

// the same demo again: the inputs build-demo.yml reads, its try number, on the branch this run ran on
export function dispatchBody(env, next) {
  const flag = (v) => (String(v) === "true" ? "true" : "false");
  return {
    ref: env.GITHUB_REF_NAME || "main",
    inputs: {
      contact_id: env.CONTACT_ID || "", google_link: env.GOOGLE_LINK || "", business_name: env.BUSINESS_NAME || "",
      city: env.CITY || "", state: env.STATE || "", phone: env.PHONE || "", trade: env.TRADE || "", slug: env.BASE_SLUG || "",
      dry_run: flag(env.DRY_RUN), force_fast_fail: flag(env.FORCE_FAST_FAIL),
      test_github_fails: /^[0-9]$/.test(env.TEST_GITHUB_FAILS || "") ? env.TEST_GITHUB_FAILS : "0", retry: String(next),
    },
  };
}

// one line for $GITHUB_OUTPUT: a line break would end the value and could start a key of its own
export const oneLine = (s) => String(s || "").replace(/[\r\n]+/g, " ").slice(0, 400);

async function main(env = process.env) {
  const api = env.GITHUB_API_URL || "https://api.github.com";
  const repo = env.GITHUB_REPOSITORY;
  const scale = env.RETRY_WAIT_SCALE === undefined ? 1 : Number(env.RETRY_WAIT_SCALE);
  const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000 * scale));
  const headers = { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "lumen-demo-bot" };
  const out = (started, why) => process.stdout.write(`started=${started}\nwhy=${oneLine(why)}\n`);
  const retry = /^[0-9]$/.test(env.RETRY || "") ? Number(env.RETRY) : 0;

  let jobs;
  try {
    const r = await fetch(`${api}/repos/${repo}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT || 1}/jobs?per_page=100`, { headers });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    jobs = (await r.json()).jobs || [];
  } catch (e) {
    console.error(`could not read which steps stopped this run (${e.message}), so the demo does not start again`);
    return out(false, "");
  }
  const p = plan(jobs, { retry, dryRun: env.DRY_RUN === "true" });
  console.error(`try ${retry + 1} of ${TRIES} stopped at: ${p.stopped || "no failed step"}`);
  if (!p.again) {
    console.error(`not starting again: ${p.note}`);
    return out(false, p.why);
  }
  console.error(`${p.why}: try ${p.next + 1} of ${TRIES} starts in ${p.wait} seconds`);
  await sleep(p.wait);
  const body = dispatchBody(env, p.next);
  let last = "";
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(`${api}/repos/${repo}/actions/workflows/build-demo.yml/dispatches`,
        { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 204 || r.status === 200) {
        console.error(`started try ${p.next + 1} of ${TRIES} on ${body.ref}`);
        return out(true, p.why);
      }
      last = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
      if (r.status >= 400 && r.status < 500 && r.status !== 429) break; // GitHub refused the request itself: asking again would not help
    } catch (e) { last = e.message; }
    if (i < 3) await sleep(20);
  }
  console.error(`could not start try ${p.next + 1}: ${last}`);
  return out(false, `${p.why}; the next try could not be started: ${last}`);
}

// run as a command (also through a link to the scripts folder, as the tests run it), not when imported
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) await main();
