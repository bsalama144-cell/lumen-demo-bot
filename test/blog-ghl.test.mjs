// The two GoHighLevel signals of the weekly blog: "the post is live" (fields, then tag blog-posted) and "it failed"
// (a note, then tag blog-failed). The rule above all others: a client never gets a second text for one post.
import test from "node:test";
import assert from "node:assert/strict";
import { hasBlogTag, blocked, signalPosted, signalFailed } from "../blog/ghl-blog.mjs";
import { TAGS, FIELD_IDS } from "../blog/config.mjs";

const ID = "abcDEF1234567890wxyz";
const IDS = { title: "fldTitle00001", link: "fldLink000001", facebook: "fldFacebook01", instagram: "fldInstagram1" };
const LINK = "https://tintprosukiah.com/blog/signs-your-window-tint-is-failing/";
const POST = { title: "Signs your window tint is failing", link: LINK, facebook: "Not sure if your tint is on its way out? We wrote up the signs to look for.", instagram: "Is your tint done? Read the signs at tintprosukiah.com #WindowTint #Ukiah #CarTint" };
const OK = { phone: "+17075550134", email: "owner@example.com" };

// A stand-in for the GoHighLevel call. contact: { phone, email, dnd, dndSettings, tags, fields: { id: value } }.
// refuse: { "POST /contacts/ID/tags": [500, 500] } answers those statuses to the first calls of that kind.
// alter(id, value): what GoHighLevel stores in place of a written field value.
function fake({ contact = OK, refuse = {}, alter = null } = {}) {
  const calls = [];
  const fields = new Map(Object.entries(contact.fields || {}));
  const tags = new Set(contact.tags || []);
  const call = async (method, path, body) => {
    calls.push([method, path, body ?? null]);
    const left = refuse[`${method} ${path}`];
    if (left && left.length) throw Object.assign(new Error("refused"), { status: left.shift() });
    if (method === "PUT" && path === `/contacts/${ID}`) { for (const f of body.customFields) fields.set(f.id, alter ? alter(f.id, f.field_value) : f.field_value); return {}; }
    if (method === "GET" && path === `/contacts/${ID}`) return { contact: { id: ID, phone: contact.phone, email: contact.email, dnd: contact.dnd, dndSettings: contact.dndSettings, tags: [...tags], customFields: [...fields].map(([id, value]) => ({ id, value })) } };
    if (path === `/contacts/${ID}/tags`) { for (const t of body.tags) { if (method === "DELETE") tags.delete(t); else tags.add(t); } return {}; }
    return {};
  };
  return { calls, call, fields, tags, order: () => calls.map((c) => `${c[0]} ${c[1]}`) };
}
const noWait = async () => {};
const send = (f, post = POST, ids = IDS) => signalPosted(ID, post, f.call, ids, noWait);

test("the weekly tag is read whatever its letter case", () => {
  assert.equal(hasBlogTag({ tags: ["site-live", "Blog-Weekly"] }), true);
  assert.equal(hasBlogTag({ tags: ["blog-posted", "blog-failed"] }), false);
  assert.equal(hasBlogTag({}), false);
  assert.equal(hasBlogTag(null), false);
});

test("a contact with a cell, an email and no block is not blocked", () => {
  assert.equal(blocked(OK), null);
  assert.equal(blocked({ ...OK, dnd: false, dndSettings: { SMS: { status: "inactive" }, Email: { status: "inactive" }, Call: { status: "active" } } }), null, "a block on calls alone does not stop a text or an email");
  assert.equal(blocked({ ...OK, tags: ["stop-reply"] }), null, "the tag stop-reply is not GoHighLevel's block");
});

