// AI pictures for demos only (Baraa, 2026-11-06: demos only, a backup when real photos are missing; free, so Cloudflare
// Workers AI inside its free daily allowance, never a paid image API). Draws a lettered logo when the profile has no
// logo we can use (Baraa, 2026-11-08: logos like the reference sites'), a picture for every service with no real photo
// of its own and a hero when no real photo fits, from the scenes Claude wrote. The pictures never show people, faces,
// hands, logos, lettering or signs. The client's real photos and logo replace them at launch (fill.mjs leaves a TODO).
// Stock photos Claude picked in the build job (stock.mjs) fill a spot before anything is drawn for it, then the library.
// When Cloudflare's pool is used up, the logo is drawn on Modal (logo-engine/app.py), the same model, once Modal is set up.
// The chats on client sites answer from the same pool, so for a logo it counts as used up while they still have their share
// (budget.mjs), and earlier for pictures and for a test build.
// When Cloudflare refuses the logo and the page gets the name in plain type, it writes ai/logo-plain.txt (why, in plain
// words, then Cloudflare's answer), and the ship job alerts Baraa, once an outage (alerts.mjs).
// Never fatal: on any trouble it writes nothing and the page falls back to icon cards (their real photos go to the
// gallery), the plain hero and the name set as a logo in type (wordmark.mjs), never a trade icon in a tile.
// Runs in the ship job before fill.mjs (no model runs in that job); without the token it only logs what it would draw.
// Usage: node aiart.mjs <fastDir> [libraryDir] [demosDir]
// env CF_AI_TOKEN (a token that can only run Workers AI), CLOUDFLARE_ACCOUNT_ID, AI_USED (what the whole account used of
// the pool: ai-used.mjs), DRY_RUN ("true" for a test build), MODAL_LOGO_URL and MODAL_LOGO_TOKEN (a Modal proxy token: it
// can only call the logo engine). Reads <fastDir>/stock/, writes <fastDir>/ai/. With a
// library (a checkout of the library branch, scripts/library.mjs), a service or hero picture another demo in the same
// trade already has is reused instead of drawn, and every new picture is added to it. demosDir (a checkout of the demos
// branch) is where a business built before keeps its logo from, and what an empty library starts from.
import fs from "node:fs";
import path from "node:path";
import { check } from "./fastcheck.mjs";
import * as library from "./library.mjs";
import { serviceOwn, laterPhotos, takenAbove } from "./photo-plan.mjs";
import { logoText as logoTextOf } from "./logo-text.mjs";
import * as budget from "./budget.mjs";
import * as alerts from "./alerts.mjs";

