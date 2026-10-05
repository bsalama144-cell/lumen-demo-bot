// Shared helpers. Node 20+, no dependencies.
export const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
export const DEMO_ORIGIN = "https://demo.lumennyc.studio";
export const CHAT_WORKER = "https://lumen-chat.bsalama144.workers.dev";

export function slugify(name) {
  let s = String(name || "").toLowerCase().replace(/&/g, "and")
    .replace(/\b(llc|inc|co|corp|ltd|l\.l\.c)\b\.?/g, " ")
    .replace(/[^a-z0-9]/g, "");
  return s.slice(0, 30);
}

export function fail(msg) {
  console.error("FAIL: " + msg);
  process.exit(1);
}
