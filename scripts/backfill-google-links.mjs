// One-off: fill contact.google_link on existing GoHighLevel contacts by phone number.
// Sources: Google Maps result files you already have (maps_sourced_*.jsonl) and the Google Listing column of ghl_import*.csv.
// Usage: GHL_TOKEN=... node backfill-google-links.mjs [--write]   (dry run without --write)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const T = process.env.GHL_TOKEN, LOC = "bPeNoF2IkR5JPolb6ofW", FIELD = "5JsaUKD1KXK4pjcFwnX2";
const WRITE = process.argv.includes("--write");
const dl = path.join(os.homedir(), "Downloads");
const d10 = (s) => String(s || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const map = new Map();

for (const f of fs.readdirSync(path.join(dl, "lumen-sms")).filter((n) => /^maps_sourced_.*\.jsonl$/.test(n))) {
  for (const line of fs.readFileSync(path.join(dl, "lumen-sms", f), "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(line);
    const phone = d10(r.phone || r.Phone);
    let link = r["Google listing"] || "";
    const pid = (r.href || "").match(/!19s(ChIJ[\w-]+)/);
    if (!link && pid) link = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.name || "")}&query_place_id=${pid[1]}`;
    if (phone && link) map.set(phone, link);
  }
}
const parseCsv = (txt) => { // small CSV parser, handles quotes
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < txt.length; i++) { const c = txt[i];
    if (q) { if (c === '"' && txt[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; } else if (c !== "\r") cur += c; }
  if (cur || row.length) { row.push(cur); rows.push(row); } return rows; };
for (const f of fs.readdirSync(dl).filter((n) => /^ghl_.*\.csv$/.test(n))) {
  const rows = parseCsv(fs.readFileSync(path.join(dl, f), "utf8"));
  const h = rows[0] || []; const pi = h.indexOf("Phone"), gi = h.indexOf("Google Listing");
  if (pi < 0 || gi < 0) continue;
  for (const r of rows.slice(1)) if (r[gi] && d10(r[pi])) map.set(d10(r[pi]), r[gi]);
}
console.log("phones with a Google link on this Mac:", map.size);
if (!T) { console.log("no GHL_TOKEN, stopping after the match table"); process.exit(0); }

let lastAt = 0;
async function gfetch(url, opts) {
  for (let attempt = 0; attempt <= 5; attempt++) {
    const wait = lastAt + 200 - Date.now(); // 5 requests a second
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
    const r = await fetch(url, opts);
    if (r.status !== 429) return r;
    if (attempt === 5) return r;
    console.error(`429, waiting 10 seconds (retry ${attempt + 1} of 5)`);
    await new Promise((x) => setTimeout(x, 10000));
  }
}
const H = { Authorization: `Bearer ${T}`, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" };
let after = "", total = 0, has = 0, matched = 0, noPhone = 0, unmatched = 0, written = 0;
for (;;) {
  const r = await gfetch(`https://services.leadconnectorhq.com/contacts/?locationId=${LOC}&limit=100${after}`, { headers: H });
  if (!r.ok) { console.error("list failed", r.status, (await r.text()).slice(0, 200)); process.exit(1); }
  const j = await r.json();
  for (const c of j.contacts || []) {
    total++;
    const cur = (c.customFields || []).find((f) => f.id === FIELD);
    if (cur && (cur.value || cur.field_value)) { has++; continue; }
    const p = d10(c.phone);
    if (!p) { noPhone++; continue; }
    const link = map.get(p);
    if (!link) { unmatched++; continue; }
    matched++;
    if (WRITE) {
      const w = await gfetch(`https://services.leadconnectorhq.com/contacts/${c.id}`, { method: "PUT", headers: H, body: JSON.stringify({ customFields: [{ id: FIELD, field_value: link }] }) });
      if (w.ok) written++; else console.error("write failed", c.id, w.status);
    }
  }
  const next = j.meta && j.meta.startAfterId; if (!next || !(j.contacts || []).length) break;
  after = `&startAfterId=${next}&startAfter=${j.meta.startAfter}`;
}
console.log({ total, alreadyHadLink: has, noPhone, noMatch: unmatched, matched, written, mode: WRITE ? "write" : "dry run" });
