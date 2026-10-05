// lumen-chat
// One Worker, every Lumen client site. A site sends its site id, the Worker
// checks the allowlist, loads that site's facts file, and answers only from it.
//
// Nothing personal is stored or logged. The visitor's IP is hashed in memory
// for rate limiting and is never written anywhere. Messages are never logged.

import { getSite, originAllowed } from "./sites.js";
import { greeting, systemPrompt } from "./prompt.js";

const MODEL = "@cf/meta/llama-3.2-3b-instruct";
const MAX_TOKENS = 400;
const MAX_HISTORY = 8;
const MAX_CHARS = 500;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(body, status, origin) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (origin) Object.assign(headers, corsHeaders(origin));
  return new Response(JSON.stringify(body), { status: status || 200, headers });
}

async function visitorKey(request, siteId) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const bytes = new TextEncoder().encode(siteId + ":" + ip);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 12))
    .map(function (b) { return b.toString(16).padStart(2, "0"); })
    .join("");
}

async function rateLimited(env, key) {
  for (const binding of [env.RL_BURST, env.RL_SUSTAINED]) {
    if (!binding || typeof binding.limit !== "function") continue;
    const outcome = await binding.limit({ key: key });
    if (!outcome.success) return true;
  }
  return false;
}

// Workers AI signals a spent free allowance or a full queue with these.
// 3040 is Out of Capacity. 5035 is a model that needs the Workers Paid plan.
function isQuotaError(err) {
  const text = String((err && err.message) || err || "");
  return /\b(3040|5035|429)\b/.test(text) ||
    /out of capacity|capacity|quota|neuron|rate limit|too many requests/i.test(text);
}

function cleanHistory(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(function (m) {
      return m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
    })
    .slice(-MAX_HISTORY)
    .map(function (m) {
      return { role: m.role, content: m.content.slice(0, MAX_CHARS) };
    });
}

// A question about opening times gets the site's own hours reply word for word,
// when its facts file has one. The small model shortens hours and works out
// "open or closed" on its own, which is how it told a visitor a towing company
// was open at 2am.
const HOURS_QUESTION = new RegExp([
  "\\b(are|r)\\s+(you|u|ya|y'all)\\s+(guys\\s+)?(open|closed|available|around|working)\\b",
  "\\b(open|closed|available)\\s+(now|today|tonight|tomorrow|late|early|on|at|this|every|all|24)\\b",
  "\\bwhat\\s+time\\b",
  "\\bwhen\\s+(do|are|does)\\s+(you|u)\\b",
  "\\b(hours|midnight|overnight|tonight|24/7|24 hours|middle of the night|at night|late night)\\b",
  "\\bdo\\s+(you|u)\\s+(close|work|operate)\\b",
  "\\b\\d{1,2}(:\\d{2})?\\s?(am|pm|a\\.m\\.|p\\.m\\.)(?![a-z])"
].join("|"), "i");

// Same for a question about which vehicles get towed, when the facts file has a
// vehicles_reply. Left to the model, "trucks" became "semi trucks". Plain "car"
// questions still go to the model.
const VEHICLE_WORD = "(motorcycles?|motorbikes?|dirt ?bikes?|scooters?|mopeds?|semis?|semi trucks?|18 wheelers?|" +
  "tractor trailers?|box ?trucks?|trucks?|pickups?|vans?|rvs?|motorhomes?|campers?|boats?|trailers?|bus|buses|" +
  "tractors?|forklifts?|duallys?|limos?|limousines?|atvs?|golf carts?|heavy duty|commercial|suvs?)";
const VEHICLE_QUESTION = new RegExp([
  "\\b(what|which)\\s+((kind|kinds|type|types|sort)\\s+of\\s+)?(vehicles?|cars?|trucks?)\\b",
  "\\b(tow|tows|towing|haul|transport|move|carry|flatbed|pick up)\\b[^.?!]*\\b" + VEHICLE_WORD + "\\b",
  "\\b" + VEHICLE_WORD + "\\b[^.?!]*\\b(tow|tows|towed|towing|haul|transport|move|carry|flatbed|pick up)\\b"
].join("|"), "i");

// A question about when someone can come or how long it takes. The chat never
// promises a time (doc 01), and left to the model it once read its own rule out
// loud ("Scheduling is not yours to answer").
const TIMING_QUESTION = new RegExp([
  "\\b(can|could|will|would)\\s+(you|u|someone|somebody|anyone|a truck|the truck|a driver|the driver)(\\s+guys)?\\s+" +
    "(come|come out|get here|get to me|make it|be here)(\\s+(now|today|tonight|tomorrow|soon|quick|quickly|fast|asap|right now|right away))?\\s*[?.!]*\\s*$",
  "\\bhow\\s+(long|soon|fast|quick|quickly)\\b",
  "\\bwhen\\s+(can|will|could|would)\\s+(you|u|someone|somebody|the truck|a truck|the driver|a driver)\\b",
  "\\b(eta|arrival time|arrive|get here|on (your|the) way)\\b"
].join("|"), "i");

