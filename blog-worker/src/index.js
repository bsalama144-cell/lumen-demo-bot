// lumen-blog (design 7.2). On a client's own address: serve the blog from this Worker's files, add the blog's lines to
// the sitemap, add one footer link to the site's own pages, and pass everything else through. It must never take a
// client's site down: fail open is switched on first, every failure is logged, and the site's own answer goes out.
// On its own workers.dev address it is the private preview of one client's draft, behind a key, never indexed.
import HOSTS from "./hosts.json" with { type: "json" };
import { decide, mergeSitemap, hostFor, gate, pageLike, etagIn, etagOut, FOOTER_LINK, PASS_HEADER } from "./logic.js";

const SITEMAP_MAX = 2 * 1024 * 1024;   // a bigger sitemap is passed through unread
const WEEK = 60 * 60 * 24 * 7;
const PRIVATE = { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" };

const isHtml = (res) => /^text\/html\b/i.test(res.headers.get("content-type") || "");
const fileUrl = (path) => `https://assets.local${path}`;   // only the path matters to the assets binding
const logFailure = (what, err, request) => {
  const u = new URL(request.url);
  console.error(JSON.stringify({ message: what, error: err instanceof Error ? err.message : String(err), host: u.hostname, path: u.pathname, method: request.method }));
};

// One of this Worker's files, or null when there is none (the caller then asks the site).
async function file(env, path, request, type) {
  const res = await env.ASSETS.fetch(new Request(fileUrl(path), { method: request.method, headers: request.headers }));
  if (res.status !== 200 && res.status !== 304) return null;
  if (!type) return res;
  const headers = new Headers(res.headers);
  headers.set("content-type", type);
  return new Response(res.body, { status: res.status, headers });
}

// Reads a body whole when it fits in max bytes ({ bytes }). When it does not, gives back a stream of the very same
// bytes ({ stream }): what was read so far, then the rest. Nothing is dropped and no more than max is ever held.
async function readUpTo(body, max) {
  const reader = body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
      return { bytes };
    }
    chunks.push(value); size += value.byteLength;
    if (size > max) {
      return { stream: new ReadableStream({
        start(c) { for (const ch of chunks) c.enqueue(ch); },
        async pull(c) { const r = await reader.read(); if (r.done) c.close(); else c.enqueue(r.value); },
        cancel(reason) { return reader.cancel(reason); },
      }) };
    }
  }
}

// The link goes at the end of the n-th footer list inside the site footer, once, and never when the footer has one.
function withLink(res, n) {
  let seen = 0, has = false;
  return new HTMLRewriter()
    .on('footer.site-footer a[href="/blog/"]', { element() { has = true; } })
    .on("footer.site-footer ul.footer-list", { element(el) { if (seen++ === n) el.onEndTag((end) => { if (!has) end.before(FOOTER_LINK, { html: true }); }); } })
    .transform(res);
}

async function sitemap({ request, env, files, toSite }) {
  const headers = new Headers(request.headers);
  headers.delete("if-none-match"); headers.delete("if-modified-since");   // or a crawler hears "not modified" after a new post
  const res = await toSite(headers);
  if (res.status !== 200 || !res.body || Number(res.headers.get("content-length") || 0) > SITEMAP_MAX) return res;
  const entries = await env.ASSETS.fetch(new Request(fileUrl(`${files}/sitemap-entries.xml`)));
  if (entries.status !== 200) return res;
  const add = await entries.text();
  const read = await readUpTo(res.body, SITEMAP_MAX);
  const out = new Headers(res.headers);
  out.delete("content-length");
  const same = (body) => new Response(body, { status: 200, statusText: res.statusText, headers: out });   // the site's own bytes
  if (read.stream) return same(read.stream);
  const merged = mergeSitemap(new TextDecoder().decode(read.bytes), add);
  if (merged === null) return same(read.bytes);
  for (const h of ["content-encoding", "etag", "last-modified"]) out.delete(h);   // they described the site's file, not this one
  return new Response(merged, { status: 200, headers: out });
}

