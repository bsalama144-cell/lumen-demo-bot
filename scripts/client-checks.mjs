// Client rules on a finished client folder: his phone in every call link, his name and town in the title, noindex on the
// review page and the 404 page only, no demo or chat leftovers, no link to a file the folder lacks, no review count or star rating, clean
// WebP pictures, no file that must never ship, a page for each service named in its title and heading, the canonical
// tags, the sitemap and the service page schema on the client's own web address (none of them without one), no FAQ, review or
// rating schema, no keywords tag, no review on more than 2 service pages, and his GoHighLevel forms on the page whenever
// his contact names them, with no form address or form script in a page's HTML before it loads.
// CLI: node client-checks.mjs <siteDir> <site.json>   prints "client checks ok" or stops with the problems. Service pages
// that read alike never stop a build: they go at the top of the draft note, when there is a note.txt beside site.json.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { webpInfo } from "./webp.mjs";
import { fail } from "./lib.mjs";

const unescape = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const LEFTOVER = /web3forms|demo\.lumennyc\.studio|lumen-demo-feedback|lumen-chat|chat\.js/i;
const COUNT = /\b\d[\d,]*\s+(google\s+)?reviews?\b/i;
const STAR = /\b[0-5]\.\d\s*(stars?\b|out of 5|\/\s*5)/i;
const NEVER = /^(robots\.txt|_headers|\.contact)$|\.(json|md)$/i;
const OUTSIDE = /^(http|tel:|sms:|mailto:|#|data:)/i;

// noindex is the robots tag itself, never the word in a comment. /404 answers 200 on Cloudflare Pages, so that page needs it too
const NOINDEX_PAGES = ["review/index.html", "404.html"];
const noindexTag = (s) => [...s.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<meta\b[^>]*>/gi)].some((m) =>
  /\bname\s*=\s*["']?(?:robots|googlebot)\b/i.test(m[0]) && /\bcontent\s*=\s*["'][^"']*\b(?:noindex|none)\b/i.test(m[0]));

