// Old demos move to a second site when the demos site fills up (scripts/move-demos.mjs, move-demos.yml). Every text that
// went out points at the old address, so what matters here: that address must keep opening the same page.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { ROOT } from "./helpers/fixture.mjs";

const SCRIPT = path.join(ROOT, "scripts/move-demos.mjs");
const DAY = 86400, NOW = 1798560000; // 29 Dec 2026, 16:00 UTC
const FIRST = "https://demo.lumennyc.studio", SECOND = "https://demos.lumennyc.studio";
const write = (dir, files) => {
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
};
const read = (...p) => fs.readFileSync(path.join(...p), "utf8");
const list = (dir, at = "") => (fs.existsSync(path.join(dir, at)) ? fs.readdirSync(path.join(dir, at), { withFileTypes: true }) : [])
  .filter((e) => e.name !== ".git")
  .flatMap((e) => (e.isDirectory() ? list(dir, path.join(at, e.name)) : [path.join(at, e.name)])).sort();
const git = (dir, args, at) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8",
  env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: `${at} +0000`, GIT_COMMITTER_DATE: `${at} +0000` } : {}) } });
const save = (dir, msg, at) => { git(dir, ["add", "-A"]); git(dir, ["commit", "-qm", msg], at); };
const page = (slug) => `<title>${slug}</title><meta property="og:image" content="${FIRST}/${slug}/images/owner-1.webp"><link rel="canonical" href="${FIRST}/${slug}/"><body><img src="images/owner-1.webp?v=1"></body>`;
const demo = (slug, more = {}) => ({ "index.html": page(slug), "review/index.html": `<title>review ${slug}</title>`, "images/owner-1.webp": `photo of ${slug}`,
  "assets/fonts/inter.woff2": "INTER", "pics/1.jpg": "1", "pics/2.jpg": "2", "pics/3.jpg": "3", ".contact": `id-${slug}\n`, ...more });

// the demos branch: each demo saved on its own day, days before NOW
function branch(demos) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "movedemos-"));
  const dir = path.join(tmp, "demos-site"), second = path.join(tmp, "second-site"), plan = path.join(tmp, "plan.json");
  fs.mkdirSync(dir); fs.mkdirSync(second);
  git(dir, ["init", "-q"]);
  write(dir, { "README.md": "# demos\n" }); save(dir, "start", NOW - 90 * DAY);
  for (const [slug, [days, more]] of Object.entries(demos)) { write(path.join(dir, slug), demo(slug, more)); save(dir, `add demo ${slug}`, NOW - days * DAY); }
  return { tmp, dir, second, plan };
}
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args.map(String)], { encoding: "utf8", env: { ...process.env, MOVE_NOW: String(NOW) } });
const ok = (r) => { assert.equal(r.status, 0, r.stderr + r.stdout); return r; };
const slugs = (b) => Object.keys(JSON.parse(read(b.plan)).demos).sort();
const move = (b, days = 14, origin = SECOND) => {
  ok(run("plan", b.dir, days, b.plan)); ok(run("copy", b.dir, b.second, b.plan, origin)); return ok(run("leave", b.dir, b.plan, origin));
};

test("only demos nobody has changed for that many days are on the list", () => {
  const b = branch({ acme: [40], bolt: [15], cove: [13], dune: [2] });
  ok(run("plan", b.dir, 14, b.plan));
  assert.deepEqual(slugs(b), ["acme", "bolt"]);
});

test("an old demo a thread has just put right counts as new", () => {
  const b = branch({ acme: [40], bolt: [40] });
  write(path.join(b.dir, "acme"), { "images/logo.webp": "his own logo" }); save(b.dir, "acme: his logo", NOW - DAY);
  ok(run("plan", b.dir, 14, b.plan));
  assert.deepEqual(slugs(b), ["bolt"]);
});

