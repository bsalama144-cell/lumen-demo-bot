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
import { family } from "./library.mjs";
import { serviceOwn, serviceTiles, laterPhotos, takenAbove } from "./photo-plan.mjs";
import { logoText } from "./logo-text.mjs";
import { drawWordmark } from "./wordmark.mjs";
import { webpInfo } from "./webp.mjs";
import { reviewHeights, REVIEW_WIDTHS } from "./measure.mjs";
import crypto from "node:crypto";

const [dir, out, slug, reportFile] = process.argv.slice(2);
// client build (a paying client's site): his form facts from checkClient (scripts/client-check.mjs), his own web address,
// lumen-mail for the private feedback form, and the marker comments Baraa swaps by hand. Every client difference is behind it
const CLIENT = process.env.CLIENT_MODE === "1";
if (!dir || !out || !/^[a-z0-9]{2,30}$/.test(slug || "")) fail("usage: fill.mjs <fastDir> <outDir> <slug> [reportFile]");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TPL = path.join(ROOT, "template");
const read = (f) => fs.readFileSync(f, "utf8");
const profile = JSON.parse(read(path.join(dir, "profile.json")));
const raw = JSON.parse(read(path.join(dir, "answer.json")));
const imgDir = path.join(dir, "images");
const photoCount = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter((f) => /^owner-\d+\.webp$/.test(f)).length : 0;

// the same checks as the build job, again, on what arrived
const CC = CLIENT ? { ...(await import("./client-check.mjs")), ...(await import("./client-config.mjs")), formIds: (await import("./client-form.mjs")).formIds } : null;
const readFast = (f) => { const file = path.join(dir, f); if (!fs.existsSync(file)) fail(`no ${f} in the fast folder`); return JSON.parse(read(file)); };
const form = CLIENT ? readFast("form.json") : null;
const own = CLIENT ? readFast("own.json") : null;
// his own GoHighLevel forms, from the Quote Form ID and Feedback Form ID on his contact. Empty leaves the site's own form
let GHL = { quote: "", feedback: "" };
if (CLIENT) { try { GHL = CC.formIds(form.ghl_forms); } catch (e) { fail(e.message); } }
const C = CLIENT ? CC.checkClient(raw, profile, form, photoCount) : check(raw, profile, photoCount);
if (CLIENT && !C.ok) fail("client checks failed in ship: " + C.errors.join("; "));
if (!C.ok) fail("fast checks failed in ship: " + C.errors.join("; "));
const A = C.answer;
const F = facts(CLIENT ? C.profile : profile);
const R = reviewList(CLIENT ? C.profile : profile);
// client facts: areas and the after-hours line checked against his words, and his web address (empty when none yet)
const CF = CLIENT ? C.facts : { areas: [], emergency: false, domain: "" };
const BASE = CF.domain ? `https://${CF.domain}/` : "";
const AFTER_HOURS = "Emergency calls taken after hours.";
// a client site carries no AI picture and no stock photo, whatever folder a workflow hands over (controller ruling, Task 4 fix 1)
if (CLIENT && fs.existsSync(path.join(dir, "ai"))) fail("the fast folder holds AI or stock pictures (ai/), and a client site may carry neither");
// the after-hours line needs hours to stand beside, and means nothing on a listing open 24 hours
const showAfterHours = CF.emergency && !F.all24 && !!F.hours;
// "Dayton, Kettering and Beavercreek"
const areaList = CF.areas.length > 1 ? `${CF.areas.slice(0, -1).join(", ")} and ${CF.areas[CF.areas.length - 1]}` : CF.areas.join("");
const todos = [];

// ---------- text helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const sub = (s) => String(s).replace(/\{NAME\}/g, F.name).replace(/\{CITY\}/g, F.city || "").replace(/\{PLACE\}/g, F.place || "").replace(/\{PHONE\}/g, F.phoneDisplay);
const t = (s) => esc(sub(s)).replace(/[[\]]/g, ""); // Claude's words: tokens filled from the profile, then escaped
// a heading: Claude marks its one key word in [brackets]; it shows in the brand colour (styles.css, h2 em)
const th = (s, cls = "") => {
  let done = false;
  return esc(sub(s)).replace(/\[([^\]]{1,40})\]/g, (m, w) => (done ? w : ((done = true), `<em${cls ? ` class="${cls}"` : ""}>${w}</em>`))).replace(/[[\]]/g, "");
};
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
  const svcUsed = new Set(A.services.items.map((it) => it.photo));
  const n = wide.find((x) => !used.has(x)) || wide.find((x) => (x === A.about.photo || x === A.about.photo2) && !svcUsed.has(x)) || 0;
  A.hero.photo = n;
  A.hero.alt = "";
  if (n && n === A.about.photo) { [A.about.photo, A.about.alt, A.about.photo2, A.about.alt2] = [A.about.photo2, A.about.alt2, 0, ""]; }
  else if (n && n === A.about.photo2) { A.about.photo2 = 0; A.about.alt2 = ""; }
}
use(A.hero.photo);
// one real photo shows once on the page, taken in page order: hero, service cards, gallery, about (scripts/photo-plan.mjs).
// A service shows a picture only when every service has one (its own real photo, or an AI picture from ship); else they
// are all icon cards and the real photos picked for them go to the gallery, so no good photo is left off the page
const svcOwn = serviceOwn(A, A.hero.photo);
const svcShowsPhotos = A.services.items.every((it, i) => svcOwn[i] || webpInfo(path.join(dir, "ai", `svc-${i + 1}.webp`)));
const { tiles: shownTiles, about: aboutLeft } = svcShowsPhotos
  ? laterPhotos(A, takenAbove(A, svcOwn, A.hero.photo))
  : laterPhotos(A, [A.hero.photo].filter(Boolean), serviceTiles(A, svcOwn));
const hasWork = shownTiles.length >= 2;
for (const x of aboutLeft) use(x.n);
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
// the profile's own logo, else the lettered logo ship drew (aiart.mjs), else the name set as a logo in type (below)
const realLogo = A.logo_photo ? extra("logo.webp") : null;
const artLogo = realLogo ? null : extra("ai/logo.webp");
let logo = realLogo || artLogo;
// when Cloudflare refused or misspelt every lettered try, the drawn picture alone sits beside the name in chrome type
const mark = logo ? null : extra("ai/mark.webp");
// no logo and nothing drawn (the free AI allowance is used up, or it drew nothing usable): the name is set as a logo once
// the look and the colours are known. Like a drawn logo it is made for the dark header and carries the name itself
const setLogo = !logo && !mark;
const logoMeta = realLogo && fs.existsSync(path.join(dir, "logo.json")) ? JSON.parse(read(path.join(dir, "logo.json"))) : artLogo || setLogo ? { header: "ink", art: true } : {};
// the pictures ship took from stock photos (aiart.mjs writes the list) rather than drew: the TODOs say which is which
const stockFiles = (() => { try { return JSON.parse(read(path.join(dir, "ai", "stock.json"))) || {}; } catch { return {}; } })();
const isStock = (f) => Object.prototype.hasOwnProperty.call(stockFiles, f);
const aiHero = A.hero.photo ? null : extra("ai/hero.webp");
const lightHeader = !!logo && logoMeta.header === "white";
const picks = A.reviews.picks.map((n) => R.find((r) => r.n === n)).filter(Boolean);
const hasReviews = picks.length > 0;
const proof = A.hero.proof_review ? R.find((r) => r.n === A.hero.proof_review) : null;

// ---------- the look: a display type and a divider for the trade (Claude picks; a guess from the trade otherwise) ----------
const TYPES = { condensed: "oswald-var.woff2", heavy: "anton.woff2", serif: "dmserif.woff2", wide: "archivo-var.woff2" };
const DIVIDERS = ["road", "waves", "peaks", "roofline", "grass", "bolt"];
const tradeWords = `${A.trade} ${F.categories.join(" ")}`.toLowerCase();
const guessDivider = () => /tow|auto|car|truck|detail|tint|wrap|mechanic|body shop|junk|haul|moving|roadside|tire/.test(tradeWords) ? "road"
  : /pool|plumb|pressure|wash|clean|water|drain|irrigat|septic|sewer/.test(tradeWords) ? "waves"
    : /lawn|landscap|tree|garden|turf|mow|sod/.test(tradeWords) ? "grass"
      : /electric|solar|generator|lighting/.test(tradeWords) ? "bolt"
        : /roof|handyman|remodel|construct|paint|hvac|chimney|gutter|home|carpent|drywall|floor|tile|cabinet|fence|deck/.test(tradeWords) ? "roofline" : "peaks";
const look = {
  type: A.look && TYPES[A.look.type] ? A.look.type : "condensed",
  divider: A.look && DIVIDERS.includes(A.look.divider) ? A.look.divider : guessDivider(),
};
// the wide type is so wide that one long word ("MASSACHUSETTS") runs past the edge of a small phone. A page whose main
// headings hold a word that long says so, and styles.css then sets those headings in the type's normal width on a phone
const LONG_WORD = 12;
// the marked words of the main headline stay on one line up to this length, so "Manchester, NH" counts as one long word
const KEPT_WHOLE = 14;
const keptWhole = (em) => [...sub(em)].length <= KEPT_WHOLE;
const htmlTag = (...headings) => {
  const h1Em = A.hero.h1_em && keptWhole(A.hero.h1_em) ? [sub(A.hero.h1_em)] : [];
  const words = [A.hero.h1, A.form.heading, A.services.heading, A.work?.heading, A.about.heading, A.reviews?.heading, A.contact.heading, ...headings]
    .flatMap((h) => sub(h || "").replace(/[[\]]/g, "").split(/[\s-]+/)).concat(h1Em);
  return `<html lang="en" data-type="${look.type}"${look.type === "wide" && words.some((w) => [...w].length >= LONG_WORD) ? " data-long-word" : ""}>`;
};

