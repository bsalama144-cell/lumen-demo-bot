// The look of a built page in a real browser (design 7.4 step 5: the page holds its shape at 390 px and at desktop
// width). A page is loaded the way the client's domain will serve it: the blog's own files from the build, everything
// else (his styles, scripts, fonts and pictures) from his live site. Nothing outside this machine is asked by the
// browser itself, so no chat widget, counter or other third party ever sees the check.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { UA } from "../scripts/lib.mjs";
import { PASS_HEADER } from "../blog-worker/src/logic.js";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".xml": "application/xml" };

async function serveSite(root, origin, fetchFn) {
  const kept = new Map();   // one asking per address, however many pages and widths use it
  // The pass header has a Worker already routed on his site hand back the site's own bytes.
  const fromSite = (at) => {
    if (!kept.has(at)) {
      kept.set(at, (async () => {
        const r = await fetchFn(origin + at, { headers: { "user-agent": UA, accept: "*/*", [PASS_HEADER]: "pass" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
        return { status: r.status, type: r.headers.get("content-type") || "application/octet-stream", body: Buffer.from(await r.arrayBuffer()) };
      })().catch(() => ({ status: 502, type: "text/plain", body: Buffer.alloc(0) })));
    }
    return kept.get(at);
  };
  const server = http.createServer(async (req, res) => {
    const send = (status, type, body) => { res.writeHead(status, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    if (req.method !== "GET" && req.method !== "HEAD") return send(405, "text/plain", "");
    let u, p;
    try { u = new URL(req.url, "http://x"); p = decodeURIComponent(u.pathname); } catch { return send(400, "text/plain", ""); }
    if (p.includes("\0") || p.split("/").some((s) => s.startsWith("."))) return send(403, "text/plain", "");
    if (p === "/blog" || p.startsWith("/blog/") || p === "/feed.xml") {
      try {
        let f = fs.realpathSync(path.resolve(root, "." + p));
        if (fs.statSync(f).isDirectory()) f = fs.realpathSync(path.join(f, "index.html"));
        if (f.startsWith(root + path.sep) && fs.statSync(f).isFile()) return send(200, TYPES[path.extname(f)] || "application/octet-stream", fs.readFileSync(f));
      } catch { /* not one of the built files: his site answers, as it will on his domain */ }
    }
    const r = await fromSite(u.pathname + u.search);
    send(r.status, r.type, r.body);
  });
  await new Promise((ok, err) => server.once("error", err).listen(0, "127.0.0.1", ok));
  return server;
}

// origin   the client's live site (https://his-domain)
// distDir  his built folder (the one that holds blog/)
// paths    the pages to look at, such as /blog/ and /blog/<slug>/
// launch   gives a Playwright browser. Left out: the Google Chrome already on the machine.
// shots    a folder to keep one full-page picture per page and width, or null
// Gives one sentence per thing that is wrong. An empty list means every page held its shape.
export async function shapeProblems({ origin, distDir, paths = [], widths = [390, 1280], launch = null, fetchFn = fetch, shots = null }) {
  if (!paths.length) return [];
  let root;
  try { root = fs.realpathSync(distDir); } catch { throw new Error(`the built pages were not found (${distDir})`); }
  const server = await serveSite(root, String(origin).replace(/\/+$/, ""), fetchFn);
  const local = `http://127.0.0.1:${server.address().port}`;
  const out = [];
  let browser = null;
  try {
    browser = launch ? await launch() : await (await import("playwright")).chromium.launch({ channel: "chrome" });
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.route("**/*", (route) => (route.request().url().startsWith(`${local}/`) ? route.continue() : route.abort()));
      for (const p of paths) {
        const page = await context.newPage();
        const say = (s) => { const line = `${p} at ${width}px: ${s}`; if (!out.includes(line)) out.push(line); };
        const errors = [], bad = [];
        page.on("pageerror", (e) => errors.push(String((e && e.message) || e)));
        page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(`${local}/`)) bad.push({ status: r.status(), at: new URL(r.url()).pathname }); });
        let status = 0;
        try { const r = await page.goto(local + p, { waitUntil: "load", timeout: 30000 }); status = r ? r.status() : 0; } catch { /* nothing loaded: status stays 0 */ }
        if (status !== 200) { say(status ? `the page answered ${status}` : "the page did not load"); await page.close(); continue; }
        await page.waitForTimeout(400);
        const [wide, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
        if (wide > screen) say(`the page is wider than the screen (${wide} against ${screen})`);
        for (const e of errors) say(`a script on the page failed (${e.replace(/\s+/g, " ").slice(0, 120)})`);
        for (const b of bad) if (b.at !== "/favicon.ico") say(`${b.at} answered ${b.status}`);
        if (shots) {
          fs.mkdirSync(shots, { recursive: true });
          const name = p.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-") || "home";
          await page.screenshot({ path: path.join(shots, `${name}-${width}.png`), fullPage: true });
        }
        await page.close();
      }
      await context.close();
    }
  } finally {
    if (browser) await browser.close();
    server.close();
  }
  return out;
}