test("what somebody put there by hand stays: a folder without a contact, and one with pages of its own", () => {
  // the shop of a paying client was up this way on 27 Dec 2026, and a trial site with service pages was made for it in November
  const b = branch({ acme: [40], shop: [40], trial: [40, { "junk-removal.html": "<title>junk removal</title>" }] });
  fs.rmSync(path.join(b.dir, "shop/.contact")); save(b.dir, "shop has no contact", NOW - 40 * DAY);
  const r = ok(run("plan", b.dir, 14, b.plan));
  assert.deepEqual(slugs(b), ["acme"]);
  assert.match(r.stdout, /put there by hand.*: shop, trial\n/);
});

test("the second site gets the whole demo, and the page names its new address", () => {
  const b = branch({ acme: [40] });
  move(b);
  assert.deepEqual(list(b.second), ["acme/.contact", "acme/assets/fonts/inter.woff2", "acme/images/owner-1.webp", "acme/index.html", "acme/review/index.html"]);
  assert.equal(read(b.second, "acme/index.html"), page("acme").replaceAll(FIRST, SECOND));
  assert.equal(read(b.second, "acme/images/owner-1.webp"), "photo of acme");
});

test("on the demos branch its contact stays, so the address is never given to someone else", () => {
  const b = branch({ acme: [40], cove: [3] });
  move(b);
  assert.equal(read(b.dir, "acme/.contact"), "id-acme\n");
  assert.ok(!fs.existsSync(path.join(b.dir, "acme/index.html")));
  const slug = (contact) => execFileSync("bash", [path.join(ROOT, "scripts/slug.sh"), "acme", contact, "Dayton"], { cwd: b.tmp, encoding: "utf8" }).trim();
  assert.equal(slug("id-acme"), "acme");
  assert.equal(slug("id-other"), "acmedayton");
  assert.deepEqual(list(path.join(b.dir, "cove")), Object.keys(demo("cove")).sort(), "a demo that is not on the list keeps every file");
});

test("text pictures stay where the old texts look for them, unless the text used its deployment's own address", () => {
  // the pages only use .webp, so a .jpg anywhere in a demo was made for a text (27 Dec 2026: three in one demo's images/)
  const b = branch({ acme: [40, { "images/text-1.jpg": "made by hand" }], bolt: [20, { ".pics-own": "", "images/text-1.jpg": "made by hand" }] });
  move(b);
  assert.deepEqual(list(path.join(b.dir, "acme")), [".contact", "images/text-1.jpg", "pics/1.jpg", "pics/2.jpg", "pics/3.jpg"]);
  assert.deepEqual(list(path.join(b.dir, "bolt")), [".contact", "images/text-1.jpg"]);
});

const lines = (dir) => read(dir, "_redirects").split("\n").filter((l) => l && !l.startsWith("#"));

test("the old address forwards, with and without the last slash, its review page too, and never as a permanent move", () => {
  const b = branch({ bolt: [40], acme: [40], cove: [3] });
  fs.rmSync(path.join(b.dir, "bolt/review"), { recursive: true }); save(b.dir, "bolt never had one", NOW - 40 * DAY);
  move(b);
  assert.deepEqual(lines(b.dir), [`/acme ${SECOND}/acme/ 302`, `/acme/ ${SECOND}/acme/ 302`, `/acme/review/ ${SECOND}/acme/review/ 302`,
    `/bolt ${SECOND}/bolt/ 302`, `/bolt/ ${SECOND}/bolt/ 302`]);
});

test("a forward somebody wrote by hand stays", () => {
  const b = branch({ acme: [40], bolt: [3] });
  write(b.dir, { "_redirects": "/old-name/ /bolt/ 302\n" }); save(b.dir, "bolt had another name", NOW - DAY);
  move(b);
  assert.deepEqual(lines(b.dir), ["/old-name/ /bolt/ 302", `/acme ${SECOND}/acme/ 302`, `/acme/ ${SECOND}/acme/ 302`, `/acme/review/ ${SECOND}/acme/review/ 302`]);
});

