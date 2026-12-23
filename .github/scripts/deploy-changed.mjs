// Deploys each client folder whose site files, or whose line in the map, changed on main since the last green deploy
// run (so the push that takes a hold out deploys that folder), the same way it deploys from the Mac. The map is
// .github/deploy-map.json; a folder that is not in it never deploys from here.
// A manual run (ONLY_FOLDER) deploys one folder as it is on main.
// "preview" on a folder's line: the site is there to be looked at before its launch. It goes to its pages.dev address with
// a noindex header on every page, and IndexNow is told nothing. Taking the word out deploys the folder again without both.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INDEXNOW_KEY, KEY_FILE, sitemapEntries, submit, toSubmit } from "./indexnow.mjs";

const { folders: MAP, exclude: EXCLUDE } = JSON.parse(readFileSync(".github/deploy-map.json", "utf8"));
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const isCommit = (sha) => spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`]).status === 0;
const isAncestor = (a, b) => spawnSync("git", ["merge-base", "--is-ancestor", a, b]).status === 0;
// DRY_RUN=1 prints each deploy command instead of running it (copy-mode folders are still copied, to count them)
const DRY = Boolean(process.env.DRY_RUN);
const run = (cmd, args, cwd) => {
  if (DRY) return console.log(`[dry run] ${cmd} ${args.join(" ")}`) ?? true;
  return spawnSync(cmd, args, { cwd, stdio: "inherit" }).status === 0;
};
// wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
const emptyDir = () => mkdtempSync(join(tmpdir(), "deploy-"));

// What never goes live from a copy-mode folder (top level only): hidden files, markdown, zips and the excluded names.
const skipTop = (name) =>
  name.startsWith(".") || name.endsWith(".md") || name.endsWith(".zip") || name.startsWith("_old") ||
  EXCLUDE.dirs.includes(name) || EXCLUDE.files.includes(name);

function counts(entry, rest) {
  if (entry.mode === "site") return rest.startsWith("site/");
  if (entry.mode === "worker") return rest.startsWith("src/") || rest === "wrangler.toml" || rest === "package.json";
  const parts = rest.split("/");
  return !skipTop(parts[0]) && !parts.some((p) => p.startsWith(".")) && !rest.endsWith(".zip");
}

function copySite(src, dest, top = true) {
  mkdirSync(dest, { recursive: true });
  for (const d of readdirSync(src, { withFileTypes: true })) {
    if (d.name.startsWith(".") || d.name.endsWith(".zip") || (top && skipTop(d.name))) continue;
    if (d.isDirectory()) copySite(join(src, d.name), join(dest, d.name), false);
    else cpSync(join(src, d.name), join(dest, d.name));
  }
}

// The pages every client site has (Notion 06_SITE_DESIGN, "The pages a client site has"; CLAUDE.md, Paid client build,
// step 5). A folder missing one does not deploy, so a short site can never go live as a client's site. A page counts as
// a folder with an index.html or as a flat .html file. On the folder's line in the map, "without" names a page nothing
// true can fill (06 leaves it out), "pageAt" says where a page lives when its address is not the standard one (an older
// site whose Our work page is /photos), and "pages": "own" marks a folder that is not built on the standard at all.
const STANDARD_PAGES = ["services", "about", "our-work", "reviews", "what-to-expect", "contact"];
function missingPages(entry, root) {
  if (entry.mode === "worker" || entry.pages === "own") return [];
  const without = new Set(entry.without ?? []);
  const there = (p) => existsSync(join(root, p, "index.html")) || existsSync(join(root, `${p}.html`));
  return STANDARD_PAGES.filter((p) => !without.has(p) && !there(entry.pageAt?.[p] ?? p));
}

// The newest green push run on main: everything after its commit may not be live yet. A run that waited and was
// replaced by a newer push is covered this way too.
function baseline() {
  try {
    const sha = execFileSync("gh", ["run", "list", "--workflow", "deploy.yml", "--branch", "main", "--event", "push",
      "--status", "success", "--limit", "1", "--json", "headSha", "--jq", ".[0].headSha // empty"], { encoding: "utf8" }).trim();
    if (sha && isCommit(sha) && isAncestor(sha, "HEAD")) return sha;
  } catch (e) {
    console.log(`could not read earlier runs: ${String(e.message).split("\n")[0]}`);
  }
  const before = process.env.BEFORE || "";
  if (before && !/^0+$/.test(before) && isCommit(before) && isAncestor(before, "HEAD")) return before;
  return null;
}

const todo = new Set();
let base = null;
const mapChanged = new Set();
const only = (process.env.ONLY_FOLDER || "").trim();
if (only) {
  if (!MAP[only]) {
    console.error(`${only} is not in .github/deploy-map.json, so it does not deploy from here`);
    process.exit(1);
  }
  todo.add(only);
} else {
  base = baseline();
  if (!base) {
    console.log("no earlier deployed commit to compare with, so nothing deployed. Run this workflow by hand for a folder.");
    process.exit(0);
  }
  const files = git("diff", "--name-only", "-z", base, "HEAD").split("\0").filter(Boolean);
  const notMapped = new Set();
  for (const f of files) {
    const i = f.indexOf("/");
    if (i < 0) continue;
    const top = f.slice(0, i);
    if (!MAP[top]) notMapped.add(top);
    else if (counts(MAP[top], f.slice(i + 1))) todo.add(top);
  }
  console.log(`changes since ${base.slice(0, 7)}: ${files.length} files`);
  if (notMapped.size) console.log(`changed, not in the deploy map (never deploy from here): ${[...notMapped].join(", ")}`);
  // A folder whose line in the map changed (its hold taken out, a new project or mode, newly listed) deploys as it is
  // on main, changes pushed while it was held included. Only the hold or the preview being set or not counts, not its
  // wording.
  const shape = (e) => JSON.stringify(e ? [e.mode, e.project, e.worker, Boolean(e.hold), Boolean(e.preview)] : null);
  let mapBefore = null;
  try {
    mapBefore = JSON.parse(git("show", `${base}:.github/deploy-map.json`)).folders ?? {};
  } catch (e) {
    console.log(`could not read the deploy map at ${base.slice(0, 7)}, so map changes deploy nothing: ${String(e.message).split("\n")[0]}`);
  }
  if (mapBefore) {
    for (const [folder, entry] of Object.entries(MAP)) {
      if (shape(mapBefore[folder]) === shape(entry)) continue;
      console.log(`map line changed: ${folder}`);
      todo.add(folder);
      mapChanged.add(folder);
    }
  }
}

// IndexNow (indexnow.mjs): the key file goes live with every site, and once a site is live the pages its sitemap shows
// as new or changed since the last deploy are submitted. Never stops a deploy.
const keyFile = (dir) => {
  if (DRY) return console.log(`[dry run] ${KEY_FILE} into ${dir}`);
  writeFileSync(join(dir, KEY_FILE), INDEXNOW_KEY);
};
const PREVIEW_HEADERS = "/*\n  X-Robots-Tag: noindex\n";
const sitemapAt = (rel) => {
  if (!base || !isCommit(base)) return null;
  const r = spawnSync("git", ["show", `${base}:${rel}`], { encoding: "utf8" });
  return r.status === 0 ? sitemapEntries(r.stdout) : null;
};
async function indexNow(folder, dir, rel) {
  try {
    if (!existsSync(join(dir, "sitemap.xml"))) return console.log(`indexnow: ${folder} has no sitemap.xml`);
    const after = sitemapEntries(readFileSync(join(dir, "sitemap.xml"), "utf8"));
    const before = only || mapChanged.has(folder) ? null : sitemapAt(rel);
    const urls = toSubmit(before, after);
    if (!urls.length) return console.log(`indexnow: ${folder}: no new or changed page in its sitemap`);
    if (DRY) return console.log(`[dry run] indexnow: ${urls.length} page(s) of ${folder}`);
    for (const r of await submit(urls)) console.log(`indexnow: ${folder}: ${r.count} page(s) of ${r.host} sent, answer ${r.status}`);
  } catch (e) {
    console.log(`indexnow: ${folder}: ${String(e.message).split("\n")[0]}`);
  }
}

const sha = git("rev-parse", "HEAD");
const subject = git("log", "-1", "--format=%s").slice(0, 300);
const done = [], held = [], failed = [];
for (const folder of [...todo].sort()) {
  const e = MAP[folder];
  if (e.hold) {
    console.log(`\nHELD ${folder}: ${e.hold}`);
    held.push(folder);
    continue;
  }
  const abs = join(process.cwd(), folder);
  const short = missingPages(e, e.mode === "site" ? join(abs, "site") : abs);
  if (short.length) {
    const what = short.length === 1 ? `no ${short[0]} page` : `no ${short.join(", ")} pages`;
    console.log(`\nSTOPPED ${folder}: ${what}. A client site goes live whole (CLAUDE.md, Paid client build, step 5): build ` +
      `what is missing with the page builder. Only when nothing true can fill a page, name it under "without" on this ` +
      `folder's line in .github/deploy-map.json and say why in its notes.md.`);
    failed.push(folder);
    continue;
  }
  console.log(`\n=== ${folder} (${e.mode})`);
  const pages = (dir) => run("npx", ["--yes", "wrangler@4", "pages", "deploy", dir, "--project-name", e.project, "--branch", "main",
    "--commit-hash", sha, "--commit-message", `${folder}: ${subject}`, "--commit-dirty=true"], emptyDir());
  let ok = false;
  if (e.preview && e.mode !== "site") {
    console.log(`\nSTOPPED ${folder}: "preview" is only for a mode "site" folder`);
    failed.push(folder);
    continue;
  }
  if (e.preview) {
    // his deploy.sh checks the folder first and would refuse a _headers file; NO_DEPLOY=1 makes it stop after its checks
    const sh = join(abs, "build", "deploy.sh");
    if (!existsSync(sh) || !readFileSync(sh, "utf8").includes("NO_DEPLOY")) {
      console.log(`\nSTOPPED ${folder}: its build/deploy.sh does not know NO_DEPLOY, so its checks cannot run before a preview`);
      failed.push(folder);
      continue;
    }
    if (run("env", ["NO_DEPLOY=1", "bash", sh], abs)) {
      const out = join(emptyDir(), "site");
      cpSync(join(abs, "site"), out, { recursive: true });
      writeFileSync(join(out, "_headers"), PREVIEW_HEADERS);
      ok = pages(out);
      rmSync(join(out, ".."), { recursive: true, force: true });
      if (ok) console.log(`preview: ${folder} is at https://${e.project}.pages.dev with noindex on every page, IndexNow not told`);
    }
  } else if (e.mode === "site") {
    keyFile(join(abs, "site"));
    ok = existsSync(join(abs, "build", "deploy.sh")) ? run("bash", [join(abs, "build", "deploy.sh")], abs) : pages(join(abs, "site"));
    if (ok) await indexNow(folder, join(abs, "site"), `${folder}/site/sitemap.xml`);
  } else if (e.mode === "copy") {
    const out = join(emptyDir(), "site");
    copySite(abs, out);
    if (DRY) console.log(`[dry run] ${readdirSync(out, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).length} files in ${out}`);
    keyFile(out);
    ok = pages(out);
    if (ok) await indexNow(folder, out, `${folder}/sitemap.xml`);
  } else if (e.mode === "worker") {
    ok = run("npx", ["--yes", "wrangler@4", "deploy", "--upload-source-maps"], abs);
  }
  (ok ? done : failed).push(folder);
}

console.log(`\ndeployed: ${done.join(", ") || "none"}`);
if (held.length) console.log(`held: ${held.join(", ")}`);
if (failed.length) {
  console.log(`FAILED: ${failed.join(", ")}`);
  process.exit(1);
}
