// A round badge logo is one connected shape. When Claude's box takes only its middle (emblem and name), the old rule
// (keep whole shapes mostly inside the box) dropped the badge and kept specks of lettering: MD Property Solutions'
// header logo came out a 640x34 strip (2026-11-21). A box that cuts through the artwork's main shape is ignored, so the
// logo stays whole, as designed. A flyer whose logo is its own shapes is still cut to the box.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ROOT, runNode } from "./helpers/fixture.mjs";
import { PROMPT } from "../scripts/fast-schema.mjs";

const dir = path.join(ROOT, "work/test-logo-badge");
const svgFile = async (name, svg) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, name);
  await sharp(Buffer.from(svg)).webp({ quality: 95 }).toFile(f);
  return f;
};
const cut = (src, box) => {
  const r = runNode(path.join(ROOT, "scripts/logo.mjs"), [src, path.join(dir, "out-" + path.basename(src)), box], { cwd: ROOT });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test("a round badge with a box around its middle stays whole", async () => {
  // white square, gold ring around a navy circle, white name lettering and a gold emblem inside, phone row below
  const src = await svgFile("badge.webp", `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600">
    <rect width="600" height="600" fill="#ffffff"/>
    <circle cx="300" cy="300" r="290" fill="#d9a62e"/><circle cx="300" cy="300" r="270" fill="#0b1f4d"/>
    <polygon points="200,230 300,140 400,230" fill="#d9a62e"/>
    <rect x="130" y="260" width="340" height="40" fill="#ffffff"/>
    <rect x="180" y="380" width="240" height="40" fill="#d9a62e"/></svg>`);
  const r = cut(src, "0.1,0.17,0.9,0.6");
  assert.ok(r.w / r.h > 0.8 && r.w / r.h < 1.25, `expected the whole round badge, got ${r.w}x${r.h}`);
});

test("a flyer whose logo is its own shapes is still cut to the box", async () => {
  // white flyer: a navy logo block at the top, three rows of dark text below it, outside the box
  const src = await svgFile("flyer.webp", `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">
    <rect width="600" height="800" fill="#ffffff"/>
    <rect x="150" y="60" width="300" height="150" fill="#0b1f4d"/>
    <rect x="60" y="420" width="480" height="40" fill="#222222"/>
    <rect x="60" y="520" width="480" height="40" fill="#222222"/>
    <rect x="60" y="620" width="480" height="40" fill="#222222"/></svg>`);
  const r = cut(src, "0.2,0.05,0.8,0.3");
  assert.ok(r.w / r.h > 1.6 && r.w / r.h < 2.4, `expected only the 300x150 logo block, got ${r.w}x${r.h}`);
});

// 22 Dec 2026: about 12 of the 62 demos with the business's own picture as their logo showed a business card, a flyer or an
// ad there, shrunk until nobody could read it. Those are never the logo now: the workflow letters one from the name.
test("the prompt never takes a business card, a flyer or an ad for the logo", () => {
  const line = (field) => PROMPT.split("\n").find((l) => l.startsWith(`- ${field}:`));
  assert.match(line("logo_photo"), /not [^.]*a business card, flyer, ad or price list/);
  assert.match(line("logo_photo"), /They are all 0/);
  // the crop line once told it to box the name out of "a busy flyer", and the logo came out with half words in it
  assert.doesNotMatch(line("logo_crop"), /flyer|card|\bads?\b/);
});
