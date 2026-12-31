// Asks the chat of each client site a few questions its fixed answers do not cover, so the AI model itself has to
// answer (the hours question, which the live check asks, never reaches it). BASE is the chat's server: the live one, or
// a version's preview address before it goes live. SITES: slug=https://domain, comma separated. Nothing it asks holds
// a name or a number, so nothing reaches a client.
// Every day (the uptime job): SITES_FILE is the list bridge/uptime.sh wrote from the sites' own chat tags, and PICK of
// them get one question. There an answer counts only when the AI model wrote it: from 17 to 27 Dec 2026 the model was
// gone, every chat still gave its fixed answers, and no check saw it.
// Since 31 Dec 2026 a chat whose AI model is out answers from its own facts and says why (lumen-chat, src/fallback.js).
// The customer is served, but it still fails the day: somebody has to see that the AI is out.
import fs from "node:fs";
import { pickForDay } from "./chat-pick.mjs";

const base = (process.env.BASE || "").trim().replace(/\/$/, "") || "https://lumen-chat.bsalama144.workers.dev";
if (!/^https:\/\/([a-z0-9-]+-)?lumen-chat\.bsalama144\.workers\.dev$/.test(base)) throw new Error("BASE is not the chat's server");
const daily = !!process.env.SITES_FILE;
const listed = daily
  ? (fs.existsSync(process.env.SITES_FILE) ? fs.readFileSync(process.env.SITES_FILE, "utf8").split("\n") : [])
  : (process.env.SITES || "").split(",");
const all = listed.map((s) => s.trim()).filter((s) => /^[a-z0-9-]+=https:\/\//.test(s));
const picked = daily ? pickForDay(all, Number(process.env.PICK) || 5, new Date()) : all;
const sites = picked.map((s) => s.split("="));
const questions = ((process.env.QUESTIONS || "").trim() ||
  (daily ? "What kind of work do you do?" : "How much would it cost me?|Can you come today?|Are you a real person?")).split("|");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
let bad = 0;
const fail = (line) => { bad++; console.log(line); };
if (daily) console.log(`${sites.length} of ${all.length} chats today`);
if (daily && !all.length) fail("FAILED: no site has a chat on its home page");
for (const f of ["/chat.js?v=7", "/chat.css"]) { const r = await fetch(base + f, { headers: { "User-Agent": UA } }); const n = (await r.text()).length; if (!r.ok) bad++; console.log(`${r.ok ? "PASS" : "FAIL"}  ${f} ${r.status}, ${n} characters`); }
for (const [slug, origin] of sites) {
  const domain = origin.replace("https://", "");
  for (const q of questions) {
    let status = 0, body = {};
    try {
      const r = await fetch(`${base}/api/chat?site=${slug}`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "User-Agent": UA }, body: JSON.stringify({ site: slug, messages: [{ role: "user", content: q }] }) });
      status = r.status; body = await r.json().catch(() => ({}));
    } catch (e) { body = { error: e.message }; }
    const model = String(body.model || "").split("/").pop();
    const spent = "the free AI allowance is used up: it comes back about 24 hours after it was spent";
    const out = body.why ? `the AI model was out (${body.why === "quota" ? spent : "no model answered"})` : "";
    const answer = `${slug} | ${q} | ${status} ${out ? `from its facts, ${out}` : model}: ${String(body.reply || "").replace(/\s+/g, " ")}`;
    if (status !== 200 || !body.reply) {
      const why = body.error === "quota" ? ` (${spent})` : "";
      fail(daily ? `FAILED: ${domain} chat answered ${status} ${body.error || "nothing"}${why}` : `FAIL  ${slug} | ${q} | ${status} ${body.error}${why}`);
    } else if (daily && out) {
      fail(`FAILED: ${domain} chat: ${out}. The chat itself is fine: it answered "${q}" from the client's own facts`);
    } else if (daily && model === "scripted") {
      fail(`FAILED: ${domain} chat: a fixed answer came back, so the AI model was not tested. Ask another question. ${answer}`);
    } else {
      console.log(`PASS  ${answer}`);
      if (daily && !/gemma/.test(model)) console.log(`  note: ${model} answered, not the first model. Check why (lumen-chat src/index.js, MODELS)`);
    }
    await new Promise((d) => setTimeout(d, 2200));
  }
}
console.log(bad ? `${bad} failed` : "every answer came");
process.exitCode = bad ? 1 : 0;
