// Two looks at the live site in a real browser (Chrome on the GitHub runner, a phone-sized window):
// LOOK, a list of page paths: loads each and reads the robots tags the page itself carries once its scripts have run
// (a script that adds noindex would hide the page from Google; a form or map in a frame carries its own, which is fine).
// Where the page has a quote form of the site's own, it also tries that form as somebody on a computer would (quoteForm).
// CHAT_PATH: asks the chat one question from that page and prints the answer. The question is about hours: the answer must be the site's hours_reply from its facts
// file in lumen-chat, word for word (EXPECT, when it is given, is compared with it).
// It never types a phone number into the chat: a number typed there goes to the owner as a lead. The one it types into the
// quote form is made up and reaches nobody.
// Run it by hand: Actions, live check, Run workflow, folder name and a page path under "chat".
// Needs playwright-core in PW_DIR (the workflow installs it) and Chrome on the machine.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { canonicalOrigin, siteRoot } from "./live-check.mjs";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const folder = (process.env.FOLDER || "").trim();
const path = (process.env.CHAT_PATH || "").trim();
const look = (process.env.LOOK || "").split(",").map((p) => p.trim()).filter(Boolean);
const question = (process.env.QUESTION || "").trim() || "What are your hours?";
const expect = (process.env.EXPECT || "").trim();
const clean = (s) => s.replace(/\s+/g, " ").trim();

// The quote form of a client with no sub-account, filled in on a computer: a computer cannot open a text, so the request has
// to leave by email through lumen-mail. Until December 2026 these sites only showed "Call or text us at" there, and what
// people had typed went to nobody. The form's bot trap is filled in here, so lumen-mail checks the site, its address and the
// kind of mail, answers as it would a person, and emails nobody. A request without the trap in it is held back in the page.
async function quoteForm(page, p) {
  const form = page.locator('form.js-lead-form[data-kind="quote"]').first();
  if (!(await form.count())) return;
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1366, height: 650 });
  await form.evaluate((f) => {
    for (const n of ["hp", "hp_field"]) {
      let i = f.querySelector(`[name="${n}"]`);
      if (!i) { i = document.createElement("input"); i.type = "hidden"; i.name = n; f.appendChild(i); }
      i.value = "live check";
    }
    const real = window.fetch;
    window.__left = [];
    window.fetch = (url, options) => {
      let b = {};
      try { b = JSON.parse(options.body); } catch { /* not a form's request */ }
      window.__left.push({ to: new URL(url, location.href).host, kind: b.kind || "", trap: Boolean(b.hp) });
      return b.hp ? real(url, options) : Promise.reject(new Error("held back: the trap is not in it"));
    };
  });
  await form.locator('[name="name"]').fill("Live check");
  await form.locator('[name="phone"]').fill("(212) 555-0100");
  const button = form.locator('button[type="submit"]');
  await button.click();
  const status = form.locator(".js-form-status");
  await page.waitForFunction((b) => !b.disabled, await button.elementHandle(), { timeout: 30000 });
  await page.waitForTimeout(500);
  const left = await page.evaluate(() => window.__left);
  const says = clean(await status.innerText());
  const seen = await status.evaluate((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight; });
  const sent = left.length === 1 && left[0].kind === "quote" && left[0].trap && (await status.getAttribute("data-state")) === "ok";
  const what = left.length ? left.map((l) => `${l.kind || "a request"} to ${l.to}${l.trap ? "" : ", held back"}`).join("; ") : "nothing";
  console.log(`${p}: its quote form from a computer sends ${what}; the page then says "${says}"${seen ? "" : " (below the edge of a laptop window)"}${sent ? "" : "  <-- THE REQUEST REACHES NOBODY"}`);
  if (!sent) process.exitCode = 1;
  await page.setViewportSize(size);
}