test("a second move keeps the first one's forwards, and a demo built again in between moves again", () => {
  const b = branch({ acme: [60], bolt: [60], cove: [20] });
  move(b, 30); save(b.dir, "moved", NOW - 25 * DAY);
  // acme texted back and got a new build at its old address
  fs.rmSync(path.join(b.dir, "acme"), { recursive: true }); write(path.join(b.dir, "acme"), demo("acme", { "images/owner-1.webp": "newer photo" })); save(b.dir, "add demo acme", NOW - 20 * DAY);
  move(b, 14, "https://third.example");
  const rules = read(b.dir, "_redirects");
  assert.match(rules, new RegExp(`^/bolt/ ${SECOND}/bolt/ 302$`, "m"));
  assert.match(rules, new RegExp(`^/bolt/review/ ${SECOND}/bolt/review/ 302$`, "m"));
  assert.match(rules, /^\/acme\/ https:\/\/third\.example\/acme\/ 302$/m);
  assert.match(rules, /^\/cove\/ https:\/\/third\.example\/cove\/ 302$/m);
  assert.equal(rules.match(/^\/acme\/ /gm).length, 1);
  assert.equal(read(b.second, "acme/images/owner-1.webp"), "newer photo");
});

test("a demo that changed after it was copied stays where it is", () => {
  const b = branch({ acme: [40], bolt: [40] });
  ok(run("plan", b.dir, 14, b.plan)); ok(run("copy", b.dir, b.second, b.plan, SECOND));
  write(path.join(b.dir, "acme"), { "index.html": "built again" }); save(b.dir, "add demo acme", NOW);
  const r = ok(run("leave", b.dir, b.plan, SECOND));
  assert.match(r.stdout, /acme: changed since it was copied, stays/);
  assert.equal(read(b.dir, "acme/index.html"), "built again");
  assert.doesNotMatch(read(b.dir, "_redirects"), /acme/);
  assert.match(read(b.dir, "_redirects"), /^\/bolt\/ /m);
});

test("a second site that lost a demo an address forwards to is never put up", () => {
  const b = branch({ acme: [40], bolt: [13], cove: [40] });
  move(b); save(b.dir, "acme and cove moved", NOW - DAY);
  write(path.join(b.dir, "cove"), demo("cove")); save(b.dir, "add demo cove", NOW - DAY); // built again, so it answers itself
  for (const slug of ["acme", "cove"]) fs.rmSync(path.join(b.second, slug), { recursive: true });
  ok(run("plan", b.dir, 13, b.plan));
  const r = run("copy", b.dir, b.second, b.plan, SECOND);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lost acme, and/);
  assert.deepEqual(list(b.second), []);
  ok(run("copy", b.dir, b.second, b.plan, "https://demos3.lumennyc.studio"));
});

test("Cloudflare takes 2,000 forwards: short of room the address the texts carry comes first, and past that nothing changes", () => {
  const all = ["", "/", "/review/"], leave = (max) => {
    const b = branch(Object.fromEntries(["acme", "bolt", "cove"].map((s) => [s, [40]])));
    ok(run("plan", b.dir, 14, b.plan)); ok(run("copy", b.dir, b.second, b.plan, SECOND));
    return { b, r: spawnSync(process.execPath, [SCRIPT, "leave", b.dir, b.plan, SECOND], { encoding: "utf8", env: { ...process.env, MOVE_MAX_FORWARDS: String(max) } }) };
  };
  for (const [max, tails] of [[9, all], [8, ["", "/"]], [5, ["/"]]]) {
    const { b, r } = leave(max);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(lines(b.dir).map((l) => l.split(" ")[0]), ["acme", "bolt", "cove"].flatMap((slug) => tails.map((t) => `/${slug}${t}`)));
  }
  const { b, r } = leave(2);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /3 forwards, and Cloudflare takes 2/);
  assert.equal(git(b.dir, ["status", "--porcelain"]), "", "the demos branch is untouched");
});

test("nothing old enough: the list is empty and it says so", () => {
  const b = branch({ acme: [3] });
  assert.match(ok(run("plan", b.dir, 14, b.plan)).stdout, /0 of 1 demos/);
  assert.deepEqual(slugs(b), []);
});

