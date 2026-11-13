import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { savedFor } from "../scripts/client-saved.mjs";
import { ensureProject } from "../scripts/pages-project.mjs";

const ID = "abcDEF1234567890wxyz", DRAFT_ID = "0123456789abcdef0123", SLUG = "harborlineplumbingdrain";
const LINK = `https://d-${DRAFT_ID}.lumen-demos-djs.pages.dev/${SLUG}/`;
function record({ contact = ID, draft = DRAFT_ID, site = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clients-"));
  fs.mkdirSync(path.join(dir, SLUG, "site"), { recursive: true });
  if (site) fs.writeFileSync(path.join(dir, SLUG, "site", "index.html"), "<title>x</title>");
  fs.writeFileSync(path.join(dir, SLUG, ".contact"), contact + "\n");
  fs.writeFileSync(path.join(dir, SLUG, ".draft"), draft + "\n");
  return dir;
}

test("the saved folder is found for the draft he looked at", () => {
  const dir = record();
  assert.deepEqual(savedFor(dir, ID, LINK), { slug: SLUG, draftId: DRAFT_ID, dir: path.join(dir, SLUG) });
});
test("a newer draft, another contact, a missing folder or a foreign link each stop with their own sentence", () => {
  assert.throws(() => savedFor(record({ draft: "ffffffffffffffffffff" }), ID, LINK), /the saved draft is not the one in Draft Link; wait for the new Draft ready alert and add tag go-live again/);
  assert.throws(() => savedFor(record({ contact: "someoneElse123456789" }), ID, LINK), /belongs to another contact; nothing was deployed/);
  assert.throws(() => savedFor(record({ site: false }), ID, LINK), /no saved draft for harborlineplumbingdrain/);
  assert.throws(() => savedFor(record(), ID, "https://demo.lumennyc.studio/harborlineplumbingdrain/"), /not a link this bot made/);
  assert.throws(() => savedFor(record(), ID, LINK.replace(SLUG, "../etc")), /not a link this bot made/);
});

const api = (get, post) => { const calls = []; return { calls, fn: async (m, p, b) => { calls.push([m, p, b ?? null]); return m === "GET" ? get : post; } }; };
test("a missing project is made and marked, and Cloudflare's own address is returned", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-"));
  const a = api({ status: 404, json: {} }, { status: 200, json: { result: { subdomain: "lumen-harborlineplumbingdrain-9k2.pages.dev" } } });
  assert.deepEqual(await ensureProject("lumen-harborlineplumbingdrain", dir, a.fn), { subdomain: "lumen-harborlineplumbingdrain-9k2.pages.dev", created: true });
  assert.deepEqual(a.calls[1], ["POST", "/pages/projects", { name: "lumen-harborlineplumbingdrain", production_branch: "main" }]);
  assert.equal(fs.readFileSync(path.join(dir, ".project"), "utf8").trim(), "lumen-harborlineplumbingdrain");
  const again = api({ status: 200, json: { result: { subdomain: "lumen-harborlineplumbingdrain-9k2.pages.dev" } } }, null);
  assert.deepEqual(await ensureProject("lumen-harborlineplumbingdrain", dir, again.fn), { subdomain: "lumen-harborlineplumbingdrain-9k2.pages.dev", created: false });
  assert.equal(again.calls.length, 1);
});
test("a create answered with any 2xx counts as made, and is marked", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-"));
  const a = api({ status: 404, json: {} }, { status: 201, json: { result: { subdomain: "lumen-harborlineplumbingdrain.pages.dev" } } });
  assert.deepEqual(await ensureProject("lumen-harborlineplumbingdrain", dir, a.fn), { subdomain: "lumen-harborlineplumbingdrain.pages.dev", created: true });
  assert.equal(fs.readFileSync(path.join(dir, ".project"), "utf8").trim(), "lumen-harborlineplumbingdrain");
  await assert.rejects(ensureProject("lumen-x", dir, api({ status: 404, json: {} }, { status: 300, json: {} }).fn), /Cloudflare answered 300/);
});
test("a project the bot did not make is never deployed onto, and a refused create says what to do", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-"));
  const existing = api({ status: 200, json: { result: { subdomain: "lumen-lgdepotappliances.pages.dev" } } }, null);
  await assert.rejects(ensureProject("lumen-lgdepotappliances", dir, existing.fn), /already exists and this bot did not make it, so nothing was deployed/);
  assert.equal(existing.calls.length, 1);
  const refused = api({ status: 404, json: {} }, { status: 403, json: {} });
  await assert.rejects(ensureProject("lumen-x", dir, refused.fn), /could not make the Pages project lumen-x \(Cloudflare answered 403\)\. Make the project by hand, or give the key Pages Edit\./);
  assert.equal(fs.existsSync(path.join(dir, ".project")), false);
  await assert.rejects(ensureProject("lumen-x", dir, api({ status: 500, json: {} }, null).fn), /Cloudflare answered 500/);
});
test("an answer with no pages.dev address stops the run, and a project the bot just made keeps its marker", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-"));
  const odd = api({ status: 404, json: {} }, { status: 200, json: { result: { subdomain: "evil.example.com\nLIVE_ORIGIN=x" } } });
  await assert.rejects(ensureProject("lumen-harborlineplumbingdrain", dir, odd.fn), /no pages\.dev address, so nothing was deployed/);
  assert.equal(fs.readFileSync(path.join(dir, ".project"), "utf8").trim(), "lumen-harborlineplumbingdrain");
  await assert.rejects(ensureProject("../x", dir, api({ status: 404, json: {} }, null).fn), /not a plain project name/);
});
