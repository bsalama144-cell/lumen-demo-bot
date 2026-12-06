// Shared test data for the weekly blog tests. Not a test file.
const SYL = ["ba", "ko", "mi", "tu", "re", "na", "lo", "fi", "su", "de", "ga", "po", "ne", "vi", "zu", "ha", "jo", "ke", "la", "mo"];
// Deterministic filler words: letters only, every word ends in a vowel, so none is a rule word.
export function fill(seed, n) {
  const out = [];
  let x = seed * 7919 + 13;
  for (let i = 0; i < n; i++) {
    let w = "";
    for (let k = 0; k < 3; k++) { x = (x * 1103515245 + 12345) % 2147483648; w += SYL[x % SYL.length]; }
    out.push(w);
  }
  return out.join(" ") + ".";
}

export function goodPost(over = {}) {
  const sections = Array.from({ length: 5 }, (_, i) => ({
    h2: `Sign ${["one", "two", "three", "four", "five"][i]} ${fill(100 + i, 3)}`,
    paragraphs: [fill(200 + i, 80), fill(300 + i, 70)],
    list: [fill(400 + i, 5), fill(500 + i, 5)],
    list_style: "ticks",
  }));
  return {
    keyword: "how to tell if window tint is failing",
    pattern: "signs",
    title: "Signs Your Window Tint Is Failing",
    h1: "Signs your window tint is failing",
    slug: "signs-your-window-tint-is-failing",
    description: "Bubbles, a purple cast and peeling edges all mean the film is done. Here is what to look for and what to do next.",
    lead: "Failing tint shows itself long before it falls off. Look for bubbles, a purple cast and edges that lift.",
    service_url: "/car-tinting/",
    service_line: "See how Tint Pros handles car window tinting",
    sections,
    closing: { h2: "What to do next", paragraphs: [fill(600, 60)] },
    faq: Array.from({ length: 4 }, (_, i) => ({ q: `Can ${fill(700 + i, 4).slice(0, -1)}?`, a: fill(800 + i, 30) })),
    caption_facebook: "Not sure if your tint is on its way out? We wrote up the signs to look for.",
    caption_instagram: "Is your tint done? Read the signs at tintprosukiah.com #WindowTint #Ukiah #CarTint",
    ...over,
  };
}

export function goodCtx(over = {}) {
  const pages = [
    { path: "/", url: "https://tintprosukiah.com/", title: "Tint Pros", h1: "Window tinting in Ukiah", text: "Tint Pros window tinting in Ukiah. Open 24 hours. " + fill(1, 200), types: ["AutoRepair"] },
    { path: "/car-tinting/", url: "https://tintprosukiah.com/car-tinting/", title: "Car Tinting", h1: "Car window tinting in Ukiah", text: fill(2, 300), types: ["Service", "BreadcrumbList"] },
    { path: "/privacy/", url: "https://tintprosukiah.com/privacy/", title: "Privacy", h1: "Privacy", text: fill(3, 120), types: [] },
  ];
  return {
    domain: "tintprosukiah.com", city: "Ukiah", state: "CA",
    pool: ["how to tell if window tint is failing", "window tinting near me", "can you wash a car after tinting"],
    used: [],
    pages,
    siteText: pages.map((p) => p.text).join("\n"),
    earlierPosts: [],
    otherPosts: [],
    ...over,
  };
}