function timingReply(site, messages) {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user" || !TIMING_QUESTION.test(last.content)) return null;
  const who = site.facts.owner_first_name || "the owner";
  return "I cannot promise a time. If it is an emergency, call " + site.facts.phone +
    " now. Or leave your name and number here and " + who + " will get back to you.";
}

function hoursReply(site, messages) {
  if (!site.facts.hours_reply) return null;
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return null;
  return HOURS_QUESTION.test(last.content) ? site.facts.hours_reply : null;
}

function vehiclesReply(site, messages) {
  if (!site.facts.vehicles_reply) return null;
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return null;
  return VEHICLE_QUESTION.test(last.content.replace(/-/g, " ")) ? site.facts.vehicles_reply : null;
}

// And for a site's own services: service_replies in the facts file is a list of
// { pattern, reply }. The first pattern that matches the visitor's last message
// sends its reply word for word. Left to the model, "Can you unlock my car?" got
// "I do not have that" and a flat tire got an offer to "send someone".
function serviceReply(site, messages) {
  const list = site.facts.service_replies;
  if (!Array.isArray(list)) return null;
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return null;
  for (const item of list) {
    try {
      if (new RegExp(item.pattern, "i").test(last.content)) return item.reply;
    } catch {
      // a bad pattern in a facts file never breaks the chat
    }
  }
  return null;
}

// Belt and braces. The prompt forbids dashes, this strips any that slip out.
function stripDashes(text) {
  return String(text).replace(/\s*[—–]\s*/g, ", ").replace(/−/g, "-");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Browsers omit Origin on same origin GET requests. A client site always
    // calls this Worker cross origin, so Origin is always present there. This
    // only covers the Worker serving its own test page.
    let origin = request.headers.get("Origin");
    if (!origin && request.headers.get("Sec-Fetch-Site") === "same-origin") {
      origin = url.origin;
    }

    if (!url.pathname.startsWith("/api/")) {
      return new Response("Not found", { status: 404 });
    }

    // The site id arrives on the query string for GET and preflight, and in
    // the body for POST. Resolve it before anything else so the allowlist
    // decides whether this caller gets a CORS header at all.
    let siteId = url.searchParams.get("site");
    let body = null;
    if (request.method === "POST") {
      try {
        body = await request.json();
      } catch {
        return json({ error: "bad_request" }, 400, null);
      }
      siteId = body.site;
    }

    const site = getSite(siteId);
    if (!site) return json({ error: "unknown_site" }, 403, null);
    if (!originAllowed(site, origin)) return json({ error: "origin_not_allowed" }, 403, null);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    // The opening line is scripted, not generated. It always discloses that
    // this is an automated assistant, and it costs no Neurons.
    if (request.method === "GET" && url.pathname === "/api/site") {
      return json({
        business_name: site.facts.business_name,
        owner_first_name: site.facts.owner_first_name || "the owner",
        phone: site.facts.phone,
        review_link: site.facts.review_link || "",
        greeting: greeting(site.facts)
      }, 200, origin);
    }

    if (request.method !== "POST" || url.pathname !== "/api/chat") {
      return json({ error: "not_found" }, 404, origin);
    }

    if (await rateLimited(env, await visitorKey(request, siteId))) {
      return json({ error: "rate_limited" }, 429, origin);
    }

    // Test hooks, test site only, so the fallback paths can be proven.
    if (site.allowTestHooks && body.debug === "quota") {
      return json({ error: "quota" }, 503, origin);
    }
    if (site.allowTestHooks && body.debug === "timeout") {
      await new Promise(function (resolve) { setTimeout(resolve, 12000); });
      return json({ reply: "too late" }, 200, origin);
    }

    const messages = [{ role: "system", content: systemPrompt(site.facts) }]
      .concat(cleanHistory(body.messages));

    if (messages.length < 2) return json({ error: "bad_request" }, 400, origin);

    const scripted = hoursReply(site, messages) || timingReply(site, messages) ||
      vehiclesReply(site, messages) || serviceReply(site, messages);
    if (scripted) return json({ reply: scripted, model: "scripted", usage: null }, 200, origin);

    let result;
    try {
      result = await env.AI.run(MODEL, {
        messages: messages,
        max_tokens: MAX_TOKENS,
        temperature: 0.2
      });
    } catch (err) {
      if (isQuotaError(err)) return json({ error: "quota" }, 503, origin);
      return json({ error: "upstream" }, 502, origin);
    }

    const reply = stripDashes((result && result.response) || "").trim();
    if (!reply) return json({ error: "upstream" }, 502, origin);

    return json({
      reply: reply,
      model: MODEL,
      usage: (result && result.usage) || null
    }, 200, origin);
  }
};
