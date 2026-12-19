// Live check of the 6-item SEO checklist Baraa sent on 17 Dec 2026, on each client domain.
// Per domain: a Lighthouse mobile lab run (speed and Lighthouse's SEO audits), the home page's business data
// (JSON-LD), robots.txt rules per search and AI bot, the sitemap, the answer each bot's user agent gets from the
// site, how much text is in the raw HTML (what a bot that runs no scripts reads), and llms.txt.
// It changes nothing and deploys nothing.
// Usage: node .github/scripts/seo-checklist.mjs domain [domain ...]
// Local test: SEO_BASE=http://127.0.0.1:8765 SEO_NO_LH=1 node .github/scripts/seo-checklist.mjs example.com
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BOTS = [
  ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
  ["Bingbot", "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"],
  ["OAI-SearchBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot"],
  ["ChatGPT-User", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot"],
  ["GPTBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.3; +https://openai.com/gptbot"],
  ["PerplexityBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot"],
  ["ClaudeBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ClaudeBot/1.0; +claudebot@anthropic.com"],
];
const ROBOT_NAMES = ["Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "GPTBot", "PerplexityBot", "ClaudeBot", "Google-Extended", "Applebot-Extended"];
const NOT_BUSINESS = new Set(["WebSite", "WebPage", "BreadcrumbList", "FAQPage", "Service", "ItemList", "ImageObject", "Article", "BlogPosting", "Offer", "OfferCatalog", "Person", "ContactPage", "AboutPage", "CollectionPage", "SiteNavigationElement"]);

async function get(url, ua = BROWSER) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { headers: { "user-agent": ua, accept: "text/html,application/xhtml+xml,*/*" }, redirect: "follow", signal: AbortSignal.timeout(30000) });
    const ms = Math.round(performance.now() - t0); // fetch resolves when the headers arrive
    const body = await res.text();
    return { status: res.status, ms, body, headers: Object.fromEntries(res.headers), url: res.url };
  } catch (e) {
    return { status: 0, ms: Math.round(performance.now() - t0), body: "", headers: {}, url, error: String(e.cause?.code || e.message) };
  }
}

export function parseRobots(txt) {
  const groups = [];
  let cur = null;
  let lastUA = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastUA) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastUA = true;
    } else {
      lastUA = false;
      if (cur && (key === "allow" || key === "disallow")) cur.rules.push({ allow: key === "allow", path: val });
    }
  }
  return groups;
}