async function page({ request, url, cfg, toSite }) {
  if (!pageLike(url.pathname)) return toSite();
  const headers = new Headers(request.headers);
  const ours = etagIn(headers.get("if-none-match"));
  if (ours) headers.set("if-none-match", ours); else headers.delete("if-none-match");
  headers.delete("if-modified-since");
  const res = await toSite(headers);
  if (res.status === 304) {
    const out = new Headers(res.headers), tag = etagOut(res.headers.get("etag"));
    if (tag) out.set("etag", tag);
    return new Response(null, { status: 304, headers: out });
  }
  if (res.status !== 200 || !isHtml(res)) return res;
  const out = new Headers(res.headers), tag = etagOut(res.headers.get("etag"));
  if (tag) out.set("etag", tag); else out.delete("etag");
  out.delete("last-modified"); out.delete("content-length");
  const marked = new Response(res.body, { status: 200, statusText: res.statusText, headers: out });
  return request.method === "GET" && res.body ? withLink(marked, cfg.footerList ?? 0) : marked;
}

// files: where this site's files sit among the Worker's files. toSite(headers?): the site's own answer to this request.
async function serve(o) {
  const d = decide(o.url.pathname);
  if (d.kind === "redirect") return new Response(null, { status: 301, headers: { location: new URL(d.to + o.url.search, o.url).href } });
  if (d.kind === "asset") return (await file(o.env, o.files + d.file, o.request)) ?? o.toSite();
  if (d.kind === "feed") return (await file(o.env, `${o.files}/feed.xml`, o.request, "application/rss+xml; charset=utf-8")) ?? o.toSite();
  if (d.kind === "sitemap") return sitemap(o);
  return page(o);
}

async function preview(request, url, env, hosts) {
  const closed = (status, text, extra = {}) => new Response(text, { status, headers: { ...PRIVATE, ...extra } });
  const g = await gate(url, request.headers.get("cookie") || "", env.PREVIEW_KEY, hosts);
  if (g.kind === "deny") return closed(404, "Not found");
  if (g.kind === "set") {
    const res = closed(302, null, { location: g.to });
    const keep = `Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${WEEK}`;
    res.headers.append("set-cookie", `lbk=${env.PREVIEW_KEY}; ${keep}`);
    res.headers.append("set-cookie", `lbs=${g.site}; ${keep}`);
    return res;
  }
  if (request.method !== "GET" && request.method !== "HEAD") return closed(405, "The preview only reads.");   // never post to a client's real site
  const site = `https://${g.site}`;
  const clean = new Headers(request.headers);
  for (const h of ["cookie", "authorization", "if-none-match", "if-modified-since", "host"]) clean.delete(h);
  clean.set(PASS_HEADER, "pass");   // a Worker already routed on that site must not add a second link
  let res;
  try {
    res = await serve({
      request: new Request(request.url, { method: request.method, headers: clean }), url, env, cfg: hosts[g.site], files: `/_preview/${g.site}`,
      toSite: (headers) => fetch(site + url.pathname + url.search, { method: request.method, headers: headers ? withPass(headers) : clean, redirect: "manual" }),
    });
  } catch (err) {
    logFailure("the preview could not be put together", err, request);   // no site sits behind this address to fall back on
    return closed(502, "The preview could not load this page.");
  }
  const out = new Headers(res.headers);
  for (const [k, v] of Object.entries(PRIVATE)) out.set(k, v);
  const to = out.get("location");
  if (to && (to === site || to.startsWith(`${site}/`))) out.set("location", to.slice(site.length) || "/");   // stay on the preview
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}
const withPass = (headers) => { const h = new Headers(headers); h.set(PASS_HEADER, "pass"); return h; };

export function handler(hosts) {
  return {
    async fetch(request, env, ctx) {
      ctx.passThroughOnException();   // last resort: an uncaught error still ends in the site's own answer
      const url = new URL(request.url);
      if (url.hostname.endsWith(".workers.dev")) return preview(request, url, env, hosts);   // no client site sits behind this address
      if (request.method !== "GET" && request.method !== "HEAD") {
        // A body can be sent only once, so a failed send is answered here instead of being tried again without it.
        try { return await fetch(request); } catch (err) { logFailure("the site did not take the request", err, request); return new Response("Bad Gateway", { status: 502 }); }
      }
      if (request.headers.get(PASS_HEADER) === "pass") return fetch(request);
      const hit = hostFor(url.hostname, hosts);
      // live: this site has at least one public post. A site listed for the preview only is left exactly as it is.
      if (!hit || hit.cfg.live !== true) return fetch(request);
      try {
        return await serve({ request, url, env, cfg: hit.cfg, files: `/${hit.site}`, toSite: (headers) => fetch(headers ? new Request(request, { headers }) : request) });
      } catch (err) {
        logFailure("lumen-blog failed, the site answers instead", err, request);
        return fetch(request);
      }
    },
  };
}

export default handler(HOSTS);
