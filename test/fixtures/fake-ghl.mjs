// Stand-in for GoHighLevel in tests, preloaded with NODE_OPTIONS=--import. It never reaches the network. One contact lives
// in the JSON file FAKE_GHL: { id, tags, customFields, notes, calls, refuse, frozen }. Every call reads and writes that
// file, so the contact carries over from one script to the next, as the real one does. refuse names calls to answer with
// an error, such as { "POST /contacts/ID/notes": 422 }, and "killed" ends the script there, as a step's time limit does;
// frozen takes a field update without keeping it. The demos site and a deployment's own address (HASH.PROJECT.pages.dev)
// answer every picture as live; missing ({ hostname: times }) makes one answer 404 that many times first, per picture.
import fs from "node:fs";

const asked = {}; // how often each picture was asked for
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (url, { method = "GET", headers = {}, body } = {}) => {
  const u = new URL(url);
  if (/^(demo\.lumennyc\.studio|[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev)$/.test(u.hostname) && u.pathname.endsWith(".jpg")) {
    const { missing = {} } = JSON.parse(fs.readFileSync(process.env.FAKE_GHL, "utf8")), pic = u.hostname + u.pathname;
    asked[pic] = (asked[pic] || 0) + 1;
    if (asked[pic] <= (missing[u.hostname] || 0)) return new Response("Not found", { status: 404, headers: { "content-type": "text/html" } });
    return new Response("JPEG BYTES", { headers: { "content-type": "image/jpeg" } });
  }
  if (u.hostname !== "services.leadconnectorhq.com") throw new Error("a test tried to reach " + url);
  const c = JSON.parse(fs.readFileSync(process.env.FAKE_GHL, "utf8"));
  const call = `${method} ${u.pathname}`.replace(c.id, "ID"), sent = body ? JSON.parse(body) : {};
  c.calls.push(call);
  try {
    if (headers.Authorization !== "Bearer not-a-real-key") return answer(401, { message: "Invalid JWT" });
    if (c.refuse[call] === "killed") process.kill(process.pid, "SIGKILL");
    if (c.refuse[call]) return answer(c.refuse[call], { message: "refused" });
    if (call === "GET /contacts/ID") return answer(200, { contact: { id: c.id, type: "lead", tags: c.tags, customFields: c.customFields } });
    if (call === "PUT /contacts/ID") {
      // an empty value clears a field
      for (const f of c.frozen ? [] : sent.customFields) {
        c.customFields = c.customFields.filter((x) => x.id !== f.id);
        if (f.field_value !== "") c.customFields.push({ id: f.id, value: f.field_value });
      }
      return answer(200, { succeded: true });
    }
    if (call === "POST /contacts/ID/notes") { c.notes.push(sent.body); return answer(201, { note: { body: sent.body } }); }
    if (call === "POST /contacts/ID/tags") { c.tags = [...new Set([...(c.tags || []), ...sent.tags])]; return answer(201, { tags: c.tags }); }
    if (call === "DELETE /contacts/ID/tags") { c.tags = (c.tags || []).filter((t) => !sent.tags.includes(t)); return answer(200, { tags: c.tags }); }
    return answer(404, { message: "Not Found" });
  } finally {
    fs.writeFileSync(process.env.FAKE_GHL, JSON.stringify(c));
  }
};