// ---------- backdrop: the business's own picture, small, blurred and dark, behind the dark sections ----------
let backdrop = null;
{
  const src = A.hero.photo ? path.join(out, img[A.hero.photo].file) : aiHero ? path.join(out, aiHero.file)
    : shownTiles.length ? path.join(out, img[shownTiles[0].photo].file) : null;
  if (src) {
    try {
      const sharp = (await import("sharp")).default; // sharp writes no metadata
      await sharp(src).resize({ width: 720, height: 480, fit: "cover" }).blur(14).modulate({ brightness: 0.62, saturation: 0.8 })
        .webp({ quality: 50 }).toFile(path.join(out, "images", "backdrop.webp"));
      const info = webpInfo(path.join(out, "images", "backdrop.webp"));
      if (info) backdrop = { file: "images/backdrop.webp", ...info };
    } catch { backdrop = null; } // the dark sections keep their brand light without it
  }
}
// ---------- dividers drawn for the trade, between a light section and the dark (or brand colour) one under it ----------
// Shapes rise in the colour of the section below over the colour of the one above; a seeded random keeps each demo's
// peaks, roofs and grass its own but the same on every rebuild
let seed = [...slug].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const r0 = (x) => Math.round(x * 10) / 10;
const wavePath = (base, amp, len, w = 2880) => {
  let d = `M0,${base}`;
  for (let x = 0; x < w; x += len) d += ` C${x + len / 4},${base - amp} ${x + len / 4},${base - amp} ${x + len / 2},${base} S${x + len * 0.75},${base + amp} ${x + len},${base}`;
  return `${d} L${w},100 L0,100 Z`;
};
const jagged = (lo, hi, step) => {
  let d = "M0,100";
  for (let x = 0; x <= 1440; x += step * (0.6 + rnd() * 0.8)) d += ` L${r0(x)},${r0(lo + rnd() * (hi - lo))}`;
  return `${d} L1440,${r0(lo + rnd() * (hi - lo))} L1440,100 Z`;
};
const roofs = (yTop, yLow, gap) => {
  let d = "", x = -20;
  while (x < 1460) {
    const w = 60 + rnd() * 90, h = yLow - (yTop + rnd() * (yLow - yTop) * 0.55), roof = 14 + rnd() * 18;
    d += `M${r0(x)},100 L${r0(x)},${r0(h)} L${r0(x + w / 2)},${r0(h - roof)} L${r0(x + w)},${r0(h)} L${r0(x + w)},100 Z `;
    if (rnd() < 0.35) d += `M${r0(x + w * 0.68)},${r0(h - roof * 0.5)} L${r0(x + w * 0.68)},${r0(h - roof - 6)} L${r0(x + w * 0.8)},${r0(h - roof - 6)} L${r0(x + w * 0.8)},${r0(h - roof * 0.2)} Z `;
    x += w + (gap ? rnd() * gap : -1);
  }
  return d;
};
const blades = (lo, hi) => {
  let d = "M0,100";
  for (let x = 0; x < 1440;) { const w = 6 + rnd() * 10; d += ` L${r0(x + w / 2 + (rnd() - 0.5) * 6)},${r0(lo + rnd() * (hi - lo))} L${r0(x + w)},96`; x += w; }
  return `${d} L1440,100 Z`;
};
const CAR = `<svg viewBox="0 0 200 66" aria-hidden="true" focusable="false"><path class="fill-ink" d="M10 48c0-6 4-10 11-11l31-3c9-10 23-20 44-21h32c16 0 28 9 38 18l17 3c8 1 12 6 12 13v4c0 2-2 4-4 4H13c-2 0-3-2-3-4z"/><path class="fill-accent-lt" d="M63 33c7-8 17-14 33-15h10v15zM112 18h15c11 0 20 6 26 15h-41z" opacity=".9"/><circle class="fill-road" cx="50" cy="54" r="11"/><circle class="fill-road" cx="156" cy="54" r="11"/><circle class="fill-paper" cx="50" cy="54" r="4"/><circle class="fill-paper" cx="156" cy="54" r="4"/></svg>`;
const divider = (from, to) => {
  const k = look.divider, cls = `divider divider--${k} from-${from} to-${to}`;
  if (k === "road") return `<div class="${cls}" aria-hidden="true"><span class="road__car">${CAR}</span></div>`;
  const toFill = `fill-${to}`;
  const svg = (inner, ar = "none") => `<div class="${cls}" aria-hidden="true"><svg viewBox="0 0 1440 100" preserveAspectRatio="${ar}" focusable="false">${inner}</svg></div>`;
  if (k === "waves") return svg(`<g class="w1"><path class="fill-accent-lt" opacity=".35" d="${wavePath(38, 14, 360)}"/></g><g class="w2"><path class="fill-accent" opacity=".6" d="${wavePath(56, 12, 480)}"/></g><g class="w3"><path class="${toFill}" d="${wavePath(74, 9, 720)}"/></g>`);
  if (k === "peaks") return svg(`<path class="fill-accent-dk" opacity=".45" d="${jagged(18, 52, 120)}"/><path class="fill-accent" opacity=".55" d="${jagged(38, 70, 150)}"/><path class="${toFill}" d="${jagged(62, 88, 190)}"/>`);
  if (k === "roofline") return svg(`<path class="fill-accent" opacity=".5" d="${roofs(10, 62, 0)}"/><path class="${toFill}" d="${roofs(36, 88, 0)}"/><rect class="${toFill}" x="0" y="94" width="1440" height="6"/>`, "xMidYMax slice");
  if (k === "grass") return svg(`<path class="fill-accent-lt" opacity=".45" d="${blades(16, 60)}"/><path class="fill-accent" opacity=".7" d="${blades(34, 76)}"/><path class="${toFill}" d="${blades(56, 90)}"/>`, "xMidYMax slice");
  // bolt: the section below meets the one above along a zigzag, with a current running along it
  let pts = "", y = 50;
  for (let x = 0; x <= 1440; x += 60) { y = x % 120 ? 34 + rnd() * 10 : 62 + rnd() * 10; pts += `${x},${r0(y)} `; }
  return svg(`<polygon class="${toFill}" points="0,100 ${pts}1440,100"/><polyline class="stroke-accent-lt" points="${pts}" fill="none" stroke-width="3" opacity=".5"/><polyline class="stroke-accent-lt spark" points="${pts}" fill="none" stroke-width="3"/>`);
};

const backdropImg = backdrop ? `<img class="backdrop" src="${backdrop.file}" alt="" width="${backdrop.w}" height="${backdrop.h}" loading="lazy" decoding="async">` : "";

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
for (let iL = L; (contrast(ink, PAPER) < 4.65 || contrast(ink, WHITE) < 4.75) && iL > 5;) { iL -= 1; ink = hsl2rgb([H, S, iL]); }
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
  "--c-glow": rgba(B, ".2"),
  "--emblem-filter": bright ? "brightness(0)" : "none", // the white AI emblem turns dark on a bright badge
  "--hero-plain": `radial-gradient(120% 90% at 85% 10%, ${rgba(accent, ".55")} 0%, ${rgba(accent, "0")} 60%), linear-gradient(135deg, #0F1318 0%, #1A2027 100%)`,
};

// ---------- the name set as a logo (scripts/wordmark.mjs): chrome lettering in the page's display type over the trade's shape ----------
// Never a trade icon in a tile: that reads as an app icon, not a logo (Baraa, 2026-11-09 and 2026-11-10). No AI in it, so
// it cannot be misspelt or run out; if Chrome cannot draw it the build stops here rather than ship a page with no logo
if (setLogo) {
  let made;
  try {
    made = await drawWordmark({ text: logoText(F.name, A.logo_text) || F.name, type: look.type, family: family(`${A.trade} ${F.categories.join(" ")}`),
      accent: rgb2hex(B), light: rgb2hex(lt), fontsDir: path.join(TPL, "fonts") });
  } catch (e) { fail(`could not set the name as a logo: ${String(e.message || e).slice(0, 200)}`); }
  fs.writeFileSync(path.join(out, "images", "logo.webp"), made.data);
  logo = { file: "images/logo.webp", w: made.w, h: made.h };
}

// ---------- facts used in several places ----------
const showStreet = F.street && !A.address_is_home;
if (A.address_is_home && F.street) todos.push("the Google street address looks like a home, so it is left off the page");
const hasMap = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(F.name)}&query_place_id=${encodeURIComponent(F.placeId)}`;
const reviewLink = `https://search.google.com/local/writereview?placeid=${encodeURIComponent(F.placeId)}`;
if (!F.placeId) fail("the Google profile has no place id, so the review funnel has no Google link");
const titleTail = F.city ? ` in ${F.city}, ${F.state}` : "";
// a title names the town once: Claude's words that already end on it ("Window Tinting in Ukiah", Tint Pros 2026-12-05)
// lose that ending before titleTail goes on
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const townEnd = F.city ? new RegExp(`[\\s,]+(?:(?:in|near|around|serving|across)\\s+)?${reEsc(F.city)}(?:,?\\s+${reEsc(F.state)})?\\s*$`, "i") : null;
const titled = (s) => { const x = sub(s).replace(/[[\]]/g, ""); return esc(`${(townEnd && x.replace(townEnd, "")) || x}${titleTail}`); };
const services = A.services.items;
// client build: one page per service card, same order (scripts/client-form.mjs pageSlugs)
const pages = CLIENT ? (await import("./client-form.mjs")).pageSlugs(services.map((s) => sub(s.title))) : [];

