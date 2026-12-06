// The page maker (design 7.3). A post is data; this wraps it in the client's own page shell, read from his live site,
// and writes the static files the Worker serves. Every string from the writer is escaped here.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { esc, unesc, stripTags, hasLongDash } from "./text.mjs";
import { FOOTER_LINK, INDEX_HEADING } from "./config.mjs";

const CSS = fs.readFileSync(new URL("./blog.css", import.meta.url), "utf8");
const CSS_V = crypto.createHash("sha256").update(CSS).digest("hex").slice(0, 10);
const BAD_TYPES = ["FAQPage", "Review", "AggregateRating"];
const attrOf = (tag, name) => { const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")); return m ? (m[1] ?? m[2]) : null; };
const metaContent = (head, key) => { const t = (head.match(/<meta\b[^>]*>/gi) || []).find((x) => new RegExp(`(?:name|property)\\s*=\\s*["']${key}["']`, "i").test(x)); return t ? unesc(attrOf(t, "content") || "") : null; };
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const postUrl = (site, post) => `${site.origin}/blog/${post.slug}/`;

// ---------- the shell ----------

function rootAddress(value, pageUrl, ctx) {
  const v = value.trim();
  if (!v) return value;
  if (v.startsWith("#")) {
    const id = v.slice(1);
    if (!id || ctx.pageIds.has(id)) return v;
    return (ctx.homeIds.has(id) ? "/" : ctx.shellPath) + v;
  }
  if (v.startsWith("//") || (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:/i.test(v))) return value;
  let u;
  try { u = new URL(v, pageUrl); } catch { return value; }
  if (u.host !== new URL(pageUrl).host) return value;
  return u.pathname + u.search + u.hash;
}
function rootAddresses(chunk, pageUrl, ctx) {
  return chunk
    .replace(/(\s(?:href|src|action|poster|data-src)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (m, pre, q, a, b) => `${pre}"${rootAddress(a ?? b, pageUrl, ctx)}"`)
    .replace(/(\ssrcset\s*=\s*)("([^"]*)"|'([^']*)')/gi, (m, pre, q, a, b) => `${pre}"${(a ?? b).split(",").map((part) => { const [u, ...d] = part.trim().split(/\s+/); return [rootAddress(u, pageUrl, ctx), ...d].join(" "); }).join(", ")}"`);
}

function keepHead(head) {
  return head
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<title\b[\s\S]*?<\/title>/gi, "")
    .replace(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<meta\b[^>]*>/gi, (t) => (/(?:name|property)\s*=\s*["'](?:description|robots|googlebot|og:[^"']*|twitter:[^"']*|article:[^"']*)["']/i.test(t) ? "" : t))
    .replace(/<link\b[^>]*>/gi, (t) => (/rel\s*=\s*["'](?:canonical|alternate)["']/i.test(t) || (/rel\s*=\s*["']preload["']/i.test(t) && /as\s*=\s*["']image["']/i.test(t)) ? "" : t))
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
}

function addFooterLink(bottom, n, pageUrl) {
  const miss = () => new Error(`the footer list was not found on ${pageUrl}`);
  const f = bottom.match(/<footer\b[^>]*class\s*=\s*["'][^"']*\bsite-footer\b[^"']*["'][^>]*>[\s\S]*?<\/footer>/i);
  if (!f) throw miss();
  let footer = f[0];
  if (!/href\s*=\s*["']\/blog\/["']/i.test(footer)) {
    const hit = [...footer.matchAll(/<ul\b[^>]*class\s*=\s*["'][^"']*\bfooter-list\b[^"']*["'][^>]*>[\s\S]*?<\/ul>/gi)][n];
    if (!hit) throw miss();
    const ul = hit[0], at = ul.lastIndexOf("</ul>");
    const body = ul.slice(0, at), gap = body.match(/\n[ \t]*$/);
    const item = gap ? body.replace(/[ \t]*$/, "") + ((body.match(/\n([ \t]*)<li\b/) || [, ""])[1]) + FOOTER_LINK + gap[0] : body + FOOTER_LINK;
    footer = footer.slice(0, hit.index) + item + ul.slice(at) + footer.slice(hit.index + ul.length);
  }
  return bottom.slice(0, f.index) + footer + bottom.slice(f.index + f[0].length);
}

// html is one page of the client's live site; client is his entry in clients.json; site is what readSite gave.
export function shellFrom(html, pageUrl, client, site) {
  const h = String(html || "");
  const body = h.match(/<body\b([^>]*)>([\s\S]*)<\/body>/i);
  const start = body ? body[2].search(/<main\b/i) : -1;
  const end = body ? body[2].toLowerCase().lastIndexOf("</main>") : -1;
  if (!body || start < 0 || end < start) throw new Error(`the page has no main part: ${pageUrl}`);
  const rawHead = (h.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i) || [, ""])[1];
  const noBeacon = (s) => s.replace(/<script\b[^>]*static\.cloudflareinsights\.com[^>]*>\s*<\/script>[ \t]*\n?/gi, "");
  let top = body[2].slice(0, start), bottom = noBeacon(body[2].slice(end + "</main>".length));
  const ctx = {
    shellPath: new URL(pageUrl).pathname,
    homeIds: new Set(site.homeIds || []),
    pageIds: new Set(["main", ...[...(top + bottom).matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1])]),
  };
  top = rootAddresses(top, pageUrl, ctx);
  bottom = addFooterLink(rootAddresses(bottom, pageUrl, ctx), client.footerList ?? 0, pageUrl);
  const tels = [...(top + bottom).matchAll(/<a\b[^>]*href\s*=\s*["']tel:([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ tel: m[1].trim(), display: stripTags(m[2]) }));
  return {
    htmlAttrs: (h.match(/<html\b([^>]*)>/i) || [, ""])[1].trim(),
    bodyAttrs: body[1].trim() ? " " + body[1].trim() : "",
    head: rootAddresses(keepHead(noBeacon(rawHead)), pageUrl, ctx),
    top, bottom,
    siteName: metaContent(rawHead, "og:site_name") || site.siteName,
    ogImage: metaContent(rawHead, "og:image"),
    phone: tels.find((t) => /\d{3}/.test(t.display)) || null,
  };
}

// ---------- pages ----------

function document(shell, headLines, main) {
  const charset = (shell.head.match(/<meta\b[^>]*charset[^>]*>/i) || ['<meta charset="utf-8">'])[0];
  const rest = shell.head.replace(charset, "").split("\n").filter(Boolean);
  return `<!DOCTYPE html>
<html ${shell.htmlAttrs}>
<head>
${[charset, ...headLines.slice(0, 1), ...rest.filter((l) => /name\s*=\s*["']viewport["']/i.test(l)), ...headLines.slice(1), ...rest.filter((l) => !/name\s*=\s*["']viewport["']/i.test(l)), `<link rel="stylesheet" href="/blog/blog.css?v=${CSS_V}">`, '<link rel="alternate" type="application/rss+xml" title="Guides" href="/feed.xml">'].join("\n")}
</head>
<body${shell.bodyAttrs}>
${shell.top.trim()}

<main id="main">
${main}
</main>

${shell.bottom.trim()}
</body>
</html>
`;
}

function headFor({ shell, title, description, url, type }) {
  const out = [
    `<title>${esc(title)} | ${esc(shell.siteName)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:site_name" content="${esc(shell.siteName)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
  ];
  if (shell.ogImage) out.push(`<meta property="og:image" content="${esc(shell.ogImage)}">`);
  out.push(`<meta name="twitter:card" content="${shell.ogImage ? "summary_large_image" : "summary"}">`);
  return out;
}

const crumbsLd = (items) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
// A section's list: numbered when the writer marked it as steps done in order, the site's own ticks otherwise.
const listOf = (s) => { const items = s.list.map((x) => `<li>${esc(x)}</li>`).join(""); return s.list_style === "steps" ? `<ol class="blog-steps">${items}</ol>` : `<ul class="ticks">${items}</ul>`; };
const crumbs = (items) => `<nav class="blog-crumbs" aria-label="Breadcrumb"><ol>${items.map(([name, href]) => (href ? `<li><a href="${esc(href)}">${esc(name)}</a></li>` : `<li aria-current="page">${esc(name)}</li>`)).join("")}</ol></nav>`;

// entry is { post, publishedAt: "YYYY-MM-DD" }; earlier is the entries published before it, newest first.
export function renderPost(entry, shell, site, earlier = []) {
  const { post, publishedAt } = entry;
  const url = postUrl(site, post);
  const org = { "@type": "Organization", name: shell.siteName, url: `${site.origin}/` };
  const article = { "@context": "https://schema.org", "@type": "BlogPosting", headline: post.h1, description: post.description, datePublished: publishedAt, dateModified: publishedAt, mainEntityOfPage: url, url, author: org, publisher: org };
  if (shell.ogImage) article.image = shell.ogImage;
  const service = (site.pages || []).find((p) => p.path === post.service_url);
  const head = [...headFor({ shell, title: post.title, description: post.description, url, type: "article" }), ld(article), ld(crumbsLd([["Home", `${site.origin}/`], ["Guides", `${site.origin}/blog/`], [post.h1, url]]))];
  const section = (s, i) => `<h2 id="s${i + 1}">${esc(s.h2)}</h2>\n${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}${s.list.length ? `\n${listOf(s)}` : ""}`;
  const cta = [shell.phone ? `<a class="btn btn--accent" href="tel:${esc(shell.phone.tel)}">Call ${esc(shell.phone.display)}</a>` : "", service ? `<a class="btn btn--ghost" href="${esc(post.service_url)}">${esc(service.h1 || post.service_line)}</a>` : ""].filter(Boolean).join("");
  const main = `<section class="hero hero--plain blog-hero">
  <div class="wrap">
    ${crumbs([["Home", "/"], ["Guides", "/blog/"], [post.h1, null]])}
    <h1>${esc(post.h1)}</h1>
    <p class="blog-lead">${esc(post.lead)}</p>
    <p class="blog-service"><a href="${esc(post.service_url)}">${esc(post.service_line)}</a></p>
    <p class="blog-meta">${esc(shell.siteName)} <span aria-hidden="true">&middot;</span> <time datetime="${esc(publishedAt)}">${longDate(publishedAt)}</time></p>
  </div>
</section>
<section class="section blog-body">
  <div class="wrap blog-post">
<nav class="blog-toc" aria-label="On this page"><p class="blog-toc__h">On this page</p><ol>${post.sections.map((s, i) => `<li><a href="#s${i + 1}">${esc(s.h2)}</a></li>`).join("")}</ol></nav>
${post.sections.map(section).join("\n")}
<h2 id="next">${esc(post.closing.h2)}</h2>
${post.closing.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}
${cta ? `<p class="blog-cta">${cta}</p>` : ""}
${earlier.length ? `<div class="blog-more"><h2>More guides</h2><ul>${earlier.slice(0, 3).map((e) => `<li><a href="/blog/${esc(e.post.slug)}/">${esc(e.post.h1)}</a></li>`).join("")}</ul></div>` : ""}
<div class="blog-faq"><h2>Questions people ask</h2>
${post.faq.map((f) => `<h3>${esc(f.q)}</h3>\n<p>${esc(f.a)}</p>`).join("\n")}
</div>
  </div>
</section>`;
  return document(shell, head, main);
}

const indexLine = (shell, site) => `Guides and answers from ${shell.siteName}${site.city && site.state ? ` in ${site.city}, ${site.state}` : ""}.`;

// entries newest first.
export function renderIndex(entries, shell, site) {
  const url = `${site.origin}/blog/`;
  const head = [...headFor({ shell, title: INDEX_HEADING, description: indexLine(shell, site), url, type: "website" }), ld(crumbsLd([["Home", `${site.origin}/`], ["Guides", url]]))];
  const main = `<section class="hero hero--plain blog-hero">
  <div class="wrap">
    ${crumbs([["Home", "/"], ["Guides", null]])}
    <h1>${esc(INDEX_HEADING)}</h1>
    <p class="blog-lead">${esc(indexLine(shell, site))}</p>
  </div>
</section>
<section class="section blog-body">
  <div class="wrap blog-list">
${entries.map((e) => `<article class="blog-card"><h2><a href="/blog/${esc(e.post.slug)}/">${esc(e.post.h1)}</a></h2><p class="blog-card__date"><time datetime="${esc(e.publishedAt)}">${longDate(e.publishedAt)}</time></p><p>${esc(e.post.lead)}</p></article>`).join("\n")}
  </div>
</section>`;
  return document(shell, head, main);
}

export function renderFeed(entries, site) {
  const name = site.siteName;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(name)}: ${esc(INDEX_HEADING)}</title>
<link>${site.origin}/blog/</link>
<description>Guides and answers from ${esc(name)}.</description>
<language>en-us</language>
<atom:link href="${site.origin}/feed.xml" rel="self" type="application/rss+xml"/>
${entries.map((e) => `<item><title>${esc(e.post.h1)}</title><link>${postUrl(site, e.post)}</link><guid isPermaLink="true">${postUrl(site, e.post)}</guid><pubDate>${new Date(`${e.publishedAt}T15:00:00Z`).toUTCString()}</pubDate><description>${esc(e.post.lead)}</description></item>`).join("\n")}
</channel>
</rss>
`;
}

// The lines the Worker adds to the site's own sitemap. Empty when there is no post.
export function sitemapEntries(entries, site) {
  if (!entries.length) return "";
  const line = (loc, day) => `  <url><loc>${loc}</loc><lastmod>${day}</lastmod></url>\n`;
  return line(`${site.origin}/blog/`, entries[0].publishedAt) + entries.map((e) => line(postUrl(site, e.post), e.publishedAt)).join("");
}

// Writes one client's blog under outDir and returns the files written, as paths inside outDir. No posts, no files.
export function buildSite({ outDir, shell, site, entries }) {
  if (!entries.length) return [];
  const sorted = [...entries].sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0));
  const files = {
    "blog/index.html": renderIndex(sorted, shell, site),
    "blog/blog.css": CSS,
    "feed.xml": renderFeed(sorted, site),
    "sitemap-entries.xml": sitemapEntries(sorted, site),
  };
  sorted.forEach((e, i) => { files[`blog/${e.post.slug}/index.html`] = renderPost(e, shell, site, sorted.slice(i + 1)); });
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(outDir, rel)), { recursive: true });
    fs.writeFileSync(path.join(outDir, rel), body);
  }
  return Object.keys(files);
}

// ---------- page checks (design 7.4 step 5, the part a script can do without a browser) ----------

function typesIn(o, out = []) {
  if (Array.isArray(o)) o.forEach((x) => typesIn(x, out));
  else if (o && typeof o === "object") { out.push(...[].concat(o["@type"] || [])); Object.values(o).forEach((x) => typesIn(x, out)); }
  return out;
}

export function pageProblems({ dir, site, shellPath }) {
  const out = [];
  const blog = path.join(dir, "blog");
  if (!fs.existsSync(blog)) return out;
  const pages = ["blog/index.html", ...fs.readdirSync(blog, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `blog/${d.name}/index.html`)].filter((f) => fs.existsSync(path.join(dir, f)));
  const idsOf = Object.fromEntries((site.pages || []).map((p) => [p.path, new Set(p.ids || [])]));
  for (const rel of pages) {
    const html = fs.readFileSync(path.join(dir, rel), "utf8");
    const at = "/" + rel.replace(/index\.html$/, "");
    const say = (s) => out.push(`${at}: ${s}`);
    const own = new Set([...html.matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
    const main = (html.match(/<main\b[\s\S]*<\/main>/i) || [""])[0];
    const headPart = (html.match(/<head\b[\s\S]*?<\/head>/i) || [""])[0];

    for (const m of html.matchAll(/\s(?:href|src|action)\s*=\s*"([^"]*)"/gi)) {
      const v = m[1];
      if (v && !/^(?:\/|#|[a-z][a-z0-9+.-]*:)/i.test(v)) say(`a relative address was left in the page (${v})`);
    }
    for (const m of html.matchAll(/<a\b[^>]*\shref\s*=\s*"([^"]*)"/gi)) {
      let v = unesc(m[1]);
      if (v.startsWith(`${site.origin}/`)) v = v.slice(site.origin.length);
      if (v.startsWith("#")) { if (v.length > 1 && !own.has(v.slice(1))) say(`the link ${v} goes nowhere on the page`); continue; }
      if (!v.startsWith("/") || v.startsWith("//")) continue;
      const [p, hash] = v.split("#");
      const pathOnly = p.split("?")[0];
      if (pathOnly === "/feed.xml") continue;
      if (pathOnly === "/blog" || pathOnly.startsWith("/blog/")) {
        if (!fs.existsSync(path.join(dir, pathOnly, pathOnly.endsWith("/") ? "index.html" : ""))) say(`the link ${v} is not a page of the blog`);
      } else if (!(pathOnly in idsOf)) say(`the link ${v} is not a page of the site`);
      else if (hash && !idsOf[pathOnly].has(hash)) say(`the link ${v} points at a part that page does not have`);
    }

    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try { for (const t of typesIn(JSON.parse(m[1]))) if (BAD_TYPES.includes(t)) say(`the page data holds ${t}, which the site standard forbids`); }
      catch { say("the page data does not parse"); }
    }
    if (/<meta\b[^>]*name\s*=\s*["']robots["'][^>]*noindex/i.test(html)) say("the page is marked noindex");
    if ((html.match(/<h1\b/gi) || []).length !== 1) say("the page must have exactly one h1");
    if (hasLongDash(main) || hasLongDash((headPart.match(/<title\b[\s\S]*?<\/title>/i) || [""])[0]) || hasLongDash(metaContent(headPart, "description") || "")) say("the page holds a long dash");
    const footer = (html.match(/<footer\b[^>]*class\s*=\s*["'][^"']*\bsite-footer\b[\s\S]*?<\/footer>/i) || [""])[0];
    if ((footer.match(/href\s*=\s*"\/blog\/"/g) || []).length !== 1) say("the footer must carry exactly one Guides link");
    const canonical = attrOf((headPart.match(/<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/i) || [""])[0], "href");
    if (canonical !== `${site.origin}${at}`) say(`the canonical address is ${canonical}, not ${site.origin}${at}`);
    void shellPath;
  }
  return out;
}