// ---------- the check, against two small servers that answer like the two sites ----------
const TYPES = { ".html": "text/html", ".webp": "image/webp", ".jpg": "image/jpeg" };
function site(dir, { spoil = {}, tag = "" } = {}) {
  const rules = new Map((fs.existsSync(path.join(dir, "_redirects")) ? read(dir, "_redirects") : "").split("\n").filter((l) => l.startsWith("/")).map((l) => { const [a, to] = l.split(" "); return [a, to]; }));
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    if (spoil[p]) { res.writeHead(spoil[p]); return res.end("spoiled"); }
    if (rules.has(p)) { res.writeHead(302, { location: rules.get(p) }); return res.end(); }
    let f = path.join(dir, p);
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
    if (!fs.existsSync(f) || path.basename(f).startsWith(".")) { res.writeHead(404); return res.end("Not found."); }
    const html = f.endsWith(".html");
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
    res.end(html ? read(f).replace("</body>", `${tag}</body>`) : fs.readFileSync(f));
  });
  return new Promise((go) => server.listen(0, "127.0.0.1", () => go({ server, origin: `http://127.0.0.1:${server.address().port}` })));
}
// the check runs beside the servers, so it can't be a spawnSync
const checkFor = (seconds, ...args) => new Promise((go) => {
  const c = spawn(process.execPath, [SCRIPT, "check", ...args.map(String)], { env: { ...process.env, CHECK_SECONDS: String(seconds), CHECK_WAIT_MS: "5", CHECK_ANSWER_MS: "300" } });
  let out = ""; c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { out += d; });
  c.on("close", (status) => go({ status, out }));
});
const check = (...args) => checkFor(5, ...args);
async function moved(spoil = {}, tag = "") {
  const b = branch({ acme: [40], bolt: [40], cove: [3] });
  ok(run("plan", b.dir, 14, b.plan));
  const two = await site(b.second, { spoil: spoil.second, tag });
  ok(run("copy", b.dir, b.second, b.plan, two.origin)); ok(run("leave", b.dir, b.plan, two.origin));
  const one = await site(b.dir, { spoil: spoil.first, tag });
  return { ...b, one: one.origin, two: two.origin, stop: () => { one.server.close(); two.server.close(); } };
}

test("the check opens every file of both sites and follows every old address to its page", async () => {
  const b = await moved();
  const second = await check(b.second, b.two), first = await check(b.dir, b.one);
  b.stop();
  assert.equal(second.status, 0, second.out);
  assert.match(second.out, /2 demos, 8 files, 0 forwards: all right/);
  assert.equal(first.status, 0, first.out);
  assert.match(first.out, /1 demos, 13 files, 6 forwards: all right/); // cove's 7 files, and the 6 text pictures that stayed
});

test("a page Cloudflare added its visitor counter to is still the same page", async () => {
  const b = await moved({}, '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v1" data-cf-beacon=\'{"token":"x"}\'></script>\n');
  const r = await check(b.second, b.two);
  b.stop();
  assert.equal(r.status, 0, r.out);
});

test("one dead page, picture or forward fails the check, by name", async () => {
  for (const [spoil, side, at] of [[{ second: { "/acme/images/owner-1.webp": 404 } }, "second", "/acme/images/owner-1.webp"], [{ first: { "/bolt/": 404 } }, "dir", "/bolt/"],
    [{ second: { "/bolt/": 500 } }, "dir", "/bolt/"], [{ second: { "/bolt/review/": 404 } }, "dir", "/bolt/review/"], [{ first: { "/acme/pics/2.jpg": 404 } }, "dir", "/acme/pics/2.jpg"], [{ first: { "/cove/": 503 } }, "dir", "/cove/"]]) {
    const b = await moved(spoil);
    const r = await checkFor(0.5, b[side], side === "dir" ? b.one : b.two);
    b.stop();
    assert.equal(r.status, 1, `${at} should fail: ${r.out}`);
    assert.ok(r.out.includes(at), r.out);
  }
});

