// Pure text helpers for the weekly blog job. No file, no network.
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export const unesc = (s) => String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k in ENT) return ENT[k];
  if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16) || 32);
  if (k.startsWith("#")) return String.fromCodePoint(parseInt(k.slice(1), 10) || 32);
  return " ";
});

// What a reader reads in the page's main part: no forms, menus, footers, scripts, styles, comments or tags.
// alsoDrop names more elements to leave out, such as "blockquote" (a customer's review is not the business speaking).
export function mainText(html, alsoDrop = []) {
  const h = String(html || "");
  let inner = (h.match(/<main\b[^>]*>([\s\S]*)<\/main>/i) || h.match(/<body\b[^>]*>([\s\S]*)<\/body>/i) || [, h])[1];
  inner = inner.replace(/<!--[\s\S]*?-->/g, " ");
  for (const tag of alsoDrop) inner = inner.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, "gi"), " ");
  return unesc(inner
    .replace(/<(form|header|nav|footer|script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
export const stripTags = (html) => unesc(String(html || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

// Same word rule as mainWords in scripts/client-checks.mjs.
export const words = (text) => String(text || "").toLowerCase().match(/[\p{L}\p{N}]+(?:['\u2019]\p{L}+)?/gu) || [];
export const wordCount = (text) => words(text).length;

export function runs5(text) {
  const w = words(text), out = new Set();
  for (let i = 0; i + 5 <= w.length; i++) out.add(w.slice(i, i + 5).join(" "));
  return out;
}

// The share of the draft that is not new: its own 5-word runs that the other text also holds.
export function shareOfDraft(draftText, otherText) {
  const a = runs5(draftText);
  if (!a.size) return 0;
  const b = runs5(otherText);
  let shared = 0;
  for (const run of a) if (b.has(run)) shared++;
  return shared / a.size;
}

export const hasLongDash = (s) => /[\u2013\u2014]/.test(String(s || ""));
export const digitRuns = (s) => String(s || "").match(/\d+/g) || [];

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function slugOf(s) {
  const base = String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (base.length <= 60) return base;
  const cut = base.slice(0, 61);
  return cut.slice(0, cut.lastIndexOf("-") > 20 ? cut.lastIndexOf("-") : 60).replace(/-+$/g, "");
}

// One plain line for a note or a reason: no line break, no long dash, at most max characters.
export function oneLine(s, max = 400) {
  const t = String(s || "").replace(/\s*[\u2012-\u2015]\s*/g, ", ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 4).trimEnd()} ...` : t;
}
