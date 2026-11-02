// Fast build, ship job: builds the demo from Joe's reference markup, the facts in profile.json and Claude's checked words.
// Usage: node fill.mjs <fastDir> <outDir> <slug> [reportFile]
//   fastDir holds answer.json, profile.json and images/owner-N.webp (from the build job: untrusted data).
// Every string is HTML-escaped. Reviews go in from profile.json by number, first names only. Colour tokens come from
// Claude's hex and are darkened until text and buttons reach 4.5:1. Sections nothing real can fill are dropped with a TODO.
// Images must be real WebP files with no EXIF or XMP, or the fill stops.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fail, DEMO_ORIGIN } from "./lib.mjs";
import { facts, reviewList } from "./facts.mjs";
import { check } from "./fastcheck.mjs";
import { icon } from "./icons.mjs";

const [dir, out, slug, reportFile] = process.argv.slice(2);
if (!dir || !out || !/^[a-z0-9]{2,30}$/.test(slug || "")) fail("usage: fill.mjs <fastDir> <outDir> <slug> [reportFile]");
const REF = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "reference");
const read = (f) => fs.readFileSync(f, "utf8");
const profile = JSON.parse(read(path.join(dir, "profile.json")));
const raw = JSON.parse(read(path.join(dir, "answer.json")));
const imgDir = path.join(dir, "images");
const photoCount = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter((f) => /^owner-\d+\.webp$/.test(f)).length : 0;

// the same checks as the build job, again, on what arrived
const C = check(raw, profile, photoCount);
if (C.logo) fail("the answer says the profile has a real logo; that prospect takes the agent build");
if (!C.ok) fail("fast checks failed in ship: " + C.errors.join("; "));
const A = C.answer;
const F = facts(profile);
const R = reviewList(profile);
const todos = [];

