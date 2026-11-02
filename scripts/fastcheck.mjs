// Checks Claude's fast answer. Runs in the build job before handoff and again in the ship job before the fill.
// check() returns { ok, errors, answer (reviews that broke a rule removed), dropped, logo }.
// CLI: node fastcheck.mjs <dir>   (dir holds answer.json, profile.json, images/) exits 1 with the reasons on failure.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SCHEMA } from "./fast-schema.mjs";
import { facts, reviewList, reviewTarget } from "./facts.mjs";
import { offNames, textProblems, reviewProblems, shownClaims } from "./fast-rules.mjs";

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
    for (const k of s.required || []) if (!(k in v)) e.push(`${at}.${k}: missing`);
    if (s.additionalProperties === false) for (const k of Object.keys(v)) if (!(s.properties || {})[k]) e.push(`${at}.${k}: not allowed`);
    for (const [k, sub] of Object.entries(s.properties || {})) if (k in v) e.push(...validate(v[k], sub, `${at}.${k}`));
  }
  return e;
}

// every piece of Claude's words that reaches the page, with where it sits
const NOT_COPY = new Set(["colors", "keep_off_names", "flags", "schema_type", "skip_photos", "logo_photo", "address_is_home", "picks"]);
function words(v, at = "", out = []) {
  if (typeof v === "string") out.push([at, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => words(x, `${at}[${i}]`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!NOT_COPY.has(k)) words(x, at ? `${at}.${k}` : k, out);
  return out;
}

export function check(answer, profile, photoCount) {
  const errors = validate(answer, SCHEMA);
  if (errors.length) return { ok: false, errors: errors.slice(0, 12), answer, dropped: [], logo: false };
  const F = facts(profile);
  const R = reviewList(profile);
  const a = structuredClone(answer);
  if (!F.phoneTel) errors.push("the Google profile has no US phone number");
  if (a.logo_photo > 0 && a.logo_photo <= photoCount) return { ok: true, errors: [], answer: a, dropped: [], logo: true };

  const names = offNames(a.keep_off_names, F.name);
  const shown = shownClaims(`${F.description} ${F.tags.join(". ")}`);
  for (const [at, s] of words(a)) {
    if (s === "" && /(^hero\.alt|^form\.location|^form\.kind|^about\.caption|^about\.alt)$/.test(at)) continue; // may be empty
    const p = textProblems(s, names, shown);
    if (!F.city && /\{(CITY|PLACE)\}/.test(s)) p.push("uses {CITY} or {PLACE} but the profile has no city");
    for (const x of p) errors.push(`${at}: ${x} ("${s.slice(0, 80)}")`);
  }

  // photos: real numbers, not skipped, not the logo. A bad photo choice is dropped like a bad review pick, never fatal.
  const dropped = [];
  const skip = new Set(a.skip_photos);
  const okPhoto = (n) => Number.isInteger(n) && n >= 1 && n <= photoCount && !skip.has(n);
  if (a.hero.photo && !okPhoto(a.hero.photo)) { dropped.push(`hero photo ${a.hero.photo}: not a usable photo`); a.hero.photo = 0; }
  const seen = new Set();
  a.work.tiles = a.work.tiles.filter((t) => {
    if (!okPhoto(t.photo) || seen.has(t.photo)) { dropped.push(`tile photo ${t.photo}: not usable or used twice`); return false; }
    seen.add(t.photo);
    return true;
  });
  if (a.about.photo && !okPhoto(a.about.photo)) {
    dropped.push(`about photo ${a.about.photo}: not a usable photo, the hero photo stands in`);
    a.about.photo = a.hero.photo;
    a.about.alt = a.hero.photo ? a.hero.alt : "";
    a.about.caption = "";
  }
  if (a.hero.photo && !a.hero.alt) errors.push("hero.alt is empty");
  if (a.about.photo && !a.about.alt) errors.push("about.alt is empty");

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
  return { ok: errors.length === 0, errors: errors.slice(0, 12), answer: a, dropped, logo: false };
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
Photos: ${count} distinct on the profile; skipped as not real job photos: ${(answer.skip_photos || []).join(", ") || "none"}.
Reviews shown: ${r.answer.reviews.picks.map((n) => "R" + n).join(", ") || "none"}.
Dropped by the checks (reviews and photo choices): ${r.dropped.join("; ") || "none"}.
${r.ok ? "" : `Checks failed: ${r.errors.join("; ")}\n`}
## Flags for Baraa (never on the site)
${flags.map((x) => `- ${x}`).join("\n") || "- none"}
`);
  if (r.dropped.length) console.log("dropped: " + r.dropped.join("; "));
  if (r.logo) { console.log(`photo ${answer.logo_photo} is a real logo: the agent build takes this one`); process.exit(3); }
  if (!r.ok) { console.error("FAIL: fast checks: " + r.errors.join("; ")); process.exit(1); }
  console.log(`fast checks ok: ${r.answer.reviews.picks.length} reviews, ${r.answer.work.tiles.length} tiles`);
}
