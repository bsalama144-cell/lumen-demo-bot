// AI pictures for demos only (Baraa, 2026-11-06: demos only, as a backup when real photos are missing; AI logo when the
// profile has none). Google's image model draws a trade scene for the hero when the profile has fewer than 3 photos, and
// a trade emblem for the header badge. Never people, faces, logos, lettering or signs. Every picture carries Google's
// SynthID watermark. The client's real photos and logo replace them at launch. Never fatal: on any trouble it writes
// nothing and the page uses the plain hero and an initials badge.
// Usage: node aiart.mjs   reads work/profile.json and work/fast/photos.json; writes work/fast/ai/hero.webp, emblem.webp
import fs from "node:fs";
import sharp from "sharp";

const KEY = String(process.env.GEMINI_API_KEY || "").trim();
const OUT = "work/fast/ai";
const MODEL = "gemini-nano-banana-2.1"; // pinned; Google names it the current image model (aistudio.google.com/docs/image-generation)
if (!KEY) { console.log("ai pictures: no GEMINI_API_KEY, skipped"); process.exit(0); }
const p = JSON.parse(fs.readFileSync("work/profile.json", "utf8"));
const photos = fs.existsSync("work/fast/photos.json") ? JSON.parse(fs.readFileSync("work/fast/photos.json", "utf8")) : [];
const trade = [p.categoryName, ...(p.categories || []), p.title].filter(Boolean).join(" ");

// [pattern, hero scene, emblem motif]
const TRADES = [
  [/plumb|drain|sewer|water heater|pipe/i, "under a clean modern kitchen sink: a new chrome trap, white supply lines and a shiny shutoff valve, neat and dry, soft daylight", "a pipe wrench crossed with a water drop"],
  [/hvac|heating|air condition|furnace|cooling|heat pump/i, "a modern outdoor air conditioning condenser on a level concrete pad beside a clean house wall, green lawn, sunny afternoon", "a snowflake beside a flame"],
  [/electric/i, "a neatly wired open home electrical panel with tidy, organized wiring and new breakers, warm work light", "a lightning bolt"],
  [/pressure|power wash|soft wash/i, "a concrete driveway half cleaned by pressure washing, a crisp line between grimy and bright clean concrete, fine water spray, sunny day", "a spray nozzle with a fan of water"],
  [/landscap|lawn|garden|yard|tree|mow/i, "a freshly mowed striped green lawn with crisp edged flower beds, dark mulch and trimmed shrubs in front of a house, golden hour", "a leaf over blades of grass"],
  [/junk|haul|removal|clean ?out|dumpster/i, "a clean empty garage with a freshly swept concrete floor and the door open to daylight", "a pickup truck carrying boxes"],
  [/paint/i, "a freshly painted living room wall in a warm neutral colour, a roller and tray on a drop cloth, bright natural light", "a paint roller"],
  [/tow|roadside|wrecker/i, "a plain white flatbed tow truck with no lettering parked on a quiet road at dusk, headlights on", "a tow truck with a hook"],
  [/detail|car wash/i, "a glossy freshly detailed dark car with water beading on the hood, soft studio light", "a car with a sparkle"],
  [/carpet|upholster|sofa|rug|clean|maid|janitor/i, "a spotless light coloured sofa and clean carpet in a bright tidy living room", "a sofa with a sparkle"],
  [/roof|gutter/i, "a new dark asphalt shingle roof on a house under a clear blue sky", "a house roof"],
  [/weld|fabricat/i, "bright welding sparks over a steel joint in a dark workshop, close up", "a welding torch with a spark"],
  [/mechanic|auto repair|car repair|brake|tire/i, "an open car hood showing a clean engine bay, tools on a fender cover, garage light", "a wrench crossed with a gear"],
  [/fenc/i, "a new wooden privacy fence along a green backyard on a sunny day", "a fence"],
  [/pool/i, "a sparkling clean backyard swimming pool on a sunny day", "a wave"],
  [/mov/i, "neatly stacked moving boxes and padded furniture blankets in a bright empty room", "a box with an arrow"],
  [/handyman|carpent|remodel|renovat|contractor|construction|drywall|tile|floor|deck/i, "a bright, newly finished room with fresh drywall, clean trim and a wood floor, a tool bag on a workbench", "a hammer crossed with a wrench"],
];
const match = TRADES.find(([re]) => re.test(trade));
const scene = match ? match[1] : "a clean, well kept house exterior on a sunny day";
const motif = match ? match[2] : "a house with a check mark";

// the response's image, wherever this API revision puts it
const findImage = (o) => {
  if (!o || typeof o !== "object") return null;
  if (typeof o.data === "string" && o.data.length > 1000 && /image/.test(String(o.mime_type || o.mimeType || o.type || "image"))) return o.data;
  for (const v of Object.values(o)) { const d = findImage(v); if (d) return d; }
  return null;
};
async function gen(prompt, aspect) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "x-goog-api-key": KEY, "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
    body: JSON.stringify({ model: MODEL, input: prompt, response_format: { type: "image", aspect_ratio: aspect, image_size: "1K" }, generation_config: { thinking_level: "minimal" } }),
    signal: AbortSignal.timeout(45000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text.replace(KEY, "***").slice(0, 200)}`);
  const data = findImage(JSON.parse(text));
  if (!data) throw new Error("no image in the response");
  return Buffer.from(data, "base64");
}

fs.mkdirSync(OUT, { recursive: true });
const NO = "No people, no faces, no hands, no text, no letters, no numbers, no logos, no signs, no watermarks.";
const jobs = [];
if (photos.length < 3) {
  jobs.push(gen(`Photorealistic wide photograph: ${scene}. Natural, true to life, professional photography, sharp focus. ${NO}`, "3:2")
    .then(async (buf) => {
      // sharp writes no metadata unless asked to
      await sharp(buf, { failOn: "none" }).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 80 }).toFile(`${OUT}/hero.webp`);
      return "hero";
    }));
}
jobs.push(gen(`A flat vector icon of ${motif}. Bold, simple, solid black shapes with thick even strokes, centered with a generous white margin, on a pure white background. No text, no letters, no words, no numbers, no border, no shadow, no gradient, no texture.`, "1:1")
  .then(async (buf) => {
    // black on white becomes white with transparency, to sit on the brand colour badge
    const { data, info } = await sharp(buf, { failOn: "none" }).greyscale().resize(512, 512, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
    const rgba = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0; i < info.width * info.height; i++) {
      const a = Math.max(0, Math.min(255, Math.round(((235 - data[i]) / 175) * 255)));
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 255;
      rgba[i * 4 + 3] = a;
    }
    await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).trim({ threshold: 1 }).resize(256, 256, { fit: "inside" })
      .webp({ quality: 90, alphaQuality: 100 }).toFile(`${OUT}/emblem.webp`);
    return "emblem";
  }));

const t0 = Date.now();
const res = await Promise.allSettled(jobs);
const made = res.filter((x) => x.status === "fulfilled").map((x) => x.value);
const errs = res.filter((x) => x.status === "rejected").map((x) => String(x.reason && x.reason.message || x.reason).slice(0, 160));
console.log(`ai pictures: ${made.join(", ") || "none"} in ${Math.round((Date.now() - t0) / 1000)}s${errs.length ? ` (failed: ${errs.join("; ")})` : ""}`);
