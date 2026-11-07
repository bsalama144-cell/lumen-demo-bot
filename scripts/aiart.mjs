// AI pictures for demos only (Baraa, 2026-11-06: demos only, a backup when real photos are missing; an AI emblem when the
// profile has no logo; free, so Cloudflare Workers AI inside its free daily allowance, never a paid image API).
// Draws a picture for every service with no real photo of its own, a hero when no real photo fits, and an emblem when
// there is no logo, from the scenes Claude wrote. Never people, faces, hands, logos, lettering or signs. The client's
// real photos and logo replace them at launch (fill.mjs leaves a TODO). Never fatal: on any trouble it writes nothing
// and the page falls back to icon cards, the plain hero and the name as a wordmark.
// Runs in the ship job before fill.mjs (no model runs in that job); without the token it only logs what it would draw.
// Usage: node aiart.mjs <fastDir>
// env CF_AI_TOKEN (a token that can only run Workers AI) and CLOUDFLARE_ACCOUNT_ID. Writes <fastDir>/ai/.
import fs from "node:fs";
import path from "node:path";
import { check } from "./fastcheck.mjs";

const dir = process.argv[2] || "work/fast";
const TOKEN = String(process.env.CF_AI_TOKEN || "").trim();
const ACCOUNT = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
// The free pool is 10,000 neurons a day (reset 00:00 UTC), shared with lumen-chat on the same account, so the cheapest
// model as measured on this account (2026-11-06, Cloudflare's own usage figures): flux-2-klein-4b, 104 neurons a picture
// at any size, against 173 for flux-1-schnell. At most MAX per demo (about 830 neurons).
// A used-up pool or any error only means no AI pictures; the build goes on.
const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const MAX = 8; // the logo, the hero and up to 6 service pictures
const OUT = path.join(dir, "ai");

const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const imgs = fs.existsSync(path.join(dir, "images")) ? fs.readdirSync(path.join(dir, "images")).filter((f) => /^owner-\d+\.webp$/.test(f)).length : 0;
const C = check(read("answer.json"), read("profile.json"), imgs);
if (!C.ok) { console.log("ai pictures: the answer did not pass the checks, skipped"); process.exit(0); }
const A = C.answer;
const p = read("profile.json");
const trade = String(A.trade || p.categoryName || "local trade").toLowerCase();
const clean = (s) => String(s || "").replace(/[^\w ,.'&/-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);

const NO = "No people, no faces, no hands, no gloves, nothing being held, no text, no letters, no numbers, no logos, no signs, no watermarks.";
const photo = (scene) => `A realistic photo for a local ${trade} business website: ${scene}. Natural daylight, sharp focus, high detail, true colours, level horizon, clean composition, looks like a real job photo by a professional photographer. ${NO}`;
const jobs = [];
// the logo comes first (it sits in the header of every page), then the hero, then service pictures, which are all or
// nothing (one missing turns every card into an icon card) and so only go ahead if they all fit
// AI logo marks stay off until the new colour style is tested and Baraa has seen samples; no-logo demos get the wordmark
const MARKS = false;
if (MARKS && !A.logo_photo) {
  const accent = (A.colors || [])[0] || "#1F5FA8";
  jobs.push({ file: "emblem.webp", w: 512, h: 512, emblem: true,
    prompt: `A professional logo symbol for a ${trade} business: ${clean(A.emblem) || "a house with a check mark"}. Flat vector logo mark, bold simple shapes, solid ${accent} and white only, crisp clean edges, centered on a plain pure black background with wide empty margins on every side. No text, no letters, no words, no border, no shadow, no mockup.` });
}
if (!A.hero.photo || (A.collages || []).includes(A.hero.photo)) {
  jobs.push({ file: "hero.webp", prompt: photo(clean(A.hero.scene) || `${trade} work, finished, wide view`), plain: photo(`${trade} work, finished, wide view`), w: 1280, h: 768 });
}
const svc = [];
const seen = new Set();
A.services.items.forEach((it, i) => {
  const own = it.photo && !seen.has(it.photo);
  if (it.photo) seen.add(it.photo);
  if (!own) svc.push({ file: `svc-${i + 1}.webp`, prompt: photo(clean(it.scene) || `${clean(it.title).toLowerCase()} work, finished and tidy`),
    plain: photo(`${clean(it.title).toLowerCase()}, the finished result`), w: 1024, h: 640 });
});
if (jobs.length + svc.length <= MAX) jobs.push(...svc);
jobs.length = Math.min(jobs.length, MAX);
if (!jobs.length) { console.log("ai pictures: none needed, the real photos cover every section"); process.exit(0); }
if (!TOKEN || !ACCOUNT) { console.log(`ai pictures: ${jobs.length} wanted (${jobs.map((j) => j.file).join(", ")}), no CF_AI_TOKEN, none drawn`); process.exit(0); }
const sharp = (await import("sharp")).default;

// one refused picture (Cloudflare's filter flags a harmless prompt now and then) used to turn every service card into an
// icon card, so a refusal or a glitch gets one more try with a plainer prompt and a new seed; a used-up pool does not
async function draw(job) {
  try { return await drawOnce(job, job.prompt); } catch (e) {
    if (/^(401|403|429) /.test(e.message)) throw e;
    return drawOnce(job, job.plain || job.prompt);
  }
}

async function drawOnce(job, prompt) {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("seed", String(Math.floor(Math.random() * 2147483647)));
  form.append("width", String(job.w));
  form.append("height", String(job.h));
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${MODEL}`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: form, signal: AbortSignal.timeout(60000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text.replace(TOKEN, "***").slice(0, 200)}`);
  const b64 = JSON.parse(text)?.result?.image;
  if (!b64) throw new Error("no image in the answer");
  let img = sharp(Buffer.from(b64, "base64"), { failOn: "none" }).resize(job.w, job.h, { fit: "cover", position: "attention" }); // keep the subject when the square is cropped
  if (job.emblem) {
    // a colour logo mark drawn on black: the black ground is cut away from the edges in, so the mark sits on the dark
    // header like a real logo; sharp writes no metadata
    const { data, info } = await img.resize(512, 512).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height, dark = (i) => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const seenPx = new Uint8Array(W * H), stack = [];
    for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
    while (stack.length) {
      const i = stack.pop();
      if (seenPx[i] || dark(i) > 70) continue;
      seenPx[i] = 1;
      data[i * 4 + 3] = dark(i) < 40 ? 0 : Math.round(((dark(i) - 40) / 30) * 255);
      const x = i % W, y = (i / W) | 0;
      if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1); if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W);
    }
    img = sharp(data, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 }).resize(256, 256, { fit: "inside" });
  }
  const out = await img.webp({ quality: 82 }).toBuffer();
  fs.writeFileSync(path.join(OUT, job.file), out);
  return job.file;
}

fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const done = await Promise.allSettled(jobs.map(draw));
const ok = done.filter((d) => d.status === "fulfilled").map((d) => d.value);
const bad = done.filter((d) => d.status === "rejected").map((d) => String(d.reason.message || d.reason).slice(0, 160));
console.log(`ai pictures: ${ok.length} of ${jobs.length} in ${Math.round((Date.now() - t0) / 1000)}s${ok.length ? ` (${ok.join(", ")})` : ""}${bad.length ? `; failed: ${bad[0]}` : ""}`);