// JSON-LD, built as data
const ld = { "@context": "https://schema.org", "@type": A.schema_type, name: F.fullName, url: `${DEMO_ORIGIN}/${slug}/`, description: sub(A.hero.sub) };
if (CLIENT) { if (BASE) { ld.url = BASE; ld["@id"] = `${BASE}#business`; } else delete ld.url; } // the client's own web address, or none yet
if (A.hero.photo && (!CLIENT || BASE)) ld.image = CLIENT ? `${BASE}images/owner-1.webp` : `${DEMO_ORIGIN}/${slug}/images/owner-1.webp`;
if (logo && (!CLIENT || BASE)) ld.logo = CLIENT ? `${BASE}${logo.file}` : `${DEMO_ORIGIN}/${slug}/${logo.file}`;
ld.telephone = `+1-${F.phoneDigits.slice(0, 3)}-${F.phoneDigits.slice(3, 6)}-${F.phoneDigits.slice(6)}`;
if (showStreet) ld.address = { "@type": "PostalAddress", streetAddress: F.street, addressLocality: F.city, addressRegion: F.state, postalCode: F.postalCode, addressCountry: "US" };
else if (F.city) ld.address = { "@type": "PostalAddress", addressLocality: F.city, addressRegion: F.state, addressCountry: "US" };
ld.hasMap = hasMap;
if (F.city) ld.areaServed = [`${F.city} ${F.state}`];
if (CF.areas.length) ld.areaServed = CF.areas.slice(); // client: the areas from his form
const spec = [];
for (const g of groups) {
  if (/^closed$/i.test(g.hours)) continue;
  const r = parseRange(g.hours);
  if (r) spec.push({ "@type": "OpeningHoursSpecification", dayOfWeek: g.days, opens: r[0], closes: r[1] });
}
if (spec.length) ld.openingHoursSpecification = spec;
const ldText = JSON.stringify(ld, null, 2).replace(/</g, "\\u003c");
const jsonLd = (data) => `<script type="application/ld+json">\n${JSON.stringify(data, null, 2).replace(/</g, "\\u003c")}\n</script>`;
// the picture a shared link shows: the home page's, on every page that has an address to share
const shareImage = CLIENT && BASE && A.hero.photo ? `${BASE}images/owner-1.webp` : "";
const keywords = services.slice(0, 8).map((c) => `${sub(c.title).toLowerCase()}${F.city ? ` ${F.city} ${F.state}` : ""}`).join(", ");

// ---------- pieces ----------
const brandText = `<span class="brand__text"><span class="brand__name">${NAME}</span><span class="brand__sub">${t(A.trade)}${placeFull ? ` &middot; ${esc(F.city)}` : ""}</span></span>`;
// a wide logo carries the name itself; a square or round one is too small in a header to read, so the name goes beside it.
// The drawn logo always carries the name
const logoMark = !!logo && !logoMeta.art && logo.w / logo.h < 1.8;
const logoCls = logoMeta.boxed ? " is-boxed" : logoMeta.art ? " is-art" : "";
// a very long name steps down a size beside a logo or a logo picture (styles.css .brand--long) so it is never cut off
const longName = [...F.name].length > 34 ? " brand--long" : "";
const brand = () => {
  if (logo) return `<a class="brand${logoMark ? longName : ""}" href="./" aria-label="${NAME}, home"><img class="brand__logo${logoCls}" src="${logo.file}" alt="${logoMark ? "" : NAME}" width="${logo.w}" height="${logo.h}" decoding="async">${logoMark ? brandText : ""}</a>`;
  return `<a class="brand brand--mark${longName}" href="./" aria-label="${NAME}, home"><img class="brand__mark" src="${mark.file}" alt="" width="${mark.w}" height="${mark.h}" decoding="async">${brandText}</a>`;
};
const nav = [["#services", "Services"], ...(hasWork ? [["#work", "Our work"]] : [["#about", "About"]]), ...(hasReviews ? [["#reviews", "Reviews"]] : []), ["#faq", "FAQ"], ["#contact", "Contact"]];
const navLinks = nav.map(([h, l]) => `<a href="${h}">${l}</a>`).join("\n      ");
const field = (id, label, name, attrs = "", type = "text") =>
  `<div><label class="field-label" for="${id}">${label}</label><input class="field" id="${id}" name="${name}" type="${type}" ${attrs}></div>`;
const consent = (id) => `<label class="consent" for="${id}"><input type="checkbox" id="${id}" name="consent" value="yes"><span>I agree to receive text messages from ${NAME} about my request. Msg &amp; data rates may apply. Reply STOP to opt out.</span></label>`;
const QUOTE_MARKER = CLIENT ? `${comment("LUMEN-MARKER quote-form: his GoHighLevel form embed replaces this form once his sub-account exists (05_NEW_CLIENT, Build)")}\n      ` : "";
// his GoHighLevel form as GoHighLevel's embed code gives it, except for the address: the page holds only the form's id, and
// the loader at the end of scripts/app.js builds the address once the page has shown. Two on one page may share the id:
// GoHighLevel's script gives the second its own before it sizes it
const ghlBox = (id, name, height) => `<div class="ghl-form"><div class="ghl-form__room">
        <iframe style="width:100%;height:100%;border:none;border-radius:8px" id="inline-${id}" data-layout="{'id':'INLINE'}" data-trigger-type="alwaysShow" data-trigger-value="" data-activation-type="alwaysActivated" data-activation-value="" data-deactivation-type="neverDeactivate" data-deactivation-value="" data-form-name="${name}" data-height="${height}" data-layout-iframe-id="inline-${id}" data-form-id="${id}" data-cookie-consent="true" data-cookie-consent-provider="auto" title="${name}"></iframe>
      </div></div>`;
const quoteForm = (prefix, msgPlaceholder, submit) => GHL.quote ? `${ghlBox(GHL.quote, "Quote request", 1001)}
      <p class="form__note">Prefer to talk? Call <a href="${TEL}">${PHONE}</a></p>` : `${QUOTE_MARKER}<form class="form js-lead-form" novalidate data-kind="quote">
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
${htmlTag()}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${lightHeader ? "#FFFFFF" : "#0F1318"}">
<title>${titled(A.title_lead)} | ${NAME}</title>
<meta name="description" content="${t(A.meta_description)}">
${CLIENT ? "" : `<meta name="keywords" content="${esc(keywords)}">\n`}
${CLIENT ? (BASE ? `<link rel="canonical" href="${esc(BASE)}">
<meta property="og:url" content="${esc(BASE)}">` : todo("no web address yet, so the canonical tag, the share address and the sitemap are left out")) : `<!-- TODO at launch: swap the demo URL for the client's domain. -->
<link rel="canonical" href="${DEMO_ORIGIN}/${slug}/">
<meta property="og:url" content="${DEMO_ORIGIN}/${slug}/">`}
<meta property="og:type" content="website">
${CLIENT ? `<meta property="og:site_name" content="${NAME}">\n` : ""}<meta property="og:title" content="${NAME} | ${titled(A.title_lead)}">
<meta property="og:description" content="${t(A.meta_description)}">
${CLIENT && !BASE ? "" : A.hero.photo ? `<meta property="og:image" content="${CLIENT ? esc(BASE) : `${DEMO_ORIGIN}/${slug}/`}images/owner-1.webp">` : todo("og:image left out. The Google profile has no real photo that fits; add a share image the client approves.")}
<meta name="twitter:card" content="summary_large_image">

${realLogo ? comment("the logo is the client's own, from the Google profile") : todo(artLogo ? "no usable logo on the Google profile, so the header carries an AI drawn logo with the name lettered in it. Replace with the client's own logo at launch, or keep it if they like it." : mark ? "no usable logo on the Google profile and no lettered logo got through, so the header carries an AI drawn logo picture beside the name in type. Replace with the client's own logo at launch." : "no usable logo on the Google profile and none could be drawn, so the header carries the name set as a logo in type (no AI in it). Replace with the client's own logo at launch, or keep it if they like it.")}
<link rel="preload" href="assets/fonts/${TYPES[look.type]}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles/tokens.css">
<link rel="stylesheet" href="styles/styles.css">
${ld.address ? "" : todo("no street address, city or service area on the Google profile. Add address and areaServed once the client confirms them.") + "\n"}<script type="application/ld+json">
${ldText}
</script>
${CLIENT && BASE ? `${jsonLd({ "@context": "https://schema.org", "@type": "WebSite", name: F.name, url: BASE })}\n` : ""}</head>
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
    ? `${todo(isStock("hero.webp") ? "no real photo on the Google profile fits the hero, so this is a stock photo of the trade from Pixabay (no faces or logos). Replace it with the client's own photo at launch." : "no real photo on the Google profile fits the hero, so this is an AI picture of the trade with no people, logos or lettering. Replace it with the client's own photo at launch.")}\n  <img class="hero__media" src="${aiHero.file}" alt="" width="${aiHero.w}" height="${aiHero.h}" fetchpriority="high" decoding="async">\n  <span class="hero__scrim" aria-hidden="true"></span>`
    : todo("no real photo on the Google profile fits the hero, so it is the brand colour on a dark ground.");
const pills = [F.city ? `Serving ${esc(F.city)} &amp; nearby` : "", status ? esc(status) : "", hasReviews ? "Real Google reviews" : ""].filter(Boolean);
const h1 = (() => {
  const full = A.hero.h1, em = A.hero.h1_em;
  if (!em) return t(full);
  const i = full.indexOf(em);
  return `${t(full.slice(0, i))}<em${keptWhole(em) ? ' class="nw"' : ""}>${t(em)}</em>${t(full.slice(i + em.length))}`;
})();
// the reference sites open on the business's own logo, big; a logo drawn for a white header, or one too small to show
// big, keeps the plain headline hero
const heroLogo = logo && !lightHeader && logo.h >= 90;
// the trade line
const eyebrow = `${t(A.trade)}${placeFull ? ` &middot; ${esc(F.city)}` : ""}`;
const hero = `
<main id="main">
<span id="top"></span>

