// One look at every live client site on a computer, as a visitor gets it (1 Jan 2027, after the chat button moved off the
// quote forms). It only opens pages and scrolls: nothing is typed, tapped or sent, and the visit counters are blocked.
const { chromium } = require("playwright"); const sharp = require("sharp"); const fs = require("fs");
const sites = fs.readFileSync("bridge/uptime.sh", "utf8").split("\n").map((l) => /^([a-z0-9-]+(?:\.[a-z0-9-]+)+) \d{10}$/.exec(l.trim())).filter(Boolean).map((m) => m[1]);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
// runs in the page
function look() {
  const bad = new Set(), box = (e) => e.getBoundingClientRect();
  const name = (e) => { const c = (e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className) || ''; return e.tagName.toLowerCase() + (c ? '.' + String(c).trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + (e.getAttribute('aria-label') || e.alt || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 38) + '"'; };
  const shown = (e) => { const s = getComputedStyle(e), r = box(e); return s.visibility !== 'hidden' && s.opacity !== '0' && s.display !== 'none' && r.width > 5 && r.height > 5; };
  const paints = (t, e) => { for (let n = t; n && !n.contains(e); n = n.parentElement) { const s = getComputedStyle(n); if (/^(img|svg|video|canvas|iframe|input|select|textarea)$/i.test(n.tagName) || s.backgroundImage !== 'none' || !/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/.test(s.backgroundColor)) return true; } return false; };
  const head = document.querySelector('.site-header'), logo = document.querySelector('.site-header .brand__logo'), bar = document.querySelector('.mobile-bar');
  if (head && logo && shown(logo)) { const H = box(head), L = box(logo); if (L.top < H.top - 0.5 || L.bottom > H.bottom + 0.5) bad.add(`the logo hangs out of the bar: logo ${Math.round(L.top)} to ${Math.round(L.bottom)}, bar ${Math.round(H.top)} to ${Math.round(H.bottom)}`); }
  const chatb = document.querySelector('.lmc-bubble'), forms = [...document.querySelectorAll('iframe[data-form-id], form')].filter(shown);
  if (chatb && shown(chatb)) { const C = box(chatb); for (const f of forms) { const F = box(f); if (C.left < F.right - 1 && C.right > F.left + 1) bad.add(`the chat button stands over a form: button from ${Math.round(C.left)}, form to ${Math.round(F.right)}`); } }
  const top = head ? box(head).bottom : 0, low = bar && shown(bar) ? box(bar).top : innerHeight;
  const list = [...document.querySelectorAll('a,button,h1,h2,h3,p,li,label,summary,input,textarea,.site-header img,iframe[data-form-id]')].filter(shown).filter((e) => { const d = e.closest('details'); return !d || d.open || e.closest('summary'); });
  for (const e of list) {
    if (e.closest('[aria-hidden="true"]')) continue;
    const inHead = head && head.contains(e), inBar = bar && bar.contains(e);
    for (const q of e.tagName === 'IFRAME' ? [box(e)] : [...e.getClientRects()]) {
      if (q.width < 6 || q.height < 6) continue;
      for (const [fx, fy] of [[0.5, 0.5], [0.04, 0.5], [0.96, 0.5], [0.5, 0.12], [0.5, 0.88]]) {
        const x = q.left + q.width * fx, y = q.top + q.height * fy;
        if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight || (!inHead && y < top + 1) || (!inBar && y > low - 1)) continue;
        const t = document.elementFromPoint(x, y); if (!t || t === e || e.contains(t) || t.contains(e)) continue;
        const l = t.closest('a,button,label'); if (l && l.contains(e)) continue;
        // words with nothing painted behind them hide nothing: a headline's box is taller than its letters (words that run into each other are check-layout's)
        if (!paints(t, e)) continue;
        bad.add(name(e) + '  is covered by  ' + name(t)); break;
      }
    }
  }
  return [...bad];
}