// every JSON-LD block on a page, each its parsed data or NOT_JSON
const NOT_JSON = Symbol("not json");
const ldBlocks = (s) => [...s.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
  try { return JSON.parse(m[1]); } catch { return NOT_JSON; }
});
// the schema Google must never get from us: FAQ, reviews and ratings, however it is written
const SCHEMA_TYPE = /^(?:https?:\/\/schema\.org\/)?(FAQPage|Review|AggregateRating)$/;
const SCHEMA_KEY = { review: "Review", reviews: "Review", aggregateRating: "AggregateRating" };
function bannedTypes(v, out = new Set()) {
  if (Array.isArray(v)) v.forEach((x) => bannedTypes(x, out));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (k === "@type") for (const type of [x].flat()) { const m = SCHEMA_TYPE.exec(String(type)); if (m) out.add(m[1]); }
      if (Object.hasOwn(SCHEMA_KEY, k)) out.add(SCHEMA_KEY[k]);
      bannedTypes(x, out);
    }
  }
  return out;
}
const bannedSchema = (s, blocks) => {
  const out = bannedTypes(blocks.filter((b) => b !== NOT_JSON));
  for (const m of s.matchAll(/\b(?:itemtype|typeof)\s*=\s*["'][^"']*\b(FAQPage|Review|AggregateRating)\b/g)) out.add(m[1]);
  return out;
};

// the review quotes on a page, without their stars and names
const reviewQuotes = (s) => new Set([...s.matchAll(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi)].map((m) =>
  unescape(m[1].replace(/<footer\b[\s\S]*?<\/footer>/gi, " ").replace(/<p class="stars"[\s\S]*?<\/p>/gi, " ").replace(/<[^>]*>/g, " "))
    .replace(/&[a-z]+;|&#\d+;/gi, " ").replace(/\s+/g, " ").trim().toLowerCase()).filter(Boolean));

// How alike two service pages read: the runs of 5 words they share, divided by all the runs on the two pages together,
// on the words inside <main> without forms, header, nav and footer
const mainWords = (html) => unescape(((html.match(/<main\b[^>]*>([\s\S]*)<\/main>/i) || [, ""])[1])
  .replace(/<!--[\s\S]*?-->/g, " ").replace(/<(form|header|nav|footer|script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " "))
  .replace(/&[a-z]+;|&#\d+;/gi, " ").toLowerCase().match(/[\p{L}\p{N}]+(?:['\u2019]\p{L}+)?/gu) || [];
const fiveWordRuns = (html) => {
  const w = mainWords(html), out = new Set();
  for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(" "));
  return out;
};
export function pageScore(htmlA, htmlB) {
  const a = fiveWordRuns(htmlA), b = fiveWordRuns(htmlB);
  const shared = [...a].filter((run) => b.has(run)).length;
  const all = a.size + b.size - shared;
  return all ? shared / all : 0;
}
// every pair of service pages scoring over 0.50
export function samePairs(dir, pages) {
  const html = pages.map((pg) => { const f = path.join(dir, pg, "index.html"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : ""; });
  const out = [];
  for (let i = 0; i < pages.length; i++) for (let j = i + 1; j < pages.length; j++) {
    const score = pageScore(html[i], html[j]);
    if (score > 0.5) out.push({ a: pages[i], b: pages[j], score });
  }
  return out;
}
const ALIKE = "Service pages that read alike";
function noteAlike(noteFile, pairs) {
  if (!fs.existsSync(noteFile)) return;
  const kept = fs.readFileSync(noteFile, "utf8").split("\n").filter((l) => !l.startsWith(ALIKE)).join("\n");
  const line = pairs.length ? `${ALIKE} (score over 0.50): ${pairs.map((p) => `${p.a} and ${p.b} ${(Math.ceil(p.score * 100) / 100).toFixed(2)}`).join("; ")}\n` : "";
  fs.writeFileSync(noteFile, line + kept);
}

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

// His GoHighLevel forms (site.forms, from the two ids on his contact). A page holds only the form's id: the loader in
// scripts/app.js builds the address once the page has shown, so no address and no form script may sit in a page's HTML.
const GHL_IN_HTML = /form_embed\.js|msgsndr\.com|leadconnectorhq\.com\/widget/i;
const ghlFrames = (s) => [...s.matchAll(/<iframe\b[^>]*\bdata-form-id\s*=\s*["']([^"']*)["'][^>]*>/gi)].map((m) => ({ id: m[1], tag: m[0], at: m.index }));
function formProblems(dir, site, htmlFiles, rel) {
  const out = [];
  const { quote = "", feedback = "" } = site.forms || {};
  const raw = (name) => { const f = path.join(dir, name); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : ""; };
  const page = (name) => raw(name).replace(/<!--[\s\S]*?-->/g, "");
  const his = (s, id) => ghlFrames(s).filter((f) => f.id === id && f.tag.includes(` id="inline-${id}"`));
  for (const f of htmlFiles) {
    const name = rel(f), s = page(name);
    if (GHL_IN_HTML.test(raw(name))) out.push(`${name} has form_embed.js or a GoHighLevel form address in its HTML`);
    for (const frame of ghlFrames(s)) {
      if (!frame.id || (frame.id !== quote && frame.id !== feedback)) out.push(`${name} carries a GoHighLevel form that is not one of his (${frame.id.slice(0, 40)})`);
      if (/\ssrc\s*=/i.test(frame.tag)) out.push(`${name} has a form frame that loads with the page`);
    }
    if (quote && /\bdata-kind=["']quote["']/.test(s)) out.push(`${name} still has the site's own quote form`);
  }
  if (quote) {
    // the home page has two quote forms, the hero's and the callback card's; a service page has one
    const pages = (site.pages || []).filter((pg) => /^[a-z0-9][a-z0-9-]*$/.test(pg)).map((pg) => [`${pg}/index.html`, 1]);
    for (const [name, need] of [["index.html", 2], ...pages]) {
      if (fs.existsSync(path.join(dir, name)) && his(page(name), quote).length < need) out.push(`${name} does not carry his quote form`);
    }
  }
  // the star section is on the home page and the review page, and his form sits in its 1 to 3 star panel on both
  if (feedback) for (const name of ["index.html", "review/index.html"]) {
    const s = page(name), panel = s.indexOf('data-panel="bad"'), end = s.indexOf("</section>", panel);
    if (panel < 0 || !his(s, feedback).some((f) => f.at > panel && f.at < end)) out.push(`${name} does not carry his 1 to 3 star form`);
    if (/\bdata-kind=["']feedback["']/.test(s)) out.push(`${name} still has the site's own 1 to 3 star form`);
  }
  const loads = (raw("scripts/app.js").match(/form_embed\.js/g) || []).length;
  if (quote || feedback) {
    if (loads !== 1) out.push("scripts/app.js does not load his GoHighLevel forms");
    if (!/\.ghl-form__room\s*\{[^}]*--ghl-h/.test(raw("styles/styles.css"))) out.push("styles/styles.css holds no room for his GoHighLevel forms");
  } else if (loads) out.push("scripts/app.js loads GoHighLevel forms he does not have");
  return out;
}

export function siteProblems(dir, site) {
  const out = [];
  // the town said twice in a title, as in "Window Tinting in Ukiah in Ukiah, CA" (Tint Pros, 2026-12-05). His name may
  // hold the town, so it is taken out first
  const inTown = site.city ? new RegExp(`\\bin\\s+${String(site.city).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi") : null;
  const townTwice = (s) => !!inTown && ((site.name ? s.split(site.name).join(" ") : s).match(inTown) || []).length > 1;
  const files = walk(dir);
  const rel = (f) => path.relative(dir, f).split(path.sep).join("/");
  const html = files.filter((f) => f.endsWith(".html"));
  const tel = `tel:${site.phoneTel}`;
  for (const f of files) {
    const name = rel(f);
    if (NEVER.test(path.basename(f))) out.push(`${name} must not ship`);
    if (f.endsWith(".webp") && !webpInfo(f)) out.push(`${name} is not a clean WebP file`);
    if (!/\.(html|js)$/.test(f)) continue;
    const s = fs.readFileSync(f, "utf8");
    const left = s.match(LEFTOVER);
    if (left) out.push(`${name} carries a leftover (${left[0]})`);
  }
  for (const f of html) {
    const name = rel(f), s = fs.readFileSync(f, "utf8");
    if ([...s.matchAll(/href=["'](tel:[^"']*)["']/gi)].some((m) => m[1] !== tel)) out.push(`${name} has a phone link that is not his number`);
    const noindex = noindexTag(s), mustHave = NOINDEX_PAGES.includes(name);
    if (mustHave && !noindex) out.push(`${name} is not marked noindex`);
    if (!mustHave && noindex) out.push(`${name} is marked noindex`);
    const blocks = ldBlocks(s);
    if (blocks.includes(NOT_JSON)) out.push(`${name} has JSON-LD that does not parse`);
    for (const type of bannedSchema(s, blocks)) out.push(`${name} carries ${type} schema`);
    if (/<meta\b[^>]*\bname\s*=\s*["']?keywords\b/i.test(s)) out.push(`${name} carries a keywords tag`);
    if (/aggregateRating|ratingValue|reviewCount/.test(s)) out.push(`${name} shows a review count or a star rating`);
    else {
      const words = unescape(s.replace(/<[^>]*>/g, " "));
      if (COUNT.test(words) || STAR.test(words)) out.push(`${name} shows a review count or a star rating`);
    }
    for (const m of s.matchAll(/\b(?:href|src)=["']([^"']*)["']/gi)) {
      const target = unescape(m[1]);
      if (!target || OUTSIDE.test(target)) continue;
      const clean = target.replace(/[?#].*$/, "");
      let file = path.resolve(path.dirname(f), clean || ".");
      if (clean === "" || clean.endsWith("/") || (fs.existsSync(file) && fs.statSync(file).isDirectory())) file = path.join(file, "index.html");
      if (!file.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(file)) out.push(`${name} links to ${target}, which is not in the folder`);
    }
  }
  const index = path.join(dir, "index.html");
  if (!fs.existsSync(index)) out.push("index.html is missing");
  else {
    const title = unescape((fs.readFileSync(index, "utf8").match(/<title>([\s\S]*?)<\/title>/i) || [, ""])[1]);
    if (!title.includes(site.name) || (site.city && !title.includes(site.city))) out.push("index.html title does not name the business and the town");
    if (townTwice(title)) out.push("index.html title names the town twice");
  }
  for (const page of NOINDEX_PAGES) if (!fs.existsSync(path.join(dir, page))) out.push(`${page} is missing`);

  // a page for each service: its title and heading name a service from the home page footer list, and the town
  const home = fs.existsSync(index) ? fs.readFileSync(index, "utf8") : "";
  const list = (home.match(/<h3 class="footer-h">Services<\/h3>\s*<ul class="footer-list">([\s\S]*?)<\/ul>/) || [, ""])[1];
  const titles = [...list.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => unescape(m[1].replace(/<[^>]*>/g, "")).trim()).filter(Boolean);
  const names = (s) => titles.some((x) => s.includes(x)) && (!site.city || s.includes(site.city));
  const pages = site.pages || [];
  const quoted = new Map(); // review quote -> how many service pages show it
  for (const pg of pages) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(pg)) { out.push(`${pg} is not a page name`); continue; }
    const f = path.join(dir, pg, "index.html");
    if (!fs.existsSync(f)) { out.push(`${pg}/index.html is missing`); continue; }
    const s = fs.readFileSync(f, "utf8");
    const tag = (re) => unescape(((s.match(re) || [, ""])[1]).replace(/<[^>]*>/g, ""));
    if (!names(tag(/<title>([\s\S]*?)<\/title>/i))) out.push(`${pg}/index.html title does not name a service and the town`);
    if (townTwice(tag(/<title>([\s\S]*?)<\/title>/i))) out.push(`${pg}/index.html title names the town twice`);
    if (!names(tag(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i))) out.push(`${pg}/index.html heading does not name a service and the town`);
    const ld = ldBlocks(s);
    if (site.domain && !ld.length) out.push(`${pg}/index.html has no JSON-LD`);
    if (!site.domain && ld.length) out.push(`${pg}/index.html has JSON-LD but the site has no web address`);
    for (const q of reviewQuotes(s)) quoted.set(q, (quoted.get(q) || 0) + 1);
  }
  for (const [q, n] of quoted) if (n > 2) out.push(`a review ("${q.slice(0, 40)}") shows on ${n} service pages`);
  out.push(...formProblems(dir, site, html, rel));

  // his web address: every page but the review page names its own address, and the sitemap lists exactly those
  const map = path.join(dir, "sitemap.xml");
  if (site.domain) {
    const own = [["index.html", `https://${site.domain}/`], ...pages.filter((pg) => /^[a-z0-9][a-z0-9-]*$/.test(pg)).map((pg) => [`${pg}/index.html`, `https://${site.domain}/${pg}/`])];
    for (const [name, url] of own) {
      const f = path.join(dir, name);
      if (fs.existsSync(f) && !fs.readFileSync(f, "utf8").includes(`<link rel="canonical" href="${url}">`)) out.push(`${name} has no canonical tag for its own address`);
    }
    const locs = fs.existsSync(map) ? [...fs.readFileSync(map, "utf8").matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => unescape(m[1])) : null;
    if (!locs) out.push("sitemap.xml is missing");
    else if ([...locs].sort().join("\n") !== own.map(([, url]) => url).sort().join("\n")) out.push("sitemap.xml does not list exactly the home page and the service pages");
  } else {
    for (const f of html) if (/rel=["']canonical["']/i.test(fs.readFileSync(f, "utf8"))) out.push(`${rel(f)} has a canonical tag but he has no web address`);
    if (fs.existsSync(map)) out.push("sitemap.xml must not ship without his web address");
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, siteFile] = process.argv.slice(2);
  if (!dir || !siteFile) fail("usage: node client-checks.mjs <siteDir> <site.json>");
  const site = JSON.parse(fs.readFileSync(siteFile, "utf8"));
  const problems = siteProblems(dir, site);
  if (problems.length) fail(problems.join("; "));
  noteAlike(path.join(path.dirname(siteFile), "note.txt"), samePairs(dir, site.pages || []));
  console.log("client checks ok");
}
