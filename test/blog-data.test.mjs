// The saved blog data: fetched from its own branch and saved back (blog/data.mjs).
// Real git against a bare repository in a temp folder, so the branch rules are git's own and not a stand-in's.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getData, saveData } from "../blog/data.mjs";
import { DATA_BRANCH } from "../blog/config.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "blog-data-"));
const git = (cwd, ...args) => { const r = spawnSync("git", args, { cwd, encoding: "utf8" }); return { code: r.status, out: String(r.stdout || "").trim() }; };
const quick = { wait: async () => {}, log: () => {} };
const WEEK_FILE = path.join("acmetint.example", "weeks", "2026-12-07.json");

// GitHub, as far as git can tell: a bare repository on disk, reached by a file address.
function origin() {
  const dir = path.join(tmp(), "origin.git");
  fs.mkdirSync(dir);
  git(dir, "init", "--bare", "-q");
  return {
    dir, url: pathToFileURL(dir).href,
    head: () => git(dir, "rev-parse", "-q", "--verify", `refs/heads/${DATA_BRANCH}`).out,
    show: (file) => git(dir, "show", `${DATA_BRANCH}:${file.split(path.sep).join("/")}`).out,
    count: () => Number(git(dir, "rev-list", "--count", DATA_BRANCH).out || 0),
    branches: () => git(dir, "for-each-ref", "--format=%(refname)").out.split("\n").filter(Boolean),
  };
}
const put = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
const folder = () => path.join(tmp(), "data");

test("a repository with no blog-data branch yet gives an empty folder that will start the branch", async () => {
  const o = origin(), dir = folder();
  assert.equal(await getData({ dir, remote: o.url, ...quick }), "new");
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n !== ".git"), []);
  assert.equal(git(dir, "symbolic-ref", "--short", "HEAD").out, DATA_BRANCH);
  assert.equal(git(dir, "remote", "get-url", "origin").out, o.url);
  assert.deepEqual(o.branches(), [], "fetching writes nothing to GitHub");
});

test("what one run saves, the next run reads, and its own change lands on top", async () => {
  const o = origin(), one = folder(), two = folder();
  await getData({ dir: one, remote: o.url, ...quick });
  put(one, WEEK_FILE, '{"state":"written"}\n');
  assert.equal(await saveData({ dir: one, message: "taken in and built", ...quick }), "saved");
  assert.deepEqual(o.branches(), [`refs/heads/${DATA_BRANCH}`]);
  assert.equal(o.show(WEEK_FILE), '{"state":"written"}');
  assert.match(o.show("README.md"), /weekly blog/);
  assert.equal(git(o.dir, "log", "-1", "--format=%an <%ae> | %cn <%ce> | %s", DATA_BRANCH).out, "lumen-demo-bot <bot@lumennyc.studio> | lumen-demo-bot <bot@lumennyc.studio> | blog: taken in and built");

  assert.equal(await getData({ dir: two, remote: o.url, ...quick }), "fetched");
  assert.equal(fs.readFileSync(path.join(two, WEEK_FILE), "utf8"), '{"state":"written"}\n');
  put(two, WEEK_FILE, '{"state":"signalled"}\n');
  fs.rmSync(path.join(two, "README.md"));
  assert.equal(await saveData({ dir: two, message: "after the deploy\n\nwith a second paragraph", ...quick }), "saved");
  assert.equal(o.show(WEEK_FILE), '{"state":"signalled"}');
  assert.equal(o.count(), 2);
  assert.equal(git(o.dir, "log", "-1", "--format=%B", DATA_BRANCH).out, "blog: after the deploy with a second paragraph", "the message is one line, whatever was handed in");
  assert.equal(git(o.dir, "show", `${DATA_BRANCH}:README.md`).code, 128, "a file taken away is taken away on the branch, and the note is not put back");
});

