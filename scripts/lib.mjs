// Shared helpers. Node 20+, no dependencies.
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
