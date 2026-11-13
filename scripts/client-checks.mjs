// Client rules on a finished client folder: his phone in every call link, his name and town in the title, noindex on the
// review page only, no demo or chat leftovers, no link to a file the folder lacks, no review count or star rating, clean
// WebP pictures, and no file that must never ship.
// CLI: node client-checks.mjs <siteDir> <site.json>   prints "client checks ok" or stops with the problems.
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

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

export function siteProblems(dir, site) {
  const out = [];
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
    const noindex = /noindex/i.test(s);
    if (name === "review/index.html" && !noindex) out.push(`${name} is not marked noindex`);
    if (name !== "review/index.html" && noindex) out.push(`${name} is marked noindex`);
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
  }
  if (!fs.existsSync(path.join(dir, "review/index.html"))) out.push("review/index.html is missing");
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, siteFile] = process.argv.slice(2);
  if (!dir || !siteFile) fail("usage: node client-checks.mjs <siteDir> <site.json>");
  const problems = siteProblems(dir, JSON.parse(fs.readFileSync(siteFile, "utf8")));
  if (problems.length) fail(problems.join("; "));
  console.log("client checks ok");
}
