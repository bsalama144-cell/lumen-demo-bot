// Checks Claude's fast answer. Runs in the build job before handoff and again in the ship job before the fill.
// check() returns { ok, errors, answer (reviews that broke a rule removed), dropped, logo }.
// CLI: node fastcheck.mjs <dir>   (dir holds answer.json, profile.json, images/) exits 1 with the reasons on failure.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SCHEMA } from "./fast-schema.mjs";
import { offPhotos, othersPhotos } from "./photo-plan.mjs";
import { facts, reviewList, reviewTarget } from "./facts.mjs";
import { offNames, textProblems, reviewProblems, shownClaims, usSpelling } from "./fast-rules.mjs";

// asked of Claude on every build, but the answers saved in client folders before 2026-12-23 do not have it
const ADDED_LATER = new Set(["answer.lettering"]);

// the subset of JSON Schema that SCHEMA uses
export function validate(v, s, at = "answer") {
  const e = [];
  const t = Array.isArray(v) ? "array" : v === null ? "null" : Number.isInteger(v) ? "integer" : typeof v;
  if (s.type && !(s.type === t || (s.type === "number" && t === "integer"))) return [`${at}: expected ${s.type}, got ${t}`];
  if (s.enum && !s.enum.includes(v)) e.push(`${at}: not one of the allowed values`);
  if (t === "string") {
    if (s.minLength != null && v.length < s.minLength) e.push(`${at}: shorter than ${s.minLength}`);
    if (s.maxLength != null && v.length > s.maxLength) e.push(`${at}: longer than ${s.maxLength}`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) e.push(`${at}: bad format`);
  }
  if (t === "integer") {
    if (s.minimum != null && v < s.minimum) e.push(`${at}: below ${s.minimum}`);
    if (s.maximum != null && v > s.maximum) e.push(`${at}: above ${s.maximum}`);
  }
  if (t === "array") {
    if (s.minItems != null && v.length < s.minItems) e.push(`${at}: fewer than ${s.minItems} items`);
    if (s.maxItems != null && v.length > s.maxItems) e.push(`${at}: more than ${s.maxItems} items`);
    if (s.items) v.forEach((x, i) => e.push(...validate(x, s.items, `${at}[${i}]`)));
  }
  if (t === "object") {
    for (const k of s.required || []) if (!(k in v) && !ADDED_LATER.has(`${at}.${k}`)) e.push(`${at}.${k}: missing`);
    if (s.additionalProperties === false) for (const k of Object.keys(v)) if (!(s.properties || {})[k]) e.push(`${at}.${k}: not allowed`);
    for (const [k, sub] of Object.entries(s.properties || {})) if (k in v) e.push(...validate(v[k], sub, `${at}.${k}`));
  }
  return e;
}

