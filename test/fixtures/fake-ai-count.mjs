// Stand-in for Cloudflare's usage count in tests, preloaded with NODE_OPTIONS=--import. It never reaches the network.
// FAKE_COUNT is a JSON list of answers, one a request, the last one again after that: { status, body }, or "down" for a
// network that does not answer. Every request goes to FAKE_COUNT_LOG as a JSON line. Waits end at once.
import fs from "node:fs";

const answers = JSON.parse(process.env.FAKE_COUNT);
const wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => wait(f, Math.min(ms, 1), ...a);
globalThis.fetch = async (url, { method, headers = {}, body } = {}) => {
  fs.appendFileSync(process.env.FAKE_COUNT_LOG, JSON.stringify({ url: String(url), method, key: headers.Authorization, query: JSON.parse(body).query }) + "\n");
  const a = answers.length > 1 ? answers.shift() : answers[0];
  if (a === "down") throw new TypeError("fetch failed");
  return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body), { status: a.status });
};
