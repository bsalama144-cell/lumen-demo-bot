// Proves a client site address answers as it should (spec sections 8 and 9): a draft must carry the noindex header;
// a live home page must not be noindex in its header or its robots meta, and its review page must carry a noindex meta.
// Usage: node client-live.mjs <url> draft|live   (url ends in "/"; the review page is <url>review/)
import { pathToFileURL } from "node:url";
import { UA, fail } from "./lib.mjs";

const hasNoindexMeta = (html) => [...String(html || "").matchAll(/<meta\b[^>]*>/gi)].some((m) =>
  /\bname\s*=\s*["']?robots["']?/i.test(m[0]) && /\bcontent\s*=\s*["'][^"']*noindex/i.test(m[0]));

export function liveProblems(kind, page, review) {
  const out = [];
  const pageOk = page.status === 200, reviewOk = review.status === 200;
  if (!pageOk) out.push(`the home page answered ${page.status}`);
  if (!reviewOk) out.push(`the review page answered ${review.status}`);
  const robots = /noindex/i.test(String(page.robots || ""));
  if (kind === "draft") {
    if (pageOk && !robots) out.push("the draft did not answer with a noindex header");
  } else if (kind === "live") {
    if (pageOk && (robots || hasNoindexMeta(page.html))) out.push("the live home page is marked noindex");
    if (reviewOk && !hasNoindexMeta(review.html)) out.push("the live review page is not marked noindex");
  } else {
    out.push(`unknown check ${kind}`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [url, kind] = process.argv.slice(2);
  if (!/^https:\/\/[^\s?#]+\/$/.test(url || "") || !["draft", "live"].includes(kind)) fail("usage: node client-live.mjs <https url ending in /> draft|live");
  const get = async (u) => {
    const r = await fetch(u + "?v=" + Date.now(), { headers: { "user-agent": UA } }).catch(() => null);
    if (!r) return { status: 0, robots: "", html: "" };
    return { status: r.status, robots: r.headers.get("x-robots-tag") || "", html: r.status === 200 ? await r.text() : "" };
  };
  let page, review;
  for (let i = 0; i < 30; i++) { // a new deploy can take a moment to answer: every 2 seconds, up to a minute
    [page, review] = await Promise.all([get(url), get(url + "review/")]);
    if (page.status === 200 && review.status === 200) break;
    await new Promise((s) => setTimeout(s, 2000));
  }
  const problems = liveProblems(kind, page, review);
  if (problems.length) fail(problems.join("; "));
  console.log("live ok");
}
