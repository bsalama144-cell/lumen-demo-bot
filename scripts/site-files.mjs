// node scripts/site-files.mjs <demos-site> <out>
// Every demo is on one Cloudflare Pages site, and a site takes 20,000 files at most (free plan). This runs on out/, just
// before a deploy, and makes room without touching a demo's page or the demos branch:
//   1. A font that is byte for byte the same in every demo that has it is kept once, in _shared/fonts. A rule in _redirects
//      answers each demo's own address with it (status 200: the address stays), so old and new pages need no change.
//   2. The text pictures (pics/) of a demo with a .pics-own marker stay out: its text used the address of the deployment it
//      went out on, and that deployment keeps them. The marker is written after the demo it belongs to has shipped.
//   3. A demo that moved to the second site keeps its forwards, unless it has a page here again.
// Then it says how many files there are and how many more demos fit, with a warning from three quarters full: that is the
// time to run the Action move-demos, which moves the oldest demos to the second site.
import fs from "node:fs";
import path from "node:path";

const [demosDir, out] = process.argv.slice(2);
if (!demosDir || !out) { console.error("site-files: usage: node scripts/site-files.mjs <demos-site> <out>"); process.exit(1); }
const LIMIT = Number(process.env.SITE_FILE_LIMIT) || 20000;
const FONTS = "assets/fonts";

const count = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0);
const demos = fs.readdirSync(out, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(out, e.name, "index.html"))).map((e) => e.name);

// ---------- demos that moved to the second site (scripts/move-demos.mjs) ----------
// The demos branch brings their forwards along in _redirects. A forward wins over a page, so a demo that has a page here
// again (the same person got a new build) loses its forwards. First of all steps: this one decides what a prospect sees.
const rules = path.join(out, "_redirects");
if (fs.existsSync(rules)) {
  const here = new Set(demos);
  fs.writeFileSync(rules, fs.readFileSync(rules, "utf8").split("\n").filter((l) => !here.has((l.match(/^\/([^/\s]+)(?:\/review\/|\/)?\s/) || [])[1])).join("\n"));
}

// ---------- the fonts every demo shares ----------
const copies = new Map();
for (const slug of demos) {
  const dir = path.join(out, slug, FONTS);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) copies.set(f, [...(copies.get(f) || []), path.join(dir, f)]);
}
const shared = [...copies].filter(([, at]) => {
  const first = fs.readFileSync(at[0]);
  return at.length > 1 && at.every((f) => fs.readFileSync(f).equals(first));
}).sort(([a], [b]) => (a < b ? -1 : 1));
if (shared.length) {
  // the shared copy and its rule first, the demos' own copies last: stopped halfway, every address still answers
  fs.mkdirSync(path.join(out, "_shared/fonts"), { recursive: true });
  for (const [f, at] of shared) fs.copyFileSync(at[0], path.join(out, "_shared/fonts", f));
  const before = fs.existsSync(rules) ? fs.readFileSync(rules, "utf8").trimEnd() + "\n" : "";
  fs.writeFileSync(rules, before + shared.map(([f]) => `/:slug/${FONTS}/${f} /_shared/fonts/${f} 200\n`).join(""));
  for (const [, at] of shared) for (const f of at) fs.rmSync(f);
}

// ---------- text pictures that live on their own deployment ----------
for (const slug of demos) {
  if (fs.existsSync(path.join(demosDir, slug, ".pics-own"))) fs.rmSync(path.join(out, slug, "pics"), { recursive: true, force: true });
}

// ---------- how much room is left ----------
const files = count(out);
const each = demos.length ? demos.reduce((n, slug) => n + count(path.join(out, slug)), 0) / demos.length : 1;
const room = Math.max(0, Math.floor((LIMIT - files) / each));
const line = `${files} files of ${LIMIT}, room for about ${room} more demos`;
console.log(`demos site: ${line}`);
if (files >= LIMIT * 0.75) console.log(`::warning title=Demos site is filling up::${line}. Cloudflare refuses the whole deploy once it is full. The Action move-demos makes room.`);