<section class="hero${A.hero.photo || aiHero ? "" : " hero--plain"}${heroLogo ? " hero--logo" : ""}">
  ${heroMedia}
  <div class="wrap hero__grid">
    <div class="reveal">
      ${heroLogo ? `<img class="hero__logo${logoCls}" src="${logo.file}" alt="${NAME}" width="${logo.w}" height="${logo.h}" decoding="async">` : ""}
      ${pills.length ? `<ul class="pills">${pills.map((p) => `<li>${p}</li>`).join("")}</ul>` : ""}
      <p class="eyebrow">${eyebrow}</p>
      <h1>${h1}</h1>
      <p class="hero__sub">${t(A.hero.sub)}</p>
      <div class="hero__actions">
        <a class="btn btn--accent" href="#request">${t(A.form.heading)}</a>
        <a class="btn btn--ghost" href="${TEL}">${PHONE_SVG}Call ${PHONE}</a>
      </div>
      ${proof ? `<blockquote class="proof"><p class="stars" aria-hidden="true">${STARS}</p><p>&ldquo;${esc(proof.text.replace(/\s*\n+\s*/g, " "))}&rdquo;</p><footer>${esc(proof.first)} &middot; Google review</footer></blockquote>` : ""}
    </div>

    <div class="quote-card reveal" id="request" style="--i: 2">
      ${logo && !lightHeader && !heroLogo ? `<img class="quote-card__logo${logoCls}" src="${logo.file}" alt="" width="${logo.w}" height="${logo.h}">` : ""}
      <h2>${t(A.form.heading)}</h2>
      ${quoteForm("lead", A.form.message_placeholder, A.form.submit)}
    </div>
  </div>
</section>
`;

// the ticker runs two identical halves; each half holds enough copies of the list to span a wide screen
const tickerItems = A.creds.map((c) => `<li>${t(c)}</li>`).join("");
const tickerCopies = Math.max(1, Math.ceil(2400 / A.creds.reduce((w, c) => w + sub(c).length * 12 + 64, 0)));
const band = `
<section class="band" aria-label="Why customers call">
  <div class="wrap band--${A.highlights.length}">
    ${A.highlights.map((h) => `<div class="hl"><span class="hl__icon" aria-hidden="true">${icon(h.icon)}</span><div><h3>${t(h.title)}</h3><p>${t(h.text)}</p></div></div>`).join("\n    ")}
  </div>
</section>

<section class="ticker" aria-label="Call us for">
  <div class="ticker__track">
    <ul>${tickerItems}</ul>
${Array.from({ length: tickerCopies * 2 - 1 }, () => `    <ul aria-hidden="true">${tickerItems}</ul>`).join("\n")}
  </div>
</section>
`;

// cards in a row are stretched to the tallest one, so every card carries the same number of bullets: the fewest any
// service has (none when one has none). A card with a shorter list shows as a hole beside its neighbours.
const tickN = Math.min(...services.map((it) => it.bullets.length));
const ticks = (it) => (tickN ? `<ul class="ticks">${it.bullets.slice(0, tickN).map((b) => `<li>${t(b)}</li>`).join("")}</ul>` : "");
// every service card shows a picture only when every service has one: its own real photo, or an AI picture drawn in ship
// (scripts/aiart.mjs) for a service with none. One card with an empty picture box reads as a missing photo, so otherwise
// every card is an icon card and the photos go to the gallery. The call card closes the grid as a full width band, never
// a cell: as a cell it is stretched to the height of a picture card and stands mostly empty.
const allPhotos = svcShowsPhotos;
const svcPic = services.map((it, i) => (!allPhotos ? null : svcOwn[i] ? { ...img[it.photo], cls: fit(it.photo), ai: false } : { ...extra(`ai/svc-${i + 1}.webp`), cls: "", ai: true }));
const svcStock = services.filter((it, i) => svcPic[i] && svcPic[i].ai && isStock(`svc-${i + 1}.webp`)).length;
const svcDrawn = svcPic.filter((x) => x && x.ai).length - svcStock;
if (allPhotos && svcPic.some((x) => x.ai)) todo(`some service pictures are ${svcStock && svcDrawn ? "stock photos from Pixabay and AI drawn pictures" : svcStock ? "stock photos from Pixabay" : "AI drawn"} (no real photo of that service on the Google profile, no faces in them). Replace them with the client's own photos at launch.`);
const cardSpan = spans(services.length, perRow(services.length));
const servicesBody = `<div class="cards g12">
${services.map((it, i) => allPhotos
    ? `      <article class="card card--media reveal${cardSpan[i]}" style="--i: ${i % 4}">
        <figure class="card__media"><img${svcPic[i].cls} src="${svcPic[i].file}" alt="" width="${svcPic[i].w}" height="${svcPic[i].h}" loading="lazy" decoding="async"></figure>
        <div class="card__body"><h3>${t(it.title)}</h3><p>${t(it.text)}</p>${ticks(it)}<a class="more" href="#request">${t(A.form.heading)}${ARROW_SVG}</a></div>
      </article>`
    : `      <article class="card reveal${cardSpan[i]}" style="--i: ${i % 4}">
        <span class="card__icon" aria-hidden="true">${icon(it.icon)}</span>
        <h3>${t(it.title)}</h3><p>${t(it.text)}</p>${ticks(it)}
        <a class="more" href="#request">${t(A.form.heading)}${ARROW_SVG}</a>
      </article>`).join("\n")}
    </div>
    <div class="card card--dark card--band reveal">
      <span class="card__icon" aria-hidden="true">${PHONE_SVG}</span>
      <div class="card--band__text"><h3>${t(A.services.call_title)}</h3><p>${t(A.services.call_text)}</p></div>
      <a class="btn btn--accent" href="${TEL}">${PHONE_SVG}${PHONE}</a>
    </div>`;
const servicesHtml = `
<section class="section section--dark" id="services">
  ${backdropImg}
  <div class="wrap">
    <div class="head-row reveal">
      <div class="head"><p class="eyebrow">${t(A.services.eyebrow)}</p><h2>${th(A.services.heading)}</h2><p>${t(A.services.intro)}</p></div>
      <div class="actions"><a class="btn btn--accent" href="${TEL}">${PHONE_SVG}Call ${PHONE}</a></div>
    </div>
    ${servicesBody}
  </div>
</section>
`;

const tileSpan = spans(shownTiles.length, perRow(shownTiles.length));
const tagged = shownTiles.some((x) => x.before_after) && !shownTiles.every((x) => x.before_after);
const workHtml = hasWork ? `
<section class="section section--dark" id="work">
  ${backdropImg}
  <div class="wrap">
    <div class="head-row reveal">
      <div class="head"><p class="eyebrow">Our work</p><h2>${th(A.work.heading)}</h2><p>${t(A.work.intro)}</p></div>
      <div class="actions"><a class="btn btn--accent" href="#request">${t(A.form.heading)}</a></div>
    </div>
    <div class="gallery g12 g12--pairs">
${shownTiles.map((x, i) => `      <figure class="shot reveal${tileSpan[i]}" style="--i: ${i % 4}"><div class="shot__media"><img${fit(x.photo)} src="${img[x.photo].file}" alt="${t(x.alt)}" width="${img[x.photo].w}" height="${img[x.photo].h}" loading="lazy" decoding="async"></div><figcaption>${tagged && x.before_after ? '<span class="tag">Before &amp; after</span>' : ""}<strong>${t(x.title)}</strong>${x.detail ? `<span>${t(x.detail)}</span>` : ""}</figcaption></figure>`).join("\n")}
    </div>
  </div>
</section>
` : `\n${todo("photos section removed. Fewer than 2 real job photos are left that the page does not already show (a photo shows once). Add a gallery when the client supplies more.")}\n`;

const STEP_ICONS = ["phone", "chat", "check", "star"];
const stepsHtml = `
<section class="section" aria-label="How it works">
  <div class="wrap">
    <div class="head head--center reveal"><p class="eyebrow">How it works</p><h2>Getting help is <em>simple</em></h2></div>
    <ol class="steps">
${A.steps.map((s, i) => `      <li class="step reveal" style="--i: ${i}"><span class="step__icon" aria-hidden="true">${icon(STEP_ICONS[i] || "check")}</span><span class="step__n">Step ${String(i + 1).padStart(2, "0")}</span><h3>${t(s.title)}</h3><p>${t(s.text)}</p></li>`).join("\n")}
    </ol>
  </div>
</section>
`;