test("the bot's commit is its own: unsigned whatever the machine's settings say, with a message of bounded length", async () => {
  const o = origin(), dir = folder();
  await getData({ dir, remote: o.url, ...quick });
  put(dir, WEEK_FILE, "{}\n");
  // A machine set to sign every commit, with a signing program that always fails.
  const n = /^\d+$/.test(process.env.GIT_CONFIG_COUNT || "") ? Number(process.env.GIT_CONFIG_COUNT) : 0;
  const machine = { ...process.env, GIT_CONFIG_COUNT: String(n + 3), [`GIT_CONFIG_KEY_${n}`]: "commit.gpgsign", [`GIT_CONFIG_VALUE_${n}`]: "true", [`GIT_CONFIG_KEY_${n + 1}`]: "gpg.format", [`GIT_CONFIG_VALUE_${n + 1}`]: "openpgp", [`GIT_CONFIG_KEY_${n + 2}`]: "gpg.program", [`GIT_CONFIG_VALUE_${n + 2}`]: "false" };
  assert.equal(await saveData({ dir, message: "word ".repeat(60), env: machine, ...quick }), "saved");
  assert.equal(git(o.dir, "log", "-1", "--format=%G?", DATA_BRANCH).out, "N", "no signature on it");
  const subject = git(o.dir, "log", "-1", "--format=%s", DATA_BRANCH).out;
  assert.ok(subject.startsWith("blog: word word") && subject.endsWith(" ...") && subject.length <= 106, subject);
});

test("a save with nothing changed pushes nothing, and a first run with nothing to keep starts no branch", async () => {
  const o = origin(), dir = folder();
  await getData({ dir, remote: o.url, ...quick });
  assert.equal(await saveData({ dir, message: "nothing happened", ...quick }), "nothing to save");
  assert.deepEqual(o.branches(), []);

  put(dir, WEEK_FILE, "{}\n");
  assert.equal(await saveData({ dir, message: "first", ...quick }), "saved");
  const at = o.head();
  assert.equal(await saveData({ dir, message: "again", ...quick }), "nothing to save");
  assert.equal(o.head(), at);
  assert.equal(o.count(), 1);
});

test("a repository that cannot be read is never taken for one with no posts yet", async () => {
  const dir = folder(), waits = [];
  const gone = pathToFileURL(path.join(tmp(), "gone.git")).href;
  await assert.rejects(getData({ dir, remote: gone, tries: 3, log: () => {}, wait: async (ms) => { waits.push(ms); } }), { message: "the saved blog data could not be read from GitHub (git answered 128)" });
  assert.deepEqual(waits, [2000, 4000], "asked three times, with a pause before each new try");
  assert.equal(fs.existsSync(dir), false, "and no empty folder is left behind to be mistaken for no data");
});

test("a fetch that breaks half way leaves no folder, and is tried again", async () => {
  const dir = folder(), asked = [];
  let clones = 0;
  const run = (args) => {
    asked.push(args[0]);
    if (args[0] === "ls-remote") return { status: 0, stdout: `abc\trefs/heads/${DATA_BRANCH}\n`, stderr: "" };
    if (args[0] === "clone") { clones++; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "half.json"), "{"); return { status: clones < 3 ? 128 : 0, stdout: "", stderr: "fatal: early EOF" }; }
    return { status: 0, stdout: "", stderr: "" };
  };
  assert.equal(await getData({ dir, remote: "https://github.com/acme/site.git", run, ...quick }), "fetched");
  assert.deepEqual(asked, ["ls-remote", "clone", "ls-remote", "clone", "ls-remote", "clone"]);

  clones = -10;
  const other = folder();
  const broken = (args) => (args[0] === "clone" ? (fs.mkdirSync(other, { recursive: true }), fs.writeFileSync(path.join(other, "half.json"), "{"), { status: 128, stdout: "", stderr: "" }) : run(args));
  await assert.rejects(getData({ dir: other, remote: "https://github.com/acme/site.git", run: broken, ...quick }), /could not be read from GitHub \(git answered 128\)/);
  assert.equal(fs.existsSync(other), false);
});

test("an answer that is neither yes nor a clean no is not read as no branch", async () => {
  // git says 2 only for "the repository was read and holds no such branch". Anything listed with it is not that.
  const dir = folder();
  const run = (args) => (args[0] === "ls-remote" ? { status: 2, stdout: `abc\trefs/heads/${DATA_BRANCH}\n`, stderr: "" } : { status: 0, stdout: "", stderr: "" });
  await assert.rejects(getData({ dir, remote: "https://github.com/acme/site.git", run, ...quick }), /could not be read from GitHub/);
  const dead = () => ({ status: null, stdout: "", stderr: "" });   // git could not be started, or ran out of time
  await assert.rejects(getData({ dir, remote: "https://github.com/acme/site.git", run: dead, ...quick }), { message: "the saved blog data could not be read from GitHub (git gave no answer)" });
  assert.equal(fs.existsSync(dir), false);
});

