import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { planDownloads } from "../scripts/client-photos.mjs";
import { CLIENT_SCHEMA } from "../scripts/client-schema.mjs";
import { ROOT, makeFixture, runNode, clientAnswer } from "./helpers/fixture.mjs";

const S = (n) => path.join(ROOT, "scripts", n);

test("only GoHighLevel file hosts are fetched, and only its API host gets the key", () => {
  const p = planDownloads(["https://services.leadconnectorhq.com/documents/download/abc", "https://storage.googleapis.com/msgsndr/x/y.jpg", "https://evil.example/a.jpg", "http://services.leadconnectorhq.com/x", "not a url"]);
  assert.deepEqual(p.fetch, [{ url: "https://services.leadconnectorhq.com/documents/download/abc", auth: true }, { url: "https://storage.googleapis.com/msgsndr/x/y.jpg", auth: false }]);
  assert.equal(p.refused.length, 3);
});

test("client photos: no uploads is not a failure", () => {
  const dir = path.join(ROOT, "work/test-photos");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "form.json"), JSON.stringify({ photos: [] }));
  const r = runNode(S("client-photos.mjs"), [path.join(dir, "form.json"), path.join(dir, "out")]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /client photos: none sent/);
});

test("client photos: a link to another host fails in one sentence, with no query string", () => {
  const dir = path.join(ROOT, "work/test-photos");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "form.json"), JSON.stringify({ photos: ["https://evil.example/a.jpg?token=hush", "https://other.example/b.jpg"] }));
  const r = runNode(S("client-photos.mjs"), [path.join(dir, "form.json"), path.join(dir, "out")], { env: { GHL_TOKEN: "not-a-real-key" } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^FAIL: 2 of his 2 uploaded photos could not be downloaded \(host not allowed: evil\.example\)$/m);
  assert.doesNotMatch(r.stdout + r.stderr, /hush|not-a-real-key/);
});

test("client photos: the key goes only to GoHighLevel, only after a refusal, and each photo keeps its place", () => {
  const dir = path.join(ROOT, "work/test-photos");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const log = path.join(dir, "fetch-log.json");
  fs.writeFileSync(path.join(dir, "form.json"), JSON.stringify({ photos: [
    "https://services.leadconnectorhq.com/documents/download/ok?sig=hush",
    "https://storage.googleapis.com/msgsndr/two.jpg",
    "https://services.leadconnectorhq.com/documents/download/gone"] }));
  const r = runNode(S("client-photos.mjs"), [path.join(dir, "form.json"), path.join(dir, "out")],
    { env: { GHL_TOKEN: "not-a-real-key", FAKE_FETCH_LOG: log, NODE_OPTIONS: `--import=${path.join(ROOT, "test/fixtures/fake-fetch.mjs")}` } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^FAIL: 1 of his 3 uploaded photos could not be downloaded \(GoHighLevel answered 404\)$/m);
  assert.doesNotMatch(r.stdout + r.stderr, /hush|not-a-real-key/);
  assert.equal(fs.readFileSync(path.join(dir, "out/photo-1.jpg"), "utf8"), "JPEG BYTES /msgsndr/ok.jpg");
  assert.equal(fs.readFileSync(path.join(dir, "out/photo-2.jpg"), "utf8"), "JPEG BYTES /msgsndr/two.jpg");
  assert.ok(!fs.existsSync(path.join(dir, "out/photo-3.jpg")));
  const sent = JSON.parse(fs.readFileSync(log, "utf8"));
  assert.deepEqual(sent.map((x) => [x.host, Boolean(x.authorization)]), [
    ["services.leadconnectorhq.com", false], ["services.leadconnectorhq.com", true], ["storage.googleapis.com", false],
    ["storage.googleapis.com", false],
    ["services.leadconnectorhq.com", false]]); // a 404 is not asked again with the key
  const keyed = sent.filter((x) => x.authorization);
  assert.ok(keyed.every((x) => x.authorization === "Bearer not-a-real-key" && x.version === "2021-07-28"));
  assert.ok(sent.every((x) => x.ua.startsWith("Mozilla/5.0")));
});

test("client prep puts his photos first, tells Claude so, and carries his answers", async () => {
  const dir = path.join(ROOT, "work/test-inputs");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir, { client: true });
  // an upload that is not a picture, and a copy of a Google photo
  fs.writeFileSync(path.join(dir, "work/client-photos/photo-4.jpg"), "%PDF-1.4 not a picture");
  fs.copyFileSync(path.join(dir, "work/photos/photo-2.jpg"), path.join(dir, "work/client-photos/photo-5.jpg"));
  const r = runNode(S("prep.mjs"), [], { cwd: dir, env: { CLIENT_MODE: "1" } });
  assert.equal(r.status, 0, r.stderr);
  const fast = path.join(dir, "work/fast");
  const own = JSON.parse(fs.readFileSync(path.join(fast, "own.json"), "utf8"));
  assert.equal(own.sent, 5);
  assert.equal(own.kept, 4); // three drawings and the copy, which wins its place as his own
  assert.equal(JSON.parse(fs.readFileSync(path.join(fast, "photos.json"), "utf8")).length, 11);
  const brief = fs.readFileSync(path.join(fast, "brief.txt"), "utf8");
  assert.match(brief, /Photos 1 to 4 are the owner's own uploads from his form\. The rest are from Google\./);
  assert.match(brief, /<owner_form>[\s\S]*Hours, days and areas: Mon-Fri 7-6[\s\S]*Anything else for the site: 15 years in business, licensed and insured[\s\S]*<\/owner_form>/);
  assert.doesNotMatch(brief, /Harborline-Plumbing\.example/i);
  assert.match(fs.readFileSync(path.join(fast, "prep-flags.json"), "utf8"), /1 of his 5 uploaded files could not be used/);
  assert.ok(fs.existsSync(path.join(fast, "form.json")));
});

test("client prep stops without his form", async () => {
  const dir = path.join(ROOT, "work/test-inputs-noform");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir, { client: true });
  fs.rmSync(path.join(dir, "work/form.json"));
  const r = runNode(S("prep.mjs"), [], { cwd: dir, env: { CLIENT_MODE: "1" } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FAIL: no work\/form\.json/);
});

test("client ask sends the client shape and prompt, and saves the answer", async () => {
  const dir = path.join(ROOT, "work/test-inputs");
  const log = path.join(dir, "claude-log.json"), ans = path.join(dir, "claude-answer.json");
  fs.writeFileSync(ans, JSON.stringify(clientAnswer()));
  const r = runNode(S("ask.mjs"), [], { cwd: dir, env: { CLIENT_MODE: "1", CLAUDE_BIN: path.join(ROOT, "test/fixtures/fake-claude.mjs"), FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_ANSWER: ans } });
  assert.equal(r.status, 0, r.stderr);
  const sent = JSON.parse(fs.readFileSync(log, "utf8"));
  assert.deepEqual(JSON.parse(sent.argv[sent.argv.indexOf("--json-schema") + 1]), CLIENT_SCHEMA);
  assert.match(sent.stdin, /This build is for a paying client/);
  assert.match(sent.stdin, /owner_form/);
  assert.ok(sent.argv.includes("--tools") && sent.argv[sent.argv.indexOf("--tools") + 1] === "");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "work/fast/answer.json"), "utf8")).client, clientAnswer().client);
});
