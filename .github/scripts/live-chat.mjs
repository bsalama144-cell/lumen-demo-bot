// Two looks at the live site in a real browser (Chrome on the GitHub runner, a phone-sized window):
// LOOK, a list of page paths: loads each and reads the robots tags the page itself carries once its scripts have run
// (a script that adds noindex would hide the page from Google; a form or map in a frame carries its own, which is fine).
// CHAT_PATH: asks the chat one question from that page and prints the answer. The question is about hours: the answer must be the site's hours_reply from its facts
// file in lumen-chat, word for word (EXPECT, when it is given, is compared with it).
// It never types a phone number: a number typed into the chat goes to the owner as a lead.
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