// A small site in the shape of the client template: relative paths on inner pages, a review card with its own footer,
// a form, two footer lists, a call bar, the site's own script, a chat script and the analytics tag Cloudflare adds.
const HEAD = (rel, title, canonical, ld) => `<!DOCTYPE html>
<html lang="en" data-type="heavy">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="#0F1318">
<title>${title}</title>
<meta name="description" content="Tint for cars and trucks.">
<link rel="canonical" href="${canonical}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Acme Tint">
<meta property="og:title" content="Acme Tint | ${title}">
<meta property="og:description" content="Tint for cars and trucks.">
<meta property="og:image" content="https://acmetint.example/images/owner-1.webp">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="${rel}assets/fonts/anton.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${rel}images/hero.webp" as="image">
<link rel="icon" href="${rel}assets/favicon.png">
<link rel="stylesheet" href="${rel}styles/tokens.css?v=1">
<link rel="stylesheet" href="${rel}styles/styles.css?v=2">
${ld.map((o) => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2)}\n</script>`).join("\n")}
</head>`;
const CHROME_TOP = (rel, hash) => `<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="${rel || "./"}" aria-label="Acme Tint, home"><img class="brand__logo" src="${rel}images/logo.webp?v=3" srcset="${rel}images/logo.webp 1x, ${rel}images/logo-2x.webp 2x" alt="Acme Tint" width="276" height="240"></a>
    <nav class="nav" aria-label="Main"><a href="${hash}#services">Services</a><a href="${hash}#reviews">Reviews</a></nav>
    <div class="header-cta"><a class="pill-phone" href="tel:+15415550134"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 1"/></svg><span class="nw">(541) 555-0134</span></a><a class="btn btn--accent" href="#request">Get a quote</a><button class="nav-toggle" id="nav-toggle" type="button" aria-controls="mobile-nav">Menu</button></div>
  </div>
  <div class="mobile-nav" id="mobile-nav"><nav class="wrap" aria-label="Mobile"><a href="${hash}#services">Services</a></nav></div>
</header>`;
const CHROME_BOTTOM = (rel, hash) => `<section class="closer" aria-label="Get started"><div class="wrap"><h2 class="closer__name">Acme Tint</h2><div class="actions"><a class="btn btn--light" href="#request">Get a quote</a><a class="btn btn--ghost" href="tel:+15415550134">(541) 555-0134</a></div></div></section>
<footer class="site-footer">
  <div class="wrap footer-grid">
    <div><h3 class="footer-h">Services</h3>
      <ul class="footer-list">
        <li><a href="${rel}car-tinting/">Car tinting</a></li>
      </ul>
    </div>
    <div><h3 class="footer-h">Company</h3>
      <ul class="footer-list">
        <li><a href="${hash}#reviews">Reviews</a></li>
        <li><a href="${hash}#contact">Contact</a></li>
      </ul>
    </div>
  </div>
  <div class="wrap footer-bottom"><p>&copy; <span id="year"></span> Acme Tint.</p><p class="footer-legal"><a href="${rel}privacy/">Privacy Policy</a></p></div>
</footer>
<div class="mobile-bar"><a class="call" href="tel:+15415550134">Call now</a><a class="msg" href="#request">Quote</a></div>
<script src="${rel}scripts/app.js?v=4"></script>
<script src="https://chat.example.net/chat.js" data-site="acme" defer></script>
<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/abc" data-cf-beacon='{"token":"x"}' crossorigin="anonymous"></script>
</body>
</html>
`;
const BUSINESS = { "@context": "https://schema.org", "@type": "AutomotiveBusiness", name: "Acme Tint", "@id": "https://acmetint.example/#business", telephone: "+1-541-555-0134", address: { "@type": "PostalAddress", streetAddress: "12 Oak St", addressLocality: "Springfield", addressRegion: "OR", postalCode: "97477" } };

export const SITE = {
  domain: "acmetint.example",
  home: HEAD("", "Window Tinting in Springfield, OR | Acme Tint", "https://acmetint.example/", [BUSINESS, { "@context": "https://schema.org", "@type": "WebSite", name: "Acme Tint" }]) + CHROME_TOP("", "") + `
