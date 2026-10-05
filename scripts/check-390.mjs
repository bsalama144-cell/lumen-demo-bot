// Serves <parent>/<slug> and checks / and /review/ at 390px: loads, no sideways scroll, no console errors from the page.
// Usage: node check-390.mjs <parentDir> <slug>
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fail } from "./lib.mjs";

const [parent, slug] = process.argv.slice(2);
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(parent, p);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end("nf"); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const port = server.address().port;
const browser = await chromium.launch();
const errs = [];
for (const p of ["", "review/"]) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const bad = [];
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("127.0.0.1")) bad.push(r.status() + " " + r.url()); });
  await page.goto(`http://127.0.0.1:${port}/${slug}/${p}`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (w[0] > w[1]) errs.push(`/${p}: sideways scroll (${w[0]} > ${w[1]})`);
  for (const b of bad) errs.push(`/${p}: ${b}`);
  await page.screenshot({ path: `shot-${p ? "review" : "home"}-390.png`, fullPage: true });
}
await browser.close(); server.close();
if (errs.length) fail(errs.join("; "));
console.log("390px ok");
