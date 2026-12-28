// Checks a client folder's real domain against its files on main, from GitHub (no Mac needed, nothing is changed):
// every page answers 200 (the 404 page answers 404 on an address that does not exist), every page and every file
// beside it is the same, byte for byte, as the file here, and noindex shows only where it may: the review page and
// the 404 page (the robots tag in the page and the X-Robots-Tag header). With BEFORE=<commit>, every page address
// the folder had at that commit must still answer.
// A _redirects file in the live folder is read by Cloudflare Pages and never served, so it is not asked for as a file:
// each old address in it is asked for instead, and must answer with the line's code and lead to a page of the folder.
// A folder with "preview" on its line in the map is not launched: there every page must carry the noindex header.
// Run it by hand: Actions, live check, Run workflow, folder name.
// Or: FOLDER=lumen-tintpros node .github/scripts/live-check.mjs
// The address is read from the home page's canonical link; a preview is asked for at its pages.dev address. ORIGIN=https://example.com
// overrides both.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Cloudflare answers scripted requests without a browser's name with error 1010
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
export const MISSING = "/zz-live-check-no-such-page";

// What never goes live from a copy-mode folder (top level only), the same rule as deploy-changed.mjs
export const skipTop = (name, exclude) =>
  name.startsWith(".") || name.endsWith(".md") || name.endsWith(".zip") || name.startsWith("_old") ||
  exclude.dirs.includes(name) || exclude.files.includes(name);

// The folder that holds the live files, and whether its top level is filtered
export const siteRoot = (folder, entry) => (entry.mode === "site" ? { dir: join(folder, "site"), filter: false } : { dir: folder, filter: true });

// Whether a path inside the live folder (a/b/c.html) is a file that goes live as a file of its own
export function goesLive(rel, filter, exclude) {
  const parts = rel.split("/");
  if (parts.some((p) => p.startsWith(".")) || rel.endsWith(".zip") || rel === "_redirects") return false;
  return !(filter && skipTop(parts[0], exclude));
}