// ---------- text helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const sub = (s) => String(s).replace(/\{NAME\}/g, F.name).replace(/\{CITY\}/g, F.city || "").replace(/\{PLACE\}/g, F.place || "").replace(/\{PHONE\}/g, F.phoneDisplay);
const t = (s) => esc(sub(s)); // Claude's words: tokens filled from the profile, then escaped
const comment = (s) => `<!-- ${String(s).replace(/--/g, "- -")} -->`;
const todo = (s) => { todos.push(s); return comment(`TODO: ${s}`); };
const cssSafe = (s) => String(s).replace(/\*\//g, "* /");
const TEL = `tel:${F.phoneTel}`;
const PHONE = esc(F.phoneDisplay);
const NAME = esc(F.name);
const placeFull = F.city ? `${F.city}, ${F.stateName}` : "";
const where = esc(placeFull || sub(A.descriptor));
const SVG_PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>';
const iconSpan = (n) => `<span class="icon" aria-hidden="true">${icon(n)}</span>`;

// ---------- hours, always "to", never a dash ----------
const SHORT = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun" };
const groups = [];
for (const h of F.hours || []) {
  const g = groups[groups.length - 1];
  if (g && g.hours === h.hours) g.days.push(h.day); else groups.push({ days: [h.day], hours: h.hours });
}
const span = (g, long) => {
  const a = g.days[0], b = g.days[g.days.length - 1];
  return a === b ? (long ? a : SHORT[a]) : long ? `${a} to ${b}` : `${SHORT[a]} to ${SHORT[b]}`;
};
const hrs = (h) => (/^closed$/i.test(h) ? "closed" : /open 24 hours/i.test(h) ? "open 24 hours" : h);
const openDays = (F.hours || []).filter((h) => !/^closed$/i.test(h.hours));
const sameHours = openDays.length && openDays.every((h) => h.hours === openDays[0].hours);
const hourLines = F.all24 ? ["Open 24 hours a day", "7 days a week"] : groups.map((g) => `${span(g)} ${hrs(g.hours)}`);
let hoursStrip = "";
if (F.all24) hoursStrip = "Open 24 hours, 7 days a week";
else if (F.hours && sameHours && openDays.length === 7) hoursStrip = `Open ${hrs(openDays[0].hours)}, 7 days a week`;
else if (F.hours) hoursStrip = groups.map((g) => `${span(g)} ${hrs(g.hours)}`).join(" · ");
let status = "", contiguous = "";
if (F.all24) status = "Open 24/7";
else if (openDays.length === 7) status = "Open daily";
else if (openDays.length) {
  const idx = (F.hours || []).map((h, i) => (/^closed$/i.test(h.hours) ? -1 : i)).filter((i) => i >= 0);
  if (idx[idx.length - 1] - idx[0] === idx.length - 1) status = contiguous = `${SHORT[F.hours[idx[0]].day]} to ${SHORT[F.hours[idx[idx.length - 1]].day]}`;
}
// a long split week does not fit the top bar or the strip: say the days instead, as the agent does
if (hoursStrip.length > 44) hoursStrip = openDays.length === 7 ? "Open 7 days a week" : contiguous ? `Open ${contiguous}` : `Open ${openDays.length} days a week`;
const parseRange = (h) => {
  if (/open 24 hours/i.test(h)) return ["00:00", "23:59"];
  const m = String(h).match(/^(\d{1,2})(?::(\d\d))?\s*(AM|PM)\s+to\s+(\d{1,2})(?::(\d\d))?\s*(AM|PM)$/i);
  if (!m) return null;
  const hh = (x, mm, ap) => `${String((Number(x) % 12) + (/pm/i.test(ap) ? 12 : 0)).padStart(2, "0")}:${mm || "00"}`;
  return [hh(m[1], m[2], m[3]), hh(m[4], m[5], m[6])];
};
const times = (h) => { const m = String(h).match(/^(\d{1,2}(?::\d\d)?\s*[AP]M)\s+to\s+(\d{1,2}(?::\d\d)?\s*[AP]M)$/i); return m ? [m[1], m[2]] : null; };

// ---------- photos: real WebP, no EXIF or XMP, renumbered in page order ----------
function webpInfo(file) {
  const b = fs.readFileSync(file);
  if (b.length < 30 || b.length > 6e6 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  let w = 0, h = 0, meta = false;
  for (let o = 12; o + 8 <= b.length;) {
    const id = b.toString("latin1", o, o + 4), n = b.readUInt32LE(o + 4), d = o + 8;
    if (d + n > b.length) return null;
    if (id === "VP8X") { if (b[d] & 0x0c) meta = true; w = 1 + b.readUIntLE(d + 4, 3); h = 1 + b.readUIntLE(d + 7, 3); }
    else if (id === "VP8 " && !w) { w = b.readUInt16LE(d + 6) & 0x3fff; h = b.readUInt16LE(d + 8) & 0x3fff; }
    else if (id === "VP8L" && !w) { const v = b.readUInt32LE(d + 1); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1; }
    else if (id === "EXIF" || id === "XMP ") meta = true;
    o = d + n + (n & 1);
  }
  return w && h && !meta ? { w, h } : null;
}
const order = [];
const use = (n) => { if (n && !order.includes(n)) order.push(n); };
use(A.hero.photo); use(A.about.photo);
let tiles = A.work.tiles.filter((x) => x.photo !== A.hero.photo || A.work.tiles.length <= 3);
if (tiles.length < 2) tiles = [];
else tiles = tiles.slice(0, tiles.length >= 8 ? 8 : tiles.length >= 4 ? 4 : tiles.length);
for (const x of tiles) use(x.photo);
const img = {}; // claude number -> { file, w, h }
fs.mkdirSync(path.join(out, "images"), { recursive: true });
for (const [i, n] of order.entries()) {
  const src = path.join(imgDir, `owner-${n}.webp`);
  const info = fs.existsSync(src) && webpInfo(src);
  if (!info) fail(`photo ${n} is not a clean WebP file (missing, not WebP, or carries EXIF or XMP)`);
  fs.copyFileSync(src, path.join(out, "images", `owner-${i + 1}.webp`));
  img[n] = { file: `images/owner-${i + 1}.webp`, ...info };
}
const hasWork = tiles.length >= 2;
const picks = A.reviews.picks.map((n) => R.find((r) => r.n === n)).filter(Boolean);
const hasReviews = picks.length > 0;

// ---------- colour tokens from Claude's hex ----------
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) => "#" + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("").toUpperCase();
const lum = (c) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const rgb2hsl = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l * 100];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, s * 100, l * 100];
};
const hsl2rgb = ([hh, s, l]) => {
  s /= 100; l /= 100;
  const k = (n) => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
};
const WHITE = [255, 255, 255], GREY = hex2rgb("#EDEDED"), INK = hex2rgb("#121212");
const B = hex2rgb(A.colors[0]);
let [H, S, L] = rgb2hsl(B);
let accent = B;
while (contrast(accent, GREY) < 4.5 && L > 5) { L -= 1; accent = hsl2rgb([H, S, L]); } // 4.5:1 on the grey band, so more on white and paper
let dk = accent.map((x) => x * 0.75);
const tintC = accent.map((x) => x + (255 - x) * 0.91);
while (contrast(dk, tintC) < 4.5) dk = dk.map((x) => x * 0.95);
let lt, lL = 55;
do { lt = hsl2rgb([H, Math.max(S, 70), lL]); lL += 1; } while (contrast(lt, INK) < 6.8 && lL < 95);
const [, , bL] = rgb2hsl(B);
const sign = bL > L + 2 ? B : hsl2rgb([H, S, Math.min(L + 12, 70)]);
const ACC = rgb2hex(accent);
const tokens = {
  "--c-accent": ACC, "--c-accent-dk": rgb2hex(dk), "--c-accent-lt": rgb2hex(lt), "--c-accent-sign": rgb2hex(sign),
  "--c-accent-tint": rgb2hex(tintC), "--c-on-accent": "#FFFFFF", "--c-accent-ink": ACC,
  "--c-focus": `rgba(${accent.map(Math.round).join(",")},.55)`,
};
if (contrast(WHITE, accent) < 4.5 || contrast(lt, INK) < 4.5) fail("could not reach 4.5:1 for the accent colours");

// ---------- the page ----------
const nav = [["#services", "Services"], hasWork ? ["#work", "Photos"] : ["#about", "About"], ...(hasReviews ? [["#reviews", "Reviews"]] : []), ["#faq", "FAQ"], ["#contact", "Contact"]];
const navLinks = nav.map(([h, l]) => `      <a href="${h}">${l}</a>`).join("\n");
// 3, 5 or 7 cards, so with the dark call card the grid has no ragged row
const services = A.services.cards.slice(0, A.services.cards.length % 2 ? A.services.cards.length : A.services.cards.length - 1);
const titleTail = F.city ? ` in ${F.city}, ${F.state}` : "";
const showStreet = F.street && !A.address_is_home;
const hasMap = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(F.name)}&query_place_id=${encodeURIComponent(F.placeId)}`;
const reviewLink = `https://search.google.com/local/writereview?placeid=${encodeURIComponent(F.placeId)}`;
if (!F.placeId) fail("the Google profile has no place id, so the review funnel has no Google link");
if (A.address_is_home && F.street) todos.push("the Google street address looks like a home, so it is left off the page");

