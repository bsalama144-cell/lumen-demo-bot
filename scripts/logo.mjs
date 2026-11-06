// The profile's own logo, ready for the header: the plain background box cut away (never the lettering recoloured),
// margins trimmed, and the header colour it was drawn for. Runs in the build job after Claude names the logo photo.
// Usage: node logo.mjs <in.webp> <out.webp>   prints JSON { w, h, header: "ink" | "white", cut: true | false }
import fs from "node:fs";
import sharp from "sharp";

const [src, out] = process.argv.slice(2);
const img = sharp(fs.readFileSync(src)).ensureAlpha();
const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const px = (i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// the border: if nearly all of it is one colour, that colour is a background box drawn around the logo
const border = [];
for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
for (let y = 0; y < H; y++) border.push(y * W, y * W + W - 1);
const cols = border.map((i) => px(i));
const med = [0, 1, 2].map((k) => cols.map((c) => c[k]).sort((a, b) => a - b)[cols.length >> 1]);
const opaqueBorder = cols.filter((c) => c[3] > 200);
const solid = opaqueBorder.length > cols.length * 0.9 && opaqueBorder.filter((c) => dist(c, med) < 40).length > opaqueBorder.length * 0.9;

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
