// The profile's own logo, ready for the header, never recoloured. Runs in the build job after Claude names the logo photo.
// Usage: node logo.mjs <in.webp> <out.webp> [left,top,right,bottom]   prints JSON { w, h, header: "ink" | "white", cut, boxed }
// - Ground: the colour nearly all of the image's edge is. A flat, even ground is a box drawn around the logo and is cut
//   away. A textured or shaded ground (grunge, gradient) is part of the artwork: cutting it eats the lettering's outlines
//   and leaves it faded, so the logo keeps it and shows as a badge (boxed).
// - Crop: Claude's box (fractions of the photo, for a busy flyer) is only roughly right. Every shape it cuts through is
//   kept whole when most of it is inside the box and left out when most of it is outside, so no letter is cut in half.
// - Specks: on a cut logo, small marks far from the artwork (a screenshot's lens icon, dust) are dropped.
import fs from "node:fs";
import sharp from "sharp";

const [src, out, box] = process.argv.slice(2);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

const input = fs.readFileSync(src);
const { data, info } = await sharp(input, { failOn: "none" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, N = W * H;
const px = (i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];

// ---------- ground ----------
const edge = [];
for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
for (let y = 0; y < H; y++) edge.push(y * W, y * W + W - 1);
const ecols = edge.map(px);
const med = [0, 1, 2].map((k) => ecols.map((c) => c[k]).sort((a, b) => a - b)[ecols.length >> 1]);
const opaque = ecols.filter((c) => c[3] > 200);
const near = opaque.filter((c) => dist(c, med) < 40);
const solid = opaque.length > ecols.length * 0.9 && near.length > opaque.length * 0.85;
const nd = near.map((c) => dist(c, med)).sort((a, b) => a - b);
const spread = nd.reduce((s, v) => s + v, 0) / Math.max(1, nd.length);
const flat = solid && spread < 4; // JPEG noise on an even colour stays under 4; grunge and gradients do not

// ---------- artwork mask and its shapes ----------
const INK = flat ? 40 : Math.max(70, 3 * (nd[Math.floor(nd.length * 0.95)] || 0));
const ink = new Uint8Array(N);
for (let i = 0; i < N; i++) ink[i] = data[i * 4 + 3] > 128 && (!solid || dist(px(i), med) > INK) ? 1 : 0;
const label = new Int32Array(N).fill(-1);
const comps = []; // { seed, area, x0, y0, x1, y1, inside }
const b = String(box || "0,0,1,1").split(",").map(Number);
const useBox = solid && b.length === 4 && b.every((v) => v >= 0 && v <= 1) && b[2] - b[0] > 0.15 && b[3] - b[1] > 0.15 && (b[0] > 0 || b[1] > 0 || b[2] < 1 || b[3] < 1);
let [BL, BT, BR, BB] = useBox ? [Math.round(b[0] * W), Math.round(b[1] * H), Math.round(b[2] * W), Math.round(b[3] * H)] : [0, 0, W, H];
for (let s = 0; s < N; s++) {
  if (!ink[s] || label[s] >= 0) continue;
  const c = { seed: s, area: 0, x0: W, y0: H, x1: 0, y1: 0, inside: 0 };
  const id = comps.length;
  const stack = [s];
  label[s] = id;
  while (stack.length) {
    const i = stack.pop();
    const x = i % W, y = (i / W) | 0;
    c.area++;
    if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
    if (x >= BL && x < BR && y >= BT && y < BB) c.inside++;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (ink[j] && label[j] < 0) { label[j] = id; stack.push(j); }
    }
  }
  comps.push(c);
}

// ---------- which shapes the logo is: whole shapes, mostly inside Claude's box ----------
const keep = comps.map((c) => c.inside * 2 >= c.area && c.inside > 0);
// a box that cuts through the artwork's main shape (a round badge or seal is one shape) would keep only specks of it,
// so the box is ignored and the logo stays whole, as designed
if (useBox) {
  let inBox = 0;
  for (let y = BT; y < BB; y++) for (let x = BL; x < BR; x++) if (ink[y * W + x]) inBox++;
  const keptIn = comps.reduce((s, c, k) => s + (keep[k] ? c.inside : 0), 0);
  if (keptIn < inBox * 0.5) { keep.fill(true); [BL, BT, BR, BB] = [0, 0, W, H]; }
}
// specks: grow every kept shape by 2.5% and group what touches; a group far from the rest with under 1% of the ink is a
// mark, not the logo (only on a cut logo: on a kept ground there is nothing clean to cut it from)
if (flat) {
  const total = comps.reduce((s, c, k) => s + (keep[k] ? c.area : 0), 0);
  const r = Math.max(2, Math.round(Math.max(BR - BL, BB - BT) * 0.025));
  const grown = new Uint8Array(N), tmp = new Uint8Array(N);
  for (let y = 0; y < H; y++) { // horizontal pass
    let run = 0;
    const on = (x) => (x >= 0 && x < W && ink[y * W + x] && keep[label[y * W + x]] ? 1 : 0);
    for (let x = -r; x < W; x++) {
      run += on(x + r) - on(x - r - 1);
      if (x >= 0) tmp[y * W + x] = run > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < W; x++) { // vertical pass
    let run = 0;
    const on = (y) => (y >= 0 && y < H ? tmp[y * W + x] : 0);
    for (let y = -r; y < H; y++) {
      run += on(y + r) - on(y - r - 1);
      if (y >= 0) grown[y * W + x] = run > 0 ? 1 : 0;
    }
  }
  const group = new Int32Array(N).fill(-1);
  const groupInk = [];
  for (let s = 0; s < N; s++) {
    if (!grown[s] || group[s] >= 0) continue;
    const id = groupInk.length;
    let inkSum = 0;
    const stack = [s];
    group[s] = id;
    while (stack.length) {
      const i = stack.pop();
      if (ink[i] && keep[label[i]]) inkSum++;
      const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && grown[j] && group[j] < 0) { group[j] = id; stack.push(j); }
      }
    }
    groupInk.push(inkSum);
  }
  const big = groupInk.map((v) => v >= total * 0.01);
  comps.forEach((c, k) => { if (keep[k] && !big[group[c.seed]]) keep[k] = false; });
}
let x0 = W, y0 = H, x1 = -1, y1 = -1;
comps.forEach((c, k) => { if (keep[k]) { x0 = Math.min(x0, c.x0); y0 = Math.min(y0, c.y0); x1 = Math.max(x1, c.x1); y1 = Math.max(y1, c.y1); } });
if (x1 < 0) { x0 = BL; y0 = BT; x1 = BR - 1; y1 = BB - 1; } // no shapes found: Claude's box as given

