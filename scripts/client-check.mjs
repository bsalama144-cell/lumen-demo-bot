// Checks Claude's client answer: the demo checks with the client shape and his form counted as shown, then his hours,
// areas and after-hours line held to his own words, and every number in a claim held to his form or listing.
// CLI: node client-check.mjs <dir>   (dir holds answer.json, profile.json, form.json, images/) writes checked.json and
// REPORT.md, and stops with the reasons on failure.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { check, validate } from "./fastcheck.mjs";
import { CLIENT_SCHEMA } from "./client-schema.mjs";
import { CLAIMS, reviewProblems } from "./fast-rules.mjs";
import { facts, reviewList } from "./facts.mjs";
import { domainOf, formWords, numbersIn, sitePhone, TENS_WORD, UNIT_WORD } from "./client-form.mjs";
import { BY_HAND } from "./client-config.mjs";
import { fail } from "./lib.mjs";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const RANGE = /^(\d{1,2})(?::(\d{2}))? (AM|PM) to (\d{1,2})(?::(\d{2}))? (AM|PM)$/;
const EMERGENCY = /emergenc|after[- ]hours|24\s*\/\s*7|nights|weekends/i;
const NO_EMERGENCY = /\b(no|not|don'?t|do not|never)\b[^.]{0,40}(emergenc|after[- ]hours)/i;
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const num = (s) => String(Number(s));

// the clock numbers his hours answer shows: digits, number words, and both halves of a 24 hour time such as 0700 or 1730
function clockNumbers(text) {
  const out = numbersIn(text);
  for (const m of String(text || "").matchAll(/(?<!\d)\d{3,4}(?!\d)/g)) {
    out.add(num(m[0].slice(0, -2)));
    out.add(num(m[0].slice(-2)));
  }
  return out;
}

export function verifyClientFacts(client, form, profile) {
  void profile; // the listing's own hours stay as they are when his form gives none
  const errors = [], flags = [];
  const c = client || {};
  let hours = null;
  const list = Array.isArray(c.hours) ? c.hours : [];
  if (list.length) {
    if (list.length !== 7 || list.some((h, i) => !h || h.day !== DAYS[i])) errors.push("hours: need seven days, Monday to Sunday");
    else {
      const have = clockNumbers(form.hours_areas);
      const before = errors.length;
      for (const { day, hours: text } of list) {
        if (text === "Closed") continue;
        const used = [];
        const m = text.match(RANGE);
        if (text === "Open 24 hours") used.push(["24", null]);
        else if (m) {
          for (const [h, min, ap] of [[m[1], m[2], m[3]], [m[4], m[5], m[6]]]) {
            used.push([num(h), ap === "PM" && +h >= 1 && +h <= 11 ? String(+h + 12) : null]);
            if (min && min !== "00") used.push([num(min), null]);
          }
        } else { errors.push(`hours: not a time range (${day}: ${text})`); continue; }
        for (const [n, alt] of used) if (!have.has(n) && !(alt && have.has(alt))) errors.push(`his form does not show the number ${n} used in the hours (${day}: ${text})`);
      }
      if (errors.length === before) hours = list.map((h) => ({ day: h.day, hours: h.hours }));
    }
  }

  // Ruling: an area must match whole words of his answers, so "Day" is not found inside "Dayton"
  const said = ` ${norm(`${form.hours_areas} ${form.locations}`)} `;
  const areas = [];
  for (const area of Array.isArray(c.areas) ? c.areas : []) {
    const a = norm(area);
    if (a && said.includes(` ${a} `)) areas.push(area);
    else flags.push(`area left off, not in his answers: ${area}`);
  }

  let emergency = false;
  if (c.emergency === true) {
    emergency = EMERGENCY.test(form.hours_areas) && !NO_EMERGENCY.test(form.hours_areas);
    if (!emergency) flags.push("after-hours line left off, his answers do not say it");
  }
  return { hours, areas, emergency, errors, flags };
}

// the claim rules match "five years" out of "twenty-five years". Only then, a match that starts with a unit word right
// after a tens word, is the word before it part of the number; any other word before a claim ("one licensed plumber") is not
const TENS_BEFORE = new RegExp(`(?<![a-z])${TENS_WORD}(?:\\s+|-)$`, "i");
const STARTS_WITH_UNIT = new RegExp(`^${UNIT_WORD}(?![a-z])`, "i");
// The frozen years rule (scripts/fast-rules.mjs) knows number words only up to fifty, so "sixty years" or "twelve years"
// is not a claim there. This one more pattern holds any number numbersIn reads (digits, or words up to ninety-nine),
// with an optional "+" or "plus", before "year" or "years", to his form or listing the same way (spec D10).
const NUMBER = `(?:\\d+|${TENS_WORD}(?:(?:\\s+|-)${UNIT_WORD})?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|${UNIT_WORD})`;
const YEARS = new RegExp(`(?<![a-z\\d])${NUMBER}(?![a-z\\d])\\s*(?:\\+|plus)?\\s*years?\\b(?! old)`, "gi");
export function claimNumberProblems(text, sourceWords) {
  const have = numbersIn(sourceWords);
  const out = [];
  for (const c of CLAIMS) {
    if (c.never) continue;
    const re = new RegExp(c.re.source, c.re.flags.includes("g") ? c.re.flags : c.re.flags + "g");
    const s = String(text || "");
    for (const m of s.matchAll(re)) {
      const lead = STARTS_WITH_UNIT.test(m[0]) ? (s.slice(0, m.index).match(TENS_BEFORE) || [""])[0] : "";
      for (const n of numbersIn(lead + m[0])) {
        const p = `${c.id}: the number ${n} is not in his form or listing`;
        if (!have.has(n) && !out.includes(p)) out.push(p);
      }
    }
  }
  for (const m of String(text || "").matchAll(YEARS)) {
    for (const n of numbersIn(m[0])) {
      const p = `years in business: the number ${n} is not in his form or listing`;
      if (!have.has(n) && !out.includes(p)) out.push(p);
    }
  }
  return out;
}

// every string of the answer except the client block (checked above) and flags (notes for Baraa, never on the site)
function strings(v, out = [], top = true) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out, false));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!(top && (k === "client" || k === "flags"))) strings(x, out, false);
  return out;
}

