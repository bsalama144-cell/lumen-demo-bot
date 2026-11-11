// The name set as a logo, with no AI. A business with no logo of its own gets a lettered logo drawn by AI (aiart.mjs)
// when the free allowance can draw one. When it cannot (the allowance is used up, the filter refused the name, every try
// was misspelt) the page used to show a trade icon in a rounded tile beside the name, which reads as an app icon, not a
// logo (Baraa, 2026-11-09 and 2026-11-10: never that). This draws the logo instead: the name in the page's own display
// type, slanted, in chrome with a dark and a brand coloured outline, over a shape for the trade, the look of the drawn
// logos and of the reference sites' own. Chrome renders it from the template's font files, so it is never misspelt,
// never missing and costs nothing.
import fs from "node:fs";
import path from "node:path";

// look.type (fill.mjs) -> the template font, as styles.css declares it, and how far the lettering leans
const TYPE = {
  wide: { family: "Archivo", file: "archivo-var.woff2", face: "font-weight:100 900;font-stretch:62% 125%", weight: 900, stretch: "125%", skew: -11 },
  heavy: { family: "Anton", file: "anton.woff2", face: "font-weight:400", weight: 400, stretch: "100%", skew: -9 },
  condensed: { family: "Oswald", file: "oswald-var.woff2", face: "font-weight:500 700", weight: 700, stretch: "100%", skew: -9 },
  serif: { family: "DM Serif Display", file: "dmserif.woff2", face: "font-weight:400", weight: 400, stretch: "100%", skew: 0 },
};
// the shape behind the lettering, drawn for a 1000 x 400 box and stretched to the logo: it shows above, below and beside
// the name, the way the bolt, wave or roofline does in a drawn logo
const SHAPES = {
  bolt: '<polygon points="600,0 712,0 548,158 660,158 318,400 500,208 392,208"/>',
  wave: '<path d="M0,214 C110,120 250,120 370,196 S620,300 760,206 S930,120 1000,160 L1000,292 C930,256 850,270 760,330 C620,410 480,392 370,322 C250,250 110,262 0,340 Z"/>',
  leaf: '<path d="M30,330 C120,90 470,-10 970,36 C900,300 520,430 30,330 Z"/>',
  roof: '<path d="M10,168 L500,0 L990,168 L990,226 L500,60 L10,226 Z M70,368 L930,368 L930,400 L70,400 Z"/>',
  swoosh: '<path d="M0,250 L70,176 L1000,176 L940,300 C900,352 850,356 800,356 L60,356 C30,356 0,330 0,250 Z"/>',
};
// trade family (library.mjs) -> shape
const SHAPE_OF = { electrical: "bolt", plumbing: "wave", pool: "wave", pressure: "wave", cleaning: "wave", lawn: "leaf", tree: "leaf", roofing: "roof", home: "roof" };

// one line, or two split where they come out most even ("JAII'S MOBILE" over "DETAILING"); a line never ends on "and",
// "of", "the", "for" or "&"
export function logoLines(text) {
  const w = String(text || "").toUpperCase().split(/\s+/).filter(Boolean);
  if (w.length < 2) return [w.join(" ")];
  const small = /^(AND|OF|THE|FOR|&)$/;
  let best = null;
  for (let i = 1; i < w.length; i++) {
    if (small.test(w[i - 1])) continue;
    const d = Math.abs(w.slice(0, i).join(" ").length - w.slice(i).join(" ").length);
    if (!best || d < best[0]) best = [d, i];
  }
  if (!best) return [w.join(" ")];
  return [w.slice(0, best[1]).join(" "), w.slice(best[1]).join(" ")];
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? String(c) : "#1E5BD8");