// ---------- the picture ----------
let cut = false, boxed = false;
let img;
if (flat) {
  // the ground cut away by flood fill from the edges, so the same colour inside the logo stays; shapes not kept go too
  const L = x0, T = y0, w = x1 - x0 + 1, h = y1 - y0 + 1;
  const d = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) data.copy(d, y * w * 4, ((T + y) * W + L) * 4, ((T + y) * W + L + w) * 4);
  const q = (i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  const start = stack.filter((i) => dist(q(i), med) < 40);
  stack.length = 0;
  for (const i of start) if (!seen[i]) { seen[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop();
    const dd = dist(q(i), med);
    d[i * 4 + 3] = dd < 28 ? 0 : Math.min(d[i * 4 + 3], Math.round(((dd - 28) / 22) * 255)); // soft 1 to 2 px edge
    const x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !seen[j] && dist(q(j), med) < 50) { seen[j] = 1; stack.push(j); }
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = label[(T + y) * W + L + x];
    if (k >= 0 && !keep[k]) d[(y * w + x) * 4 + 3] = 0;
  }
  img = sharp(d, { raw: { width: w, height: h, channels: 4 } }).trim({ threshold: 1 });
  cut = true;
} else {
  // the ground stays: a little of it around the artwork, like the margin of a badge, but never so much that it takes in
  // part of a shape that was left out
  const foreign = (l, t, r, bt) => {
    for (let y = t; y < bt; y++) for (let x = l; x < r; x++) {
      const k = label[y * W + x];
      if (k >= 0 && !keep[k] && comps[k].area > N * 0.0002) return true;
    }
    return false;
  };
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.06);
  const side = (fn) => { let p = pad; while (p > 0 && fn(p)) p = Math.floor(p * 0.6); return p; };
  const L = Math.max(0, x0 - side((p) => foreign(Math.max(0, x0 - p), y0, x0, y1 + 1)));
  const T = Math.max(0, y0 - side((p) => foreign(x0, Math.max(0, y0 - p), x1 + 1, y0)));
  const R = Math.min(W, x1 + 1 + side((p) => foreign(x1 + 1, y0, Math.min(W, x1 + 1 + p), y1 + 1)));
  const B = Math.min(H, y1 + 1 + side((p) => foreign(x0, y1 + 1, x1 + 1, Math.min(H, y1 + 1 + p))));
  img = sharp(input, { failOn: "none" }).extract({ left: L, top: T, width: R - L, height: B - T });
  boxed = true;
}

// which ground the logo was drawn for: its old background if it had one, else the colour of its own ink
let header;
if (solid) header = lum(med) < 0.45 ? "ink" : "white";
else {
  let s = 0, n = 0;
  for (let i = 0; i < N; i++) if (data[i * 4 + 3] > 200) { s += lum(px(i)); n++; }
  header = n && s / n > 0.6 ? "ink" : "white";
}

const res = await sharp(await img.png().toBuffer())
  .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).webp({ quality: 90, alphaQuality: 100 })
  .toBuffer({ resolveWithObject: true });
fs.writeFileSync(out, res.data);
console.log(JSON.stringify({ w: res.info.width, h: res.info.height, header, cut, boxed }));
