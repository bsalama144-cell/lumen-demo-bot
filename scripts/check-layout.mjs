// Serves <parent>/<slug> and fails when a row of boxes on the homepage stands uneven. A grid stretches every box in a
// row to the tallest one, so a box with less in it than its neighbours ships half empty unless something measures it.
// Three faults, each at a phone, a tablet and three desktop widths:
//   HOLE    a box with a blank gap inside it, above, between or under its content (over 72px and over a fifth of the box)
//   UNEVEN  boxes of one kind in a row that do not carry the same kind of content (one has a list or a picture, one has not)
//   RAGGED  boxes of one kind in a row that are not the same height
//   REPEAT  the same photo or picture shown twice on the page (Baraa, 2026-11-10: "never use a photo more than once");
//           the logo and the blurred backdrop behind the dark sections are not photos
// Usage: node check-layout.mjs <parentDir> <slug>
import { chromium } from "playwright";
import { fail, serve } from "./lib.mjs";

const WIDTHS = [390, 820, 1024, 1200, 1440];
const [parent, slug] = process.argv.slice(2);
const server = await serve(parent);
const port = server.address().port;
const browser = await chromium.launch({ channel: "chrome" }); // the Google Chrome already on the runner, no browser download
const errs = [];
for (const width of WIDTHS) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${port}/${slug}/`, { waitUntil: "load" });
  // the page as a visitor ends up seeing it: every section revealed, every lazy picture loaded, fonts in
  await page.evaluate(async () => {
    document.querySelectorAll(".reveal").forEach((e) => e.classList.add("is-in"));
    for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    scrollTo(0, 0);
    document.querySelectorAll("img").forEach((i) => { i.loading = "eager"; });
    await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
    await document.fonts.ready;
  });
  await page.waitForTimeout(400);
  const hits = await page.evaluate(() => {
    const out = [];
    const off = (e) => ["absolute", "fixed"].includes(getComputedStyle(e).position);
    const vis = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && cs.visibility !== "hidden" && cs.display !== "none"; };
    const boxed = (e) => { const cs = getComputedStyle(e); return cs.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(cs.borderTopWidth) > 0 || cs.backgroundImage !== "none"; };
    const kind = (e) => e.className.replace(/ s\d+| is-in/g, "");
    const where = (e) => e.closest("section[id], footer, header")?.id || e.closest("section, footer, header")?.className?.split(" ")[0] || "?";
    const name = (e) => `${e.tagName.toLowerCase()}.${[...e.classList].filter((c) => !/^(reveal|is-in|s\d+)$/.test(c)).join(".")}`;
    const LEAF = /^(P|H1|H2|H3|H4|A|LI|IMG|SVG|BUTTON|INPUT|TEXTAREA|SELECT|LABEL|SPAN|FIGURE|BLOCKQUOTE|IFRAME|PICTURE)$/i;
    for (const par of document.querySelectorAll("body *")) {
      if (!/grid|flex/.test(getComputedStyle(par).display) || !vis(par)) continue;
      const kids = [...par.children].filter((k) => vis(k) && !off(k));
      if (kids.length < 2) continue;
      const rows = new Map(); // children that start on the same line
      for (const k of kids) { const top = Math.round(k.getBoundingClientRect().top); rows.set(top, [...(rows.get(top) || []), k]); }
      for (const row of rows.values()) {
        if (row.length < 2) continue;
        for (const k of row) {
          if (!boxed(k)) continue;
          const leaves = [];
          const walk = (e) => {
            if (off(e) || !vis(e)) return;
            const ch = [...e.children].filter(vis);
            if (!ch.length || LEAF.test(e.tagName)) { const q = e.getBoundingClientRect(); leaves.push([q.top, q.bottom]); return; }
            ch.forEach(walk);
          };
          [...k.children].forEach(walk);
          if (!leaves.length) continue;
          leaves.sort((x, y) => x[0] - y[0]);
          const r = k.getBoundingClientRect();
          let cur = r.top, hole = 0;
          for (const [t0, b0] of leaves) { hole = Math.max(hole, t0 - cur); cur = Math.max(cur, b0); }
          hole = Math.max(hole, r.bottom - cur);
          if (hole > 72 && hole / r.height > 0.2) out.push(`HOLE ${Math.round(hole)}px of ${Math.round(r.height)} in #${where(k)} ${name(k)} "${(k.innerText || "").trim().slice(0, 30).replace(/\n/g, " ")}"`);
        }
        if (!row.every(boxed) || !row.every((k) => kind(k) === kind(row[0]))) continue;
        const sig = (k) => ["ul", "img", "a.btn", "a.more", "p"].map((s) => (k.querySelector(s) ? 1 : 0)).join("");
        const lis = row.map((k) => k.querySelectorAll("li").length);
        if (new Set(row.map(sig)).size > 1 || new Set(lis).size > 1) out.push(`UNEVEN row in #${where(row[0])} ${name(row[0])}: list items ${lis.join(",")}`);
        const hs = row.map((k) => Math.round(k.getBoundingClientRect().height));
        if (Math.max(...hs) - Math.min(...hs) > 8) out.push(`RAGGED row in #${where(row[0])} ${name(row[0])}: heights ${hs.join(",")}`);
      }
    }
    const seenPic = new Map();
    for (const i of document.querySelectorAll("main img")) {
      if (i.matches(".backdrop, .hero__logo, .quote-card__logo, .brand__logo, .brand__mark") || !i.getAttribute("src")) continue;
      const file = new URL(i.getAttribute("src"), location.href).pathname.split("/").pop();
      seenPic.set(file, (seenPic.get(file) || 0) + 1);
    }
    for (const [file, n] of seenPic) if (n > 1) out.push(`REPEAT ${file} shows ${n} times on the page`);
    return [...new Set(out)];
  });
  for (const h of hits) errs.push(`${width}px: ${h}`);
  await page.close();
}
await browser.close(); server.close();
if (errs.length) fail(`uneven boxes: ${errs.slice(0, 6).join("; ")}${errs.length > 6 ? `; and ${errs.length - 6} more` : ""}`);
console.log("layout ok");
