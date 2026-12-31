// A demo whose logo falls back to the name in plain type because Cloudflare would not draw it alerts Baraa, once an
// outage (Baraa, 2026-12-05). The chats on client sites answer from the same free allowance, so the last of it is theirs:
// aiart.mjs stops drawing before it (budget.mjs, 2026-12-31).
// These tests run aiart.mjs against a stand-in for Cloudflare (test/fixtures/fake-cf.mjs),
// ghl.mjs plainlogo against the stand-in for GoHighLevel, and the alert times of alerts.mjs. The ship step that joins
// them is walked in stop-reply.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { ROOT, PROFILE, makeFixture, demoBuild, runNode } from "./helpers/fixture.mjs";
import { logoText } from "../scripts/logo-text.mjs";
import * as alerts from "../scripts/alerts.mjs";

const WORK = path.join(ROOT, "work/test-logo-plain");
const preload = (f) => `--import=${pathToFileURL(path.join(ROOT, "test/fixtures", f)).href}`;
const HOUR = 3600, NOW = () => Date.now() / 1000;
const USED_UP = "Cloudflare's free drawing for the day was used up";
const KEPT = `${USED_UP}, and the rest is kept for the chats on client sites`;
// what Cloudflare charges on this account, read off its own count for all of December 2026
const LETTERS = 172.8, READ = 20.2, PICTURE = 104.2, TRY = LETTERS + READ;

// the fixture's fast folder, built once, with its logo photo taken away so aiart.mjs wants a drawn logo
let base;
async function fastBase() {
  if (base) return base;
  const dir = path.join(WORK, "fixture");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir);
  demoBuild(ROOT, dir);
  const fast = path.join(dir, "work/fast");
  const a = JSON.parse(fs.readFileSync(path.join(fast, "answer.json"), "utf8"));
  base = { fast, answer: { ...a, logo_photo: 0 }, own: a.logo_photo };
  return base;
}

// aiart.mjs on a fresh copy of the fast folder, as the ship job runs it: ai/ empty, the library and the demos copy beside.
// used is Cloudflare's count of the whole account, as the step before hands it over ("" when it could not be read), own
// the rows earlier builds saved, dryRun a test build, noHero a hero with no photo of its own, so one picture is wanted
async function art(mode, { allow = 0, alerted, saved = false, ownLogo = false, used = "0", own, dryRun = false, noHero = false } = {}) {
  const b = await fastBase();
  const run = path.join(WORK, "run");
  fs.rmSync(run, { recursive: true, force: true });
  fs.cpSync(b.fast, path.join(run, "fast"), { recursive: true });
  const answer = structuredClone(ownLogo ? { ...b.answer, logo_photo: b.own } : b.answer);
  if (noHero) Object.assign(answer.hero, { photo: 0, alt: "", scene: "Copper water lines along a clean basement wall" });
  fs.writeFileSync(path.join(run, "fast/answer.json"), JSON.stringify(answer));
  if (!ownLogo) for (const f of ["logo.webp", "logo.json"]) fs.rmSync(path.join(run, "fast", f), { force: true });
  const lib = path.join(run, "library-store"), demos = path.join(run, "demos-site");
  fs.mkdirSync(lib, { recursive: true });
  fs.mkdirSync(demos, { recursive: true });
  if (alerted !== undefined) alerts.mark(lib, "logo_plain", alerted);
  const usage = path.join(lib, "usage.json"), sent = path.join(run, "calls.txt");
  if (own) fs.writeFileSync(usage, JSON.stringify(own) + "\n");
  if (saved) { // an earlier demo of the same business, with the logo it got then
    fs.mkdirSync(path.join(demos, "harborline/images"), { recursive: true });
    fs.writeFileSync(path.join(demos, "harborline/index.html"), `<a href="https://search.google.com/local/writereview?placeid=${encodeURIComponent(PROFILE.placeId)}">Review</a>`);
    await sharp({ create: { width: 320, height: 120, channels: 4, background: "#f2f2f2" } }).webp().toFile(path.join(demos, "harborline/images/logo.webp"));
  }
  const r = runNode(path.join(ROOT, "scripts/aiart.mjs"), [path.join(run, "fast"), lib, demos], { cwd: run, env: {
    NODE_OPTIONS: preload("fake-cf.mjs"), FAKE_CF: mode, FAKE_CF_ALLOW: String(allow), FAKE_CF_NAME: logoText(PROFILE.title, b.answer.logo_text),
    CF_AI_TOKEN: "not-a-real-token", CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    FAKE_CF_LOG: sent, AI_USED: String(used), DRY_RUN: String(dryRun),
    HF_TOKEN: undefined, MODAL_LOGO_URL: undefined, MODAL_LOGO_TOKEN: undefined, AIART_FORCE_MODAL: undefined } });
  const log = r.stdout + r.stderr;
  assert.equal(r.status, 0, log);
  const ai = (f) => path.join(run, "fast/ai", f);
  return { log, plain: fs.existsSync(ai("logo-plain.txt")) ? fs.readFileSync(ai("logo-plain.txt"), "utf8") : null,
    logo: fs.existsSync(ai("logo.webp")), mark: fs.existsSync(ai("mark.webp")), alerted: alerts.load(lib).logo_plain,
    calls: fs.existsSync(sent) ? fs.readFileSync(sent, "utf8").trim().split("\n") : [], hero: fs.existsSync(ai("hero.webp")),
    usage: fs.existsSync(usage) ? JSON.parse(fs.readFileSync(usage, "utf8")) : [] };
}