// the about photos the page does not already show; none left, an AI or library picture of the trade drawn in ship
const aiAbout = aboutLeft.length ? null : extra("ai/about.webp");
if (aiAbout) todo(`no real photo is left for the about section that the page does not already show, so it carries ${isStock("about.webp") ? "a stock photo of the trade from Pixabay" : "an AI picture of the trade (no people in it)"}. Replace it with the client's own photo at launch.`);
const aboutPics = aboutLeft.length ? aboutLeft.map((x) => ({ ...img[x.n], cls: fit(x.n), alt: t(x.alt) })) : aiAbout ? [{ ...aiAbout, cls: "", alt: "" }] : [];
const aboutImg = (p) => `<img${p.cls} src="${p.file}" alt="${p.alt}" width="${p.w}" height="${p.h}" loading="lazy" decoding="async">`;
const aboutPhotos = aboutPics;
const aboutMedia = aboutPics.length
  ? `<div class="collage${aboutPics.length === 1 ? " collage--one" : ""}">
      <figure class="collage__main">${aboutImg(aboutPics[0])}</figure>
      ${aboutPics[1] ? `<figure class="collage__side">${aboutImg(aboutPics[1])}</figure>` : ""}
    </div>`
  : "";
const aboutHtml = `
<section class="section section--paper" id="about">
  <div class="wrap about${aboutPhotos.length ? "" : " about--text"}">
    ${aboutMedia.replace('<div class="collage', '<div class="reveal collage')}
    <div class="reveal" style="--i: 1">
      <p class="eyebrow">About ${NAME}</p>
      <h2>${th(A.about.heading, "box")}</h2>${F.description ? "" : `\n      ${todo("no owner description on the Google profile. Add the owner's own words when supplied.")}`}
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
// Cards in a row are stretched to the tallest one, and a review is quoted word for word, so its length cannot be
// evened out the way service text can. The rows are packed instead: every way of splitting the reviews into rows of
// two or three is tried, a row of two may split its width unevenly (the longer review takes the wider card), and the
// split whose cards come out the most nearly equal in height wins. No short review stands in a tall, empty card.
const reviewLen = (r) => r.text.replace(/\s*\n+\s*/g, " ").length;
const reviewPicks = picks.slice(0, 12);
// client: the reviews named on service pages are measured with the home page's, so their rows are packed the same way
const pageOnly = CLIENT ? [...new Set(services.flatMap((it) => it.page_reviews || []))].map((n) => R.find((r) => r.n === n)).filter((r) => r && !reviewPicks.includes(r)) : [];
const measured = [...reviewPicks, ...pageOnly];
// The real height of each review's text at each card width and each desktop width, from Chrome (scripts/measure.mjs).
// Without it (Chrome would not start) the letter count stands in, as it did before, and the layout check has the last word
const LINE = 27; // one line of review text, px
let textH = null;
try { textH = await reviewHeights({ texts: measured.map((r) => reviewText(r.text)), tplDir: TPL, type: look.type }); }
catch (e) { console.error(`review heights were not measured (${String(e.message || e).slice(0, 120)}); rows packed by letter count`); }
const pickAt = new Map(measured.map((r, i) => [r, i]));
const guessLines = (r, span) => Math.ceil(reviewLen(r) / Math.min(80, 11.2 * span - 10)); // letters to a desktop line at that span
const ROW_SPANS = { 1: [[12]], 2: [[6, 6], [5, 7], [7, 5], [4, 8], [8, 4]], 3: [[4, 4, 4]] };
// how far apart the tallest and the shortest text of a row are, px, at the width where they are furthest apart
const rowGap = (row, sp) => {
  const apart = (h) => Math.max(...h) - Math.min(...h);
  return textH ? Math.max(...REVIEW_WIDTHS.map((w) => apart(row.map((r, i) => textH[w][sp[i]][pickAt.get(r)])))) : apart(row.map((r, i) => guessLines(r, sp[i]) * LINE));
};
// Two lines apart is the most a row may be: the short card then has 54px blank above its footer. A third line makes it
// 82px, a half empty box, and the layout check stops the build (over 72px with the footer's own 16px)
const MAX_GAP = 2 * LINE + 2;
const rowFit = (row) => ROW_SPANS[row.length].map((sp) => {
  const gap = rowGap(row, sp);
  return { spans: sp, gap, cost: (gap / LINE) ** 2 + (Math.max(...sp) - Math.min(...sp)) * 0.05 + (gap > MAX_GAP ? 1000 : 0) };
}).sort((a, b) => a.cost - b.cost)[0];
const packReviews = (list) => {
  const n = list.length, memo = new Map();
  const solve = (mask) => {
    if (memo.has(mask)) return memo.get(mask);
    const free = list.map((_, i) => i).filter((i) => !(mask & (1 << i)));
    if (!free.length) return { cost: 0, rows: [] };
    let best = null;
    const tryRow = (idx) => {
      if (free.length - idx.length === 1) return; // never one review alone on the last row
      const fit = rowFit(idx.map((i) => list[i])), next = solve(idx.reduce((m, i) => m | (1 << i), mask));
      const cost = fit.cost + 0.75 + next.cost; // a little for each row, so equal splits take the fewer rows
      if (!best || cost < best.cost) best = { cost, rows: [{ idx, spans: fit.spans, gap: fit.gap }, ...next.rows] };
    };
    if (free.length === 1) tryRow(free);
    for (let j = 1; j < free.length; j++) {
      tryRow([free[0], free[j]]);
      for (let k = j + 1; k < free.length; k++) tryRow([free[0], free[j], free[k]]);
    }
    memo.set(mask, best);
    return best;
  };
  return solve(0).rows;
};
// When no packing keeps every row within two lines (a test build of a pool service stopped on this on 2026-11-10: a 31
// letter review had only 200 letter ones to sit beside), the shortest review of the worst row is left out of the grid
// and the rest are packed again. It can still close the page as the closing quote. Only with measured heights: a guess
// is not sure enough to drop a real review on.
const evenReviews = (all) => {
  let list = all.slice();
  for (;;) {
    const rows = packReviews(list);
    const worst = textH ? rows.filter((row) => row.gap > MAX_GAP).sort((a, b) => b.gap - a.gap)[0] : null;
    // the row holding the best ranked review comes first; each card knows its span and its place in the row
    if (!worst || list.length < 2) return rows.sort((a, b) => a.idx[0] - b.idx[0]).flatMap((row) => row.idx.map((i, col) => ({ r: list[i], span: row.spans[col], col })));
    const out = worst.idx.map((i) => list[i]).sort((a, b) => reviewLen(a) - reviewLen(b))[0];
    list = list.filter((r) => r !== out);
  }
};
const reviewCards = evenReviews(reviewPicks);
// Google's G, as the reference sites mark each review (attribution only)
const GOOGLE_G = `<svg class="review__g" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : ` &middot; ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const reviewCard = ({ r, span, col }) => `      <blockquote class="review reveal s${span}" style="--i: ${col}">
        <p class="stars" aria-hidden="true">${STARS}</p>
        <p>&ldquo;${reviewText(r.text)}&rdquo;</p>
        <footer><span class="review__who" aria-hidden="true">${esc(r.first.charAt(0).toUpperCase())}</span><span class="review__by"><b>${esc(r.first)}</b><span>Google review${when(r.date)}</span></span>${GOOGLE_G}</footer>
      </blockquote>`;
const reviewsHtml = hasReviews ? `
<section class="section section--dark" id="reviews">
  ${backdropImg}
  <div class="wrap">
    <div class="head-row reveal">
      <div class="head"><p class="eyebrow">Reviews</p><h2>${th(A.reviews.heading)}</h2><p>${t(A.reviews.intro)}</p></div>
      <div class="actions"><a class="btn btn--accent" href="#feedback">Rate your experience</a></div>
    </div>
    ${F.tagCounts.length ? `<ul class="topics" aria-label="What customers mention">${F.tagCounts.slice(0, 6).map((x) => `<li>${esc(x.title.charAt(0).toUpperCase() + x.title.slice(1))}${x.count ? ` <b>${x.count}</b>` : ""}</li>`).join("")}</ul>` : ""}
    <div class="quotes g12">
${reviewCards.map(reviewCard).join("\n")}
    </div>
    <div class="reviews-cta"><a class="btn btn--ghost" href="${esc(hasMap)}" target="_blank" rel="noopener">Read the reviews on Google<span class="sr-only"> (opens in a new tab)</span></a></div>
  </div>
</section>
` : `\n${todo("reviews section removed. No review on the Google profile could be shown word for word. The rating funnel below stays.")}\n`;

// the review funnel: 4 or 5 stars open the Google review box straight away (app.js), and the link below only shows
// when the browser blocks that tab; 1 to 3 stars open the private form to the owner
const reasons = [...A.feedback.reasons.filter((x) => !/^something else$/i.test(x)), "Something else"];
const funnel = (h, feedbackId = "") => `    <div class="rate js-rate">
      <div class="rate__stars" role="group" aria-label="Rate ${NAME} from 1 to 5 stars">
