// Collects the photos a visitor sees on the Google Maps profile: the cover and the gallery (a logo, when the owner
// uploaded one, is among them). Profile pictures (".../a/..." links) are never taken: on this page they are reviewers'
// own pictures. The Apify scraper takes only as many images as Google's own photo count, which reads 0 for many profiles that
// do show photos, so this runs beside it. Never fatal: on any trouble it writes what it has.
// In a second tab it reads the facts and the reviews off the same page (gpage.mjs): the backup for a build whose paid
// reader gives nothing. Neither one waits for the other or is lost with it.
// Usage: node gphotos.mjs <googleLink>   writes work/gphotos/photo-N.jpg, work/gphotos.json and work/gprofile.json
import fs from "node:fs";
import { chromium } from "playwright";
import { dataFrom, readFacts } from "./gpage.mjs";
import { UA } from "./lib.mjs";

const link = process.argv[2];
const OUT = "work/gphotos";
fs.mkdirSync(OUT, { recursive: true });
const result = { photos: [], seconds: 0, error: null };
const t0 = Date.now();
const done = () => { result.seconds = Math.round((Date.now() - t0) / 1000); fs.writeFileSync("work/gphotos.json", JSON.stringify(result, null, 1)); };
const killer = setTimeout(() => { result.error = "timed out"; done(); process.exit(0); }, 40000);

// a googleusercontent photo at a size we choose: everything after "=" is the size and crop
const base = (u) => String(u).split("=")[0];
const big = (u) => `${base(u)}=s1600`;
const PHOTO = /^https:\/\/lh\d\.googleusercontent\.com\/(gps-cs-s|grass-cs|gps-proxy|geougc-cs|p)\//;

async function saveFacts(ctx, url) {
  const page = await ctx.newPage();
  await page.route("**/*", (r) => (["image", "font", "media"].includes(r.request().resourceType()) ? r.abort() : r.continue()));
  const data = dataFrom(page);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
  const p = await readFacts(page, data);
  if (!p) return "facts not read";
  fs.writeFileSync("work/gprofile.json", JSON.stringify(p, null, 1));
  return `facts read, ${p.reviews.length} reviews`;
}

let browser, facts = "facts not read";
try {
  const url = link.includes("?") ? `${link}&hl=en` : `${link}?hl=en`;
  browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US", userAgent: UA });
  facts = saveFacts(ctx, url).catch((e) => `facts not read, ${String(e.message || e).split("\n")[0].slice(0, 120)}`);
  const page = await ctx.newPage();
  // the photo links sit in the page whether or not the pictures load, so skip pictures, map tiles, fonts and video; the
  // page still asks for every photo it shows, so a blocked request is noted too (some pages never put the link in the DOM)
  const seen = new Set();
  await page.route("**/*", (r) => {
    const q = r.request();
    if (!["image", "font", "media"].includes(q.resourceType())) return r.continue();
    if (PHOTO.test(q.url())) seen.add(base(q.url()));
    return r.abort();
  });
  const grab = async () => {
    const urls = await page.$$eval("img[src*='googleusercontent'], div[style*='googleusercontent']", (els) =>
      els.map((e) => (e.tagName === "IMG" ? e.src : (e.style.backgroundImage.match(/url\("?([^")]+)/) || [])[1])).filter(Boolean)).catch(() => []);
    for (const u of urls) if (PHOTO.test(u)) seen.add(base(u));
  };
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
  result.title = (await page.title().catch(() => "")).slice(0, 80);
  await page.waitForSelector('button[aria-label^="Photo of"]', { timeout: 12000 });
  await grab();
  // open the gallery and scroll it until nothing new turns up. Its "See more photos" button is left alone: it asks
  // a visitor to sign in (seen 2026-12-22), and the 10 or so photos shown here are all anyone else gets
  await page.click('button[aria-label^="Photo of"]', { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(1500);
  let still = 0;
  for (let i = 0; i < 10 && seen.size < 30 && still < 2; i++) {
    const before = seen.size;
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(400);
    await grab();
    still = seen.size === before ? still + 1 : 0;
  }
  result.photos = [...seen].slice(0, 30).map(big);
} catch (e) {
  result.error = String(e.message || e).slice(0, 200);
} finally {
  facts = await facts;
  if (browser) await browser.close().catch(() => {});
}

// download 8 at a time, keeping the gallery's order
const list = result.photos.map((u, i) => [`photo-${i + 1}.jpg`, u]);
let next = 0, got = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next < list.length) {
    const [name, u] = list[next++];
    try {
      const r = await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
      if (r.ok && (r.headers.get("content-type") || "").startsWith("image/")) { fs.writeFileSync(`${OUT}/${name}`, Buffer.from(await r.arrayBuffer())); got++; }
    } catch {}
  }
}));
clearTimeout(killer);
done();
// with nothing found, the page title tells a consent or "unusual traffic" page from a profile with no photos
const why = [result.error, !result.photos.length && result.title ? `page: ${result.title}` : ""].filter(Boolean).join("; ");
console.log(`google photos: ${result.photos.length} found, ${got} downloaded in ${result.seconds}s${why ? ` (${why})` : ""}; ${facts}`);
