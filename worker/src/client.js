// /client and /golive: GoHighLevel tag triggers -> GitHub repository_dispatch "build-client" and "client-go-live".
// The only thing read from the request is the contact id. Every fact comes from GoHighLevel's own contact record.
// Nothing from a contact is ever logged.

// Same values as scripts/client-config.mjs (test/worker.test.mjs proves they match).
export const FIELDS = { hours_areas: "ZwzjBrUvbmKChaMurhW6", locations: "uBKqZzi2xW3mhYDuRAI0", services: "J4nu6DFObjTLdLatq6R1", web_address: "AwCqi9nofGkw1WF94ObK", anything_else: "X14IcfdqxUExM5Mo9hNq" };
export const PHOTOS_FIELD = "v2rQ9AzNt7lV2mbMUngx";
export const QUOTE_FORM_FIELD = "O8k8kj4n3i0oUfLTp2bU";
export const FEEDBACK_FORM_FIELD = "cduRlDiQqFD6GTRLdpAO";
export const SITE_PHONE_FIELD = "eUKk4YKBjKxexAzpSEZN"; // his business number for the site. The contact's own Phone (his cell) is never sent.
export const GOOGLE_LINK_FIELD = "5JsaUKD1KXK4pjcFwnX2";
export const DEMO_LINK_FIELD = "6YaVS8wkSAfYlub88CRm"; // read only, for the slug. Never written.
export const DRAFT_RE = /^https:\/\/d-([0-9a-f]{20})\.lumen-demos-djs\.pages\.dev\/([a-z0-9]{2,30})\/$/;
export const WINDOW_SECONDS = 300;
export const DAY_CAP = 6;

const MAX_BODY = 100000;
const MAX_ANSWER = 6000;
const MAX_PHOTOS = 20;
const ID_RE = /^[A-Za-z0-9]{6,40}$/;
const DEMO_SLUG_RE = /^https:\/\/demo\.lumennyc\.studio\/([a-z0-9]{2,30})\/?$/;

// Copied from worker/src/index.js (slugify) so the demo route's file stays as it is.
function slugify(name) {
  const drop = new Set(["and", "llc", "inc", "co", "corp", "ltd"]);
  const words = String(name || "").toLowerCase().replace(/['’]/g, "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter((w) => w && !drop.has(w));
  return words.slice(0, 3).join("").slice(0, 30);
}

// Copied from worker/src/index.js (ghl), except its errors carry the HTTP status only, never GoHighLevel's response text.
async function ghl(env, method, path, body) {
  const r = await fetch("https://services.leadconnectorhq.com" + path, {
    method,
    headers: { Authorization: "Bearer " + env.GHL_TOKEN, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw Object.assign(new Error(`GoHighLevel answered ${r.status}`), { status: r.status });
  const t = await r.text();
  if (!t) return {};
  try { return JSON.parse(t); } catch { throw Object.assign(new Error(`GoHighLevel answered ${r.status} with unreadable JSON`), { status: r.status }); }
}

const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
const isObj = (o) => o !== null && typeof o === "object";

export function idOf(body) {
  if (!isObj(body)) return "";
  const places = [body.contact_id, body.contactId, body.id, isObj(body.customData) ? body.customData.contact_id : undefined];
  const first = places.find((v) => typeof v === "string");
  if (first === undefined) return "";
  const id = first.trim();
  return ID_RE.test(id) ? id : "";
}

export function tagsOf(contact) {
  const tags = isObj(contact) && Array.isArray(contact.tags) ? contact.tags : [];
  return tags.filter((t) => typeof t === "string").map((t) => t.trim().toLowerCase());
}

export function eligible(kind, contact) {
  const tags = tagsOf(contact);
  if (kind === "client") return tags.includes("paying") && (tags.includes("form-in") || tags.includes("build-client"));
  if (kind === "golive") return tags.includes("go-live");
  return false;
}

const fieldValue = (f) => (isObj(f) ? f.value ?? f.field_value ?? f.fieldValue : undefined);
const customFields = (contact) => (isObj(contact) && Array.isArray(contact.customFields) ? contact.customFields : []);

function valueById(contact, id) {
  const f = customFields(contact).find((x) => isObj(x) && x.id === id);
  return f ? fieldValue(f) : undefined;
}

// A text answer as a trimmed string. A list of strings (a multiple choice answer) is joined with ", ".
function text(v) {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean).join(", ");
  return "";
}

function httpsStrings(v, out) {
  if (typeof v === "string") { if (v.startsWith("https://")) out.add(v); }
  else if (Array.isArray(v)) v.forEach((x) => httpsStrings(x, out));
  else if (isObj(v)) Object.values(v).forEach((x) => httpsStrings(x, out));
  return out;
}

export function siteFields(contact) {
  const c = isObj(contact) ? contact : {};
  const form = {};
  for (const [key, id] of Object.entries(FIELDS)) form[key] = text(valueById(c, id));
  return {
    business_name: text(c.companyName),
    city: text(c.city),
    state: text(c.state),
    google_link: text(valueById(c, GOOGLE_LINK_FIELD)),
    demo_link: text(valueById(c, DEMO_LINK_FIELD)),
    form,
    photos: [...httpsStrings(valueById(c, PHOTOS_FIELD), new Set())].slice(0, MAX_PHOTOS),
    // his own GoHighLevel forms. The build checks them; cut short here so a long paste cannot swell the dispatch
    ghl_forms: { quote: text(valueById(c, QUOTE_FORM_FIELD)).slice(0, 200), feedback: text(valueById(c, FEEDBACK_FORM_FIELD)).slice(0, 200) },
    // the number his site shows in place of his Google listing's; the build checks it, cut short here like the form ids
    site_phone: text(valueById(c, SITE_PHONE_FIELD)).slice(0, 40),
  };
}

// Tests every custom field value against the draft link shape (ruling R-3). Copies only a match.
export function draftLinkOf(contact) {
  for (const f of customFields(contact)) {
    const v = fieldValue(f);
    if (typeof v === "string" && DRAFT_RE.test(v.trim())) return v.trim();
  }
  return "";
}

export function slugFor(fields) {
  const m = String(fields.demo_link || "").match(DEMO_SLUG_RE);
  return m ? m[1] : slugify(fields.business_name);
}

async function dispatch(env, event_type, client_payload) {
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "lumen-demo-hook", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ event_type, client_payload }),
  });
  if (r.status !== 204) throw new Error(`GitHub dispatch ${r.status}`);
}

