// Client build: download the photos the owner uploaded on his form, before the Claude step (spec D17).
// Only GoHighLevel's file hosts are fetched, and the GoHighLevel key goes only to its API host, only after that host
// refused the plain request. No url query string and no key is ever printed.
// CLI: node client-photos.mjs <form.json> <outDir>   writes <outDir>/photo-N.jpg, N being its place in the form's list.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { GHL_FILE_HOST, PHOTO_HOSTS } from "./client-config.mjs";
import { UA, fail } from "./lib.mjs";

const LIMIT = 25 * 1024 * 1024;
const HOPS = 5; // redirects followed by hand, each one checked like the first link

// why a url may not be fetched, or "" when it may
function refusal(url) {
  let u;
  try { u = new URL(url); } catch { return "not a link"; }
  if (u.protocol !== "https:") return `not an https link: ${u.hostname}`;
  if (!PHOTO_HOSTS.test(u.hostname)) return `host not allowed: ${u.hostname}`;
  return "";
}

export function planDownloads(urls) {
  const fetchList = [], refused = [];
  for (const url of urls) {
    if (refusal(url)) refused.push(url);
    else fetchList.push({ url, auth: new URL(url).hostname === GHL_FILE_HOST });
  }
  return { fetch: fetchList, refused };
}

const who = (host) => (host === GHL_FILE_HOST ? "GoHighLevel" : host);

// one GET with redirects followed by hand: every hop must pass refusal(), and the key only ever reaches GHL_FILE_HOST
async function get(url, key, signal) {
  for (let hop = 0; hop <= HOPS; hop++) {
    const why = refusal(url);
    if (why) return { reason: why };
    const host = new URL(url).hostname;
    const headers = { "user-agent": UA };
    if (key && host === GHL_FILE_HOST) { headers.authorization = `Bearer ${key}`; headers.version = "2021-07-28"; }
    const res = await fetch(url, { headers, redirect: "manual", signal });
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) { await res.body?.cancel(); url = new URL(to, url).href; continue; }
    return { res, host };
  }
  return { reason: "too many redirects" };
}

async function body(res) {
  if (Number(res.headers.get("content-length") || 0) > LIMIT) { await res.body?.cancel(); return null; }
  const parts = [];
  let size = 0;
  for await (const part of res.body || []) {
    size += part.length;
    if (size > LIMIT) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

// "" when the photo was written, else the reason it was not
async function download(url, auth, file) {
  const signal = AbortSignal.timeout(30000);
  try {
    let r = await get(url, "", signal);
    if (r.res && auth && (r.res.status === 401 || r.res.status === 403) && process.env.GHL_TOKEN) {
      await r.res.body?.cancel();
      r = await get(url, process.env.GHL_TOKEN.trim(), signal);
    }
    if (!r.res) return r.reason;
    if (!r.res.ok) { await r.res.body?.cancel(); return `${who(r.host)} answered ${r.res.status}`; }
    const buf = await body(r.res);
    if (!buf) return "a file over 25 MB";
    fs.writeFileSync(file, buf);
    return "";
  } catch (e) {
    return e && (e.name === "TimeoutError" || e.name === "AbortError") ? "timed out" : "network error";
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [formFile, outDir] = process.argv.slice(2);
  if (!formFile || !outDir) fail("usage: node client-photos.mjs <form.json> <outDir>");
  if (!fs.existsSync(formFile)) fail(`no ${formFile}`);
  let form;
  try { form = JSON.parse(fs.readFileSync(formFile, "utf8")); } catch { fail(`${formFile} is not JSON`); }
  const urls = Array.isArray(form && form.photos) ? form.photos.map(String) : [];
  if (!urls.length) { console.log("client photos: none sent"); process.exit(0); }
  fs.mkdirSync(outDir, { recursive: true });
  const reasons = [];
  for (const [i, url] of urls.entries()) {
    const why = refusal(url) || (await download(url, new URL(url).hostname === GHL_FILE_HOST, path.join(outDir, `photo-${i + 1}.jpg`)));
    if (why) reasons.push(why);
  }
  if (reasons.length) fail(`${reasons.length} of his ${urls.length} uploaded photos could not be downloaded (${reasons[0]})`);
  console.log(`client photos: ${urls.length} downloaded`);
}
