// Fetches the live demo like a visitor and proves it is this client's page.
// Usage: node live-check.mjs <slug> <businessName> [origin]   (origin defaults to the demos domain; a dry run passes its preview link)
import { UA, DEMO_ORIGIN, fail } from "./lib.mjs";
const [slug, name, origin] = process.argv.slice(2);
const base = `${(origin || DEMO_ORIGIN).replace(/\/+$/, "")}/${slug}/`;
const errs = [];
let html = "";
for (const p of ["", "review/"]) {
  let r;
  for (let i = 0; i < 60; i++) { // a new deploy can take a moment to answer: every 2 seconds, up to 2 minutes
    r = await fetch(base + p + "?v=" + Date.now(), { headers: { "user-agent": UA } }).catch(() => null);
    if (r && r.status === 200) break;
    await new Promise((s) => setTimeout(s, 2000));
  }
  if (!r || r.status !== 200) { errs.push(`${base + p} answered ${r ? r.status : "no response"}`); continue; }
  const t = await r.text();
  if (!p) html = t;
  if (!/<title>/i.test(t)) errs.push(base + p + " has no title");
}
const first = (name || "").split(/\s+/)[0].toLowerCase();
if (html && first && !html.toLowerCase().includes(first)) errs.push("page does not mention the business name");
const assets = [...html.matchAll(/(?:src|href)="(\.\/[^"#?]+\.(?:css|js|webp|woff2))"/g)].map((m) => m[1]).slice(0, 8);
for (const a of assets) {
  const r = await fetch(new URL(a, base), { headers: { "user-agent": UA } });
  if (r.status !== 200) errs.push(`asset ${a} answered ${r.status}`);
}
if (errs.length) fail(errs.join("; "));
console.log("live ok: " + base);
