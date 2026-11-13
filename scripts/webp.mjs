// The picture file check, shared by fill.mjs and client-checks.mjs: a real WebP file with no EXIF or XMP, and its size.
import fs from "node:fs";

export function webpInfo(file) {
  if (!fs.existsSync(file)) return null;
  const b = fs.readFileSync(file);
  if (b.length < 30 || b.length > 6e6 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  let w = 0, h = 0, meta = false;
  for (let o = 12; o + 8 <= b.length;) {
    const id = b.toString("latin1", o, o + 4), n = b.readUInt32LE(o + 4), d = o + 8;
    if (d + n > b.length) return null;
    if (id === "VP8X") { if (b[d] & 0x0c) meta = true; w = 1 + b.readUIntLE(d + 4, 3); h = 1 + b.readUIntLE(d + 7, 3); }
    else if (id === "VP8 " && !w) { w = b.readUInt16LE(d + 6) & 0x3fff; h = b.readUInt16LE(d + 8) & 0x3fff; }
    else if (id === "VP8L" && !w) { const v = b.readUInt32LE(d + 1); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1; }
    else if (id === "EXIF" || id === "XMP ") meta = true;
    o = d + n + (n & 1);
  }
  return w && h && !meta ? { w, h } : null;
}
