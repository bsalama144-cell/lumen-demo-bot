#!/usr/bin/env node
// The multi-page layer of a client site (Baraa, 2026-12-09: every live client site gets a page for each service, each
// service area, About, Reviews, Contact, Our work and What to expect, the way Alvera Digital's client sites are built).
//
// It reads a finished v2 client site (the folder fill.mjs CLIENT_MODE=1 or a client's own layer script wrote) and a
// pages.json with the client's own words and pictures for the new pages, and writes the whole site again:
//   - every page gets the same menus (Services and Service areas open a list) and a footer with the towns
//   - the home page's service cards become photo cards that open the service's page, and it gains a towns section
//   - each service page gains a picture at the top, more sections, more questions, the towns and other services
//   - new pages: services/, service-areas/, area/<town>/, about/, our-work/, reviews/, what-to-expect/, contact/
//   - search markup (Service, BreadcrumbList, areaServed, OfferCatalog; never questions, reviews or ratings: the
//     site standard rules them out, and Google stopped showing the FAQ result on 7 May 2026) and a sitemap of every page
// Then it checks its own work and stops with a reason when a link is dead, a page has no or two h1, a photo shows
// twice on a page, two town or service pages are more than half the same, a long dash got in, or a number that is not
// the client's is on a call link.
//
// Nothing here writes copy: every sentence comes from the site it was given or from pages.json.
// usage: node pages/multipage.mjs <srcSite> <pages.json> <outSite>
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const [SRC, PAGES, OUT] = process.argv.slice(2);
const die = (m) => { console.error("FAIL: " + m); process.exit(1); };
if (!SRC || !PAGES || !OUT) die("usage: node pages/multipage.mjs <srcSite> <pages.json> <outSite>");
if (path.resolve(SRC) === path.resolve(OUT)) die("the output folder must not be the folder it reads");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(PAGES, "utf8"));
// the towns and the reviews may sit in files of their own beside pages.json
const beside = (f) => JSON.parse(fs.readFileSync(path.join(path.dirname(PAGES), f), "utf8"));
if (cfg.areasFile) cfg.areas = beside(cfg.areasFile);
if (cfg.reviews && cfg.reviews.itemsFile) cfg.reviews.items = beside(cfg.reviews.itemsFile);
const notes = [];

// ---------- small tools ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => String(s).replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&middot;/g, "·").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (h) => unesc(String(h).replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const count = (h, s) => h.split(s).length - 1;
function rep(h, from, to, n, what) {
  const found = count(h, from);
  if (found !== n) die(`${what}: expected ${n}, found ${found}`);
  return h.split(from).join(to);
}
// the whole element whose opening tag openRe matches, with its nested same-name elements
function block(h, openRe, tag, from = 0) {
  const re = new RegExp(openRe.source, "g"); re.lastIndex = from;
  const m = re.exec(h);
  if (!m) return null;
  const walk = new RegExp(`<${tag}\\b|</${tag}>`, "g"); walk.lastIndex = m.index;
  let depth = 0, x;
  while ((x = walk.exec(h))) {
    if (x[0][1] === "/") { if (--depth === 0) { const end = x.index + x[0].length; return { start: m.index, end, html: h.slice(m.index, end) }; } }
    else depth++;
  }
  return null;
}
const need = (v, what) => (v == null ? die(`the site has no ${what}`) : v);
const cut = (h, b) => h.slice(0, b.start) + h.slice(b.end);
const swap = (h, b, to) => h.slice(0, b.start) + to + h.slice(b.end);

function picSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const fmt = b.toString("ascii", 12, 16);
    if (fmt === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (fmt === "VP8L") { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 }; }
    if (fmt === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  }
  if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  die(`the size of ${file} could not be read`);
}
const stamp = (file) => crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 10);