test("a used-up pool: the name in plain type, and a file that says why for the ship step", async () => {
  const r = await art("used");
  assert.deepEqual([r.logo, r.mark], [false, false], r.log);
  assert.equal(r.plain.split("\n")[0], USED_UP, r.log);
  assert.match(r.plain.split("\n")[1], /^429 .*daily free allocation/);
  assert.match(r.log, /ai logo: the name in plain type, Cloudflare's free drawing for the day was used up/);
});

test("a key Cloudflare refuses: plain type, and the file gives its code", async () => {
  const r = await art("refused");
  assert.equal(r.plain.split("\n")[0], "Cloudflare refused the drawing (401)", r.log);
});

test("a pool that runs out between tries still says it was used up, not that there was no key", async () => {
  const r = await art("runs-out", { allow: 2 }); // one logo drawn and read wrong, then the pool is gone
  assert.match(r.log, /no logo spelt/);
  assert.equal(r.plain.split("\n")[0], USED_UP, r.log);
});

// 30 Dec 2026: test builds had taken most of the allowance, none of them counted, and for hours no client's chat could
// answer more than its fixed replies
test("only the chats' share is left: the demo asks Cloudflare for nothing, gets the name in type, and the file says why", async () => {
  const r = await art("draws", { used: 9000 - TRY + 1 });
  assert.deepEqual([r.calls, r.logo, r.mark], [[], false, false], r.log);
  assert.equal(r.plain.split("\n")[0], KEPT, r.log);
  assert.match(r.log, /ai logo: the name in plain type, /);
});

test("room for one more try than the chats' share: that one is drawn", async () => {
  const r = await art("draws", { used: 9000 - TRY });
  assert.deepEqual([r.calls, r.logo, r.plain], [["letters", "read"], true, null], r.log);
});

test("the chats' share is reached between two tries: the logo stops there, not when Cloudflare refuses", async () => {
  const r = await art("misspells", { used: 9000 - 2 * TRY });
  assert.deepEqual(r.calls, ["letters", "read", "letters", "read"], r.log);
  assert.equal(r.plain.split("\n")[0], KEPT, r.log);
});

test("the logo picture without letters, drawn after six wrong spellings, stops at the same line", async () => {
  const r = await art("misspells", { used: 9000 - 7 * TRY });
  assert.equal(r.calls.length, 14, r.log);
  assert.equal(r.plain.split("\n")[0], KEPT, r.log);
});

test("a test build stops 3,500 before a real one, so tests never take the logos of real demos", async () => {
  const real = await art("draws", { used: 5500 - TRY + 1 }), dry = await art("draws", { used: 5500 - TRY + 1, dryRun: true });
  assert.deepEqual([real.logo, real.calls.length], [true, 2], real.log);
  assert.deepEqual([dry.logo, dry.calls.length], [false, 0], dry.log);
  assert.match(dry.plain.split("\n")[0], /real demos/);
  const early = await art("draws", { used: 5500 - TRY, dryRun: true });
  assert.equal(early.logo, true, early.log);
});

test("pictures stop there too, so a demo's pictures never take the logo of a later one", async () => {
  const last = Math.floor(5500 - PICTURE); // the count comes in whole neurons
  const room = await art("draws", { ownLogo: true, noHero: true, used: last });
  assert.deepEqual([room.calls, room.hero], [["picture"], true], room.log);
  const short = await art("draws", { ownLogo: true, noHero: true, used: last + 1 });
  assert.deepEqual([short.calls, short.hero], [[], false], short.log);
  assert.match(short.log, /1 pictures kept off Cloudflare/);
});

test("Cloudflare's count could not be read: the builds' own count decides", async () => {
  const full = await art("draws", { used: "", own: [[Math.round(NOW() - HOUR), 8900]] });
  assert.deepEqual([full.calls, full.logo], [[], false], full.log);
  assert.match(full.log, /ai budget: 8900 of 10000 .*count could not be read/);
  const room = await art("draws", { used: "", own: [[Math.round(NOW() - HOUR), 500]] });
  assert.equal(room.logo, true, room.log);
});

test("a build saves what its drawings really cost, for the next one", async () => {
  const r = await art("draws", { noHero: true });
  assert.deepEqual(r.calls.sort(), ["letters", "picture", "read"], r.log);
  assert.ok(Math.abs(r.usage.at(-1)[1] - (LETTERS + READ + PICTURE)) < 1, JSON.stringify(r.usage));
});

test("a logo it could not spell, with Cloudflare answering every call, is no outage: plain type and no file", async () => {
  const r = await art("misspells");
  assert.deepEqual([r.logo, r.mark, r.plain], [false, false, null], r.log);
  assert.match(r.log, /ai logo: none, no logo picture without letters/);
});

test("a drawn logo ends the outage: no file, and the time of the last alert is cleared", async () => {
  const r = await art("draws", { alerted: NOW() - HOUR });
  assert.deepEqual([r.logo, r.plain, r.alerted], [true, null, undefined], r.log);
  assert.match(r.log, /drawn again, so the next plain logo alerts Baraa/);
});

test("a logo kept from an earlier demo, or the business's own logo photo, draws nothing and alerts nothing", async () => {
  const kept = await art("used", { saved: true, alerted: NOW() - HOUR });
  assert.deepEqual([kept.logo, kept.plain], [true, null], kept.log);
  assert.ok(kept.alerted > 0, "a kept logo says nothing about Cloudflare, so the outage goes on");
  const own = await art("used", { ownLogo: true });
  assert.equal(own.plain, null, own.log);
});

test("alert times: due until one goes out, quiet for a day, due again after it or once cleared", () => {
  const dir = path.join(WORK, "alerts");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const t = 1_800_000_000;
  assert.equal(alerts.due(dir, "logo_plain", t), true);
  alerts.mark(dir, "logo_plain", t);
  assert.equal(alerts.due(dir, "logo_plain", t + 23 * HOUR), false);
  assert.equal(alerts.due(dir, "logo_plain", t + 24 * HOUR + 1), true);
  assert.deepEqual([alerts.clear(dir, "logo_plain"), alerts.clear(dir, "logo_plain")], [true, false]);
  assert.equal(alerts.due(dir, "logo_plain", t + 60), true);
  alerts.mark(dir, "logo_plain", t + 2 * HOUR); // a clock two hours ahead
  assert.equal(alerts.due(dir, "logo_plain", t), true, "a time from the future never silences the alert");
  fs.writeFileSync(path.join(dir, "alerts.json"), "not json");
  assert.equal(alerts.due(dir, "logo_plain", t), true);
});

test("the alerts command line: due exits 0, mark records it, then due exits 1", () => {
  const dir = path.join(WORK, "alerts-cli");
  fs.rmSync(dir, { recursive: true, force: true });
  const cli = (...a) => runNode(path.join(ROOT, "scripts/alerts.mjs"), a).status;
  assert.equal(cli("due", dir, "logo_plain"), 0);
  assert.equal(cli("mark", dir, "logo_plain"), 0);
  assert.equal(cli("due", dir, "logo_plain"), 1);
  assert.equal(cli("due", dir, "../logo"), 2);
});

// ghl.mjs plainlogo against the stand-in for GoHighLevel
function plainlogo(tags) {
  const file = path.join(WORK, "contact.json");
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ id: "abcDEF1234567890wxyz", tags, customFields: [], notes: [], calls: [], refuse: {} }));
  const r = runNode(path.join(ROOT, "scripts/ghl.mjs"), ["plainlogo", "abcDEF1234567890wxyz", USED_UP],
    { env: { NODE_OPTIONS: preload("fake-ghl.mjs"), FAKE_GHL: file, GHL_TOKEN: "not-a-real-key" } });
  return { ...r, ...JSON.parse(fs.readFileSync(file, "utf8")) };
}

test("plainlogo: a note with the reason, then tag logo-plain, taken off first so adding it is always new", () => {
  const r = plainlogo(["demo-ready", "logo-plain"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls, ["GET /contacts/ID", "DELETE /contacts/ID/tags", "POST /contacts/ID/notes", "POST /contacts/ID/tags"]);
  assert.deepEqual(r.notes, [`Demo logo is the name in plain type: ${USED_UP}.`]);
  assert.ok(r.tags.includes("logo-plain"));
});

test("plainlogo: a contact who said stop gets no note and no tag, and the step hears it was not sent", () => {
  const r = plainlogo(["demo-ready", "stop-reply"]);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.deepEqual([r.calls, r.notes, r.tags], [["GET /contacts/ID"], [], ["demo-ready", "stop-reply"]]);
});