async function startClient(env, id, contact) {
  const f = siteFields(contact);
  if (!f.business_name) throw new Error("the contact has no company name");
  if (!f.google_link) throw new Error("the contact has no Google Link");
  for (const [key, answer] of Object.entries(f.form)) {
    if (answer.length > MAX_ANSWER) throw new Error(`his ${key} answer is longer than 6,000 characters`);
  }
  const slug = slugFor(f);
  if (slug.length < 2) throw new Error("could not make a slug from the company name");
  // GitHub refuses a dispatch with more than 10 top-level keys, and this is all 10
  await dispatch(env, "build-client", {
    contact_id: id, slug, business_name: f.business_name, google_link: f.google_link,
    city: f.city, state: f.state, site_phone: f.site_phone, form: f.form, photos: f.photos, ghl_forms: f.ghl_forms,
  });
}

async function startGoLive(env, id, contact) {
  const draft_link = draftLinkOf(contact);
  if (!draft_link) throw new Error("tag go-live was added but this contact has no Draft Link yet");
  await dispatch(env, "client-go-live", { contact_id: id, draft_link, business_name: text(contact.companyName) });
}

async function start(env, kind, id, contact) {
  try {
    await (kind === "client" ? startClient : startGoLive)(env, id, contact);
  } catch (e) {
    const reason = String((e && e.message) || e);
    console.log("client route start failed", reason);
    // a failed start must not block the retry, and a store error must not skip the note and tag below
    try { await env.SEEN.delete(kind + ":" + id); } catch (e3) { console.log("could not clear the repeat key", String((e3 && e3.message) || e3)); }
    try {
      await ghl(env, "POST", `/contacts/${id}/notes`, { body: "Client site build failed: " + reason });
      await ghl(env, "DELETE", `/contacts/${id}/tags`, { tags: ["site-failed", "build-client", "go-live"] });
      await ghl(env, "POST", `/contacts/${id}/tags`, { tags: ["site-failed"] });
    } catch (e2) { console.log("could not tag client failure", String((e2 && e2.message) || e2)); }
  }
}

export async function handleClientRoute(request, env, ctx, kind) {
  if (request.method !== "POST") return new Response("Not found", { status: 404 });
  if (env.LIMIT && !(await env.LIMIT.limit({ key: "client-routes" })).success) return json(429, { ok: false, error: "slow down" });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { ok: false, error: "body too large" });
  let body;
  try { body = JSON.parse(raw); } catch { body = null; }
  const id = idOf(body);
  if (!id) return json(400, { ok: false, error: "no contact id" });

  const key = kind + ":" + id, dayKey = kind + "day:" + id;
  if (await env.SEEN.get(key)) return json(200, { ok: true, ignored: "repeat within 5 minutes" });
  const n = Number(await env.SEEN.get(dayKey)) || 0;
  if (n >= DAY_CAP) return json(200, { ok: true, ignored: "6 starts in 24 hours" });

  let contact;
  try { contact = (await ghl(env, "GET", `/contacts/${id}`)).contact || {}; }
  catch (e) {
    const status = (e && e.status) || 0;
    if (status === 404) return json(200, { ok: false, ignored: "not eligible" });
    // fixed words and the status only, never GoHighLevel's response text; 502 so the failure is seen, not dropped
    console.log("contact read failed " + (Number.isInteger(status) ? status : 0));
    return json(502, { ok: false, error: "contact read failed" });
  }
  if (!eligible(kind, contact)) return json(200, { ok: false, ignored: "not eligible" });

  await env.SEEN.put(key, "1", { expirationTtl: WINDOW_SECONDS });
  await env.SEEN.put(dayKey, String(n + 1), { expirationTtl: 86400 });
  ctx.waitUntil(start(env, kind, id, contact));
  return json(202, { ok: true, accepted: id });
}
