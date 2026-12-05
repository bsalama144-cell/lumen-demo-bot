// The saved blog data lives on its own branch of this repository (blog-data): every client's weeks, draft, pool of
// searches and saved look. Each job fetches the branch into a folder. The ship job and the alerts job save it back.
// Two rules, both about a client's posts staying up:
//   A repository that cannot be read is never taken for one with no posts yet. A build from an empty folder would
//   deploy the blog without its earlier posts, so anything but git's own "read, and no such branch" stops the job.
//   Nothing is ever forced onto the branch. A save that does not fit on top of what is there stops.
// Usage: node blog/data.mjs get <dir> | save <dir> <message>
// Environment: GITHUB_SERVER_URL and GITHUB_REPOSITORY (which repository), GH_TOKEN (the run's own GitHub token).
// The token reaches git through git's own settings in the environment, for the one host. It is never on a command
// line, never written into the folder, and never part of a reason.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { DATA_BRANCH } from "./config.mjs";
import { oneLine } from "./text.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOT = { name: "lumen-demo-bot", email: "bot@lumennyc.studio" };
const README = "Posts, drafts and week states of the weekly blog, one folder per client site.\nWritten by the blog-weekly runs. Do not edit by hand: a run reads this branch to know what is already written, deployed and announced.\n";

const git = (args, { cwd, env } = {}) => {
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
};

const cleanToken = (token) => String(token || "").replace(/\s+/g, "");
const basic = (token) => Buffer.from(`x-access-token:${token}`).toString("base64");

// What every git call of this file runs with: the bot's name on commits, no prompt, and the token as a header for the
// remote's own host only, and only over https. Settings the machine already hands git this way are kept: the header
// is added after them.
function gitEnv(base, token, remote) {
  const env = { ...base, GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: BOT.name, GIT_AUTHOR_EMAIL: BOT.email, GIT_COMMITTER_NAME: BOT.name, GIT_COMMITTER_EMAIL: BOT.email };
  delete env.GH_TOKEN;
  const t = cleanToken(token);
  let host = "";
  try { const u = new URL(String(remote)); if (u.protocol === "https:") host = u.origin; } catch { host = ""; }
  if (t && host) {
    const n = /^\d{1,3}$/.test(String(env.GIT_CONFIG_COUNT || "")) ? Number(env.GIT_CONFIG_COUNT) : 0;
    env[`GIT_CONFIG_KEY_${n}`] = `http.${host}/.extraheader`;
    env[`GIT_CONFIG_VALUE_${n}`] = `AUTHORIZATION: basic ${basic(t)}`;
    env.GIT_CONFIG_COUNT = String(n + 1);
  }
  return env;
}

// One git call. What git said goes to the job log with the token taken out. The reason holds git's exit code only.
function caller({ run, env, token, log }) {
  const t = cleanToken(token);
  const hide = (text) => (t ? String(text).split(t).join("***").split(basic(t)).join("***") : String(text));
  return (args, cwd) => {
    const r = run(args, { cwd, env }) || {};
    const status = Number.isInteger(r.status) ? r.status : null;
    const stdout = String(r.stdout || "");
    if (status !== 0) {
      const said = hide(String(r.stderr || "")).trim().split("\n").slice(-3).join(" | ");
      log(`git ${args.find((a) => !a.startsWith("-") && !a.includes("=")) || "?"} ${status === null ? "gave no answer" : `answered ${status}`}${said ? `: ${oneLine(said, 300)}` : ""}`);
    }
    return { status, stdout, why: status === null ? "git gave no answer" : `git answered ${status}` };
  };
}

// Fetches the branch into dir, which must not hold anything yet.
// "fetched": the branch is there. "new": the repository was read and holds no such branch, so dir starts it.
export async function getData({ dir, remote, branch = DATA_BRANCH, token = "", tries = 3, wait = sleep, run = git, env = process.env, log = (m) => console.error(m) }) {
  if (!dir || !remote) throw new Error("the data folder and the repository must both be named");
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error("the data folder already holds something, so nothing was fetched into it");
  const call = caller({ run, env: gitEnv(env, token, remote), token, log });
  const ref = `refs/heads/${branch}`;
  let why = "git gave no answer";
  for (let i = 0; i < tries; i++) {
    if (i) await wait(2000 * 2 ** (i - 1));
    const seen = call(["ls-remote", "--exit-code", remote, ref]);
    // git answers 2, and lists nothing, only when it read the repository and found no such branch.
    if (seen.status === 2 && !seen.stdout.trim()) {
      fs.mkdirSync(dir, { recursive: true });
      for (const args of [["init", "-q", "-b", branch], ["remote", "add", "origin", remote]]) {
        const made = call(args, dir);
        if (made.status !== 0) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error(`the data folder could not be started (${made.why})`); }
      }
      return "new";
    }
    if (seen.status !== 0) { why = seen.why; continue; }
    const got = call(["clone", "-q", "--depth", "1", "--single-branch", "--branch", branch, remote, dir]);
    if (got.status === 0) return "fetched";
    why = got.why;
    fs.rmSync(dir, { recursive: true, force: true });   // half a fetch must not look like data
  }
  throw new Error(`the saved blog data could not be read from GitHub (${why})`);
}

