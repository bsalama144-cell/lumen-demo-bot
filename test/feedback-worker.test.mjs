// Private feedback from a demo (1 to 3 stars) reaches Baraa's inbox from every demo site, and from nowhere else.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../feedback-worker/src/index.js";

const send = async (origin, method = "POST") => {
  const mail = [];
  const r = await worker.fetch(new Request("https://lumen-demo-feedback.example", { method, headers: { origin, "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify({ rating: 2, name: "Pat", phone: "937-555-0142", business: "Harborline", page: "/harborline/" }) } : {}) }),
  { EMAIL: { send: async (m) => { mail.push(m); } } });
  return { status: r.status, allow: r.headers.get("access-control-allow-origin"), mail };
};

test("every demo site may send feedback, and the mail names the page it came from", async () => {
  for (const origin of ["https://demo.lumennyc.studio", "https://demos.lumennyc.studio", "https://demos3.lumennyc.studio"]) {
    assert.deepEqual({ ...(await send(origin, "OPTIONS")), mail: 0 }, { status: 204, allow: origin, mail: 0 });
    const r = await send(origin);
    assert.equal(r.status, 200);
    assert.equal(r.allow, origin);
    assert.match(r.mail[0].text, new RegExp(`Page: ${origin}/harborline/`));
  }
});

test("any other site is refused and nothing is mailed", async () => {
  for (const origin of ["https://demoss.lumennyc.studio", "https://demos33.lumennyc.studio", "https://demo.lumennyc.studio.evil.example", "https://lumennyc.studio", "http://demos.lumennyc.studio", ""]) {
    const r = await send(origin);
    assert.equal(r.status, 403, origin);
    assert.equal(r.mail.length, 0);
  }
});
