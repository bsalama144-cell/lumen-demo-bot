// Serves <parent>/<slug> and fails when words run out of the card, button or column they stand in, or off the screen, on a
// tablet or a computer. scripts/check-phone.mjs measures the same on a phone (CUT). Nothing did on a computer, so a
// client's e-mail address stood 40 to 85px out of its contact card on every laptop until 1 January 2027.
//   OUT   words wider than the box they stand in (the nearest part around them with a ground or side borders of its own)
//   EDGE  words past the edge of the screen
// Not measured: what the page hides on purpose (words for screen readers, a form's bot trap, a closed question), and words
// in a part that cuts or scrolls what does not fit (the running line of services).
// Usage: node check-box.mjs <parentDir> <slug>
import { chromium } from "playwright";
import { fail, serve } from "../scripts/lib.mjs";

const WIDTHS = [820, 1024, 1100, 1280];   // 1100: four cards start to stand in a row there, so they are at their narrowest
const [parent, slug] = process.argv.slice(2);
const server = await serve(parent);
const port = server.address().port;
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: WIDTHS[0], height: 900 } })).newPage();
await page.goto(`http://127.0.0.1:${port}/${slug}/`, { waitUntil: "load" });
// parts that fade or slide in as the page is scrolled are measured where they come to rest
await page.addStyleTag({ content: "*{animation:none!important;transition:none!important}.reveal{opacity:1!important;transform:none!important}" });
await page.evaluate(async () => { await document.fonts.ready; });
const seen = new Map();
for (const width of WIDTHS) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(150);
  const hits = await page.evaluate(() => {
    const out = [], W = document.documentElement.clientWidth;
    const where = (e) => { const s = e.closest("section, footer, header, main"); return s ? (s.id ? "#" + s.id : s.className.split(" ")[0] || s.tagName.toLowerCase()) : "the page"; };
    const name = (e) => e.tagName.toLowerCase() + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/)[0] : "");
    const clear = (c) => /^transparent$|, 0\)$/.test(c);
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = words.nextNode());) {
      const say = n.nodeValue.trim().replace(/\s+/g, " "), el = n.parentElement;
      if (!say || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName) || el.closest("svg")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const lines = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 2);
      if (!lines.length) continue;
      const left = Math.min(...lines.map((r) => r.left)), right = Math.max(...lines.map((r) => r.right));
      if (right <= 0) continue;   // put off the left of the screen on purpose
      let box = null, free = true, hidden = false;
      for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
        const s = getComputedStyle(a), r = a.getBoundingClientRect();
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) { hidden = true; break; }
        if (a.tagName === "DETAILS" && !a.open && !el.closest("summary")) { hidden = true; break; }
        const cuts = s.display !== "inline" && /hidden|clip|auto|scroll/.test(s.overflowX) && a !== document.body;
        if (cuts && r.width <= 2) { hidden = true; break; }   // for screen readers only
        if (cuts) free = false;
        const own = s.display !== "inline" && (!clear(s.backgroundColor) || s.backgroundImage !== "none" || (parseFloat(s.borderLeftWidth) > 0 && parseFloat(s.borderRightWidth) > 0));
        if (own && !box && free && a !== document.body) box = { e: a, r };
      }
      if (hidden) continue;
      const over = box ? Math.max(right - box.r.right, box.r.left - left) : 0, past = free ? Math.max(right - W, -left) : 0;
      const first = say.length > 44 ? say.slice(0, 44) + "..." : say;
      if (over > 1) out.push({ key: `OUT in ${where(el)}: "${first}" runs`, px: Math.round(over), end: `out of ${name(box.e)}` });
      else if (past > 1) out.push({ key: `EDGE in ${where(el)}: "${first}" runs`, px: Math.round(past), end: "past the edge of the screen" });
    }
    return out;
  });
  for (const h of hits) { const e = seen.get(h.key) || { ...h, px: 0, widths: new Set() }; e.px = Math.max(e.px, h.px); e.widths.add(width); seen.set(h.key, e); }
}
await browser.close();
server.close();
if (seen.size) fail(`words that do not stay in their box on a tablet or a computer:\n   ${[...seen.values()].map((e) => `${e.key} ${e.px}px ${e.end} (${[...e.widths].join(", ")}px)`).join("\n   ")}`);
console.log("box ok");
