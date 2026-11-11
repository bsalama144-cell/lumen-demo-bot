// Stock photos for the spots no real photo of the business fills (Baraa, 2026-11-11: when the business has no photo for
// a spot, "ai generated high quality ones ... or high quality stock photos"). Real photos from Pixabay (free key; the
// Pixabay Content License allows commercial use with no credit line), picked by eye, so the free AI allowance is left
// for the logos. Runs in the build job after the fast build, as two steps that never share a secret:
//   find  (PIXABAY_API_KEY only): searches Pixabay for each empty spot (photo-plan.mjs gapSlots) with the words Claude
//         wrote in the answer ("stock"), keeps up to 6 photos a spot, saves their 640px previews and one numbered sheet
//         a spot. Pixabay asks that search answers be kept for 24 hours (pixabay.com/api/docs, 2026-11-11): they are,
//         in .pixabay-cache (the workflow carries it from build to build)
//   pick  (Claude's token only): one Claude request with no tools looks at the sheets and picks one photo a spot, or
//         none; the picked photos are then downloaded at 1280px (the image links need no key) and written as WebP with
//         no metadata to <fastDir>/stock/out, which the ship job checks and writes again (aiart.mjs)
// The work gallery never gets a stock photo: it shows the business's own jobs. Any failure only means no stock photos.
// Usage: node stock.mjs find|pick <fastDir>
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { gapSlots } from "./photo-plan.mjs";

const [mode, dir = "work/fast"] = process.argv.slice(2);
const SD = path.join(dir, "stock");
const CACHE = ".pixabay-cache/search.json";
const DAY = 24 * 3600 * 1000;
const PER = 9; // candidates shown for each spot, from up to 3 searches
const say = (s) => console.log(`stock: ${s}`);
const sharp = (await import("sharp")).default;
const A = JSON.parse(fs.readFileSync(path.join(dir, "checked.json"), "utf8")).answer;
const trade = String(A.trade || "").toLowerCase();
const okHost = (u) => { try { const h = new URL(u).hostname; return /^https:$/.test(new URL(u).protocol) && (h === "pixabay.com" || h.endsWith(".pixabay.com")); } catch { return false; } };
async function get(u, ms = 20000) {
  const r = await fetch(u, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

// ---------- find ----------
// search words: the answer's own, then the service name, then the trade
const STOP = new Set(["and", "the", "a", "an", "of", "for", "with", "to", "in", "on", "service", "services", "llc", "inc", "co", "company",
  "professional", "residential", "commercial", "local", "your", "our", "we", "us", "repair", "repairs"]);
// numbers ("24/7") only narrow a search to the wrong photos
const query = (s) => String(s || "").toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)
  .filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w)).slice(0, 5).join(" ").slice(0, 100);
// a one-word service name searches with the trade beside it: "emergency" alone found firefighters and surgeons
const tradeWord = query(trade).split(" ")[0] || "";
const titleQuery = (t) => { const q = query(t); return q && !q.includes(" ") && tradeWord && !q.includes(tradeWord) ? `${q} ${tradeWord}` : q; };
const queriesFor = (slot) => [...new Set([query(slot.stock), slot.kind === "svc" ? titleQuery(slot.title) : "", query(slot.kind === "about" ? `${trade} tools` : trade)]
  .filter(Boolean))];
// tags that mean posed people or not a photograph; faces and lettering the tags miss are Claude's to catch
const PEOPLE = /\b(people|person|man|men|woman|women|girl|girls|boy|boys|child|children|kid|kids|baby|portrait|face|faces|model|selfie|couple|family|businessman|businesswoman|smile|smiling)\b/i;
const NOT_PHOTO = /\b(ai|generated|illustration|render|rendering|3d|cartoon|drawing|vector|clipart|mockup|logo|text|typography|quote)\b/i;

