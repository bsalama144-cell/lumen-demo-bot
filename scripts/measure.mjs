// Exact heights of the review texts, measured in Chrome with the template's own CSS and fonts, so fill.mjs can put
// reviews in rows without guessing. Guessing from the letter count is a line off either way for each card: a 481 letter
// review came out 7 lines where the guess said 8, a 168 letter one 7 where it said 6. A row is only even when the real
// heights say so, at every desktop width, not only the ones the layout check looks at.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const REVIEW_SPANS = [4, 5, 6, 7, 8, 12];
// reviews sit side by side from 1024px up; the page stops growing near 1280px
export const REVIEW_WIDTHS = [1024, 1060, 1100, 1152, 1200, 1280, 1440];

// texts: each review's paragraph, already HTML escaped. Returns heights[width][span][index] in pixels.
export async function reviewHeights({ texts, tplDir, type }) {
  if (!texts.length) return {};
  const pw = await import("playwright");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-measure-"));
  const browser = await pw.chromium.launch({ channel: "chrome" }); // the Google Chrome already on the runner, as in pics.mjs
  try {
    // the same files in the same places as a built demo, so the CSS finds its fonts
    fs.mkdirSync(path.join(tmp, "styles"));
    fs.mkdirSync(path.join(tmp, "assets", "fonts"), { recursive: true });
    for (const f of ["tokens.css", "styles.css"]) fs.copyFileSync(path.join(tplDir, f), path.join(tmp, "styles", f));
    for (const f of fs.readdirSync(path.join(tplDir, "fonts"))) fs.copyFileSync(path.join(tplDir, "fonts", f), path.join(tmp, "assets", "fonts", f));
    const cards = texts.flatMap((t, i) => REVIEW_SPANS.map((s) => `<blockquote class="review s${s}" data-i="${i}" data-s="${s}"><p class="stars">&#9733;&#9733;&#9733;&#9733;&#9733;</p><p class="js-text">&ldquo;${t}&rdquo;</p><footer><span class="review__by"><b>Name</b><span>Google review</span></span></footer></blockquote>`)).join("\n");
    fs.writeFileSync(path.join(tmp, "m.html"), `<!DOCTYPE html><html lang="en" data-type="${String(type).replace(/[^a-z]/g, "")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="styles/tokens.css"><link rel="stylesheet" href="styles/styles.css"></head><body><main><section class="section section--dark" id="reviews"><div class="wrap"><div class="quotes g12">\n${cards}\n</div></div></section></main></body></html>`);
    const page = await browser.newPage({ viewport: { width: REVIEW_WIDTHS[0], height: 900 } });
    await page.goto(`file://${path.join(tmp, "m.html")}`);
    await page.evaluate(() => document.fonts.ready);
    const out = {};
    for (const w of REVIEW_WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      const rows = await page.evaluate(() => [...document.querySelectorAll(".review")].map((q) => [+q.dataset.i, +q.dataset.s, q.querySelector(".js-text").getBoundingClientRect().height]));
      out[w] = {};
      for (const [i, s, h] of rows) (out[w][s] ||= [])[i] = h;
    }
    return out;
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