<main id="main">
<section class="hero"><div class="wrap"><h1>Window Tinting in <em class="nw">Springfield, OR</em></h1><p>Car and home tint. Open 24 hours. Call (541) 555-0134.</p>
<div class="quote-card" id="request"><form><label>Your name</label></form></div></div></section>
<section class="section" id="services"><div class="wrap"><h2>What we do</h2><p>We tint cars, trucks and homes at our shop on Oak Street.</p></div></section>
<section class="section" id="reviews"><div class="wrap"><blockquote class="review"><p>Best in town and very affordable!</p><footer><b>Sam</b></footer></blockquote></div></section>
<section class="section" id="contact"><div class="wrap"><p>Stop by the shop.</p></div></section>
</main>
` + CHROME_BOTTOM("", ""),
  service: HEAD("../", "Car tinting in Springfield, OR | Acme Tint", "https://acmetint.example/car-tinting/", [{ "@context": "https://schema.org", "@type": "Service", name: "Car tinting", url: "https://acmetint.example/car-tinting/" }, { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [] }]) + CHROME_TOP("../", "../") + `
<main id="main">
<section class="hero hero--plain"><div class="wrap"><h1>Car tinting in <em>Springfield, OR</em></h1><p>Tint for cars &amp; trucks. Call (541) 555-0134.</p>
<div class="quote-card" id="request"><form><label>Your name</label></form></div></div></section>
<section class="section"><div class="wrap"><p>We have 20 plus years in tinting and we check each window.</p>
<blockquote class="review"><p>Great pricing, will be back.</p><footer><b>Alex</b></footer></blockquote></div></section>
</main>
` + CHROME_BOTTOM("../", "../"),
  privacy: HEAD("../", "Privacy | Acme Tint", "https://acmetint.example/privacy/", []) + CHROME_TOP("../", "../") + `\n<main id="main"><section class="section"><div class="wrap"><h1>Privacy</h1><p>We keep your details private.</p></div></section></main>\n` + CHROME_BOTTOM("../", "../"),
  review: HEAD("../", "Review | Acme Tint", "https://acmetint.example/review/", []).replace("<title>", '<meta name="robots" content="noindex">\n<title>') + "<body><main id=\"main\"><h1>How did we do?</h1></main></body></html>",
  sitemap: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://acmetint.example/</loc><lastmod>2026-11-24</lastmod></url>
  <url><loc>https://acmetint.example/car-tinting/</loc><lastmod>2026-11-24</lastmod></url>
  <url><loc>https://acmetint.example/privacy/</loc></url>
  <url><loc>https://acmetint.example/review/</loc></url>
  <url><loc>https://acmetint.example/gone/</loc></url>
  <url><loc>https://acmetint.example/blog/old-post/</loc></url>
  <url><loc>https://elsewhere.example/page/</loc></url>
</urlset>
`,
};

// A stand-in for fetch: routes is { "https://host/path": body | { status, type, body } }. Records every address asked for
// (fn.asked) and the headers each request was sent with (fn.sent).
export function fakeFetch(routes) {
  const asked = [], sent = [];
  const fn = async (url, init = {}) => {
    asked.push(String(url));
    sent.push({ url: String(url), headers: { ...(init.headers || {}) } });
    const hit = routes[String(url)];
    const r = hit === undefined ? { status: 404, type: "text/html", body: "<html><body>Not found</body></html>" } : typeof hit === "string" ? { status: 200, type: /^\s*<\?xml/.test(hit) ? "application/xml" : "text/html; charset=utf-8", body: hit } : hit;
    return { status: r.status ?? 200, ok: (r.status ?? 200) < 400, url: String(url), headers: { get: (k) => (k.toLowerCase() === "content-type" ? r.type || "text/html" : (r.headers || {})[k.toLowerCase()] ?? null) }, text: async () => r.body ?? "" };
  };
  fn.asked = asked;
  fn.sent = sent;
  return fn;
}
export const siteRoutes = () => ({
  "https://acmetint.example/": SITE.home,
  "https://acmetint.example/sitemap.xml": SITE.sitemap,
  "https://acmetint.example/car-tinting/": SITE.service,
  "https://acmetint.example/privacy/": SITE.privacy,
  "https://acmetint.example/review/": SITE.review,
});