// ---------- the site as it stands ----------
// Some client sites write every address from the top of the domain (/styles/..., /carpet/) on every page. Such a site
// is read as if it used addresses by folder depth, so the rest of the layer works the same, and is written back its own way.
const ADDR = /((?:href|src|poster)=")([^"]*)"/g;
const fromTop = (h) => h.replace(ADDR, (m, pre, v) => (/^\/(?!\/)/.test(v) ? `${pre}${v === "/" ? "./" : v.startsWith("/#") ? "." + v : v.slice(1)}"` : m));
const toTop = (h) => h.replace(ADDR, (m, pre, v) => (!v || /^(#|\/|\?|[a-z][a-z0-9+.-]*:)/i.test(v) ? m : `${pre}/${v.replace(/^\.\//, "")}"`));
const raw = (f) => fs.readFileSync(path.join(SRC, f), "utf8");
// a site whose pages carry their styles inside them has no stylesheet link to tell by: its home link says the same
const ROOTED = /<link rel="stylesheet" href="\/styles\//.test(raw("index.html")) || (!/<link rel="stylesheet"/.test(raw("index.html")) && /<a class="brand" href="\/"/.test(raw("index.html")));
const read = (f) => (ROOTED ? atDepth(fromTop(raw(f)), f.split("/").length - 1) : raw(f));
const home = read("index.html");
if (home.includes("styles/pages.css") || home.includes("<style data-pages")) die("this site already went through the layer: give it the folder before the layer");
const meta = (re, what) => need((re.exec(home) || [])[1], what);
const graph = (o) => (Array.isArray(o["@graph"]) ? o["@graph"] : [o]);   // a block of search markup may hold its things in a @graph list
const lds = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => graph(JSON.parse(m[1])));
const biz = need(lds.find((o) => o.address || o.telephone), "business markup on the home page");
const site = {
  name: cfg.name || unesc(meta(/<meta property="og:site_name" content="([^"]*)"/, "site name")),   // cfg.name: the name as the page titles write it, when the site name on the home page is cased another way
  base: meta(/<link rel="canonical" href="([^"]*)"/, "canonical address").replace(/\/?$/, "/"),
  tel: meta(/class="pill-phone" href="tel:([^"]+)"/, "phone link"),
  phone: meta(/class="pill-phone"[^>]*>[\s\S]*?<span class="nw">([^<]+)<\/span>/, "phone number"),
  city: (biz.address && biz.address.addressLocality) || cfg.city || die("no city"),
  st: (biz.address && biz.address.addressRegion) || cfg.state || die("no state"),
  id: biz["@id"] || null,
};
const SHARE = /<meta property="og:image" content="/.test(home);   // a site whose pages carry no share picture (the client approved none) gets none from here
// a site whose own page tops are pale with dark words (the wash over its top picture, --scrim-hero in its tokens.css,
// is a light colour) keeps that wash on every page top: pages.css turns the builder's dark wash off for .hero--light
const washRgb = (() => { const f = path.join(SRC, "styles", "tokens.css"); if (!fs.existsSync(f)) return null; return [...fs.readFileSync(f, "utf8").matchAll(/--scrim-hero:\s*[^;]*?rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)].pop() || null; })();
const LIGHT_TOP = !!washRgb && (0.2126 * washRgb[1] + 0.7152 * washRgb[2] + 0.0722 * washRgb[3]) / 255 > 0.6;
const SHARE_CARD = /<meta property="og:image:width" content="/.test(home);   // a site with a share card made to size (its pages state the card's width and height) keeps that card on every page
const footer0 = need(block(home, /<footer class="site-footer"/, "footer"), "footer").html;
const svcUl = need(/<h3 class="footer-h">Services<\/h3>\s*<ul class="footer-list">([\s\S]*?)<\/ul>/.exec(footer0), "Services list in the footer")[1];
const services = [...svcUl.matchAll(/<a href="([^"#]+)">([\s\S]*?)<\/a>/g)].map((m) => ({ href: m[1], slug: m[1].replace(/\/$/, "").replace(/\.html$/, ""), name: unesc(m[2].trim()) }));
if (!services.length) die("no service pages are linked in the footer");
// some sites keep their pages as name.html at the top. BARE: they link them with no ending (/name), the way the host serves them
const BARE = !/(\/|\.html)$/.test(services[0].href) && fs.existsSync(path.join(SRC, `${services[0].href}.html`));
const FLAT = BARE || /\.html$/.test(services[0].href);
const flat = (slug) => slug.replace(/\//g, "-");
const url = (slug) => (FLAT ? `${flat(slug)}${BARE ? "" : ".html"}` : `${slug}/`);
const fileOf = (slug) => (FLAT ? `${flat(slug)}.html` : `${slug}/index.html`);
const depthOf = (file) => file.split("/").length - 1;
const svcFile = (s) => (FLAT ? `${s.slug}.html` : `${s.slug}/index.html`);

// addresses: inside the layer every page is written as if it sat at the top of the site ("root form": ./ is the home
// page, ./#faq a part of it, #request a part of this page), and atDepth turns that into what the page's folder needs
function toRoot(h, d) {
  if (!d) return h;
  const up = "../".repeat(d).replace(/\./g, "\\.");
  return h.replace(/((?:href|src|poster)=")([^"]*)"/g, (m, pre, v) => {
    if (!v || /^(#|\/|\?|[a-z][a-z0-9+.-]*:)/i.test(v)) return m;
    if (!new RegExp(`^${up}`).test(v)) die(`a page ${d} folder(s) down holds an address the layer cannot place: ${v}`);
    const rest = v.replace(new RegExp(`^${up}`), "");
    return `${pre}${!rest ? "./" : rest.startsWith("#") ? "./" + rest : rest}"`;
  });
}
function atDepth(h, d) {
  if (!d) return h;
  return h.replace(/((?:href|src|poster)=")([^"]*)"/g, (m, pre, v) => {
    if (!v || /^(#|\/|\?|[a-z][a-z0-9+.-]*:)/i.test(v)) return m;
    return `${pre}${"../".repeat(d)}${v.replace(/^\.\//, "")}"`;
  });
}

// pictures
const pics = new Map();
function pic(p, what) {
  if (!p || !p.src) die(`${what}: a picture needs src`);
  if (p.alt == null) die(`${what}: the picture ${p.src} has no alt words`);
  if (!pics.has(p.src)) {
    const f = [path.join(SRC, p.src), cfg.picsDir ? path.join(path.dirname(PAGES), cfg.picsDir, path.basename(p.src)) : ""].find((x) => x && fs.existsSync(x));
    if (!f) die(`${what}: the picture ${p.src} is not in the site${cfg.picsDir ? " or in " + cfg.picsDir : ""}`);
    pics.set(p.src, { file: f, ...picSize(f), v: stamp(f) });
  }
  return pics.get(p.src);
}
function img(p, { cls = "", eager = false, what = "a picture" } = {}) {
  const i = pic(p, what);
  return `<img${cls ? ` class="${cls}"` : ""} src="${p.src}?v=${i.v}" alt="${esc(p.alt)}" width="${i.w}" height="${i.h}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
}

// words from pages.json: plain text, where [words](address) is a link (the address as seen from the top of the site),
// *word* is the accent word of a heading, {phone} is the number and {call} the number as a call link.
// An e-mail link carries Cloudflare's leave-alone markers, as the sites' own e-mail links do: without them Cloudflare
// rewrites the address and adds its own script to the page.
const wordsLink = (words, to) => (to.startsWith("mailto:") ? `<!--email_off--><a href="${to}">${words}</a><!--/email_off-->` : `<a href="${to}">${words}</a>`);
const rich = (s) => esc(s)
  .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
  .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, words, to) => wordsLink(words, to))
  .replace(/\{phone\}/g, `<span class="nw">${site.phone}</span>`)
  .replace(/\{call\}/g, `<a href="tel:${site.tel}"><span class="nw">${site.phone}</span></a>`);

// ---------- parts taken from the site ----------
const shellFile = svcFile(services[0]);
const shellPage = toRoot(read(shellFile), depthOf(shellFile));
const headEnd = shellPage.indexOf("</head>");
const mainAt = shellPage.search(/<main\b/), mainEnd = shellPage.lastIndexOf("</main>");
if (headEnd < 0 || mainAt < 0 || mainEnd < mainAt) die(`${shellFile} has no head or main part`);
const quoteCard = need(block(shellPage, /<div class="quote-card[^"]*" id="request"/, "div"), `quote form on ${shellFile}`).html;
const heroActions = need(block(shellPage, /<div class="hero__actions">/, "div"), `call buttons on ${shellFile}`).html;
// a card link may already carry its service's name for screen readers and search (Learn more<span class="sr-only"> about ...)
const ARROW = need((/<a class="more"[^>]*>[^<]*(?:<span class="sr-only">[^<]*<\/span>)?(<svg[\s\S]*?<\/svg>)<\/a>/.exec(home) || [])[1], "arrow on a card link");
const GMARK = (/<blockquote class="review[\s\S]*?<footer>[\s\S]*?(<svg[\s\S]*?<\/svg>)<\/footer>/.exec(home) || [])[1] || "";
const backdrop = (/<img class="backdrop"[^>]*>/.exec(home) || [""])[0];
const stepsSection = (block(home, /<section class="section[^"]*" aria-label="How it works"/, "section") || { html: "" }).html;
const homeFaq = block(home, /<section class="section[^"]*" id="faq"/, "section");
const faqCall = homeFaq ? (block(homeFaq.html, /<div class="hero__actions">/, "div") || { html: "" }).html : "";
// "css" in pages.json names a stylesheet beside it that goes after the layer's own: what an older build's styles need
// to pass the phone check on every page, or a client's own rules for the new pages
const EXTRA_CSS = cfg.css ? fs.readFileSync(path.join(path.dirname(PAGES), cfg.css), "utf8") : "";
const PAGES_CSS = fs.readFileSync(path.join(HERE, "pages.css"), "utf8") + (EXTRA_CSS ? `\n/* ---------- this client's own (${path.basename(cfg.css)}) ---------- */\n${EXTRA_CSS}` : "");
const cssV = EXTRA_CSS ? crypto.createHash("sha1").update(PAGES_CSS).digest("hex").slice(0, 10) : stamp(path.join(HERE, "pages.css"));
// a site that carries its styles inside every page (no stylesheet link, so the first screen waits for no file) gets the
// layer's styles the same way, right after its own
const INLINE = !/<link rel="stylesheet" href="styles\/styles\.css/.test(shellPage);
const PAGES_STYLE = `<style data-pages="${cssV}">\n${PAGES_CSS.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\n\s*\n/g, "\n").trim()}\n</style>`;
if (INLINE && /<\/style|url\(/i.test(PAGES_STYLE.slice(20, -8))) die("pages.css cannot go inside a page as it is");
function withCss(h, file) {
  if (h.includes("styles/pages.css") || h.includes("<style data-pages")) return h;
  if (INLINE) {
    const at = h.indexOf("</style>"), hd = h.indexOf("</head>");
    if (at < 0 || (hd >= 0 && at > hd)) die(`${file} has no style block in its head`);
    return h.slice(0, at + 8) + "\n" + PAGES_STYLE + h.slice(at + 8);
  }
  const out = h.replace(/(<link rel="stylesheet" href="styles\/styles\.css[^"]*">)/, `$1\n<link rel="stylesheet" href="styles/pages.css?v=${cssV}">`);
  if (out === h) die(`${file} does not link styles/styles.css the way the template does`);
  return out;
}
// the new pages take the head of the first service page, without its search markup and without the lines that ask the
// browser to fetch that page's own picture early
const headBase = withCss(shellPage.slice(0, headEnd)
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/g, "")
  .replace(/<link rel="preload" as="image"[^>]*>\n?/g, ""), shellFile);
const top0 = shellPage.slice(shellPage.indexOf("<body"), mainAt);
const bottom0 = shellPage.slice(mainEnd + "</main>".length);

// "page" on a town, and on work, keeps an address the client's site already answers at (his older town or photo page)
const areas = (cfg.areas || []).map((a) => ({ ...a, slug: a.slug || die(`a town in pages.json has no slug`), path: a.page || `area/${a.slug}` }));
const areaWord = cfg.areaWord || "in";
const trade = cfg.trade || die("pages.json needs trade, the words that go before the town in a town page's name");
const P = {                                                      // the new pages and what the menus call them
  services: { slug: "services", label: "Services" },
  areas: { slug: "service-areas", label: "Service areas" },
  about: { slug: "about", label: "About" },
  work: { slug: (cfg.work && cfg.work.page) || "our-work", label: "Our work" },
  reviews: { slug: "reviews", label: "Reviews" },
  process: { slug: "what-to-expect", label: "What to expect" },
  contact: { slug: "contact", label: "Contact" },
};
const has = { areas: areas.length > 0, work: !!cfg.work, reviews: !!(cfg.reviews && (cfg.reviews.items || []).length), process: !!cfg.process, about: !!cfg.about, contact: !!cfg.contact };
for (const k of ["about", "contact"]) if (!has[k]) die(`pages.json has no ${k} page`);
const svcCfg = (s) => (cfg.services && cfg.services[s.slug]) || {};
const R = cfg.reviews || {};
// the reviews a page asks for, by first name. Where two customers share a first name the name alone does not say which
// one is meant, so the page asks by name and month, as the review's "when" has it: "Maria, Jan 2026"
const pickReviews = (names) => (names || []).map((n) => {
  const hits = (R.items || []).filter((r) => r.by === n || (r.when && `${r.by}, ${r.when}` === n));
  if (!hits.length) die(`pages.json asks for a review by ${n} that is not in reviews.items`);
  if (hits.length > 1) die(`pages.json asks for a review by ${n}, and ${hits.length} reviews in reviews.items go by that name: ask by name and month (${hits.map((r) => `"${r.by}, ${r.when || "no month"}"`).join(" or ")})`);
  return hits[0];
});
// a page's own title, headline and short lines above the headline ("title", "h1" and "pills" on a service, or on
// "home", in pages.json). Whatever is left out stays as the site it was given has it. The title also goes on the line a
// shared link shows, and carries the business name as pages.json writes it; menus and cards keep the service's name.
function ownWords(h, c, file) {
  const put = (re, to, what) => { if (!re.test(h)) die(`${file}: the page has no ${what}`); h = h.replace(re, to); };
  if (c.title) {
    put(/<title>[^<]*<\/title>/, () => `<title>${esc(c.title)}</title>`, "title");
    put(/(<meta property="og:title" content=")[^"]*"/, (m, a) => `${a}${esc(c.title)}"`, "share title");
  }
  if (c.h1) put(/(<h1\b[^>]*>)[\s\S]*?<\/h1>/, (m, a) => `${a}${rich(c.h1)}</h1>`, "headline");
  if (c.pills) {
    // only the lines at the top of the page: a list further down is not the one meant
    const top = h.search(/<h1\b/);
    if (top < 0) die(`${file}: the page has no headline`);
    const ul = c.pills.length ? `<ul class="pills">${c.pills.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
    const before = h.slice(0, top), had = /<ul class="pills">[\s\S]*?<\/ul>/, eyebrow = /<p class="eyebrow">(?:(?!<p\b)[\s\S])*$/;
    if (had.test(before)) h = before.replace(had, () => ul) + h.slice(top);
    else h = (eyebrow.test(before) ? before.replace(eyebrow, (m) => `${ul}\n${m}`) : `${before}${ul}\n`) + h.slice(top);
  }
  return h;
}

// ---------- menus and footer, the same on every page ----------
const link = (href, label, cls = "") => `<a${cls ? ` class="${cls}"` : ""} href="${href}">${esc(label)}</a>`;
const svcLinks = services.map((s) => link(s.href, s.name)).join("\n");
const areaLinks = areas.map((a) => link(url(a.path), a.name)).join("\n");
const aboutMenu = [link(url(P.about.slug), "About us"), has.process ? link(url(P.process.slug), P.process.label) : "", `<a href="./#faq">FAQ</a>`, cfg.blog ? `<a href="/blog/">Guides</a>` : ""].filter(Boolean).join("\n");
const NAV = `<nav class="nav" aria-label="Main">
<div class="nav__item"><a href="${url(P.services.slug)}">Services</a><div class="nav__menu${services.length > 8 ? " nav__menu--2" : ""}">
${svcLinks}
${link(url(P.services.slug), "All services", "nav__all")}
</div></div>
${has.areas ? `<div class="nav__item"><a href="${url(P.areas.slug)}">Service areas</a><div class="nav__menu${areas.length > 8 ? " nav__menu--2" : ""}">
${areaLinks}
${link(url(P.areas.slug), "All service areas", "nav__all")}
</div></div>` : ""}
${has.work ? link(url(P.work.slug), P.work.label) : ""}
<div class="nav__item"><a href="${url(P.about.slug)}">About</a><div class="nav__menu">
${aboutMenu}
</div></div>
${has.reviews ? link(url(P.reviews.slug), P.reviews.label) : ""}
${link(url(P.contact.slug), P.contact.label)}
</nav>`.replace(/\n{2,}/g, "\n");
const mobileNav = (callBtn) => `<nav class="wrap" aria-label="Mobile">
<details class="mnav"><summary>Services</summary><div class="mnav__list">
${link(url(P.services.slug), "All services")}
${svcLinks}
</div></details>
${has.areas ? `<details class="mnav"><summary>Service areas</summary><div class="mnav__list">
${link(url(P.areas.slug), "All service areas")}
${areaLinks}
</div></details>` : ""}
${has.work ? link(url(P.work.slug), P.work.label) : ""}
${link(url(P.about.slug), P.about.label)}
${has.process ? link(url(P.process.slug), P.process.label) : ""}
${has.reviews ? link(url(P.reviews.slug), P.reviews.label) : ""}
${cfg.blog ? `<a href="/blog/">Guides</a>` : ""}
${link(url(P.contact.slug), P.contact.label)}
${callBtn}
</nav>`.replace(/\n{2,}/g, "\n");
const li = (a) => `<li>${a}</li>`;
// a site with no reviews section links its star section from the footer instead: that link stays
const rateLink = (/<h3 class="footer-h">Company<\/h3>\s*<ul class="footer-list">[\s\S]*?<a href="[^"]*#feedback">([^<]+)<\/a>[\s\S]*?<\/ul>/.exec(footer0) || [])[1] || "";
const COMPANY = [link(url(P.about.slug), P.about.label), has.work ? link(url(P.work.slug), P.work.label) : "", has.reviews ? link(url(P.reviews.slug), P.reviews.label) : "", has.process ? link(url(P.process.slug), P.process.label) : "", `<a href="./#faq">FAQ</a>`, link(url(P.contact.slug), P.contact.label), rateLink ? `<a href="./#feedback">${rateLink}</a>` : ""].filter(Boolean).map(li).join("\n");
const AREAS_COL = has.areas ? `<div class="footer-areas">
<h3 class="footer-h">Service areas</h3>
<ul class="footer-list">
${areas.map((a) => li(link(url(a.path), a.name))).join("\n")}
${li(link(url(P.areas.slug), "All service areas"))}
</ul>
</div>` : "";

// h is a page in root form. Pages with no menu (the review page) come back as they were.
function withMenus(h, file) {
  const nav = block(h, /<nav class="nav" aria-label="Main">/, "nav");
  if (!nav) return h;
  h = swap(h, nav, NAV);
  const mob = need(block(h, /<nav class="wrap" aria-label="Mobile">/, "nav"), `phone menu on ${file}`);
  const callBtn = need((/<a class="btn btn--accent btn--block" href="tel:[^"]+">[\s\S]*?<\/a>/.exec(mob.html) || [])[0], `call button in the phone menu on ${file}`);
  h = swap(h, mob, mobileNav(callBtn));
  const co = /(<h3 class="footer-h">Company<\/h3>\s*<ul class="footer-list">)[\s\S]*?(<\/ul>)/;
  if (!co.test(h)) die(`${file} has no Company list in its footer`);
  h = h.replace(co, `$1\n${COMPANY}\n$2`);
  if (AREAS_COL) {
    const col = need(block(h, /<div>\s*<h3 class="footer-h">Company<\/h3>/, "div"), `Company column on ${file}`);
    h = h.slice(0, col.end) + "\n" + AREAS_COL + h.slice(col.end);
    h = rep(h, 'class="wrap footer-grid"', 'class="wrap footer-grid footer-grid--5"', 1, `footer grid on ${file}`);
  }
  return withCss(h, file);
}

// ---------- blocks the pages are made of ----------
const ld = (o) => `<script type="application/ld+json">\n${JSON.stringify({ "@context": "https://schema.org", ...o }, null, 2)}\n</script>`;
const crumbLd = (trail) => ld({ "@type": "BreadcrumbList", itemListElement: trail.map(([name, href], i) => ({ "@type": "ListItem", position: i + 1, name, item: site.base + (href === "./" ? "" : href) })) });
const provider = site.id ? { "@id": site.id } : { "@type": "LocalBusiness", name: site.name, telephone: biz.telephone };
// a served place in the search data: a city, unless its entry in areas says what it is (ld_type "Place" for a neighborhood or an unincorporated community)
// an area's search data name carries its own state ("st") when it has one, else the shop's; a whole state is named alone
const cityLd = (name, type, st) => ({ "@type": type || "City", name: type === "State" ? name : `${name}, ${st || site.st}` });
// every place served, the shop's own town first; that town is named once when it has an area page too
const servedLd = () => [cityLd(site.city), ...areas.map((a) => cityLd(a.name, a.ld_type, a.st))].filter((x, i, all) => all.findIndex((y) => y.name === x.name) === i);
// an area as the pages name it: "Kettering, OH", or a whole state alone ("Rhode Island", never "Rhode Island, RI")
const areaLabel = (a) => (a.ld_type === "State" ? a.name : `${a.name}, ${a.st || site.st}`);
const crumbs = (trail) => `<nav class="crumbs" aria-label="Breadcrumb">${trail.slice(0, -1).map(([name, href]) => `<a href="${href}">${esc(name)}</a><b aria-hidden="true">/</b>`).join("")}${esc(trail[trail.length - 1][0])}</nav>`;
const updated = () => { const d = new Date(cfg.updated + "T12:00:00Z"); return `<p class="updated">Updated ${d.toLocaleString("en-US", { month: "long", timeZone: "UTC" })} ${d.getUTCFullYear()}</p>`; };
if (!/^\d{4}-\d{2}-\d{2}$/.test(cfg.updated || "")) die("pages.json needs updated, the date of this build as 2026-12-10");

function head({ title, desc, path: p, image, lds: blocks = [] }) {
  let h = headBase;
  const one = (re, to, what) => { if ((h.match(new RegExp(re.source, "g")) || []).length !== 1) die(`the page head has no single ${what}`); h = h.replace(re, to); };
  one(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`, "title");
  one(/(<meta name="description" content=")[^"]*"/, `$1${esc(desc)}"`, "description");
  one(/(<link rel="canonical" href=")[^"]*"/, `$1${site.base}${p}"`, "canonical address");
  one(/(<meta property="og:url" content=")[^"]*"/, `$1${site.base}${p}"`, "share address");
  one(/(<meta property="og:title" content=")[^"]*"/, `$1${esc(title)}"`, "share title");
  if (/<meta property="og:description" content="/.test(h)) one(/(<meta property="og:description" content=")[^"]*"/, `$1${esc(desc)}"`, "share description");
  else h = h.replace(/(<meta property="og:title" content="[^"]*">)/, `$1\n<meta property="og:description" content="${esc(desc)}">`);   // an older build has no share line: it gets the page's own
  if (image && SHARE && !SHARE_CARD) one(/(<meta property="og:image" content=")[^"]*"/, `$1${site.base}${image.src}"`, "share picture");
  return h + blocks.join("\n") + "\n</head>\n";
}

// a heading and its words side by side on a wide screen, one under the other on a phone
const cols = (cls, head, words) => `<div class="${cls} ${cls}--cols reveal">\n<div class="cols__head">${head}</div>\n<div class="cols__body">${words}</div>\n</div>`;
function sections(list, startTone = 0) {
  return (list || []).map((s, i) => {
    const tone = (startTone + i) % 2 ? " section--paper" : "";
    const head = `${s.eyebrow ? `<p class="eyebrow">${esc(s.eyebrow)}</p>` : ""}<h2>${rich(s.h2)}</h2>`;
    const words = `${(s.p || []).map((x) => `<p>${rich(x)}</p>`).join("")}${s.points ? `<ul class="ticks">${s.points.map((x) => `<li>${rich(x)}</li>`).join("")}</ul>` : ""}${s.facts ? factsRow(s.facts) : ""}${s.link ? `<a class="more" href="${s.link.href}">${esc(s.link.label)}${ARROW}</a>` : ""}`;
    // with no picture beside them, the words would leave half a wide screen empty: the heading takes the left, the words the right
    const body = s.pic ? `<div class="prose reveal">${head}${words}</div>` : cols("prose", head, words);
    return `<section class="section${tone}">\n<div class="wrap${s.pic ? ` split${i % 2 ? " split--flip" : ""}` : ""}">\n${body}\n${s.pic ? `<figure class="split__pic reveal">${img(s.pic, { what: s.h2 })}</figure>\n` : ""}</div>\n</section>`;
  }).join("\n");
}
const factsRow = (f) => `<ul class="facts">${f.map((x) => `<li><b>${rich(x.b)}</b><span>${rich(x.s)}</span></li>`).join("")}</ul>`;
const faqItems = (items) => items.map((f) => `<details class="faq"><summary>${esc(f.q)}</summary><p>${rich(f.a)}</p></details>`).join("\n");
const faqSection = (h2, items) => `<section class="section section--dark">
<div class="wrap faq-layout">
<div class="head reveal">
<p class="eyebrow">FAQ</p>
<h2>${rich(h2)}</h2>
<p>Anything not answered here, call us and ask.</p>
${faqCall}
</div>
<div class="faq-list reveal" style="--i: 1">
${faqItems(items)}
</div>
</div>
</section>`;
const reviewCard = (r, span = "s6", i = 0) => `<blockquote class="review reveal ${span}" style="--i: ${i % 4}">
<p class="stars" aria-hidden="true">&#9733;&#9733;&#9733;&#9733;&#9733;</p>
<p>&ldquo;${esc(r.text)}&rdquo;</p>
<footer><span class="review__who" aria-hidden="true">${esc(r.by.slice(0, 1).toUpperCase())}</span><span class="review__by"><b>${esc(r.by)}</b><span>Google review${r.when ? ` &middot; ${esc(r.when)}` : ""}</span></span>${GMARK}</footer>
</blockquote>`;
// two reviews side by side stretch to the same height, so a short one beside a long one ships half empty; two short
// ones differ by a line at most, whatever the ratio, so a gap under 80 letters passes
const evenPair = (items, h2) => { for (let i = 0; i + 1 < items.length; i += 2) { const [x, y] = [items[i], items[i + 1]].map((r) => r.text.length).sort((m, n) => m - n); if (x / y < 0.65 && y - x > 80) die(`reviews under "${h2}": ${items[i].by}'s and ${items[i + 1].by}'s are too far apart in length (${x} and ${y} letters), so one box would stand half empty. Pick two of about the same length.`); } return items; };
const reviewsSection = (h2, items) => `<section class="section section--dark">
${backdrop}
<div class="wrap">
<div class="head reveal"><p class="eyebrow">Reviews</p><h2>${rich(h2)}</h2><p>Real reviews from Google, in the customers&#39; own words.</p></div>
<div class="quotes g12">
${evenPair(items, h2).map((r, i) => reviewCard(r, items.length === 1 ? "s12" : "s6", i)).join("\n")}
</div>
</div>
</section>`;
const areaChips = (skip) => `<ul class="areas">${areas.filter((a) => a.slug !== skip).map((a) => `<li><a href="${url(a.path)}">${esc(a.name)}${a.chip ? `<span>${esc(a.chip)}</span>` : ""}</a></li>`).join("")}</ul>`;
const areasSection = (h2, line, { tone = " section--paper", skip = "" } = {}) => (!has.areas ? "" : `<section class="section${tone}">
<div class="wrap">
<div class="head head--center reveal"><p class="eyebrow">Service areas</p><h2>${rich(h2)}</h2>${line ? `<p>${rich(line)}</p>` : ""}</div>
${areaChips(skip)}
<p class="center"><a class="more" href="${url(P.areas.slug)}">All service areas${ARROW}</a></p>
</div>
</section>`);

// the service cards as the home page shows them, by service
const svcSection0 = need(block(home, /<section class="section[^"]*" id="services"/, "section"), "services section on the home page");
const homeCards = [...svcSection0.html.matchAll(/<article class="card\b[^"]*"[^>]*>[\s\S]*?<\/article>/g)].map((m) => m[0]);
const norm = (s) => unesc(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
for (const s of services) {
  const c = homeCards.find((x) => norm((/<h3>([\s\S]*?)<\/h3>/.exec(x) || [, ""])[1]) === norm(s.name));
  if (!c) die(`the home page has no card for the service ${s.name}`);
  // "card_text" on a service in pages.json words its card on the pages this layer writes (a home page card that says
  // more than the service's own page may say); the home page keeps its own card under "homeCards": "keep"
  s.cardText = svcCfg(s).card_text ? rich(svcCfg(s).card_text) : need((/<\/h3>\s*<p>([\s\S]*?)<\/p>/.exec(c) || [])[1], `words on the ${s.name} card`);
  s.ticks = (/<ul class="ticks">[\s\S]*?<\/ul>/.exec(c) || [""])[0];
  s.cardImg = (/<figure class="card__media">([\s\S]*?)<\/figure>/.exec(c) || [])[1] || "";
  s.icon = (/<span class="card__icon"[^>]*>[\s\S]*?<\/span>/.exec(c) || [""])[0];
  const want = svcCfg(s).card || svcCfg(s).pic;
  s.cardPic = want ? img(want, { what: `${s.name} card` }) : s.cardImg;
}
const allCardPics = services.every((s) => s.cardPic);
if (!allCardPics && services.some((s) => svcCfg(s).pic)) notes.push("some services have no picture, so the service cards stay without pictures");
// cards without pictures keep the icon each card has on the home page (when every card has one)
const allCardIcons = !allCardPics && services.every((s) => s.icon);
// a card that opens the service's page. full: with the three points, as on the home page.
function svcCard(s, { span = "", i = 0, full = true } = {}) {
  const inner = `<h3>${esc(s.name)}</h3><p>${s.cardText}</p>${full ? s.ticks : ""}<a class="more" href="${s.href}">Learn more<span class="sr-only"> about ${esc(s.name.toLowerCase())}</span>${ARROW}</a>`;
  return allCardPics
    ? `<article class="card card--media reveal${span}" style="--i: ${i % 4}">\n<figure class="card__media">${s.cardPic}</figure>\n<div class="card__body">${inner}</div>\n</article>`
    : `<article class="card reveal${span}" style="--i: ${i % 4}">\n${allCardIcons ? s.icon + "\n" : ""}${inner}\n</article>`;
}
// how many across: rows of 3, with a last row of 2 or 4 where the count asks for it (12 columns on a computer)
function spans(n) {
  if (n <= 2) return Array(n).fill(" s6");
  if (n === 4) return Array(4).fill(" s6");
  const out = [];
  let left = n;
  while (left > 0) { const row = left === 4 ? 2 : left === 2 ? 2 : left === 1 ? 1 : 3; for (let k = 0; k < row; k++) out.push(row === 3 ? " s4" : row === 2 ? " s6" : " s12"); left -= row; }
  return out;
}
// a row holds cards of one kind: cards that carry a list of points never share a row with cards that have none (the
// layout check calls that row uneven), so each run of one kind is laid out as its own rows
// tail: a card that is no service and closes the grid (an older build ends its home page cards in a call card); it
// keeps its place at the end, counted as a card with no list of points
const svcCards = (list, full = true, tail = "") => {
  const kinds = list.map((s) => full && !!s.ticks);
  if (tail) kinds.push(false);
  const runs = [];
  for (const k of kinds) { if (runs.length && runs[runs.length - 1].k === k) runs[runs.length - 1].n++; else runs.push({ k, n: 1 }); }
  const sp = runs.length === 1 ? spans(kinds.length) : runs.flatMap((r) => (r.n === 1 ? [" s12"] : spans(r.n)));
  const cards = list.map((s, i) => svcCard(s, { span: sp[i], i, full }));
  if (tail) cards.push(tail.replace(/^(<div class="card\b[^"]*?)(?: s\d+)?"/, `$1${sp[sp.length - 1]}"`));
  return `<div class="cards g12">\n${cards.join("\n")}\n</div>`;
};

const quoteBand = () => { const q = cfg.quote || {}; return `<section class="section section--paper">
<div class="wrap quote-band">
<div class="prose reveal"><p class="eyebrow">${esc(q.eyebrow || "Get a quote")}</p><h2>${rich(q.h2 || "Tell us about the job")}</h2>${(q.p || [`Call {call} or send the form and we will get back to you.`]).map((x) => `<p>${rich(x)}</p>`).join("")}${q.points ? `<ul class="ticks">${q.points.map((x) => `<li>${rich(x)}</li>`).join("")}</ul>` : ""}</div>
${quoteCard}
</div>
</section>`; };

// one whole new page, in root form
function page({ slug, title, desc, trail, eyebrow, h1, sub, heroPic, pills, lead, body, lds: blocks = [], stamped = true }) {
  const p = url(slug);
  const hero = `<section class="hero hero--page ${heroPic ? "hero--photo" : "hero--plain"}${LIGHT_TOP ? " hero--light" : ""}">
${heroPic ? `${img(heroPic, { cls: "hero__media", eager: true, what: `top of ${slug}` })}\n<span class="hero__scrim" aria-hidden="true"></span>\n` : ""}<div class="wrap hero__grid${lead ? "" : " hero__grid--solo"}">
<div class="reveal">
${crumbs(trail)}
${pills && pills.length ? `<ul class="pills">${pills.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>\n` : ""}<p class="eyebrow">${rich(eyebrow)}</p>
<h1>${rich(h1)}</h1>
<p class="hero__sub">${rich(sub)}</p>
${heroActions}
${stamped ? updated() : ""}
</div>
${lead ? quoteCard : ""}
</div>
</section>`;
  return withMenus(head({ title, desc, path: p, image: heroPic, lds: [crumbLd(trail.map(([n, h]) => [n, h === "./" ? "./" : h])), ...blocks] })
    + top0 + `<main id="main">\n${hero}\n${body}\n${lead ? "" : quoteBand() + "\n"}</main>` + bottom0, slug);
}

// ---------- write ----------
// "replaces" in pages.json names pages of the site that the layer now writes itself (a client's older About, photo or
// town page): they are left out, and the new page takes their place
const REPLACES = new Set((cfg.replaces || []).map((f) => path.normalize(f)));
for (const f of REPLACES) if (!f.endsWith(".html") || !fs.existsSync(path.join(SRC, f))) die(`"replaces" in pages.json names ${f}, and the site has no such page`);
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });
for (const f of REPLACES) fs.rmSync(path.join(OUT, f));
fs.writeFileSync(path.join(OUT, "styles", "pages.css"), PAGES_CSS);
const written = new Map();                                       // file -> root-form html
const put = (file, h) => { if (written.has(file)) die(`two pages want the file ${file}`); written.set(file, h); };
const HOME_TRAIL = ["Home", "./"];

// every page the site already had: the same menus and footer
const walk = (dir) => fs.readdirSync(path.join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".html") && !REPLACES.has(path.join(dir, e.name)) ? [path.join(dir, e.name)] : []));
// an older build's 404 page has no base address and writes every address from the top of the domain (/styles/...):
// it is taken into root form here and written back the same way, so it works at any depth
const ABS404 = !ROOTED && fs.existsSync(path.join(SRC, "404.html")) && !/<base\b/.test(read("404.html")) && /href="\/styles\//.test(read("404.html"));
const TOP = (file) => ROOTED || (file === "404.html" && ABS404);   // this page writes its addresses from the top of the domain
const existing = new Map(walk("").map((f) => [f, f === "404.html" && ABS404 ? fromTop(read(f)) : toRoot(read(f), depthOf(f))]));
for (const s of [P.services, P.areas, P.about, P.work, P.reviews, P.process, P.contact]) if (existing.has(fileOf(s.slug))) die(`the site already has ${fileOf(s.slug)}: the layer would write over it`);

// --- service pages ---
const others = (s) => { const i = services.indexOf(s), n = services.length; return [1, 2, 3].map((k) => services[(i + k) % n]).filter((x, j, a) => x !== s && a.indexOf(x) === j); };
for (const s of services) {
  const f = svcFile(s), c = svcCfg(s);
  let h = need(existing.get(f), `page ${f}`);
  const trail = [HOME_TRAIL, [P.services.label, url(P.services.slug)], [s.name, s.href]];
  // the top: a picture of this service, the trail, the date
  // a client's own page may hold its top picture in a <picture> with a smaller file for phones: when pages.json names
  // that same picture it stays as built and only gets its words; another picture replaces it, and the page head no
  // longer asks the browser to fetch the old one early
  const heroOpen = /<section class="hero[^"]*">(\s*(?:<picture>[\s\S]*?<\/picture>|<img class="hero__media"[^>]*>)\s*<span class="hero__scrim"[^>]*><\/span>)?/;
  const hm = need(heroOpen.exec(h), `page top on ${f}`);
  const was = (/<img class="hero__media"[^>]*\bsrc="([^"?]+)/.exec(hm[1] || "") || [])[1] || "";
  const same = c.pic && was && /<picture>/.test(hm[1]) && path.basename(was) === path.basename(c.pic.src);
  if (same) pic(c.pic, `top of ${s.name}`);
  const media = same ? hm[1].replace(/(<img class="hero__media"[^>]*\balt=")[^"]*"/, `$1${esc(c.pic.alt)}"`)
    : c.pic ? `\n${img(c.pic, { cls: "hero__media", eager: true, what: `top of ${s.name}` })}\n<span class="hero__scrim" aria-hidden="true"></span>` : hm[1] || "";
  if (c.pic && was && !same) h = h.replace(/<link rel="preload" as="image" href="([^"?]+)[^>]*>\n?/g, (m, href) => (path.basename(href).startsWith(path.basename(was).replace(/\.[a-z]+$/, "")) ? "" : m));
  h = h.replace(heroOpen, `<section class="hero hero--page ${media ? "hero--photo" : "hero--plain"}${LIGHT_TOP ? " hero--light" : ""}">${media}`);
  // what search and a shared link show: the page's own picture, and its own line when pages.json has one
  const meta = (re, to, what) => { if (!re.test(h)) die(`${f}: the page head has no ${what}`); h = h.replace(re, to); };
  if (c.pic && SHARE && !SHARE_CARD) meta(/(<meta property="og:image" content=")[^"]*"/, `$1${site.base}${c.pic.src}"`, "share picture");
  if (c.description) {
    meta(/(<meta name="description" content=")[^"]*"/, `$1${esc(c.description)}"`, "description");
    if (/<meta property="og:description" content="/.test(h)) meta(/(<meta property="og:description" content=")[^"]*"/, `$1${esc(c.description)}"`, "share description");
    else meta(/(<meta property="og:title" content="[^"]*">)/, `$1\n<meta property="og:description" content="${esc(c.description)}">`, "share title");
  }
  h = ownWords(h, c, f);
  const eb = /(<div class="wrap hero__grid">\s*<div(?: class="reveal")?>\s*)(<ul class="pills">|<p class="eyebrow">)/;   // an older build has no reveal class here
  if (!eb.test(h)) die(`${f}: the page top is not laid out the way the template lays it out`);
  h = h.replace(eb, `$1${crumbs(trail)}\n$2`);
  const sub = need(/<p class="hero__sub">[\s\S]*?<\/p>/.exec(h), `line under the headline on ${f}`);
  const act = block(h, /<div class="hero__actions">/, "div", sub.index);
  h = act ? h.slice(0, act.end) + "\n" + updated() + h.slice(act.end) : h.replace(sub[0], sub[0] + "\n" + updated());
  // the words: what the page had, then the sections from pages.json
  h = h.replace(/\s*<p>Also see [\s\S]*?<\/p>/, "");
  // the section with the service's words: paper on a v2 page; an older client layer writes it plain, as id="details"
  const WORDS = /<section class="section section--paper">|<section class="section" id="details">/;
  const firstText = block(h, WORDS, "section", h.indexOf("</section>"));
  if (!firstText) die(`${f}: the section with the service's words was not found`);
  let add = sections(c.sections, /^<section class="section" id="details">/.test(firstText.html) ? 1 : 0);
  const pageMainEnd = () => h.lastIndexOf("</main>");
  if (add) h = h.slice(0, firstText.end) + "\n" + add + h.slice(firstText.end);
  if (c.intro_pic) {
    const ft = block(h, WORDS, "section", h.indexOf("</section>"));
    const inner = ft.html.replace('<div class="wrap">', '<div class="wrap split">').replace(/<\/div>\s*<\/section>$/, `<figure class="split__pic reveal">${img(c.intro_pic, { what: `${s.name} words` })}</figure>\n</div>\n</section>`);
    h = swap(h, ft, inner);
  } else {
    // no picture for these words: the heading takes the left of a wide screen and the words the right
    const ft = block(h, WORDS, "section", h.indexOf("</section>"));
    const hd = block(ft.html, /<div class="head reveal">/, "div");
    const m = hd && /^<div class="head reveal">\s*((?:<p class="eyebrow">[\s\S]*?<\/p>\s*)?<h2>[\s\S]*?<\/h2>)([\s\S]*)<\/div>$/.exec(hd.html);
    if (m) h = swap(h, ft, swap(ft.html, hd, cols("head", m[1].trim(), m[2].trim())));
  }
  // the questions
  let newFaq = "";
  if (c.faq && c.faq.length) {
    const list = /(<div class="faq-list[^"]*"[^>]*>)([\s\S]*?)(\n?<\/div>)/;
    if (list.test(h)) h = h.replace(list, (m, a, b, z) => `${a}${b.replace(/\s+$/, "")}\n${faqItems(c.faq)}${z}`);
    else newFaq = faqSection(`${s.name} *questions*`, c.faq);
  }
  // a customer's review that names this service, in a box of its own, when the page shows none yet
  if (c.reviews && c.reviews.length) {
    if (/<blockquote class="review/.test(h)) die(`${f}: pages.json gives this page "reviews" and it already shows one: keep one of the two`);
    h = h.slice(0, pageMainEnd()) + reviewsSection(c.reviews_h2 || "What customers *say*", pickReviews(c.reviews)) + "\n" + h.slice(pageMainEnd());
  }
  // the questions when the page had none, the towns and the other services. The questions are a dark section: on a page
  // that ends dark (its reviews) they go after the towns, or after the other services when there are no towns
  const lastSec = [...h.slice(0, pageMainEnd()).matchAll(/<section class="([^"]*)"/g)].pop();
  const endsDark = !!lastSec && /\bsection--dark\b/.test(lastSec[1]);
  const areasSec = areasSection(c.areas_h2 || `${s.name} ${areaWord === "near" ? "near you" : "where you are"}`, c.areas_line || cfg.areasLine || "", { tone: " section--paper" });
  const othersSec = `<section class="section">\n<div class="wrap">\n<div class="head reveal"><p class="eyebrow">More from ${esc(site.name)}</p><h2>Other <em>services</em></h2></div>\n${svcCards(others(s), false)}\n<p class="center"><a class="more" href="${url(P.services.slug)}">All services${ARROW}</a></p>\n</div>\n</section>`;
  const tail = (!newFaq ? [areasSec, othersSec] : !endsDark ? [newFaq, areasSec, othersSec] : areasSec ? [areasSec, newFaq, othersSec] : [othersSec, newFaq]).filter(Boolean).join("\n");
  h = h.slice(0, pageMainEnd()) + tail + "\n" + h.slice(pageMainEnd());
  // search markup: the page's own Service block stays and the trail is written fresh (questions stay out of it)
  const own = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>\s*/g)];
  const svcLd = own.flatMap((m) => graph(JSON.parse(m[1]))).find((o) => o["@type"] === "Service") || { "@type": "Service", name: s.name, provider, url: site.base + s.href };
  delete svcLd["@context"];
  svcLd.areaServed = servedLd();
  for (const m of own) h = h.replace(m[0], "");
  h = h.replace("</head>", `${ld(svcLd)}\n${crumbLd(trail)}\n</head>`);
  existing.set(f, h);
}

// --- the home page ---
{
  let h = ownWords(existing.get("index.html"), cfg.home || {}, "index.html");
  // service cards: a picture each, and they open the service's page
  const sec = need(block(h, /<section class="section[^"]*" id="services"/, "section"), "services section");
  const grid = need(block(sec.html, /<div class="cards g12">/, "div"), "service cards on the home page");
  // "homeCards": "keep" in pages.json leaves the home page's own cards as built (a client whose cards were settled with him)
  // a grid that also holds a card that is no service (an older build ends its grid in a call card) keeps that card
  // at its end; more than one such card is a grid this layer does not know, so it stops
  const inGrid = grid.html.slice(grid.html.indexOf(">") + 1);
  const tail = block(inGrid, /<div class="card\b/, "div");
  if (cfg.homeCards !== "keep" && tail && block(inGrid, /<div class="card\b/, "div", tail.end)) die(`the home page's service cards hold more than one card that is not a service: add "homeCards": "keep" to pages.json so they stay as built`);
  let s2 = cfg.homeCards === "keep" ? sec.html : swap(sec.html, grid, svcCards(services, true, tail ? tail.html : ""));
  const acts = /(<div class="actions">)([\s\S]*?)(<\/div>)/;
  if (acts.test(s2)) s2 = s2.replace(acts, `$1$2<a class="btn btn--ghost" href="${url(P.services.slug)}">All services</a>$3`);
  h = swap(h, sec, s2);
  // a photo the cards now use leaves the gallery, so no photo shows twice; cards without pictures use none
  const used = new Set(allCardPics ? services.map((s) => (/src="([^"?]+)/.exec(s.cardPic || "") || [])[1]).filter(Boolean) : []);
  // a card photo that the About photos also show is swapped there for a gallery photo no card uses, which then leaves the gallery too
  const srcOf = (x) => (/src="([^"?]+)/.exec(x) || [])[1];
  const about0 = block(h, /<section class="section[^"]*" id="about"/, "section");
  const work0 = block(h, /<section class="section[^"]*" id="work"/, "section");
  const gal0 = work0 && block(work0.html, /<div class="gallery g12[^"]*">/, "div");
  if (about0 && [...about0.html.matchAll(/<img\b[^>]*>/g)].some((m) => used.has(srcOf(m[0])))) {
    const spare = gal0 ? [...gal0.html.matchAll(/<figure class="shot[^"]*"[^>]*>[\s\S]*?<\/figure>/g)].map((m) => (/<img\b[^>]*>/.exec(m[0]) || [""])[0]).filter((t) => t && !used.has(srcOf(t))) : [];
    let a2 = about0.html, moved = 0;
    for (const m of about0.html.matchAll(/<img\b[^>]*>/g)) {
      if (!used.has(srcOf(m[0]))) continue;
      const to = spare.find((t) => !a2.includes(`src="${srcOf(t)}?`) && !a2.includes(`src="${srcOf(t)}"`));
      if (!to) die(`a service card uses ${srcOf(m[0])}, which the About photos on the home page show, and the gallery has no other photo to put there: give the card another picture`);
      a2 = a2.replace(m[0], to); used.add(srcOf(to)); moved++;
    }
    h = swap(h, about0, a2);
    notes.push(`home About: ${moved} photo(s) the service cards now use swapped for gallery photos`);
  }
  const work = block(h, /<section class="section[^"]*" id="work"/, "section");
  if (work) {
    const gal = block(work.html, /<div class="gallery g12[^"]*">/, "div");
    if (gal) {
      const figs = [...gal.html.matchAll(/<figure class="shot[^"]*"[^>]*>[\s\S]*?<\/figure>/g)].map((m) => m[0]);
      const keep = figs.filter((x) => !used.has((/src="([^"?]+)/.exec(x) || [])[1]));
      if (keep.length !== figs.length) {
        if (keep.length < 2) die("the home page gallery would be left with under 2 photos: give the cards other pictures");
        const sp = (n) => (n % 4 === 0 ? Array(n).fill("s3") : n % 3 === 0 ? Array(n).fill("s4") : n % 4 === 3 ? [...Array(n - 3).fill("s3"), "s4", "s4", "s4"] : n % 4 === 2 ? [...Array(n - 2).fill("s3"), "s6", "s6"] : [...Array(n - 5).fill("s3"), "s4", "s4", "s4", "s6", "s6"]);
        const cls = sp(keep.length);
        const out = keep.map((x, i) => x.replace(/class="shot reveal s\d+" style="--i: \d+"/, `class="shot reveal ${cls[i]}" style="--i: ${i % 4}"`));
        const open = /^<div class="gallery g12[^"]*">/.exec(gal.html)[0];
        h = swap(h, work, swap(work.html, gal, `${open}\n${out.join("\n")}\n</div>`));
        notes.push(`home gallery: ${figs.length - keep.length} photo(s) moved to the service cards or the About photos, ${keep.length} left`);
      }
    }
    const wa = /(<section class="section[^"]*" id="work"[\s\S]*?<div class="actions">)([\s\S]*?)(<\/div>)/;
    if (has.work && wa.test(h)) h = h.replace(wa, `$1$2<a class="btn btn--ghost" href="${url(P.work.slug)}">See all our work</a>$3`);
  }
  // links from the steps, About and the reviews to their pages
  if (has.process) { const st = block(h, /<section class="section[^"]*" aria-label="How it works"/, "section"); if (st) h = swap(h, st, st.html.replace(/<\/ol>/, `</ol>\n<p class="center"><a class="more" href="${url(P.process.slug)}">${esc((cfg.process.link || "What to expect, step by step"))}${ARROW}</a></p>`)); }
  const ab = block(h, /<section class="section[^"]*" id="about"/, "section");
  if (ab) { const ft = block(ab.html, /<div class="features">/, "div"); if (ft) h = swap(h, ab, ab.html.slice(0, ft.end) + `\n<a class="more" href="${url(P.about.slug)}">More about ${esc(site.name)}${ARROW}</a>` + ab.html.slice(ft.end)); }
  if (has.reviews) { const rc = /(<div class="reviews-cta">)/; if (rc.test(h)) h = h.replace(rc, `$1<a class="btn btn--accent" href="${url(P.reviews.slug)}">More reviews</a>`); }
  // the towns, above the questions
  if (has.areas) {
    const at = h.search(/<section class="section[^"]*" id="faq"/);
    if (at < 0) die("the home page has no FAQ section to put the towns above");
    const hs = cfg.homeAreas || {};
    h = h.slice(0, at) + areasSection(hs.h2 || `Serving ${site.city} and *nearby*`, hs.line || cfg.areasLine || "", { tone: "" }).replace('<section class="section">', '<section class="section" id="areas">') + "\n" + h.slice(at);
  }
  // search markup: the towns and the list of services on the business block
  const m = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].find((x) => graph(JSON.parse(x[1])).some((o) => o.address || o.telephone));
  const whole = JSON.parse(m[1]);
  const o = graph(whole).find((n) => n.address || n.telephone);
  o.areaServed = servedLd();
  o.hasOfferCatalog = { "@type": "OfferCatalog", name: `${site.name} services`, itemListElement: services.map((s) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: s.name, url: site.base + s.href } })) };
  h = h.replace(m[0], `<script type="application/ld+json">\n${JSON.stringify(whole, null, 2)}\n</script>`);
  existing.set("index.html", h);
}

