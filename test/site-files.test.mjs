// Room on the demos site (scripts/site-files.mjs): Cloudflare takes 20,000 files a site, and every demo is on one site.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "./helpers/fixture.mjs";

const SCRIPT = path.join(ROOT, "scripts/site-files.mjs");
const write = (dir, files) => {
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
};
const list = (dir, at = "") => fs.readdirSync(path.join(dir, at), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? list(dir, path.join(at, e.name)) : [path.join(at, e.name)])).sort();
// demos-site as it is on the demos branch, and out/ as the ship job makes it (a copy without the dot files)
const site = (demos, extra = {}) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sitefiles-"));
  const demosDir = path.join(tmp, "demos-site"), out = path.join(tmp, "out");
  fs.mkdirSync(out, { recursive: true });
  for (const [slug, files] of Object.entries(demos)) {
    write(path.join(demosDir, slug), files);
    write(path.join(out, slug), Object.fromEntries(Object.entries(files).filter(([f]) => !f.startsWith("."))));
  }
  write(out, { "index.html": "root", "404.html": "none", "_headers": "/*\n  X-Robots-Tag: noindex, nofollow\n", ...extra });
  return { demosDir, out };
};
const run = (s, env = {}) => spawnSync(process.execPath, [SCRIPT, s.demosDir, s.out], { encoding: "utf8", env: { ...process.env, ...env } });
const demo = (more = {}) => ({ "index.html": "<h1>hi</h1>", "assets/fonts/inter-var.woff2": "INTER", "assets/fonts/anton.woff2": "ANTON", ".contact": "abc", ...more });

test("a font that is the same in every demo is kept once, and each demo's own address still leads to it", () => {
  const s = site({ acme: demo(), bolt: demo(), cove: demo() });
  const r = run(s);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(list(s.out), ["404.html", "_headers", "_redirects", "_shared/fonts/anton.woff2", "_shared/fonts/inter-var.woff2",
    "acme/index.html", "bolt/index.html", "cove/index.html", "index.html"]);
  assert.equal(fs.readFileSync(path.join(s.out, "_shared/fonts/inter-var.woff2"), "utf8"), "INTER");
  assert.deepEqual(fs.readFileSync(path.join(s.out, "_redirects"), "utf8").trim().split("\n"), [
    "/:slug/assets/fonts/anton.woff2 /_shared/fonts/anton.woff2 200",
    "/:slug/assets/fonts/inter-var.woff2 /_shared/fonts/inter-var.woff2 200",
  ]);
});

test("the demos branch keeps every demo's own fonts", () => {
  const s = site({ acme: demo(), bolt: demo() });
  const before = list(s.demosDir);
  assert.equal(run(s).status, 0);
  assert.deepEqual(list(s.demosDir), before);
});

test("a font with two versions stays in every demo, and nothing leads its address away", () => {
  const s = site({ acme: demo(), bolt: demo({ "assets/fonts/inter-var.woff2": "INTER 2" }), cove: demo() });
  assert.equal(run(s).status, 0);
  assert.equal(fs.readFileSync(path.join(s.out, "acme/assets/fonts/inter-var.woff2"), "utf8"), "INTER");
  assert.equal(fs.readFileSync(path.join(s.out, "bolt/assets/fonts/inter-var.woff2"), "utf8"), "INTER 2");
  const rules = fs.readFileSync(path.join(s.out, "_redirects"), "utf8");
  assert.doesNotMatch(rules, /inter-var/);
  assert.match(rules, /anton\.woff2/);
  assert.ok(!fs.existsSync(path.join(s.out, "bolt/assets/fonts/anton.woff2")));
});

test("a font only one demo has stays where it is", () => {
  const s = site({ acme: demo({ "assets/fonts/bai.woff2": "BAI" }), bolt: demo() });
  assert.equal(run(s).status, 0);
  assert.ok(fs.existsSync(path.join(s.out, "acme/assets/fonts/bai.woff2")));
  assert.doesNotMatch(fs.readFileSync(path.join(s.out, "_redirects"), "utf8"), /bai/);
});

test("rules the site already has are kept, above the font rules", () => {
  const s = site({ acme: demo(), bolt: demo() }, { "_redirects": "/old /new 301" });
  assert.equal(run(s).status, 0);
  assert.equal(fs.readFileSync(path.join(s.out, "_redirects"), "utf8").split("\n")[0], "/old /new 301");
  assert.match(fs.readFileSync(path.join(s.out, "_redirects"), "utf8"), /^\/:slug\/assets\/fonts\/anton\.woff2 /m);
});

