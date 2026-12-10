// Serves <parent>/<slug> and fails when the bar at the top of the page does not hold what is in it. The page builder
// adds menu entries (Services, Service areas, Our work, About, Reviews, Contact), and a long business name beside a long
// menu is squeezed until it ends in three dots, which neither the phone check nor the layout check measures.
// Four faults, each at a phone, a tablet and three computer widths:
//   CUT      the business name, or the line under it, is cut short (it ends in three dots or loses a line)
//   SQUEEZED a part of the bar (the phone button's icon, the menu button) is pressed to nothing
//   WRAPPED  a menu entry, the phone number or the button's words break onto a second line
//   PAST     the bar's contents run past the screen edge
// Usage: node check-header.mjs <parentDir> <slug>
import { chromium } from "playwright";
import { fail, serve } from "../scripts/lib.mjs";

const WIDTHS = [390, 820, 1024, 1280, 1440];
const [parent, slug] = process.argv.slice(2);
const server = await serve(parent);
const port = server.address().port;
const browser = await chromium.launch({ channel: "chrome" });
const errs = [];
for (const width of WIDTHS) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${port}/${slug}/`, { waitUntil: "load" });
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.waitForTimeout(300);
  const hits = await page.evaluate(() => {
    const out = [];
    const head = document.querySelector(".site-header");
    if (!head) return ["no .site-header on the page"];
    const shown = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0; };
    const on = (e) => { for (let x = e; x && x !== head; x = x.parentElement) if (getComputedStyle(x).display === "none") return false; return true; };
    // lines of words: the boxes of the text itself, top to bottom; a box that starts under the one before it is a new line
    const lines = (e) => {
      const boxes = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { if (!n.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); boxes.push(...[...r.getClientRects()].filter((x) => x.width > 1)); }
      boxes.sort((x, y) => x.top - y.top);
      let count = 0, bottom = -Infinity;
      for (const x of boxes) { if (x.top >= bottom - 2) count++; bottom = Math.max(bottom, x.bottom); }
      return count;
    };
    const words = (e) => e.textContent.replace(/\s+/g, " ").trim().slice(0, 40);
    for (const sel of [".brand__name", ".brand__sub"]) {
      const e = head.querySelector(sel);
      if (!e || !on(e)) continue;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) out.push(`CUT "${words(e)}" is cut short in the bar at the top (${sel})`);
    }
    for (const e of head.querySelectorAll(".pill-phone svg, .nav-toggle, .brand img")) if (on(e) && !shown(e)) out.push(`SQUEEZED ${e.closest("a, button")?.className.split(" ")[0] || e.tagName.toLowerCase()} is pressed to nothing in the bar at the top`);
    for (const e of head.querySelectorAll(".nav > a, .nav__item > a, .pill-phone, .header-cta .btn")) if (on(e) && shown(e) && lines(e) > 1) out.push(`WRAPPED "${words(e)}" breaks onto ${lines(e)} lines in the bar at the top`);
    const wrap = head.querySelector(".wrap") || head;
    const edge = Math.max(...[...wrap.children].filter(shown).map((c) => c.getBoundingClientRect().right));
    if (edge > document.documentElement.clientWidth + 1) out.push(`PAST the bar at the top runs ${Math.round(edge - document.documentElement.clientWidth)}px past the screen edge`);
    return out;
  });
  for (const h of hits) errs.push(`${width}px: ${h}`);
  await page.close();
}
await browser.close();
server.close();
if (errs.length) fail(`the bar at the top:\n   ${[...new Set(errs)].join("\n   ")}`);
console.log("header ok");
