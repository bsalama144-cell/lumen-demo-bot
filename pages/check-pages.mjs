#!/usr/bin/env node
// Runs the phone check (scripts/check-phone.mjs), the layout check (scripts/check-layout.mjs), the colour check
// (check-colour.mjs: words too faint to read) and the box check (check-box.mjs: words that run out of their card on a
// tablet or a computer) on every page of a built site, a few at a time, and fails with every hit. The first two were
// written for a homepage; a page in a folder is measured the same way. The hidden review page is left out: it has no
// menu, page top or call bar to measure.
// The bar at the top is the same on every page, so its own check (check-header.mjs) runs on the home page and on the
// first page after it.
// usage: node pages/check-pages.mjs <siteDir> [how many at a time, 4 by default]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(process.argv[2] || "");
const atOnce = Math.max(1, +process.argv[3] || 4);
if (!fs.existsSync(path.join(site, "index.html"))) { console.error("usage: node pages/check-pages.mjs <siteDir>"); process.exit(2); }
// a site that writes its addresses from the top of the domain (/styles/...) is served as the top itself; any other
// is served from the folder above it, the way a demo sits under its own name
// (a site with its styles inside every page has no stylesheet link: its home link tells the same)
const homeHtml = fs.readFileSync(path.join(site, "index.html"), "utf8");
const rooted = /<link rel="stylesheet" href="\/styles\//.test(homeHtml) || (!/<link rel="stylesheet"/.test(homeHtml) && /<a class="brand" href="\/"/.test(homeHtml));
// a site that keeps its pages as name.html at the top is measured from a copy where each page also sits at
// name/index.html, since both checks load a folder
let root = site;
const flatPages = fs.readdirSync(site).filter((f) => f.endsWith(".html") && f !== "index.html" && f !== "404.html");
if (flatPages.length) {
  if (!rooted) { console.error("a site with pages as name.html has to write its addresses from the top of the domain to be checked"); process.exit(2); }
  root = fs.mkdtempSync(path.join(os.tmpdir(), "pages-check-"));
  fs.cpSync(site, root, { recursive: true });
  for (const f of flatPages) { const d = path.join(root, f.slice(0, -5)); fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(path.join(site, f), path.join(d, "index.html")); }
  process.on("exit", () => fs.rmSync(root, { recursive: true, force: true }));
}
const parent = rooted ? root : path.dirname(site), base = rooted ? "." : path.basename(site);

const pages = [];
(function walk(dir, rel) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
    else if (e.name === "index.html" && rel !== "review") pages.push(rel);
  }
})(root, "");
pages.sort();

const OWN = { header: "check-header.mjs", colour: "check-colour.mjs", box: "check-box.mjs" };   // the checks kept in this folder
const jobs = [...pages.flatMap((p) => ["phone", "layout", "colour", "box"].map((kind) => ({ p, kind }))), ...[pages[0], pages.find((p) => p)].filter((p) => p != null).map((p) => ({ p, kind: "header" }))];
const noise = /agent-proxy|If you need a host|Use the Read tool|connect_rejected|^\s*$/;
const run = ({ p, kind }) => new Promise((done) => {
  const kid = spawn(process.execPath, [OWN[kind] ? path.join(HERE, OWN[kind]) : path.join(HERE, "..", "scripts", `check-${kind}.mjs`), parent, p ? `${base}/${p}` : base], { env: { ...process.env, ALL: "1" } });
  let out = "";
  kid.stdout.on("data", (d) => { out += d; });
  kid.stderr.on("data", (d) => { out += d; });
  const timer = setTimeout(() => { out += "\ntimed out after 5 minutes"; kid.kill("SIGKILL"); }, 300000);
  kid.on("close", (code) => { clearTimeout(timer); done({ p, kind, code, lines: out.split("\n").filter((l) => !noise.test(l) && !/^(phone|layout|header|colour|box) ok$/.test(l.trim())) }); });
});

const results = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(atOnce, jobs.length) }, async () => { while (next < jobs.length) results.push(await run(jobs[next++])); }));
const bad = results.filter((r) => r.code !== 0).sort((a, b) => a.p.localeCompare(b.p) || a.kind.localeCompare(b.kind));
for (const r of bad) { console.error(`== /${r.p ? r.p + "/" : ""} (${r.kind})`); for (const l of r.lines) console.error("   " + l); }
if (bad.length) { console.error(`FAIL: ${bad.length} of ${jobs.length} checks failed on ${new Set(bad.map((r) => r.p)).size} page(s)`); process.exit(1); }
console.log(`pages ok: ${pages.length} pages, phone, layout, colour and box, and the bar at the top`);