export function allowed(groups, bot, path = "/") {
  const b = bot.toLowerCase();
  let match = groups.filter((g) => g.agents.some((a) => a !== "*" && a === b));
  if (!match.length) match = groups.filter((g) => g.agents.includes("*"));
  let best = null;
  for (const r of match.flatMap((g) => g.rules)) {
    if (!r.path) continue; // an empty Disallow allows everything
    const anchored = r.path.endsWith("$");
    const body = anchored ? r.path.slice(0, -1) : r.path;
    const re = new RegExp("^" + body.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + (anchored ? "$" : ""));
    if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function businessData(html) {
  const blocks = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const items = [];
  const errors = [];
  for (const b of blocks) {
    try {
      const j = JSON.parse(b);
      for (const x of Array.isArray(j) ? j : [j]) {
        if (x && x["@graph"]) items.push(...x["@graph"]);
        else items.push(x);
      }
    } catch (e) {
      errors.push(String(e.message).slice(0, 80));
    }
  }
  const types = items.map((x) => [].concat(x?.["@type"] ?? "?").join("+"));
  const biz = items.find((x) => [].concat(x?.["@type"] ?? []).some((t) => !NOT_BUSINESS.has(t)));
  const fields = {};
  if (biz) {
    for (const k of ["name", "telephone", "url", "address", "areaServed", "geo", "openingHoursSpecification", "openingHours", "image", "logo", "sameAs", "priceRange", "description", "hasOfferCatalog", "makesOffer", "aggregateRating", "review"]) {
      if (biz[k] !== undefined) fields[k] = true;
    }
  }
  const street = Boolean(biz && biz.address && typeof biz.address === "object" && biz.address.streetAddress);
  return { blocks: blocks.length, errors, types, bizType: biz ? [].concat(biz["@type"]).join("+") : null, fields: Object.keys(fields), street };
}

function lighthouse(url) {
  const out = `/tmp/lh-${new URL(url).host.replace(/[^a-z0-9.]/gi, "_")}.json`;
  try {
    execFileSync("lighthouse", [url, "--quiet", "--only-categories=performance,seo", "--output=json", `--output-path=${out}`, "--chrome-flags=--headless=new --no-sandbox --disable-gpu"], { stdio: ["ignore", "ignore", "pipe"], timeout: 240000 });
  } catch (e) {
    return { error: String(e.stderr || e.message).slice(0, 300) };
  }
  const r = JSON.parse(readFileSync(out, "utf8"));
  const a = r.audits;
  const n = (id) => a[id]?.numericValue;
  const seoFails = (r.categories.seo?.auditRefs ?? [])
    .map((ref) => a[ref.id])
    .filter((x) => x && typeof x.score === "number" && x.score < 1 && !["manual", "notApplicable", "informative"].includes(x.scoreDisplayMode))
    .map((x) => x.id);
  const opps = Object.values(a)
    .map((x) => ({ id: x.id, s: Math.max(x.details?.overallSavingsMs ?? 0, x.metricSavings?.LCP ?? 0, x.metricSavings?.FCP ?? 0) }))
    .filter((o) => o.s >= 150)
    .sort((p, q) => q.s - p.s)
    .slice(0, 4)
    .map((o) => `${o.id} ${Math.round(o.s)}ms`);
  return {
    version: r.lighthouseVersion,
    perf: Math.round((r.categories.performance?.score ?? 0) * 100),
    seo: Math.round((r.categories.seo?.score ?? 0) * 100),
    fcp: n("first-contentful-paint"),
    lcp: n("largest-contentful-paint"),
    tbt: n("total-blocking-time"),
    cls: n("cumulative-layout-shift"),
    si: n("speed-index"),
    ttfb: n("server-response-time"),
    kb: Math.round((n("total-byte-weight") ?? 0) / 1024),
    requests: a["network-requests"]?.details?.items?.length,
    seoFails,
    opps,
    detail: process.env.LH_DETAIL ? lhDetail(a) : undefined,
  };
}

// LH_DETAIL=1: what makes a slow page slow (scripts, long tasks, heavy files, the LCP element, layout shifts).
function lhDetail(a) {
  const items = (id) => a[id]?.details?.items ?? [];
  const short = (u) => String(u ?? "").replace(/^https?:\/\//, "").slice(0, 90);
  const kb = (b) => Math.round((b ?? 0) / 1024) + "KB";
  return {
    bootup: items("bootup-time").slice(0, 6).map((x) => `${short(x.url)} total ${Math.round(x.total)}ms scripting ${Math.round(x.scripting)}ms`),
    thirdParty: items("third-party-summary").slice(0, 6).map((x) => `${x.entity?.text ?? x.entity} main ${Math.round(x.mainThreadTime ?? 0)}ms ${kb(x.transferSize)}`),
    longTasks: items("long-tasks").slice(0, 6).map((x) => `${short(x.url)} ${Math.round(x.duration)}ms at ${Math.round(x.startTime)}ms`),
    heaviest: items("total-byte-weight").slice(0, 8).map((x) => `${short(x.url)} ${kb(x.totalBytes)}`),
    images: items("image-delivery-insight").slice(0, 8).map((x) => `${short(x.url)} ${kb(x.totalBytes)} could save ${kb(x.wastedBytes)}`),
    lcpElement: JSON.stringify(a["largest-contentful-paint-element"]?.details ?? a["lcp-breakdown-insight"]?.details ?? null).slice(0, 700),
    linkText: items("link-text").slice(0, 6).map((x) => `${short(x.href)} "${x.text}"`),
    shifts: (items("layout-shifts").length ? items("layout-shifts") : items("cls-culprits-insight")).slice(0, 5).map((x) => JSON.stringify(x).slice(0, 300)),
  };
}

const sec = (ms) => (typeof ms === "number" ? (ms / 1000).toFixed(1) + "s" : "-");
const rows = [];
for (const d of process.argv.slice(2)) {
  const base = process.env.SEO_BASE || `https://${d}`;
  const home = await get(base + "/");
  const again = [await get(base + "/"), await get(base + "/")];
  const robots = await get(base + "/robots.txt");
  const groups = robots.status === 200 ? parseRobots(robots.body) : [];
  const rules = Object.fromEntries(ROBOT_NAMES.map((b) => [b, allowed(groups, b, "/") ? "allow" : "BLOCK"]));
  const sm = await get(base + "/sitemap.xml");
  const locs = [...sm.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
  const llms = await get(base + "/llms.txt");
  const bots = {};
  for (const [name, ua] of BOTS) {
    const r = await get(base + "/", ua);
    const challenge = /just a moment|cf-chl|attention required|enable javascript and cookies/i.test(r.body);
    bots[name] = `${r.status}${challenge ? " challenge" : ""}${r.error ? " " + r.error : ""}`;
  }
  const text = visibleText(home.body);
  const row = {
    domain: d,
    status: home.status,
    finalUrl: home.url,
    error: home.error,
    firstMs: home.ms,
    repeatMs: again.map((x) => x.ms),
    cfCache: home.headers["cf-cache-status"] || "",
    encoding: home.headers["content-encoding"] || "",
    cacheControl: home.headers["cache-control"] || "",
    htmlKB: Math.round(home.body.length / 1024),
    words: text ? text.split(" ").length : 0,
    title: (home.body.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || "",
    robots: { status: robots.status, sitemapLine: /^\s*sitemap\s*:/im.test(robots.body), rules },
    sitemap: { status: sm.status, urls: locs.length, lastmods: (sm.body.match(/<lastmod>/g) || []).length },
    llms: llms.status,
    bots,
    business: businessData(home.body),
    lh: process.env.SEO_NO_LH ? { skipped: true } : lighthouse(base + "/"),
  };
  rows.push(row);
  console.log(`\n===== ${d}`);
  console.log(JSON.stringify(row));
  if (Object.values(rules).includes("BLOCK") || rows.length === 1) console.log(`robots.txt (${robots.status}):\n${robots.body.slice(0, 2500)}`);
}

console.log("\n===== SUMMARY (Lighthouse mobile lab run, one run per site)");
for (const r of rows) {
  const lh = r.lh || {};
  const blocked = Object.entries(r.robots.rules).filter(([, v]) => v !== "allow").map(([k]) => k).join(",") || "none";
  console.log(
    [
      r.domain,
      `home ${r.status}${r.error ? " " + r.error : ""}`,
      `perf ${lh.perf ?? "-"}`,
      `seo ${lh.seo ?? "-"}`,
      `LCP ${sec(lh.lcp)}`,
      `FCP ${sec(lh.fcp)}`,
      `TBT ${lh.tbt !== undefined ? Math.round(lh.tbt) + "ms" : "-"}`,
      `CLS ${typeof lh.cls === "number" ? lh.cls.toFixed(3) : "-"}`,
      `first ${r.firstMs}ms then ${r.repeatMs.join("/")}ms`,
      `${lh.kb ?? "-"}KB`,
      `${r.words} words in raw HTML`,
      `biz ${r.business.bizType} (${r.business.blocks} blocks${r.business.errors.length ? ", ERRORS " + r.business.errors.join(";") : ""}, street ${r.business.street})`,
      `sitemap ${r.sitemap.status} ${r.sitemap.urls} urls ${r.sitemap.lastmods} lastmod`,
      `robots ${r.robots.status} sitemap-line ${r.robots.sitemapLine} blocked ${blocked}`,
      `llms ${r.llms}`,
    ].join(" | ")
  );
  console.log("   bots: " + Object.entries(r.bots).map(([k, v]) => `${k} ${v}`).join(", "));
  console.log("   business fields: " + r.business.fields.join(","));
  if (lh.opps?.length) console.log("   biggest savings: " + lh.opps.join(", "));
  if (lh.seoFails?.length) console.log("   lighthouse seo fails: " + lh.seoFails.join(", "));
  if (lh.error) console.log("   lighthouse error: " + lh.error);
  if (lh.detail) for (const [k, v] of Object.entries(lh.detail)) console.log(`   ${k}: ` + (Array.isArray(v) ? v.join(" || ") : v));
}
