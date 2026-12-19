// The client sites bridge (Baraa, 2026-12-19): until 1 Jan 2027 GitHub refuses every Actions job in the private repos
// (the account's free December minutes are used up and he will not add a card), so a push to lumen-clients main deploys
// nothing. Public repos run free, but lumen-clients cannot go public: it keeps client notes, call notes and client
// emails in its history. So only what is already live on the client sites is copied here, to this public repo's
// branch client-sites, and the workflow "clients bridge" puts it live with lumen-clients' own deploy script.
//
//   node bridge/mirror.mjs /path/to/lumen-clients        copy main's live files to client-sites, push, start the deploy
//   node bridge/mirror.mjs /path/to/lumen-clients --dry  build the copy in a temp folder and print what is in it
//
// What goes into the copy, per folder of lumen-clients' .github/deploy-map.json:
// - mode "site": site/ as it is, build/deploy.sh (its checks and its deploy), and two stand-ins deploy.sh reads:
//   build/pages.json says only that the real one exists, build/areas.json keeps only the area slugs (each is a live page).
// - mode "copy": exactly the files lumen-clients' deploy-changed.mjs would upload (its copySite rules).
// - mode "worker" (lumen-mail): nothing; its code names client emails, so it waits for lumen-clients' own deploy.
// Plus the map (worker folders taken out) and the deploy and check scripts. Nothing else of lumen-clients leaves it:
// no notes.md, CONTENT_PACK.md, build inputs, client-assets, markdown or zips, and the copy is refused if one slips in.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const BRANCH = "client-sites";
export const REPO = "bsalama144-cell/lumen-demo-bot";
export const SCRIPTS = ["deploy-changed.mjs", "indexnow.mjs", "live-check.mjs", "live-chat.mjs", "seo-checklist.mjs",
  "site-audit.mjs", "site-audit.test.mjs"];

const isHidden = (name) => name.startsWith(".");

// lumen-clients deploy-changed.mjs: what never goes live from a copy-mode folder (top level), and below it.
export function copySet(src, exclude, top = true, base = src) {
  const out = [];
  for (const d of readdirSync(src, { withFileTypes: true })) {
    const n = d.name;
    if (isHidden(n) || n.endsWith(".zip")) continue;
    if (top && (n.endsWith(".md") || n.startsWith("_old") || exclude.dirs.includes(n) || exclude.files.includes(n))) continue;
    const p = join(src, n);
    if (d.isDirectory()) out.push(...copySet(p, exclude, false, base));
    else if (d.isFile()) out.push(relative(base, p));
  }
  return out;
}

function allFiles(dir, base = dir) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (d.name === ".DS_Store") continue;
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...allFiles(p, base));
    else if (d.isFile()) out.push(relative(base, p));
  }
  return out;
}

const put = (from, to) => {
  mkdirSync(join(to, ".."), { recursive: true });
  cpSync(from, to);
};

const STANDINS = new Set(["build/deploy.sh", "build/pages.json", "build/areas.json"]);

// Every file in the copy must be a live site file, a stand-in, or the map and scripts: anything else stops the copy.
export function refuseSecrets(out, map) {
  const bad = [];
  for (const rel of allFiles(out)) {
    const parts = rel.split(sep);
    if (parts[0] === ".github") {
      const ok = rel === join(".github", "deploy-map.json") || (parts[1] === "scripts" && SCRIPTS.includes(parts[2]) && parts.length === 3);
      if (!ok) bad.push(rel);
      continue;
    }
    const entry = map[parts[0]];
    const inner = parts.slice(1).join("/");
    if (!entry || entry.mode === "worker") bad.push(rel);
    else if (/\.(md|zip)$/i.test(rel) || /(^|\/)(notes|content_pack)\b/i.test(inner) || parts.includes("client-assets")) bad.push(rel);
    else if (entry.mode === "site" && !inner.startsWith("site/") && !STANDINS.has(inner)) bad.push(rel);
    else if (entry.mode === "copy" && parts.includes("build")) bad.push(rel);
  }
  if (bad.length) throw new Error(`refused: these would leave lumen-clients and are not live site files: ${bad.slice(0, 10).join(", ")}`);
}

