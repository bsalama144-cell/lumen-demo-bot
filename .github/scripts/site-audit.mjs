// Weekly audit of every page on each client site, from GitHub (nothing is changed): every address in the
// site's sitemap.xml answers 200 with no redirect, has one title, a meta description, exactly one h1, a
// canonical link to itself, no noindex (robots tag or X-Robots-Tag header), business data (JSON-LD) that
// parses, alt text on every image, and no internal link that answers an error. Notes, which do not fail the
// run: the same title or description on two pages, and a sitemap page no other page links to.
// Cloudflare's own /cdn-cgi/ addresses (its e-mail scrambling link) are not checked: a browser never asks for them.
// node .github/scripts/site-audit.mjs tintprosukiah.com smctowing.com ...
import { pathToFileURL } from "node:url";

// Cloudflare answers scripted requests without a browser's name with error 1010
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
};
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
// one trailing slash rule for comparing addresses: https://a.com/b/ and https://a.com/b are the same page
export const norm = (u) => { const x = new URL(u); x.hash = ""; return x.origin + (x.pathname.replace(/\/index\.html$/, "/").replace(/\/+$/, "") || "") + x.search; };

// The checks on one page's HTML. Returns { errors, notes, title, description, links }
export function checkPage(url, html, robotsHeader = "") {
  const errors = [], notes = [];
  const body = html.replace(/<!--[\s\S]*?-->/g, "");
  const titles = [...body.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => decode(m[1].trim()));
  if (titles.length !== 1 || !titles[0]) errors.push(titles.length ? (titles[0] ? `${titles.length} titles` : "empty title") : "no title");
  const metas = [...body.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const descTag = metas.find((t) => (attr(t, "name") || "").toLowerCase() === "description");
  const description = descTag ? decode((attr(descTag, "content") || "").trim()) : "";
  if (!description) errors.push("no meta description");
  const h1s = (body.match(/<h1[\s>]/gi) || []).length;
  if (h1s !== 1) errors.push(`${h1s} h1 headings`);
  const canonTag = [...body.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => (attr(t, "rel") || "").toLowerCase() === "canonical");
  const canon = canonTag ? attr(canonTag, "href") : null;
  if (!canon) errors.push("no canonical link");
  else if (norm(new URL(canon, url).href) !== norm(url)) errors.push(`canonical points to ${canon}`);
  for (const t of metas) {
    const n = (attr(t, "name") || "").toLowerCase();
    if ((n === "robots" || n === "googlebot" || n === "bingbot") && /noindex/i.test(attr(t, "content") || "")) errors.push(`noindex in the ${n} tag`);
  }
  if (/noindex/i.test(robotsHeader)) errors.push("noindex in the X-Robots-Tag header");
  for (const m of body.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(m[1]); } catch (e) { errors.push(`business data (JSON-LD) does not parse: ${e.message.slice(0, 80)}`); }
  }
  const noAlt = [...body.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]).filter((t) => attr(t, "alt") === null);
  if (noAlt.length) errors.push(`${noAlt.length} image(s) with no alt text, first: ${(attr(noAlt[0], "src") || "").slice(0, 80)}`);
  const host = new URL(url).host;
  const links = new Set();
  for (const m of body.matchAll(/<a\b[^>]*>/gi)) {
    const href = attr(m[0], "href");
    if (!href || /^(#|tel:|sms:|mailto:|javascript:)/i.test(href)) continue;
    let u; try { u = new URL(decode(href), url); } catch { continue; }
    if (u.host === host && /^https?:$/.test(u.protocol) && !u.pathname.startsWith("/cdn-cgi/")) links.add(norm(u.href));
  }
  return { errors, notes, title: titles[0] || "", description, links: [...links] };
}

export const sitemapUrls = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decode(m[1]));

async function get(url) {
  const r = await fetch(url, { redirect: "manual", headers: { "user-agent": UA } });
  return { status: r.status, location: r.headers.get("location"), robots: r.headers.get("x-robots-tag") || "", text: r.status === 200 ? await r.text() : "" };
}

async function audit(domain) {
  const errors = [], notes = [];
  const sm = await get(`https://${domain}/sitemap.xml`);
  if (sm.status !== 200) return { errors: [`sitemap.xml answered ${sm.status}`], notes, pages: 0 };
  const urls = sitemapUrls(sm.text);
  if (!urls.length) return { errors: ["sitemap.xml lists no pages"], notes, pages: 0 };
  const inSitemap = new Set(urls.map(norm)), linkedFrom = new Map(), seenTitle = new Map(), seenDesc = new Map(), internal = new Set();
  for (const url of urls) {
    const page = new URL(url).pathname;
    let r;
    try { r = await get(url); } catch (e) { errors.push(`${page}: ${e.message}`); continue; }
    if (r.status !== 200) { errors.push(`${page}: answered ${r.status}${r.location ? ` (to ${r.location})` : ""}`); continue; }
    const c = checkPage(url, r.text, r.robots);
    for (const e of c.errors) errors.push(`${page}: ${e}`);
    for (const n of c.notes) notes.push(`${page}: ${n}`);
    if (c.title) seenTitle.set(c.title, [...(seenTitle.get(c.title) || []), page]);
    if (c.description) seenDesc.set(c.description, [...(seenDesc.get(c.description) || []), page]);
    for (const l of c.links) {
      if (l !== norm(url)) linkedFrom.set(l, (linkedFrom.get(l) || 0) + 1);
      internal.add(l);
    }
  }
  // internal links that are not sitemap pages: they must answer too (a redirect is fine here)
  for (const l of internal) {
    if (inSitemap.has(l) || /\.(webp|png|jpe?g|gif|svg|ico|pdf|css|js|xml|txt|woff2?)$/i.test(l)) continue;
    let r; try { r = await get(l.endsWith("/") || /\.[a-z0-9]+$/i.test(new URL(l).pathname) ? l : `${l}/`); } catch (e) { errors.push(`link to ${l}: ${e.message}`); continue; }
    if (r.status >= 400) errors.push(`link to ${new URL(l).pathname} answers ${r.status}`);
  }
  for (const [t, pages] of seenTitle) if (pages.length > 1) notes.push(`same title on ${pages.join(", ")}: "${t.slice(0, 60)}"`);
  for (const [, pages] of seenDesc) if (pages.length > 1) notes.push(`same description on ${pages.join(", ")}`);
  for (const u of urls) { const p = new URL(u).pathname; if (p !== "/" && !linkedFrom.get(norm(u))) notes.push(`${p}: no other page links to it`); }
  return { errors, notes, pages: urls.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let fail = 0;
  for (const domain of process.argv.slice(2)) {
    const { errors, notes, pages } = await audit(domain).catch((e) => ({ errors: [e.message], notes: [], pages: 0 }));
    if (errors.length) { fail = 1; console.log(`FAILED: ${domain} (${pages} pages)`); for (const e of errors) console.log(`  error: ${e}`); }
    else console.log(`ok: ${domain} (${pages} pages)`);
    for (const n of notes) console.log(`  note: ${n}`);
  }
  process.exit(fail);
}