async function main() {
  if (/\d[\d\s().-]{5,}\d/.test(question)) throw new Error("the question holds a number: a phone number typed into the chat is sent to the owner");
  const { folders: MAP } = JSON.parse(readFileSync(".github/deploy-map.json", "utf8"));
  const entry = MAP[folder];
  if (!entry || entry.mode === "worker") throw new Error(`"${folder}" is not a site folder in .github/deploy-map.json`);
  const origin = (process.env.ORIGIN || "").trim() || canonicalOrigin(readFileSync(join(siteRoot(folder, entry).dir, "index.html"), "utf8"));
  if (!origin) throw new Error("the home page has no canonical link, and ORIGIN is not set");

  const { chromium } = createRequire(join(process.env.PW_DIR || process.cwd(), "x.js"))("playwright-core");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await (await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 } })).newPage();
    for (const p of look) {
      const r = await page.goto(origin + p, { waitUntil: "load", timeout: 45000 });
      await page.waitForTimeout(4000);
      const own = await page.evaluate(() => [...document.querySelectorAll("meta[name]")].filter((m) => m.getAttribute("name").toLowerCase() === "robots").map((m) => m.content));
      const frames = page.frames().length - 1;
      const bad = own.some((c) => /noindex/i.test(c)) && !/^\/review(\/|\.html)?$/.test(p);
      console.log(`${p}: answered ${r.status()}; robots tags in the page itself after its scripts ran: ${own.length ? own.join(" | ") : "none"}; frames inside it: ${frames}${bad ? "  <-- NOINDEX" : ""}`);
      if (bad) process.exitCode = 1;
      await quoteForm(page, p);
    }
    if (!path) return;
    const seen = [];
    page.on("response", (r) => { if (/\/chat\.(js|css)|\/api\/(site|chat)/.test(r.url())) seen.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
    page.on("requestfailed", (r) => { if (/chat/.test(r.url())) seen.push(`FAILED ${r.url()} ${r.failure()?.errorText || ""}`); });
    page.on("pageerror", (e) => seen.push(`page error: ${String(e.message).slice(0, 160)}`));
    const res = await page.goto(origin + path, { waitUntil: "load", timeout: 45000 });
    console.log(`${origin}${path}: answered ${res.status()}`);
    const tags = page.locator('script[src*="/chat.js"]');
    console.log(`chat tags on the page: ${await tags.count()}; site: ${await tags.first().getAttribute("data-site")}`);
    // On a phone the newer sites open the chat from the bar pinned to the bottom (Call, Quote, Chat) and hide the
    // round button; the others, and every site on a computer, show the round button.
    const bubble = page.locator(".lmc-bubble");
    const bar = page.locator(".mobile-bar .chat");
    await bubble.first().waitFor({ state: "attached", timeout: 20000 }).catch(() => {});
    const opener = (await bubble.first().isVisible().catch(() => false)) ? bubble.first() : bar.first();
    const which = opener === bar.first() || !(await bubble.first().isVisible().catch(() => false)) ? "the Chat button in the bottom bar" : "the round chat button";
    try {
      await opener.click({ timeout: 15000 });
    } catch (e) {
      // say what a visitor would meet: no button at all, or a button with something lying over it
      const count = await bubble.count();
      const box = count ? await bubble.first().boundingBox() : null;
      const over = box ? await page.evaluate(([x, y]) => { const n = document.elementFromPoint(x, y); return n ? `${n.tagName.toLowerCase()}.${n.className}` : "nothing"; }, [box.x + box.width / 2, box.y + box.height / 2]) : "";
      console.log(`requests: ${seen.join("; ") || "none seen"}`);
      throw new Error(`the chat could not be opened: ${count} round button(s) on the page${box ? `, at ${Math.round(box.x)},${Math.round(box.y)} size ${Math.round(box.width)}x${Math.round(box.height)}, under ${over}` : ", not shown"}; Chat buttons in the bottom bar: ${await bar.count()}`);
    }
    console.log(`opened with: ${which}`);
    await page.locator(".lmc-input").waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    const before = await page.locator(".lmc-msg-bot").count();
    await page.locator(".lmc-input").fill(question);
    await page.locator(".lmc-send").click();
    await page.waitForFunction((n) => document.querySelectorAll(".lmc-msg-bot").length > n && !document.querySelector(".lmc-typing"), before, { timeout: 60000 });
    const answer = clean(await page.locator(".lmc-msg-bot").last().innerText());
    console.log(`requests: ${seen.join("; ")}`);
    console.log(`asked: ${question}`);
    console.log(`answer: ${answer}`);
    if (expect) {
      const same = answer === clean(expect);
      console.log(`the same as the hours reply in his facts file: ${same ? "yes" : "NO"}`);
      if (!same) { console.log(`wanted: ${clean(expect)}`); process.exitCode = 1; }
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(`FAILED: ${e.message.split("\n")[0]}`); process.exit(1); });
