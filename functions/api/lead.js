// Demo forms (Cloudflare Pages Function, deployed with the demos site): what a visitor sends on a demo goes to the
// prospect himself, so he feels the feature on his own phone. Quote and callback requests arrive by text; private
// feedback from the review funnel arrives by email when GoHighLevel has his email, else by text.
// The prospect is found by his demo link (contact field demo_link, written by scripts/ghl.mjs). A preview deployment has
// no token and any other host is refused, so a dry run never texts anyone.
// Secret on the lumen-demos project (production only): GHL_FORMS_TOKEN, scopes contacts.readonly and conversations/message.write.
const LOCATION = "bPeNoF2IkR5JPolb6ofW";
const DEMO_LINK_FIELD = "6YaVS8wkSAfYlub88CRm";
const ORIGIN = "https://demo.lumennyc.studio";
const PER_DAY = 5; // messages per demo per day, per Cloudflare data center: enough to try it, too few to abuse

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch { return json({ ok: false, error: "bad request" }, 400); }
  if (!b || typeof b !== "object") return json({ ok: false, error: "bad request" }, 400);
  if (b.botcheck) return json({ ok: true }); // the hidden box only bots tick
  const slug = (String(b.page || "").match(/^\/([a-z0-9]{2,30})\//) || [])[1];
  if (!slug) return json({ ok: false, error: "bad page" }, 400);
  const kind = b.kind === "feedback" ? "feedback" : "quote";
  const name = clip(b.name, 60), phone = clip(b.phone, 30), message = clip(b.message, 300);
  if (!name || !/\d{7}/.test(phone.replace(/\D/g, ""))) return json({ ok: false, error: "name and phone needed" }, 400);

  const url = new URL(request.url);
  const token = String(env.GHL_FORMS_TOKEN || "").trim();
  if (url.origin !== ORIGIN) return json({ ok: true, test: true }); // previews are tests and text no one
  // from here on, whenever nothing goes out the page is told so, and it shows the business phone instead of "sent"
  if (!token) return json({ ok: false, error: "not connected" }, 503);
  const origin = request.headers.get("origin");
  if (origin && origin !== ORIGIN) return json({ ok: false, error: "wrong site" }, 403);

  // a soft daily limit per demo
  const day = new Date().toISOString().slice(0, 10);
  const key = new Request(`${ORIGIN}/__rl/${slug}/${day}`);
  const cache = caches.default;
  const seen = Number(await (await cache.match(key))?.text() || 0);
  if (seen >= PER_DAY) return json({ ok: false, error: "limit" }, 429);
  await cache.put(key, new Response(String(seen + 1), { headers: { "cache-control": "max-age=86400" } }));

  const H = { Authorization: `Bearer ${token}`, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" };
  const found = await fetch("https://services.leadconnectorhq.com/contacts/search", {
    method: "POST", headers: H,
    body: JSON.stringify({ locationId: LOCATION, pageLimit: 1, filters: [{ field: `customFields.${DEMO_LINK_FIELD}`, operator: "eq", value: `${ORIGIN}/${slug}/` }] }),
  });
  if (!found.ok) return json({ ok: false, error: "lookup failed" }, 502);
  const c = ((await found.json()).contacts || [])[0];
  if (!c) return json({ ok: false, error: "no prospect for this demo" }, 404);
  if (c.dnd) return json({ ok: false, error: "do not disturb" }, 409);

  const link = `${ORIGIN}/${slug}/`;
  let payload;
  if (kind === "quote") {
    const extra = clip(b.where, 80);
    payload = { type: "SMS", contactId: c.id, message:
      `New quote request from your website ${link}\nName: ${name}\nPhone: ${phone}${extra ? `\nWhere: ${extra}` : ""}${message ? `\nNeeds: ${message.slice(0, 160)}` : ""}\nOnce your site is live, every request reaches you like this.`.slice(0, 480) };
  } else {
    const stars = clip(b.rating, 1), reasons = clip(b.reasons, 120);
    const lines = [`Private feedback from your review page (${stars || "?"} stars)`, reasons && `What went wrong: ${reasons}`, message && `"${message}"`, `From ${name}, ${phone}`, "It went to you, not to Google."].filter(Boolean);
    payload = c.email
      ? { type: "Email", contactId: c.id, subject: "Private feedback from your review page", html: lines.map((l) => `<p>${esc(l)}</p>`).join(""), message: lines.join("\n") }
      : { type: "SMS", contactId: c.id, message: lines.join("\n").slice(0, 480) };
  }
  const sent = await fetch("https://services.leadconnectorhq.com/conversations/messages", { method: "POST", headers: H, body: JSON.stringify(payload) });
  if (!sent.ok) return json({ ok: false, error: "send failed" }, 502);
  return json({ ok: true });
}

export const onRequest = () => json({ ok: false, error: "use POST" }, 405);