// JSON-LD, built as data
const ld = { "@context": "https://schema.org", "@type": A.schema_type, name: F.name, url: `${DEMO_ORIGIN}/${slug}/`, description: sub(A.hero.lede) };
if (order.length) ld.image = `${DEMO_ORIGIN}/${slug}/images/owner-1.webp`;
ld.telephone = `+1-${F.phoneDigits.slice(0, 3)}-${F.phoneDigits.slice(3, 6)}-${F.phoneDigits.slice(6)}`;
if (showStreet) ld.address = { "@type": "PostalAddress", streetAddress: F.street, addressLocality: F.city, addressRegion: F.state, postalCode: F.postalCode, addressCountry: "US" };
else if (F.city) ld.address = { "@type": "PostalAddress", addressLocality: F.city, addressRegion: F.state, addressCountry: "US" };
ld.hasMap = hasMap;
if (F.city) ld.areaServed = [`${F.city} ${F.state}`];
const spec = [];
for (const g of groups) {
  if (/^closed$/i.test(g.hours)) continue;
  const r = parseRange(g.hours);
  if (r) spec.push({ "@type": "OpeningHoursSpecification", dayOfWeek: g.days, opens: r[0], closes: r[1] });
}
if (spec.length) ld.openingHoursSpecification = spec;
const ldText = JSON.stringify(ld, null, 2).replace(/</g, "\\u003c");

const keywords = services.slice(0, 8).map((c) => `${sub(c.title).toLowerCase()}${F.city ? ` ${F.city} ${F.state}` : ""}`).join(", ");
const ogImage = order.length ? `<meta property="og:image" content="${DEMO_ORIGIN}/${slug}/images/owner-1.webp">`
  : todo("og:image left out. The Google profile has no real job photo; add a share image the client approves.");
const head = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${ACC}">
<title>${t(A.title_lead)}${esc(titleTail)} | ${NAME}</title>
<meta name="description" content="${t(A.meta_description)}">
<meta name="keywords" content="${esc(keywords)}">

<!-- TODO at launch: swap the demo URL for the client's domain. -->
<link rel="canonical" href="${DEMO_ORIGIN}/${slug}/">
<meta property="og:url" content="${DEMO_ORIGIN}/${slug}/">
<meta property="og:type" content="website">
<meta property="og:title" content="${NAME} | ${t(A.title_lead)}${esc(titleTail)}">
<meta property="og:description" content="${t(A.meta_description)}">
${ogImage}
<meta name="twitter:card" content="summary_large_image">

${todo("no logo on the Google profile, so no favicon or touch icon yet.")}
<link rel="preload" href="assets/fonts/baijamjuree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles/tokens.css">
<link rel="stylesheet" href="styles/styles.css">
${ld.address ? "" : todo("no street address, city or service area on the Google profile. Add address and areaServed once the client confirms them.") + "\n"}<script type="application/ld+json">
${ldText}
</script>
</head>
`;

const utilItems = [hoursStrip ? esc(hoursStrip) : "", showStreet ? esc(`${F.street}, ${F.city}, ${F.state}`) : "", PHONE].filter(Boolean);
const wordmark = (cls) => `<a class="logo${cls}" href="/" aria-label="${NAME}, home">
      <span class="logo-word"><b>${NAME}</b><i>${where}</i></span>${cls || !status ? "" : `\n      <span class="logo__place">${esc(status)}</span>`}
    </a>`;

const top = `
<body>
<a class="skip-link" href="#main">Skip to content</a>

<div class="utility">
  <div class="wrap">
    <p>${t(A.trade)} &middot; ${where}</p>
    <ul>
${utilItems.map((x) => `      <li>${x}</li>`).join("\n")}
    </ul>
  </div>
</div>

<header class="site-header">
  <div class="wrap">
    ${todo("no logo on the Google profile. Text wordmark until the client supplies one.")}
    ${wordmark("")}

    <nav class="nav" aria-label="Main">
${navLinks}
    </nav>

    <div class="header-cta">
      <a class="btn btn--accent" href="${TEL}">
        ${SVG_PHONE}
        ${PHONE}
      </a>
      <button class="nav-toggle" id="nav-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-nav">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
      </button>
    </div>
  </div>

  <div class="mobile-nav" id="mobile-nav" data-open="false">
    <nav class="wrap" aria-label="Mobile">
${navLinks.replace(/^      /gm, "      ")}
      <a class="btn btn--accent btn--block" href="${TEL}">Call ${PHONE}</a>
    </nav>
  </div>