const dir = process.argv[2] || "work/fast";
const LIB_DIR = process.argv[3] || "";
const DEMOS_DIR = process.argv[4] || (LIB_DIR ? path.dirname(LIB_DIR) : "");
const TOKEN = String(process.env.CF_AI_TOKEN || "").trim();
const ACCOUNT = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
// The free pool is 10,000 neurons, shared with lumen-chat on the same account. Cloudflare's pricing page says it resets
// at 00:00 UTC; on this account it does not: a pool used up between 02:00 and 02:20 UTC on 2026-11-10 still refused every
// call at 02:22 UTC on 11-11, with nothing used since midnight, and was open again at 02:38, so the two demos built in
// between shipped without AI. Treat it as 10,000 in any 24 hours, and never spend it in a batch by hand: every demo
// that builds in the next day pays for it, and so does every client's chat. What a drawing costs, by Cloudflare's own
// count, is in budget.mjs: a logo try with its read-back about 193, a picture 104 (84 and 52 here until 2026-12-31).
// Pictures are drawn on the cheapest model there is, flux-2-klein-4b, and only those the library does not have yet.
// A used-up pool or any error only means no AI pictures; the build goes on.
const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
// lettered logos: FLUX.1 schnell spells a name right far more often than klein (2026-11-09: 3 of 3 first tries against
// klein's "Chimiyes", "DRAIN CEANING")
const LOGO_MODEL = "@cf/black-forest-labs/flux-1-schnell";
// service pictures are drawn again: icon cards read as unfinished (Baraa, 2026-11-06). The logo is drawn first, so a short
// pool costs the pictures before it costs the logo
const DRAW_SERVICES = true;
const MAX = 8; // the hero and up to 7 service pictures
const READER = "@cf/meta/llama-4-scout-17b-16e-instruct"; // reads a drawn logo back, to keep only an exact spelling
const OUT = path.join(dir, "ai");
// the second engine (Baraa, 2026-11-11: "we can do modal as second engine"): our own FLUX.1 schnell on Modal
// (logo-engine/app.py), the same model as Cloudflare's schnell, so a logo drawn there looks the same. Used only once
// Cloudflare's pool is used up, on Modal's free $30 a month (the workspace budget stops it there, so the card is never
// charged). It reads the lettering back in the same call, so it needs nothing from the used-up pool. Once a logo has
// started a machine, it also draws this demo's pictures for a fraction of a cent; it is never started for pictures alone
const MODAL_URL = String(process.env.MODAL_LOGO_URL || "").trim();
const MODAL_TOKEN = String(process.env.MODAL_LOGO_TOKEN || "").trim();
const MODAL = /^https:\/\/[a-z0-9-]+\.modal\.run$/.test(MODAL_URL) && /^wk-\S+\.ws-\S+$/.test(MODAL_TOKEN);
let modalWarm = false;
// set when Cloudflare refuses for a used-up pool (or there is no token): the logo goes to Modal from then on. A dry run
// whose slug starts with "modaltest" sets it from the start, to test Modal while Cloudflare still has room
let cfOut = !TOKEN || !ACCOUNT || (MODAL && process.env.AIART_FORCE_MODAL === "true");
// Cloudflare's answer when it refused a logo drawing (401, 403 or 429), for the plain logo alert
let cfRefused = "";
// what the last 24 hours used, so the chats on client sites keep their share and pictures leave the logos theirs (budget.mjs)
const B = LIB_DIR && fs.existsSync(LIB_DIR) ? budget.load(LIB_DIR, process.env.AI_USED) : null;
const paid = (n) => { if (B) budget.spend(B, n); };
// a test build stops where pictures do, so a round of tests never costs a real demo its logo or a client the chat
const TEST = process.env.DRY_RUN === "true";
const roomForTry = () => !B || (TEST ? budget.roomFor : budget.roomForLogo)(B, budget.LETTERS + budget.READ);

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
// the hero, then service pictures, which are all or nothing (one missing turns every card into an icon card) and so only
// go ahead if they all fit
if (!A.hero.photo || (A.collages || []).includes(A.hero.photo)) {
  jobs.push({ file: "hero.webp", kind: "hero", title: trade, scene: clean(A.hero.scene), prompt: photo(clean(A.hero.scene) || `${trade} work, finished, wide view`), plain: photo(`${trade} work, finished, wide view`), w: 1024, h: 512 });
}
// a card whose photo the hero or an earlier card already shows gets a picture too: one photo shows once (photo-plan.mjs)
const svc = [];
const svcOwn = serviceOwn(A);
A.services.items.forEach((it, i) => {
  const own = svcOwn[i];
  if (!own) svc.push({ file: `svc-${i + 1}.webp`, kind: "svc", title: clean(it.title), scene: clean(it.scene), prompt: photo(clean(it.scene) || `${clean(it.title).toLowerCase()} work, finished and tidy`),
    plain: photo(`${clean(it.title).toLowerCase()}, the finished result`), w: 768, h: 512 });
});
const sharp = await import("sharp").then((m) => m.default, () => null);
fs.mkdirSync(OUT, { recursive: true });
// stock photos first (stock.mjs: real photos from Pixabay that Claude picked by eye in the build job): they look real
// and cost no AI allowance. They are data from the build job, so each one is decoded and written again here at its
// spot's size; one that does not decode, is too small or names no spot is left out
const STOCK = path.join(dir, "stock");
const stockMeta = (() => { try { return JSON.parse(fs.readFileSync(path.join(STOCK, "stock.json"), "utf8")); } catch { return {}; } })();
const stocked = {};
async function fromStock(job) {
  const m = stockMeta[job.file];
  if (!m || !sharp || !/^(hero|about|svc-[1-7])\.webp$/.test(job.file)) return false;
  try {
    const src = fs.readFileSync(path.join(STOCK, job.file));
    const info = await sharp(src).metadata();
    if (info.format !== "webp" || info.width < 600 || info.height < 300) return false;
    const [w, h] = job.kind === "hero" ? [1280, 640] : [960, 640];
    fs.writeFileSync(path.join(OUT, job.file), await sharp(src).resize(w, h, { fit: "cover" }).webp({ quality: 82 }).toBuffer());
    stocked[job.file] = { id: Number(m.id) || 0, page: String(m.page || "").slice(0, 200), user: String(m.user || "").slice(0, 60) };
    return true;
  } catch { return false; }
}
// then the library: a picture another demo in this trade already has costs nothing
const fam = library.family(`${A.trade} ${p.categoryName || ""} ${(p.categories || []).join(" ")}`);
const lib = LIB_DIR ? library.load(LIB_DIR) : null;
if (lib && lib.fresh) console.log(`ai library: started with ${library.seed(lib, DEMOS_DIR)} pictures from the saved demos`);
const pick = [...String(p.placeId || p.title)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const reused = [], usedIds = new Set();
fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
const fromLibrary = (job, i) => {
  const e = lib && library.match(lib, fam, job.kind, job.title, pick + i, usedIds);
  if (!e) return false;
  usedIds.add(e.id);
  fs.copyFileSync(path.join(lib.dir, e.file), path.join(dir, "ai", job.file));
  reused.push(job.file);
  return true;
};
for (let i = jobs.length - 1; i >= 0; i--) if ((await fromStock(jobs[i])) || fromLibrary(jobs[i], 0)) jobs.splice(i, 1);
const svcLeft = [];
for (const job of svc) if (!(await fromStock(job))) svcLeft.push(job);
const svcDraw = svcLeft.filter((job, i) => !fromLibrary(job, i + 1));
if (!svcDraw.length) { /* every service picture came from stock or the library */ }
else if (DRAW_SERVICES && jobs.length + svcDraw.length <= MAX) jobs.push(...svcDraw);
else for (const job of svc) if (reused.includes(job.file) || stocked[job.file]) { fs.rmSync(path.join(dir, "ai", job.file), { force: true }); delete stocked[job.file]; } // all or nothing
jobs.length = Math.min(jobs.length, MAX);
// the about section, when every real photo it could show is already higher up the page: a stock photo or a library
// picture of the trade, else one drawn while there is room (after the hero and the services, which matter more)
if (!laterPhotos(A, takenAbove(A, svcOwn)).about.length) {
  const job = { file: "about.webp", kind: "about", title: trade, scene: "", w: 768, h: 512,
    prompt: photo(`the tools and equipment of the ${trade} trade, clean and neatly laid out, ready for a job, close view`),
    plain: photo(`${trade} equipment at rest, close view`) };
  const e = (await fromStock(job)) ? null : lib && (library.match(lib, fam, "about", trade, pick, usedIds) || library.match(lib, fam, "hero", trade, pick + 1, usedIds));
  if (stocked[job.file]) { /* a stock photo */ }
  else if (e) { usedIds.add(e.id); fs.copyFileSync(path.join(lib.dir, e.file), path.join(dir, "ai", job.file)); reused.push(job.file); }
  else if (jobs.length < MAX) jobs.push(job);
}
// fill.mjs words the page's TODOs from this: a stock photo is replaced at launch like a drawn picture
fs.writeFileSync(path.join(OUT, "stock.json"), JSON.stringify(stocked));
const stockNote = () => (Object.keys(stocked).length ? `, ${Object.keys(stocked).length} stock photos (${Object.keys(stocked).join(", ")})` : "");
// the logo: the name lettered with a trade picture in chrome and the brand colour, on black so the ground can be cut away
// a drawn logo passes only when its words match the name word for word: the right letters with a stray mark or a gap
// inside a word ("SPRINGFIEL.D", "ELEC TRIC", 2026-11-10) are a visible flaw. Lettering spaced out wide and read one
// letter at a time ("E L E C T R I C") counts as one word
const wordsOf = (x) => {
  const ws = String(x || "").toUpperCase().replace(/&/g, " AND ").replace(/[‘’`]/g, "'").split(/\s+/)
    .map((w) => w.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "")).filter(Boolean);
  const out = [];
  for (const w of ws) { if (w.length === 1 && out.length && out[out.length - 1].one) out[out.length - 1].w += w; else out.push({ w, one: w.length === 1 }); }
  return out.map((o) => o.w).join(" ");
};
const spelt = (said, want) => wordsOf(said) === wordsOf(want);
// the words the logo carries: only words of the real name (logo-text.mjs)
const logoText = logoTextOf(p.title, A.logo_text);
const NAMES = [["royal blue", "#1E5BD8"], ["navy blue", "#1B2A6B"], ["sky blue", "#3FA9F5"], ["teal", "#0F9D9A"], ["aqua", "#20C4D8"],
  ["emerald green", "#1E9E57"], ["forest green", "#2E7D32"], ["lime green", "#7CC242"], ["burnt orange", "#C8541B"], ["orange", "#F28C28"],
  ["red", "#D32F2F"], ["crimson", "#A3162A"], ["gold", "#D4A017"], ["yellow", "#F5C518"], ["purple", "#6A3FB5"], ["magenta", "#C2185B"],
  ["copper", "#B87333"], ["brown", "#7A4E2D"]];
const rgb = (h) => [1, 3, 5].map((k) => parseInt(String(h).slice(k, k + 2), 16) || 0);
const colourName = (h) => NAMES.map(([n, x]) => [n, rgb(x).reduce((s, v, k) => s + (v - rgb(h)[k]) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0];
const wantLogo = !A.logo_photo && !!logoText;
const logoPrompt = (style, caps) => {
  const name = caps ? logoText.toUpperCase() : logoText;
  return `A professional logo for a ${trade} business named "${name}". ${clean(A.emblem) || `A ${trade} symbol`} icon integrated with the bold lettering "${name}". ${colourName((A.colors || [])[0] || "#1E5BD8")} and white ${style}, crisp clean vector logo design, centered, on a solid pure black background. The only text is "${name}", spelled exactly. No other words, no mockup, no border.`;
};

if (!jobs.length && !wantLogo) { if (lib) library.save(lib); console.log(`ai pictures: none to draw${stockNote()}${reused.length ? `, ${reused.length} from the library (${reused.join(", ")})` : ""}${reused.length || Object.keys(stocked).length ? "" : ", the real photos cover every section"}`); process.exit(0); }
if (!sharp || ((!TOKEN || !ACCOUNT) && !MODAL)) { if (lib) library.save(lib); console.log(`ai pictures: ${jobs.length} wanted (${jobs.map((j) => j.file).join(", ")})${wantLogo ? `, a logo for "${logoText}"` : ""}${stockNote()}, ${sharp ? "no CF_AI_TOKEN" : "sharp is not installed"}, none drawn`); process.exit(0); }

// one refused picture (Cloudflare's filter flags a harmless prompt now and then) used to turn every service card into an
// icon card, so a refusal or a glitch gets one more try with a plainer prompt and a new seed, then a try on FLUX.1
// schnell: klein's filter flags nearly every truck or car it draws (2026-11-10, a mobile detailer's hero, 2 of 2 refused),
// schnell's does not. Then Hugging Face, which also takes over when Cloudflare's pool is used up
const used = (e) => /^(401|403|429) /.test(e.message);
// set once the logo is done: false when this demo's pictures would eat into what is kept for the next demos' logos
let picturesOnCloudflare = true;
async function draw(job) {
  const save = async (buf) => {
    const img = sharp(buf, { failOn: "none" }).resize(job.w, job.h, { fit: "cover", position: "attention" });
    fs.writeFileSync(path.join(OUT, job.file), await img.webp({ quality: 82 }).toBuffer());
    return job.file;
  };
  const tries = picturesOnCloudflare && !cfOut ? [() => drawOnce(job, job.prompt), () => drawOnce(job, job.plain || job.prompt), async () => save(await generateLetters(job.prompt))] : [];
  for (const t of tries) {
    try { return await t(); } catch (e) { if (used(e)) { cfOut = true; break; } }
  }
  if (MODAL && modalWarm) { try { return await save((await modalDraw(job.prompt, job.w, job.h, false)).buf); } catch { /* Hugging Face next */ } }
  return save(await hfDraw(job.prompt, job.w, job.h));
}

// one drawing on Modal; with read, the words its reader finds in it (said) and how many text boxes it saw (boxes)
async function modalDraw(prompt, w = 1024, h = 1024, read = true) {
  const hide = (s) => String(s).split(MODAL_TOKEN).join("***");
  const r = await fetch(MODAL_URL, { method: "POST", headers: { Authorization: `Bearer ${MODAL_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt, width: w, height: h, read }), signal: AbortSignal.timeout(170000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`modal ${r.status} ${hide(text).replace(/\s+/g, " ").slice(0, 160)}`);
  const j = JSON.parse(text);
  if (!j.image) throw new Error(`modal: ${hide(j.error || "no picture in the answer").slice(0, 120)}`);
  modalWarm = true;
  return { buf: Buffer.from(j.image, "base64"), said: String(j.text || ""), boxes: Number(j.boxes) || 0 };
}

// the second free source (Baraa, 2026-11-09: "we cannot be relying on cloudflare alone"): Black Forest Labs' own FLUX.1
// schnell demo on Hugging Face, the same model as Cloudflare's schnell, on Hugging Face's free GPU time: 5 minutes a day
// with a free account's token (HF_TOKEN), 2 without one, per huggingface.co/docs/hub/spaces-zerogpu (2026-11-09). A
// picture takes a few seconds of it. Hugging Face's paid inference API gives free accounts nothing, so it is not used
const HF_TOKEN = String(process.env.HF_TOKEN || "").trim();
const HF_SPACE = "https://black-forest-labs-flux-1-schnell.hf.space";
async function hfDraw(prompt, w = 1024, h = 1024) {
  const headers = { "content-type": "application/json", ...(HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {}) };
  const hide = (s) => (HF_TOKEN ? String(s).split(HF_TOKEN).join("***") : String(s));
  const r = await fetch(`${HF_SPACE}/gradio_api/call/infer`, { method: "POST", headers, body: JSON.stringify({ data: [prompt, 0, true, w, h, 4] }), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`hf ${r.status} ${hide(await r.text()).slice(0, 120)}`);
  const { event_id: id } = await r.json();
  const sse = await (await fetch(`${HF_SPACE}/gradio_api/call/infer/${id}`, { headers, signal: AbortSignal.timeout(90000) })).text();
  const done = sse.match(/event: complete\s*\ndata: (.+)/);
  if (!done) throw new Error(`hf ${hide(sse).replace(/\s+/g, " ").slice(0, 160)}`);
  const file = JSON.parse(done[1])[0];
  const url = file?.url || (file?.path ? `${HF_SPACE}/gradio_api/file=${file.path}` : "");
  if (!url) throw new Error("hf: no picture in the answer");
  const img = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  if (!img.ok) throw new Error(`hf file ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

// a lettered logo or logo picture: Cloudflare first, Hugging Face when Cloudflare refuses that one drawing (its filter
// called "Dan The Floor Man" NSFW, 2026-11-10). Not when Cloudflare's pool is used up: the reader that checks the
// spelling runs on that pool too, so nothing drawn then could be checked. Before each try it looks whether what is left
// is already the chats' (for a test build, the real demos'), and stops as Cloudflare itself would
const KEPT = `429 kept for ${TEST ? "the logos of real demos and " : ""}the chats on client sites`;
async function letters(prompt) {
  if (!roomForTry()) throw new Error(`${KEPT}: ${budget.used(B)} of ${budget.POOL} neurons used in the last 24 hours`);
  try { return await generateLetters(prompt); } catch (e) {
    if (used(e)) throw e;
    try { return await hfDraw(prompt); } catch (e2) { throw new Error(`${String(e.message).slice(0, 100)}; then ${String(e2.message).slice(0, 100)}`); }
  }
}

async function generate(prompt, w, h) {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("seed", String(Math.floor(Math.random() * 2147483647)));
  form.append("width", String(w));
  form.append("height", String(h));
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${MODEL}`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: form, signal: AbortSignal.timeout(60000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text.replace(TOKEN, "***").slice(0, 200)}`);
  const b64 = JSON.parse(text)?.result?.image;
  if (!b64) throw new Error("no image in the answer");
  paid(budget.PICTURE);
  return Buffer.from(b64, "base64");
}

// FLUX.1 schnell takes a prompt and steps only (a seed is refused: "Additional or unevaluated properties '/seed' not
// allowed", which failed every logo on 2026-11-09 evening) and draws a new random picture each call, a 1024 square JPEG
async function generateLetters(prompt) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${LOGO_MODEL}`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, signal: AbortSignal.timeout(60000),
    body: JSON.stringify({ prompt, steps: 4 }),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text.replace(TOKEN, "***").slice(0, 200)}`);
  const b64 = JSON.parse(text)?.result?.image;
  if (!b64) throw new Error("no image in the answer");
  paid(budget.LETTERS);
  return Buffer.from(b64, "base64");
}

async function drawOnce(job, prompt) {
  const img = sharp(await generate(prompt, job.w, job.h), { failOn: "none" }).resize(job.w, job.h, { fit: "cover", position: "attention" }); // keep the subject when the square is cropped
  fs.writeFileSync(path.join(OUT, job.file), await img.webp({ quality: 82 }).toBuffer()); // sharp writes no metadata
  return job.file;
}

// the vision model's reading of every word in the drawn logo; only text identical to the name (letters and digits)
// passes, so a misspelt logo ("Chimiyes", "Handiyman") never reaches a page. Its answer is only compared, never shown
const READ_WORDS = "This is a logo. Read every word of text in it exactly as it is spelled in the image, letter by letter, including any misspellings. Reply with only the text, nothing else.";
async function readBack(buf, question = READ_WORDS) {
  const jpg = await sharp(buf).resize(768, 384, { fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${READER}`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ max_tokens: 60, temperature: 0, messages: [{ role: "user", content: [
      { type: "text", text: question },
      { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpg.toString("base64")}` } }] }] }),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text.replace(TOKEN, "***").slice(0, 200)}`);
  const j = JSON.parse(text);
  paid(budget.READ);
  return String(j.result?.response ?? j.result?.choices?.[0]?.message?.content ?? "");
}

// the black ground is cut away from the edges in, so the logo sits on the dark header like the reference sites' logos
async function cutOut(buf, height = 240) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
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
  // the black inside letters (the hole of an o or e) goes too; the lettering's own dark shading is lighter than this
  for (let i = 0; i < W * H; i++) if (!seenPx[i] && dark(i) < 44) data[i * 4 + 3] = Math.min(data[i * 4 + 3], dark(i) < 24 ? 0 : Math.round(((dark(i) - 24) / 20) * 255));
  const { data: out, info: o } = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 })
    .resize({ height, width: 900, fit: "inside", withoutEnlargement: true }).webp({ quality: 90, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
  return { out, w: o.width, h: o.height };
}

// up to six tries, one at a time: the first one spelt exactly right is kept. A doubled letter trips the model ("Jaii's"
// came out "Jaiii's" 2 of 2), so the last tries ask for the name in capitals
const LOGO_TRIES = [["with a metallic chrome shine"], ["with a metallic chrome shine"], ["with a glossy finish and a subtle glow"],
  ["with a metallic chrome shine", true], ["with a metallic chrome shine", true], ["with a glossy finish and a subtle glow", true]];
// Modal's reader turns away more good logos than Cloudflare's (it never let a misspelt one through in the 2026-11-11
// test), and a drawing there costs a fraction of a cent once the machine is up, so it gets two more tries
const MODAL_TRIES = [...LOGO_TRIES, ["with a metallic chrome shine"], ["with a metallic chrome shine", true]];
async function drawLogo() {
  const tried = [], refused = [];
  const keep = async (buf, where) => {
    const { out, w, h } = await cutOut(buf);
    fs.writeFileSync(path.join(OUT, "logo.webp"), out);
    fs.writeFileSync(path.join(OUT, "logo.json"), JSON.stringify({ w, h, header: "ink", art: true, text: logoText }));
    return `logo "${logoText}" after ${tried.length} tries${where}`;
  };
  let stop = cfOut ? new Error("401 no Cloudflare token") : null;
  for (const [style, caps] of stop ? [] : LOGO_TRIES) {
    let buf;
    try { buf = await letters(logoPrompt(style, caps)); } catch (e) {
      if (used(e)) { stop = e; break; }
      refused.push(String(e.message).slice(0, 120));
      continue;
    }
    let said;
    try { said = await readBack(buf); } catch (e) {
      if (used(e)) { stop = e; break; }
      refused.push(`reader: ${String(e.message).slice(0, 80)}`);
      continue;
    }
    tried.push(said.replace(/\s+/g, " ").trim().slice(0, 40));
    if (spelt(said, logoText)) return keep(buf, "");
  }
  // Cloudflare's pool is used up, and its reader with it: the same model on Modal, which reads the lettering itself
  if (stop) { cfOut = true; cfRefused ||= String(stop.message); }
  if (stop && MODAL) {
    let down = 0;
    for (const [style, caps] of MODAL_TRIES) {
      let r;
      try { r = await modalDraw(logoPrompt(style, caps)); } catch (e) {
        refused.push(String(e.message).slice(0, 120));
        if (++down >= 2) break; // Modal is down or over its budget
        continue;
      }
      tried.push(`${r.said.replace(/\s+/g, " ").trim().slice(0, 40)} (Modal)`);
      if (spelt(r.said, logoText)) return keep(r.buf, " on Modal");
    }
  }
  if (stop && !tried.length) throw new Error(`${String(stop.message).slice(0, 200)}${refused.length ? `; ${refused.join(" | ")}` : ""}`);
  throw new Error(`no logo spelt "${logoText}" in ${tried.length} read tries (read: ${tried.join(" | ") || "none"}; refused: ${refused.join(" | ") || "none"})`);
}

// when every lettered try is refused (Cloudflare's filter blocks a name with a famous brand in it, such as "LG Depot") or
// misspelt, the picture part alone is drawn in the same chrome style, with no letters, and the page sets the name beside
// it in type. Kept only when the reader finds no words in it
async function drawMark() {
  const prompt = `A professional logo icon for a ${trade} business: ${clean(A.emblem) || `a ${trade} symbol`}. ${colourName((A.colors || [])[0] || "#1E5BD8")} and white with a metallic chrome shine, crisp clean vector logo design, centered, on a solid pure black background with wide empty margins. No text, no letters, no words, no numbers, no mockup, no border.`;
  for (let n = 0; n < 2; n++) {
    let buf, said;
    // on schnell too: klein's filter refuses most vehicles (a pickup truck emblem, 2 of 2 on 2026-11-10)
    if (!cfOut) {
      try { buf = await letters(prompt); said = await readBack(buf, "Does this image contain any letters, words or numbers? Reply with only YES or NO."); } catch (e) {
        if (!used(e)) continue;
        if (!MODAL) throw e;
        cfOut = true;
      }
    }
    // on Modal, "no letters" means its reader found no text at all
    if (cfOut) {
      if (!MODAL) throw new Error("401 no Cloudflare token");
      try { const r = await modalDraw(prompt); buf = r.buf; said = r.boxes ? "YES" : "NO"; } catch { continue; }
    }
    if (!/^\W*no\b/i.test(said)) continue; // it drew letters
    const { out, w, h } = await cutOut(buf, 200);
    fs.writeFileSync(path.join(OUT, "mark.webp"), out);
    fs.writeFileSync(path.join(OUT, "mark.json"), JSON.stringify({ w, h }));
    return `a logo picture beside the name in type, after ${n + 1} tries`;
  }
  throw new Error("no logo picture without letters in 2 tries");
}

fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
// a business built before keeps the logo it got then (its spelling was checked then): a rebuild costs nothing
const webpSize = (b) => {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const id = b.toString("latin1", 12, 16), d = 20;
  if (id === "VP8X") return { w: 1 + b.readUIntLE(d + 4, 3), h: 1 + b.readUIntLE(d + 7, 3) };
  if (id === "VP8L") { const v = b.readUInt32LE(d + 1); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  if (id === "VP8 ") return { w: b.readUInt16LE(d + 6) & 0x3fff, h: b.readUInt16LE(d + 8) & 0x3fff };
  return null;
};
const savedLogo = () => {
  if (!DEMOS_DIR || !fs.existsSync(DEMOS_DIR) || !p.placeId) return null;
  const demos = DEMOS_DIR, mark = `placeid=${encodeURIComponent(p.placeId)}`;
  for (const slug of fs.readdirSync(demos)) {
    if (/^[._]/.test(slug)) continue;
    const page = path.join(demos, slug, "index.html");
    if (!fs.existsSync(page)) continue;
    const html = fs.readFileSync(page, "utf8");
    if (!html.includes(mark)) continue;
    for (const [name, json] of [["logo.webp", "logo.json"], ["mark.webp", "mark.json"]]) {
      const file = path.join(demos, slug, "images", name);
      if (!fs.existsSync(file)) continue;
      const buf = fs.readFileSync(file), size = webpSize(buf);
      if (!size) continue;
      fs.writeFileSync(path.join(OUT, name), buf);
      fs.writeFileSync(path.join(OUT, json), JSON.stringify(name === "logo.webp" ? { ...size, header: /site-header--light/.test(html) ? "white" : "ink", art: true, text: logoText } : size));
      return `${name === "logo.webp" ? "logo" : "logo picture"} kept from its earlier demo (${slug})`;
    }
  }
  return null;
};
const kept = wantLogo ? savedLogo() : null;
if (kept) console.log(`ai logo: ${kept}`);

// the logo first: when the day's allowance is nearly gone, the logo gets it and the pictures go without
let logoDrawn = false;
if (wantLogo && !kept) await drawLogo().then((m) => { logoDrawn = true; console.log(`ai logo: ${m}`); }, async (e) => {
  console.log(`ai logo: no lettered logo, ${String(e.message || e).slice(0, 300)}`);
  if (/^(401|403|429) /.test(e.message)) { cfRefused ||= String(e.message); return; }
  await drawMark().then((m) => { logoDrawn = true; console.log(`ai logo: ${m}`); }, (e2) => {
    console.log(`ai logo: none, ${String(e2.message || e2).slice(0, 200)}`);
    if (used(e2)) cfRefused ||= String(e2.message);
  });
});
// the name in plain type because Cloudflare would not draw: the ship job alerts Baraa, once an outage (alerts.mjs), and
// a logo drawn again ends the outage. The file goes in ai/, which ship empties before this script and fill.mjs never
// copies (it takes only the pictures it names). A logo it could not spell, with Cloudflare answering, is no outage
if (wantLogo && !kept) {
  if (logoDrawn) {
    if (LIB_DIR && fs.existsSync(LIB_DIR) && alerts.clear(LIB_DIR, "logo_plain")) console.log("ai logo: drawn again, so the next plain logo alerts Baraa");
  } else if (cfRefused) {
    const usedUp = "Cloudflare's free drawing for the day was used up";
    const why = /daily free allocation/i.test(cfRefused) ? usedUp
      : cfRefused.startsWith(KEPT) ? `${usedUp}, and the rest is ${KEPT.slice(4)}`
      : /no Cloudflare token/.test(cfRefused) ? "the build had no Cloudflare key to draw with" : `Cloudflare refused the drawing (${cfRefused.slice(0, 3)})`;
    fs.writeFileSync(path.join(OUT, "logo-plain.txt"), `${why}\n${cfRefused.replace(/\s+/g, " ").slice(0, 300)}\n`);
    console.log(`ai logo: the name in plain type, ${why}`);
  }
}
// the logo has had its turn. Pictures go to Cloudflare only if they leave the reserve whole for the logos of the demos
// built in the next 24 hours; otherwise Hugging Face draws what it can and the cards fall back to icons
if (B && jobs.length && !budget.roomFor(B, jobs.length * budget.PICTURE)) picturesOnCloudflare = false;
if (B) console.log(`ai budget: ${budget.used(B)} of ${budget.POOL} neurons used in the last 24 hours ${B.counted === null ? "by builds (Cloudflare's count could not be read)" : "on the whole account"}${picturesOnCloudflare ? "" : `; ${jobs.length} pictures kept off Cloudflare so ${budget.LOGO_RESERVE} stay for logos and ${budget.CHAT_RESERVE} for the chats on client sites`}`);
const done = await Promise.allSettled(jobs.map(draw));
const ok = done.filter((d) => d.status === "fulfilled").map((d) => d.value);
const bad = done.filter((d) => d.status === "rejected").map((d) => String(d.reason.message || d.reason).slice(0, 160));
if (lib) {
  for (const job of jobs) if (ok.includes(job.file)) library.add(lib, fam, job.kind, job.title, job.scene, path.join(OUT, job.file), String(p.title || "").slice(0, 60));
  library.save(lib);
}
console.log(`ai pictures: ${ok.length} of ${jobs.length} drawn in ${Math.round((Date.now() - t0) / 1000)}s${ok.length ? ` (${ok.join(", ")})` : ""}${modalWarm ? ", Modal used" : ""}${stockNote()}${reused.length ? `, ${reused.length} from the library (${reused.join(", ")})` : ""}${bad.length ? `; failed: ${bad[0]}` : ""}${lib ? `; library ${lib.index ? lib.index.length : 0} pictures (${fam})` : ""}`);
