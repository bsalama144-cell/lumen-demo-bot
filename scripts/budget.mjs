// The free AI allowance, with part of it kept back for logos.
// Cloudflare gives 10,000 neurons in any 24 hours (aiart.mjs). A demo's pictures cost more than its logo, so on a busy
// day the pictures of the first demos left nothing for the logos of the later ones, and the logo is the first thing an
// owner sees (Baraa, 2026-11-10: "the logo is such a powerful thing"). Each ship job writes what it spent to a small
// file on the library branch. The next one reads it and stops drawing pictures on Cloudflare once the last 24 hours
// come within LOGO_RESERVE of the allowance. A logo is always tried.
// The count only knows what ship jobs spent. The chat on client sites (about 25 a day), test builds and anything drawn
// by hand are not in it, which is why the reserve is generous.
import fs from "node:fs";
import path from "node:path";

export const POOL = 10000;
export const LOGO_RESERVE = 3500; // about 40 logo tries with their read-back (58 + 26 each)
const DAY = 24 * 3600;

// dir: a checkout of the library branch. The file holds [unix seconds, neurons] rows; rows older than a day are dropped
export function load(dir, now = Date.now() / 1000) {
  const file = path.join(dir, "usage.json");
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(file, "utf8")); } catch { rows = []; }
  rows = (Array.isArray(rows) ? rows : []).filter((r) => Array.isArray(r) && Number(r[0]) > now - DAY && Number(r[0]) <= now + 600 && Number(r[1]) > 0)
    .map((r) => [Number(r[0]), Number(r[1])]);
  return { file, rows, spent: 0, now: Math.round(now) };
}
export const used = (b) => Math.round(b.rows.reduce((s, r) => s + r[1], 0) + b.spent);
// may n more neurons go on pictures and still leave the logo reserve?
export const roomFor = (b, n) => used(b) + n + LOGO_RESERVE <= POOL;
// written at once, so a job that is stopped half way has still counted what it drew
export function spend(b, n) {
  b.spent += n;
  try { fs.writeFileSync(b.file, JSON.stringify([...b.rows, [b.now, Math.round(b.spent)]]) + "\n"); } catch { /* the count is a help, never a reason to stop */ }
}