</header>
`;

// forms
const locField = (id) => A.form.location ? `
        <label class="sr-only" for="${id}-location">${t(A.form.location)}</label>
        <input class="field" id="${id}-location" name="${t(A.form.location)}" type="text" placeholder="${t(A.form.location)}">` : "";
const shortKind = A.form.kind ? `${esc(A.form.kind.toLowerCase())} request` : "request";
const heroImg = A.hero.photo
  ? `<img class="hero__media" src="${img[A.hero.photo].file}" alt="${t(A.hero.alt)}" width="${img[A.hero.photo].w}" height="${img[A.hero.photo].h}" fetchpriority="high" decoding="async">`
  : todo("no real job photo on the Google profile, so the hero is a plain dark ground. Add a hero photo when the client supplies one.");
const second = hasWork
  ? `<a class="btn btn--onphoto" href="#work">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="m21 17-5-5-8 7"/></svg>
          See Our Work
        </a>`
  : `<a class="btn btn--onphoto" href="#services">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.4 2.4-2.6-.6-.6-2.6Z"/></svg>
          See Our Services
        </a>`;
const hero = `
<main id="main">
<span id="top"></span>

<section class="hero">
  ${heroImg}
  <span class="hero__scrim" aria-hidden="true"></span>

  <div class="wrap hero__grid">
    <div>
      <p class="eyebrow">${t(A.trade)} &middot; ${where}</p>
      <h1>${t(A.hero.before)}<br><em>${t(A.hero.em)}</em><br>${t(A.hero.after)}</h1>
      <p>
        ${t(A.hero.lede)}
      </p>

      <div class="hero__actions">
        <a class="btn btn--accent" href="${TEL}">
          ${SVG_PHONE}
          Call ${PHONE}
        </a>
        ${second}
      </div>

      <ul class="chips">
${A.hero.chips.map((c) => `        <li>${t(c)}</li>`).join("\n")}
      </ul>
    </div>

    <div class="form-card" id="request">
      <h2>${t(A.form.heading)}</h2>
      <form class="form js-lead-form" novalidate data-subject="${NAME} website: ${shortKind} from the homepage">
        <label class="hp" aria-hidden="true">Leave this field empty<input type="checkbox" name="botcheck" tabindex="-1" autocomplete="off"></label>
        <div class="form__row">
          <label class="sr-only" for="lead-name">Your name</label>
          <input class="field" id="lead-name" name="name" type="text" placeholder="Your Name" autocomplete="name" required>
          <label class="sr-only" for="lead-phone">Phone number</label>
          <input class="field" id="lead-phone" name="phone" type="tel" placeholder="Phone Number" autocomplete="tel" required>
        </div>${locField("lead")}
        <label class="sr-only" for="lead-service">What you need</label>
        <select class="field" id="lead-service" name="service">
          <option value="">What do you need...</option>
${A.form.services.map((s) => `          <option>${t(s)}</option>`).join("\n")}
        </select>
        <label class="sr-only" for="lead-message">Details</label>
        <textarea class="field" id="lead-message" name="message" rows="2" placeholder="${t(A.form.message)}"></textarea>
        <button class="btn btn--accent btn--block" type="submit">${t(A.form.submit)}</button>
        <p class="form__note">${t(A.form.note)} <a href="${TEL}">${PHONE}</a>.</p>
        <p class="form__status js-form-status" role="status" aria-live="polite"></p>
      </form>
    </div>
  </div>
</section>
`;

const hivis = `
<div class="hivis">
  <div class="wrap">
${hoursStrip ? `    <span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
      ${esc(hoursStrip).replace(/ · /g, " &middot; ")}
    </span>
` : `    ${todo("no opening hours on the Google profile, so the strip carries the phone only.")}\n`}    <span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>
      <a href="${TEL}">${PHONE}</a>
    </span>
  </div>
</div>
`;

// stats: from the hours and the services list only, never ratings, years or counts of jobs
const stats = [];
if (F.all24) stats.push(["24/7", "Open every day"]);
else if (F.hours && openDays.length) {
  stats.push([String(openDays.length), "Days open each week"]);
  const tt = openDays.map((h) => times(h.hours));
  if (tt.every((x) => x && x[0] === tt[0][0])) stats.push([tt[0][0], "We open"]);
  if (tt.every((x) => x && x[1] === tt[0][1])) stats.push([tt[0][1], "We close"]);
}
if (services.length >= 3 && stats.length) stats.push([String(services.length), "Kinds of work we list"]);
const statsHtml = stats.length >= 2
  ? `\n    <dl class="stats">\n${stats.map(([d, l]) => `      <div><dt>${esc(d)}</dt><dd>${esc(l)}</dd></div>`).join("\n")}\n    </dl>`
  : `\n    ${todo("stats row removed. The Google profile gives no real numbers to show (no years, jobs or counts).")}`;

const band = `
<section class="section section--grey">
  <div class="wrap">
    <div class="value-grid value-grid--4">
${A.values.map((v) => `      <div class="value-item">
        ${iconSpan(v.icon)}
        <h3>${t(v.title)}</h3>
        <p>${t(v.text)}</p>
      </div>`).join("\n")}
    </div>
${statsHtml}
  </div>
</section>

<section class="creds">
  <div class="wrap">
    <p>Call us for</p>
    <ul>
${A.creds.map((c) => `      <li>${t(c)}</li>`).join("\n")}
    </ul>
  </div>
