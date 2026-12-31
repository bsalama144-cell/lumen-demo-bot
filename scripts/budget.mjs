// Who may still draw from the free AI allowance. Cloudflare gives the whole account 10,000 neurons in any 24 hours, and
// the chats on client sites answer from the same 10,000 as a demo's logo and pictures (aiart.mjs), test builds, calls
// transcribed on Workers AI and anything a thread draws by hand. On 30 Dec 2026 test builds had taken most of it, and
// for hours no client's chat could answer more than its fixed replies. So:
//   the last CHAT_RESERVE is for the chats: no build draws from it, and no call is sent there (transcribe-call.mjs);
//   the LOGO_RESERVE before that is for the logos of real demos, the first thing an owner sees (Baraa, 2026-11-10: "the
//   logo is such a powerful thing"): pictures and test builds stop there.
// Past its line a demo still ships: its name is set as a logo in type (wordmark.mjs), Hugging Face draws the pictures.
// The count is Cloudflare's own, for the whole account (ai-used.mjs, the step before the drawing). When that cannot be
// read, it is what ship jobs saved themselves, in a small file on the library branch: that one knows nothing of test
// builds, chats, calls or drawings by hand.
import fs from "node:fs";
import path from "node:path";

export const POOL = 10000;
export const CHAT_RESERVE = 1000; // about 90 answers of 9 to 13 each; on 29 and 30 Dec 2026 all the chats together gave 25 and 21
export const LOGO_RESERVE = 3500; // about 9 logos of 2 tries
// what one drawing costs, by Cloudflare's own count of every one in December 2026 (its price list gives the parts)
export const LETTERS = 172.8; // a logo try on FLUX.1 schnell: 4 tiles of 4.8, and 4 steps of 9.6 for each tile
export const READ = 20; // reading its lettering back
export const PICTURE = 104.2; // on flux-2-klein-4b: 4 tiles of 26.05, whatever the size asked for
const DAY = 24 * 3600;
const LAG = 5 * 60; // Cloudflare's count runs about two minutes behind (2026-12-31), and builds follow each other within that

// dir: a checkout of the library branch, whose usage.json holds [unix seconds, neurons] rows (older than a day: dropped).
// counted: Cloudflare's count as ai-used.mjs gave it, empty when it could not be read
export function load(dir, counted, now = Date.now() / 1000) {
  const file = path.join(dir, "usage.json");
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(file, "utf8")); } catch { rows = []; }
  rows = (Array.isArray(rows) ? rows : []).filter((r) => Array.isArray(r) && Number(r[0]) > now - DAY && Number(r[0]) <= now + 600 && Number(r[1]) > 0)
    .map((r) => [Number(r[0]), Number(r[1])]);
  const n = /^\d+(\.\d+)?$/.test(String(counted ?? "").trim()) ? Number(counted) : null;
  return { file, rows, counted: n, spent: 0, now: Math.round(now) };
}
// what builds drew in the last minutes may not be in Cloudflare's count yet, so it is added
export const used = (b) => Math.round((b.counted ?? 0) + b.rows.reduce((s, r) => (b.counted === null || r[0] > b.now - LAG ? s + r[1] : s), 0) + b.spent);
// may n more go on a real demo's logo and still leave the chats their share?
export const roomForLogo = (b, n) => used(b) + n + CHAT_RESERVE <= POOL;
// may n more go on pictures, or on anything a test build draws, and still leave the logos theirs too?
export const roomFor = (b, n) => used(b) + n + CHAT_RESERVE + LOGO_RESERVE <= POOL;
// written at once, so a job that is stopped half way has still counted what it drew
export function spend(b, n) {
  b.spent += n;
  try { fs.writeFileSync(b.file, JSON.stringify([...b.rows, [b.now, Math.round(b.spent)]]) + "\n"); } catch { /* the count is a help, never a reason to stop */ }
}