// every piece of Claude's words that reaches the page, with where it sits
const NOT_COPY = new Set(["colors", "keep_off_names", "flags", "schema_type", "lettering", "skip_photos", "crooked", "collages", "scene", "stock", "emblem", "logo_photo", "logo_text", "look", "logo_crop", "address_is_home", "picks", "client"]);
// fields that may be left empty
const MAY_BE_EMPTY = /^(hero\.alt|hero\.h1_em|form\.where_label|about\.alt|about\.alt2|work\.tiles\[\d+\]\.detail|services\.items\[\d+\]\.alt)$/;
function words(v, at = "", out = []) {
  if (typeof v === "string") out.push([at, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => words(x, `${at}[${i}]`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!NOT_COPY.has(k)) words(x, at ? `${at}.${k}` : k, out);
  return out;
}

// the same words in US spelling, changed in place
function respell(v) {
  for (const k of Object.keys(v)) {
    if (NOT_COPY.has(k)) continue;
    if (typeof v[k] === "string") v[k] = usSpelling(v[k]);
    else if (v[k] && typeof v[k] === "object") respell(v[k]);
  }
}

// opts.schema: the shape to validate against (client builds pass CLIENT_SCHEMA); opts.shownWords: more words that count as
// shown for the claims rules (client builds pass the owner's form answers). Defaults keep the demo check as it was.
export function check(answer, profile, photoCount, opts = {}) {
  const errors = validate(answer, opts.schema || SCHEMA);
  if (errors.length) return { ok: false, errors: errors.slice(0, 12), answer, dropped: [], logo: false };
  const F = facts(profile);
  const R = reviewList(profile);
  const a = structuredClone(answer);
  respell(a);
  if (!F.phoneTel) errors.push("the Google profile has no US phone number");
  if (a.logo_photo > photoCount) a.logo_photo = 0;

  const names = offNames(a.keep_off_names, F.name);
  const shown = shownClaims(`${F.description} ${F.tags.join(". ")}${opts.shownWords ? " " + opts.shownWords : ""}`);
  const bad = [];
  for (const [at, s] of words(a)) {
    if (s === "" && MAY_BE_EMPTY.test(at)) continue;
    const p = textProblems(s, names, shown);
    if (!F.city && /\{(CITY|PLACE)\}/.test(s)) p.push("uses {CITY} or {PLACE} but the profile has no city");
    for (const x of p) bad.push([at, x, s]);
  }
  // a list item that breaks a rule is dropped, like a review, while the list keeps its minimum; anything else fails
  const dropped = [];
  const LISTS = [["highlights", 3], ["faq", 1], ["creds", 3], ["about.features", 2], ["services.items", 3], ["work.tiles", 0], ["steps", 3]];
  const getList = (p) => p.split(".").reduce((o, k) => {
    const m = k.match(/^(\w+)\[(\d+)\]$/);
    return o == null ? o : m ? o[m[1]]?.[+m[2]] : o[k];
  }, a);
  const byList = new Map();
  for (const [at, x, s] of bad) {
    // the form heading has a safe stand-in, so a claim in it (a free estimate the profile does not show) never ends the fast build
    if (at === "form.heading") {
      if (a.form.heading !== "Get a quote") dropped.push(`form.heading replaced with "Get a quote": ${x} ("${s.slice(0, 60)}")`);
      a.form.heading = "Get a quote";
      a.form.free = false;
      continue;
    }
    let list = null, idx = -1, min = 0;
    // a client build's optional lines for a service page: a bad one goes alone, and the service keeps its page
    const alt = at.match(/^services\.items\[(\d+)\]\.alt$/);
    if (alt) { a.services.items[+alt[1]].alt = ""; dropped.push(`${at} dropped: ${x} ("${s.slice(0, 60)}")`); continue; }
    const b = at.match(/^(services\.items\[\d+\]\.(?:bullets|page_points|page_faq))\[(\d+)\]/);
    if (b) { list = b[1]; idx = +b[2]; }
    else for (const [name, mn] of LISTS) {
      const m = at.match(new RegExp(`^${name.replace(".", "\\.")}\\[(\\d+)\\]`));
      if (m) { list = name; idx = +m[1]; min = mn; break; }
    }
    if (!list) { errors.push(`${at}: ${x} ("${s.slice(0, 80)}")`); continue; }
    if (!byList.has(list)) byList.set(list, { min, idx: new Map() });
    byList.get(list).idx.set(idx, `${x} ("${s.slice(0, 60)}")`);
  }
  for (const [list, { min, idx }] of byList) {
    const arr = getList(list);
    if (!Array.isArray(arr) || arr.length - idx.size < min) { for (const [i, why] of idx) errors.push(`${list}[${i}]: ${why}`); continue; }
    for (const i of [...idx.keys()].sort((p, q) => q - p)) { arr.splice(i, 1); dropped.push(`${list}[${i}] dropped: ${idx.get(i)}`); }
  }

  // photos: real numbers, not skipped, not the logo. A bad photo choice is dropped like a bad review pick, never fatal.
  const skip = offPhotos(a);
  const okPhoto = (n) => Number.isInteger(n) && n >= 1 && n <= photoCount && !skip.has(n);
  if (a.hero.photo && !okPhoto(a.hero.photo)) { dropped.push(`hero photo ${a.hero.photo}: not a usable photo`); a.hero.photo = 0; }
  const seen = new Set();
  a.work.tiles = a.work.tiles.filter((t) => {
    if (!okPhoto(t.photo) || seen.has(t.photo)) { dropped.push(`tile photo ${t.photo}: not usable or used twice`); return false; }
    seen.add(t.photo);
    return true;
  });
  if (a.about.photo && !okPhoto(a.about.photo)) {
    dropped.push(`about photo ${a.about.photo}: not a usable photo, left out (a photo shows once, so the hero's does not stand in)`);
    a.about.photo = 0;
    a.about.alt = a.hero.photo ? a.hero.alt : "";
  }
  if (a.about.photo2 && (!okPhoto(a.about.photo2) || a.about.photo2 === a.about.photo)) { dropped.push(`second about photo ${a.about.photo2}: not usable`); a.about.photo2 = 0; a.about.alt2 = ""; }
  for (const it of a.services.items) if (it.photo && !okPhoto(it.photo)) { dropped.push(`service photo ${it.photo}: not usable`); it.photo = 0; }
  if (a.hero.photo && !a.hero.alt) errors.push("hero.alt is empty");
  if (a.about.photo && !a.about.alt) errors.push("about.alt is empty");
  if (a.about.photo2 && !a.about.alt2) { a.about.photo2 = 0; }
  if (a.hero.h1_em && !a.hero.h1.includes(a.hero.h1_em)) a.hero.h1_em = ""; // the coloured part must be in the headline

  // reviews: by number only; one that breaks a rule is dropped, never edited
  const picks = [];
  for (const n of a.reviews.picks) {
    const r = R.find((x) => x.n === n);
    if (!r) { dropped.push(`R${n}: no such review`); continue; }
    if (picks.includes(n)) continue;
    const p = reviewProblems(r);
    if (p.length) { dropped.push(`R${n} (${r.first}): ${p.join(", ")}`); continue; }
    picks.push(n);
  }
  const top = picks.slice(0, reviewTarget(R)); // Claude ranks, the agent's count decides how many show
  a.reviews.picks = top.length > 1 && top.length % 2 ? top.slice(0, -1) : top; // even rows, as the agent does
  // the one review beside the headline follows the same rules
  const pr = R.find((x) => x.n === a.hero.proof_review);
  if (a.hero.proof_review && (!pr || reviewProblems(pr).length || pr.stars !== 5 || pr.text.length > 220)) { dropped.push(`hero review R${a.hero.proof_review}: not used`); a.hero.proof_review = 0; }
  return { ok: errors.length === 0, errors: errors.slice(0, 12), answer: a, dropped, logo: a.logo_photo > 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  const answer = JSON.parse(fs.readFileSync(path.join(dir, "answer.json"), "utf8"));
  const profile = JSON.parse(fs.readFileSync(path.join(dir, "profile.json"), "utf8"));
  const count = fs.existsSync(path.join(dir, "images")) ? fs.readdirSync(path.join(dir, "images")).filter((f) => /^owner-\d+\.webp$/.test(f)).length : 0;
  const r = check(answer, profile, count);
  fs.writeFileSync(path.join(dir, "checked.json"), JSON.stringify(r, null, 1));
  const prepFlags = fs.existsSync(path.join(dir, "prep-flags.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "prep-flags.json"), "utf8")) : [];
  const flags = [...prepFlags, ...(answer.flags || [])];
  fs.writeFileSync(path.join(dir, "REPORT.md"), `# ${profile.title}: fast build

What changed: Joe's template filled from the Google profile (facts, hours, reviews by number) and one Claude answer (words, photo and review choices, colours).
Photos: ${count} distinct on the profile; skipped as not real job photos: ${(answer.skip_photos || []).join(", ") || "none"}; crooked: ${(answer.crooked || []).join(", ") || "none"}; another company's name on them: ${othersPhotos(answer).map((x) => `${x.photo} (${x.reads})`).join(", ") || "none"}.
Reviews shown: ${r.answer.reviews.picks.map((n) => "R" + n).join(", ") || "none"}.
Dropped by the checks (reviews and photo choices): ${r.dropped.join("; ") || "none"}.
${r.ok ? "" : `Checks failed: ${r.errors.join("; ")}\n`}
## Flags for Baraa (never on the site)
${flags.map((x) => `- ${x}`).join("\n") || "- none"}
`);
  if (r.dropped.length) console.log("dropped: " + r.dropped.join("; "));
  if (!r.ok) { console.error("FAIL: fast checks: " + r.errors.join("; ")); process.exit(1); }
  console.log(`fast checks ok: ${r.answer.reviews.picks.length} reviews, ${r.answer.work.tiles.length} tiles`);
}
