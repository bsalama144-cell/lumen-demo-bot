// 22 Dec 2026: "GET A FREE ESTIMATE" in the wide and serif types is wider than its half of the call bar on a phone, so it
// breaks onto two lines, and the two lines sat jammed against the button's left edge: 4 of the last 48 demos, on the
// first screen a prospect sees. Its words now sit in the middle, with room on both sides.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, ANSWER, makeFixture, demoBuild, runNode, needChrome } from "./helpers/fixture.mjs";
import { serve } from "../scripts/lib.mjs";

const DIR = path.join(ROOT, "work/bar-label");

test("the words on the call bar sit in the middle of their button, on one line or two", async (t) => {
  if (!needChrome(t)) return;
  const { chromium } = await import("playwright");
  fs.rmSync(DIR, { recursive: true, force: true });
  await makeFixture(DIR);
  const { fast } = demoBuild(ROOT, DIR);
  const site = path.join(DIR, "site");
  const pages = [["wide", "Get a free estimate"], ["serif", "Get a free estimate"], ["wide", "Get a free quote"], ["heavy", "Get a quote"], ["condensed", "Request an estimate"]];
  for (const [i, [type, heading]] of pages.entries()) {
    const f = path.join(fast, "answer.json"), a = JSON.parse(fs.readFileSync(f, "utf8"));
    a.look = { ...ANSWER.look, type };
    a.form.heading = heading;
    fs.writeFileSync(f, JSON.stringify(a));
    const slug = `${type}${i}`;
    const r = runNode(path.join(ROOT, "scripts/fill.mjs"), [fast, path.join(site, slug), slug, path.join(DIR, "REPORT.md")], { cwd: DIR });
    assert.equal(r.status, 0, r.stderr);
  }
  const server = await serve(site);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const slug of fs.readdirSync(site)) for (const width of [320, 360, 390, 430]) {
      const page = await (await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true })).newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/${slug}/`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const bar = await page.evaluate(() => [...document.querySelectorAll(".mobile-bar a")].map((e) => {
        const box = e.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(e);
        const words = range.getBoundingClientRect();
        return { label: e.textContent.trim(), left: words.left - box.left, right: box.right - words.right, above: words.top - box.top, below: box.bottom - words.bottom };
      }));
      assert.equal(bar.length, 2);
      for (const b of bar) {
        const at = `"${b.label}" on ${slug} at ${width}px: ${Math.round(b.left)}px left, ${Math.round(b.right)}px right, ${Math.round(b.above)}px above, ${Math.round(b.below)}px below`;
        assert.ok(Math.abs(b.left - b.right) <= 4, `not in the middle: ${at}`);
        assert.ok(b.left >= 6 && b.right >= 6 && b.above >= 4 && b.below >= 4, `touches the button's edge: ${at}`);
      }
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
});