${[1, 2, 3, 4, 5].map((n) => `        <button type="button" class="rate__star" data-rating="${n}" aria-label="${n} star${n > 1 ? "s" : ""}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/></svg></button>`).join("\n")}
      </div>
      <p class="rate__hint" aria-live="polite">Tap to rate</p>

      <div class="rate__go" data-panel="good" hidden>
        ${CLIENT ? `${comment("LUMEN-MARKER review-link: built from his Google place id")}\n        ` : ""}<a class="btn btn--accent btn--block js-rate-google" href="${esc(reviewLink)}" target="_blank" rel="noopener">Leave your review on Google<span class="sr-only"> (opens in a new tab)</span></a>
      </div>

      <div class="rate__panel" data-panel="bad" hidden>
        <${h}>We are sorry. What happened?</${h}>
        <p>This goes to the owner privately, not to Google.</p>
        ${feedbackId ? ghlBox(feedbackId, "Private feedback (1 to 3 stars)", 737) : `${CLIENT ? `${comment(`LUMEN-MARKER feedback-form: posts to lumen-mail as site ${slug}. Add his line to lumen-mail, or swap for his GoHighLevel form`)}\n        ` : ""}<form class="form js-lead-form" novalidate data-kind="feedback" data-success="Thank you for telling us. If you would rather talk, call ">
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
        </form>`}
      </div>
    </div>`;
const feedbackHtml = `
<section class="section section--paper" id="feedback">
  <div class="wrap">
    <div class="head head--center reveal">
      <p class="eyebrow">Used us before?</p>
      <h2>How did we do?</h2>
      <p>Tap a star to rate your experience.</p>
    </div>
${funnel("h3", GHL.feedback)}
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
else if (F.city && !CF.areas.length) faqs.push(["What areas do you cover?", `${F.city}, ${F.state} and nearby communities. Call ${F.phoneDisplay} to check your address.`]);
if (CF.areas.length) faqs.push(["What areas do you cover?", `${areaList}. Call ${F.phoneDisplay} to check your address.`]); // ruling R-7
// client: the after-hours line goes into the hours answer, before its closing "Call PHONE."
if (showAfterHours) {
  const tail = ` Call ${F.phoneDisplay}.`;
  if (!faqs[0][1].endsWith(tail)) fail("the hours answer no longer ends with the phone line");
  faqs[0][1] = `${faqs[0][1].slice(0, -tail.length)} ${AFTER_HOURS}${tail}`;
}
const faqHtml = `
<section class="section section--dark" id="faq">
  <div class="wrap faq-layout">
    <div class="head reveal">
      <p class="eyebrow">FAQ</p>
      <h2>Questions we get <em>asked</em></h2>
      <p>Anything not answered here, call us and ask.${F.all24 ? " Day or night." : ""}</p>
      <div class="hero__actions"><a class="btn btn--accent" href="${TEL}">${PHONE_SVG}${PHONE}</a></div>
    </div>
    <div class="faq-list reveal" style="--i: 1">
${faqs.map(([q, a]) => `      <details class="faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n")}
${A.faq.map((f) => `      <details class="faq"><summary>${t(f.q)}</summary><p>${t(f.a)}</p></details>`).join("\n")}${!showStreet && !F.city && !CF.areas.length ? `\n      ${todo('no service area on the Google profile, so no "what areas do you cover" answer. Add one when the client confirms it.')}` : ""}
    </div>
  </div>
</section>
`;

// the map shows the shop's street, or the town alone for a business that works from home or keeps its address off Google
const mapQuery = showStreet ? `${F.street}, ${F.city}, ${F.state} ${F.postalCode || ""}`.trim() : F.city ? `${F.city}, ${F.state}` : "";
const infoRows = [`<div class="info"><dt>Phone</dt><dd><a class="phone" href="${TEL}">${PHONE}</a></dd></div>`];
if (showStreet) infoRows.push(`<div class="info"><dt>Address</dt><dd>${esc(F.street)}<br>${esc(`${F.city}, ${F.state} ${F.postalCode}`.trim())}</dd></div>`);
if (F.hours) infoRows.push(`<div class="info"><dt>Hours</dt><dd>${hourLines.map(esc).join("<br>")}${showAfterHours ? `<br>${AFTER_HOURS}` : ""}</dd></div>`);
if (CF.emergency && !F.all24 && !F.hours) infoRows.push(todo("his form says he takes after-hours calls, but there are no hours to show, so the after-hours line is left out. Add his hours, then the line."));
if (CF.areas.length) infoRows.push(`<div class="info"><dt>We cover</dt><dd>${esc(areaList)}</dd></div>`);
else if (!showStreet && F.city) infoRows.push(`<div class="info"><dt>We cover</dt><dd>${esc(`${F.city}, ${F.state} and nearby communities`)}</dd></div>`);
infoRows.push(todo(showStreet ? "no email on the Google profile. Add a row if the client supplies one."
  : F.city || CF.areas.length ? "no email or street address on the Google profile. Add rows if the client supplies them."
    : "no email, street address or service area on the Google profile. Add rows if the client supplies them."));
const contactHtml = `
<section class="section" id="contact">
  <div class="wrap contact">
    <div class="reveal">
      <div class="head"><p class="eyebrow">Contact</p><h2>${th(A.contact.heading)}</h2><p>${t(A.contact.text)}</p></div>
      <dl class="rows-info">
        ${infoRows.join("\n        ")}
      </dl>
      ${mapQuery ? `<div class="map"><iframe src="https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&amp;z=${showStreet ? 14 : 11}&amp;output=embed" title="Map of ${esc(mapQuery)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe><span class="map__tag">${showStreet ? "Find us" : "Where we work"}</span></div>
      <a class="btn btn--ink map-link" href="${esc(hasMap)}" target="_blank" rel="noopener">Open in Google Maps<span class="sr-only"> (opens in a new tab)</span></a>`
    : `<div class="area"><strong>${NAME}</strong><span>${t(A.descriptor)}</span><a class="btn btn--light" href="${esc(hasMap)}" target="_blank" rel="noopener">Open in Google Maps<span class="sr-only"> (opens in a new tab)</span></a></div>`}
    </div>
    <div class="card-form reveal" style="--i: 1">
      <h3>Request a callback</h3>
      <p>${t(A.contact.card_text)}</p>
      ${quoteForm("c", A.contact.message_placeholder, "Request a callback")}
    </div>
  </div>
</section>
</main>
`;

const closerQuote = picks.filter((r) => r !== proof && r.text.length <= 220).sort((a, b) => a.text.length - b.text.length)[0];
// on a phone the name may wrap: the longest line of its most even split into up to three lines sets the size there
const closerLine = (() => {
  const w = F.name.split(/\s+/).map((x) => [...x].length), n = w.length;
  const len = (a, b) => w.slice(a, b).reduce((s, x) => s + x, 0) + Math.max(0, b - a - 1);
  let best = len(0, n);
  if (best <= 12) return best;
  for (let i = 1; i < n; i++) {
    best = Math.min(best, Math.max(len(0, i), len(i, n)));
    if (len(0, n) > 26) for (let j = i + 1; j < n; j++) best = Math.min(best, Math.max(len(0, i), len(i, j), len(j, n)));
  }
  return best;
})();
// a service page closes without the quote: the same review on every service page would break the two page limit
const closerBand = (quote) => `
<section class="closer" aria-label="Get started">
  <div class="wrap reveal">
    <p class="eyebrow">${t(A.closer.heading)}</p>
    <h2 class="closer__name" style="--chars: ${Math.min(28, [...F.name].length)}; --chars-sm: ${closerLine}">${NAME}</h2>
    <p>${t(A.closer.text)}</p>
    <div class="actions"><a class="btn btn--light" href="#request">${t(A.form.heading)}</a><a class="btn btn--ghost" href="${TEL}">${PHONE_SVG}${PHONE}</a></div>
    ${quote ? `<blockquote><p>&ldquo;${reviewText(quote.text)}&rdquo;</p><footer>${esc(quote.first)} &middot; Google review</footer></blockquote>` : ""}
  </div>
</section>
`;
const closer = closerBand(closerQuote);

const company = [...(hasWork ? [["#work", "Our work"]] : []), ["#about", "About"], ...(hasReviews ? [["#reviews", "Reviews"]] : []), ["#faq", "FAQ"], ["#contact", "Contact"]];
const footer = `
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      ${logo && lightHeader ? `<a class="brand" href="./" aria-label="${NAME}, home"><span class="brand__text"><span class="brand__name">${NAME}</span><span class="brand__sub">${t(A.trade)}</span></span></a>` : brand()}
      <p class="footer-blurb">${t(A.footer)}</p>
      <a class="footer-phone" href="${TEL}">${PHONE}</a>
      <div class="footer-actions"><a class="btn btn--accent" href="#request">${t(A.form.heading)}</a></div>
    </div>
    <div>
      <h3 class="footer-h">Services</h3>
      <ul class="footer-list">
${services.map((c, i) => `        <li><a href="${CLIENT ? `${pages[i]}/` : "#services"}">${t(c.title)}</a></li>`).join("\n")}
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
      ${F.hours && !F.all24 ? `<table class="hours"><tbody>${groups.map((g) => `<tr><th scope="row">${esc(span(g, false))}</th><td>${esc(hrs(g.hours).replace(/^open 24 hours$/, "24 hours").replace(/^./, (c) => c.toUpperCase()))}</td></tr>`).join("")}</tbody></table>`
        : F.hours ? `<p>${["24 hours a day", "7 days a week"].map(esc).join("<br>")}</p>`
        : `<ul class="footer-list"><li><a href="${TEL}">${PHONE}</a></li></ul>`}
    </div>
  </div>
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

