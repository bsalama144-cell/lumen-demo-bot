// Serves <parent>/<slug> and fails when the homepage is not right on a phone. Most people open a demo from a text, so the
// phone is the first view (Baraa, 2026-11-10). Checked at 360, 390 and 430px wide (320px for the sideways checks only):
//   LOGO     the logo shows once above the footer: in the header, which stays on screen, never again in the hero or form
//   CUT      words or a button run past the edge of the screen or out of their own box
//   HEADLINE the main headline starts in the top half of the first screen and is at least 26px; section headings 22px
//   SMALL    text under 13px anywhere, or body copy under 15px
//   TAP      a link, button or field a thumb cannot hit: under 44px tall or wide (links inside a sentence are exempt)
//   GAP      a blank stretch over 150px tall with nothing in it (a card counts as something right to its edge)
//   BARS     the header and the call bar together take over a fifth of the screen, or the call bar is missing
//   COVERED  the call bar sits on top of the last line of the footer
// Usage: node check-phone.mjs <parentDir> <slug>
import { chromium } from "playwright";
import { fail, serve } from "./lib.mjs";

const WIDTHS = [320, 360, 390, 430];
const [parent, slug] = process.argv.slice(2);
const server = await serve(parent);
const port = server.address().port;
const browser = await chromium.launch({ channel: "chrome" }); // the Google Chrome already on the runner, no browser download
const errs = [];
for (const width of WIDTHS) {
  const page = await (await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true })).newPage();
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
  await page.waitForTimeout(900); // the reveal transitions finish, so every box is measured where it comes to rest
  const hits = await page.evaluate((sideOnly) => {
    const out = [];
    const W = innerWidth, SCREEN = innerHeight;
    const cs = (e) => getComputedStyle(e);
    const vis = (e) => { const r = e.getBoundingClientRect(), c = cs(e); return r.width > 2 && r.height > 2 && c.visibility !== "hidden" && c.display !== "none" && +c.opacity > 0.05; };
    const shown = (e) => { for (let x = e; x && x !== document.documentElement; x = x.parentElement) if (cs(x).display === "none" || cs(x).visibility === "hidden") return false; return vis(e); };
    const fixed = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) if (cs(x).position === "fixed") return true; return false; };
    const say = (e) => (e.innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.tagName).trim().replace(/\s+/g, " ").slice(0, 28);
    const where = (e) => e.closest("section[id]")?.id || e.closest("section, footer, header")?.className?.split(" ")[0] || "page";
    const ownText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    const moving = (e) => e.closest(".ticker, .divider, .hp, .sr-only, .skip-link");

    // CUT: nothing runs past the screen edge or out of its own box
    for (const e of document.querySelectorAll("body *")) {
      if (!shown(e) || moving(e)) continue;
      const r = e.getBoundingClientRect();
      if ((ownText(e) || /^(A|BUTTON|INPUT|TEXTAREA|IMG)$/.test(e.tagName)) && !e.closest(".hero__media, .backdrop") && !/hero__media|backdrop/.test(e.className) && (r.right > W + 1 || r.left < -1)) out.push(`CUT past the screen edge in #${where(e)}: "${say(e)}" (${Math.round(r.left)} to ${Math.round(r.right)} of ${W})`);
      if (/^(H1|H2|H3)$/.test(e.tagName) || e.matches(".btn, .closer__name, .brand__name, .mobile-bar a")) { if (e.scrollWidth > e.clientWidth + 2) out.push(`CUT inside its box in #${where(e)}: "${say(e)}" (${e.scrollWidth} in ${e.clientWidth})`); }
    }
    if (sideOnly) return [...new Set(out)];

    // LOGO: once above the footer
    const logos = [...document.querySelectorAll(".brand__logo, .brand__mark, .brand__icon, .hero__logo, .lockup, .quote-card__logo")].filter((e) => !e.closest(".site-footer, .lockup") && shown(e));
    if (logos.length !== 1) out.push(`LOGO shows ${logos.length} times above the footer (${logos.map((e) => e.className.split(" ")[0]).join(", ") || "none"})`);
    else if (!logos[0].closest(".site-header")) out.push("LOGO is not in the header");

    // HEADLINE
    const h1 = document.querySelector("h1");
    if (!h1 || !shown(h1)) out.push("HEADLINE missing");
    else {
      const top = h1.getBoundingClientRect().top + scrollY, size = parseFloat(cs(h1).fontSize);
      if (top > SCREEN * 0.5) out.push(`HEADLINE starts ${Math.round(top)}px down, below the top half of the first screen`);
      if (size < 26) out.push(`HEADLINE is ${size}px, under 26px`);
    }
    for (const h of document.querySelectorAll("main h2")) if (shown(h) && !h.closest(".rate__panel, .closer") && parseFloat(cs(h).fontSize) < 22) out.push(`HEADLINE in #${where(h)} is ${parseFloat(cs(h).fontSize)}px, under 22px: "${say(h)}"`);

    // SMALL
    for (const e of document.querySelectorAll("body *")) {
      if (!ownText(e) || !shown(e) || moving(e)) continue;
      const size = parseFloat(cs(e).fontSize);
      if (size < 12.9) out.push(`SMALL text ${size}px in #${where(e)}: "${say(e)}"`);
      else if (e.tagName === "P" && size < 14.9 && e.closest("main") && !e.closest("footer, figcaption, .form, .consent, .rate, .proof, .closer blockquote") && !e.matches(".eyebrow, .step__n, .form__note, .rate__hint, .rate__note, .review-note")) out.push(`SMALL body copy ${size}px in #${where(e)}: "${say(e)}"`);
    }

    // TAP
    for (const e of document.querySelectorAll("a, button, summary, input, select, textarea")) {
      if (!shown(e) || moving(e) || e.closest("iframe")) continue;
      if (e.matches("input[type=checkbox], input[type=radio]") && e.closest("label")) continue; // the whole label is the target
      const p = e.parentElement;
      const inline = e.tagName === "A" && cs(e).display.startsWith("inline") && !cs(e).display.includes("flex") && !cs(e).display.includes("block") && [...p.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 2);
      if (inline) continue;
      const r = e.getBoundingClientRect();
      if (r.height < 43.5 || r.width < 43.5) out.push(`TAP target ${Math.round(r.width)}x${Math.round(r.height)} in #${where(e)}: "${say(e)}"`);
    }

    // GAP: the tallest blank run down the page
    const leaves = [];
    for (const e of document.querySelectorAll("body *")) {
      if (!shown(e) || fixed(e) || e.closest(".hp, .sr-only, .skip-link")) continue;
      if (e.matches(".hero__media, .backdrop, .hero__scrim")) continue;
      const r = e.getBoundingClientRect(), c = cs(e);
      // a card is something to look at right to its edge: a box with its own fill or border that is narrower than the screen
      const box = r.width < W - 8 && (c.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(c.borderTopWidth) > 0 || c.backgroundImage !== "none");
      const leaf = box || ownText(e) || /^(IMG|SVG|INPUT|TEXTAREA|SELECT|BUTTON|IFRAME)$/i.test(e.tagName) || e.matches(".divider, .ticker");
      if (!leaf) continue;
      leaves.push([r.top + scrollY, r.bottom + scrollY, e]);
    }
    leaves.sort((a, b) => a[0] - b[0]);
    let cur = 0;
    for (const [t0, b0, e] of leaves) {
      if (t0 - cur > 150) out.push(`GAP of ${Math.round(t0 - cur)}px with nothing in it above "${say(e)}" in #${where(e)}`);
      cur = Math.max(cur, b0);
    }

    // BARS and COVERED
    const head = document.querySelector(".site-header"), bar = document.querySelector(".mobile-bar");
    if (!bar || !shown(bar)) out.push("BARS the call bar is missing");
    else {
      const hh = head ? head.getBoundingClientRect().height : 0, bh = bar.getBoundingClientRect().height;
      if (hh + bh > SCREEN * 0.2) out.push(`BARS the header (${Math.round(hh)}px) and call bar (${Math.round(bh)}px) take over a fifth of the screen`);
      const last = [...document.querySelectorAll(".site-footer *")].filter((e) => ownText(e) && shown(e)).map((e) => e.getBoundingClientRect().bottom + scrollY).sort((a, b) => b - a)[0] || 0;
      if (last > document.documentElement.scrollHeight - bh - 8) out.push("COVERED the call bar sits on the last line of the footer");
    }
    return [...new Set(out)];
  }, width === 320);
  for (const h of hits) errs.push(`${width}px: ${h}`);
  await page.close();
}
await browser.close(); server.close();
if (process.env.ALL && errs.length) { console.log(errs.join("\n")); process.exit(1); } // ALL=1 lists every hit, for working on the template
if (errs.length) fail(`not right on a phone: ${errs.slice(0, 6).join("; ")}${errs.length > 6 ? `; and ${errs.length - 6} more` : ""}`);
console.log("phone ok");
