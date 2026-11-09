// Fast build, ship job: builds the demo from the v2 template (template/), the facts in profile.json and Claude's checked
// words. Usage: node fill.mjs <fastDir> <outDir> <slug> [reportFile]
//   fastDir holds answer.json, profile.json, images/owner-N.webp and, when there is one, logo.webp + logo.json and the
//   AI pictures in ai/ (data from the build job: untrusted, checked again here).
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
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TPL = path.join(ROOT, "template");
const read = (f) => fs.readFileSync(f, "utf8");
const profile = JSON.parse(read(path.join(dir, "profile.json")));
const raw = JSON.parse(read(path.join(dir, "answer.json")));
const imgDir = path.join(dir, "images");
const photoCount = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter((f) => /^owner-\d+\.webp$/.test(f)).length : 0;

// the same checks as the build job, again, on what arrived
const C = check(raw, profile, photoCount);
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
const SVG = (inner, sw = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const PHONE_SVG = SVG('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/>');
const ARROW_SVG = SVG('<path d="M5 12h14M13 6l6 6-6 6"/>');
const STARS = "&#9733;&#9733;&#9733;&#9733;&#9733;";
// rows of at most m cells, fuller rows first (5 is 3 + 2, 7 is 4 + 3), so no grid ever leaves a cell alone or a gap at
// the end of a row. Each cell gets its span of the 12 column desktop grid (styles.css, .g12)
const spans = (n, m) => {
  const r = Math.ceil(n / m), base = Math.floor(n / r), extra = n % r;
  return Array.from({ length: r }, (_, i) => base + (i < extra ? 1 : 0)).flatMap((k) => Array(k).fill(` s${12 / k}`));
};
const perRow = (n) => (n === 4 || n >= 7 ? 4 : 3);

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
const hourLines = F.all24 ? ["Open 24 hours a day", "7 days a week"] : groups.map((g) => `${span(g)} ${hrs(g.hours)}`);
let status = "";
if (F.all24) status = "Open 24/7";
else if (openDays.length === 7) status = "Open 7 days";
else if (openDays.length) {
  const idx = (F.hours || []).map((h, i) => (/^closed$/i.test(h.hours) ? -1 : i)).filter((i) => i >= 0);
  status = idx[idx.length - 1] - idx[0] === idx.length - 1 ? `Open ${SHORT[F.hours[idx[0]].day]} to ${SHORT[F.hours[idx[idx.length - 1]].day]}` : `Open ${openDays.length} days a week`;
}
const parseRange = (h) => {
  if (/open 24 hours/i.test(h)) return ["00:00", "23:59"];
  const m = String(h).match(/^(\d{1,2})(?::(\d\d))?\s*(AM|PM)\s+to\s+(\d{1,2})(?::(\d\d))?\s*(AM|PM)$/i);
  if (!m) return null;
  const hh = (x, mm, ap) => `${String((Number(x) % 12) + (/pm/i.test(ap) ? 12 : 0)).padStart(2, "0")}:${mm || "00"}`;
  return [hh(m[1], m[2], m[3]), hh(m[4], m[5], m[6])];
};

// ---------- images: real WebP, no EXIF or XMP ----------
function webpInfo(file) {
  if (!fs.existsSync(file)) return null;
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
fs.mkdirSync(path.join(out, "images"), { recursive: true });
const order = [];
const use = (n) => { if (n && !order.includes(n)) order.push(n); };
// the hero is never a collage: under the scrim its two halves and its BEFORE and AFTER labels show as clutter. A wide
// real photo nothing else uses stands in, else an about photo (which then leaves the about section), else the plain hero
const collage = new Set(A.collages || []);
if (collage.has(A.hero.photo)) {
  const off = new Set([...A.skip_photos, ...(A.crooked || []), ...collage, A.logo_photo]);
  const used = new Set([A.about.photo, A.about.photo2, ...A.services.items.map((it) => it.photo), ...A.work.tiles.map((x) => x.photo)]);
  const wide = [];
  for (let n = 1; n <= photoCount; n++) { const i = !off.has(n) && webpInfo(path.join(imgDir, `owner-${n}.webp`)); if (i && i.w >= i.h) wide.push(n); }
  const n = wide.find((x) => !used.has(x)) || wide.find((x) => x === A.about.photo || x === A.about.photo2) || 0;
  A.hero.photo = n;
  A.hero.alt = "";
  if (n && n === A.about.photo) { [A.about.photo, A.about.alt, A.about.photo2, A.about.alt2] = [A.about.photo2, A.about.alt2, 0, ""]; }
  else if (n && n === A.about.photo2) { A.about.photo2 = 0; A.about.alt2 = ""; }
}
// the about section never repeats the hero photo
if (A.hero.photo && A.about.photo2 === A.hero.photo) { A.about.photo2 = 0; A.about.alt2 = ""; }
if (A.hero.photo && A.about.photo === A.hero.photo) { [A.about.photo, A.about.alt, A.about.photo2, A.about.alt2] = [A.about.photo2, A.about.alt2, 0, ""]; }
use(A.hero.photo);
// the gallery leaves out the hero photo (unless there are few) and, while 4 or more others are left, the photos the
// service cards right above it already show
// a service shows a picture only when every service has one (its own real photo, or an AI picture from ship); else they
// are all icon cards and their photos are free for the gallery
const svcSeen = new Set();
const svcOwn = A.services.items.map((it) => { const own = !!it.photo && !svcSeen.has(it.photo); if (it.photo) svcSeen.add(it.photo); return own; });
const svcShowsPhotos = A.services.items.every((it, i) => svcOwn[i] || webpInfo(path.join(dir, "ai", `svc-${i + 1}.webp`)));
const svcPhotos = new Set(svcShowsPhotos ? A.services.items.filter((it, i) => svcOwn[i]).map((it) => it.photo) : []);
let tiles = A.work.tiles.filter((x) => x.photo !== A.hero.photo || A.work.tiles.length <= 3);
if (tiles.filter((x) => !svcPhotos.has(x.photo)).length >= 4) tiles = tiles.filter((x) => !svcPhotos.has(x.photo));
const hasWork = tiles.length >= 2;
const shownTiles = hasWork ? tiles.slice(0, 8) : [];
use(A.about.photo); use(A.about.photo2);
A.services.items.forEach((it, i) => { if (svcShowsPhotos && svcOwn[i]) use(it.photo); });
for (const x of shownTiles) use(x.photo);
const img = {}; // claude number -> { file, w, h }
for (const [i, n] of order.entries()) {
  const info = webpInfo(path.join(imgDir, `owner-${n}.webp`));
  if (!info) fail(`photo ${n} is not a clean WebP file (missing, not WebP, or carries EXIF or XMP)`);
  fs.copyFileSync(path.join(imgDir, `owner-${n}.webp`), path.join(out, "images", `owner-${i + 1}.webp`));
  img[n] = { file: `images/owner-${i + 1}.webp`, ...info };
}
// a before and after collage is shown whole in its box, never cropped through its halves or its BEFORE and AFTER labels
for (const x of A.work.tiles) if (x.before_after) collage.add(x.photo);
const fit = (n) => (collage.has(n) ? ' class="is-collage"' : "");
const extra = (name) => { // logo and AI pictures, when the build made them
  const info = webpInfo(path.join(dir, name));
  if (!info) return null;
  const file = `images/${path.basename(name)}`;
  fs.copyFileSync(path.join(dir, name), path.join(out, file));
  return { file, ...info };
};
// the profile's own logo, else the lettered logo ship drew (aiart.mjs), else the name in type
const realLogo = A.logo_photo ? extra("logo.webp") : null;
const artLogo = realLogo ? null : extra("ai/logo.webp");
const logo = realLogo || artLogo;
// when Cloudflare refused or misspelt every lettered try, the drawn picture alone sits beside the name in chrome type
const mark = logo ? null : extra("ai/mark.webp");
const logoMeta = realLogo && fs.existsSync(path.join(dir, "logo.json")) ? JSON.parse(read(path.join(dir, "logo.json"))) : artLogo ? { header: "ink", art: true } : {};
const aiHero = A.hero.photo ? null : extra("ai/hero.webp");
const lightHeader = !!logo && logoMeta.header === "white";
const picks = A.reviews.picks.map((n) => R.find((r) => r.n === n)).filter(Boolean);
const hasReviews = picks.length > 0;
const proof = A.hero.proof_review ? R.find((r) => r.n === A.hero.proof_review) : null;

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
const WHITE = [255, 255, 255], PAPER = hex2rgb("#F4F5F7"), INK = hex2rgb("#0F1318");
const B = hex2rgb(A.colors[0]);
const [H, S, L] = rgb2hsl(B);
// accent-ink: the brand colour darkened until it reads as text on white and paper at 4.5:1 or better
let ink = B;
for (let iL = L; (contrast(ink, PAPER) < 4.5 || contrast(ink, WHITE) < 4.6) && iL > 5;) { iL -= 1; ink = hsl2rgb([H, S, iL]); }
// a bright brand colour (gold, yellow, orange, lime) keeps its own shade with ink text on it, instead of turning muddy
// under white text; any other colour is the darkened one, with white text
const bright = contrast(B, WHITE) < 3 && contrast(B, INK) >= 5.5;
const accent = bright ? B : ink;
const onAccent = bright ? INK : WHITE;
let dk = accent.map((x) => x * (bright ? 0.9 : 0.8)); // button hover, under the same text colour
while (bright && contrast(dk, INK) < 4.5) dk = dk.map((x) => x + (255 - x) * 0.1);
const tintC = accent.map((x) => x + (255 - x) * 0.9);
let lt, lL = 55;
do { lt = hsl2rgb([H, Math.max(S, 65), lL]); lL += 1; } while (contrast(lt, INK) < 7 && lL < 95);
if (contrast(onAccent, accent) < 4.5 || contrast(onAccent, dk) < 4.5 || contrast(ink, WHITE) < 4.5 || contrast(lt, INK) < 4.5) fail("could not reach 4.5:1 for the accent colours");
const ACC = rgb2hex(accent);
const rgba = (c, a) => `rgba(${c.map(Math.round).join(",")},${a})`;
const tokens = {
  "--c-accent": ACC, "--c-accent-dk": rgb2hex(dk), "--c-accent-lt": rgb2hex(lt), "--c-accent-tint": rgb2hex(tintC),
  "--c-accent-ink": rgb2hex(ink), "--c-on-accent": rgb2hex(onAccent), "--c-focus": rgba(accent, ".45"), "--c-photo-wash": rgba(accent, ".12"),
  "--emblem-filter": bright ? "brightness(0)" : "none", // the white AI emblem turns dark on a bright badge
  "--hero-plain": `radial-gradient(120% 90% at 85% 10%, ${rgba(accent, ".55")} 0%, ${rgba(accent, "0")} 60%), linear-gradient(135deg, #0F1318 0%, #1A2027 100%)`,
};

// ---------- facts used in several places ----------
const showStreet = F.street && !A.address_is_home;
if (A.address_is_home && F.street) todos.push("the Google street address looks like a home, so it is left off the page");
const hasMap = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(F.name)}&query_place_id=${encodeURIComponent(F.placeId)}`;
const reviewLink = `https://search.google.com/local/writereview?placeid=${encodeURIComponent(F.placeId)}`;
if (!F.placeId) fail("the Google profile has no place id, so the review funnel has no Google link");
const titleTail = F.city ? ` in ${F.city}, ${F.state}` : "";
const services = A.services.items;

// JSON-LD, built as data
const ld = { "@context": "https://schema.org", "@type": A.schema_type, name: F.fullName, url: `${DEMO_ORIGIN}/${slug}/`, description: sub(A.hero.sub) };
if (A.hero.photo) ld.image = `${DEMO_ORIGIN}/${slug}/images/owner-1.webp`;
if (logo) ld.logo = `${DEMO_ORIGIN}/${slug}/${logo.file}`;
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

// ---------- pieces ----------
const brandText = `<span class="brand__text"><span class="brand__name">${NAME}</span><span class="brand__sub">${t(A.trade)}${placeFull ? ` &middot; ${esc(F.city)}` : ""}</span></span>`;
// a wide logo carries the name itself; a square or round one is too small in a header to read, so the name goes beside it.
// The drawn logo always carries the name
const logoMark = !!logo && !logoMeta.art && logo.w / logo.h < 1.8;
const logoCls = logoMeta.boxed ? " is-boxed" : logoMeta.art ? " is-art" : "";
const brand = () => {
  if (logo) return `<a class="brand" href="./" aria-label="${NAME}, home"><img class="brand__logo${logoCls}" src="${logo.file}" alt="${logoMark ? "" : NAME}" width="${logo.w}" height="${logo.h}" decoding="async">${logoMark ? brandText : ""}</a>`;
  if (mark) return `<a class="brand brand--mark" href="./" aria-label="${NAME}, home"><img class="brand__mark" src="${mark.file}" alt="" width="${mark.w}" height="${mark.h}" decoding="async">${brandText}</a>`;
  // without a logo the name in type is the wordmark (never an initials box, which reads as no logo at all)
  return `<a class="brand" href="./" aria-label="${NAME}, home">${brandText}</a>`;
};
const nav = [["#services", "Services"], ...(hasWork ? [["#work", "Our work"]] : [["#about", "About"]]), ...(hasReviews ? [["#reviews", "Reviews"]] : []), ["#faq", "FAQ"], ["#contact", "Contact"]];
const navLinks = nav.map(([h, l]) => `<a href="${h}">${l}</a>`).join("\n      ");
const field = (id, label, name, attrs = "", type = "text") =>
  `<div><label class="field-label" for="${id}">${label}</label><input class="field" id="${id}" name="${name}" type="${type}" ${attrs}></div>`;
const consent = (id) => `<label class="consent" for="${id}"><input type="checkbox" id="${id}" name="consent" value="yes"><span>I agree to receive text messages from ${NAME} about my request. Msg &amp; data rates may apply. Reply STOP to opt out.</span></label>`;
const quoteForm = (prefix, msgPlaceholder, submit) => `<form class="form js-lead-form" novalidate data-kind="quote">
        ${field(`${prefix}-name`, "Full name *", "name", 'autocomplete="name" placeholder="John Smith" required')}
        ${field(`${prefix}-phone`, "Phone *", "phone", 'autocomplete="tel" placeholder="(555) 555-1234" required', "tel")}
        ${A.form.where_label ? field(`${prefix}-where`, t(A.form.where_label), "where", 'autocomplete="street-address"') : ""}
        <div><label class="field-label" for="${prefix}-message">${t(A.form.message_label)}</label><textarea class="field" id="${prefix}-message" name="message" rows="3" placeholder="${t(msgPlaceholder)}"></textarea></div>
        ${consent(`${prefix}-consent`)}
        <button class="btn ${prefix === "lead" ? "btn--light" : "btn--accent"} btn--block" type="submit">${t(submit)}</button>
        <p class="form__note">Prefer to talk? Call <a href="${TEL}">${PHONE}</a></p>
        <p class="form__status js-form-status" role="status" aria-live="polite"></p>
      </form>`;

// ---------- the page ----------
const head = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${lightHeader ? "#FFFFFF" : "#0F1318"}">
<title>${t(A.title_lead)}${esc(titleTail)} | ${NAME}</title>
<meta name="description" content="${t(A.meta_description)}">
<meta name="keywords" content="${esc(keywords)}">

<!-- TODO at launch: swap the demo URL for the client's domain. -->
<link rel="canonical" href="${DEMO_ORIGIN}/${slug}/">
<meta property="og:url" content="${DEMO_ORIGIN}/${slug}/">
<meta property="og:type" content="website">
<meta property="og:title" content="${NAME} | ${t(A.title_lead)}${esc(titleTail)}">
<meta property="og:description" content="${t(A.meta_description)}">
${A.hero.photo ? `<meta property="og:image" content="${DEMO_ORIGIN}/${slug}/images/owner-1.webp">` : todo("og:image left out. The Google profile has no real photo that fits; add a share image the client approves.")}
<meta name="twitter:card" content="summary_large_image">

${realLogo ? comment("the logo is the client's own, from the Google profile") : todo(artLogo ? "no usable logo on the Google profile, so the header carries an AI drawn logo with the name lettered in it. Replace with the client's own logo at launch, or keep it if they like it." : mark ? "no usable logo on the Google profile and no lettered logo got through, so the header carries an AI drawn logo picture beside the name in type. Replace with the client's own logo at launch." : "no logo on the Google profile and no AI logo could be drawn, so the name in type is the wordmark until the client supplies a logo.")}
<link rel="preload" href="assets/fonts/oswald-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles/tokens.css">
<link rel="stylesheet" href="styles/styles.css">
${ld.address ? "" : todo("no street address, city or service area on the Google profile. Add address and areaServed once the client confirms them.") + "\n"}<script type="application/ld+json">
${ldText}
</script>
</head>
`;

const header = `
<body>
<a class="skip-link" href="#main">Skip to content</a>

<header class="site-header${lightHeader ? " site-header--light" : ""}">
  <div class="wrap">
    ${brand()}
    <nav class="nav" aria-label="Main">
      ${navLinks}
    </nav>
    <div class="header-cta">
      <a class="pill-phone" href="${TEL}">${PHONE_SVG}${PHONE}</a>
      <a class="btn btn--accent" href="#request">${t(A.form.heading)}</a>
      <button class="nav-toggle" id="nav-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-nav">${SVG('<path d="M4 6h16M4 12h16M4 18h16"/>')}</button>
    </div>
  </div>
  <div class="mobile-nav" id="mobile-nav" data-open="false">
    <nav class="wrap" aria-label="Mobile">
      ${navLinks}
      <a class="btn btn--accent btn--block" href="${TEL}">Call ${PHONE}</a>
    </nav>
  </div>
</header>
`;

const heroMedia = A.hero.photo
  ? `<img class="hero__media" src="${img[A.hero.photo].file}" alt="${t(A.hero.alt)}" width="${img[A.hero.photo].w}" height="${img[A.hero.photo].h}" fetchpriority="high" decoding="async">\n  <span class="hero__scrim" aria-hidden="true"></span>`
  : aiHero
    ? `${todo("no real photo on the Google profile fits the hero, so this is an AI picture of the trade with no people, logos or lettering. Replace it with the client's own photo at launch.")}\n  <img class="hero__media" src="${aiHero.file}" alt="" width="${aiHero.w}" height="${aiHero.h}" fetchpriority="high" decoding="async">\n  <span class="hero__scrim" aria-hidden="true"></span>`
    : todo("no real photo on the Google profile fits the hero, so it is the brand colour on a dark ground.");
const pills = [F.city ? `Serving ${esc(F.city)} &amp; nearby` : "", status ? esc(status) : "", hasReviews ? "Real Google reviews" : ""].filter(Boolean);
const h1 = (() => {
  const full = A.hero.h1, em = A.hero.h1_em;
  if (!em) return t(full);
  const i = full.indexOf(em);
  return `${t(full.slice(0, i))}<em${[...sub(em)].length <= 14 ? ' class="nw"' : ""}>${t(em)}</em>${t(full.slice(i + em.length))}`;
})();
const hero = `
<main id="main">
<span id="top"></span>

<section class="hero${A.hero.photo || aiHero ? "" : " hero--plain"}">
  ${heroMedia}
  <div class="wrap hero__grid">
    <div>
      ${pills.length ? `<ul class="pills">${pills.map((p) => `<li>${p}</li>`).join("")}</ul>` : ""}
      <p class="eyebrow">${t(A.trade)}${placeFull ? ` &middot; ${esc(F.city)}` : ""}</p>
      <h1>${h1}</h1>
      <p class="hero__sub">${t(A.hero.sub)}</p>
      <div class="hero__actions">
        <a class="btn btn--accent" href="#request">${t(A.form.heading)}</a>
        <a class="btn btn--ghost" href="${TEL}">${PHONE_SVG}Call ${PHONE}</a>
      </div>
      ${proof ? `<blockquote class="proof"><p class="stars" aria-hidden="true">${STARS}</p><p>&ldquo;${esc(proof.text.replace(/\s*\n+\s*/g, " "))}&rdquo;</p><footer>${esc(proof.first)} &middot; Google review</footer></blockquote>` : ""}
    </div>

    <div class="quote-card" id="request">
      ${logo && !lightHeader ? `<img class="quote-card__logo${logoCls}" src="${logo.file}" alt="" width="${logo.w}" height="${logo.h}">` : ""}
      <h2>${t(A.form.heading)}</h2>
      ${quoteForm("lead", A.form.message_placeholder, A.form.submit)}
    </div>
  </div>
</section>
`;

const band = `
<section class="band" aria-label="Why customers call">
  <div class="wrap band--${A.highlights.length}">
    ${A.highlights.map((h) => `<div class="hl"><span class="hl__icon" aria-hidden="true">${icon(h.icon)}</span><div><h3>${t(h.title)}</h3><p>${t(h.text)}</p></div></div>`).join("\n    ")}
  </div>
</section>

<section class="strip" aria-label="Services">
  <div class="wrap">
    <p>Call us for</p>
    <ul>${A.creds.map((c) => `<li>${t(c)}</li>`).join("")}</ul>
  </div>
</section>
`;

const ticks = (it) => (it.bullets.length ? `<ul class="ticks">${it.bullets.map((b) => `<li>${t(b)}</li>`).join("")}</ul>` : "");
// every service card shows a picture only when every service has one: its own real photo, or an AI picture drawn in ship
// (scripts/aiart.mjs) for a service with none. One card with an empty picture box reads as a missing photo, so otherwise
// every card is an icon card and the photos go to the gallery. The dark call card closes the grid.
const allPhotos = svcShowsPhotos;
const svcPic = services.map((it, i) => (!allPhotos ? null : svcOwn[i] ? { ...img[it.photo], cls: fit(it.photo), ai: false } : { ...extra(`ai/svc-${i + 1}.webp`), cls: "", ai: true }));
if (allPhotos && svcPic.some((x) => x.ai)) todo("some service pictures are AI drawn (no real photo of that service on the Google profile, no people in them). Replace them with the client's own photos at launch.");
const cardSpan = spans(services.length + 1, perRow(services.length + 1));
const servicesBody = `<div class="cards g12">
${services.map((it, i) => allPhotos
    ? `      <article class="card card--media${cardSpan[i]}">
        <figure class="card__media"><img${svcPic[i].cls} src="${svcPic[i].file}" alt="" width="${svcPic[i].w}" height="${svcPic[i].h}" loading="lazy" decoding="async"></figure>
        <div class="card__body"><h3>${t(it.title)}</h3><p>${t(it.text)}</p>${ticks(it)}<a class="more" href="#request">${t(A.form.heading)}${ARROW_SVG}</a></div>
      </article>`
    : `      <article class="card${cardSpan[i]}">
        <span class="card__icon" aria-hidden="true">${icon(it.icon)}</span>
        <h3>${t(it.title)}</h3><p>${t(it.text)}</p>${ticks(it)}
        <a class="more" href="#request">${t(A.form.heading)}${ARROW_SVG}</a>
      </article>`).join("\n")}
      <div class="card card--dark${cardSpan[services.length]}">
        <span class="card__icon" aria-hidden="true">${PHONE_SVG}</span>
        <h3>${t(A.services.call_title)}</h3><p>${t(A.services.call_text)}</p>
        <a class="btn btn--accent" href="${TEL}">${PHONE_SVG}${PHONE}</a>
      </div>
    </div>`;
const servicesHtml = `
<section class="section section--paper" id="services">
  <div class="wrap">
    <div class="head-row">
      <div class="head"><p class="eyebrow">${t(A.services.eyebrow)}</p><h2>${t(A.services.heading)}</h2><p>${t(A.services.intro)}</p></div>
      <div class="actions"><a class="btn btn--accent" href="${TEL}">${PHONE_SVG}Call ${PHONE}</a></div>
    </div>
    ${servicesBody}
  </div>
</section>
`;

const tileSpan = spans(shownTiles.length, perRow(shownTiles.length));
const tagged = shownTiles.some((x) => x.before_after) && !shownTiles.every((x) => x.before_after);
const workHtml = hasWork ? `
<section class="section" id="work">
  <div class="wrap">
    <div class="head-row">
      <div class="head"><p class="eyebrow">Our work</p><h2>${t(A.work.heading)}</h2><p>${t(A.work.intro)}</p></div>
      <div class="actions"><a class="btn btn--ink" href="#request">${t(A.form.heading)}</a></div>
    </div>
    <div class="gallery g12 g12--pairs">
${shownTiles.map((x, i) => `      <figure class="shot${tileSpan[i]}"><div class="shot__media"><img${fit(x.photo)} src="${img[x.photo].file}" alt="${t(x.alt)}" width="${img[x.photo].w}" height="${img[x.photo].h}" loading="lazy" decoding="async"></div><figcaption>${tagged && x.before_after ? '<span class="tag">Before &amp; after</span>' : ""}<strong>${t(x.title)}</strong>${x.detail ? `<span>${t(x.detail)}</span>` : ""}</figcaption></figure>`).join("\n")}
    </div>
  </div>
</section>
` : `\n${todo("photos section removed. The Google profile has fewer than 2 real job photos. Add a gallery when the client supplies more.")}\n`;

const stepsHtml = `
<section class="section section--ink" aria-label="How it works">
  <div class="wrap">
    <div class="head head--center"><p class="eyebrow">How it works</p><h2>Getting help is simple</h2></div>
    <ol class="steps">
${A.steps.map((s) => `      <li class="step"><h3>${t(s.title)}</h3><p>${t(s.text)}</p></li>`).join("\n")}
    </ol>
  </div>
</section>
`;

const aboutPhotos = [A.about.photo, A.about.photo2].filter(Boolean);
const aboutMedia = aboutPhotos.length
  ? `<div class="collage${aboutPhotos.length === 1 ? " collage--one" : ""}">
      <figure class="collage__main"><img${fit(aboutPhotos[0])} src="${img[aboutPhotos[0]].file}" alt="${t(A.about.alt)}" width="${img[aboutPhotos[0]].w}" height="${img[aboutPhotos[0]].h}" loading="lazy" decoding="async"></figure>
      ${aboutPhotos[1] ? `<figure class="collage__side"><img${fit(aboutPhotos[1])} src="${img[aboutPhotos[1]].file}" alt="${t(A.about.alt2)}" width="${img[aboutPhotos[1]].w}" height="${img[aboutPhotos[1]].h}" loading="lazy" decoding="async"></figure>` : ""}
    </div>`
  : "";
const aboutHtml = `
<section class="section${hasWork ? " section--paper" : ""}" id="about">
  <div class="wrap about${aboutPhotos.length ? "" : " about--text"}">
    ${aboutMedia}
    <div>
      <p class="eyebrow">About ${NAME}</p>
      <h2>${t(A.about.heading)}</h2>${F.description ? "" : `\n      ${todo("no owner description on the Google profile. Add the owner's own words when supplied.")}`}
      <p class="lead">${t(A.about.lead)}</p>
      ${A.about.paragraphs.map((p) => `<p>${t(p)}</p>`).join("\n      ")}
      <div class="features">
        ${A.about.features.map((f) => `<div class="feature"><strong>${t(f.title)}</strong><p>${t(f.text)}</p></div>`).join("\n        ")}
      </div>
    </div>
  </div>
</section>
`;

const reviewText = (s) => esc(s.replace(/\s*\n+\s*/g, " "));
const reviewSpan = spans(picks.length, 3);
const reviewsHtml = hasReviews ? `
<section class="section${hasWork ? "" : " section--paper"}" id="reviews">
  <div class="wrap">
    <div class="head-row">
      <div class="head"><p class="eyebrow">Reviews</p><h2>${t(A.reviews.heading)}</h2><p>${t(A.reviews.intro)}</p></div>
      <div class="actions"><a class="btn btn--accent" href="#feedback">Rate your experience</a></div>
    </div>
    ${F.tagCounts.length ? `<ul class="topics" aria-label="What customers mention">${F.tagCounts.slice(0, 6).map((x) => `<li>${esc(x.title.charAt(0).toUpperCase() + x.title.slice(1))}${x.count ? ` <b>${x.count}</b>` : ""}</li>`).join("")}</ul>` : ""}
    <div class="quotes g12">
${picks.map((r, i) => `      <blockquote class="review${reviewSpan[i]}">
        <p class="stars" aria-hidden="true">${STARS}</p>
        <p>&ldquo;${reviewText(r.text)}&rdquo;</p>
        <footer><span class="review__who" aria-hidden="true">${esc(r.first.charAt(0).toUpperCase())}</span>${esc(r.first)} &middot; Google review</footer>
      </blockquote>`).join("\n")}
    </div>
    <div class="reviews-cta"><a class="btn btn--ink" href="${esc(hasMap)}" target="_blank" rel="noopener">Read the reviews on Google<span class="sr-only"> (opens in a new tab)</span></a></div>
  </div>
</section>
` : `\n${todo("reviews section removed. No review on the Google profile could be shown word for word. The rating funnel below stays.")}\n`;

// the review funnel: the same behaviour as Joe's build; private feedback opens the visitor's texting app to the owner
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
        <form class="form js-lead-form" novalidate data-kind="feedback" data-success="Thank you for telling us. If you would rather talk, call ">
          <input type="hidden" name="rating" class="js-rate-value" value="">
          <fieldset class="rate__issues">
            <legend>What went wrong? Tap any that apply.</legend>
${reasons.map((x) => `            <label class="rate__chip"><input type="checkbox" name="reason" value="${t(x)}"> ${t(x)}</label>`).join("\n")}
          </fieldset>
          <label class="sr-only" for="fb-msg">What could we have done better?</label>
          <textarea class="field" id="fb-msg" name="message" rows="3" placeholder="What could we have done better?"></textarea>
          <div><label class="field-label" for="fb-name">Your name</label><input class="field" id="fb-name" name="name" type="text" autocomplete="name" required></div>
          <div><label class="field-label" for="fb-phone">Phone number</label><input class="field" id="fb-phone" name="phone" type="tel" autocomplete="tel" required></div>
          <button class="btn btn--accent btn--block" type="submit">Send to the owner</button>
          <p class="form__status js-form-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </div>`;
const feedbackHtml = `
<section class="section section--paper" id="feedback">
  <div class="wrap">
    <div class="head head--center">
      <p class="eyebrow">Used us before?</p>
      <h2>How did we do?</h2>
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
<section class="section" id="faq">
  <div class="wrap faq-layout">
    <div class="head">
      <p class="eyebrow">FAQ</p>
      <h2>Questions we get asked</h2>
      <p>Anything not answered here, call us and ask.${F.all24 ? " Day or night." : ""}</p>
      <div class="hero__actions"><a class="btn btn--ink" href="${TEL}">${PHONE_SVG}${PHONE}</a></div>
    </div>
    <div class="faq-list">
${faqs.map(([q, a]) => `      <details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n")}
${A.faq.map((f) => `      <details class="faq"><summary>${t(f.q)}</summary><p>${t(f.a)}</p></details>`).join("\n")}${!showStreet && !F.city ? `\n      ${todo('no service area on the Google profile, so no "what areas do you cover" answer. Add one when the client confirms it.')}` : ""}
    </div>
  </div>
</section>
`;

const infoRows = [`<div class="info"><dt>Phone</dt><dd><a class="phone" href="${TEL}">${PHONE}</a></dd></div>`];
if (showStreet) infoRows.push(`<div class="info"><dt>Address</dt><dd>${esc(F.street)}<br>${esc(`${F.city}, ${F.state} ${F.postalCode}`.trim())}</dd></div>`);
if (F.hours) infoRows.push(`<div class="info"><dt>Hours</dt><dd>${hourLines.map(esc).join("<br>")}</dd></div>`);
if (!showStreet && F.city) infoRows.push(`<div class="info"><dt>We cover</dt><dd>${esc(`${F.city}, ${F.state} and nearby communities`)}</dd></div>`);
infoRows.push(todo(showStreet ? "no email on the Google profile. Add a row if the client supplies one."
  : F.city ? "no email or street address on the Google profile. Add rows if the client supplies them."
    : "no email, street address or service area on the Google profile. Add rows if the client supplies them."));
const contactHtml = `
<section class="section section--paper" id="contact">
  <div class="wrap contact">
    <div>
      <div class="head"><p class="eyebrow">Contact</p><h2>${t(A.contact.heading)}</h2><p>${t(A.contact.text)}</p></div>
      <dl class="rows-info">
        ${infoRows.join("\n        ")}
      </dl>
      <div class="area"><strong>${F.city ? `${esc(F.city)}, ${esc(F.state)}` : NAME}</strong><span>${F.city ? "and the communities around it" : t(A.descriptor)}</span><a class="btn btn--light" href="${esc(hasMap)}" target="_blank" rel="noopener">Open in Google Maps<span class="sr-only"> (opens in a new tab)</span></a></div>
    </div>
    <div class="card-form">
      <h3>Request a callback</h3>
      <p>${t(A.contact.card_text)}</p>
      ${quoteForm("c", A.contact.message_placeholder, "Request a callback")}
    </div>
  </div>
</section>
</main>
`;

const closer = `
<section class="closer" aria-label="Get started">
  <div class="wrap">
    <div><h2>${t(A.closer.heading)}</h2><p>${t(A.closer.text)}</p></div>
    <div class="actions"><a class="btn btn--light" href="#request">${t(A.form.heading)}</a><a class="btn btn--ghost" href="${TEL}">${PHONE_SVG}${PHONE}</a></div>
  </div>
</section>
`;

const company = [...(hasWork ? [["#work", "Our work"]] : []), ["#about", "About"], ...(hasReviews ? [["#reviews", "Reviews"]] : []), ["#faq", "FAQ"], ["#contact", "Contact"]];
const footer = `
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      ${logo && lightHeader ? `<a class="brand" href="./" aria-label="${NAME}, home"><span class="brand__text"><span class="brand__name">${NAME}</span><span class="brand__sub">${t(A.trade)}</span></span></a>` : brand()}
      <p class="footer-blurb">${t(A.footer)}</p>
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
      <h3 class="footer-h">${F.all24 ? "Open 24/7" : F.hours ? "Hours" : "Call us"}</h3>
      <p>${F.hours ? (F.all24 ? ["24 hours a day", "7 days a week"] : hourLines).map(esc).join("<br>") : `<a href="${TEL}">${PHONE}</a>`}</p>
    </div>
  </div>
  <div class="wrap footer-mark-wrap"><p class="footer-mark" aria-hidden="true" style="--chars: ${[...F.name].length}">${NAME}</p></div>
  <div class="wrap footer-bottom">
    <p>&copy; <span id="year"></span> ${NAME}. All rights reserved.</p>
    <p>${t(A.trade)}${placeFull ? ` &middot; ${where}` : ""}</p>
  </div>
</footer>

<div class="mobile-bar">
  <a class="call" href="${TEL}">${PHONE_SVG}Call now</a>
  <a class="msg" href="#request">${t(A.form.heading)}</a>
</div>

<script src="scripts/app.js"></script>
</body>
</html>
`;

const index = head + header + hero + band + servicesHtml + workHtml + stepsHtml + aboutHtml + reviewsHtml + feedbackHtml + faqHtml + contactHtml + closer + footer;

// ---------- review page: the link the owner texts after a job ----------
const reviewPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${lightHeader ? "#FFFFFF" : "#0F1318"}">
<title>How did we do? | ${NAME}</title>
<link rel="preload" href="../assets/fonts/oswald-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../styles/tokens.css">
<link rel="stylesheet" href="../styles/styles.css">
</head>

<body>
<!-- The page the owner texts to customers after a job. noindex, and never linked from the nav or footer. -->
<header class="site-header${lightHeader ? " site-header--light" : ""}">
  <div class="wrap">
    ${brand().replace(/src="images\//g, 'src="../images/').replace('href="./"', 'href="../"')}
    <div class="header-cta"><a class="pill-phone" href="${TEL}">${PHONE_SVG}${PHONE}</a></div>
  </div>
</header>

<main id="main">
<section class="section review-page">
  <div class="wrap">
    <div id="feedback">
      <div class="head head--center">
        <p class="eyebrow">Your feedback</p>
        <h1>How did we do?</h1>
        <p>Tap a star to rate your experience.</p>
      </div>
${funnel("h2")}
    </div>
    <p class="review-note">Questions? Call or text <a href="${TEL}">${PHONE}</a>.</p>
  </div>
</section>
</main>

<script src="../scripts/app.js"></script>
</body>
</html>
`;

// ---------- tokens, styles, script, fonts ----------
let tk = read(path.join(TPL, "tokens.css"));
tk = tk.replace(/\/\* =+[\s\S]*?=+ \*\//, `/* ==========================================================================
   ${cssSafe(F.name)}${F.city ? `, ${cssSafe(F.city)} ${F.state}` : ""}
   Design tokens. Nothing in styles.css may hardcode a colour, size or space.
   ${realLogo ? "Accent picked from the client's own logo and photos." : "TODO: no logo on the Google profile. The accent is picked from the owner's photos or the trade; resample from the logo once the client has one."}
   --c-accent carries ${bright ? "ink" : "white"} text at ${contrast(onAccent, accent).toFixed(1)}:1; --c-accent-ink is ${contrast(ink, WHITE).toFixed(1)}:1 on white; --c-accent-lt is ${contrast(lt, INK).toFixed(1)}:1 on ink.
   ========================================================================== */`);
for (const [k, v] of Object.entries(tokens)) {
  const re = new RegExp(`(${k}:\\s*)[^;]+;`);
  if (!re.test(tk)) fail(`tokens.css has no ${k}`);
  tk = tk.replace(re, `$1${v};`);
}
let js = read(path.join(TPL, "app.js"));
for (const [k, v] of [["/* __NAME__,", `/* ${cssSafe(F.name)},`], ["'__PHONE_DISPLAY__'", JSON.stringify(F.phoneDisplay)], ["'__PHONE_TEL__'", JSON.stringify(TEL)]]) {
  if (!js.includes(k)) fail(`app.js template changed: ${k} not found`);
  js = js.replace(k, v);
}
for (const d of ["review", "styles", "scripts", "assets/fonts"]) fs.mkdirSync(path.join(out, d), { recursive: true });
const keepPhone = (html) => {
  const b = html.indexOf("<body");
  return html.slice(0, b) + html.slice(b).split(/(<script[\s\S]*?<\/script>)/).map((part, k) => (k % 2 ? part
    : part.replace(/>([^<]+)</g, (m, txt) => `>${txt.split(PHONE).join(`<span class="nw">${PHONE}</span>`)}<`))).join("");
};
fs.writeFileSync(path.join(out, "index.html"), keepPhone(index));
fs.writeFileSync(path.join(out, "review", "index.html"), keepPhone(reviewPage));
fs.writeFileSync(path.join(out, "styles", "tokens.css"), tk);
fs.copyFileSync(path.join(TPL, "styles.css"), path.join(out, "styles", "styles.css"));
fs.writeFileSync(path.join(out, "scripts", "app.js"), js);
for (const f of ["oswald-var.woff2", "inter-var.woff2"]) fs.copyFileSync(path.join(TPL, "fonts", f), path.join(out, "assets", "fonts", f));

const summary = `fill ok: ${order.length} photos${realLogo ? ", own logo" : artLogo ? ", AI logo" : mark ? ", AI logo picture" : ""}${aiHero ? ", AI hero" : ""}, ${hasWork ? shownTiles.length + " tiles" : "no photo grid"}, ${picks.length} reviews, ${services.length} services, accent ${ACC}`;
if (reportFile) fs.appendFileSync(reportFile, `\n## Fill (ship job)\n${summary}\nTODOs left on the page:\n${todos.map((x) => `- ${x}`).join("\n")}\n`);
console.log(summary);
