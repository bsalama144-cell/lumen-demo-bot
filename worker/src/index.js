// lumen-demo-hook: GoHighLevel outbound Webhook -> GitHub repository_dispatch "build-demo".
// GoHighLevel cannot send custom headers, so the secret is the last URL segment: POST /hook/<HOOK_SECRET>.
import { handleClientRoute } from "./client.js";
import { BLOG_CLOCK, startBlog } from "./blog-clock.js";
import { WATCH_CLOCK, watchBuild, checkBuilds } from "./watch.js";
import { checkCalls } from "./calls.js";
import { checkMissed } from "./missed.js";

const GOOGLE_LINK_FIELD_ID = "5JsaUKD1KXK4pjcFwnX2";
const DEDUPE_SECONDS = 30 * 60;

// Business name only, at most 3 words, without "and", "&", "LLC", "Inc" and the like.
function slugify(name) {
  const drop = new Set(["and", "llc", "inc", "co", "corp", "ltd"]);
  const words = String(name || "").toLowerCase().replace(/['’]/g, "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter((w) => w && !drop.has(w));
  return words.slice(0, 3).join("").slice(0, 30);
}

const digits = (s) => String(s || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// GoHighLevel's payload shape varies by action version, so look in every place a field can live.
function pick(p, names) {
  const want = names.map((n) => n.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const norm = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
  const seen = [p, p.customData, p.contact, p.custom_fields, p.customFields && !Array.isArray(p.customFields) ? p.customFields : null];
  for (const o of seen) {
    if (!o || typeof o !== "object") continue;
    for (const [k, v] of Object.entries(o)) {
      if (want.includes(norm(k)) && v != null && typeof v !== "object" && String(v).trim()) return String(v).trim();
    }
  }
  for (const list of [p.customFields, p.custom_fields, p.contact && p.contact.customFields]) {
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      const key = norm(f.key || f.name || f.fieldKey || f.id || "");
      const val = f.value ?? f.field_value ?? f.fieldValue;
      if (want.includes(key) && val) return String(val).trim();
    }
  }
  return "";
}

async function ghl(env, method, path, body) {
  const r = await fetch("https://services.leadconnectorhq.com" + path, {
    method,
    headers: { Authorization: "Bearer " + env.GHL_TOKEN, Version: path.startsWith("/calendars") ? "2021-04-15" : "2021-07-28", "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`GoHighLevel ${method} ${path} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : {};
}

async function failContact(env, contactId, reason) {
  try {
    await ghl(env, "POST", `/contacts/${contactId}/notes`, { body: "Demo build failed: " + reason });
    await ghl(env, "POST", `/contacts/${contactId}/tags`, { tags: ["demo-failed"] });
  } catch (e) { console.log("could not tag failure", String(e)); }
}

// Same data source as the recipe: Apify compass/crawler-google-places. Match on phone, else on name.
async function findListing(env, { name, city, state, phone }) {
  if (!env.APIFY_TOKEN) throw new Error("no google_link on the contact and APIFY_TOKEN is not set on the Worker");
  const r = await fetch("https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?timeout=120&token=" + env.APIFY_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ searchStringsArray: [[name, city, state].filter(Boolean).join(" ")], maxCrawledPlacesPerSearch: 5, language: "en", maxReviews: 0, maxImages: 0 }),
  });
  const t = await r.text();
  if (r.status === 402 || /monthly usage|limit/i.test(t) && !r.ok) throw new Error("Apify monthly limit reached: " + t.slice(0, 160));
  if (!r.ok) throw new Error(`Apify ${r.status} ${t.slice(0, 160)}`);
  const items = JSON.parse(t);
  const want = digits(phone);
  const byPhone = want && items.find((i) => digits(i.phone || i.phoneUnformatted) === want);
  const hit = byPhone || items.find((i) => String(i.title || "").toLowerCase().includes(name.toLowerCase().slice(0, 12)));
  if (!hit || !hit.url) throw new Error("Apify found no Google listing for " + [name, city, state].join(", "));
  return hit.url;
}

async function run(env, payload) {
  let contactId = pick(payload, ["contact_id", "contactId", "id"]);
  if (!contactId) return;
  let name = pick(payload, ["company_name", "companyName", "business_name", "company"]);
  let link = pick(payload, ["google_link", "googleLink"]);
  let city = pick(payload, ["city"]), state = pick(payload, ["state"]), phone = pick(payload, ["phone"]);
  let trade = pick(payload, ["trade"]);

  try {
    if ((!name || !link) && env.GHL_TOKEN) {
      // the webhook did not carry it; read the contact
      const c = (await ghl(env, "GET", `/contacts/${contactId}`)).contact || {};
      name = name || c.companyName || "";
      city = city || c.city || ""; state = state || c.state || ""; phone = phone || c.phone || "";
      const f = (c.customFields || []).find((x) => x.id === GOOGLE_LINK_FIELD_ID);
      link = link || (f && (f.value || f.field_value)) || "";
    }
    if (!name) throw new Error("the contact has no company name");
    if (!link) {
      link = await findListing(env, { name, city, state, phone });
      if (env.GHL_TOKEN) await ghl(env, "PUT", `/contacts/${contactId}`, { customFields: [{ id: GOOGLE_LINK_FIELD_ID, field_value: link }] });
    }
    const slug = slugify(name);
    if (slug.length < 2) throw new Error("could not make a slug from the company name");

    const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
      method: "POST",
      headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "lumen-demo-hook", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ event_type: "build-demo", client_payload: { contact_id: contactId, google_link: link, business_name: name, city, state, phone, trade, slug } }),
    });
    if (r.status !== 204) throw new Error(`GitHub dispatch ${r.status} ${(await r.text()).slice(0, 160)}`);
    // GitHub took the start; the watch (watch.js) speaks up if no demo comes back
    try { await watchBuild(env, contactId, name); } catch (e2) { console.log("could not watch the build", String((e2 && e2.message) || e2)); }
  } catch (e) {
    console.log("hook failed", String(e));
    await env.SEEN.delete("seen:" + contactId); // a failed start must not block the retry
    if (env.GHL_TOKEN) await failContact(env, contactId, String(e.message || e));
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/client") return handleClientRoute(request, env, ctx, "client");
    if (url.pathname === "/golive") return handleClientRoute(request, env, ctx, "golive");
    const m = url.pathname.match(/^\/hook\/([^/]+)$/);
    if (request.method !== "POST" || !m || !env.HOOK_SECRET || !safeEqual(m[1], env.HOOK_SECRET)) {
      return new Response("Not found", { status: 404 });
    }
    let payload;
    try { payload = await request.json(); } catch { return new Response("bad json", { status: 400 }); }

    const contactId = pick(payload, ["contact_id", "contactId", "id"]);
    if (!contactId) return new Response(JSON.stringify({ ok: false, error: "no contact id" }), { status: 400 });

    // Ignore repeats for the same contact for 30 minutes.
    const key = "seen:" + contactId;
    if (await env.SEEN.get(key)) return new Response(JSON.stringify({ ok: true, ignored: "repeat within 30 minutes" }), { status: 200 });
    await env.SEEN.put(key, String(Date.now()), { expirationTtl: DEDUPE_SECONDS });

    ctx.waitUntil(run(env, payload));
    return new Response(JSON.stringify({ ok: true, accepted: contactId }), { status: 202, headers: { "content-type": "application/json" } });
  },

  // Cloudflare's clock (wrangler.toml [triggers]): the blog's starts (src/blog-clock.js) and, every 10 minutes, the
  // watch on the demo builds this Worker started (src/watch.js), the sales calls that just ended (src/calls.js) and the
  // booked calls nobody answered (src/missed.js). Any other line does nothing.
  async scheduled(controller, env) {
    if (controller.cron === BLOG_CLOCK) await startBlog(env, controller.scheduledTime);
    if (controller.cron === WATCH_CLOCK) {
      try { await checkBuilds(env, controller.scheduledTime, ghl); }
      finally {
        for (const [name, check] of [["calls", checkCalls], ["missed", checkMissed]]) {
          try { await check(env, controller.scheduledTime, ghl); }
          catch (e) { console.log(`${name}: the tick stopped (${(e && e.name) || "error"})`); }
        }
      }
    }
  },
};
