// The lines of the launch checklist that need a real browser on the live site (Notion 05, Launch checklist), on a
// phone-sized window: the padlock, http going to https, the map, the quote form on each page, the star buttons, and the
// chat's answers to "Are you open at 2am?" and to a quote ask (the button that opens a text). It only looks and taps:
// it never types a name or a phone number and never sends a form. Run it by hand: Actions, clients bridge, job "probe".
import { createRequire } from "node:module";
import { join } from "node:path";
import { mkdirSync } from "node:fs";

const { chromium } = createRequire(join(process.env.PW_DIR, "x.js"))("playwright-core");
const domain = (process.env.DOMAIN || "").trim();
const pages = (process.env.PAGES || "/").split(",").map((p) => p.trim()).filter(Boolean);
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new Error("DOMAIN must be a bare domain");
const origin = `https://${domain}`;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
mkdirSync("shots", { recursive: true });
let bad = 0;
const line = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${what}`); };
const attempt = async (what, fn) => { try { await fn(); } catch (e) { line(false, `${what}: ${e.message.split("\n")[0]}`); } };

const browser = await chromium.launch({ channel: "chrome", headless: true });
const only = (process.env.CHAT || "").trim() === "only";
const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

if (!only) for (const start of [`http://${domain}/`, `http://www.${domain}/`, `https://www.${domain}/`]) await attempt(start, async () => {
  const p = await ctx.newPage(); await p.goto(start, { waitUntil: "domcontentloaded", timeout: 45000 });
  line(p.url() === `${origin}/`, `${start} opens ${p.url()}`); await p.close();
});

if (!only) for (const path of pages) await attempt(path, async () => {
  const p = await ctx.newPage(); const mixed = [];
  p.on("request", (r) => { if (r.url().startsWith("http://")) mixed.push(r.url()); });
  const r = await p.goto(origin + path, { waitUntil: "load", timeout: 45000 });
  const sec = await r.securityDetails();
  line(r.status() === 200 && !!sec && sec.validTo * 1000 > Date.now(), `${path} padlock: ${r.status()}, certificate for ${sec?.subjectName} by ${sec?.issuer}, good until ${sec ? new Date(sec.validTo * 1000).toISOString().slice(0, 10) : "none"}`);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  line(wide <= 0, `${path} no sideways scrolling (${wide}px over)`);
  const map = p.locator('iframe[src*="google.com/maps"]').first();
  if (await map.count()) {
    await map.scrollIntoViewIfNeeded(); await p.waitForTimeout(6000);
    const f = await (await map.elementHandle()).contentFrame();
    const tiles = await f.evaluate(() => document.querySelectorAll("img, canvas").length).catch(() => 0);
    line(tiles > 0, `${path} map drew (${tiles} pictures in it)`);
    await p.screenshot({ path: `shots/map${path.replace(/\W+/g, "-")}.png` });
  }
  const forms = p.locator('iframe[id^="inline-"]');
  const quote = forms.first();
  if (await quote.count()) {
    await quote.scrollIntoViewIfNeeded(); await p.waitForTimeout(3000);
    const f = await (await quote.elementHandle()).contentFrame();
    const text = clean(await f.locator("body").innerText());
    line(/send request|get|submit/i.test(text) && (await f.locator("input").count()) >= 2, `${path} quote form shows: ${text.slice(0, 90)}`);
    await p.screenshot({ path: `shots/form${path.replace(/\W+/g, "-")}.png` });
  }
  line(mixed.length === 0, `${path} nothing loads without the padlock${mixed.length ? `: ${mixed.slice(0, 3).join(" ")}` : ""}`);
  await p.close();
});