for (const [f, h] of existing) put(f, withMenus(h, f));

// --- new pages ---
{ // services/
  const c = cfg.servicesIndex || {};
  const title = c.title || `${trade} services in ${site.city}, ${site.st} | ${site.name}`;
  const trail = [HOME_TRAIL, [P.services.label, url(P.services.slug)]];
  const body = `<section class="section">\n<div class="wrap">\n<div class="head reveal"><p class="eyebrow">${esc(c.eyebrow || "What we do")}</p><h2>${rich(c.h2 || "Every service, one shop")}</h2>${(c.intro || []).map((x) => `<p>${rich(x)}</p>`).join("")}</div>\n${svcCards(services, true)}\n</div>\n</section>\n${sections(c.sections, 1)}\n${stepsSection}\n${c.faq && c.faq.length ? faqSection(c.faq_h2 || "Questions about our *services*", c.faq) : ""}`;
  put(fileOf(P.services.slug), page({ slug: P.services.slug, title, desc: need(c.description, "servicesIndex.description"), trail, eyebrow: c.kicker || `${trade} · ${site.city}`, h1: c.h1 || `Our services in ${site.city}, ${site.st}`, sub: need(c.sub, "servicesIndex.sub"), heroPic: c.pic, body, lds: [ld({ "@type": "ItemList", itemListElement: services.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.name, url: site.base + s.href })) })] }));
}
if (has.areas) { // service-areas/ and one page per town
  const c = cfg.areasIndex || {};
  const trail = [HOME_TRAIL, [P.areas.label, url(P.areas.slug)]];
  const rows = areas.map((a) => `<article class="area-row"><h2><a href="${url(a.path)}">${esc(areaLabel(a))}</a></h2><p>${rich(need(a.blurb, `blurb for ${a.name}`))}</p><a class="more" href="${url(a.path)}">${esc(trade)} ${areaWord} ${esc(a.name)}${ARROW}</a></article>`).join("\n");
  const body = `<section class="section">\n<div class="wrap">\n<div class="prose reveal"><p class="eyebrow">${esc(c.eyebrow || "Where we work")}</p><h2>${rich(c.h2 || "Where we *work*")}</h2>${(c.intro || []).map((x) => `<p>${rich(x)}</p>`).join("")}</div>\n<div class="area-list">\n${rows}\n</div>\n</div>\n</section>\n${sections(c.sections, 1)}\n${c.faq && c.faq.length ? faqSection(c.faq_h2 || "Questions about where we *work*", c.faq) : ""}`;
  put(fileOf(P.areas.slug), page({ slug: P.areas.slug, title: c.title || `Service areas | ${trade} ${areaWord} ${site.city}, ${site.st} | ${site.name}`, desc: need(c.description, "areasIndex.description"), trail, eyebrow: c.kicker || `${trade} · ${site.city} and nearby`, h1: c.h1 || `Areas we serve around ${site.city}, ${site.st}`, sub: need(c.sub, "areasIndex.sub"), heroPic: c.pic, body, lds: [ld({ "@type": "ItemList", itemListElement: areas.map((a, i) => ({ "@type": "ListItem", position: i + 1, name: areaLabel(a), url: site.base + url(a.path) })) })] }));
  for (const a of areas) {
    const name = `${trade} ${areaWord} ${areaLabel(a)}`;
    const t2 = [...trail, [a.name, url(a.path)]];
    const svc = `<section class="section section--paper">\n<div class="wrap">\n<div class="head head--center reveal"><p class="eyebrow">What we do</p><h2>${rich((cfg.areaServices || "What {town} customers come to us for").replace("{town}", a.name))}</h2></div>\n<ul class="areas">${services.map((s) => `<li><a href="${s.href}">${esc(s.name)}</a></li>`).join("")}</ul>\n</div>\n</section>`;
    const body = [
      a.facts ? `<section class="section">\n<div class="wrap">\n${cols("prose", `<p class="eyebrow">${esc(a.lead_eyebrow || `From ${a.name}`)}</p><h2>${rich(need(a.lead_h2, `lead_h2 for ${a.name}`))}</h2>`, (a.lead || []).map((x) => `<p>${rich(x)}</p>`).join(""))}\n${factsRow(a.facts)}\n</div>\n</section>` : "",
      sections(a.sections, a.facts ? 1 : 0),
      svc,
      a.review ? reviewsSection(a.review_h2 || `From a customer ${areaWord} *${a.name}*`, pickReviews([a.review])) : "",
      a.faq && a.faq.length ? faqSection(a.faq_h2 || `Questions from *${a.name}*`, a.faq) : "",
      areasSection(`Other areas we *serve*`, "", { tone: "", skip: a.slug }),
    ].filter(Boolean).join("\n");
    put(fileOf(a.path), page({ slug: a.path, title: a.title || `${name} | ${site.name}`, desc: need(a.description, `description for ${a.name}`), trail: t2, eyebrow: `${trade} · ${a.name}`, h1: a.h1 || name, sub: need(a.sub, `sub for ${a.name}`), heroPic: a.pic, pills: a.pills, lead: true, body, lds: [ld({ "@type": "Service", name, serviceType: trade, provider, areaServed: cityLd(a.name, a.ld_type, a.st), url: site.base + url(a.path) })] }));
  }
}
{ // about/
  const c = cfg.about, trail = [HOME_TRAIL, [P.about.label, url(P.about.slug)]];
  const body = [
    sections(c.sections, 0),
    `<section class="section section--paper">\n<div class="wrap">\n<div class="head reveal"><p class="eyebrow">What we do</p><h2>${rich(c.services_h2 || `What ${site.name} *does*`)}</h2></div>\n${svcCards(services, false)}\n</div>\n</section>`,
    c.reviews && c.reviews.length ? reviewsSection(c.reviews_h2 || "What customers *say*", pickReviews(c.reviews)) : "",
    areasSection(c.areas_h2 || `Where ${site.name} *works*`, c.areas_line || cfg.areasLine || "", { tone: "" }),
    c.faq && c.faq.length ? faqSection(c.faq_h2 || `Questions about *us*`, c.faq) : "",
  ].filter(Boolean).join("\n");
  put(fileOf(P.about.slug), page({ slug: P.about.slug, title: c.title || `About ${site.name} | ${trade} in ${site.city}, ${site.st}`, desc: need(c.description, "about.description"), trail, eyebrow: c.kicker || `${trade} · ${site.city}`, h1: c.h1 || `About ${site.name}`, sub: need(c.sub, "about.sub"), heroPic: c.pic, body, lds: [ld({ "@type": "AboutPage", name: `About ${site.name}`, url: site.base + url(P.about.slug), about: provider })] }));
}
if (has.work) { // our-work/
  const c = cfg.work, trail = [HOME_TRAIL, [P.work.label, url(P.work.slug)]];
  const shots = need(c.shots, "work.shots");
  // every row full: threes when the count divides by 3, fours when it divides by 4, else fours with a last row of
  // three, of two, or a three then a two
  const fullRows = (n) => (n === 1 ? ["s12"] : n % 3 === 0 ? Array(n).fill("s4") : n % 4 === 0 ? Array(n).fill("s3") : n % 4 === 3 ? [...Array(n - 3).fill("s3"), "s4", "s4", "s4"] : n % 4 === 2 ? [...Array(n - 2).fill("s3"), "s6", "s6"] : [...Array(n - 5).fill("s3"), "s4", "s4", "s4", "s6", "s6"]);
  const galOf = (list) => { const cls = fullRows(list.length); return `<div class="gallery g12 g12--pairs">\n${list.map((s, i) => `<figure class="shot reveal ${cls[i]}" style="--i: ${i % 4}"><div class="shot__media">${img(s, { what: "our work" })}</div>${s.cap ? `<figcaption><strong>${esc(s.cap)}</strong>${s.note ? `<span>${esc(s.note)}</span>` : ""}</figcaption>` : ""}</figure>`).join("\n")}\n</div>`; };
  // "more" on work: further rows of photos, each under its own heading (one job from start to finish, a second kind of work)
  const more = (c.more || []).map((g) => `<section class="section section--paper">\n<div class="wrap">\n<div class="head reveal">${g.eyebrow ? `<p class="eyebrow">${esc(g.eyebrow)}</p>` : ""}<h2>${rich(need(g.h2, "a heading on each \"more\" row of work"))}</h2>${(g.intro || []).map((x) => `<p>${rich(x)}</p>`).join("")}</div>\n${galOf(need(g.shots, "photos on each \"more\" row of work"))}\n</div>\n</section>`).join("\n");
  const body = `<section class="section section--dark">\n${backdrop}\n<div class="wrap">\n<div class="head reveal"><p class="eyebrow">${esc(c.eyebrow || "Our work")}</p><h2>${rich(c.h2 || "Jobs we have *done*")}</h2>${(c.intro || []).map((x) => `<p>${rich(x)}</p>`).join("")}</div>\n${galOf(shots)}\n</div>\n</section>\n${more}${more ? "\n" : ""}${sections(c.sections, 0)}${c.faq && c.faq.length ? `\n${faqSection(c.faq_h2 || "Questions about our *work*", c.faq)}` : ""}`;
  put(fileOf(P.work.slug), page({ slug: P.work.slug, title: c.title || `Our work | ${trade} in ${site.city}, ${site.st} | ${site.name}`, desc: need(c.description, "work.description"), trail, eyebrow: c.kicker || `${trade} · ${site.city}`, h1: c.h1 || P.work.label, sub: need(c.sub, "work.sub"), body }));
}
if (has.reviews) { // reviews/
  const c = R, trail = [HOME_TRAIL, [P.reviews.label, url(P.reviews.slug)]];
  const gLink = (/<div class="reviews-cta">[\s\S]*?(<a class="btn btn--ghost" href="https:\/\/www\.google\.com\/maps[^"]*"[^>]*>[\s\S]*?<\/a>)/.exec(home) || [])[1] || "";
  // the button leads to the stars on his home page. A client whose Google page is not live has no stars there yet
  const rate = /id="feedback"/.test(home) ? `<div class="actions"><a class="btn btn--accent" href="./#feedback">Rate your experience</a></div>` : "";
  const body = `<section class="section section--dark">\n${backdrop}\n<div class="wrap">\n<div class="head-row reveal"><div class="head"><p class="eyebrow">Reviews</p><h2>${rich(c.h2 || "In their *own words*")}</h2><p>Real reviews from Google, in the customers&#39; own words.</p></div>${rate}</div>\n<div class="reviews-wall">\n${c.items.map((r, i) => reviewCard(r, "", i).replace('class="review reveal "', 'class="review"')).join("\n")}\n</div>\n${gLink ? `<div class="reviews-cta">${gLink}</div>` : ""}\n</div>\n</section>\n${sections(c.sections, 0)}`;
  put(fileOf(P.reviews.slug), page({ slug: P.reviews.slug, title: c.title || `Reviews | ${site.name}, ${site.city}, ${site.st}`, desc: need(c.description, "reviews.description"), trail, eyebrow: c.kicker || `${site.name} · ${site.city}`, h1: c.h1 || `${site.name} reviews`, sub: need(c.sub, "reviews.sub"), heroPic: c.pic, body }));
}
if (has.process) { // what-to-expect/
  const c = cfg.process, trail = [HOME_TRAIL, [P.process.label, url(P.process.slug)]];
  const body = `${sections(need(c.steps, "process.steps").map((s, i) => ({ ...s, eyebrow: `Step ${i + 1}` })), 0)}\n${sections(c.sections, c.steps.length)}\n${c.faq && c.faq.length ? faqSection(c.faq_h2 || "Before you *come in*", c.faq) : ""}`;
  put(fileOf(P.process.slug), page({ slug: P.process.slug, title: c.title || `What to expect | ${site.name}, ${site.city}, ${site.st}`, desc: need(c.description, "process.description"), trail, eyebrow: c.kicker || "How it works", h1: c.h1 || P.process.label, sub: need(c.sub, "process.sub"), heroPic: c.pic, body }));
}
{ // contact/
  const c = cfg.contact, trail = [HOME_TRAIL, [P.contact.label, url(P.contact.slug)]];
  const hc = need(block(home, /<section class="section[^"]*" id="contact"/, "section"), "contact section on the home page");
  const info = need(block(hc.html, /<dl class="rows-info">/, "dl"), "contact rows on the home page").html;
  const map = (block(hc.html, /<div class="map">/, "div") || { html: "" }).html;
  const mapLink = (/<a class="btn btn--ink map-link"[\s\S]*?<\/a>/.exec(hc.html) || [""])[0];
  // a business with no street address has no map: its side of the page takes the card the home page shows instead (name, area, the link to Google Maps)
  // and where the home page shows neither (the areas are a row of the list), a picture from pages.json (contact.side_pic) fills that side
  const side = [map, mapLink].filter(Boolean).join("\n") || (block(hc.html, /<div class="area">/, "div") || { html: "" }).html || (c.side_pic ? `<figure class="split__pic">${img(c.side_pic, { what: "beside the contact details" })}</figure>` : "");
  const body = `<section class="section">\n<div class="wrap contact">\n<div class="reveal">\n<div class="head"><p class="eyebrow">${esc(c.eyebrow || "Find us")}</p><h2>${rich(c.h2 || "Where to *find us*")}</h2>${(c.intro || []).map((x) => `<p>${rich(x)}</p>`).join("")}</div>\n${info}\n</div>\n${side ? `<div class="reveal" style="--i: 1">\n${side}\n</div>\n` : ""}</div>\n</section>\n${sections(c.sections, 1)}\n${c.faq && c.faq.length ? faqSection(c.faq_h2 || "Before you *call*", c.faq) : ""}\n${areasSection(c.areas_h2 || `Areas we *serve*`, c.areas_line || cfg.areasLine || "", { tone: "" })}`;
  put(fileOf(P.contact.slug), page({ slug: P.contact.slug, title: c.title || `Contact ${site.name} | ${trade} in ${site.city}, ${site.st}`, desc: need(c.description, "contact.description"), trail, eyebrow: c.kicker || `${trade} · ${site.city}`, h1: c.h1 || `Contact ${site.name}`, sub: need(c.sub, "contact.sub"), heroPic: c.pic, lead: true, body, lds: [ld({ "@type": "ContactPage", name: `Contact ${site.name}`, url: site.base + url(P.contact.slug), about: provider })] }));
}

// pictures that came with pages.json go into the site
for (const [src, i] of pics) { const to = path.join(OUT, src); if (!fs.existsSync(to)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(i.file, to); } }
for (const [file, h] of written) { const to = path.join(OUT, file); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, TOP(file) ? toTop(h) : atDepth(h, depthOf(file))); }

// the sitemap: every page a visitor can find, none of the hidden ones
const hidden = (h) => /<meta name="robots" content="[^"]*noindex/.test(h);
const locOf = (file) => { const p = file.replace(/(^|\/)index\.html$/, "$1"); return site.base + (BARE ? p.replace(/\.html$/, "") : p); };
const inMap = [...written].filter(([f, h]) => !hidden(h) && f !== "404.html").map(([f]) => f);
const order = (f) => (f === "index.html" ? 0 : /^area[-\/]/.test(f) ? 3 : services.some((s) => svcFile(s) === f) ? 1 : 2);
inMap.sort((a, b) => order(a) - order(b));
fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${inMap.map((f) => `  <url><loc>${locOf(f)}</loc><lastmod>${cfg.updated}</lastmod></url>`).join("\n")}\n</urlset>\n`);

// ---------- checks ----------
const errs = [];
// every page with a header carries the same menu, phone menu and footer lists
for (const [f, h] of written) {
  if (!/<nav class="nav" aria-label="Main">/.test(h)) continue;
  if (!h.includes(NAV)) errs.push(`${f}: the main menu is not the site's menu`);
  if (count(h, '<details class="mnav">') !== (has.areas ? 2 : 1)) errs.push(`${f}: the phone menu is not the site's phone menu`);
  if (!h.includes(COMPANY)) errs.push(`${f}: the footer's Company list is not the site's list`);
  if (AREAS_COL && count(h, AREAS_COL) !== 1) errs.push(`${f}: the footer's Service areas list is missing or doubled`);
}
const outHtml = new Map([...written.keys()].map((f) => [f, fs.readFileSync(path.join(OUT, f), "utf8")]));
const mainText = (h) => { const a = h.search(/<main\b/), b = h.lastIndexOf("</main>"); let m = a < 0 ? "" : h.slice(a, b); const q = block(m, /<div class="quote-card[^"]*" id="request"/, "div"); if (q) m = cut(m, q); return text(m); };
for (const [f, h] of outHtml) {
  const d = depthOf(f), dir = path.dirname(f);
  if (/[–—]/.test(h)) errs.push(`${f}: a long dash`);
  // the site standard (Found on Google): the search data never holds questions, reviews or star ratings
  for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) if (/FAQPage|AggregateRating|aggregateRating|"review"|"Review"|ratingValue|reviewCount/.test(m[1])) errs.push(`${f}: questions, reviews or ratings in the search data`);
  if (f !== "404.html" && !/review\//.test(f)) { const n = count(h, "<h1"); if (n !== 1) errs.push(`${f}: ${n} h1`); }
  for (const m of h.matchAll(/(?:href|src)="([^"]*)"/g)) {
    const v = m[1];
    if (/^tel:/.test(v) && v !== `tel:${site.tel}`) errs.push(`${f}: a call link to ${v}`);
    if (!v || /^(#|\?|[a-z][a-z0-9+.-]*:)/i.test(v) || v.startsWith("//")) continue;
    if (v.startsWith("/") && !v.startsWith("//") && TOP(f)) {
      if (cfg.blog && v.startsWith("/blog/")) continue;
      const real0 = path.join(OUT, v.slice(1).split("#")[0].split("?")[0]);
      const real = BARE && !fs.existsSync(real0) && fs.existsSync(`${real0}.html`) ? `${real0}.html` : real0;   // /name is the file name.html
      const ok = fs.existsSync(real) && (fs.statSync(real).isFile() || fs.existsSync(path.join(real, "index.html")));
      if (!ok) errs.push(`${f}: dead link ${v}`);
      const frag = v.includes("#") ? v.split("#")[1] : "";
      if (ok && frag) { const tf = fs.statSync(real).isFile() ? real : path.join(real, "index.html"); if (!new RegExp(`id="${frag}"`).test(fs.readFileSync(tf, "utf8"))) errs.push(`${f}: ${v} points at a part that is not on that page`); }
      continue;
    }
    if (v.startsWith("/")) { if (!(cfg.blog && v.startsWith("/blog/"))) errs.push(`${f}: an address from the top of the domain, ${v}`); continue; }
    if (f === "404.html") continue;                              // it sets its own base address
    const clean = v.split("#")[0].split("?")[0];
    const target = path.normalize(path.join(dir, clean));
    if (target.startsWith("..")) { errs.push(`${f}: ${v} points outside the site`); continue; }
    const real = path.join(OUT, target);
    const ok = fs.existsSync(real) && (fs.statSync(real).isFile() || fs.existsSync(path.join(real, "index.html")));
    if (!ok) errs.push(`${f}: dead link ${v}`);
    const frag = v.includes("#") ? v.split("#")[1] : "";
    if (ok && frag) { const tf = fs.statSync(real).isFile() ? real : path.join(real, "index.html"); if (!new RegExp(`id="${frag}"`).test(fs.readFileSync(tf, "utf8"))) errs.push(`${f}: ${v} points at a part that is not on that page`); }
  }
  if (f !== "404.html") for (const m of h.matchAll(/href="#([^"]+)"/g)) if (!new RegExp(`id="${m[1]}"`).test(h)) errs.push(`${f}: #${m[1]} is not on the page`);
  const a = h.search(/<main\b/), b = h.lastIndexOf("</main>");
  const seen = new Map();
  for (const m of (a < 0 ? "" : h.slice(a, b)).matchAll(/<img\b[^>]*>/g)) { if (/class="(backdrop|hero__logo|quote-card__logo|brand__logo)/.test(m[0])) continue; const s = (/src="([^"?]+)/.exec(m[0]) || [])[1]; if (s) seen.set(path.basename(s), (seen.get(path.basename(s)) || 0) + 1); }
  for (const [s, n] of seen) if (n > 1) errs.push(`${f}: the picture ${s} shows ${n} times`);
  if (d === 0 && f !== "404.html" && !FLAT && f !== "index.html") errs.push(`${f}: an unexpected page at the top of the site`);
}
// no two town pages, and no two service pages, more than half the same (share of 5-word runs, in the page's own words)
const runs = (t) => { const w = t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean), s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(" ")); return s; };
const worst = { areas: 0, services: 0 };
for (const [kind, files] of [["areas", areas.map((x) => fileOf(x.path))], ["services", services.map(svcFile)]]) {
  const sets = files.map((f) => [f, runs(mainText(outHtml.get(f)))]);
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
    const [fa, A] = sets[i], [fb, B] = sets[j];
    let same = 0; for (const x of A) if (B.has(x)) same++;
    const share = same / Math.max(1, Math.min(A.size, B.size));
    worst[kind] = Math.max(worst[kind], share);
    if (share > 0.5) errs.push(`${fa} and ${fb} are ${Math.round(share * 100)}% the same`);
  }
}
// a quote in curly marks must be a customer's own words: it has to sit inside a review that is on the site or in
// reviews.items, letter for letter (spaces aside)
{
  const strings = (o) => (typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(strings) : []);
  const squash = (t) => t.replace(/\s+/g, " ").trim();
  const known = [
    ...(R.items || []).map((r) => r.text),
    ...[...existing.values()].flatMap((h) => [...h.matchAll(/<blockquote class="review[^"]*"[^>]*>[\s\S]*?<p>(?:&ldquo;|\u201c)([\s\S]*?)(?:&rdquo;|\u201d)<\/p>/g)].map((m) => unesc(m[1]))),
  ].map(squash);
  for (const str of strings({ ...cfg, reviews: { ...R, items: null } }))
    for (const m of str.matchAll(/\u201c([^\u201d]+)\u201d/g))
      if (!known.some((k) => k.includes(squash(m[1])))) errs.push(`pages.json quotes words that are in no review: "${m[1].slice(0, 70)}"`);
}
const titles = new Map();
for (const [f, h] of outHtml) { const t = (/<title>([\s\S]*?)<\/title>/.exec(h) || [])[1]; if (titles.has(t)) errs.push(`${f} and ${titles.get(t)} share the title "${t}"`); titles.set(t, f); }
if (errs.length) { console.error(errs.slice(0, 40).join("\n")); die(`${errs.length} thing(s) wrong in the built site`); }

const words = (f) => mainText(outHtml.get(f)).split(/\s+/).length;
console.log(`pages: ${written.size} (${inMap.length} in the sitemap)`);
console.log(`words in the page's own part: services ${services.map((s) => words(svcFile(s))).join(", ")}${has.areas ? `; towns ${areas.map((a) => words(fileOf(a.path))).join(", ")}` : ""}; home ${words("index.html")}`);
console.log(`most alike: towns ${Math.round(worst.areas * 100)}%, services ${Math.round(worst.services * 100)}%`);
for (const n of notes) console.log("note: " + n);
