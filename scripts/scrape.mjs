// Runs before the agent, with APIFY_TOKEN. Writes work/profile.json and work/photos/. Usage: node scrape.mjs <googleLink>
import fs from "node:fs";
import { UA, fail } from "./lib.mjs";
const link = process.argv[2];
const token = (process.env.APIFY_TOKEN || "").replace(/\s+/g, "");
if (!token) fail("Apify: APIFY_TOKEN is not set");
const r = await fetch(`https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?timeout=240&token=${token}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ startUrls: [{ url: link }], maxReviews: 20, maxImages: 30, language: "en", maxCrawledPlacesPerSearch: 1 }),
});
const t = await r.text();
if (!r.ok) fail(`Apify: ${r.status} ${t.replace(token, "***").slice(0, 300)}`);
const items = JSON.parse(t);
if (!items.length) fail("Apify: returned no place for that Google link");
const p = items[0];
fs.mkdirSync("work/photos", { recursive: true });
fs.writeFileSync("work/profile.json", JSON.stringify(p, null, 2));
const urls = [...new Set([p.imageUrl, ...(p.imageUrls || [])].filter(Boolean))].slice(0, 30);
let n = 0;
for (const u of urls) {
  try {
    const x = await fetch(u, { headers: { "user-agent": UA } });
    if (!x.ok) continue;
    fs.writeFileSync(`work/photos/photo-${++n}.jpg`, Buffer.from(await x.arrayBuffer()));
  } catch {}
}
console.log(`profile saved: ${p.title}; ${p.reviews ? p.reviews.length : 0} reviews in profile; ${n}/${urls.length} photos downloaded`);