// sections in order with their tone; a divider goes where a light section meets the dark (or brand colour) one under
// it, at most three on the page, the most visible first
const flow = [[servicesHtml, "dark"], [stepsHtml, "surface"], [workHtml, hasWork ? "dark" : null], [aboutHtml, "paper"], [reviewsHtml, hasReviews ? "dark" : null],
  [feedbackHtml, "paper"], [faqHtml, "dark"], [contactHtml, "surface"], [closer, "accent"]];
const tones = flow.filter(([, tone]) => tone);
const joints = [];
for (let i = 1; i < tones.length; i++) if (/surface|paper/.test(tones[i - 1][1]) && /dark|accent/.test(tones[i][1])) joints.push(i);
const keep = new Set(joints.sort((a, b) => (tones[a][0] === faqHtml) - (tones[b][0] === faqHtml)).slice(0, 3));
let bodyHtml = "";
for (const [html, tone] of flow) {
  const i = tones.findIndex(([h]) => h === html);
  if (keep.has(i)) bodyHtml += `\n${divider(tones[i - 1][1], tone === "accent" ? "accent" : "ink")}\n`;
  bodyHtml += html;
}
const index = head + header + hero + band + bodyHtml + footer;

// ---------- review page: the link the owner texts after a job ----------
const reviewPage = `<!DOCTYPE html>
${htmlTag()}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${lightHeader ? "#FFFFFF" : "#0F1318"}">
<title>How did we do? | ${NAME}</title>
<link rel="preload" href="../assets/fonts/${TYPES[look.type]}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../styles/tokens.css">
<link rel="stylesheet" href="../styles/styles.css">
</head>

<body class="is-review">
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
${funnel("h2", GHL.feedback)}
    </div>
    <p class="review-note">Questions? Call or text <a href="${TEL}">${PHONE}</a>.</p>
  </div>
</section>
</main>

<script src="../scripts/app.js"></script>
</body>
</html>
`;

// ---------- client build: the page Cloudflare answers every wrong address with ----------
// It can open at any depth, on the draft (under /SLUG/) or live, so a small script makes every link on it start from the
// site's own root before anything loads. Its buttons sit in footer-actions because the template hides hero__actions on
// phones, and it has no skip link because that would leave the page once the links start from the root
const notFoundPage = !CLIENT ? "" : `<!DOCTYPE html>
${htmlTag()}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<script>(function () { var m = location.pathname.match(/^\\/${slug}(?=\\/)/), b = document.createElement("base"); b.setAttribute("href", (m ? m[0] : "") + "/"); document.head.appendChild(b); })();</script>
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${lightHeader ? "#FFFFFF" : "#0F1318"}">
<title>Page not found | ${NAME}</title>
<link rel="preload" href="assets/fonts/${TYPES[look.type]}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="styles/tokens.css">
<link rel="stylesheet" href="styles/styles.css">
</head>
${header.replace('<a class="skip-link" href="#main">Skip to content</a>\n', "")}
<main id="main">
<section class="hero hero--plain">
  <div class="wrap hero__grid">
    <div>
      <p class="eyebrow">Page not found</p>
      <h1>That page is not here</h1>
      <p class="hero__sub">The link may be old or mistyped. Call or text us, or head back to the home page.</p>
      <div class="footer-actions">
        <a class="btn btn--accent" href="./">Go to the home page</a>
        <a class="btn btn--ghost" href="${TEL}">${PHONE_SVG}Call ${PHONE}</a>
      </div>
    </div>
  </div>
</section>
</main>
${footer}`;

