// Asks the chat of each client site a few questions its fixed answers do not cover, so the AI model itself has to
// answer (the hours question, which the live check asks, never reaches it). BASE is the chat's server: the live one, or
// a version's preview address before it goes live. SITES: slug=https://domain, comma separated. Nothing it asks holds
// a name or a number, so nothing reaches a client.
const base = (process.env.BASE || "").trim().replace(/\/$/, "") || "https://lumen-chat.bsalama144.workers.dev";
if (!/^https:\/\/([a-z0-9-]+-)?lumen-chat\.bsalama144\.workers\.dev$/.test(base)) throw new Error("BASE is not the chat's server");
const sites = (process.env.SITES || "").split(",").map((s) => s.trim().split("=")).filter((s) => s.length === 2);
const questions = ((process.env.QUESTIONS || "").trim() || "How much would it cost me?|Can you come today?|Are you a real person?").split("|");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
let bad = 0;
for (const f of ["/chat.js?v=7", "/chat.css"]) { const r = await fetch(base + f, { headers: { "User-Agent": UA } }); const n = (await r.text()).length; if (!r.ok) bad++; console.log(`${r.ok ? "PASS" : "FAIL"}  ${f} ${r.status}, ${n} characters`); }
for (const [slug, origin] of sites) {
  for (const q of questions) {
    let status = 0, body = {};
    try {
      const r = await fetch(`${base}/api/chat?site=${slug}`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "User-Agent": UA }, body: JSON.stringify({ site: slug, messages: [{ role: "user", content: q }] }) });
      status = r.status; body = await r.json().catch(() => ({}));
    } catch (e) { body = { error: e.message }; }
    const ok = status === 200 && !!body.reply; if (!ok) bad++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${slug} | ${q} | ${status} ${ok ? `${body.model.split("/").pop()}: ${body.reply.replace(/\s+/g, " ")}` : body.error}`);
    await new Promise((d) => setTimeout(d, 2200));
  }
}
console.log(bad ? `${bad} failed` : "every answer came");
process.exitCode = bad ? 1 : 0;