test("a page that opens but is not the saved one fails the check", async () => {
  const b = await moved();
  write(path.join(b.second, "acme"), { "index.html": "someone else's page" });
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "movedemos-saved-"));
  fs.cpSync(b.second, other, { recursive: true });
  write(path.join(other, "acme"), { "index.html": page("acme") });
  const r = await checkFor(0.5, other, b.two);
  b.stop();
  assert.equal(r.status, 1);
  assert.match(r.out, /\/acme\/ .*not the saved/);
});

test("a demo that has a page again is opened itself: its forward is not part of the site any more", async () => {
  const b = await moved();
  write(path.join(b.dir, "acme"), demo("acme"));
  const up = fs.mkdtempSync(path.join(os.tmpdir(), "movedemos-up-"));
  fs.cpSync(b.dir, up, { recursive: true, filter: (f) => !f.endsWith(".git") });
  write(up, { "_redirects": lines(b.dir).filter((l) => !l.startsWith("/acme")).join("\n") }); // what site-files.mjs puts up
  const one = await site(up), r = await check(b.dir, one.origin);
  b.stop(); one.server.close();
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /2 demos, 17 files, 3 forwards: all right/);
});

test("a site that stops answering holds the check only as long as it may take", async () => {
  const b = await moved(), dead = http.createServer(() => {});
  await new Promise((go) => dead.listen(0, "127.0.0.1", go));
  const t0 = Date.now(), r = await checkFor(1, b.dir, `http://127.0.0.1:${dead.address().port}`);
  b.stop(); dead.closeAllConnections(); dead.close();
  assert.equal(r.status, 1);
  assert.match(r.out, /19 wrong/);
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});

// ---------- the Action ----------
const wf = (n) => read(ROOT, ".github/workflows", n);
const COPY = /rsync -a [^\n]*/;