test("a folder that already holds something is not fetched into", async () => {
  const o = origin(), dir = folder();
  put(dir, "left-over.json", "{}");
  await assert.rejects(getData({ dir, remote: o.url, ...quick }), /the data folder already holds something, so nothing was fetched into it/);
  assert.deepEqual(fs.readdirSync(dir), ["left-over.json"]);
});

test("a commit whose push failed goes out with the next save", async () => {
  const o = origin(), dir = folder(), waits = [];
  await getData({ dir, remote: o.url, ...quick });
  put(dir, WEEK_FILE, '{"state":"proven"}\n');
  fs.renameSync(o.dir, `${o.dir}.away`);
  await assert.rejects(saveData({ dir, message: "one", tries: 2, log: () => {}, wait: async (ms) => { waits.push(ms); } }), /^Error: the blog data could not be saved to GitHub \(git answered \d+\)$/);
  assert.deepEqual(waits, [2000]);
  fs.renameSync(`${o.dir}.away`, o.dir);
  assert.equal(await saveData({ dir, message: "two", ...quick }), "saved");
  assert.equal(o.show(WEEK_FILE), '{"state":"proven"}');
  assert.equal(o.count(), 1);
});

test("when the branch moved on since the fetch, the save stops and nothing is forced", async () => {
  const o = origin(), seed = folder(), one = folder(), two = folder();
  await getData({ dir: seed, remote: o.url, ...quick });
  put(seed, WEEK_FILE, '{"state":"written"}\n');
  await saveData({ dir: seed, message: "seed", ...quick });
  await getData({ dir: one, remote: o.url, ...quick });
  await getData({ dir: two, remote: o.url, ...quick });
  put(two, WEEK_FILE, '{"state":"signalled"}\n');
  await saveData({ dir: two, message: "the run that finished", ...quick });
  put(one, WEEK_FILE, '{"state":"written","reason":"stale"}\n');
  await assert.rejects(saveData({ dir: one, message: "a stale run", ...quick }), /the blog data could not be saved to GitHub/);
  assert.equal(o.show(WEEK_FILE), '{"state":"signalled"}');
  assert.equal(o.count(), 2);
});

test("a folder that was never fetched is left alone by a save, also when it sits inside another repository", async () => {
  assert.equal(await saveData({ dir: path.join(tmp(), "nothing-here"), message: "x", ...quick }), "nothing to save");
  // The data folder sits inside the code's own checkout. Git must never walk up into that repository.
  const outer = tmp();
  git(outer, "init", "-q", "-b", "main");
  put(outer, path.join("blog-data", "a.json"), "{}");
  assert.equal(await saveData({ dir: path.join(outer, "blog-data"), message: "x", ...quick }), "nothing to save");
  assert.equal(git(outer, "rev-parse", "-q", "--verify", "HEAD").code, 1, "no commit was made in the outer repository");
  assert.equal(git(outer, "diff", "--cached", "--name-only").out, "", "and nothing was staged there");
});

test("the token rides in git's own settings for the one host, never on a command line and never in a reason", async () => {
  const TOKEN = "ghs_secretTOKEN1234567890", b64 = Buffer.from(`x-access-token:${TOKEN}`).toString("base64");
  const seen = [], logged = [];
  const run = (args, opts) => { seen.push({ args, env: opts.env }); return { status: args[0] === "ls-remote" ? 128 : 0, stdout: "", stderr: `fatal: unable to access, header was AUTHORIZATION: basic ${b64} for ${TOKEN}` }; };
  const machine = { PATH: "/usr/bin", GH_TOKEN: TOKEN };
  await assert.rejects(getData({ dir: folder(), remote: "https://github.com/acme/site.git", token: ` ${TOKEN}\n`, env: machine, run, tries: 1, wait: async () => {}, log: (m) => logged.push(m) }), (e) => {
    assert.equal(e.message, "the saved blog data could not be read from GitHub (git answered 128)");
    return true;
  });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].args, ["ls-remote", "--exit-code", "https://github.com/acme/site.git", `refs/heads/${DATA_BRANCH}`]);
  const env = seen[0].env;
  assert.equal(env.GIT_CONFIG_COUNT, "1");
  assert.equal(env.GIT_CONFIG_KEY_0, "http.https://github.com/.extraheader");
  assert.equal(env.GIT_CONFIG_VALUE_0, `AUTHORIZATION: basic ${b64}`);
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.GH_TOKEN, undefined, "git has no use for the variable itself");
  assert.deepEqual(machine, { PATH: "/usr/bin", GH_TOKEN: TOKEN }, "the caller's own environment is not touched");
  assert.ok(logged.length > 0, "what git said is kept for the job log");
  for (const text of [seen[0].args.join(" "), ...logged]) { assert.equal(text.includes(TOKEN), false); assert.equal(text.includes(b64), false); }
});