</section>
`;

const gridCls = services.length === 5 ? "grid--3" : "grid--4";
const servicesHtml = `
<section class="section section--paper" id="services">
  <div class="wrap">
    <div class="head-split">
      <div class="section-head">
        <p class="eyebrow">What we do</p>
        <h2>${t(A.services.heading)}</h2>
        <div class="rule"></div>
      </div>
      <div class="head-aside">
        <p>${t(A.services.aside)}</p>${hoursStrip ? `\n        <p class="small muted">${esc(F.all24 ? "Open 24 hours a day, 7 days a week." : hoursStrip.replace(/ · /g, ", ") + ".")}</p>` : ""}
        <a class="btn btn--accent" href="${TEL}">Call ${PHONE}</a>
      </div>
    </div>

    <div class="grid ${gridCls}">
${services.map((c) => `      <article class="card">
        ${iconSpan(c.icon)}
        <h3>${t(c.title)}</h3>
        <p>${t(c.text)}</p>
      </article>`).join("\n")}
      <article class="card card--dark">
        ${iconSpan("phone")}
        <h3>${t(A.services.call_title)}</h3>
        <p>${t(A.services.call_text)}</p>
        <a class="btn btn--accent" href="${TEL}">${PHONE}</a>
      </article>
    </div>
  </div>
</section>
`;

const tileCls = tiles.length === 2 ? "grid--2" : tiles.length === 3 ? "grid--3" : "grid--4";
const workHtml = hasWork ? `
<section class="section" id="work">
  <div class="wrap">
    <div class="head-split">
      <div class="section-head">
        <p class="eyebrow">The work</p>
        <h2>${t(A.work.heading)}</h2>
        <div class="rule"></div>
      </div>
      <div class="head-aside">
        <p>${t(A.work.aside)}</p>
        <a class="btn btn--outline" href="#request">${t(A.form.submit)}</a>
      </div>
    </div>

    <div class="grid ${tileCls}">
${tiles.map((x) => `      <figure class="tile">
        <span class="badge">${t(x.badge)}</span>
        <img src="${img[x.photo].file}" alt="${t(x.alt)}" loading="lazy" decoding="async" width="${img[x.photo].w}" height="${img[x.photo].h}">
        <figcaption><strong>${t(x.title)}</strong><span>${t(x.detail)}</span></figcaption>
      </figure>`).join("\n")}
    </div>
  </div>
</section>
` : `\n${todo("photos section removed. The Google profile has fewer than 2 real job photos. Add a gallery when the client supplies more.")}\n`;

// backgrounds keep alternating when the photos section is gone
const aboutBg = hasWork ? "section section--paper" : "section";
const reviewsBg = hasWork ? "section" : "section section--paper";
const aboutMedia = A.about.photo ? `

    <div class="split__media">
      <figure class="shot">
        <img src="${img[A.about.photo].file}" alt="${t(A.about.alt)}" width="${img[A.about.photo].w}" height="${img[A.about.photo].h}" loading="lazy" decoding="async">
        <figcaption>${t(A.about.caption || "From our Google Business Profile.")}</figcaption>
      </figure>
    </div>` : "";
const aboutHtml = `
<section class="${aboutBg}" id="about">
  <div class="wrap split">
    <div>
      <p class="eyebrow">About</p>
      <h2 class="h-section">${t(A.about.heading)}</h2>
      <div class="rule"></div>${F.description ? "" : `\n      ${todo("no owner description on the Google profile. Add the owner's own words when supplied.")}`}
${A.about.paragraphs.map((p, i) => `      <p${i ? "" : ' class="mt-5"'}>
        ${t(p)}
      </p>`).join("\n")}

      <div class="feature-grid">
${A.about.features.map((f) => `        <div class="feature"><strong>${t(f.title)}</strong><p>${t(f.text)}</p></div>`).join("\n")}
      </div>
    </div>${aboutMedia}
  </div>
</section>
`;

const stars = (n) => "&#9733;".repeat(Math.max(1, Math.min(5, n)));
const reviewText = (s) => esc(s.replace(/\s*\n+\s*/g, " "));
const reviewsHtml = hasReviews ? `
<section class="${reviewsBg}" id="reviews">
  <div class="wrap">
    <div class="head-split">
      <div class="section-head">
        <p class="eyebrow">Reviews</p>
        <h2>What customers said afterwards</h2>
        <div class="rule"></div>
      </div>
      <div class="head-aside">
        <p>Every word below was written by a customer on Google, exactly as they wrote it.</p>
        <a class="btn btn--accent" href="#feedback">Rate your experience</a>
      </div>
    </div>

    <div class="reviews-layout mt-8">
      <div class="score-panel">
${F.tags.length ? `        <div class="topics">
          <p>What customers mention</p>
          <ul>
${F.tags.slice(0, 6).map((x) => `            <li>${esc(x.charAt(0).toUpperCase() + x.slice(1))}</li>`).join("\n")}
          </ul>
        </div>` : `        <p class="count"><strong class="strong-ink">Customer reviews</strong> from Google</p>`}
        <a class="panel-cta" href="${esc(hasMap)}" target="_blank" rel="noopener">
          Read the reviews on Google
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>
        </a>
      </div>

      <div class="review-grid">
${picks.map((r) => `        <blockquote class="review">
          <p class="stars" aria-hidden="true">${stars(r.stars)}</p>
          <p>&ldquo;${reviewText(r.text)}&rdquo;</p>
          <footer>${esc(r.first)} &middot; Google review</footer>
        </blockquote>`).join("\n")}
      </div>
    </div>
  </div>
