import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { signal, makeCall } from "../scripts/ghl-client.mjs";
import { liveProblems } from "../scripts/client-live.mjs";
import { BY_HAND, DRAFT_LINK_FIELD_ID } from "../scripts/client-config.mjs";

const ID = "abcDEF1234567890wxyz";
const URL_ = "https://d-0123456789abcdef0123.lumen-demos-djs.pages.dev/harborlineplumbingdrain/";
function fake({ fields = [{ id: "fld1", name: "Demo Link" }, { id: "fld2", name: "Draft Link" }], listStatus = 200, readBack = true, tasks = [], tasksStatus = 200, refuseClose = [] } = {}) {
  const calls = [];
  let written = null;
  const call = async (method, path, body) => {
    calls.push([method, path, body ?? null]);
    if (path.endsWith("/tasks")) { if (tasksStatus !== 200) throw Object.assign(new Error("refused"), { status: tasksStatus }); return { tasks }; }
    if (path.endsWith("/completed")) { if (refuseClose.some((t) => path.includes(`/tasks/${t}/`))) throw Object.assign(new Error("refused"), { status: 422 }); return {}; }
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
  assert.deepEqual(f.calls.map((c) => `${c[0]} ${c[1]}`), [`DELETE /contacts/${ID}/tags`, `PUT /contacts/${ID}`, `GET /contacts/${ID}`, `GET /contacts/${ID}/tasks`, `POST /contacts/${ID}/notes`, `POST /contacts/${ID}/tags`]);
  assert.deepEqual(f.calls[1][2], { customFields: [{ id: "kBynHR5gfPXmOKUb4GvX", field_value: URL_ }] });
  assert.equal(DRAFT_LINK_FIELD_ID, "kBynHR5gfPXmOKUb4GvX");
});
const BY_NAME = { fieldId: "" }; // no id in the config: look the field up by its name
test("draft: tags off, link written and read back, note, then the tag", async () => {
  const f = fake();
  await signal("draft", [ID, URL_, "Hours on the site (from his form): Mon to Fri: 7 AM to 6 PM"], f.call, BY_NAME);
  assert.deepEqual(f.calls.map((c) => `${c[0]} ${c[1]}`), [`DELETE /contacts/${ID}/tags`, "GET /locations/bPeNoF2IkR5JPolb6ofW/customFields?model=contact", `PUT /contacts/${ID}`, `GET /contacts/${ID}`, `GET /contacts/${ID}/tasks`, `POST /contacts/${ID}/notes`, `POST /contacts/${ID}/tags`]);
  assert.deepEqual(f.calls[0][2], { tags: ["draft-ready", "site-failed", "build-client", "go-live"] });
  assert.deepEqual(f.calls[2][2], { customFields: [{ id: "fld2", field_value: URL_ }] });
  assert.equal(f.calls[5][2].body, `Client site draft: ${URL_}\nHours on the site (from his form): Mon to Fri: 7 AM to 6 PM`);
  assert.deepEqual(f.calls[6][2], { tags: ["draft-ready"] });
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
test("live and failed: note before the tags, tag taken off then put on", async () => {
  const a = fake();
  await signal("live", [ID, "https://lumen-harborlineplumbingdrain.pages.dev/", ""], a.call);
  assert.equal(a.calls[0][1], `/contacts/${ID}/tasks`);
  assert.equal(a.calls[1][2].body, `Client site is live: https://lumen-harborlineplumbingdrain.pages.dev/\n${BY_HAND}`);
  assert.deepEqual(a.calls.slice(2).map((c) => [c[0], c[2].tags]), [["DELETE", ["site-live", "go-live", "site-failed"]], ["POST", ["site-live"]]]);
  const b = fake();
  await signal("failed", [ID, "the 390px check failed (run link)"], b.call);
  assert.equal(b.calls[0][2].body, "Client site build failed: the 390px check failed (run link)");
  assert.deepEqual(b.calls.slice(1).map((c) => [c[0], c[2].tags]), [["DELETE", ["site-failed", "build-client", "go-live"]], ["POST", ["site-failed"]]]);
});
// Tint Pros, 23 Nov 2026: his build passed but both "Client site failed" tasks and the old "Draft ready" task stayed open
const LIVE_URL = "https://lumen-tintpros.pages.dev/";
const PASSES = [["draft", [ID, URL_, "n"], "draft-ready", `Client site draft: ${URL_}\nn`], ["live", [ID, LIVE_URL, ""], "site-live", `Client site is live: ${LIVE_URL}\n${BY_HAND}`]];
const TASKS = [
  { id: "taskFail0001", title: "Client site failed: Tint Pros", completed: false, contactId: ID },
  { id: "taskFail0002", title: "Client site failed: Tint Pros", completed: false, contactId: ID },
  { id: "taskDraft001", title: "Draft ready: Tint Pros", completed: false, contactId: ID },
  { id: "taskDraft002", title: "Draft ready: Tint Pros", completed: true, contactId: ID },
  { id: "taskOther001", title: "Call Tint Pros back about his logo", completed: false, contactId: ID },
  { id: "taskElse0001", title: "Draft ready: Someone Else", completed: false, contactId: "someoneElse1234" },
];
const closes = (f) => f.calls.filter((c) => c[1].endsWith("/completed"));
const closing = (ids) => ids.map((t) => ["PUT", `/contacts/${ID}/tasks/${t}/completed`, { completed: true }]);
const noteOf = (f) => f.calls.find((c) => c[1].endsWith("/notes"))[2].body;
test("a passing draft or go-live closes his old failed and draft-ready tasks on that contact and nothing else", async () => {
  for (const [cmd, args, tag, noteText] of PASSES) {
    const f = fake({ tasks: TASKS });
    await signal(cmd, args, f.call);
    assert.deepEqual(closes(f), closing(["taskFail0001", "taskFail0002", "taskDraft001"]), cmd);
    const order = f.calls.map((c) => `${c[0]} ${c[1]}`);
    assert.ok(order.indexOf(`PUT /contacts/${ID}/tasks/taskDraft001/completed`) < order.indexOf(`POST /contacts/${ID}/tags`), cmd);
    assert.deepEqual(f.calls.at(-1), ["POST", `/contacts/${ID}/tags`, { tags: [tag] }], cmd);
    assert.equal(f.calls.some((c) => c[1].includes("/tasks") && (c[0] === "DELETE" || !c[1].startsWith(`/contacts/${ID}/tasks`))), false, cmd);
    assert.equal(noteOf(f), noteText, cmd);
  }
});
test("a task with any other title stays open", async () => {
  const titles = ["Draft ready", "client site failed: Tint Pros", "DRAFT READY: Tint Pros", "Follow up: Client site failed: Tint Pros", "Draft review: Tint Pros", "Site failed: Tint Pros", ""];
  const tasks = [...titles.map((title, i) => ({ id: `taskOther00${i}`, title, completed: false, contactId: ID })), { id: "taskDraft001", title: "Draft ready: Tint Pros", completed: false, contactId: ID }];
  for (const [cmd, args] of PASSES) {
    const f = fake({ tasks });
    await signal(cmd, args, f.call);
    assert.deepEqual(closes(f), closing(["taskDraft001"]), cmd);
  }
});
test("a failure to read or close his tasks still ends with the tag and says so in the note", async () => {
  for (const [cmd, args, tag, noteText] of PASSES) {
    const f = fake({ tasks: TASKS, tasksStatus: 401 });
    await signal(cmd, args, f.call);
    assert.deepEqual(f.calls.at(-1), ["POST", `/contacts/${ID}/tags`, { tags: [tag] }], cmd);
    assert.deepEqual(closes(f), [], cmd);
    assert.equal(noteOf(f), `${noteText}\nOld "Client site failed" and "Draft ready" tasks were not closed: GoHighLevel would not list this contact's tasks (401). Close them by hand.`, cmd);
    const g = fake({ tasks: TASKS, refuseClose: ["taskFail0001"] });
    await signal(cmd, args, g.call);
    assert.deepEqual(closes(g), closing(["taskFail0001", "taskFail0002", "taskDraft001"]), cmd);
    assert.deepEqual(g.calls.at(-1), ["POST", `/contacts/${ID}/tags`, { tags: [tag] }], cmd);
    assert.equal(noteOf(g), `${noteText}\n1 of 3 old "Client site failed" or "Draft ready" tasks were not closed (GoHighLevel answered 422). Close them by hand.`, cmd);
  }
  const down = fake();
  const call = async (method, path, body) => { if (path.endsWith("/tasks")) { down.calls.push([method, path, null]); throw new Error("GoHighLevel did not answer within 30 seconds"); } return down.call(method, path, body); };
  await signal("draft", [ID, URL_, "n"], call);
  assert.deepEqual(down.calls.at(-1), ["POST", `/contacts/${ID}/tags`, { tags: ["draft-ready"] }]);
  assert.match(noteOf(down), /would not list this contact's tasks \(no answer\)\. Close them by hand\.$/);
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
