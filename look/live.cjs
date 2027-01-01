// How long a visitor looks at an empty quote form: every live client site whose form is GoHighLevel's is opened four times on
// a computer and the time is taken until the form's first field can be seen. Nothing is typed or sent, and the visit
// counters are blocked. Written on 1 Jan 2027, when one of 18 pictures showed an empty form after about three seconds.
const { chromium } = require("playwright"); const fs = require("fs");
const sites = fs.readFileSync("bridge/uptime.sh", "utf8").split("\n").map((l) => /^([a-z0-9-]+(?:\.[a-z0-9-]+)+) \d{10}$/.exec(l.trim())).filter(Boolean).map((m) => m[1]);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
(async () => {
  const b = await chromium.launch({ channel: "chrome" }); const out = {}; const jobs = [];
  for (let n = 0; n < 4; n++) for (const d of sites) jobs.push(d); for (let n = 0; n < 6; n++) jobs.push("isimobiledetailing.com");
  let k = 0;
  await Promise.all([0, 1].map(async () => { while (k < jobs.length) {
    const d = jobs[k++]; const c = await b.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA }); const p = await c.newPage(); const wrong = [];
    await p.route(/cloudflareinsights\.com|cdn-cgi\/rum|google-analytics|googletagmanager|maps\.google/, (r) => r.abort());
    p.on("requestfailed", (r) => { if (/leadconnectorhq|msgsndr/.test(r.url())) wrong.push("failed " + r.url().slice(0, 70) + " " + (r.failure() || {}).errorText); });
    p.on("response", (r) => { if (r.status() >= 400 && /leadconnectorhq|msgsndr/.test(r.url())) wrong.push(r.status() + " " + r.url().slice(0, 70)); });
    let say;
    try {
      await p.goto(`https://${d}/`, { waitUntil: "load", timeout: 45000 }); const t0 = Date.now();
      if (!(await p.locator(".ghl-form iframe[data-form-id]").count())) say = "its own form";
      else {
        let t = null;
        while (Date.now() - t0 < 25000 && t === null) {
          for (const f of p.frames()) if (/widget\/form\//.test(f.url())) { const ok = await f.locator("input:visible").first().isVisible().catch(() => false); if (ok) { t = (Date.now() - t0) / 1000; break; } }
          if (t === null) await p.waitForTimeout(150);
        }
        say = t === null ? "EMPTY after 25 s" : t.toFixed(1);
        if (t === null || t > 3) { const box = await p.locator(".ghl-form iframe[data-form-id]").first().evaluate((e) => ({ src: e.getAttribute("src"), h: Math.round(e.getBoundingClientRect().height), v: getComputedStyle(e).visibility })); say += ` ${JSON.stringify(box)} ${wrong.slice(0, 3).join("; ")}`; }
      }
    } catch (e) { say = "NOT OPENED " + e.message.split("\n")[0]; }
    (out[d] = out[d] || []).push(say); await c.close();
  } }));
  for (const d of sites) console.log("LOOK " + d + "  " + out[d].join(" | "));
  await b.close();
})();
