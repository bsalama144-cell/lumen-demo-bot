// The owner's form answers: cleaned, and read for the numbers, web address and page names the client build needs.
// CLI: node client-form.mjs write <outFile>   reads the form (object), photo links (array), his two GoHighLevel form
// ids and his Site Phone from the event file at $GITHUB_EVENT_PATH, writes the cleaned form.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { MAX_ANSWER, MAX_PHOTOS, RESERVED_PAGES, GHL_FORM_ID } from "./client-config.mjs";
import { fail } from "./lib.mjs";

const KEYS = ["hours_areas", "locations", "services", "web_address", "anything_else"];

// His own GoHighLevel forms, from the Quote Form ID and Feedback Form ID on his contact. Empty leaves the site's own form
// in place. Anything else that is not a form id stops the build, so a bad paste never ships a site without his form.
export function formIds(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const read = (key, label) => {
    const v = typeof r[key] === "string" ? r[key].trim() : "";
    if (v && !GHL_FORM_ID.test(v)) throw new Error(`the ${label} on his contact is not a GoHighLevel form id (20 letters and digits)`);
    return v;
  };
  return { quote: read("quote", "Quote Form ID"), feedback: read("feedback", "Feedback Form ID") };
}

// His Site Phone, the number his site shows in place of his Google listing's (his GoHighLevel business number), as +1
// and ten digits. Empty keeps the listing's number. Anything that is not a US number stops the build, so a bad paste never
// ships a site with the wrong number on it.
export function sitePhone(raw) {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return "";
  const d = v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d) || /[^\d\s().+-]/.test(v)) throw new Error("the Site Phone on his contact is not a 10 digit US phone number");
  return `+1${d}`;
}

export function cleanForm(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const k of KEYS) {
    const v = typeof r[k] === "string" ? r[k].trim() : "";
    if (v.length > MAX_ANSWER) throw new Error(`his ${k.replace(/_/g, " ")} answer is longer than 6,000 characters`);
    out[k] = v;
  }
  out.photos = (Array.isArray(r.photos) ? r.photos : []).filter((p) => typeof p === "string" && p.startsWith("https://")).slice(0, MAX_PHOTOS);
  const ids = formIds(r.ghl_forms);
  if (ids.quote || ids.feedback) out.ghl_forms = ids;
  const phone = sitePhone(r.site_phone);
  if (phone) out.site_phone = phone;
  return out;
}

export function domainOf(webAddress) {
  const d = String(webAddress || "").toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
  return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) ? d : "";
}

export function formWords(form) {
  return KEYS.map((k) => (form && form[k]) || "").join(" ");
}

const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const WORDS = { ...UNITS, ten: 10, eleven: 11, twelve: 12, noon: 12, midnight: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
// "twenty five" and "twenty-five" are one number, 25 (controller ruling, fix round 1)
const WORD_RE = new RegExp(`(?<![a-z])(?:(${Object.keys(TENS).join("|")})(?:(?:\\s+|-)(${Object.keys(UNITS).join("|")}))?|(${Object.keys(WORDS).join("|")}))(?![a-z])`, "gi");
// for the claim check: a tens word and a unit word, the two halves of a number like "twenty five"
export const TENS_WORD = `(?:${Object.keys(TENS).join("|")})`;
export const UNIT_WORD = `(?:${Object.keys(UNITS).join("|")})`;

export function numbersIn(text) {
  const s = String(text || "");
  const out = new Set();
  for (const m of s.matchAll(/\d{1,3}(?:,\d{3})+(?!\d)|\d+/g)) out.add(String(Number(m[0].replace(/,/g, ""))));
  for (const m of s.matchAll(WORD_RE)) {
    out.add(String(m[1] ? TENS[m[1].toLowerCase()] + (m[2] ? UNITS[m[2].toLowerCase()] : 0) : WORDS[m[3].toLowerCase()]));
  }
  return out;
}

export function pageSlugs(titles) {
  const used = new Set();
  return titles.map((t) => {
    // Ruling: an empty slug starts from "service" so no page path begins with a dash
    const base = String(t || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "service";
    let s = base;
    for (let n = 2; RESERVED_PAGES.includes(s) || used.has(s); n++) s = `${base}-${n}`;
    used.add(s);
    return s;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, outFile] = process.argv.slice(2);
  if (cmd !== "write" || !outFile) fail("usage: node client-form.mjs write <outFile>");
  // From the run's event file, never from env, so nothing from a contact is printed in a step's env header (final
  // review F1). A Worker run carries client_payload.form, .photos, .ghl_forms and .site_phone; a manual run carries
  // inputs.form_json (with ghl_forms inside it, when he has form ids), inputs.photos_json as JSON text and inputs.site_phone.
  let form, photos, forms, phone;
  try {
    const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH || "", "utf8"));
    if (event && event.client_payload) {
      form = event.client_payload.form;
      photos = event.client_payload.photos ?? [];
      forms = event.client_payload.ghl_forms;
      phone = event.client_payload.site_phone;
    } else {
      const inputs = (event && event.inputs) || {};
      form = JSON.parse(inputs.form_json || "{}");
      photos = JSON.parse(inputs.photos_json || "[]");
      forms = form && form.ghl_forms;
      phone = inputs.site_phone;
    }
  } catch { fail("the form answers did not arrive as JSON"); }
  if (!form || typeof form !== "object" || Array.isArray(form) || !Array.isArray(photos)) fail("the form answers did not arrive as JSON");
  let clean;
  try { clean = cleanForm({ ...form, photos, ghl_forms: forms, site_phone: phone }); } catch (e) { fail(e.message); }
  fs.writeFileSync(outFile, JSON.stringify(clean, null, 1));
}
