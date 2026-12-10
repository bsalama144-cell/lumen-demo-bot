// Serves <parent>/<slug> and fails when words on the page are too faint to read against what is behind them. The page
// builder puts its parts into a client's own design, and a button or a link drawn for a dark band can land on a light
// section (white words on white), which neither the phone check nor the layout check measures.
// Every piece of text is measured against the solid colour behind it, on a phone and on a computer: under 4.5 to 1
// is a hit. Not measured: words over a picture or a gradient, decoration marked aria-hidden (stars, the faint name
// across the footer), and what the page hides.
// Usage: node check-colour.mjs <parentDir> <slug>
import { chromium } from "playwright";
import { fail, serve } from "../scripts/lib.mjs";

const WIDTHS = [390, 1280];
const MIN = 4.5;
const [parent, slug] = process.argv.slice(2);
const server = await serve(parent);
const port = server.address().port;
const browser = await chromium.launch({ channel: "chrome" });
const seen = new Map();
for (const width of WIDTHS) {
  const phone = width < 600;
  const page = await (await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone })).newPage();
  await page.goto(`http://127.0.0.1:${port}/${slug}/`, { waitUntil: "load" });
  // parts that fade in as the page is scrolled are measured as they end up
  await page.addStyleTag({ content: "*{animation:none!important;transition:none!important}.reveal{opacity:1!important;transform:none!important}" });
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.waitForTimeout(250);
  const hits = await page.evaluate((MIN) => {
    const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const a = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 }; };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (["SCRIPT", "STYLE", "NOSCRIPT", "OPTION"].includes(el.tagName.toUpperCase()) || el.closest("svg, [aria-hidden='true']")) continue;
      const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(" ").trim();
      if (!txt) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || /rect\(0px/.test(cs.clip) || (cs.clipPath && cs.clipPath !== "none")) continue;
      let skip = false;
      const stack = [];
      for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (Number(s.opacity) < 0.05 || s.visibility === "hidden" || s.display === "none") { skip = true; break; }
        if (s.backgroundImage && s.backgroundImage !== "none") { skip = true; break; }
        const bg = parse(s.backgroundColor);
        if (bg && bg.a > 0) { stack.push(bg); if (bg.a >= 0.999) break; }
        // a picture laid behind the words by the part they sit in (a page top's photo, a band's backdrop)
        if (/\bhero\b|\bcloser\b|\bband\b/.test(String(a.className)) && a.querySelector(":scope > img, :scope > picture, :scope > .hero__media, :scope > .backdrop")) { skip = true; break; }
      }
      if (skip) continue;
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (const s of stack.reverse()) bg = over(s, bg);
      const fg0 = parse(cs.color);
      if (!fg0) continue;
      const fg = over(fg0, bg);
      const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const rgb = (c) => `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;
      if (ratio < MIN) out.push({ key: `${el.tagName.toLowerCase()}${String(el.className).trim() ? "." + String(el.className).trim().replace(/\s+/g, ".") : ""} "${txt.slice(0, 40)}"`, ratio: Math.round(ratio * 100) / 100, fg: rgb(fg), bg: rgb(bg) });
    }
    return out;
  }, MIN);
  for (const h of hits) { const e = seen.get(h.key) || { ...h, widths: new Set() }; e.widths.add(width); seen.set(h.key, e); }
  await page.close();
}
await browser.close();
server.close();
if (seen.size) fail(`words too faint to read (under ${MIN} to 1):\n   ${[...seen.values()].sort((a, b) => a.ratio - b.ratio).map((e) => `FAINT ${e.ratio} to 1: ${e.key}, ${e.fg} on ${e.bg} (${[...e.widths].join(" and ")}px)`).join("\n   ")}`);
console.log("colour ok");
