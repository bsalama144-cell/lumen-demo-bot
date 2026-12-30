// The pool of real searches each post is built around (design 7.5): the questions and related searches Google shows
// on its result pages, read through Apify, minus everything a post could not answer inside the rules.
import { DROP_WORDS } from "./config.mjs";
import { hasLongDash, words } from "./text.mjs";

const RUN_URL = "https://api.apify.com/v2/acts/apify~google-search-scraper/run-sync-get-dataset-items?timeout=180";
const STATES = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado", CT: "connecticut", DE: "delaware", FL: "florida", GA: "georgia",
  HI: "hawaii", ID: "idaho", IL: "illinois", IN: "indiana", IA: "iowa", KS: "kansas", KY: "kentucky", LA: "louisiana", ME: "maine", MD: "maryland",
  MA: "massachusetts", MI: "michigan", MN: "minnesota", MS: "mississippi", MO: "missouri", MT: "montana", NE: "nebraska", NV: "nevada", NH: "new hampshire", NJ: "new jersey",
  NM: "new mexico", NY: "new york", NC: "north carolina", ND: "north dakota", OH: "ohio", OK: "oklahoma", OR: "oregon", PA: "pennsylvania", RI: "rhode island", SC: "south carolina",
  SD: "south dakota", TN: "tennessee", TX: "texas", UT: "utah", VT: "vermont", VA: "virginia", WA: "washington", WV: "west virginia", WI: "wisconsin", WY: "wyoming",
};
// Words a related search may hold without the client's site using them.
const STOP = new Set("a an the and or of to for in on at by with near me my your you i it is are do does can should will how what when why where which who shop shops service services company local".split(" "));
const PLAIN = /^[\p{L}\s'\u2019?,.-]+$/u;   // letters and plain punctuation only: no digit, no sign, no address, no markup

const norm = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const key = (s) => norm(s).toLowerCase().replace(/[?.!]+$/, "").trim();
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrase = (p, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{N}])${norm(p).split(" ").map(escRe).join("\\s+")}(?![\\p{L}\\p{N}])`, flags);
const DROPS = DROP_WORDS.map((w) => phrase(w));
const ownState = (state) => { const s = norm(state); return STATES[s.toUpperCase()] || s.toLowerCase(); };

// What the actor's result pages hold: [{ text, kind: "question" | "related" }], each search once whatever its case.
export function fromSerp(items) {
  const out = [], seen = new Set();
  const add = (text, kind) => { const t = norm(text), k = key(t); if (!t || seen.has(k)) return; seen.add(k); out.push({ text: t, kind }); };
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it !== "object") continue;
    for (const p of Array.isArray(it.peopleAlsoAsk) ? it.peopleAlsoAsk : []) if (p && typeof p.question === "string") add(p.question, "question");
    for (const r of Array.isArray(it.relatedQueries) ? it.relatedQueries : []) if (r && typeof r.title === "string") add(r.title, "related");
  }
  return out;
}

// A question from Google is written as a sentence, so a capital letter after its first word is a name: a town or a brand.
// His own city and state, "I" and short all-capital words (UV, SUV) are not.
function namesSomething(text, ctx) {
  const mine = new Set([...words(ctx.city), ...words(ownState(ctx.state))]);
  return text.split(" ").slice(1).some((tok) => {
    const bare = tok.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (!/^\p{Lu}/u.test(bare) || bare === "I" || /^I['\u2019]/.test(bare) || /^\p{Lu}{2,5}s?$/u.test(bare)) return false;
    return !mine.has(bare.toLowerCase());
  });
}

// candidate: a string or { text, kind }. ctx: { city, state, otherTowns, avoid, siteWords } (siteWords: every word the site uses).
export function usable(candidate, ctx = {}) {
  const text = norm(candidate && typeof candidate === "object" ? candidate.text : candidate);
  const kind = candidate && typeof candidate === "object" ? candidate.kind : null;
  if (!text || !PLAIN.test(text) || hasLongDash(text)) return false;
  const w = words(text);
  if (w.length < 3 || w.length > 12) return false;
  const low = text.toLowerCase();
  const ranked = low.replace(/\bbest\s+time\b/g, "good time");   // "best time of year" is one of the title patterns
  if (DROPS.some((re) => re.test(ranked))) return false;
  const city = norm(ctx.city).toLowerCase();
  for (const town of ctx.otherTowns || []) { const t = norm(town).toLowerCase(); if (t && t !== city && phrase(t).test(low)) return false; }
  if ((ctx.avoid || []).some((word) => phrase(word).test(low))) return false;
  const own = ownState(ctx.state);
  const rest = own ? low.replace(phrase(own, "giu"), " ") : low;
  if (Object.values(STATES).some((name) => name !== own && phrase(name).test(rest))) return false;
  if (kind === "question" && namesSomething(text, ctx)) return false;
  if (kind === "related" && ctx.siteWords && !w.every((x) => STOP.has(x) || ctx.siteWords.has(x))) return false;
  return true;
}

export const siteWordsOf = (site) => new Set(words([site.siteText, ...(site.pages || []).flatMap((p) => [p.title, p.h1])].filter(Boolean).join(" ")));

// The services a site lists, as short lower-case names without the town: "Car tinting in Ukiah, CA" -> "car tinting".
export function serviceNames(site) {
  const pages = site.pages || [];
  const svc = pages.filter((p) => (p.types || []).includes("Service"));
  const city = norm(site.city);
  const clean = (s) => {
    let name = norm(s).split("|")[0];
    if (city) name = name.replace(new RegExp(`\\s*(?:,|\\bin\\b|\\bnear\\b)?\\s*${escRe(city)}(?![\\p{L}]).*$`, "iu"), "");
    return name.toLowerCase().replace(/[^\p{L}\s'-]/gu, " ").replace(/\s+/g, " ").trim();
  };
  const out = [];
  for (const p of svc.length ? svc : pages.filter((x) => x.path === "/")) {
    const name = clean(p.h1) || clean(p.title);
    if (name && words(name).length <= 6 && !out.includes(name)) out.push(name);
  }
  return out;
}

// Every angle is one kind of search. The list is walked four searches at a time, so no search is sent twice
// until every service has been asked from every angle.
const ANGLES = [
  [(s) => s, (s, city) => (city ? `${s} ${city}` : `${s} near me`)],
  [(s) => `${s} problems`, (s) => `how to choose ${s}`],
  [(s) => `${s} mistakes`, (s) => `signs you need ${s}`],
  [(s) => `${s} aftercare`, (s) => `how often ${s}`],
  [(s) => `how to prepare for ${s}`, (s) => `${s} tips`],
];
// names: what to ask about instead of every service on the site (a client's focus).
export function queriesFor(site, round = 0, names = serviceNames(site)) {
  const city = norm(site.city).toLowerCase();
  const all = [];
  for (const pair of ANGLES) for (const s of names) for (const f of pair) { const q = f(s, city); if (!all.includes(q)) all.push(q); }
  const out = [];
  for (let i = 0; i < Math.min(4, all.length); i++) out.push(all[(4 * Math.max(0, round) + i) % all.length]);
  return out;
}

// Is this search about the one service a client wants pushed? focus: its names in clients.json, such as ["mini split"].
// "Are mini-splits noisy?" is: the plural and a hyphen count as the same name.
export const onFocus = (text, focus) => (focus || []).some((name) => new RegExp(`(?<![\\p{L}\\p{N}])${norm(name).split(" ").map(escRe).join("[\\s-]+")}s?(?![\\p{L}\\p{N}])`, "iu").test(norm(text)));

export const emptyPool = () => ({ pulledAt: "", refills: 0, candidates: [] });

// A pool nothing was ever pulled into starts with the client's first searches (clients.json), so his first posts do not
// wait for the search tool. A question ends with its mark.
export const startPool = (pool, first) => ((pool.candidates || []).length || !(first || []).length ? pool
  : { ...pool, candidates: first.map((text) => ({ text, kind: text.endsWith("?") ? "question" : "related" })) });

// The pool plus the usable new searches from one pull. Nothing is flagged in the pool: a search is used when a post carries it.
// count: which pulls this one belongs to, refills (his services) or focusRefills (his focus). Each walks its own searches.
export function refill(pool, items, ctx, now, count = "refills") {
  const have = new Set((pool.candidates || []).map((c) => key(c.text)));
  const add = fromSerp(items).filter((c) => usable(c, ctx) && !have.has(key(c.text)));
  return { ...pool, pulledAt: now.toISOString(), refills: pool.refills || 0, [count]: (pool[count] || 0) + 1, candidates: [...(pool.candidates || []), ...add] };
}

// The searches to offer the writer: not used on this site, questions first, and none another client's site used while
// fresh ones remain (design 7.6). ok(text) lets the caller drop a search the rules no longer allow.
export function pick(pool, used = [], usedElsewhere = [], ok = () => true) {
  const mine = new Set(used.map(key)), theirs = new Set(usedElsewhere.map(key));
  const open = (pool.candidates || []).filter((c) => !mine.has(key(c.text)) && ok(c.text, c));
  const sorted = [...open.filter((c) => c.kind === "question"), ...open.filter((c) => c.kind !== "question")].map((c) => c.text);
  const fresh = sorted.filter((t) => !theirs.has(key(t)));
  return fresh.length ? fresh : sorted;
}

// One Apify run for all the searches. The token travels in a header and is never part of an address or a message.
export async function fetchSerp(queries, token, fetchFn = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const tok = String(token || "").replace(/\s+/g, "");
  if (!tok) throw new Error("APIFY_TOKEN is not set");
  const list = (queries || []).map(norm).filter(Boolean);
  if (!list.length) throw new Error("there are no searches to send to Apify");
  const body = JSON.stringify({ queries: list.join("\n"), countryCode: "us", languageCode: "en", maxPagesPerQuery: 1, mobileResults: false, saveHtml: false, saveHtmlToKeyValueStore: false });
  let text = "";
  // Another job may hold the account's memory or run slots for a moment: a refused start is tried again for up to a minute.
  for (let tries = 0; ; tries++) {
    let r;
    try {
      r = await fetchFn(RUN_URL, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(240000) });
      text = await r.text();
    } catch { throw new Error("Apify could not be reached"); }
    if (r.ok) break;
    if (!/memory|concurren/i.test(text) || tries >= 11) throw new Error(`Apify answered ${r.status}`);
    await wait(5000);
  }
  let items = null;
  try { items = JSON.parse(text); } catch { /* not JSON */ }
  if (!Array.isArray(items)) throw new Error("Apify gave no result pages");
  return items;
}