test("no cell, no email, and GoHighLevel's own block on him, his texts or his email each give a sentence", () => {
  for (const c of [
    { email: OK.email }, { ...OK, phone: "  " },
    { phone: OK.phone }, { ...OK, email: "" },
    { ...OK, dnd: true },
    { ...OK, dndSettings: { SMS: { status: "active" } } },
    { ...OK, dndSettings: { sms: { status: "Active" } } },
    { ...OK, dndSettings: { Email: { status: "active" } } },
    { ...OK, dndSettings: { EMAIL: { status: "permanent" } } },
    { ...OK, dndSettings: { SMS: { status: "permanent" } } },
    { ...OK, dndSettings: { SMS: { status: "something new" } } },
    null,
  ]) {
    const why = blocked(c);
    assert.equal(typeof why, "string", JSON.stringify(c));
    assert.ok(why.length > 10 && !/[\u2013\u2014]/.test(why));
  }
  assert.match(blocked({ email: OK.email }), /cell/);
  assert.match(blocked({ phone: OK.phone }), /email/);
  assert.match(blocked({ ...OK, dndSettings: { SMS: { status: "active" } } }), /text/);
});

test("sent: the fields first, the link last, then the tag, then the note", async () => {
  const f = fake({ contact: { ...OK, tags: ["blog-weekly", "blog-failed", "site-live"] } });
  assert.equal(await send(f), "sent");
  assert.deepEqual(f.order(), [
    `GET /contacts/${ID}`,
    `DELETE /contacts/${ID}/tags`,
    `PUT /contacts/${ID}`, `GET /contacts/${ID}`,
    `PUT /contacts/${ID}`, `GET /contacts/${ID}`,
    `POST /contacts/${ID}/tags`,
    `POST /contacts/${ID}/notes`,
  ]);
  assert.deepEqual(f.calls[1][2], { tags: [TAGS.posted, TAGS.failed] }, "the job never takes blog-weekly off");
  assert.deepEqual(f.calls[2][2], { customFields: [{ id: IDS.title, field_value: POST.title }, { id: IDS.facebook, field_value: POST.facebook }, { id: IDS.instagram, field_value: POST.instagram }] });
  assert.deepEqual(f.calls[4][2], { customFields: [{ id: IDS.link, field_value: LINK }] });
  assert.deepEqual(f.calls[6][2], { tags: [TAGS.posted] });
  assert.deepEqual(f.calls[7][2], { body: `Blog post live: ${LINK}` });
  assert.deepEqual([...f.tags].sort(), ["blog-posted", "blog-weekly", "site-live"]);
});

test("with no ids passed, the signal writes the four fields the config names", async () => {
  const f = fake();
  assert.equal(await signalPosted(ID, POST, f.call, undefined, noWait), "sent");
  assert.deepEqual([...f.fields.keys()].sort(), Object.values(FIELD_IDS).sort());
  assert.equal(f.fields.get(FIELD_IDS.title), POST.title);
  assert.equal(f.fields.get(FIELD_IDS.link), LINK);
  assert.equal(f.fields.get(FIELD_IDS.facebook), POST.facebook);
  assert.equal(f.fields.get(FIELD_IDS.instagram), POST.instagram);
});

test("a contact whose link field already holds this link gets one read and nothing else", async () => {
  const f = fake({ contact: { ...OK, fields: { [IDS.link]: LINK } } });
  assert.equal(await send(f), "already");
  assert.deepEqual(f.order(), [`GET /contacts/${ID}`]);
});

test("a second run for the same post never tags him again", async () => {
  const f = fake();
  assert.equal(await send(f), "sent");
  const before = f.calls.length;
  assert.equal(await send(f), "already");
  assert.equal(f.calls.length, before + 1, "one read");
  assert.equal(f.calls.filter((c) => c[0] === "POST" && c[1].endsWith("/tags")).length, 1);
});

test("a contact whose texts GoHighLevel blocks gets no write and no tag, and the reason comes back", async () => {
  const f = fake({ contact: { ...OK, dndSettings: { sms: { status: "active" } } } });
  const out = await send(f);
  assert.match(out, /text/);
  assert.notEqual(out, "sent");
  assert.deepEqual(f.order(), [`GET /contacts/${ID}`]);
});