(async () => {
  fs.mkdirSync("out", { recursive: true });
  const b = await chromium.launch({ channel: "chrome" }); let k = 0, hits = 0; const shots = {}, lines = {};
  await Promise.all([0, 1, 2].map(async () => { while (k < sites.length) {
    const d = sites[k++], say = (lines[d] = []);
    for (const [w, h] of [[1440, 900], [1280, 720]]) {
      const c = await b.newContext({ viewport: { width: w, height: h }, userAgent: UA }); const p = await c.newPage();
      await p.route(/cloudflareinsights\.com|cdn-cgi\/rum|google-analytics|googletagmanager|maps\.google/, (r) => r.abort());
      let paths = ["/"];
      for (let i = 0; i < paths.length; i++) {
        const at = paths[i], seen = new Set();
        try {
          const r = await p.goto(`https://${d}${at}`, { waitUntil: "load", timeout: 45000 });
          const chat = await p.locator(".lmc-bubble").first().waitFor({ state: "attached", timeout: 12000 }).then(() => true, () => false);
          await p.waitForTimeout(2500);
          if (i === 0) { const to = await p.evaluate(() => { const a = [...document.querySelectorAll("a[href]")].map((x) => x.getAttribute("href")).find((x) => /^\/contact(\.html|\/)?$/.test(x)); return a || null; }); if (to) paths.push(to); }
          const q = await p.evaluate(() => { const e = document.querySelector(".lmc-bubble"); if (!e) return null; const r = e.getBoundingClientRect(); return `${Math.round(r.width)} x ${Math.round(r.height)}, ${Math.round(innerWidth - r.right)} from the right edge`; });
          const mail = await p.evaluate(() => [...document.querySelectorAll(".ccard a")].filter((a) => /^mailto:|email-protection/.test(a.getAttribute("href"))).map((a) => { const g = document.createRange(); g.selectNodeContents(a); const R = [...g.getClientRects()].filter((x) => x.width > 2); return Math.round(a.closest(".ccard").getBoundingClientRect().right - Math.max(...R.map((x) => x.right))); }));
          if (at === "/" && w === 1440) { shots[d] = `out/${d}.png`; await p.screenshot({ path: shots[d] }); }
          const H = await p.evaluate(() => document.documentElement.scrollHeight), stops = []; for (let y = 0; y < H - h; y += Math.round(h * 0.55)) stops.push(y); stops.push(H);
          for (const y of stops) { await p.evaluate((v) => window.scrollTo({ top: v, behavior: "instant" }), y); await p.waitForTimeout(y && stops.indexOf(y) < 2 ? 400 : 120); for (const x of await p.evaluate(look)) seen.add(`${y === H ? "at the end" : "at " + y}: ${x}`); }
          hits += seen.size; say.push(`${w} ${at} ${r.status()}, chat ${chat ? q : "none"}${mail.length ? `, e-mail ${mail.join(" and ")}px inside its card` : ""}, covered: ${seen.size}`); for (const x of [...seen].slice(0, 6)) say.push("      " + x);
        } catch (e) { hits++; say.push(`${w} ${at} NOT LOOKED AT: ${e.message.split("\n")[0]}`); }
      }
      await c.close();
    }
  } }));
  for (const d of sites) { console.log("LOOK " + d); for (const l of lines[d]) console.log("LOOK    " + l); }
  const W = 640, Hh = 400, T = sites.filter((d) => shots[d]); const im = await Promise.all(T.map((d) => sharp(shots[d]).resize(W, Hh).toBuffer()));
  await sharp({ create: { width: W * 3, height: Hh * Math.ceil(T.length / 3), channels: 3, background: "#fff" } }).composite(im.map((input, i) => ({ input, left: (i % 3) * W, top: Math.floor(i / 3) * Hh }))).jpeg({ quality: 72 }).toFile("out/sheet.jpg");
  for (const d of T) fs.rmSync(shots[d]);
  console.log(`LOOK ${sites.length} sites, things covered or not looked at: ${hits}`); await b.close();
})();