test("settings the machine already hands git through its environment are kept, and the header is added after them", async () => {
  const TOKEN = "ghs_secretTOKEN1234567890", b64 = Buffer.from(`x-access-token:${TOKEN}`).toString("base64");
  const machine = { PATH: "/usr/bin", GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "credential.interactive", GIT_CONFIG_VALUE_0: "never", GIT_CONFIG_KEY_1: "http.proxyauthmethod", GIT_CONFIG_VALUE_1: "basic" };
  const envs = [];
  const run = (args, opts) => { envs.push(opts.env); return { status: args[0] === "ls-remote" ? 2 : 0, stdout: "", stderr: "" }; };
  await getData({ dir: folder(), remote: "https://github.com/acme/site.git", token: TOKEN, env: machine, run, ...quick });
  assert.equal(envs[0].GIT_CONFIG_COUNT, "3");
  assert.deepEqual([envs[0].GIT_CONFIG_KEY_0, envs[0].GIT_CONFIG_VALUE_0, envs[0].GIT_CONFIG_KEY_1, envs[0].GIT_CONFIG_VALUE_1], ["credential.interactive", "never", "http.proxyauthmethod", "basic"]);
  assert.deepEqual([envs[0].GIT_CONFIG_KEY_2, envs[0].GIT_CONFIG_VALUE_2], ["http.https://github.com/.extraheader", `AUTHORIZATION: basic ${b64}`]);

  // With no token (a test, or a repository that needs none) git is given no header at all, and neither is another host.
  for (const [token, remote] of [["", "https://github.com/acme/site.git"], [TOKEN, "file:///tmp/acme/site.git"], [TOKEN, "http://github.com/acme/site.git"]]) {
    envs.length = 0;
    await getData({ dir: folder(), remote, token, env: machine, run, ...quick });
    assert.equal(envs[0].GIT_CONFIG_COUNT, "2", remote);
    assert.equal(envs[0].GIT_CONFIG_KEY_2, undefined, remote);
    assert.equal(JSON.stringify(envs[0]).includes(b64), false, remote);
  }
});

test("the command line: get, then save, with the repository taken from GitHub's own settings", () => {
  const script = fileURLToPath(new URL("../blog/data.mjs", import.meta.url));
  const base = tmp(), dir = path.join(tmp(), "blog-data");
  fs.mkdirSync(path.join(base, "acme", "site.git"), { recursive: true });
  git(path.join(base, "acme", "site.git"), "init", "--bare", "-q");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_SERVER_URL: `${pathToFileURL(base).href}/`, GITHUB_REPOSITORY: "acme/site" };
  const run = (args, over = {}) => spawnSync(process.execPath, [script, ...args], { env: { ...env, ...over }, encoding: "utf8" });

  const first = run(["get", dir]);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /no saved blog data yet/);
  put(dir, WEEK_FILE, '{"state":"written"}\n');
  const saved = run(["save", dir, "taken in and built"]);
  assert.equal(saved.status, 0, saved.stderr);
  assert.match(saved.stdout, /the blog data is saved/);
  assert.equal(git(path.join(base, "acme", "site.git"), "show", `${DATA_BRANCH}:acmetint.example/weeks/2026-12-07.json`).out, '{"state":"written"}');
  assert.match(run(["save", dir, "again"]).stdout, /nothing to save/);
  const again = run(["get", path.join(tmp(), "blog-data")]);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /the saved blog data is fetched/);

  const lost = run(["get", path.join(tmp(), "blog-data")], { GITHUB_REPOSITORY: "acme/gone" });
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /the blog data step stopped: the saved blog data could not be read from GitHub/);
  const unset = run(["get", path.join(tmp(), "blog-data")], { GITHUB_REPOSITORY: "" });
  assert.equal(unset.status, 1);
  assert.match(unset.stderr, /the repository is not set/);
  for (const args of [[], ["get"], ["save", dir], ["save", dir, " "], ["push", dir], ["get", dir, "extra"]]) assert.equal(run(args).status, 2, args.join(" "));
});
