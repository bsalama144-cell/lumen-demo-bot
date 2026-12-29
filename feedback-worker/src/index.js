// Private feedback from a demo's review funnel (1 to 3 stars) goes by email to Baraa's verified inbox (the only address
// the binding can reach), so the visitor stays on the page and sees "sent". Only demo pages may post here: demo., and
// demos., demos3. and so on, where old demos move (.github/workflows/move-demos.yml).
// Deploy: cd feedback-worker && npx wrangler@4 deploy
const SITES = /^https:\/\/((demo|demos[3-9]?)\.lumennyc\.studio|[a-z0-9-]+\.lumen-demos-djs\.pages\.dev)$/;
const FROM = { email: "demo-feedback@lumennyc.studio", name: "Lumen demo feedback" };
const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const ok = SITES.test(origin);
    const cors = ok ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", vary: "origin" } : {};
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });
    if (request.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (request.method !== "POST") return json({ ok: false, error: "use POST" }, 405);
    if (!ok) return json({ ok: false, error: "wrong site" }, 403);
    const ip = request.headers.get("cf-connecting-ip") || "?";
    if (env.LIMIT && !(await env.LIMIT.limit({ key: ip })).success) return json({ ok: false, error: "slow down" }, 429);

    let b;
    try { b = await request.json(); } catch { return json({ ok: false, error: "bad request" }, 400); }
    const stars = Number(b && b.rating);
    const name = clip(b.name, 60), phone = clip(b.phone, 30), message = clip(b.message, 1000), reasons = clip(b.reasons, 200);
    const business = clip(b.business, 80) || "a demo";
    const page = `${origin}${clip(b.page, 120).replace(/[^a-z0-9/_-]/gi, "")}`;
    if (!(stars >= 1 && stars <= 3) || !name || !/\d{7}/.test(phone.replace(/\D/g, ""))) return json({ ok: false, error: "rating, name and phone needed" }, 400);

    const lines = [
      `${stars} star${stars > 1 ? "s" : ""} on the ${business} demo`,
      reasons && `What went wrong: ${reasons}`,
      message && `What they wrote: "${message}"`,
      `From: ${name}, ${phone}`,
      `Page: ${page}`,
      origin.endsWith(".pages.dev") ? "(a test preview, not a live demo)" : "",
    ].filter(Boolean);
    try {
      await env.EMAIL.send({
        from: FROM, to: "bsalama144@gmail.com",
        subject: `Private feedback (${stars} star${stars > 1 ? "s" : ""}): ${business}`,
        text: lines.join("\n"),
        html: lines.map((l) => `<p>${esc(l)}</p>`).join(""),
      });
    } catch (e) {
      return json({ ok: false, error: "send failed" }, 502);
    }
    return json({ ok: true });
  },
};
