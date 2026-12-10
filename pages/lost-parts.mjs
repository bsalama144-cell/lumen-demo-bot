#!/usr/bin/env node
// Compares a site before and after a build, page by page, and lists what each page had and no longer has: lines of
// words, and parts (class names that are gone or fewer). The checks measure the page as it is; they do not know what
// it used to hold, so a build can drop a call card or the icons on the cards and still pass every one of them.
// It never fails: read the list. A line that was reworded on purpose shows here too.
// usage: node pages/lost-parts.mjs <site before> <site after> [page ...]     (pages as index.html, about/index.html, about.html)
import fs from "node:fs";
import path from "node:path";

const [before, after, ...only] = process.argv.slice(2);
if (!before || !after || !fs.existsSync(before) || !fs.existsSync(after)) { console.error("usage: node pages/lost-parts.mjs <site before> <site after> [page ...]"); process.exit(2); }
const pagesOf = (root) => {
  const out = [];
  (function walk(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "build" || e.name === "client-assets") continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
      else if (e.name.endsWith(".html")) out.push(rel ? `${rel}/${e.name}` : e.name);
    }
  })(root, "");
  return out;
};
const unesc = (s) => s.replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&middot;/g, "·").replace(/&ldquo;|&rdquo;|&quot;/g, '"').replace(/&rsquo;|&#39;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n));
const lines = (h) => {
  const main = (/<main[^>]*>([\s\S]*)<\/main>/.exec(h) || [, h])[1].replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, "");
  return unesc(main.replace(/<\/(p|h[1-4]|li|div|section|blockquote|a|button|label|span|figcaption|summary|dt|dd|strong)>/g, "\n").replace(/<[^>]+>/g, " ")).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
};
const classes = (h) => {
  const c = new Map();
  for (const m of h.replace(/<style[\s\S]*?<\/style>/g, "").matchAll(/class="([^"]*)"/g)) for (const k of m[1].split(/\s+/).filter(Boolean)) c.set(k, (c.get(k) || 0) + 1);
  return c;
};
const want = only.length ? only : pagesOf(before).sort();
let shown = 0;
for (const p of want) {
  const a = path.join(before, p), b = path.join(after, p);
  if (!fs.existsSync(a)) { console.log(`== ${p}: not in the site before`); continue; }
  if (!fs.existsSync(b)) { console.log(`== ${p}: the page is gone`); shown++; continue; }
  const ha = fs.readFileSync(a, "utf8"), hb = fs.readFileSync(b, "utf8");
  const la = lines(ha), lb = lines(hb), all = lb.join(" ");
  const lost = la.filter((l) => !lb.includes(l) && !all.includes(l));
  const ca = classes(ha), cb = classes(hb);
  const gone = [...ca.keys()].filter((k) => !cb.has(k)).sort();
  const fewer = [...ca].filter(([k, n]) => cb.has(k) && cb.get(k) < n).map(([k, n]) => `${k} ${n} to ${cb.get(k)}`);
  if (!lost.length && !gone.length && !fewer.length) continue;
  shown++;
  console.log(`== ${p}: ${lost.length} of ${la.length} lines of words are gone`);
  for (const l of lost) console.log(`   - ${l.slice(0, 160)}`);
  if (gone.length) console.log(`   parts gone: ${gone.join(", ")}`);
  if (fewer.length) console.log(`   parts fewer: ${fewer.join(", ")}`);
}
console.log(shown ? `${shown} page(s) lost something: read each line above and say why, or put it back` : "nothing lost on any page");
