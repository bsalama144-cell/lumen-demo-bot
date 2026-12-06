// The parts of the Worker that need no network: which kind of address this is, the sitemap merge, who may see the
// preview, and the tag that marks a page the Worker changed. Tested under plain Node (test/blog-worker.test.mjs).

export const PASS_HEADER = "x-lumen-blog";                             // value "pass": hand this request to the site untouched
export const FOOTER_LINK = '<li><a href="/blog/">Guides</a></li>';     // the same string as blog/config.mjs (a test pins it)
const TAG = "-lb1";                                                    // bump when FOOTER_LINK changes, so saved copies are sent again

// pathname -> what to do with it. Only lower-case slugs: anything else under /blog/ is the site's to answer (its 404).
export function decide(pathname) {
  if (pathname === "/blog") return { kind: "redirect", to: "/blog/" };
  if (pathname === "/blog/") return { kind: "asset", file: "/blog/index.html" };
  if (pathname === "/blog/blog.css") return { kind: "asset", file: "/blog/blog.css" };
  const m = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/?)$/.exec(pathname);
  if (m) return m[2] ? { kind: "asset", file: `/blog/${m[1]}/index.html` } : { kind: "redirect", to: `/blog/${m[1]}/` };
  if (pathname === "/feed.xml") return { kind: "feed" };
  if (pathname === "/sitemap.xml") return { kind: "sitemap" };
  return { kind: "page" };
}

// The site's sitemap plus the blog's lines, or null when it is not a plain urlset (an index, an error page),
// there is nothing to add, or the blog is already listed.
export function mergeSitemap(xml, entries) {
  const add = String(entries || "");
  const at = String(xml || "").lastIndexOf("</urlset>");
  const first = /<loc>[^<]+<\/loc>/.exec(add);
  if (at < 0 || !first || xml.includes(first[0])) return null;
  return xml.slice(0, at) + add + xml.slice(at);
}

export function hostFor(hostname, hosts) {
  const h = String(hostname || "").toLowerCase();
  for (const [site, cfg] of Object.entries(hosts || {})) if (site === h || (cfg.aliases || []).includes(h)) return { site, cfg };
  return null;
}

// Compares two secrets without leaking where they differ: both are hashed to one size first.
async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  if (typeof crypto.subtle.timingSafeEqual === "function") return crypto.subtle.timingSafeEqual(x, y);   // Workers
  const u = new Uint8Array(x), v = new Uint8Array(y);                                                  // Node, in tests
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

const cookieOf = (header, name) => {
  for (const part of String(header || "").split(";")) { const i = part.indexOf("="); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return null;
};
const listed = (site, hosts) => typeof site === "string" && Object.prototype.hasOwnProperty.call(hosts || {}, site);

// Who may see the preview. "set": the key came in the address, so store it in cookies and go on without it.
// "ok": both cookies are good. "deny": everything else, and always when no key is set on the Worker.
export async function gate(url, cookieHeader, key, hosts) {
  if (!key || typeof key !== "string") return { kind: "deny" };
  if (url.searchParams.has("k")) {
    // The Monday text puts a full stop right after the link. A phone that takes the stop as part of the link asks for
    // "site.com.": a host name with one dot at its end names the same host, so that one dot is dropped.
    const asked = url.searchParams.get("site");
    const site = typeof asked === "string" && asked.endsWith(".") ? asked.slice(0, -1) : asked;
    if (!listed(site, hosts) || !(await sameSecret(url.searchParams.get("k"), key))) return { kind: "deny" };
    const rest = new URLSearchParams(url.searchParams);
    rest.delete("k"); rest.delete("site");
    const q = rest.toString();
    return { kind: "set", site, to: url.pathname + (q ? `?${q}` : "") };
  }
  const k = cookieOf(cookieHeader, "lbk"), site = cookieOf(cookieHeader, "lbs");
  if (k === null || !listed(site, hosts) || !(await sameSecret(k, key))) return { kind: "deny" };
  return { kind: "ok", site };
}

// A page address (the Worker may add the link to it) or a file address (never changed).
export const pageLike = (pathname) => !/\.[a-z0-9]+$/i.test(pathname) || /\.html?$/i.test(pathname);

// The site's tag for a page -> the tag of the page with the link added. Weak, because the body was changed.
export function etagOut(etag) {
  const m = /^(?:W\/)?"([^"]*)"$/.exec(String(etag ?? "").trim());
  return m ? `W/"${m[1]}${TAG}"` : null;
}

// A browser's If-None-Match -> the site's own tags for it, or null when none of its copies is one the Worker made
// (a copy saved before the Worker has no link, so it must not be told "not modified").
export function etagIn(ifNoneMatch) {
  const out = [];
  for (const part of String(ifNoneMatch ?? "").split(",")) {
    const m = /^\s*(?:W\/)?"([^"]*)"\s*$/.exec(part);
    if (m && m[1].endsWith(TAG)) out.push(`"${m[1].slice(0, -TAG.length)}"`);
  }
  return out.length ? out.join(", ") : null;
}
