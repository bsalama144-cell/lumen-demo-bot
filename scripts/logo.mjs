// The profile's own logo, ready for the header: the plain background box cut away (never the lettering recoloured),
// margins trimmed, and the header colour it was drawn for. Runs in the build job after Claude names the logo photo.
// Usage: node logo.mjs <in.webp> <out.webp> [left,top,right,bottom]   prints JSON { w, h, header: "ink" | "white", cut }
// The optional box (fractions of the photo) keeps the emblem and name of a busy, flyer-style logo.
import fs from "node:fs";
import sharp from "sharp";

const [src, out, box] = process.argv.slice(2);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const raw = async (s) => s.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const borderOf = (W, H) => {
  const b = [];
  for (let x = 0; x < W; x++) b.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) b.push(y * W, y * W + W - 1);
  return b;
};

// the background box is read off the whole image's edges: if nearly all of them are one colour, that colour is a box
// drawn around the logo (a crop can cut through the artwork, so its own edges prove nothing)
const input = fs.readFileSync(src);
const whole = await raw(sharp(input, { failOn: "none" }));
const wpx = (i) => [whole.data[i * 4], whole.data[i * 4 + 1], whole.data[i * 4 + 2], whole.data[i * 4 + 3]];
const wcols = borderOf(whole.info.width, whole.info.height).map(wpx);
const med = [0, 1, 2].map((k) => wcols.map((c) => c[k]).sort((a, b) => a - b)[wcols.length >> 1]);
const opaque = wcols.filter((c) => c[3] > 200);
const solid = opaque.length > wcols.length * 0.9 && opaque.filter((c) => dist(c, med) < 40).length > opaque.length * 0.85;

let img = sharp(input, { failOn: "none" });
const b = String(box || "0,0,1,1").split(",").map(Number);
if (b.length === 4 && b.every((v) => v >= 0 && v <= 1) && b[2] - b[0] > 0.15 && b[3] - b[1] > 0.15 && (b[0] > 0 || b[1] > 0 || b[2] < 1 || b[3] < 1)) {
  const W0 = whole.info.width, H0 = whole.info.height;
  img = sharp(await sharp(input, { failOn: "none" }).extract({ left: Math.round(b[0] * W0), top: Math.round(b[1] * H0), width: Math.round((b[2] - b[0]) * W0), height: Math.round((b[3] - b[1]) * H0) }).png().toBuffer());
}
const { data, info } = await raw(img);
const { width: W, height: H } = info;
const px = (i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
const border = borderOf(W, H);

let cut = false;
if (solid) {
  // flood fill from the edges over pixels close to the background colour, so the same colour inside the logo stays
  const seen = new Uint8Array(W * H);
  const stack = border.filter((i) => dist(px(i), med) < 40);
  for (const i of stack) seen[i] = 1;
  while (stack.length) {
    const i = stack.pop();
    const d = dist(px(i), med);
    data[i * 4 + 3] = d < 28 ? 0 : Math.min(data[i * 4 + 3], Math.round(((d - 28) / 22) * 255)); // soft 1 to 2 px edge
    const x = i % W, y = (i / W) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
      if (j >= 0 && !seen[j] && dist(px(j), med) < 50) { seen[j] = 1; stack.push(j); }
    }
  }
  cut = true;
}

// which ground the logo was drawn for: its old background if it had one, else the colour of its own ink
let header;
if (solid) header = lum(med) < 0.45 ? "ink" : "white";
else {
  let s = 0, n = 0;
  for (let i = 0; i < W * H; i++) if (data[i * 4 + 3] > 200) { s += lum(px(i)); n++; }
  header = n && s / n > 0.6 ? "ink" : "white";
}

const res = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 })
  .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).webp({ quality: 90, alphaQuality: 100 })
  .toBuffer({ resolveWithObject: true });
fs.writeFileSync(out, res.data);
console.log(JSON.stringify({ w: res.info.width, h: res.info.height, header, cut }));
