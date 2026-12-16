// Reads a client's live site into facts: its pages, what the business says about itself, its name, city and phone.
import { UA } from "../scripts/lib.mjs";
import { PASS_HEADER } from "../blog-worker/src/logic.js";
import { mainText, stripTags, unesc } from "./text.mjs";

const MAX_PAGES = 40;
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")); return m ? unesc(m[1] ?? m[2]) : null; };
const metaTags = (html) => html.match(/<meta\b[^>]*>/gi) || [];

export function parseSitemap(xml) {
  const s = String(xml || "");
  if (!/<urlset\b/i.test(s)) return [];
  return [...s.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => unesc(m[1]));
}

// Every JSON-LD object on the page, @graph members included. A block that does not parse is skipped.
export function jsonLd(html) {
  const out = [];
  for (const m of String(html || "").matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { out.push(o); if (o["@graph"]) walk(o["@graph"]); } };
      walk(JSON.parse(m[1]));
    } catch { /* not valid data: nothing to read */ }
  }
  return out;
}

// An area served is written as text ("Ukiah CA") or as a place with a name ({"@type": "City", "name": "Dayton, OH"}).
const areaName = (a) => (typeof a === "string" ? a : a && typeof a.name === "string" ? a.name : null) || null;

export function pageFacts(html, url) {
  const h = String(html || "");
  const meta = metaTags(h);
  const ld = jsonLd(h);
  const types = ld.flatMap((o) => (Array.isArray(o["@type"]) ? o["@type"] : o["@type"] ? [o["@type"]] : []));
  const biz = ld.find((o) => o.address || o.telephone || String(o["@id"] || "").endsWith("#business"));
  const tel = h.match(/<a\b[^>]*href\s*=\s*["']tel:([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
  const robots = meta.find((t) => /name\s*=\s*["']robots["']/i.test(t));
  const siteName = meta.find((t) => /property\s*=\s*["']og:site_name["']/i.test(t));
  return {
    url,
    path: new URL(url).pathname,
    title: stripTags((h.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [, ""])[1]),
    h1: stripTags((h.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [, ""])[1]),
    text: mainText(h, ["blockquote"]),
    types,
    noindex: !!robots && /noindex/i.test(attr(robots, "content") || ""),
    siteName: siteName ? attr(siteName, "content") : null,
    ids: [...h.matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]),
    business: biz ? { name: biz.name || null, city: (biz.address && biz.address.addressLocality) || null, state: (biz.address && biz.address.addressRegion) || null, area: areaName([].concat(biz.areaServed || [])[0]) } : null,
    phone: tel ? { tel: tel[1].trim(), display: stripTags(tel[2]) } : null,
  };
}

export async function readSite(domain, fetchFn = fetch) {
  const origin = `https://${domain}`;
  const get = async (path) => {
    // The pass header tells the blog Worker in front of the site to hand the site's own page back untouched (no Guides link, no blog entries in the sitemap).
    const r = await fetchFn(origin + path, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", [PASS_HEADER]: "pass" }, redirect: "follow" });
    return { status: r.status, type: r.headers.get("content-type") || "", body: await r.text() };
  };
  let home;
  try { home = await get("/"); } catch { throw new Error("the site could not be read (no answer)"); }
  if (home.status !== 200 || !/html/i.test(home.type)) throw new Error(`the site could not be read (${home.status})`);

  let sm = { status: 0, body: "" };
  try { sm = await get("/sitemap.xml"); } catch { /* no sitemap */ }
  const hasSitemap = sm.status === 200 && /<\/urlset>/i.test(sm.body);
  const paths = ["/"];
  for (const loc of hasSitemap ? parseSitemap(sm.body) : []) {
    let u; try { u = new URL(loc); } catch { continue; }
    if (u.hostname.replace(/^www\./, "") !== domain.replace(/^www\./, "")) continue;
    if (u.pathname === "/blog" || u.pathname.startsWith("/blog/")) continue;
    if (!paths.includes(u.pathname) && paths.length < MAX_PAGES) paths.push(u.pathname);
  }

  const pages = [], html = {};
  for (const p of paths) {
    let r = home;
    if (p !== "/") { try { r = await get(p); } catch { continue; } }
    if (r.status !== 200 || !/html/i.test(r.type)) continue;
    const f = pageFacts(r.body, origin + p);
    if (f.noindex) continue;
    pages.push(f);
    html[p] = r.body;
  }
  const h = pages[0];
  const biz = h.business || {};
  // A business with no street address names the area it serves, such as "Ukiah CA".
  const area = String(biz.area || "").match(/^(.*?)[,\s]+([A-Z]{2})$/);
  return {
    domain, origin, pages, html, hasSitemap,
    siteText: pages.map((p) => p.text).join("\n"),
    siteName: h.siteName || biz.name || domain,
    city: biz.city || (area ? area[1].trim() : null),
    state: biz.state || (area ? area[2] : null),
    phone: h.phone,
    homeTitle: h.title,
    homeIds: h.ids,
  };
}