if (!only) for (const path of ["/", "/review/"]) {
  await attempt(`${path} 4 stars`, async () => {
    const p = await ctx.newPage(); await p.goto(origin + path, { waitUntil: "load", timeout: 45000 });
    const star = p.locator('button[aria-label^="4 star"]').first(); await star.scrollIntoViewIfNeeded();
    const [tab] = await Promise.all([ctx.waitForEvent("page", { timeout: 15000 }), star.click()]);
    await tab.waitForURL(/google/, { timeout: 20000 }).catch(() => {});
    line(/google\.com/.test(tab.url()), `${path} 4 stars opens ${tab.url().slice(0, 140)}`); await tab.close(); await p.close();
  });
  await attempt(`${path} 3 stars`, async () => {
    const p = await ctx.newPage(); await p.goto(origin + path, { waitUntil: "load", timeout: 45000 });
    const star = p.locator('button[aria-label^="3 star"]').first(); await star.scrollIntoViewIfNeeded(); await star.click(); await p.waitForTimeout(5000);
    let seen = "";
    for (const h of await p.locator('iframe[id^="inline-"]').elementHandles()) {
      if (!(await h.isVisible())) continue; const f = await h.contentFrame(); const t = clean(await f.locator("body").innerText().catch(() => ""));
      if (/better|happened|wrong/i.test(t)) seen = t;
    }
    line(!!seen, `${path} 3 stars opens the private form: ${seen.slice(0, 140)}`);
    await p.screenshot({ path: `shots/stars${path.replace(/\W+/g, "-")}.png` }); await p.close();
  });
}

if (process.env.CHAT !== "no") await attempt("chat", async () => {
  const p = await ctx.newPage(); await p.goto(origin + "/", { waitUntil: "load", timeout: 45000 });
  const bubble = p.locator(".lmc-bubble").first(); await bubble.waitFor({ state: "attached", timeout: 20000 }).catch(() => {});
  await ((await bubble.isVisible().catch(() => false)) ? bubble : p.locator(".mobile-bar .chat").first()).click({ timeout: 15000 });
  await p.locator(".lmc-input").waitFor({ timeout: 20000 }); await p.waitForTimeout(1500);
  p.on("response", async (r) => { if (/\/api\/chat/.test(r.url()) && r.request().method() === "POST") console.log(`      the chat's server answered ${r.status()}: ${clean(await r.text().catch(() => "")).slice(0, 220)}`); });
  p.on("requestfailed", (r) => { if (/chat/.test(r.url())) console.log(`      failed: ${r.url()} ${r.failure()?.errorText || ""}`); });
  for (const q of ["Are you open at 2am?", "I want a quote for a cracked windshield"]) {
    const n = await p.locator(".lmc-msg-bot").count();
    await p.locator(".lmc-input").fill(q); await p.locator(".lmc-send").click();
    // an answer, or the text button the chat falls back to when it has no answer
    await p.waitForFunction((k) => !document.querySelector(".lmc-typing") && (document.querySelectorAll(".lmc-msg-bot").length > k || [...document.querySelectorAll('a[href^="sms:"]')].some((x) => x.offsetParent)), n, { timeout: 60000 }).catch(() => console.log("      no answer in 60 seconds"));
    await p.waitForTimeout(1500);
    const answers = (await p.locator(".lmc-msg-bot").allInnerTexts()).slice(n).map(clean);
    console.log(`READ  chat asked "${q}": ${answers.join(" / ") || "no message"}`);
    await p.screenshot({ path: `shots/chat-${q.slice(0, 5).replace(/\W+/g, "-")}.png` });
  }
  const sms = await p.evaluate(() => [...document.querySelectorAll('a[href^="sms:"]')].filter((a) => a.offsetParent).map((a) => `${a.textContent.trim()} -> ${decodeURIComponent(a.getAttribute("href"))}`));
  line(sms.some((s) => /lmc|quote|text/i.test(s)), `chat's text button: ${sms.join(" | ") || "none"}`);
  await p.screenshot({ path: "shots/chat.png" }); await p.close();
});
await browser.close();
console.log(bad ? `${bad} line(s) failed` : "every line passed");
process.exitCode = bad ? 1 : 0;