</section>
` : `\n${todo("reviews section removed. No review on the Google profile could be shown word for word. The rating funnel below stays.")}\n`;

// the review funnel: Joe's markup, only the name, the sentence, the Google link and the reasons change
const reasons = [...A.feedback.reasons.filter((x) => !/^something else$/i.test(x)), "Something else"];
const funnel = (h) => `    <div class="rate js-rate">
      <div class="rate__stars" role="group" aria-label="Rate ${NAME} from 1 to 5 stars">
${[1, 2, 3, 4, 5].map((n) => `        <button type="button" class="rate__star" data-rating="${n}" aria-label="${n} star${n > 1 ? "s" : ""}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/></svg></button>`).join("\n")}
      </div>
      <p class="rate__hint" aria-live="polite">Tap to rate</p>

      <div class="rate__panel" data-panel="good" hidden>
        <${h}>Thank you! Would you share that on Google?</${h}>
        <p>${t(A.feedback.ask)}</p>
        <label class="sr-only" for="rate-text">Your review</label>
        <textarea class="field" id="rate-text" rows="3" placeholder="Write a few words here and we will copy them for you (optional)"></textarea>
        <a class="btn btn--accent btn--block js-rate-google" href="${esc(reviewLink)}" target="_blank" rel="noopener">Copy &amp; post on Google<span class="sr-only"> (opens in a new tab)</span></a>
        <p class="rate__note js-rate-note" role="status" aria-live="polite"></p>
      </div>

      <div class="rate__panel" data-panel="bad" hidden>
        <${h}>We are sorry. What happened?</${h}>
        <p>This goes to the owner privately, not to Google.</p>
        <form class="form js-lead-form" novalidate data-subject="Private feedback from your review page" data-success="Thank you for telling us. If you would rather talk, call ">
          <input type="hidden" name="rating" class="js-rate-value" value="">
          <label class="hp" aria-hidden="true">Leave this field empty<input type="checkbox" name="botcheck" tabindex="-1" autocomplete="off"></label>
          <fieldset class="rate__issues">
            <legend>What went wrong? Tap any that apply.</legend>
${reasons.map((x) => `            <label class="rate__chip"><input type="checkbox" name="${t(x)}" value="yes"> ${t(x)}</label>`).join("\n")}
          </fieldset>
          <label class="sr-only" for="fb-msg">What could we have done better?</label>
          <textarea class="field" id="fb-msg" name="message" rows="3" placeholder="What could we have done better?"></textarea>
          <div class="form__row">
            <label class="sr-only" for="fb-name">Your name</label>
            <input class="field" id="fb-name" name="name" type="text" placeholder="Your Name" autocomplete="name" required>
            <label class="sr-only" for="fb-phone">Phone number</label>
            <input class="field" id="fb-phone" name="phone" type="tel" placeholder="Phone Number" autocomplete="tel" required>
          </div>
          <button class="btn btn--accent btn--block" type="submit">Send to the owner</button>
          <p class="form__status js-form-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </div>`;
const feedbackHtml = `
<section class="section section--grey" id="feedback">
  <div class="wrap">
    <div class="section-head section-head--center">
      <p class="eyebrow eyebrow--center">Used us before?</p>
      <h2>How did we do?</h2>
      <div class="rule rule--center"></div>
      <p>Tap a star to rate your experience.</p>
    </div>

${funnel("h3")}
  </div>
</section>
`;

// FAQ: hours and place come from the profile; the rest is Claude's
const longLines = F.all24 ? [] : groups.map((g) => `${span(g, true)} ${hrs(g.hours)}`);
const faqs = [];
if (F.all24) {
  faqs.push(/24\/7|tow|roadside|lock|plumb|emergency/i.test(`${A.trade} ${F.category}`)
    ? ["Are you really open 24 hours?", `Yes. ${F.name} is open 24 hours a day, 7 days a week. Call ${F.phoneDisplay}.`]
    : ["Are you open 24 hours?", `Our Google profile lists us as open 24 hours, 7 days a week. Call ${F.phoneDisplay}.`]);
} else if (F.hours) faqs.push(["What are your hours?", `${longLines.map((l) => l.charAt(0).toUpperCase() + l.slice(1)).join(". ")}. Call ${F.phoneDisplay}.`]);
if (showStreet) faqs.push(["Where are you located?", `${F.street}, ${F.city}, ${F.state} ${F.postalCode}.`.replace(/ \./, ".")]);
else if (F.city) faqs.push(["What areas do you cover?", `${F.city}, ${F.state} and nearby communities. Call ${F.phoneDisplay} to check your address.`]);
const faqHtml = `
<section class="section section--paper" id="faq">
  <div class="wrap faq-layout">
    <div>
      <p class="eyebrow">FAQ</p>
      <h2 class="h-section">Questions we get asked</h2>
      <div class="rule"></div>
      <p class="mt-5">Anything not answered here, call us and ask.${F.all24 ? " Day or night." : ""}</p>
      <a class="btn btn--ink mt-5" href="${TEL}">${PHONE}</a>
    </div>
    <div class="faq-list">
${faqs.map(([q, a]) => `      <details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n")}
${A.faq.map((f) => `      <details class="faq"><summary>${t(f.q)}</summary><p>${t(f.a)}</p></details>`).join("\n")}${!showStreet && !F.city ? `\n      ${todo('no service area on the Google profile, so no "what areas do you cover" answer. Add one when the client confirms it.')}` : ""}
    </div>
  </div>
