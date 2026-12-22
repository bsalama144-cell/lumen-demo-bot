// The pictures on the "here it is:" text (Baraa, 2026-12-21: "some demo sends dont send ... ErrorCode: 11200"). Right after
// a deploy some of Cloudflare's servers still answer demo.lumennyc.studio with the site as it was, so a new picture is
// "not found" there for a while. On 21 Dec 2026 Twilio asked such a server for one of the 3 pictures and dropped the whole
// text, link included, for Dames Wash Away and MO Auto Clinic Rebuilders; EN Pro Service's pictures were left off because
// ghl.mjs met the same server. A deployment's own address (https://HASH.lumen-demos-djs.pages.dev) only ever has that one
// deployment behind it, so the texts point there.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { ROOT, SLUG, runNode } from "./helpers/fixture.mjs";

const WORK = path.join(ROOT, "work/test-pics-address");
const ID = "abcDEF1234567890wxyz";
const DEMO = `https://demo.lumennyc.studio/${SLUG}/`;
const OWN = "https://8332c9f5.lumen-demos-djs.pages.dev";
const PIC_FIELDS = ["idkKpqpiWnzK5bveyZSA", "wm5EjUEaaM5FrmueNDjS", "jIApOK4bYctO1aAoNMmw"];

// ghl.mjs ready against the stand-in for GoHighLevel. missing: how many times each picture address answers 404 first
function ready(args, missing = {}) {
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });
  const file = path.join(WORK, "contact.json");
  fs.writeFileSync(file, JSON.stringify({ id: ID, tags: ["cold-sms", "replied"], notes: [], calls: [], refuse: {}, missing,
    customFields: PIC_FIELDS.map((id) => ({ id, value: "https://demo.lumennyc.studio/old/pics/1.jpg" })) }));
  const r = runNode(path.join(ROOT, "scripts/ghl.mjs"), ["ready", ID, DEMO, ...args], { env: { PICS_RETRY_MS: "1", GHL_TOKEN: "not-a-real-key",
    NODE_OPTIONS: `--import=${pathToFileURL(path.join(ROOT, "test/fixtures/fake-ghl.mjs")).href}`, FAKE_GHL: file } });
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  return { ...r, tags: c.tags, pics: PIC_FIELDS.map((id) => c.customFields.find((f) => f.id === id)?.value),
    link: c.customFields.find((f) => f.id === "6YaVS8wkSAfYlub88CRm")?.value };
}
const ownPics = [1, 2, 3].map((n) => `${OWN}/${SLUG}/pics/${n}.jpg`);

test("the texts get the pictures from the deployment's own address, and the link stays on the demos domain", () => {
  const r = ready([`${OWN}/${SLUG}/`]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.pics, ownPics);
  assert.equal(r.link, DEMO);
  assert.ok(r.tags.includes("demo-ready"));
});

test("a server that still misses a picture on the demos domain changes nothing: that address is never asked", () => {
  const r = ready([`${OWN}/${SLUG}/`], { "demo.lumennyc.studio": 999 });
  assert.deepEqual(r.pics, ownPics, r.stdout + r.stderr);
});

test("one missed answer does not cost him the pictures", () => {
  const r = ready([`${OWN}/${SLUG}/`], { [new URL(OWN).hostname]: 2 });
  assert.deepEqual(r.pics, ownPics, r.stdout + r.stderr);
});

test("pictures that never answer are left off, old ones are emptied, and the link still goes out", () => {
  const r = ready([`${OWN}/${SLUG}/`], { [new URL(OWN).hostname]: 999 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.pics, [undefined, undefined, undefined]);
  assert.equal(r.link, DEMO);
  assert.ok(r.tags.includes("demo-ready"));
});

test("no picture address: no pictures, and the link still goes out", () => {
  for (const args of [[], [""]]) {
    const r = ready(args);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual([r.pics, r.link], [[undefined, undefined, undefined], DEMO]);
  }
});

// The deploy step's own shell, with a stand-in for npx that prints what wrangler prints
const YML = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
const step = (name) => YML.split(/\n {6}- /).find((s) => s.startsWith(`name: ${name}`)).match(/\n {8}run: \|\n((?:(?: {10}.*| *)(?:\n|$))+)/)[1].replace(/^ {10}/gm, "");
function deploy({ dryRun, prints, exit = 0 }) {
  fs.rmSync(WORK, { recursive: true, force: true });
  for (const d of ["bin", "reason", "tmp", `stage/${SLUG}`, "demos-site", "site-root"]) fs.mkdirSync(path.join(WORK, d), { recursive: true });
  fs.writeFileSync(path.join(WORK, "tmp/wrangler.done"), "0");
  fs.writeFileSync(path.join(WORK, "prints.txt"), prints);
  fs.writeFileSync(path.join(WORK, "bin/npx"), `#!/bin/bash\ncat prints.txt\nexit ${exit}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(WORK, "bin/rsync"), "#!/bin/bash\nexit 0\n", { mode: 0o755 });
  fs.writeFileSync(path.join(WORK, "step.sh"), step("Deploy demos site"));
  const env = path.join(WORK, "github-env");
  fs.writeFileSync(env, "");
  const r = spawnSync("bash", ["-e", "step.sh"], { cwd: WORK, encoding: "utf8", env: { ...process.env, PATH: `${WORK}/bin:${process.env.PATH}`,
    RUNNER_TEMP: path.join(WORK, "tmp"), GITHUB_ENV: env, DRY_RUN: String(dryRun), CONTACT_ID: ID, SLUG, CLOUDFLARE_API_TOKEN: "not-a-real-key" } });
  return { ...r, env: Object.fromEntries(fs.readFileSync(env, "utf8").split("\n").filter(Boolean).map((l) => l.split(/=(.*)/).slice(0, 2))) };
}
const REAL = `✨ Success! Uploaded 17 files (9689 already uploaded) (1.77 sec)\n\n✨ Uploading _headers\n🌎 Deploying...\n✨ Deployment complete! Take a peek over at ${OWN}\n`;
const ALIAS = `✨ Deployment alias URL: https://test${SLUG}.lumen-demos-djs.pages.dev\n`;

test("the deploy step keeps the deployment's own address, on a real demo and on a dry run", () => {
  const real = deploy({ dryRun: false, prints: REAL });
  assert.equal(real.status, 0, real.stderr);
  assert.deepEqual(real.env, { PICS_ORIGIN: OWN });
  assert.match(real.stdout, /Deployment complete/, "the log still shows the deploy");
  const dry = deploy({ dryRun: true, prints: REAL + ALIAS });
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(dry.env, { PREVIEW_ORIGIN: `https://test${SLUG}.lumen-demos-djs.pages.dev`, PICS_ORIGIN: OWN });
});

test("a deploy that prints no address still ships, without pictures; a failed deploy still stops the run", () => {
  const quiet = deploy({ dryRun: false, prints: "Deployment complete!\n" });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.deepEqual(quiet.env, { PICS_ORIGIN: "" });
  assert.notEqual(deploy({ dryRun: false, prints: "", exit: 1 }).status, 0);
});