// the page Chrome draws: each line three times over, a brand coloured ring, a dark edge inside it, then the chrome face
export function logoPage({ text, type, family, accent, light, fontsDir }) {
  const lines = logoLines(text);
  // the wide face sets a long line too long for a header, where the logo may be 12rem wide at most: it narrows with length
  const longest = Math.max(...lines.map((l) => l.length));
  const T = { ...(TYPE[type] || TYPE.condensed) };
  if (type === "wide") T.stretch = longest <= 9 ? "125%" : longest <= 13 ? "100%" : "80%";
  const font = fs.readFileSync(path.join(fontsDir, T.file)).toString("base64");
  const shape = SHAPES[SHAPE_OF[family] || "swoosh"].replace(/\/>$/, ' vector-effect="non-scaling-stroke"/>'); // an even edge when the box stretches
  const A = hex(accent), L = hex(light);
  return `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: "${T.family}"; src: url("data:font/woff2;base64,${font}") format("woff2"); ${T.face}; }
html, body { margin: 0; background: transparent; }
body { padding: 60px; display: inline-block; }
.logo { position: relative; display: inline-block; padding: 22px 54px; }
.shape { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; transform: skewX(${T.skew}deg); filter: drop-shadow(0 0 5px ${A}); }
.lines { position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px; transform: skewX(${T.skew}deg); }
.line { position: relative; display: block; font-family: "${T.family}"; font-weight: ${T.weight}; font-stretch: ${T.stretch}; font-size: 74px; line-height: 1; letter-spacing: .012em; white-space: nowrap; }
.line b { display: block; font-weight: inherit; }
.ring, .edge { position: absolute; inset: 0; }
.ring { color: ${L}; -webkit-text-stroke: 15px ${L}; filter: drop-shadow(0 0 5px ${A}); }
.edge { color: #0A0D12; -webkit-text-stroke: 8px #0A0D12; }
.face { position: relative; background: linear-gradient(180deg, #FFFFFF 0%, #F1F4F8 24%, #C3CBD6 43%, #39424F 50%, #8792A2 56%, #D6DCE5 78%, #FFFFFF 100%); -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-stroke: 1.2px #FFFFFF; }
</style><div class="logo"><svg class="shape" viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L}"/><stop offset=".6" stop-color="${A}"/><stop offset="1" stop-color="${A}"/></linearGradient></defs><g fill="url(#g)" stroke="${L}" stroke-width="5" stroke-linejoin="round">${shape}</g></svg><div class="lines">${lines.map((l) => `<span class="line"><b class="ring">${esc(l)}</b><b class="edge">${esc(l)}</b><b class="face">${esc(l)}</b></span>`).join("")}</div></div>
<script>
document.fonts.ready.then(() => {
  // both lines set to one width, the shorter one larger, by at most 1.7 times so a short word never dwarfs the name
  const ls = [...document.querySelectorAll(".line")], w = ls.map((l) => l.getBoundingClientRect().width), W = Math.max(...w);
  ls.forEach((l, i) => { l.style.fontSize = 74 * Math.min(1.7, W / w[i]) + "px"; });
  document.title = document.fonts.check('${T.weight} 74px "${T.family}"') ? "ready" : "nofont";
});
</script>`;
}

// Draws the logo. Returns { data: WebP with a clear ground, w, h }, 240 pixels tall like a drawn logo (aiart.mjs).
export async function drawWordmark(opts) {
  if (!String(opts.text || "").trim()) throw new Error("no name to set");
  // playwright installs beside sharp while the ship job starts; give it a moment if this runs first
  let pw;
  for (let i = 0; ; i++) {
    try { pw = await import("playwright"); break; } catch (e) { if (i >= 120) throw new Error("playwright is not installed"); await new Promise((r) => setTimeout(r, 500)); }
  }
  const sharp = (await import("sharp")).default;
  const browser = await pw.chromium.launch({ channel: "chrome" }); // the Google Chrome already on the runner, as in pics.mjs
  try {
    const page = await browser.newPage({ viewport: { width: 2400, height: 900 }, deviceScaleFactor: 2 });
    await page.setContent(logoPage(opts));
    await page.waitForFunction(() => document.title === "ready" || document.title === "nofont", null, { timeout: 20000 });
    if ((await page.title()) !== "ready") throw new Error("the logo font did not load");
    // the lettering and the shape, with room for the ring and its glow
    const clip = await page.evaluate(() => {
      const r = [...document.querySelectorAll(".line, .shape")].map((e) => e.getBoundingClientRect());
      const x0 = Math.min(...r.map((b) => b.left)) - 20, y0 = Math.min(...r.map((b) => b.top)) - 20;
      const x1 = Math.max(...r.map((b) => b.right)) + 20, y1 = Math.max(...r.map((b) => b.bottom)) + 20;
      return { x: Math.max(0, x0), y: Math.max(0, y0), width: x1 - Math.max(0, x0), height: y1 - Math.max(0, y0) };
    });
    const png = await page.screenshot({ clip, omitBackground: true, type: "png" });
    const { data, info } = await sharp(png).trim({ threshold: 2 }).resize({ height: 240, width: 900, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90, alphaQuality: 100 }).toBuffer({ resolveWithObject: true }); // sharp writes no metadata
    return { data, w: info.width, h: info.height };
  } finally { await browser.close(); }
}
