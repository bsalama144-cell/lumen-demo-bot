// Trusted code. Validates the facts file the agent wrote, then registers the site in lumen-chat/src/sites.js.
// Usage: node register-site.mjs <slug>   (run from the repo root, facts already at lumen-chat/facts/<slug>.json)
import fs from "node:fs";
import { fail, DEMO_ORIGIN } from "./lib.mjs";

const slug = process.argv[2];
if (!/^[a-z0-9]{2,30}$/.test(slug || "")) fail("bad slug");
const file = `lumen-chat/facts/${slug}.json`;
let facts;
try { facts = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { fail("facts file is not valid JSON: " + e.message); }

const ALLOWED = ["business_name", "owner_first_name", "phone", "hours", "hours_reply", "service_area", "services", "review_link"];
const LISTS = ["hours", "service_area", "services"];
for (const k of Object.keys(facts)) if (!ALLOWED.includes(k)) fail("facts key not allowed: " + k);
for (const k of ALLOWED) {
  const v = facts[k];
  if (v === undefined) { if (["business_name", "phone", "hours_reply"].includes(k)) fail("facts missing " + k); continue; }
  if (LISTS.includes(k)) { if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) fail(k + " must be a list of strings"); }
  else if (typeof v !== "string") fail(k + " must be a string");
  if (JSON.stringify(v).length > 3000) fail(k + " is too long");
}
if (facts.review_link && !/^https:\/\/(www\.google\.com|maps\.app\.goo\.gl|g\.page|search\.google\.com|goo\.gl)\//.test(facts.review_link)) fail("review_link is not a Google link");

const p = "lumen-chat/src/sites.js";
let s = fs.readFileSync(p, "utf8");
const ident = "s_" + slug;
if (!s.includes(`"${slug}": {`)) {
  s = s.replace(/(import [^\n]+\n)(?!import)/, `$1import ${ident} from "../facts/${slug}.json";\n`);
  s = s.replace("export const SITES = {\n", `export const SITES = {\n  "${slug}": {\n    facts: ${ident},\n    origins: ["${DEMO_ORIGIN}"]\n  },\n\n`);
  if (!s.includes(`"${slug}": {`) || !s.includes(`import ${ident} `)) fail("could not register the site in sites.js");
  fs.writeFileSync(p, s);
}
console.log("registered " + slug);