// His Site Phone (his GoHighLevel business number) in a copy of the listing, so every phone the site shows, its call
// links and the page data Google reads are that number. Empty gives an unchanged copy. The listing itself is untouched.
export function withSitePhone(listing, phone) {
  const p = structuredClone(listing);
  const tel = sitePhone(phone);
  if (tel) {
    const d = tel.slice(2);
    p.phone = `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    p.phoneUnformatted = tel;
  }
  return p;
}

export function checkClient(answer, listing, form, photoCount) {
  const profile = withSitePhone(listing, form.site_phone);
  const domain = domainOf(form.web_address);
  const schemaErrors = validate(answer, CLIENT_SCHEMA);
  if (schemaErrors.length) {
    return { ok: false, errors: schemaErrors.slice(0, 12), answer, dropped: [], logo: false, profile: structuredClone(profile),
      facts: { areas: [], emergency: false, domain, hoursFrom: "google" }, flags: [] };
  }
  const base = check(answer, profile, photoCount, { schema: CLIENT_SCHEMA, shownWords: formWords(form) });
  // a review on a service page follows the rules of a review on the home page: by number, word for word, or left off
  const R = reviewList(profile);
  for (const it of base.answer.services.items) {
    if (!it.page_reviews) continue;
    const keep = [];
    for (const n of it.page_reviews) {
      const r = R.find((x) => x.n === n);
      const why = r ? reviewProblems(r) : ["no such review"];
      if (why.length) base.dropped.push(`R${n} on the ${it.title} page: ${why.join(", ")}`);
      else if (!keep.includes(n)) keep.push(n);
    }
    it.page_reviews = keep;
  }
  const v = verifyClientFacts(base.answer.client, form, profile);
  const F = facts(profile);
  const sourceWords = [formWords(form), F.description, F.tags.join(" ")].join(" ");
  const claimErrors = [];
  for (const s of strings(base.answer)) for (const p of claimNumberProblems(s, sourceWords)) if (!claimErrors.includes(p)) claimErrors.push(p);
  const out = structuredClone(profile);
  if (v.hours) out.openingHours = v.hours;
  const errors = [...base.errors, ...v.errors, ...claimErrors];
  return {
    ok: base.ok && !v.errors.length && !claimErrors.length,
    errors: errors.slice(0, 12),
    answer: base.answer,
    dropped: base.dropped,
    logo: base.logo,
    profile: out,
    facts: { areas: v.areas, emergency: v.emergency, domain, hoursFrom: v.hours ? "form" : "google" },
    flags: v.flags,
  };
}

// the note Baraa reads with the draft link
export function draftNote(info) {
  const web = info.domain ? info.domain
    : info.webAnswer ? `none yet (his answer was not a plain web address: "${String(info.webAnswer).slice(0, 120)}")` : "none yet (no answer)";
  const forms = info.forms || {};
  return [
    `Hours on the site (${info.hoursFrom === "form" ? "from his form" : "from Google"}): ${info.hoursLines.join("; ") || "none"}`,
    `Areas on the site: ${info.areas.length ? info.areas.join(", ") : "his Google town only"}`,
    `After-hours line: ${info.emergency ? "shown" : "not shown"}`,
    `Web address used for Google and the sitemap: ${web}`,
    info.phoneFrom === "site" ? `Phone on the site: ${info.phoneDisplay}, his Site Phone`
      : `Phone on the site: ${info.phoneDisplay || "none"}, from his Google listing. No Site Phone on his contact: if that is his cell, put his business number in Site Phone and tag build-client.`,
    `His own photos: ${info.ownSent} sent, ${info.ownUsed} on the site`,
    `Quote forms: ${forms.quote ? "his GoHighLevel form" : "the site's own form (no Quote Form ID on his contact)"}`,
    `1 to 3 star form: ${forms.feedback ? "his GoHighLevel form on the home page and the review page" : "the site's own form (no Feedback Form ID on his contact)"}`,
    ...(forms.quote || forms.feedback ? ["His forms: the room held on the page fits the snapshot's forms. If his have other fields, look for a jump on the draft."] : []),
    BY_HAND,
    `Flags: ${info.flags.join("; ") || "none"}`,
  ].join("\n").slice(0, 1800);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir) fail("usage: node client-check.mjs <dir>");
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const answer = read("answer.json"), profile = read("profile.json"), form = read("form.json");
  const images = path.join(dir, "images");
  const count = fs.existsSync(images) ? fs.readdirSync(images).filter((f) => /^owner-\d+\.webp$/.test(f)).length : 0;
  const r = checkClient(answer, profile, form, count);
  fs.writeFileSync(path.join(dir, "checked.json"), JSON.stringify(r, null, 1));
  const flags = [...(answer.flags || []), ...r.flags];
  fs.writeFileSync(path.join(dir, "REPORT.md"), `# ${profile.title}: client build

Hours on the site: ${r.facts.hoursFrom === "form" ? "from his form" : "from Google"}.
Areas on the site: ${r.facts.areas.join(", ") || "his Google town only"}.
After-hours line: ${r.facts.emergency ? "shown" : "not shown"}.
Web address: ${r.facts.domain || "none yet"}.
Phone on the site: ${form.site_phone ? "his Site Phone" : "from his Google listing (no Site Phone on his contact)"}.
Photos: ${count} in the build.
Reviews shown: ${(r.answer.reviews?.picks || []).map((n) => "R" + n).join(", ") || "none"}.
Dropped by the checks (reviews and photo choices): ${r.dropped.join("; ") || "none"}.
${r.ok ? "" : `Checks failed: ${r.errors.join("; ")}\n`}
## Flags for Baraa (never on the site)
${flags.map((x) => `- ${x}`).join("\n") || "- none"}
`);
  if (r.dropped.length) console.log("dropped: " + r.dropped.join("; "));
  if (!r.ok) fail("client checks: " + r.errors.join("; "));
  console.log(`client checks ok: ${r.answer.reviews.picks.length} reviews, ${r.answer.work.tiles.length} tiles`);
}