test("a contact whose card failed (tag payment-failed) is held: one read, nothing written, no tag", async () => {
  const f = fake({ contact: { ...OK, tags: ["blog-weekly", "payment-failed"] } });
  assert.equal(await send(f), "held");
  assert.deepEqual(f.order(), [`GET /contacts/${ID}`]);
  assert.equal(f.tags.has("blog-posted"), false);
  // His link field holding this post's link still means he was told before: that answer comes first.
  const told = fake({ contact: { ...OK, tags: ["PAYMENT-FAILED"], fields: { [IDS.link]: LINK } } });
  assert.equal(await send(told), "already");
  // Once the tag is off, the same post goes out.
  f.tags.delete("payment-failed");
  assert.equal(await send(f), "sent");
});

test("a contact carrying stop-reply and no block is sent", async () => {
  const f = fake({ contact: { ...OK, tags: ["stop-reply", "blog-weekly"] } });
  assert.equal(await send(f), "sent");
  assert.ok(f.tags.has("blog-posted"));
});

test("a missing email address blocks a contact unless the caller says no email is needed", () => {
  const noEmail = { phone: OK.phone };
  assert.match(blocked(noEmail), /email/);
  assert.match(blocked(noEmail, {}), /email/);
  assert.match(blocked(noEmail, { needEmail: true }), /email/);
  assert.equal(blocked(noEmail, { needEmail: false }), null);
  assert.equal(blocked({ ...OK, email: "  " }, { needEmail: false }), null);
  assert.match(blocked({ email: OK.email }, { needEmail: false }), /cell/, "a cell number is always needed");
  assert.match(blocked({ ...noEmail, dnd: true }, { needEmail: false }), /DND/);
  assert.match(blocked({ ...OK, dndSettings: { Email: { status: "active" } } }, { needEmail: false }), /email/, "an email address that is blocked still stops it");
});

test("with no email needed, a contact with no email address is sent the text only, and the answer says so", async () => {
  const f = fake({ contact: { phone: OK.phone } });
  assert.equal(await signalPosted(ID, POST, f.call, IDS, noWait, { needEmail: false }), "sent-text-only");
  assert.ok(f.tags.has("blog-posted"));
  assert.equal(f.fields.get(IDS.link), LINK);

  const g = fake({ contact: { phone: OK.phone } });
  assert.match(await send(g), /email/, "a client is never sent a text that promises an email he cannot get");
  assert.deepEqual(g.order(), [`GET /contacts/${ID}`]);

  const h = fake();
  assert.equal(await signalPosted(ID, POST, h.call, IDS, noWait, { needEmail: false }), "sent", "a contact that has an email address gets both");
});

test("a field that does not read back stops the signal: no link is written, no tag is added, and the next run starts over", async () => {
  const f = fake({ alter: (id, v) => (id === IDS.instagram ? v.slice(0, 20) : v) });
  await assert.rejects(send(f), /Blog Caption Instagram.*did not read back/);
  assert.ok(!f.fields.has(IDS.link), "the link is the mark that he was told: it is written last");
  assert.ok(!f.order().includes(`POST /contacts/${ID}/tags`));
  const again = fake();
  again.fields.set(IDS.title, POST.title);
  assert.equal(await send(again), "sent", "with no link on the contact, a later run does the whole signal");
});

test("a link that does not read back stops the signal before the tag", async () => {
  const f = fake({ alter: (id, v) => (id === IDS.link ? "" : v) });
  await assert.rejects(send(f), /Blog Post Link.*did not read back/);
  assert.ok(!f.order().includes(`POST /contacts/${ID}/tags`));
});

test("spacing that GoHighLevel changes in a caption is not a mismatch", async () => {
  const post = { ...POST, instagram: "Is your tint done?\n\nRead the signs at tintprosukiah.com  #WindowTint #Ukiah #CarTint " };
  const f = fake({ alter: (id, v) => (id === IDS.instagram ? v.replace(/\s+/g, " ").trim() : v) });
  assert.equal(await send(f, post), "sent");
});

test("a tag GoHighLevel refuses is tried again, up to three times", async () => {
  const f = fake({ refuse: { [`POST /contacts/${ID}/tags`]: [500, 502] } });
  assert.equal(await send(f), "sent");
  assert.equal(f.order().filter((c) => c === `POST /contacts/${ID}/tags`).length, 3);
  assert.ok(f.tags.has("blog-posted"));
});

