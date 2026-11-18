// Runs every check on a client folder, in one fixed order, and stops at the first that fails with its exit status:
// postprocess (client mode), a scan for secret-looking strings, the 390px, layout and phone checks in Chrome (layout and
// phone on every service page and the 404 page too), then the client folder checks. Used by the draft run, the go-live run
// and the dry run test.
// Usage: node client-verify.mjs <parentDir> <slug> <site.json>
//   SKIP_BROWSER=1 skips the three Chrome checks on a machine without Chrome; never allowed when CI is set.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fail } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [parent, slug, siteFile] = process.argv.slice(2);
if (!parent || !/^[a-z0-9]{2,30}$/.test(slug || "") || !siteFile) fail("usage: client-verify.mjs <parentDir> <slug> <site.json>");
const site = JSON.parse(fs.readFileSync(siteFile, "utf8"));
const folder = path.join(parent, slug);
if ((site.pages || []).some((p) => !/^[a-z0-9][a-z0-9-]*$/.test(p))) fail("site.json names a service page that is not a plain page name");
if (process.env.SKIP_BROWSER === "1" && process.env.CI) fail("browser checks may not be skipped in CI");

// the browser checks open a folder's index page, so the 404 page is lent a folder of its own while they look at it
let lent = null;
process.on("exit", () => { if (lent) fs.rmSync(lent, { recursive: true, force: true }); });

const run = (script, args, env = {}) => {
  const r = spawnSync(process.execPath, [path.join(HERE, script), ...args], { stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status === null ? 1 : r.status);
};

run("postprocess.mjs", [folder, slug], { CLIENT_MODE: "1", PHONE: site.phoneTel || "", CITY: site.city || "", DOMAIN: site.domain || "" });

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const SECRET = /sk-ant|ghp_|github_pat_|pit-[0-9a-f]{8}/;
for (const f of walk(folder)) {
  if (!/\.(html|css|js|txt|xml|svg|json|md)$/i.test(f)) continue;
  if (SECRET.test(fs.readFileSync(f, "utf8"))) fail("a secret-looking string is in the site");
}

if (process.env.SKIP_BROWSER === "1") console.log("browser checks skipped");
else {
  for (const script of ["check-390.mjs", "check-layout.mjs", "check-phone.mjs"]) run(script, [parent, slug]);
  // every service page gets the layout and phone checks too
  for (const page of site.pages || []) for (const script of ["check-layout.mjs", "check-phone.mjs"]) run(script, [parent, `${slug}/${page}`]);
  // a folder with no 404 page is the folder checks' to report, below
  if (fs.existsSync(path.join(folder, "404.html"))) {
    const dir = path.join(folder, "404");
    fs.mkdirSync(dir);
    lent = dir;
    fs.copyFileSync(path.join(folder, "404.html"), path.join(dir, "index.html"));
    for (const script of ["check-layout.mjs", "check-phone.mjs"]) run(script, [parent, `${slug}/404`]);
    fs.rmSync(dir, { recursive: true });
    lent = null;
  }
}

run("client-checks.mjs", [folder, siteFile]);
console.log("client verify ok");