test("a demo that moved to the second site keeps its forward, and one that was built again answers itself", () => {
  const to = (slug) => ["", "/", "/review/"].map((at) => `/${slug}${at} https://demos.lumennyc.studio/${slug}${at || "/"} 302\n`).join("");
  const s = site({ acme: demo(), bolt: demo() }, { "_redirects": `# moved\n${to("acme")}${to("cove")}` });
  assert.equal(run(s).status, 0);
  const rules = fs.readFileSync(path.join(s.out, "_redirects"), "utf8");
  assert.doesNotMatch(rules, /acme/, "a forward wins over a page, so it has to go");
  assert.ok(rules.startsWith(`# moved\n${to("cove")}/:slug/`), rules);
  const alone = site({ acme: demo() }, { "_redirects": to("acme") });
  assert.equal(run(alone).status, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(alone.out, "_redirects"), "utf8"), /acme/, "with no font to share it goes too");
});

test("text pictures stay out only for a demo whose text used its own deployment's address", () => {
  const pics = { "pics/1.jpg": "1", "pics/2.jpg": "2", "pics/3.jpg": "3" };
  const s = site({ older: demo(pics), newer: demo({ ...pics, ".pics-own": "" }), today: demo(pics) });
  assert.equal(run(s).status, 0);
  assert.ok(fs.existsSync(path.join(s.out, "older/pics/3.jpg")), "a demo from before keeps its pictures: its text still points at them");
  assert.ok(fs.existsSync(path.join(s.out, "today/pics/3.jpg")), "the demo being shipped keeps its pictures");
  assert.ok(!fs.existsSync(path.join(s.out, "newer/pics")));
  assert.ok(fs.existsSync(path.join(s.demosDir, "newer/pics/3.jpg")), "the branch keeps them all");
  assert.ok(fs.existsSync(path.join(s.out, "newer/index.html")));
});

test("the log says how many files the site has and how many more demos fit", () => {
  const s = site({ acme: demo({ "a.webp": "a", "b.webp": "b" }), bolt: demo({ "a.webp": "a", "b.webp": "b" }) });
  const r = run(s, { SITE_FILE_LIMIT: "100" });
  // 2 demos of 3 files, 2 shared fonts, _redirects, _headers, index.html, 404.html
  assert.match(r.stdout, /^demos site: 12 files of 100, room for about 29 more demos/m);
  assert.doesNotMatch(r.stdout, /::warning/);
});

test("a warning shows once the site is three quarters full", () => {
  const s = site({ acme: demo(), bolt: demo() });
  const r = run(s, { SITE_FILE_LIMIT: "10" });
  assert.match(r.stdout, /^::warning title=Demos site is filling up::8 files of 10/m);
});

test("the ship job and the picture backfill both make room before they deploy", () => {
  for (const f of ["build-demo.yml", "backfill-pics.yml"]) {
    const y = fs.readFileSync(path.join(ROOT, ".github/workflows", f), "utf8");
    const room = y.indexOf("node scripts/site-files.mjs demos-site out"), deploy = y.indexOf("wrangler@4 pages deploy out");
    assert.ok(room > 0 && room < deploy, `${f} makes room before the deploy`);
    assert.match(y, /rsync -a [^\n]*--exclude \.pics-own[^\n]* demos-site\/ out\//, `${f} never publishes the marker`);
  }
  const y = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
  assert.ok(y.indexOf('.pics-own"') > y.indexOf('OWN="$('), "the marker is only written once the deployment's own address is known");
});

test("the picture backfill points texts at the demos site itself, so those demos' pictures stay on it", () => {
  const y = fs.readFileSync(path.join(ROOT, ".github/workflows/backfill-pics.yml"), "utf8");
  assert.match(y, /ghl\.mjs pics [^\n]*"https:\/\/demo\.lumennyc\.studio\/\$s\/"/, "the text gets the demos site's address");
  const off = y.search(/while read -r s; do rm -f "demos-site\/\$s\/\.pics-own"; done < done\.txt/);
  assert.ok(off > 0 && off < y.indexOf("node scripts/site-files.mjs demos-site out"), "the marker comes off every demo it tells, before room is made");
});