export function siteFiles(dir, filter, exclude, base = "") {
  const out = [];
  for (const d of readdirSync(join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${d.name}` : d.name;
    if (!goesLive(rel, filter, exclude)) continue;
    if (d.isDirectory()) out.push(...siteFiles(dir, filter, exclude, rel));
    else out.push(rel);
  }
  return out.sort();
}

// The address Cloudflare Pages serves a file at
export function addressOf(rel) {
  if (rel === "404.html") return MISSING;
  if (rel === "index.html") return "/";
  if (rel.endsWith("/index.html")) return `/${rel.slice(0, -"index.html".length)}`;
  if (rel.endsWith(".html")) return `/${rel.slice(0, -".html".length)}`;
  return `/${rel}`;
}

// The lines of a _redirects file, as Cloudflare Pages reads them: "/old /new/ 301", 302 when the code is left out,
// blank lines and lines that start with # skipped
export const redirectsIn = (text) => text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => l.split(/\s+/)).map(([from, to, code]) => ({ from, to, code: Number(code || 302) }));

// What is wrong with the answer an old address gave, or "" when it answers with its code and names its new address
export function redirectFault({ from, to, code }, answer, origin) {
  if (answer.status !== code) return `answered ${answer.status || answer.error}, wanted ${code} to ${to}`;
  const at = answer.location ? new URL(answer.location, origin + from) : null;
  return at && at.href === new URL(to, origin).href ? "" : `sends the visitor to ${answer.location || "no address"}, wanted ${to}`;
}

// What Cloudflare itself changes in a page on its way out: it adds its own analytics tag, and it takes out the
// markers that tell it to leave an e-mail address alone. Neither is a difference in the site.
const BEACON = /<script[^>]*static\.cloudflareinsights\.com\/beacon\.min\.js[^>]*><\/script>\n?/g;
export const hasBeacon = (html) => html.search(BEACON) !== -1;
// On a zone with Cloudflare's e-mail protection on, an address without those markers is sent out scrambled, with a
// script that puts it back in the browser. Here it is put back the same way, so the page can be compared.
const cfEmail = (hex) => { const k = parseInt(hex.slice(0, 2), 16); let out = ""; for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return out; };
export const hasScrambledEmail = (html) => html.includes("/cdn-cgi/l/email-protection") || html.includes("__cf_email__");
export const tidy = (buf) => Buffer.from(buf.toString("utf8")
  .replace(BEACON, "")
  .replace(/<!--\/?email_off-->/g, "")
  .replace(/<script data-cfasync="false" src="\/cdn-cgi\/scripts\/[^"]+\/email-decode\.min\.js"><\/script>/g, "")
  .replace(/href="\/cdn-cgi\/l\/email-protection#([0-9a-f]+)"/g, (_, hex) => `href="mailto:${cfEmail(hex)}"`)
  .replace(/<span class="__cf_email__" data-cfemail="([0-9a-f]+)">[^<]*<\/span>/g, (_, hex) => cfEmail(hex)));

export const hasNoindex = (html) => /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(html);
// The only pages that may carry noindex on a live client site
export const mayNoindex = (rel) => rel === "404.html" || rel === "review/index.html" || rel === "review.html";

// What is wrong with a page's X-Robots-Tag header, or "": a live site has noindex only where it may, a preview on every page
export function robotsFault(rel, robots, preview) {
  const hidden = /noindex/i.test(robots);
  if (preview) return hidden ? "" : "the X-Robots-Tag header has no noindex, and the site is still a preview";
  return hidden && !mayNoindex(rel) ? `the X-Robots-Tag header says "${robots}"` : "";
}

export function canonicalOrigin(html) {
  const m = html.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) || html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
  return m ? new URL(m[1]).origin : null;
}

// What differs between the file here and the live answer, in a line or two
export function explain(want, got, isText) {
  const sizes = `${want.length} bytes here, ${got.length} live`;
  if (!isText) return sizes;
  const a = want.toString("utf8").split("\n"), b = got.toString("utf8").split("\n");
  const inA = new Set(a), inB = new Set(b);
  const onlyHere = a.filter((l) => !inB.has(l)), onlyLive = b.filter((l) => !inA.has(l));
  const show = (ls) => ls.slice(0, 2).map((l) => `      ${JSON.stringify(l.trim().slice(0, 180))}`).join("\n");
  return `${sizes}; ${onlyHere.length} line(s) only here, ${onlyLive.length} only live` +
    (onlyHere.length ? `\n    only here:\n${show(onlyHere)}` : "") + (onlyLive.length ? `\n    only live:\n${show(onlyLive)}` : "");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// pass: the weekly blog's Worker hands the site's own page back untouched (it adds a footer link otherwise)
async function get(url, pass = true) {
  const headers = { "user-agent": UA, accept: "text/html,application/xhtml+xml,*/*;q=0.8" };
  if (pass) headers["x-lumen-blog"] = "pass";
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers, redirect: "manual" });
      const body = Buffer.from(await r.arrayBuffer());
      if (r.status >= 500 && i < 2) { await sleep(2000); continue; }
      return { status: r.status, body, robots: r.headers.get("x-robots-tag") || "", location: r.headers.get("location") || "" };
    } catch (e) {
      if (i >= 2) return { status: 0, body: Buffer.alloc(0), robots: "", location: "", error: String(e.cause?.code || e.message) };
      await sleep(2000);
    }
  }
}

async function each(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}

async function main() {
  const folder = (process.env.FOLDER || "").trim();
  const { folders: MAP, exclude: EXCLUDE } = JSON.parse(readFileSync(".github/deploy-map.json", "utf8"));
  const entry = MAP[folder];
  if (!entry || entry.mode === "worker") throw new Error(`"${folder}" is not a site folder in .github/deploy-map.json`);
  const { dir, filter } = siteRoot(folder, entry);
  if (!existsSync(join(dir, "index.html"))) throw new Error(`${dir}/index.html is missing`);
  const canon = canonicalOrigin(readFileSync(join(dir, "index.html"), "utf8"));
  // a preview is up at its pages.dev address: its own web address may not even be bought yet
  const origin = (process.env.ORIGIN || "").trim() || (entry.preview ? `https://${entry.project}.pages.dev` : canon);
  if (!origin) throw new Error("the home page has no canonical link, and ORIGIN is not set");

  const files = siteFiles(dir, filter, EXCLUDE);
  const pages = files.filter((f) => f.endsWith(".html"));
  const problems = [];
  const noindexed = [];
  let beacons = 0, scrambled = 0;

  await each(files, 6, async (rel) => {
    const want = readFileSync(join(dir, rel));
    const isPage = rel.endsWith(".html");
    const isText = isPage || /\.(css|js|mjs|json|xml|txt|svg|webmanifest)$/.test(rel);
    const path = addressOf(rel);
    const r = await get(origin + path);
    const expect = rel === "404.html" ? 404 : 200;
    if (r.status !== expect) {
      problems.push(`${path} (${rel}): answered ${r.status || r.error}, wanted ${expect}${r.location ? `, sent to ${r.location}` : ""}`);
      return;
    }
    const same = isPage ? tidy(r.body).equals(tidy(want)) : r.body.equals(want);
    if (!same) problems.push(`${path} (${rel}): not the same as main: ${explain(isPage ? tidy(want) : want, isPage ? tidy(r.body) : r.body, isText)}`);
    if (!isPage) return;
    if (hasBeacon(r.body.toString("utf8"))) beacons++;
    if (hasScrambledEmail(r.body.toString("utf8"))) scrambled++;
    const built = hasNoindex(want.toString("utf8"));
    if (built) noindexed.push(path === MISSING ? "the 404 page" : path);
    if (built && !mayNoindex(rel)) problems.push(`${path} (${rel}): the page carries noindex, and only the review page and the 404 page may`);
    const fault = robotsFault(rel, r.robots, entry.preview);
    if (fault) problems.push(`${path} (${rel}): ${fault}`);
  });

  // every address in the sitemap is a page that was just checked
  const addresses = new Set(pages.map(addressOf));
  let listed = 0;
  if (files.includes("sitemap.xml")) {
    for (const m of readFileSync(join(dir, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)) {
      listed++;
      const u = new URL(m[1].trim());
      if (u.origin !== (canon || origin)) problems.push(`sitemap: ${m[1]} is not on ${canon || origin}`);
      else if (!addresses.has(u.pathname)) problems.push(`sitemap: ${u.pathname} has no page in the folder`);
    }
  }

  // the old addresses _redirects sends on
  const sends = existsSync(join(dir, "_redirects")) ? redirectsIn(readFileSync(join(dir, "_redirects"), "utf8")) : [];
  await each(sends, 6, async (line) => {
    if (line.to.startsWith("/") && !addresses.has(line.to.split("#")[0])) problems.push(`_redirects: ${line.from} leads to ${line.to}, which is no page in the folder`);
    const fault = redirectFault(line, await get(origin + line.from), origin);
    if (fault) problems.push(`_redirects: ${line.from}: ${fault}`);
  });

  // every page address the folder had at BEFORE still answers (200, or a redirect)
  const before = (process.env.BEFORE || "").trim();
  let old = 0;
  if (before) {
    const was = execFileSync("git", ["ls-tree", "-r", "--name-only", before, "--", dir], { encoding: "utf8" }).split("\n")
      .filter((f) => f.endsWith(".html")).map((f) => f.slice(dir.length + 1)).filter((rel) => goesLive(rel, filter, EXCLUDE) && rel !== "404.html");
    const gone = was.map(addressOf).filter((p) => !addresses.has(p));
    old = was.length;
    await each(gone, 6, async (path) => {
      const r = await get(origin + path);
      if (r.status >= 300 && r.status < 400) console.log(`old address ${path}: sends the visitor to ${r.location}`);
      else if (r.status !== 200) problems.push(`old address ${path}: answered ${r.status || r.error}`);
      else console.log(`old address ${path}: still answers 200, with no file on main`);
    });
  }

  // what a visitor gets without the blog's pass header (told, never a failure)
  const home = await get(`${origin}/`, false);
  const blogLinks = (html) => [...html.matchAll(/href=["']\/blog\/["']/g)].length;
  const map = await get(`${origin}/sitemap.xml`, false);
  const liveListed = map.status === 200 ? [...map.body.toString("utf8").matchAll(/<loc>/g)].length : 0;

  console.log(`${folder} at ${origin}`);
  console.log(`pages: ${pages.length}; other files: ${files.length - pages.length}; sitemap: ${listed} addresses here, ${liveListed} live${sends.length ? `; old addresses sent on: ${sends.length}` : ""}${before ? `; page addresses at ${before.slice(0, 7)}: ${old}` : ""}`);
  console.log(`noindex: ${noindexed.sort().join(", ") || "none"}${entry.preview ? "; a preview, so the header must hide every page" : ""}`);
  console.log(`links to /blog/ on the home page: ${blogLinks(readFileSync(join(dir, "index.html"), "utf8"))} in the file, ${home.status === 200 ? blogLinks(home.body.toString("utf8")) : `none read (${home.status || home.error})`} for a visitor`);
  if (problems.length) {
    console.log(`\nFAILED: ${problems.length} problem(s)`);
    for (const p of problems.sort()) console.log(`  ${p}`);
    process.exit(1);
  }
  const notes = [beacons ? `Cloudflare adds its own analytics tag to ${beacons} page(s)` : "", scrambled ? `Cloudflare's e-mail protection rewrites an address on ${scrambled} page(s)` : ""].filter(Boolean);
  console.log(`\nPASSED: every page and file on the live site is the same as main${notes.length ? ` (${notes.join("; ")}; Cloudflare's own changes, undone before comparing)` : ""}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((e) => { console.error(`FAILED: ${e.message}`); process.exit(1); });