test("both sites are made the way a demo ship makes the demos site", () => {
  const sh = read(ROOT, "scripts/demos-deploy.sh"), ship = wf("build-demo.yml");
  assert.equal(sh.match(COPY)[0].replace('"$1/" "$2/"', "demos-site/ out/"), ship.match(/rsync -a [^\n]*demos-site\/ out\//)[0]);
  assert.match(ship, /cp -R site-root\/\. out\/\n/);
  assert.match(sh, /cp -R site-root\/\. "\$2\/"\nnode scripts\/site-files\.mjs "\$1" "\$2"\n/);
  assert.match(sh, /^set -euo pipefail$/m, "nothing goes up when a step before it stopped");
});

test("the second site is up and checked before the demos site changes, and the branch is saved only after both", () => {
  const y = wf("move-demos.yml");
  const order = ["Ask the feedback worker", "move-demos.mjs plan demos-site", "move-demos.mjs copy demos-site second-site", "demos-deploy.sh second-site", "move-demos.mjs check second-site",
    "refs/heads/$SAVED", "sleep 60", "turn.mjs take", "git fetch -q --filter=blob:none origin demos\n", "move-demos.mjs leave demos-site", "demos-deploy.sh demos-site", "move-demos.mjs check demos-site",
    "HEAD:demos", "Put the demos site back", "turn.mjs give"].map((s) => y.indexOf(s, s === "refs/heads/$SAVED" ? y.indexOf("Save the second site") : 0));
  assert.ok(order.every((i) => i > 0), order.join(" "));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("new demos wait three minutes at most, and nothing is only looked at while they wait", () => {
  const y = wf("move-demos.yml"), turn = y.slice(y.indexOf("- name: Take the old demos off"), y.indexOf("- name: Give up the ship turn"));
  assert.match(turn, /^- name: Take the old demos off the demos site\n        timeout-minutes: 3\n/);
  assert.equal(turn.match(/move-demos\.mjs check/g).length, 1, "the way back goes up and gives the turn back, and is opened after that");
  assert.match(y.slice(y.indexOf("- name: Give up the ship turn")), /if: steps\.back\.outcome == 'success' && failure\(\)[\s\S]*move-demos\.mjs check demos-site/);
});

test("a trial never touches the live site or a branch, and a live move only runs from main", () => {
  const y = wf("move-demos.yml");
  assert.match(y, /live: \{[^\n]*type: boolean, default: false/);
  assert.match(y, /DRY_RUN: \$\{\{ inputs\.live && 'false' \|\| 'true' \}\}/);
  const where = y.slice(y.indexOf("- name: Where it goes"), y.indexOf("- name: Get the demos"));
  const [trial, live] = where.split("\n          else\n");
  assert.doesNotMatch(trial, /--branch main|lumennyc\.studio/);
  assert.match(live, /\[ "\$GITHUB_REF" = refs\/heads\/main \] \|\| \{[^\n]*exit 1; \}/);
  assert.equal(y.match(/--branch main/g).length, 2, "only named where the live run picks its places");
  for (const step of y.split("\n      - ").slice(1)) if (/ push /.test(step)) assert.match(step, /if: [^\n]*inputs\.live/, step.split("\n")[0]);
  assert.match(y.slice(y.indexOf("- name: Put the demos site back")), /if: failure\(\) && inputs\.live && hashFiles\('going'\) != ''/);
});

// a step's own shell, run the way GitHub runs it. What opens or puts up a site is left out: it needs the internet
const shell = (name) => {
  const y = wf("move-demos.yml"), at = y.indexOf(`- name: ${name}\n`);
  assert.ok(at > 0, name);
  const lines = y.slice(at).split("\n        run: |\n")[1].split("\n"), end = lines.findIndex((l) => l && !l.startsWith("          "));
  return lines.slice(0, end < 0 ? undefined : end).filter((l) => !/demos-deploy\.sh|move-demos\.mjs check/.test(l)).map((l) => l.slice(10)).join("\n");
};
// GitHub's side: the saved demos in a repository that hands out copies without their old files
function hosted(b) {
  const bare = path.join(b.tmp, "remote.git");
  git(b.dir, ["branch", "-M", "demos"]);
  git(b.tmp, ["clone", "-q", "--bare", b.dir, bare]);
  for (const k of ["allowFilter", "allowAnySHA1InWant"]) git(bare, ["config", `uploadpack.${k}`, "true"]);
  return bare;
}
const head = (bare, ref) => git(bare, ["rev-parse", ref]).trim();
const saved = (bare, ref) => git(bare, ["ls-tree", "-r", "--name-only", ref]).trim().split("\n");
const parents = (bare, ref) => git(bare, ["log", "-1", "--format=%P", ref]).trim().split(" ");
// a runner of its own for every run of the workflow
function runner(b, bare, { site = "2", live = true, day = 0, ref = "refs/heads/main" } = {}) {
  const dir = fs.mkdtempSync(path.join(b.tmp, "run-")), file = path.join(dir, "env.txt");
  fs.symlinkSync(path.join(ROOT, "scripts"), path.join(dir, "scripts"));
  fs.writeFileSync(file, "");
  const step = (name, more = {}) => {
    const named = Object.fromEntries(read(file).split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    return spawnSync("bash", ["-e", "-c", shell(name)], { cwd: dir, encoding: "utf8", env: { ...process.env, ...named, GITHUB_ENV: file, GITHUB_REF: ref, GH_TOKEN: "x",
      DRY_RUN: live ? "false" : "true", SITE: site, DAYS: "14", REPO: `file://${bare}`, MOVE_NOW: String(NOW + day * DAY), ...more } });
  };
  return { dir, step, env: () => read(file) };
}
const UNTIL_SAVED = ["Where it goes", "Get the demos", "Copy the old ones to the second site", "Save the second site", "Take the old demos off the demos site"];

test("what a live move saves: the old demos whole on their own branch, and the forwards on the demos branch", () => {
  const b = branch({ acme: [40], bolt: [20], cove: [3] }), bare = hosted(b), before = head(bare, "demos");
  const r = runner(b, bare);
  for (const name of [...UNTIL_SAVED, "Save the demos branch"]) ok(r.step(name));
  const whole = (slug) => [".contact", "assets/fonts/inter.woff2", "images/owner-1.webp", "index.html", "review/index.html"].map((f) => `${slug}/${f}`);
  const stub = (slug) => [".contact", "pics/1.jpg", "pics/2.jpg", "pics/3.jpg"].map((f) => `${slug}/${f}`);
  assert.deepEqual(saved(bare, "demos-2"), [...whole("acme"), ...whole("bolt")]);
  assert.equal(git(bare, ["show", "demos-2:acme/index.html"]), page("acme").replaceAll(FIRST, SECOND));
  assert.deepEqual(saved(bare, "demos").sort(), ["README.md", "_redirects", ...stub("acme"), ...stub("bolt"), ...whole("cove"), ...stub("cove").slice(1)].sort());
  assert.match(git(bare, ["show", "demos:_redirects"]), new RegExp(`^/acme/ ${SECOND}/acme/ 302$`, "m"));
  assert.deepEqual(parents(bare, "demos"), [before], "one commit on top of the branch, nothing rewritten");
  assert.deepEqual(parents(bare, "demos-2"), [before], "GitHub already has the photos, so they are not sent again");
  assert.deepEqual(git(bare, ["for-each-ref", "--format=%(refname:short)"]).trim().split("\n"), ["demos", "demos-2"]);
});

test("the next move adds to the second site, and a third site takes over when that one is full", () => {
  const b = branch({ acme: [40], bolt: [3] }), bare = hosted(b);
  const all = (r) => { for (const name of [...UNTIL_SAVED, "Save the demos branch"]) ok(r.step(name)); return r; };
  all(runner(b, bare));
  const first = head(bare, "demos-2"), second = path.join(b.tmp, "again");
  assert.deepEqual([...new Set(saved(bare, "demos-2").map((f) => f.split("/")[0]))], ["acme"]);
  let demos = head(bare, "demos");
  all(runner(b, bare, { day: 20 }));
  assert.deepEqual([...new Set(saved(bare, "demos-2").map((f) => f.split("/")[0]))], ["acme", "bolt"]);
  assert.deepEqual(parents(bare, "demos-2"), [first, demos]);
  // two demos later, on the third site
  git(b.tmp, ["clone", "-q", "--branch", "demos", bare, second]);
  write(path.join(second, "dune"), demo("dune")); save(second, "add demo dune", NOW + 21 * DAY); git(second, ["push", "-q", "origin", "demos"]);
  demos = head(bare, "demos");
  const r = all(runner(b, bare, { day: 60, site: "3" }));
  assert.match(r.env(), /^SECOND=https:\/\/demos3\.lumennyc\.studio$/m);
  assert.match(r.env(), /^SECOND_AT=--project-name lumen-demos-3 --branch main$/m);
  assert.deepEqual([...new Set(saved(bare, "demos-3").map((f) => f.split("/")[0]))], ["dune"]);
  assert.deepEqual(parents(bare, "demos-3"), [demos]);
  assert.deepEqual(git(bare, ["show", "demos:_redirects"]).split("\n").filter((l) => /^\/\w+\/ /.test(l)), [`/acme/ ${SECOND}/acme/ 302`, `/bolt/ ${SECOND}/bolt/ 302`, "/dune/ https://demos3.lumennyc.studio/dune/ 302"]);
});

test("only sites 2 to 9 exist, and a trial names none of them", () => {
  const b = branch({ acme: [40] }), bare = hosted(b);
  for (const site of ["1", "10", "two", "", "2; echo x"]) {
    const r = runner(b, bare, { site }).step("Where it goes");
    assert.equal(r.status, 1, site);
    assert.match(r.stderr, /site must be 2 to 9/);
  }
  assert.equal(runner(b, bare, { ref: "refs/heads/other" }).step("Where it goes").status, 1);
  const t = runner(b, bare, { live: false, site: "3", ref: "refs/heads/other" });
  ok(t.step("Where it goes"));
  assert.doesNotMatch(t.env(), /lumennyc\.studio|lumen-demos-3|--branch main/);
});

// a program that stands in for the real one
const standIn = (b, name, body) => {
  const bin = fs.mkdtempSync(path.join(b.tmp, "bin-"));
  fs.writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  return { PATH: `${bin}:${process.env.PATH}` };
};
const noAnswer = (b, words) => standIn(b, "git", `case "$*" in *${words}*) echo "could not resolve host" >&2; exit 128 ;; esac\nexec "${execFileSync("which", ["git"], { encoding: "utf8" }).trim()}" "$@"`);

test("when the demos site did not check out, the saved copy is put back as it was", () => {
  for (const github of [true, false]) {
    const b = branch({ acme: [40], cove: [3] }), bare = hosted(b), r = runner(b, bare);
    for (const name of UNTIL_SAVED) ok(r.step(name));
    assert.ok(!fs.existsSync(path.join(r.dir, "demos-site/acme/index.html")) && fs.existsSync(path.join(r.dir, "going")));
    ok(r.step("Put the demos site back as it was", github ? {} : noAnswer(b, "fetch")));
    assert.deepEqual(list(path.join(r.dir, "demos-site")), list(b.dir));
    assert.equal(git(path.join(r.dir, "demos-site"), ["status", "--porcelain"]), "");
  }
});

test("an edit somebody saves in the meantime is never lost", () => {
  const edited = (slug, words) => {
    const b = branch({ acme: [40], cove: [3] }), bare = hosted(b), r = runner(b, bare), hand = path.join(b.tmp, "hand");
    for (const name of UNTIL_SAVED) ok(r.step(name));
    git(b.tmp, ["clone", "-q", "--branch", "demos", bare, hand]);
    write(path.join(hand, slug), { "index.html": words }); save(hand, `${slug} by hand`); git(hand, ["push", "-q", "origin", "demos"]);
    return { b, bare, r, done: r.step("Save the demos branch") };
  };
  const other = edited("cove", "new hours");
  ok(other.done);
  assert.equal(git(other.bare, ["show", "demos:cove/index.html"]), "new hours");
  assert.ok(!saved(other.bare, "demos").includes("acme/index.html"));
  // the demo that is moving: it stays, with the edit, and so does everything else
  const same = edited("acme", "new name");
  assert.notEqual(same.done.status, 0);
  assert.equal(git(same.bare, ["show", "demos:acme/index.html"]), "new name");
  ok(same.r.step("Put the demos site back as it was"));
  assert.equal(read(same.r.dir, "demos-site/acme/index.html"), "new name");
  assert.deepEqual(list(path.join(same.r.dir, "demos-site")), list(same.b.dir));
});

test("nothing moves until the feedback worker takes private feedback from the second site", () => {
  const b = branch({ acme: [40] }), r = runner(b, hosted(b)), asked = path.join(b.tmp, "asked.txt");
  ok(r.step("Where it goes"));
  const ask = (code) => r.step("Ask the feedback worker to take the second site", standIn(b, "curl", `echo "$*" > "${asked}"; printf ${code}`));
  ok(ask(204));
  for (const words of [`Origin: ${SECOND} `, "-X OPTIONS ", read(ROOT, "template/app.js").match(/FEEDBACK_URL = '([^']+)'/)[1]]) assert.ok(read(asked).includes(words), words);
  const no = ask(403);
  assert.equal(no.status, 1);
  assert.match(no.stderr, /answers 403 to https:\/\/demos\.lumennyc\.studio.*feedback-worker/);
});

test("no answer from GitHub about the second site stops the move: it is not the same as there being none yet", () => {
  const b = branch({ acme: [40] }), bare = hosted(b), r = runner(b, bare);
  ok(r.step("Where it goes"));
  assert.notEqual(r.step("Get the demos", noAnswer(b, "demos-2")).status, 0);
});

test("nobody is texted, and nothing typed into the run reaches a shell as code", () => {
  const y = wf("move-demos.yml");
  assert.doesNotMatch(y, /ghl|GHL|claude|ANTHROPIC/i);
  for (const r of y.split(/\n\s+(?:- )?run: /).slice(1)) assert.doesNotMatch(r.split(/\n      - /)[0], /\$\{\{/);
  assert.doesNotMatch(y, /^\s+push:/m, "it never starts by itself");
});