// ---------- client build: a page for each service, and the sitemap when he has a web address ----------
// a service page sits one folder down, so its links to files, to home page sections and to other service pages go up one
const rebase = (html) => html
  .replace(/\b(src|href)="(images|styles|scripts|assets)\//g, '$1="../$2/')
  .replace(/href="\.\/"/g, 'href="../"')
  .replace(/href="#(?!request"|main")/g, 'href="../#')
  .replace(new RegExp(`href="(${pages.join("|")})/"`, "g"), 'href="../$1/"');
const servicePages = !CLIENT ? [] : services.map((it, i) => {
  const pg = pages[i];
  // the hero shows the card's own real photo only when the home page shows it on that card
  const pic = svcPic[i] && !svcPic[i].ai ? svcPic[i] : null;
  const pageTitle = titled(it.title);
  // the schema Google reads for this page, only with the client's web address (no ratings, reviews or FAQ, ever)
  const plainTitle = sub(it.title).replace(/[[\]]/g, "");
  const pageLd = BASE ? `${jsonLd({ "@context": "https://schema.org", "@type": "Service", name: plainTitle, serviceType: plainTitle, provider: { "@id": `${BASE}#business` }, areaServed: ld.areaServed, url: `${BASE}${pg}/` })}
${jsonLd({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: BASE }, { "@type": "ListItem", position: 2, name: plainTitle, item: `${BASE}${pg}/` }] })}
` : "";
  // what the job includes: the lines written for this page, else the card's bullets
  const points = it.page_points && it.page_points.length ? it.page_points : it.bullets;
  // the service before this one and the one after it, going round the list
  const near = [(i + services.length - 1) % services.length, (i + 1) % services.length].filter((n, k, all) => n !== i && all.indexOf(n) === k);
  const nearLinks = near.map((n) => `<a href="../${pages[n]}/">${t(services[n].title)}</a>`).join(" and ");
  const quoted = evenReviews((it.page_reviews || []).map((n) => R.find((r) => r.n === n)).filter(Boolean));
  const pageReviews = quoted.length ? rebase(`
<section class="section section--dark">
  ${backdropImg}
  <div class="wrap">
    <div class="head reveal"><p class="eyebrow">Reviews</p><h2>${th(A.reviews.heading)}</h2><p>${t(A.reviews.intro)}</p></div>
    <div class="quotes g12">
${quoted.map(reviewCard).join("\n")}
    </div>
  </div>
</section>
`) : "";
  const pageFaq = it.page_faq && it.page_faq.length ? `
<section class="section section--dark">
  <div class="wrap faq-layout">
    <div class="head reveal">
      <p class="eyebrow">FAQ</p>
      <h2>${t(it.title)} <em>questions</em></h2>
      <p>Anything not answered here, call us and ask.${F.all24 ? " Day or night." : ""}</p>
      <div class="hero__actions"><a class="btn btn--accent" href="${TEL}">${PHONE_SVG}${PHONE}</a></div>
    </div>
    <div class="faq-list reveal" style="--i: 1">
${it.page_faq.map((f) => `      <details class="faq"><summary>${t(f.q)}</summary><p>${t(f.a)}</p></details>`).join("\n")}
    </div>
  </div>
</section>
` : "";
  const page = `<!DOCTYPE html>
${htmlTag(it.title, pageTitle)}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="${lightHeader ? "#FFFFFF" : "#0F1318"}">
<title>${pageTitle} | ${NAME}</title>
<meta name="description" content="${t(it.text)}">
${BASE ? `<link rel="canonical" href="${BASE}${pg}/">\n<meta property="og:url" content="${BASE}${pg}/">` : ""}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${NAME}">
<meta property="og:title" content="${NAME} | ${pageTitle}">
<meta property="og:description" content="${t(it.text)}">
${shareImage ? `<meta property="og:image" content="${shareImage}">\n` : ""}<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="../assets/fonts/${TYPES[look.type]}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="../assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../styles/tokens.css">
<link rel="stylesheet" href="../styles/styles.css">
${pageLd}</head>
${rebase(header)}
<main id="main">
<section class="hero${pic ? "" : " hero--plain"}">
  ${pic ? `<img class="hero__media" src="../${pic.file}" alt="${t(it.alt || "")}" width="${pic.w}" height="${pic.h}" fetchpriority="high" decoding="async">\n  <span class="hero__scrim" aria-hidden="true"></span>` : ""}
  <div class="wrap hero__grid">
    <div class="reveal">
      <p class="eyebrow">${eyebrow}</p>
      <h1>${pageTitle}</h1>
      <p class="hero__sub">${t(it.text)}</p>
      <div class="hero__actions">
        <a class="btn btn--accent" href="#request">${t(A.form.heading)}</a>
        <a class="btn btn--ghost" href="${TEL}">${PHONE_SVG}Call ${PHONE}</a>
      </div>
    </div>
    <div class="quote-card reveal" id="request" style="--i: 2">
      <h2>${t(A.form.heading)}</h2>
      ${quoteForm("lead", A.form.message_placeholder, A.form.submit)}
    </div>
  </div>
</section>

<section class="section section--paper">
  <div class="wrap">
    <div class="head reveal">
      <p class="eyebrow">${t(A.services.eyebrow)}</p>
      <h2>${t(it.title)}</h2>
      <p>${t(it.page_lead)}</p>
      ${it.page_paragraphs.map((p) => `<p>${t(p)}</p>`).join("\n      ")}
      ${points.length ? `<ul class="ticks">${points.map((b) => `<li>${t(b)}</li>`).join("")}</ul>` : ""}
      ${nearLinks ? `<p>Also see ${nearLinks}.</p>` : ""}
    </div>
  </div>
</section>
${pageReviews}${stepsHtml}${pageFaq}
</main>
${closerBand(null)}
${rebase(footer)}`;
  return [pg, page];
});
// the home page and the service pages, each with the day it was built; never the review page or the 404 page
const builtOn = new Date().toISOString().slice(0, 10);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[BASE, ...pages.map((pg) => `${BASE}${pg}/`)].map((u) => `  <url><loc>${u}</loc><lastmod>${builtOn}</lastmod></url>`).join("\n")}
</urlset>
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
if (CLIENT) { // the private feedback form posts to lumen-mail as this site (scripts/client-config.mjs MAIL_URL)
  for (const [k, v] of [["var FEEDBACK_URL = 'https://lumen-demo-feedback.bsalama144.workers.dev';", `var FEEDBACK_URL = '${CC.MAIL_URL}';`],
    ["page: window.location.pathname, business: business(),", `site: ${JSON.stringify(slug)}, kind: 'feedback', hp: '', ms: Math.round(performance.now()), page: window.location.pathname, business: business(),`]]) {
    if (!js.includes(k)) fail(`app.js template changed: ${k} not found`);
    js = js.replace(k, v);
  }
}
// ---------- client build: his GoHighLevel forms, added to the site's own script and styles only when he has one ----------
const hasGhlForm = !!(GHL.quote || GHL.feedback);
if (hasGhlForm) js += `
// his GoHighLevel forms load once the page has shown, so they never hold it up. Each frame gets its address first, because
// GoHighLevel's script sizes the frames that have one when it starts. They start two animation frames after the load event:
// on a fast connection that event can come before the first paint. If it is held up, they start after 6 seconds. The
// private 1 to 3 star form gets its address when a star is picked, with the count for his alert. The build's own browser
// checks run on this machine's address, and they never open his real form
(function () {
  'use strict';
  var frames = [].slice.call(document.querySelectorAll('.ghl-form iframe[data-form-id]'));
  if (!frames.length || /^(127\\.0\\.0\\.1|localhost)$/.test(window.location.hostname)) return;
  var panel = document.querySelector('.rate__panel .ghl-form iframe[data-form-id]');
  var started = false, stars = 0;
  function address(frame) { return '${CC.GHL_FORM_URL}' + frame.getAttribute('data-form-id'); }
  function loadPrivate() {
    if (!panel || !stars) return;
    var src = address(panel) + '?stars=' + stars;
    if (panel.getAttribute('src') !== src) panel.src = src;
  }
  function start() {
    if (started) return;
    started = true;
    frames.forEach(function (frame) { if (frame !== panel) frame.src = address(frame); });
    loadPrivate();
    var embed = document.createElement('script');
    embed.src = '${CC.GHL_EMBED_URL}';
    document.body.appendChild(embed);
  }
  if (panel) document.querySelectorAll('.js-rate .rate__star').forEach(function (star) {
    star.addEventListener('click', function () {
      var n = Number(star.getAttribute('data-rating'));
      if (n >= 4) return;
      stars = n;
      if (started) loadPrivate();
    });
  });
  function afterPaint() { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(start, 0); }); }); }
  if (document.readyState === 'complete') afterPaint();
  else window.addEventListener('load', afterPaint);
  setTimeout(start, 6000);
})();
`;
// GoHighLevel draws each form as its own white card, and its script hides a form until it has measured it. So the form's
// place holds the form's height and shows white until the form is in, and the page does not jump. A form's height follows
// the width of its own box, wherever that box sits, so the room is set by that width. Measured on LG Depot's real forms on
// 18 Nov 2026 (every new sub-account is made from that snapshot): each height holds up to the next width measured
const GHL_ROOM = [[804, 831], [672, 851], [604, 871], [544, 891], [480, 931], [440, 971], [362, 1011], [336, 1031], [329, 1051], [318, 1091], [295, 1151], [270, 1191], [250, 1251], [240, 1271]];
const GHL_ROOM_PRIVATE = [[332, 725], [293, 754]];
const roomRules = (list, box) => list.map(([w, h]) => `@container (max-width: ${w - 0.02}px) { ${box} { --ghl-h: ${h}px; } }`).join("\n");
const GHL_STYLES = `
/* ---------- his GoHighLevel forms (quote, callback, private feedback) ---------- */
.ghl-form { container-type: inline-size; background: var(--c-surface); border-radius: var(--radius-sm); }
.ghl-form:has(iframe[style*="visibility: visible"]) { background: none; }
.ghl-form__room { --ghl-h: 811px; min-height: var(--ghl-h); }
.ghl-form iframe { display: block; min-height: var(--ghl-h); }
${roomRules(GHL_ROOM, ".ghl-form__room")}
.rate__panel .ghl-form__room { --ghl-h: 696px; }
${roomRules(GHL_ROOM_PRIVATE, ".rate__panel .ghl-form__room")}
.quote-card .ghl-form, .card-form .ghl-form { margin-top: var(--sp-5); }
.rate__panel .ghl-form { margin-top: var(--sp-4); }
.rate__panel:has(.ghl-form) { scroll-margin-top: var(--header-h); }
.ghl-form ~ .form__note { margin-top: var(--sp-4); }
`;
for (const d of ["review", "styles", "scripts", "assets/fonts"]) fs.mkdirSync(path.join(out, d), { recursive: true });
const keepPhone = (html) => {
  const b = html.indexOf("<body");
  return html.slice(0, b) + html.slice(b).split(/(<script[\s\S]*?<\/script>)/).map((part, k) => (k % 2 ? part
    : part.replace(/>([^<]+)</g, (m, txt) => `>${txt.split(PHONE).join(`<span class="nw">${PHONE}</span>`)}<`))).join("");
};
fs.writeFileSync(path.join(out, "index.html"), keepPhone(index));
fs.writeFileSync(path.join(out, "review", "index.html"), keepPhone(reviewPage));
if (CLIENT) fs.writeFileSync(path.join(out, "404.html"), keepPhone(notFoundPage));
for (const [pg, html] of servicePages) {
  fs.mkdirSync(path.join(out, pg), { recursive: true });
  fs.writeFileSync(path.join(out, pg, "index.html"), keepPhone(html));
}
if (CLIENT && BASE) fs.writeFileSync(path.join(out, "sitemap.xml"), sitemap);
fs.writeFileSync(path.join(out, "styles", "tokens.css"), tk);
fs.copyFileSync(path.join(TPL, "styles.css"), path.join(out, "styles", "styles.css"));
if (hasGhlForm) fs.appendFileSync(path.join(out, "styles", "styles.css"), GHL_STYLES);
fs.writeFileSync(path.join(out, "scripts", "app.js"), js);
// every font goes in (styles.css names them all; a browser fetches only the one the page uses)
for (const f of ["inter-var.woff2", ...Object.values(TYPES)]) fs.copyFileSync(path.join(TPL, "fonts", f), path.join(out, "assets", "fonts", f));

// every page names its style, script and picture files with a fingerprint of what is in them (?v=...). The site tells
// browsers to keep those files for 4 hours, so without it a phone that opened an earlier build keeps showing the old
// layout after a rebuild (Baraa still saw two logos on Jaii's after the 2026-11-10 deploy). Fonts never change and stay
// as they are, so their preload still matches the stylesheet
const stamp = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 10);
for (const page of ["index.html", path.join("review", "index.html"), ...(CLIENT ? ["404.html"] : []), ...servicePages.map(([pg]) => path.join(pg, "index.html"))]) {
  const f = path.join(out, page);
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/\b(src|href)="((?:\.\.\/)?(?:styles|scripts|images)\/[^"?#]+)"/g, (m, a, ref) => {
    const file = path.join(path.dirname(f), ref);
    return fs.existsSync(file) ? `${a}="${ref}?v=${stamp(file)}"` : m;
  }));
}

const summary = `fill ok: ${look.type} type, ${look.divider} dividers, ${order.length} photos${realLogo ? ", own logo" : artLogo ? ", AI logo" : mark ? ", AI logo picture" : ", name set as a logo"}${aiHero ? (isStock("hero.webp") ? ", stock hero" : ", AI hero") : ""}${allPhotos && svcStock ? `, ${svcStock} stock service photos` : ""}${aiAbout ? (isStock("about.webp") ? ", stock about photo" : ", AI about picture") : ""}, ${hasWork ? shownTiles.length + " tiles" : "no photo grid"}, ${reviewCards.length} reviews, ${services.length} services, accent ${ACC}`;
if (reportFile) fs.appendFileSync(reportFile, `\n## Fill (ship job)\n${summary}\nTODOs left on the page:\n${todos.map((x) => `- ${x}`).join("\n")}\n`);
console.log(summary);
if (CLIENT) {
  // what client-verify checks the folder against, and the note Baraa reads with the draft link
  fs.writeFileSync(path.join(dir, "site.json"), JSON.stringify({ slug, name: F.name, city: F.city, state: F.state, phoneTel: F.phoneTel, domain: CF.domain, pages, ...(hasGhlForm ? { forms: GHL } : {}) }, null, 1));
  fs.writeFileSync(path.join(dir, "note.txt"), CC.draftNote({ hoursFrom: CF.hoursFrom, hoursLines: F.hoursLines, areas: CF.areas, emergency: showAfterHours,
    domain: CF.domain, webAnswer: form.web_address, ownSent: own.sent, ownUsed: order.filter((n) => n <= own.kept).length, forms: GHL,
    phoneDisplay: F.phoneDisplay, phoneFrom: form.site_phone ? "site" : "google",
    flags: [...C.flags, ...C.dropped, ...todos] }));
}
