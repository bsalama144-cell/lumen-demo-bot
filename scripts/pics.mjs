// Takes 3 small JPEG pictures of a demo for the demo text: the top with the request form, the services, the reviews.
// GoHighLevel's Auto Demo: Send puts them on the "here it is:" text above the link, for owners who won't tap a link
// (Baraa, 2026-12-19: "the hero page, and then ... the service page, and then whatever else the third picture should
// be"). The reviews are the third: his own customers' words, under his name, are what make the site read as his.
// Usage:
//   node pics.mjs <parentDir> <slug> <outDir>   serves <parentDir>/<slug> on this machine (ship job, backfill)
//   node pics.mjs <pageUrl> <outDir>            a live page, like https://demo.lumennyc.studio/slug/
// Writes <outDir>/1.jpg, 2.jpg, 3.jpg. Each stays under MAX bytes: AT&T takes about 0.6 MB per picture text
// (HighLevel help: "How To Attach Files to MMS Using Custom Values", MMS size table), and 3 go in one text.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fail, serve } from "./lib.mjs";

// Each picture takes the first of its sections the page has and no earlier picture took. Section ids are the
// template's (Joe's build uses the same); a demo drops a section nothing real could fill.
export const PLAN = [["top"], ["services", "work", "about"], ["reviews", "work", "about"]];
export const MAX = 190 * 1024;

// the section id for each picture, given the ids the page has; fewer than 3 means the page is missing sections
export function pickShots(has) {
  const used = new Set();
  for (const ids of PLAN) {
    const id = ids.find((c) => has.includes(c) && !used.has(c));
    if (id) used.add(id);
  }
  return [...used];
}

async function main(args) {
  let url, out, server;
  if (args.length === 3) {
    const [parent, slug] = args;
    out = args[2];
    server = await serve(parent);
    url = `http://127.0.0.1:${server.address().port}/${slug}/`;
  } else if (args.length === 2) {
    [url, out] = args;
  } else fail("usage: node pics.mjs <parentDir> <slug> <outDir>  or  node pics.mjs <pageUrl> <outDir>");

  fs.mkdirSync(out, { recursive: true });
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome" }); // the Google Chrome already on the runner, no browser download
  try {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 })).newPage();
    await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    // walk down the page once so lazy images load, then back to the top
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 150)); }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(800);

    const has = await page.evaluate((ids) => ids.filter((id) => document.getElementById(id)), [...new Set(PLAN.flat())]);
    const shots = pickShots(has);
    let n = 0;
    for (const id of shots) {
      await page.evaluate((sel) => {
        document.documentElement.style.scrollBehavior = "auto";
        // the top shot keeps the header; section shots hide the header and anything fixed to the screen
        for (const el of document.querySelectorAll("body *")) {
          const pos = getComputedStyle(el).position;
          const isHeader = el.tagName === "HEADER" && (pos === "sticky" || pos === "fixed");
          if (pos === "fixed" || isHeader) el.style.visibility = sel === "top" ? "" : "hidden";
        }
        if (sel === "top") return window.scrollTo(0, 0);
        // a section shot starts a little above the section's first words, not at its empty top band, so more of
        // the section (the cards under its heading) fits in the picture
        const sec = document.getElementById(sel);
        const top = sec.getBoundingClientRect().top + window.scrollY;
        let first = Infinity;
        for (const el of sec.querySelectorAll("*")) {
          if (el.childElementCount || !el.textContent.trim()) continue;
          const r = el.getBoundingClientRect();
          if (r.height) first = Math.min(first, r.top + window.scrollY);
        }
        window.scrollTo(0, Number.isFinite(first) ? Math.max(top, first - 48) : top);
      }, id);
      await page.waitForTimeout(700);
      n += 1;
      const file = path.join(out, `${n}.jpg`);
      for (const q of [70, 60, 50, 40, 30]) {
        await page.screenshot({ path: file, type: "jpeg", quality: q });
        if (fs.statSync(file).size <= MAX) break;
      }
      if (fs.statSync(file).size > MAX) fail(`picture ${n} (#${id}) is still over ${MAX} bytes`);
      console.log(`pics: ${n}.jpg from #${id}, ${fs.statSync(file).size} bytes`);
    }
    if (n < 3) {
      for (const f of ["1.jpg", "2.jpg", "3.jpg"]) fs.rmSync(path.join(out, f), { force: true });
      fail(`only ${n} pictures; the page is missing sections`);
    }
    console.log("pics ok");
  } finally {
    await browser.close();
    if (server) server.close();
  }
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) await main(process.argv.slice(2));
