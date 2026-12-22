// Runs after the Claude build. Usage: node postprocess.mjs <folder> <SLUG> [profile.json]
// 1. root-absolute paths become relative (the demo lives under /SLUG/)
// 2. demo key swapped in, from env WEB3FORMS_DEMO_KEY
// 3. hard checks: leftovers from Joe's build, no chat tag, no placeholder key left
import fs from "node:fs";
import path from "node:path";
import { fail } from "./lib.mjs";

const [dir, slug, profileFile] = process.argv.slice(2);
// client build: no Web3Forms key and nothing swapped; lumen-mail and his own domain (env DOMAIN) are allowed hosts, and
// any trace of the demo (Web3Forms, the demo domain, the demo feedback sender) fails the folder
const CLIENT = process.env.CLIENT_MODE === "1";
const key = process.env.WEB3FORMS_DEMO_KEY;
if (!dir || !slug) fail("usage: postprocess.mjs <folder> <slug> [profile.json]");
if (!key && !CLIENT) fail("WEB3FORMS_DEMO_KEY not set");
if (!fs.existsSync(path.join(dir, "index.html"))) fail("index.html missing in " + dir);

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const files = walk(dir);
const text = files.filter((f) => /\.(html|css|js)$/.test(f));

for (const f of text) {
  let s = fs.readFileSync(f, "utf8");
  const depth = path.relative(dir, path.dirname(f)).split(path.sep).filter(Boolean).length;
  const up = depth === 0 ? "./" : "../".repeat(depth);
  if (f.endsWith(".html")) {
    // href/src/action="/x" -> relative. Leave "//host" and "/" handled below.
    s = s.replace(/\b(href|src|action|poster|content)=(["'])\/(?!\/)([^"']*)\2/g, (m, a, q, p) => {
      if (a === "content" && !/^(assets|images|styles|scripts)\//.test(p)) return m;
      return `${a}=${q}${up}${p}${q}`;
    });
  } else if (f.endsWith(".css")) {
    s = s.replace(/url\((["']?)\/(?!\/)([^)"']*)\1\)/g, (m, q, p) => `url(${q}${"../".repeat(depth + 1)}${p}${q})`);
  }
  if (!CLIENT) s = s.split("__WEB3FORMS_DEMO_KEY__").join(key);
  fs.writeFileSync(f, s);
}

// hard checks
const errs = [];
// Words from Joe's build and older ones are leftovers only when they are not this business's own: a Louisville business
// names its city, and most leads come from GoHighLevel without one. Its own words are its name (also as one word, the way
// its address has it), city and area code, and everything on its Google profile when the build hands that in.
const name = process.env.BUSINESS_NAME || "";
const area = (process.env.PHONE || "").replace(/\D/g, "").replace(/^1/, "").slice(0, 3);
const own = [name, name.replace(/[^a-z0-9]+/gi, ""), process.env.CITY || "", `(${area})`,
  profileFile && fs.existsSync(profileFile) ? fs.readFileSync(profileFile, "utf8") : ""].join("\n");
const LEFT = [
  /joe\s*towing/i, /joetowing/i, /502[\s.\-)]*702[\s.\-]*6706/, /\(502\)/, /louisville/i,
  /ChIJV0HPz7PLiYQRnPdVJg/, /took really good care/i, /came fast and was very helpful/i, /i blew two tires/i,
  /wagner/i, /power house/i, /premium restoration/i,
].filter((re) => !re.test(own));
for (const f of text) {
  if (/CONTENT_PACK|REPORT/.test(f)) continue;
  const s = fs.readFileSync(f, "utf8");
  for (const re of LEFT) if (re.test(s)) errs.push(`${path.relative(dir, f)} matches ${re}`);
  if (/—|–/.test(s)) errs.push(`${path.relative(dir, f)} has an em or en dash`);
  if (CLIENT && [/web3forms/i, /demo\.lumennyc\.studio/, /lumen-demo-feedback/].some((re) => re.test(s))) errs.push(`${path.relative(dir, f)} carries a demo leftover`);
  if (/\.html$/.test(f)) {
    if (/chat\.js|lumen-chat/.test(s)) errs.push(`${path.relative(dir, f)} carries the chat assistant; auto demos have none`);
    if (/(href|src)=["']\/(?!\/)/.test(s)) errs.push(`${path.relative(dir, f)} still has a root-absolute path`);
  }
}
// the site may only talk to these hosts (the page is published on a shared origin); the one workers.dev host is Lumen's
// feedback email sender (feedback-worker/)
const DEMO_HOSTS = /^(?:(?:[a-z0-9-]+\.)?(?:web3forms\.com|google\.com|lumennyc\.studio|w3\.org|schema\.org|gstatic\.com|goo\.gl|g\.page|maps\.app\.goo\.gl)|lumen-demo-feedback\.bsalama144\.workers\.dev)$/i;
// a client site also posts to lumen-mail, names its own domain in the canonical tag (controller ruling R-1), and its script
// may load his GoHighLevel forms
const clientDomain = (process.env.DOMAIN || "").toLowerCase();
const HOSTS = CLIENT ? { test: (h) => DEMO_HOSTS.test(h) || /^(lumen-mail\.bsalama144\.workers\.dev|api\.leadconnectorhq\.com|link\.msgsndr\.com)$/i.test(h) || (!!clientDomain && h.toLowerCase() === clientDomain) } : DEMO_HOSTS;
for (const f of text) {
  const s = fs.readFileSync(f, "utf8");
  for (const m of s.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (!HOSTS.test(m[1]) && !/\.html$/.test(f)) errs.push(`${path.relative(dir, f)} reaches ${m[1]}`);
  }
  if (/\.html$/.test(f)) {
    for (const m of s.matchAll(/<(?:script|iframe|link|img|source)\b[^>]*\b(?:src|href)=["']https?:\/\/([a-z0-9.-]+)/gi)) {
      if (!HOSTS.test(m[1])) errs.push(`${path.relative(dir, f)} loads ${m[1]}`);
    }
  }
}
if (fs.existsSync(path.join(dir, "FAILURE.txt"))) errs.push("FAILURE.txt present");
for (const f of files) if (/CONTENT_PACK|notes\.md|client-assets/i.test(f)) errs.push(`${path.relative(dir, f)} must not ship`);
if (!/noindex/i.test(fs.readFileSync(path.join(dir, "review/index.html"), "utf8"))) errs.push("review/index.html is not noindex");
const idx = fs.readFileSync(path.join(dir, "index.html"), "utf8");
if (!idx.includes('id="feedback"')) errs.push('index.html has no id="feedback" section');
if (!/tel:\+1\d{10}/.test(idx)) errs.push("index.html has no tel:+1 click to call");
if (errs.length) { console.error(errs.join("\n")); fail(`${errs.length} postprocess check(s) failed`); }
console.log("postprocess ok: " + files.length + " files");