// Commits what changed in dir and pushes it on top of the branch. Never forced.
// "saved": the branch now holds it. "nothing to save": nothing changed, or dir is not a folder getData made.
export async function saveData({ dir, branch = DATA_BRANCH, token = "", message = "", tries = 4, wait = sleep, run = git, env = process.env, log = (m) => console.error(m) }) {
  // Only a folder with a repository of its own. The data folder sits inside the code's checkout, and git must never
  // walk up into that one.
  if (!dir || !fs.existsSync(path.join(dir, ".git"))) return "nothing to save";
  const plain = caller({ run, env: gitEnv(env, "", ""), token, log });
  const origin = plain(["remote", "get-url", "origin"], dir);
  if (origin.status !== 0) throw new Error(`the blog data could not be saved (${origin.why})`);
  const call = caller({ run, env: gitEnv(env, token, origin.stdout.trim()), token, log });
  const must = (args) => { const r = call(args, dir); if (r.status !== 0) throw new Error(`the blog data could not be saved (${r.why})`); return r.stdout.trim(); };
  const at = (name) => { const r = run(["rev-parse", "-q", "--verify", name], { cwd: dir, env: gitEnv(env, "", "") }) || {}; return r.status === 0 ? String(r.stdout || "").trim() : ""; };

  must(["add", "-A"]);
  if (must(["status", "--porcelain"])) {
    // The first commit of a new branch carries a note on what the branch is.
    if (!at("HEAD") && !fs.existsSync(path.join(dir, "README.md"))) { fs.writeFileSync(path.join(dir, "README.md"), README); must(["add", "-A"]); }
    // The bot's own commit, unsigned, whatever the machine's settings say.
    must(["-c", "commit.gpgsign=false", "commit", "-q", "-m", `blog: ${oneLine(message, 100) || "saved"}`]);
  }
  const head = at("HEAD");
  // A commit an earlier save could not push is still ahead of the branch, and goes out now.
  if (!head || head === at(`refs/remotes/origin/${branch}`)) return "nothing to save";
  let why = "git gave no answer";
  for (let i = 0; i < tries; i++) {
    if (i) await wait(2000 * 2 ** (i - 1));
    const pushed = call(["push", "-q", "origin", `HEAD:refs/heads/${branch}`], dir);
    if (pushed.status === 0) return "saved";
    why = pushed.why;
  }
  throw new Error(`the blog data could not be saved to GitHub (${why})`);
}

// ---------- the command line ----------

function remoteOf(env) {
  const server = String(env.GITHUB_SERVER_URL || "").trim().replace(/\/+$/, ""), repo = String(env.GITHUB_REPOSITORY || "").trim();
  if (!server || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo)) throw new Error("the repository is not set (GITHUB_SERVER_URL and GITHUB_REPOSITORY), so the saved blog data cannot be reached");
  return `${server}/${repo}.git`;
}

async function main() {
  const [cmd, dir, ...rest] = process.argv.slice(2);
  if (cmd === "get" && dir && !rest.length) {
    const how = await getData({ dir, remote: remoteOf(process.env), token: process.env.GH_TOKEN });
    console.log(how === "new" ? "no saved blog data yet: starting with an empty folder" : "the saved blog data is fetched");
    return;
  }
  if (cmd === "save" && dir && rest.length === 1 && rest[0].trim()) {
    const how = await saveData({ dir, token: process.env.GH_TOKEN, message: rest[0] });
    console.log(how === "saved" ? "the blog data is saved" : "nothing to save");
    return;
  }
  console.error("usage: node blog/data.mjs get <dir> | save <dir> <message>");
  process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`the blog data step stopped: ${oneLine(String((e && e.message) || e), 400)}`); process.exitCode = 1; });
}
