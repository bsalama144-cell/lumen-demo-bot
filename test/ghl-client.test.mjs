import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { signal, makeCall } from "../scripts/ghl-client.mjs";
import { liveProblems } from "../scripts/client-live.mjs";
import { BY_HAND, DRAFT_LINK_FIELD_ID } from "../scripts/client-config.mjs";

const ID = "abcDEF1234567890wxyz";
const URL_ = "https://d-0123456789abcdef0123.lumen-demos-djs.pages.dev/harborlineplumbingdrain/";
function fake({ fields = [{ id: "fld1", name: "Demo Link" }, { id: "fld2", name: "Draft Link" }], listStatus = 200, readBack = true } = {}) {
  const calls = [];
  let written = null;
  const call = async (method, path, body) => {
    calls.push([method, path, body ?? null]);
    if (path.includes("/customFields")) { if (listStatus !== 200) throw Object.assign(new Error("refused"), { status: listStatus }); return { customFields: fields }; }
    if (method === "PUT") written = body.customFields[0];
    if (method === "GET") return { contact: { customFields: readBack && written ? [{ id: written.id, value: written.field_value }] : [] } };
    return {};
  };
  return { calls, call };
}

test("draft uses the Draft Link field id from the config and never lists the contact fields", async () => {
  // first real build, 13 Nov 2026: the repo's GoHighLevel key answered 401 on the field list, so the id must come from the config
  const f = fake({ listStatus: 401 });
  await signal("draft", [ID, URL_, "n"], f.call);
  assert.deepEqual(f.calls.map((c) => `${c[0]} ${c[1]}`), [`DELETE /contacts/${ID}/tags`, `PUT /contacts/${ID}`, `GET /contacts/${ID}`, `POST /contacts/${ID}/notes`, `POST /contacts/${ID}/tags`]);
  assert.deepEqual(f.calls[1][2], { customFields: [{ id: "kBynHR5gfPXmOKUb4GvX", field_value: URL_ }] });
  assert.equal(DRAFT_LINK_FIELD_ID, "kBynHR5gfPXmOKUb4GvX");
});
const BY_NAME = { fieldId: "" }; // no id in the config: look the field up by its name
test("draft: tags off, link written and read back, note, then the tag", async () => {
  const f = fake();
  await signal("draft", [ID, URL_, "Hours on the site (from his form): Mon to Fri: 7 AM to 6 PM"], f.call, BY_NAME);
  assert.deepEqual(f.calls.map((c) => `${c[0]} ${c[1]}`), [`DELETE /contacts/${ID}/tags`, "GET /locations/bPeNoF2IkR5JPolb6ofW/customFields?model=contact", `PUT /contacts/${ID}`, `GET /contacts/${ID}`, `POST /contacts/${ID}/notes`, `POST /contacts/${ID}/tags`]);
  assert.deepEqual(f.calls[0][2], { tags: ["draft-ready", "site-failed", "build-client", "go-live"] });
  assert.deepEqual(f.calls[2][2], { customFields: [{ id: "fld2", field_value: URL_ }] });
  assert.equal(f.calls[4][2].body, `Client site draft: ${URL_}\nHours on the site (from his form): Mon to Fri: 7 AM to 6 PM`);
  assert.deepEqual(f.calls[5][2], { tags: ["draft-ready"] });
});
test("draft stops with a sentence that carries the link when the field is missing, unlisted or does not read back", async () => {
  await assert.rejects(signal("draft", [ID, URL_, ""], fake({ fields: [] }).call, BY_NAME), new RegExp(`The draft is up at ${URL_} but GoHighLevel has no contact field named Draft Link`));
  await assert.rejects(signal("draft", [ID, URL_, ""], fake({ listStatus: 401 }).call, BY_NAME), /would not list the contact fields \(401\)/);
  const f = fake({ readBack: false });
  await assert.rejects(signal("draft", [ID, URL_, ""], f.call), /did not read back/);
  assert.equal(f.calls.some((c) => c[0] === "POST" && c[1].endsWith("/tags")), false);
  const g = fake();
  await assert.rejects(signal("draft", [ID, "https://demo.lumennyc.studio/x/", ""], g.call));
  assert.deepEqual(g.calls, []);
});
test("live and failed: note first, tag taken off then put on", async () => {
  const a = fake();
  await signal("live", [ID, "https://lumen-harborlineplumbingdrain.pages.dev/", ""], a.call);
  assert.equal(a.calls[0][2].body, `Client site is live: https://lumen-harborlineplumbingdrain.pages.dev/\n${BY_HAND}`);
  assert.deepEqual(a.calls.slice(1).map((c) => [c[0], c[2].tags]), [["DELETE", ["site-live", "go-live", "site-failed"]], ["POST", ["site-live"]]]);
  const b = fake();
  await signal("failed", [ID, "the 390px check failed (run link)"], b.call);
  assert.equal(b.calls[0][2].body, "Client site build failed: the 390px check failed (run link)");
  assert.deepEqual(b.calls.slice(1).map((c) => [c[0], c[2].tags]), [["DELETE", ["site-failed", "build-client", "go-live"]], ["POST", ["site-failed"]]]);
});
test("no client signal ever touches the demo field or the demo tags", async () => {
  const all = [];
  for (const [cmd, args] of [["draft", [ID, URL_, "n"]], ["live", [ID, "https://x.pages.dev/", ""]], ["failed", [ID, "r"]]]) { const f = fake(); await signal(cmd, args, f.call); all.push(...f.calls); }
  assert.doesNotMatch(JSON.stringify(all), /6YaVS8wkSAfYlub88CRm|demo-ready|demo-failed|demo_link/);
  assert.doesNotMatch(fs.readFileSync(new URL("../scripts/ghl-client.mjs", import.meta.url), "utf8"), /6YaVS8wkSAfYlub88CRm|demo-ready|demo-failed/);
});
test("a draft must answer noindex, a live home page must not, a live review page must", () => {
  const html = "<html><head><title>x</title></head></html>", hidden = '<html><head><meta name="robots" content="noindex"></head></html>';
  assert.deepEqual(liveProblems("draft", { status: 200, robots: "noindex, nofollow", html }, { status: 200, html: hidden }), []);
  assert.match(liveProblems("draft", { status: 200, robots: "", html }, { status: 200, html: hidden }).join(), /the draft did not answer with a noindex header/);
  assert.deepEqual(liveProblems("live", { status: 200, robots: "", html }, { status: 200, html: hidden }), []);
  assert.match(liveProblems("live", { status: 200, robots: "noindex", html }, { status: 200, html: hidden }).join(), /the live home page is marked noindex/);
  assert.match(liveProblems("live", { status: 200, robots: "", html }, { status: 200, html }).join(), /the live review page is not marked noindex/);
  assert.equal(liveProblems("live", { status: 404, robots: "", html }, { status: 200, html: hidden }).length, 1);
});

test("a GoHighLevel call is cut off after 30 seconds with its own sentence and no response text", async () => {
  const seen = [];
  const slow = async (url, init) => { seen.push(init.signal); throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); };
  const call = makeCall("not-a-real-key", slow);
  await assert.rejects(call("POST", `/contacts/${ID}/notes`, { body: "x" }), (e) => {
    assert.equal(e.message, "GoHighLevel did not answer within 30 seconds (POST /contacts/ID/notes)");
    return true;
  });
  assert.ok(seen[0] instanceof AbortSignal);
  const down = makeCall("not-a-real-key", async () => { throw new TypeError("fetch failed MARKER"); });
  await assert.rejects(down("GET", `/contacts/${ID}`), (e) => e.message === "GoHighLevel could not be reached (GET /contacts/ID)");
  const refused = makeCall("not-a-real-key", async () => new Response("MARKER-ERR", { status: 422 }));
  await assert.rejects(refused("PUT", `/contacts/${ID}`, {}), (e) => e.status === 422 && e.message === "GoHighLevel answered 422 (PUT /contacts/ID)");
});
