// Shared helpers. Node 20+, no dependencies.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

export const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
export const DEMO_ORIGIN = "https://demo.lumennyc.studio";
export const CHAT_WORKER = "https://lumen-chat.bsalama144.workers.dev";

export function slugify(name) {
  const drop = new Set(["and", "llc", "inc", "co", "corp", "ltd"]);
  const words = String(name || "").toLowerCase().replace(/['’]/g, "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter((w) => w && !drop.has(w));
  return words.slice(0, 3).join("").slice(0, 30);
}

export function fail(msg) {
  console.error("FAIL: " + msg);
  process.exit(1);
}

// Static server for the browser checks. The page it serves was built by the model from scraped data, so a request
// may only reach real files inside <parent> (symlinks resolved, no dotfiles such as .git or .contact), and only
// from this machine. Resolves with the listening server.
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".json": "application/json", ".svg": "image/svg+xml" };
export async function serve(parent) {
  const root = fs.realpathSync(parent);
  const server = http.createServer((req, res) => {
    const deny = (code) => { res.writeHead(code); res.end(); };
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return deny(400); }
    if (p.includes("\0") || p.split("/").some((s) => s.startsWith("."))) return deny(403);
    let f;
    try {
      f = fs.realpathSync(path.resolve(root, "." + p));
      if (fs.statSync(f).isDirectory()) f = fs.realpathSync(path.join(f, "index.html"));
    } catch { return deny(404); }
    if (!f.startsWith(root + path.sep) || !fs.statSync(f).isFile()) return deny(403);
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok, err) => server.once("error", err).listen(0, "127.0.0.1", ok));
  return server;
}
