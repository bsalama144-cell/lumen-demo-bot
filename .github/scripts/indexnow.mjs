// IndexNow (https://www.indexnow.org/faq): once a client site has gone live, the deploy tells Bing and the other search
// engines that share IndexNow (Yandex, Naver, Seznam, Yep, Amazon; one submission reaches them all) which of its pages
// are new or changed, so they fetch them now instead of on their own schedule. Google takes no part: its Indexing API is
// for job and livestream pages only (developers.google.com/search/apis/indexing-api/v3/quickstart), and it reads the
// sitemap. Read 18 Dec 2026.
// The key is public by design: every site serves it at /<key>.txt (the deploy writes that file into the folder that goes
// live), which proves the submission comes from the site's owner.
export const INDEXNOW_KEY = "ed69cd25dc7edd00d1cc4247a834bf60";
export const KEY_FILE = `${INDEXNOW_KEY}.txt`;
const ENDPOINT = "https://api.indexnow.org/indexnow";

// The <url> entries of a sitemap: [{ loc, lastmod }] (lastmod "" when the entry has none).
export function sitemapEntries(xml) {
  return [...String(xml ?? "").matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .map((m) => ({
      loc: (/<loc>\s*([^<\s]+)\s*<\/loc>/.exec(m[1]) || [])[1] || "",
      lastmod: (/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(m[1]) || [])[1] || "",
    }))
    .filter((e) => /^https?:\/\//.test(e.loc));
}

// The pages to submit: those new in the sitemap, and those whose lastmod changed. With no sitemap from before (a site's
// first deploy, a deploy run by hand), every page in it.
export function toSubmit(before, after) {
  if (before == null) return after.map((e) => e.loc);
  const was = new Map(before.map((e) => [e.loc, e.lastmod]));
  return after.filter((e) => !was.has(e.loc) || (e.lastmod && was.get(e.loc) !== e.lastmod)).map((e) => e.loc);
}

// One request per host, at most 10,000 addresses each (the FAQ's limit). Returns [{ host, count, status }]. A status of
// 200 or 202 is a success (202: the key is checked first, as on a site's first submission).
export async function submit(urls, { key = INDEXNOW_KEY, fetchImpl = fetch } = {}) {
  const byHost = new Map();
  for (const u of urls) {
    const host = new URL(u).host;
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(u);
  }
  const out = [];
  for (const [host, list] of byHost) {
    const body = { host, key, keyLocation: `https://${host}/${key}.txt`, urlList: list.slice(0, 10000) };
    try {
      const r = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      out.push({ host, count: body.urlList.length, status: r.status });
    } catch (e) {
      out.push({ host, count: body.urlList.length, status: `error: ${String(e.message).split("\n")[0]}` });
    }
  }
  return out;
}
