// Runs before the agent, with APIFY_TOKEN. Writes work/profile.json and work/photos/. Usage: node scrape.mjs <googleLink>
// APIFY_MEMORY_MB (optional) sets the actor run's memory, so several builds fit in the account's memory at once.
import fs from "node:fs";
import { UA, fail } from "./lib.mjs";
const link = process.argv[2];
const token = (process.env.APIFY_TOKEN || "").replace(/\s+/g, "");
if (!token) fail("Apify: APIFY_TOKEN is not set");
const mem = /^\d+$/.test(process.env.APIFY_MEMORY_MB || "") ? `&memory=${process.env.APIFY_MEMORY_MB}` : "";
const url = `https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?timeout=240${mem}&token=${token}`;
const body = JSON.stringify({ startUrls: [{ url: link }], maxReviews: 20, maxImages: 30, language: "en", maxCrawledPlacesPerSearch: 1 });

// Another build may hold the account's memory or run slots for a moment: retry a refused start for up to 60 seconds.
let r, t;
const until = Date.now() + 60000;
for (;;) {
  r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  t = await r.text();
  const busy = !r.ok && /memory|concurren/i.test(t);
  if (!busy || Date.now() + 5000 > until) break;
  console.error(`Apify busy (${r.status}), retrying in 5 seconds`);
  await new Promise((s) => setTimeout(s, 5000));
}
if (!r.ok) fail(`Apify: ${r.status} ${t.replace(token, "***").slice(0, 300)}`);
const items = JSON.parse(t);
if (!items.length) fail("Apify: returned no place for that Google link");
const p = items[0];
if (!p || !p.title) fail("the Google link did not lead to a business profile (Apify returned no name)");
fs.mkdirSync("work/photos", { recursive: true });
fs.writeFileSync("work/profile.json", JSON.stringify(p, null, 2));
const urls = [...new Set([p.imageUrl, ...(p.imageUrls || [])].filter(Boolean))].slice(0, 30);

// download 8 at a time; numbering keeps the profile's order and skips the ones that failed
const got = new Array(urls.length).fill(null);
let next = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next < urls.length) {
    const i = next++;
    try {
      const x = await fetch(urls[i], { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
      if (x.ok) got[i] = Buffer.from(await x.arrayBuffer());
    } catch {}
  }
}));
let n = 0;
for (const b of got) if (b) fs.writeFileSync(`work/photos/photo-${++n}.jpg`, b);
console.log(`profile saved: ${p.title}; ${p.reviews ? p.reviews.length : 0} reviews in profile; ${n}/${urls.length} photos downloaded`);