</section>
`;

const rows = [`        <div class="contact-row"><dt>Phone</dt><dd><a class="phone" href="${TEL}">${PHONE}</a></dd></div>`];
if (showStreet) rows.push(`        <div class="contact-row"><dt>Address</dt><dd>${esc(F.street)}<br>${esc(`${F.city}, ${F.state} ${F.postalCode}`.trim())}</dd></div>`);
if (F.hours) rows.push(`        <div class="contact-row"><dt>Hours</dt><dd>${hourLines.map(esc).join("<br>")}</dd></div>`);
if (!showStreet && F.city) rows.push(`        <div class="contact-row"><dt>We cover</dt><dd>${esc(`${F.city}, ${F.state} and nearby communities`)}</dd></div>`);
rows.push("        " + todo(showStreet ? "no email on the Google profile. Add a row if the client supplies one."
  : F.city ? "no email or street address on the Google profile. Add rows if the client supplies them."
    : "no email, street address or service area on the Google profile. Add rows if the client supplies them."));
const contactHtml = `
<section class="section" id="contact">
  <div class="wrap split split--top">
    <div>
      <p class="eyebrow">Contact</p>
      <h2 class="h-section">${t(A.contact.heading)}</h2>
      <div class="rule"></div>
      <p class="mt-5">${t(A.contact.text)}</p>

      <dl class="contact-list">
${rows.join("\n")}
      </dl>
    </div>

    <div class="form-card">
      <h3>Request a callback</h3>
      <p>${t(A.contact.card_text)}</p>
      <form class="form js-lead-form" novalidate data-subject="${NAME} website: callback request">
        <label class="hp" aria-hidden="true">Leave this field empty<input type="checkbox" name="botcheck" tabindex="-1" autocomplete="off"></label>
        <div class="form__row">
          <label class="sr-only" for="c-name">Your name</label>
          <input class="field" id="c-name" name="name" type="text" placeholder="Your Name" autocomplete="name" required>
          <label class="sr-only" for="c-phone">Phone number</label>
          <input class="field" id="c-phone" name="phone" type="tel" placeholder="Phone Number" autocomplete="tel" required>
        </div>${locField("c")}
        <label class="sr-only" for="c-message">What you need</label>
        <textarea class="field" id="c-message" name="message" rows="4" placeholder="${t(A.contact.message)}"></textarea>
        <button class="btn btn--accent btn--block" type="submit">Request a callback</button>
        <p class="form__status js-form-status" role="status" aria-live="polite"></p>
      </form>
    </div>
  </div>
</section>
</main>
`;

const company = [...(hasWork ? [["#work", "Photos"]] : []), ["#about", "About"], ...(hasReviews ? [["#reviews", "Reviews"]] : []), ["#faq", "FAQ"], ["#contact", "Contact"]];
const lastCol = F.hours
  ? `      <h3 class="footer-h">${F.all24 ? "Open 24/7" : "Hours"}</h3>
      <p>${(F.all24 ? ["24 hours a day", "7 days a week"] : hourLines).map(esc).join("<br>")}</p>`
  : `      <h3 class="footer-h">Call us</h3>
      <p><a href="${TEL}">${PHONE}</a></p>`;
const footer = `
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      ${wordmark(" logo--light")}
      <p class="mt-5">${t(A.footer)}</p>
      <a class="footer-phone" href="${TEL}">${PHONE}</a>
    </div>
    <div>
      <h3 class="footer-h">Services</h3>
      <ul class="footer-list">
${services.map((c) => `        <li><a href="#services">${t(c.title)}</a></li>`).join("\n")}
      </ul>
    </div>
    <div>
      <h3 class="footer-h">Company</h3>
      <ul class="footer-list">
${company.map(([h, l]) => `        <li><a href="${h}">${l}</a></li>`).join("\n")}
      </ul>
    </div>
    <div>
${lastCol}${showStreet ? `\n      <p class="mt-3">${esc(`${F.street}, ${F.city}, ${F.state}`)}</p>` : F.city ? `\n      <p class="mt-3">${esc(`${F.city}, ${F.stateName} and nearby`)}</p>` : ""}
    </div>
  </div>
  <div class="wrap footer-bottom">
    <p>&copy; <span id="year"></span> ${NAME}. All rights reserved.</p>
    <p>${t(A.trade)} &middot; ${where}</p>
  </div>
</footer>

<div class="mobile-bar">
  <a class="call" href="${TEL}">Call now</a>
  <a class="msg" href="#request">${t(A.form.submit)}</a>
</div>

