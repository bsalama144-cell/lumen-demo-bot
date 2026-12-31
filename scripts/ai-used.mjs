// What the whole Cloudflare account has used of its free AI allowance, by Cloudflare's own count: the chats on client
// sites, every demo build (tests too), calls transcribed there and drawings by hand. A ship job reads it right before it
// draws, and transcribe-call before it sends a call there, so both can leave the chats their share (budget.mjs).
// Usage: node ai-used.mjs >> "$GITHUB_OUTPUT"   env CLOUDFLARE_API_TOKEN (the Workers AI key may not read the count),
//   CLOUDFLARE_ACCOUNT_ID
// Prints "used=10778" and nothing else. When Cloudflare cannot be asked it prints no number, warns on stderr and still
// exits 0: aiart.mjs then goes by what the builds saved themselves, and a call is sent as before.
import { POOL } from "./budget.mjs";

// The allowance comes back about a day after it was spent, not at midnight UTC as Cloudflare's page says. In every
// refusal of December 2026 that was 24 hours to 24 hours 20 minutes, so the count goes back a little further
const HOURS = 24.5;
const T = (process.env.CLOUDFLARE_API_TOKEN || "").replace(/\s+/g, "");
const ACCOUNT = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + "Z";

async function count() {
  const now = Math.floor(Date.now() / 1000) * 1000;
  const query = `query { viewer { accounts(filter: { accountTag: "${ACCOUNT}" }) { aiInferenceAdaptiveGroups(limit: 1, filter: { datetime_geq: "${iso(now - HOURS * 3600000)}", datetime_leq: "${iso(now)}" }) { sum { totalNeurons } } } } }`;
  const r = await fetch("https://api.cloudflare.com/client/v4/graphql", { method: "POST",
    headers: { Authorization: `Bearer ${T}`, "content-type": "application/json" }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(10000) });
  const text = await r.text();
  const said = `${r.status} ${text.split(T).join("***").replace(/\s+/g, " ").slice(0, 160)}`;
  if (!r.ok) throw new Error(said);
  const rows = JSON.parse(text)?.data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
  const n = Array.isArray(rows) ? (rows.length ? rows[0]?.sum?.totalNeurons : 0) : null; // no rows: nothing used
  if (typeof n !== "number" || !(n >= 0)) throw new Error(said);
  return Math.ceil(n);
}

let n = null, why = "CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID not set";
if (T && /^[0-9a-f]{32}$/.test(ACCOUNT)) {
  for (let i = 0; n === null && i < 2; i++) {
    if (i) await new Promise((s) => setTimeout(s, 2000));
    try { n = await count(); } catch (e) { why = String((e && e.message) || e); }
  }
}
if (n === null) console.error(`::warning title=AI allowance::Cloudflare's count could not be read, so this run goes without it (${why})`);
else {
  console.log(`used=${n}`);
  console.error(`AI allowance: ${n} of ${POOL} neurons used on the whole account in the last ${HOURS} hours`);
}
