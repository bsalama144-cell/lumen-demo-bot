// Stand-in for fetch in the page visit's tests, preloaded with NODE_OPTIONS=--import: every photo is the same few bytes,
// and the network is never reached.
globalThis.fetch = async (url) => (/^https:\/\/lh3\.googleusercontent\.com\/p\//.test(String(url))
  ? new Response("JPEG BYTES", { status: 200, headers: { "content-type": "image/jpeg" } })
  : new Response("no", { status: 404 }));