export function mirrorTree(clients, out) {
  const full = JSON.parse(readFileSync(join(clients, ".github", "deploy-map.json"), "utf8"));
  const folders = Object.fromEntries(Object.entries(full.folders).filter(([, e]) => e.mode !== "worker"));
  mkdirSync(join(out, ".github", "scripts"), { recursive: true });
  writeFileSync(join(out, ".github", "deploy-map.json"), JSON.stringify({ ...full, folders }, null, 2) + "\n");
  for (const s of SCRIPTS) {
    const p = join(clients, ".github", "scripts", s);
    if (existsSync(p)) put(p, join(out, ".github", "scripts", s));
  }
  for (const [folder, e] of Object.entries(folders)) {
    const src = join(clients, folder);
    if (!existsSync(src)) continue;
    if (e.mode === "site") {
      if (existsSync(join(src, "site"))) for (const rel of allFiles(join(src, "site"))) put(join(src, "site", rel), join(out, folder, "site", rel));
      const b = join(src, "build");
      if (existsSync(join(b, "deploy.sh"))) put(join(b, "deploy.sh"), join(out, folder, "build", "deploy.sh"));
      if (existsSync(join(b, "pages.json"))) {
        writeFileSync(join(out, folder, "build", "pages.json"), '{"stand_in": "the real pages.json stays in lumen-clients"}\n');
      }
      if (existsSync(join(b, "areas.json"))) {
        const a = JSON.parse(readFileSync(join(b, "areas.json"), "utf8"));
        const slugs = (Array.isArray(a) ? a : a.areas || []).map((x) => ({ slug: x.slug }));
        writeFileSync(join(out, folder, "build", "areas.json"), JSON.stringify({ areas: slugs }, null, 2) + "\n");
      }
    } else if (e.mode === "copy") {
      for (const rel of copySet(src, full.exclude)) put(join(src, rel), join(out, folder, rel));
    }
  }
  refuseSecrets(out, folders);
  return allFiles(out).length;
}

const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function main() {
  const [clients, flag] = process.argv.slice(2);
  if (!clients || !existsSync(join(clients, ".github", "deploy-map.json"))) {
    console.error("usage: node bridge/mirror.mjs /path/to/lumen-clients [--dry]");
    process.exit(2);
  }
  sh("git", ["fetch", "-q", "origin", "main"], clients);
  const head = sh("git", ["rev-parse", "HEAD"], clients);
  const main = sh("git", ["rev-parse", "origin/main"], clients);
  if (head !== main) throw new Error(`lumen-clients is at ${head.slice(0, 7)}, not origin/main ${main.slice(0, 7)}: push to main first, then check out main`);
  if (sh("git", ["status", "--porcelain"], clients)) throw new Error("lumen-clients has changes that are not on main: commit and push them first");
  const subject = sh("git", ["log", "-1", "--format=%s"], clients).slice(0, 200);

  const out = mkdtempSync(join(tmpdir(), "client-sites-"));
  const n = mirrorTree(clients, out);
  console.log(`copy of lumen-clients ${main.slice(0, 7)}: ${n} files`);
  if (flag === "--dry") return console.log(`dry run: the copy is in ${out}`);

  const work = mkdtempSync(join(tmpdir(), "client-sites-git-"));
  const url = `https://github.com/${REPO}`;
  let fresh = false;
  try {
    sh("git", ["clone", "-q", "--depth", "1", "--branch", BRANCH, url, work]);
  } catch {
    fresh = true;
    sh("git", ["init", "-q", "-b", BRANCH, work]);
    sh("git", ["remote", "add", "origin", url], work);
  }
  for (const name of readdirSync(work)) if (name !== ".git") rmSync(join(work, name), { recursive: true, force: true });
  cpSync(out, work, { recursive: true });
  sh("git", ["add", "-A"], work);
  if (!fresh && !sh("git", ["status", "--porcelain"], work)) {
    console.log("the live files are the same as on client-sites already: nothing to deploy");
    return;
  }
  sh("git", ["commit", "-q", "-m", `lumen-clients ${main.slice(0, 7)}: ${subject}`], work);
  sh("git", ["push", "-q", "origin", `HEAD:${BRANCH}`], work);
  const sha = sh("git", ["rev-parse", "HEAD"], work);
  console.log(`pushed ${BRANCH} ${sha.slice(0, 7)}`);
  sh("gh", ["api", "-X", "POST", `repos/${REPO}/actions/workflows/clients-bridge.yml/dispatches`, "-f", "ref=main", "-f", "inputs[job]=deploy"]);
  console.log("started the deploy: read the newest run of the workflow \"clients bridge\" (deployed:, held:, FAILED: lines)");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(String(e.message || e));
    process.exit(1);
  }
}
