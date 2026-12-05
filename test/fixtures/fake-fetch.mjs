// Stand-in for fetch in tests, preloaded with NODE_OPTIONS=--import. It never reaches the network. It answers like
// GoHighLevel's file hosts: /documents/download/ok refuses a plain request, and with a key sends a redirect to the file
// on storage.googleapis.com; /documents/download/gone is 404. Every request is logged to FAKE_FETCH_LOG as host and headers.
import fs from "node:fs";

const log = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url), h = opts.headers || {};
  log.push({ host: u.hostname, path: u.pathname, authorization: h.authorization || "", version: h.version || "", ua: h["user-agent"] || "" });
  fs.writeFileSync(process.env.FAKE_FETCH_LOG, JSON.stringify(log));
  if (u.hostname === "storage.googleapis.com") return new Response("JPEG BYTES " + u.pathname, { status: 200 });
  if (u.pathname === "/documents/download/ok") {
    return h.authorization ? new Response(null, { status: 302, headers: { location: "https://storage.googleapis.com/msgsndr/ok.jpg" } }) : new Response("no", { status: 403 });
  }
  return new Response("gone", { status: 404 });
};