test("a tag that landed although its call failed is not added a second time", async () => {
  const f = fake();
  const inner = f.call;
  let failed = false;
  const call = async (method, path, body) => {
    const out = await inner(method, path, body);
    if (method === "POST" && path === `/contacts/${ID}/tags` && !failed) { failed = true; throw new Error("GoHighLevel did not answer within 30 seconds"); }
    return out;
  };
  assert.equal(await signalPosted(ID, POST, call, IDS, noWait), "sent");
  assert.equal(f.order().filter((c) => c === `POST /contacts/${ID}/tags`).length, 1, "the tag was there on the next read, so it was not sent again");
});

test("a tag refused three times throws a sentence that says he was not told, and no later run texts him", async () => {
  const f = fake({ refuse: { [`POST /contacts/${ID}/tags`]: [500, 500, 500] } });
  await assert.rejects(send(f), (e) => {
    assert.match(e.message, /blog-posted/);
    assert.match(e.message, /not been told/);
    assert.match(e.message, /by hand/);
    assert.match(e.message, /500/);
    return true;
  });
  assert.equal(f.order().filter((c) => c === `POST /contacts/${ID}/tags`).length, 3);
  assert.equal(await send(f), "already", "when in doubt, no second text");
});

test("a note that cannot be added does not undo a signal that went out", async () => {
  const f = fake({ refuse: { [`POST /contacts/${ID}/notes`]: [500] } });
  assert.equal(await send(f), "sent");
  assert.ok(f.tags.has("blog-posted"));
});

test("the contact id, the field ids and the values are checked before any call", async () => {
  const f = fake();
  await assert.rejects(signalPosted("../x", POST, f.call, IDS, noWait), /contact id/);
  await assert.rejects(send(f, POST, { ...IDS, link: "" }), /field ids/);
  await assert.rejects(send(f, POST, { title: "", link: "", facebook: "", instagram: "" }), /field ids/);
  await assert.rejects(send(f, { ...POST, link: "http://tintprosukiah.com/blog/x/" }), /link/);
  await assert.rejects(send(f, { ...POST, link: "https://tintprosukiah.com/blog/x/ and more" }), /link/);
  await assert.rejects(send(f, { ...POST, title: " " }), /title/);
  await assert.rejects(send(f, { ...POST, facebook: undefined }), /Facebook/);
  assert.deepEqual(f.calls, []);
});

test("a read that GoHighLevel refuses throws before anything is written", async () => {
  const f = fake({ refuse: { [`GET /contacts/${ID}`]: [503] } });
  await assert.rejects(send(f));
  assert.deepEqual(f.order(), [`GET /contacts/${ID}`]);
});

test("failed: the note with the reason first, then the tag off and on", async () => {
  const f = fake({ contact: { ...OK, tags: ["blog-weekly", "blog-failed"] } });
  const out = await signalFailed(ID, "the site could not be read (503)", f.call);
  assert.equal(typeof out, "string");
  assert.deepEqual(f.order(), [`POST /contacts/${ID}/notes`, `DELETE /contacts/${ID}/tags`, `POST /contacts/${ID}/tags`]);
  assert.deepEqual(f.calls[0][2], { body: "Blog post failed: the site could not be read (503)" });
  assert.deepEqual(f.calls[1][2], { tags: [TAGS.failed] });
  assert.deepEqual(f.calls[2][2], { tags: [TAGS.failed] });
  assert.deepEqual([...f.tags].sort(), ["blog-failed", "blog-weekly"]);
});

test("a failure reason is written as one plain line", async () => {
  const f = fake();
  await signalFailed(ID, `two\nlines \u2014 and a dash ${"x".repeat(900)}`, f.call);
  const body = f.calls[0][2].body;
  assert.ok(!/[\n\r\u2013\u2014]/.test(body));
  assert.ok(body.length <= 520);
  assert.match(body, /^Blog post failed: two lines, and a dash x/);
  await assert.rejects(signalFailed("bad id", "x", f.call), /contact id/);
  await assert.rejects(signalFailed(ID, "  ", f.call), /reason/);
});
