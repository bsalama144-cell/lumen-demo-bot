// The proof from outside (design 7.4 step 8). After a deploy, the client's own address is asked the way a visitor asks:
// is his home page still his, and is the post where it should be.
//   home problems  his home page does not answer 200, shows another title, or carries the Guides link more than once.
//                  His site matters more than a post: the ship job takes the Worker back on any of these.
//   post problems  the post, the blog's front page, the feed or the sitemap is not as built, or the home page has no
//                  Guides link. Nothing is taken back, nobody is told the post is live, and a later run proves it again.
import { UA } from "../scripts/lib.mjs";
import { stripTags } from "./text.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const attrOf = (tag, name) => { const m = String(tag || "").match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")); return m ? (m[1] ?? m[2]) : null; };
const said = (status) => (status ? `answered ${status}` : "could not be reached");

// What the network or the site said is never repeated: an address gives a status (0 when nothing came back) and a body.
async function get(fetchFn, url, headers) {
  try {
    const r = await fetchFn(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "cache-control": "no-cache", ...headers }, redirect: "follow", signal: AbortSignal.timeout(20000) });
    return { status: r.status, body: await r.text() };
  } catch { return { status: 0, body: "" }; }
}

function homeCheck(res, { homeTitle, links }, out) {
  if (res.status !== 200) { out.home.push(`the home page ${said(res.status)}`); return; }
  const title = squash(stripTags((res.body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [, ""])[1]));
  if (homeTitle && title !== squash(homeTitle)) out.home.push(`the home page's title is "${title}", not "${squash(homeTitle)}"`);
  if (links === null) return;
  // The link lives in the site footer, where the Worker puts it. A page with no such footer is counted whole.
  const footer = (res.body.match(/<footer\b[^>]*class\s*=\s*["'][^"']*\bsite-footer\b[\s\S]*?<\/footer>/i) || [res.body])[0];
  const n = (footer.match(/<a\b[^>]*\shref\s*=\s*["']\/blog\/["']/gi) || []).length;
  if (n > links) out.home.push(`the home page has ${n} Guides links, not ${links === 1 ? "one" : links}`);
  else if (n < links) out.post.push("the home page has no Guides link");
}

async function once({ origin, siteOrigin, post, homeTitle, hasSitemap, headers, links }, fetchFn) {
  const out = { home: [], post: [] };
  homeCheck(await get(fetchFn, `${origin}/`, headers), { homeTitle, links }, out);
  if (!post) return out;
  const at = `/blog/${post.slug}/`, real = `${siteOrigin}${at}`;

  const page = await get(fetchFn, origin + at, headers);
  if (page.status !== 200) out.post.push(`the post's address ${said(page.status)}`);
  else {
    const h1 = squash(stripTags((page.body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [, ""])[1]));
    if (h1 !== squash(post.h1)) out.post.push("the post's page does not show its heading");
    const canonical = attrOf((page.body.match(/<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/i) || [""])[0], "href");
    if (canonical !== real) out.post.push(`the post's canonical address is ${canonical}, not ${real}`);
  }

  const index = await get(fetchFn, `${origin}/blog/`, headers);
  if (index.status !== 200) out.post.push(`the blog's front page ${said(index.status)}`);
  else {
    const main = (index.body.match(/<main\b[\s\S]*<\/main>/i) || [""])[0];
    const first = /<a\b[^>]*\shref\s*=\s*["']\/blog\/([a-z0-9-]+)\/["']/i.exec(main);
    if (!first || first[1] !== post.slug) out.post.push("the blog's front page does not list the post first");
  }

  const feed = await get(fetchFn, `${origin}/feed.xml`, headers);
  if (feed.status !== 200) out.post.push(`the feed ${said(feed.status)}`);
  else if (!feed.body.includes(`<link>${real}</link>`)) out.post.push("the feed does not carry the post");

  if (hasSitemap) {
    const sm = await get(fetchFn, `${origin}/sitemap.xml`, headers);
    if (sm.status !== 200) out.post.push(`the sitemap ${said(sm.status)}`);
    else if (!sm.body.includes(`<loc>${real}</loc>`)) out.post.push("the sitemap does not carry the post");
  }
  return out;
}

// origin      where to ask: the client's own address, or the Worker's preview address
// siteOrigin  the address the pages name as their own (the client's), when origin is the preview
// post        the post to prove ({ slug, h1 }), or null to check the home page alone
// headers     sent with every request (the preview's cookies; the pass header to see the site's own answer)
// links       how many Guides links the home page's footer must hold, or null to leave them uncounted
// every       milliseconds between tries. Asked again until clean or waitMs has passed: a deploy takes a moment to land.
export async function proveProblems({ origin, siteOrigin = origin, post = null, homeTitle = "", hasSitemap = false, headers = {}, links = 1, every = 2000 }, fetchFn = fetch, waitMs = 60000) {
  const until = Date.now() + waitMs;
  for (;;) {
    const out = await once({ origin, siteOrigin, post, homeTitle, hasSitemap, headers, links }, fetchFn);
    if ((!out.home.length && !out.post.length) || Date.now() + every > until) return out;
    await sleep(every);
  }
}