<script src="scripts/app.js"></script>
</body>
</html>
`;

const index = head + top + hero + hivis + band + servicesHtml + workHtml + aboutHtml + reviewsHtml + feedbackHtml + faqHtml + contactHtml + footer;

// ---------- review page: Joe's file, his facts swapped for this client's ----------
let rv = read(path.join(REF, "review/index.html"));
const swap = (from, to) => { if (!rv.includes(from)) fail(`review page template changed: "${from.slice(0, 50)}" not found`); rv = rv.split(from).join(to); };
swap('<meta name="theme-color" content="#C8102E">', `<meta name="theme-color" content="${ACC}">`);
swap("<title>How did we do? | Joe Towing &amp; Recovery</title>", `<title>How did we do? | ${NAME}</title>`);
swap('<link rel="icon" href="/assets/favicon.png" sizes="64x64">\n<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">', comment("TODO: no logo on the Google profile, so no favicon or touch icon yet."));
swap("<!-- The page Joe texts to customers after a job. noindex, and never linked from the nav or footer. -->", "<!-- The page the owner texts to customers after a job. noindex, and never linked from the nav or footer. -->");
swap(`    <a class="logo" href="/" aria-label="Joe Towing &amp; Recovery, home">
      <img class="logo-badge" src="/assets/logo-mark.webp" alt="" width="512" height="512" decoding="async">
      <span class="logo-word"><b>Joe Towing &amp; Recovery</b><i>Louisville, Kentucky</i></span>
    </a>`, `    ${comment("TODO: no logo on the Google profile. Text wordmark until the client supplies one.")}
    <a class="logo" href="/" aria-label="${NAME}, home">
      <span class="logo-word"><b>${NAME}</b><i>${where}</i></span>
    </a>`);
swap("tel:+15027026706", TEL);
swap("(502) 702-6706", PHONE);
const start = rv.indexOf('    <div class="rate js-rate">'), end = rv.indexOf('    <p class="review-note">');
if (start < 0 || end < 0) fail("review page template changed: funnel not found");
rv = rv.slice(0, start) + funnel("h2") + "\n    </div>\n" + rv.slice(end);
if (/joe|louisville|ChIJV0HPz7PLiYQRnPdVJg/i.test(rv)) fail("review page still carries Joe's build");

// ---------- tokens, styles, script, fonts ----------
let tk = read(path.join(REF, "styles/tokens.css"));
tk = tk.replace(/\/\* =+[\s\S]*?=+ \*\//, `/* ==========================================================================
   ${cssSafe(F.name)}${F.city ? `, ${cssSafe(F.city)} ${F.state}` : ""}
   Design tokens. Nothing in styles.css may hardcode a colour, size or space.

   TODO: no logo or sign on the Google profile. ${ACC} is picked from the
   owner's photos or the trade; resample from the logo once the client has one.
   --c-accent is ${contrast(WHITE, accent).toFixed(1)}:1 on white, so it carries type and buttons;
   --c-accent-lt is ${contrast(lt, INK).toFixed(1)}:1 on ink. --c-accent-sign is only ever a fill.
   ========================================================================== */`);
for (const [k, v] of Object.entries(tokens)) {
  const re = new RegExp(`(${k}:\\s*)[^;]+;`);
  if (!re.test(tk)) fail(`tokens.css has no ${k}`);
  tk = tk.replace(re, `$1${v};`);
}
let css = read(path.join(REF, "styles/styles.css"));
const cssSwap = (from, to) => { if (!css.includes(from)) fail(`styles.css changed: "${from.slice(0, 40)}" not found`); css = css.replace(from, to); };
cssSwap("   Joe Towing & Recovery. Hand written CSS, no framework, no build step.", `   ${cssSafe(F.name)}. Hand written CSS, no framework, no build step.`);
cssSwap("/* Joe's logo is white lettering drawn for a black ground, so the header is\n   ink and the logo shows exactly as designed. The hero below is dark too. */",
  "/* No logo on the profile yet: a white text wordmark on an ink header.\n   The hero below is dark too. */");
let js = read(path.join(REF, "scripts/app.js"));
const jsSwap = (from, to) => { if (!js.includes(from)) fail(`app.js changed: "${from.slice(0, 40)}" not found`); js = js.replace(from, to); };
const shortName = /^the\s/i.test(F.name) ? F.name : `the ${F.name}`;
jsSwap("/* Joe Towing & Recovery, page behaviour.", `/* ${cssSafe(F.name)}, page behaviour.`);
jsSwap("var PHONE_DISPLAY = '(502) 702-6706';", `var PHONE_DISPLAY = ${JSON.stringify(F.phoneDisplay)};`);
jsSwap("var PHONE_TEL = 'tel:+15027026706';", `var PHONE_TEL = ${JSON.stringify(TEL)};`);
jsSwap("'New tow request from the Joe Towing & Recovery website'", JSON.stringify(`New request from ${shortName} website`));
jsSwap("from_name: 'Joe Towing & Recovery website'", `from_name: ${JSON.stringify(`${F.name} website`)}`);

fs.mkdirSync(path.join(out, "review"), { recursive: true });
fs.mkdirSync(path.join(out, "styles"), { recursive: true });
fs.mkdirSync(path.join(out, "scripts"), { recursive: true });
fs.mkdirSync(path.join(out, "assets", "fonts"), { recursive: true });
fs.writeFileSync(path.join(out, "index.html"), index);
fs.writeFileSync(path.join(out, "review", "index.html"), rv);
fs.writeFileSync(path.join(out, "styles", "tokens.css"), tk);
fs.writeFileSync(path.join(out, "styles", "styles.css"), css);
fs.writeFileSync(path.join(out, "scripts", "app.js"), js);
for (const f of ["baijamjuree.woff2", "inter-var.woff2"]) fs.copyFileSync(path.join(REF, "assets", "fonts", f), path.join(out, "assets", "fonts", f));

const summary = `fill ok: ${order.length} photos, ${hasWork ? tiles.length + " tiles" : "no photo grid"}, ${picks.length} reviews, ${services.length} services, accent ${ACC}`;
if (reportFile) fs.appendFileSync(reportFile, `\n## Fill (ship job)\n${summary}\nTODOs left on the page:\n${todos.map((x) => `- ${x}`).join("\n")}\n`);
console.log(summary);
