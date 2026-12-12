// The ship turn: only one ship job at a time may pick the slug, draw from the shared picture library, deploy the demos
// site and push the demos branch. GitHub's own job queue (concurrency) did that before, but a queued job does nothing
// while it waits, so every turn began with about 35 seconds of setup (a runner, the tools, the demos copy, the library).
// On a busy evening that setup was paid in line by every demo (30 Nov 2026: 20 to 30 minutes from reply to link).
// Now each ship job sets itself up first, side by side with the others, and takes the turn only for the work that must
// not overlap.
//
// The turn is a branch on GitHub: ship-turn (ship-turn-test for dry runs). Taking it is a push that creates the branch,
// which GitHub accepts for one job only. Giving it back deletes the branch, only if it is still this job's own commit.
// Each turn's commit says which run holds it and since when, so a turn left behind by a job that died is taken over
// (a run that has ended, or one that has held it for STALE seconds), again only if nobody moved it in between.
// Git calls only; GitHub's API is asked only about a turn held for over 3 minutes (the API has an hourly limit).
//
// Usage: node scripts/turn.mjs take|give   env: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, DRY_RUN,
// RUNNER_TEMP. Tests: TURN_REMOTE (a local bare repo), TURN_STALE, TURN_POLL_MS, TURN_RUN_STATUS (a fixed run status).
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const REF = `refs/heads/${process.env.DRY_RUN === "true" ? "ship-turn-test" : "ship-turn"}`;
const STALE = Number(process.env.TURN_STALE || 900);
const POLL = Number(process.env.TURN_POLL_MS || 2500);
const REMOTE = process.env.TURN_REMOTE || `https://github.com/${process.env.GITHUB_REPOSITORY}`;
const RUN = `${process.env.GITHUB_RUN_ID || "local"}/${process.env.GITHUB_RUN_ATTEMPT || "1"}`;
const MINE = path.join(process.env.RUNNER_TEMP || "/tmp", "ship-turn.sha");
const auth = process.env.GH_TOKEN && !process.env.TURN_REMOTE
  ? ["-c", `http.https://github.com/.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${process.env.GH_TOKEN}`).toString("base64")}`] : [];
const git = (...a) => spawnSync("git", [...auth, ...a], { encoding: "utf8" });
const now = () => Math.round(Date.now() / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function holder() {
  const r = git("ls-remote", REMOTE, REF);
  if (r.status !== 0) return { error: (r.stderr || "").trim().slice(0, 200) };
  const sha = (r.stdout.split(/\s/)[0] || "").trim();
  if (!sha) return { sha: "" };
  const f = git("fetch", "-q", "--no-tags", "--depth", "1", REMOTE, REF);
  if (f.status !== 0) return { sha, run: "", since: now() }; // gone or moved in between: look again next time
  const m = git("log", "-1", "--format=%B", "FETCH_HEAD").stdout.match(/^ship turn (\d+|local)\/(\d+) (\d+)/);
  return m ? { sha, run: m[1], since: Number(m[3]) } : { sha, run: "", since: 0 }; // not a turn commit: treat as stale
}

function ended(run) {
  if (process.env.TURN_RUN_STATUS) return process.env.TURN_RUN_STATUS === "completed";
  if (!/^\d+$/.test(run) || !process.env.GH_TOKEN) return false;
  const r = spawnSync("gh", ["api", `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${run}`, "--jq", ".status"], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() === "completed";
}

async function take() {
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
  const env = { ...process.env, GIT_AUTHOR_NAME: "lumen-demo-bot", GIT_AUTHOR_EMAIL: "bot@lumennyc.studio", GIT_COMMITTER_NAME: "lumen-demo-bot", GIT_COMMITTER_EMAIL: "bot@lumennyc.studio" };
  const t0 = now();
  let mine = "", asked = {}, waitedFor = new Set(), errors = 0;
  for (;;) {
    // a fresh commit each try, so its time says when this job took the turn
    mine = execFileSync("git", ["commit-tree", tree, "-m", `ship turn ${RUN} ${now()}`], { encoding: "utf8", env }).trim();
    const push = git("push", "-q", REMOTE, `${mine}:${REF}`);
    if (push.status === 0) break;
    const h = holder();
    // nobody holds it, yet the push failed (or GitHub cannot be read): a real error, not a wait. 20 in a row stop the job.
    if (h.error || !h.sha) {
      if (++errors > 20) throw new Error(`cannot take the ship turn: ${h.error || (push.stderr || "").trim().slice(0, 200)}`);
      await sleep(errors === 1 ? 200 : POLL); continue;
    }
    errors = 0;
    if (h.run) waitedFor.add(h.run);
    const age = now() - h.since;
    let stale = age > STALE;
    if (!stale && age > 180 && h.run && (asked[h.sha] || 0) < now() - 60) { asked[h.sha] = now(); stale = ended(h.run); }
    if (stale) {
      const p = git("push", "-q", `--force-with-lease=${REF}:${h.sha}`, REMOTE, `${mine}:${REF}`);
      if (p.status === 0) { console.log(`took over a ship turn left by run ${h.run || "unknown"} (held ${age}s)`); break; }
    }
    await sleep(POLL + Math.floor(Math.random() * 1000));
  }
  fs.writeFileSync(MINE, mine);
  console.log(`ship turn taken after ${now() - t0}s${waitedFor.size ? `, behind ${waitedFor.size} other demo${waitedFor.size > 1 ? "s" : ""}` : ""}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "took=true\n");
}

function give() {
  if (!fs.existsSync(MINE)) { console.log("no ship turn to give back"); return; }
  const mine = fs.readFileSync(MINE, "utf8").trim();
  const r = git("push", "-q", `--force-with-lease=${REF}:${mine}`, REMOTE, `:${REF}`);
  fs.rmSync(MINE, { force: true });
  console.log(r.status === 0 ? "ship turn given back" : `ship turn not given back (taken over or already gone): ${(r.stderr || "").trim().slice(0, 200)}`);
}

const cmd = process.argv[2];
if (cmd === "take") await take();
else if (cmd === "give") give();
else { console.error("usage: turn.mjs take|give"); process.exit(2); }