async function find() {
  const KEY = String(process.env.PIXABAY_API_KEY || "").trim();
  if (!KEY) return say("no PIXABAY_API_KEY, skipped");
  const slots = gapSlots(A);
  if (!slots.length) return say("every spot has a real photo");
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch { /* first build */ }
  for (const [q, c] of Object.entries(cache)) if (!(Date.now() - c.t < DAY)) delete cache[q];
  let calls = 0;
  async function search(q) {
    if (cache[q]) return cache[q].hits;
    const u = new URL("https://pixabay.com/api/");
    const p = { key: KEY, q, lang: "en", image_type: "photo", orientation: "horizontal", safesearch: "true", min_width: "1280", per_page: "40", order: "popular" };
    for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
    calls++;
    const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
    const text = await r.text();
    if (!r.ok) throw new Error(`pixabay ${r.status} ${text.split(KEY).join("***").slice(0, 120)}`);
    const hits = (JSON.parse(text).hits || []).filter((h) => h.type === "photo" && okHost(h.webformatURL) && okHost(h.largeImageURL))
      .map((h) => ({ id: h.id, page: h.pageURL, tags: String(h.tags || ""), user: String(h.user || ""), web: h.webformatURL, large: h.largeImageURL }));
    cache[q] = { t: Date.now(), hits };
    return hits;
  }
  const shown = new Set(); // a photo goes on one spot's sheet only, so no two spots can pick it
  fs.mkdirSync(path.join(SD, "cand"), { recursive: true });
  const out = [];
  for (const [i, slot] of slots.entries()) {
    const qs = queriesFor(slot), cands = [];
    for (const q of qs) {
      if (cands.length >= PER) break;
      let hits = [];
      try { hits = await search(q); } catch (e) { say(`"${q}": ${e.message}`); continue; }
      const before = cands.length;
      const room = (q === qs[0] && qs.length > 1 ? 5 : PER) - cands.length; // the first search gives at most 5, so the sheet is not all one search
      if (room <= 0) continue;
      const next = hits.filter((h) => !shown.has(h.id) && !PEOPLE.test(h.tags) && !NOT_PHOTO.test(h.tags)).slice(0, room + 2);
      // the previews load side by side; one that will not load is skipped
      const loaded = await Promise.all(next.map((h) => get(h.web).then((b) => sharp(b).rotate().resize(640, 640, { fit: "inside" }).jpeg({ quality: 85 }).toBuffer()).catch(() => null)));
      for (const [k, h] of next.entries()) {
        if (cands.length >= PER || cands.length - before >= room || !loaded[k] || shown.has(h.id)) continue;
        const file = path.join(SD, "cand", `${i + 1}-${cands.length + 1}.jpg`);
        fs.writeFileSync(file, loaded[k]);
        shown.add(h.id);
        cands.push({ n: cands.length + 1, id: h.id, page: h.page, tags: h.tags, user: h.user, large: h.large, file, q });
      }
    }
    out.push({ ...slot, queries: qs, cands });
    say(`${slot.file}: ${cands.length} found (${qs.map((q) => `"${q}"`).join(", ")})`);
  }
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  // one sheet a spot: 3 across, up to 3 down, each photo whole on dark grey with its number in the corner
  const TW = 400, TH = 267, G = 8;
  for (const [i, s] of out.entries()) {
    if (!s.cands.length) continue;
    const tiles = [];
    for (const [k, c] of s.cands.entries()) {
      const left = G + (k % 3) * (TW + G), top = G + Math.floor(k / 3) * (TH + G);
      tiles.push({ input: await sharp(c.file).resize(TW, TH, { fit: "contain", background: "#222" }).toBuffer(), left, top });
      tiles.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="44" height="36"><rect width="44" height="36" fill="#000"/><text x="22" y="27" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="bold" fill="#fff" text-anchor="middle">${k + 1}</text></svg>`), left, top });
    }
    const rows = Math.ceil(s.cands.length / 3);
    await sharp({ create: { width: 3 * TW + 4 * G, height: rows * TH + (rows + 1) * G, channels: 3, background: "#111" } })
      .composite(tiles).jpeg({ quality: 82 }).toFile(path.join(SD, `sheet-${i + 1}.jpg`));
  }
  fs.writeFileSync(path.join(SD, "candidates.json"), JSON.stringify({ trade, slots: out }, null, 1));
  say(`${out.filter((s) => s.cands.length).length} of ${slots.length} spots have candidates, ${calls} Pixabay searches (${Object.keys(cache).length} kept for 24 hours)`);
}

// ---------- pick ----------
const int = (min, max) => ({ type: "integer", minimum: min, maximum: max });
const PROMPT = (t) => `You choose stock photos for the website of a small local ${t || "trade"} business in the United States. Each sheet holds up to 9 numbered candidate photos for one spot on the page. For every sheet, give the number of the one photo that best fits that spot, or 0 when none is right. A wrong photo is worse than none: with 0 the page gets a drawn picture instead.

A photo may be picked only when all of this is true:
- It plainly shows what the spot asks for. For a service, that service being done or its finished result: a related but different job does not count. The example in brackets is only one photo that would fit; any photo that clearly shows the service is right.
- It is a real photograph, not an illustration, 3D render or AI image. Sharp, well lit, level (the camera was not tilted), one clear subject.
- No person's face can be seen. Hands at work, or a worker seen from behind or far away, is fine.
- No company names, logos or brand names you can read, on vehicles, clothes, tools, equipment, signs or packaging.
- It looks like work a local tradesperson does in the United States: not a showroom, factory, laboratory or studio shot, and nothing that looks foreign (plugs and sockets, street signs, number plates, right-hand drive, building styles).
- It looks good large on a phone: not cluttered, not dark, not a close-up texture with nothing to recognise.
Never pick the same photo for two sheets. For each sheet say in a few words why.`;
// the spot is what counts; the scene Claude wrote for a drawing is only one example of a photo that would fit
const want = (s) => s.kind === "hero"
  ? `the hero, the wide photo behind the headline at the top of the page: the finished work or the setting of a ${trade} job${s.scene ? ` (for example: ${s.scene})` : ""}`
  : s.kind === "about" ? `the about section: this trade's tools or equipment, set out neatly, ready for a job`
    : `the service card "${s.title}": this service being done, or its finished result${s.scene ? ` (for example: ${s.scene})` : ""}`;

function ask(content, schema) {
  const args = ["-p", "--model", "claude-sonnet-5-5", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    "--tools", "", "--max-turns", "3", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
    "--system-prompt", "You pick photos for a small local business website. You answer only through the structured output.",
    "--json-schema", JSON.stringify(schema)];
  return new Promise((resolve) => {
    const env = { ...process.env };
    if (env.CLAUDE_CODE_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = env.CLAUDE_CODE_OAUTH_TOKEN.trim();
    const kid = spawn(process.env.CLAUDE_BIN || "claude", args, { stdio: ["pipe", "pipe", "pipe"], env });
    let out = "", err = "";
    const timer = setTimeout(() => kid.kill("SIGKILL"), 150000);
    kid.on("error", (e) => { clearTimeout(timer); resolve({ err: String(e.message || e) }); });
    kid.stdout.on("data", (d) => (out += d));
    kid.stderr.on("data", (d) => (err += d));
    kid.on("close", (code) => {
      clearTimeout(timer);
      const msgs = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const res = msgs.find((m) => m.type === "result");
      const limited = msgs.some((m) => m.type === "rate_limit_event" && m.rate_limit_info && m.rate_limit_info.status === "rejected");
      resolve({ res, limited, err: `exit ${code} ${err.slice(-300)}` });
    });
    kid.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
  });
}

async function pick() {
  let C;
  try { C = JSON.parse(fs.readFileSync(path.join(SD, "candidates.json"), "utf8")); } catch { return say("nothing was found, nothing to pick"); }
  const slots = C.slots.map((s, i) => ({ ...s, sheet: path.join(SD, `sheet-${i + 1}.jpg`) })).filter((s) => s.cands.length && fs.existsSync(s.sheet));
  if (!slots.length) return say("no candidates, nothing to pick");
  const content = [];
  slots.forEach((s, i) => {
    content.push({ type: "text", text: `Sheet ${i + 1}: ${want(s)}` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(s.sheet).toString("base64") } });
  });
  content.push({ type: "text", text: PROMPT(C.trade) });
  const schema = { type: "object", additionalProperties: false, required: ["picks"], properties: { picks: { type: "array", minItems: slots.length, maxItems: slots.length,
    items: { type: "object", additionalProperties: false, required: ["sheet", "photo", "why"], properties: { sheet: int(1, slots.length), photo: int(0, PER), why: { type: "string", maxLength: 200 } } } } } };
  const t0 = Date.now();
  let r = await ask(content, schema);
  if (r.limited) { say("Claude hit a rate limit; one more try in 20 seconds"); await new Promise((s) => setTimeout(s, 20000)); r = await ask(content, schema); }
  const picks = r.res && !r.res.is_error && r.res.structured_output && r.res.structured_output.picks;
  if (!Array.isArray(picks)) return say(`Claude gave no picks (${r.res ? `${r.res.subtype} ${String(r.res.result || "").slice(0, 160)}` : r.err})`);
  fs.mkdirSync(path.join(SD, "out"), { recursive: true });
  const meta = {}, taken = new Set(), lines = [];
  for (const [i, s] of slots.entries()) {
    const p = picks.find((x) => x.sheet === i + 1);
    const c = p && p.photo > 0 ? s.cands.find((x) => x.n === p.photo) : null;
    const why = String((p && p.why) || "").replace(/\s+/g, " ").slice(0, 120);
    if (!c) { lines.push(`${s.file}: none (${why || "no answer"})`); continue; }
    if (taken.has(c.id) || !okHost(c.large)) { lines.push(`${s.file}: none (picked twice)`); continue; }
    try {
      const [w, h] = s.kind === "hero" ? [1280, 640] : [960, 640];
      const buf = await sharp(await get(c.large, 30000)).rotate().resize(w, h, { fit: "cover", position: "attention" }).webp({ quality: 82 }).toBuffer();
      fs.writeFileSync(path.join(SD, "out", s.file), buf); // sharp writes no metadata
      taken.add(c.id);
      meta[s.file] = { id: c.id, page: c.page, user: c.user, tags: c.tags.slice(0, 120) };
      lines.push(`${s.file}: Pixabay ${c.id} (${why})`);
    } catch (e) { lines.push(`${s.file}: none (download failed: ${String(e.message || e).slice(0, 60)})`); }
  }
  fs.writeFileSync(path.join(SD, "out", "stock.json"), JSON.stringify(meta, null, 1));
  say(`Claude picked in ${Math.round((Date.now() - t0) / 1000)}s: ${Object.keys(meta).length} of ${slots.length} spots`);
  for (const l of lines) say(`  ${l}`);
}

if (mode === "find") await find();
else if (mode === "pick") await pick();
else { console.error("usage: node stock.mjs find|pick <fastDir>"); process.exit(2); }
