// A lead can say stop while the run waits for its ship turn. On 30 Nov 2026 that wait was 20 to 30 minutes, and sites of
// leads who had said stop still shipped and tagged demo-ready. These tests walk the ship job of build-demo.yml as GitHub
// would: each step's own "if" decides whether it runs, and the steps that hold the GoHighLevel key run their own shell for
// real, against a stand-in for GoHighLevel (test/fixtures/fake-ghl.mjs). Every other step counts as passed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { ROOT, SLUG } from "./helpers/fixture.mjs";

const YML = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
const WORK = path.join(ROOT, "work/test-stop-reply");
const ID = "abcDEF1234567890wxyz";

const job = (name) => YML.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|$)`))[1];
const steps = (name) => job(name).split(/\n {6}- /).slice(1).map((text) => {
  const key = (k) => text.match(new RegExp(`(?:^|\\n {8})${k}: (.*)`))?.[1];
  const block = text.match(/\n {8}run: \|\n((?:(?: {10}.*| *)(?:\n|$))+)/)?.[1];
  return { name: key("name") ?? key("uses"), id: key("id"), if: key("if"), keepGoing: key("continue-on-error") === "true",
    run: block ? block.replace(/^ {10}/gm, "") : key("run"), holdsKey: text.includes("GHL_TOKEN: ${{ secrets.GHL_TOKEN }}") };
});

// GitHub's rule: a step with no "if", or one that names no status function, needs every step before it to have passed
function runs(expr, outputs, failed) {
  if (expr === undefined) return !failed;
  const js = expr.replace(/steps\.([\w-]+)\.outputs\.([\w-]+)/g, (_, id, key) => JSON.stringify(outputs[id]?.[key] ?? ""))
    .replace(/always\(\)/g, "true").replace(/cancelled\(\)/g, "false")
    .replace(/success\(\)/g, String(!failed)).replace(/failure\(\)/g, String(failed));
  assert.match(js, /^(?:true|false|"[^"]*"|'[^']*'|&&|\|\||[!=]=|[()!\s])+$/, `this test cannot work out: ${expr}`);
  const value = Boolean(Function(`return (${js})`)());
  return /(?:always|success|failure|cancelled)\(\)/.test(expr) ? value : value && !failed;
}

// Walks the ship job for one contact. at(step name, contact) can change the contact just before a step runs. plain is the
// reason aiart.mjs gives when the logo is the name in plain type; alerted is when the last plain logo alert went out
function ship({ tags = ["cold-sms", "texted", "replied"], refuse = {}, dryRun = false, at, plain, alerted } = {}) {
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(path.join(WORK, "reason"), { recursive: true });
  fs.mkdirSync(path.join(WORK, "stage", SLUG, "pics"), { recursive: true });
  fs.writeFileSync(path.join(WORK, "stage", SLUG, "pics/3.jpg"), "JPEG BYTES"); // the site pictures were taken
  fs.symlinkSync(path.join(ROOT, "scripts"), path.join(WORK, "scripts"));
  const git = (...a) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...a], { cwd: WORK, encoding: "utf8" });
  if (plain) {
    fs.mkdirSync(path.join(WORK, "incoming/handoff/fast/ai"), { recursive: true });
    fs.writeFileSync(path.join(WORK, "incoming/handoff/fast/ai/logo-plain.txt"), `${plain}\n429 {"errors":[{"message":"AiError: ..."}]}\n`);
    // the library branch, with a stand-in for GitHub to push it to
    git("init", "-q", "--bare", "-b", "library", "library.git");
    git("clone", "-q", "library.git", "library-store");
    if (alerted) fs.writeFileSync(path.join(WORK, "library-store/alerts.json"), JSON.stringify({ logo_plain: Math.round(alerted) }) + "\n");
    git("-C", "library-store", "add", "-A");
    git("-C", "library-store", "commit", "-q", "--allow-empty", "-m", "the library as it was");
    git("-C", "library-store", "push", "-q", "origin", "HEAD:library");
  }
  const file = path.join(WORK, "contact.json");
  const read = () => JSON.parse(fs.readFileSync(file, "utf8")), write = (c) => fs.writeFileSync(file, JSON.stringify(c));
  write({ id: ID, tags, customFields: [], notes: [], calls: [], refuse });
  const outputs = {}, ran = [], log = [];
  let failed = false, stopOutput = "";
  for (const s of steps("ship")) {
    if (!runs(s.if, outputs, failed)) continue;
    if (at) { const c = read(); at(s.name, c); write(c); }
    ran.push(s.name);
    if (!s.holdsKey) continue;
    const out = path.join(WORK, `output-${ran.length}`), sh = path.join(WORK, `step-${ran.length}.sh`);
    fs.writeFileSync(out, "");
    fs.writeFileSync(sh, s.run);
    const r = spawnSync("bash", ["-e", sh], { cwd: WORK, encoding: "utf8", env: { ...process.env,
      PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
      NODE_OPTIONS: `--import=${pathToFileURL(path.join(ROOT, "test/fixtures/fake-ghl.mjs")).href}`,
      FAKE_GHL: file, GHL_TOKEN: "not-a-real-key", GITHUB_OUTPUT: out, DRY_RUN: String(dryRun), CONTACT_ID: ID, SLUG } });
    log.push(`${s.name}: exit ${r.status}\n${r.stdout}${r.stderr}`);
    const wrote = fs.readFileSync(out, "utf8");
    if (s.id === "stop") stopOutput = wrote;
    if (s.id) outputs[s.id] = Object.fromEntries(wrote.split("\n").filter(Boolean).map((l) => l.split(/=(.*)/).slice(0, 2)));
    if (r.status !== 0 && !s.keepGoing) failed = true;
  }
  const c = read();
  let saved = null; // alerts.json as pushed to the library branch
  try { saved = JSON.parse(git("--git-dir", "library.git", "show", "library:alerts.json")); } catch { /* none pushed */ }
  return { ran, failed, stopOutput, log: log.join("\n"), calls: c.calls, tags: c.tags, notes: c.notes, saved,
    link: c.customFields.find((f) => f.id === "6YaVS8wkSAfYlub88CRm")?.value, // the Demo Link field
    tagsDemoFailed: runs(job("notify-failure").match(/^ {4}if: (.*)$/m)[1], {}, failed) };
}

const ALL = steps("ship").map((s) => s.name);
const SHIPS = ["Deploy demos site", "Save demo", "Tell GoHighLevel (link first, tag second)"];
const SAID_STOP = ["cold-sms", "texted", "replied", "stop-reply"];
const saysStopDuringDeploy = (step, c) => { if (step === SHIPS[2]) c.tags.push("stop-reply"); };

test("a contact without stop-reply ships as before: every step runs, the link goes in, demo-ready on, demo-failed off", () => {
  const r = ship({ tags: ["cold-sms", "texted", "replied", "demo-failed"] });
  assert.equal(r.failed, false, r.log);
  for (const s of SHIPS) assert.ok(r.ran.includes(s), s);
  assert.deepEqual(r.ran, ALL);
  assert.deepEqual(r.tags, ["cold-sms", "texted", "replied", "demo-ready"]);
  assert.equal(r.link, "https://demo.lumennyc.studio/harborlineplumbingdrain/");
  assert.deepEqual(r.notes, []);
  assert.equal(r.tagsDemoFailed, false);
});

test("a contact with no tags, or with a tag that only looks like stop-reply, ships as before", () => {
  for (const tags of [null, [], ["stop-reply-old", "stop"]]) {
    const r = ship({ tags });
    assert.deepEqual([r.ran, r.failed, r.tags], [ALL, false, [...(tags || []), "demo-ready"]], r.log);
  }
});

test("a contact with stop-reply gets no deploy and no tags, gets the note, and the run succeeds", () => {
  const r = ship({ tags: SAID_STOP });
  assert.deepEqual(r.ran.filter((s) => SHIPS.includes(s)), [], "these steps still ran");
  assert.deepEqual(r.tags, SAID_STOP);
  assert.equal(r.link, undefined);
  assert.deepEqual(r.notes, ["Demo build skipped: he said stop before his site was ready."]);
  assert.equal(r.failed, false, r.log);
  assert.equal(r.tagsDemoFailed, false);
});

test("the check is the first thing a ship turn does, and after it finds stop-reply only the turn is given back", () => {
  const r = ship({ tags: SAID_STOP });
  const at = r.ran.indexOf("Skip a contact who said stop");
  assert.equal(r.ran[at - 1], "Wait for the ship turn", `ran: ${r.ran.join(", ")}`);
  assert.deepEqual(r.ran.slice(at + 1), ["Give up the ship turn"]);
});

test("setup runs before the turn and holds no GoHighLevel key; the turn is given back before GoHighLevel is told", () => {
  const turn = ALL.indexOf("Wait for the ship turn");
  for (const s of steps("ship").slice(0, turn)) assert.equal(s.holdsKey, false, s.name);
  assert.ok(ALL.indexOf("Give up the ship turn") > ALL.indexOf(SHIPS[1]), "the turn is held until the demo is saved");
  assert.ok(ALL.indexOf("Give up the ship turn") < ALL.indexOf(SHIPS[2]));
  assert.equal(steps("ship").find((s) => s.name === "Give up the ship turn").if, "always()");
  assert.doesNotMatch(job("ship").split(/\n {6}- /)[0], /concurrency:/, "GitHub's job queue would hold the setup back");
});

// GitHub reads $GITHUB_OUTPUT line by line and stops at a line it cannot read, so a plain line printed before said_stop
// would hide it and the run would ship
test("stopcheck prints the said_stop line and nothing else, since every line it prints lands in $GITHUB_OUTPUT", () => {
  const note = "POST /contacts/ID/notes", printed = (contact) => ship(contact).stopOutput;
  assert.equal(printed({}), "said_stop=false\n");
  assert.equal(printed({ tags: SAID_STOP }), "said_stop=true\n");
  assert.equal(printed({ tags: SAID_STOP, refuse: { [note]: 422 } }), "said_stop=true\n", "when the note is refused");
  assert.equal(printed({ tags: SAID_STOP, refuse: { [note]: "killed" } }), "said_stop=true\n", "when cut off during the note");
  assert.equal(printed({ tags: SAID_STOP, refuse: { "GET /contacts/ID": 503 } }), "", "when GoHighLevel cannot be asked");
  assert.equal(printed({ tags: SAID_STOP, dryRun: true }), "", "in a dry run");
});

test("stop said during the deploy: no demo-ready, no demo-failed, a note, and the run succeeds", () => {
  const r = ship({ at: saysStopDuringDeploy });
  assert.deepEqual(r.tags, SAID_STOP);
  assert.deepEqual(r.notes, ["Demo built but not sent: he said stop before his site was ready."]);
  assert.equal(r.failed, false, r.log);
  assert.equal(r.tagsDemoFailed, false);
});

test("stop said during the deploy counts even when the link does not read back, which fails any other run", () => {
  const r = ship({ at: (step, c) => { c.frozen = true; saysStopDuringDeploy(step, c); } });
  assert.deepEqual([r.tags, r.link, r.failed, r.tagsDemoFailed], [SAID_STOP, undefined, false, false], r.log);
  const other = ship({ at: (step, c) => { c.frozen = true; } });
  assert.deepEqual([other.tags.includes("demo-ready"), other.failed, other.tagsDemoFailed], [false, true, true], other.log);
});

test("a note GoHighLevel refuses never turns a skip into a ship or a failed run", () => {
  const refuse = { "POST /contacts/ID/notes": 422 };
  const before = ship({ tags: SAID_STOP, refuse });
  assert.deepEqual(before.ran.filter((s) => SHIPS.includes(s)), []);
  assert.deepEqual([before.tags, before.failed, before.tagsDemoFailed], [SAID_STOP, false, false], before.log);
  const during = ship({ refuse, at: saysStopDuringDeploy });
  assert.deepEqual([during.tags, during.failed, during.tagsDemoFailed], [SAID_STOP, false, false], during.log);
});

test("a check cut off by its time limit in the middle of the note still skips the ship", () => {
  const r = ship({ tags: SAID_STOP, refuse: { "POST /contacts/ID/notes": "killed" } });
  assert.deepEqual(r.ran.filter((s) => SHIPS.includes(s)), []);
  assert.deepEqual([r.tags, r.failed, r.tagsDemoFailed], [SAID_STOP, false, false], r.log);
});

test("when GoHighLevel cannot be asked at the start of the turn, the run ships as before and asks again before demo-ready", () => {
  const down = { "GET /contacts/ID": 503 };
  const back = (step, c) => { if (step === SHIPS[0]) c.refuse = {}; };
  const yes = ship({ refuse: down, at: back });
  assert.deepEqual([yes.ran, yes.failed, yes.tags.includes("demo-ready")], [ALL, false, true], yes.log);
  const stopped = ship({ tags: SAID_STOP, refuse: down, at: back });
  assert.deepEqual([stopped.tags, stopped.failed], [SAID_STOP, false], stopped.log);
});

test("a dry run never calls GoHighLevel and runs every step, whatever the contact's tags", () => {
  const r = ship({ tags: SAID_STOP, dryRun: true });
  assert.deepEqual([r.calls, r.ran, r.failed], [[], ALL, false], r.log);
});

test("the GoHighLevel key is only in a step's own env, and nowhere in the build job, where the model runs", () => {
  assert.doesNotMatch(YML.slice(0, YML.indexOf("\njobs:")), /GHL_TOKEN/);
  assert.doesNotMatch(job("build"), /GHL_TOKEN/);
  for (const j of ["ship", "notify-failure"]) assert.doesNotMatch(job(j).split(/\n {6}- /)[0], /GHL_TOKEN/, j);
});

const ALERT = "Alert when the logo is plain type";
const USED_UP = "Cloudflare's free drawing for the day was used up";
const HOUR = 3600, now = () => Date.now() / 1000;

test("a plain type logo: after demo-ready, a note and tag logo-plain, and the time goes to the library branch", () => {
  const r = ship({ plain: USED_UP });
  assert.deepEqual([r.ran, r.failed], [ALL, false], r.log);
  assert.ok(ALL.indexOf(ALERT) > ALL.indexOf(SHIPS[2]), "the alert comes after GoHighLevel is told");
  assert.deepEqual(r.tags, ["cold-sms", "texted", "replied", "demo-ready", "logo-plain"]);
  assert.deepEqual(r.notes, [`Demo logo is the name in plain type: ${USED_UP}.`]);
  assert.ok(Math.abs(r.saved?.logo_plain - now()) < 120, r.log);
});

test("the next plain logo within the day sends nothing; one after a day alerts again", () => {
  const quiet = ship({ plain: USED_UP, alerted: now() - 2 * HOUR });
  assert.deepEqual([quiet.failed, quiet.tags.includes("logo-plain"), quiet.notes], [false, false, []], quiet.log);
  assert.ok(now() - quiet.saved.logo_plain > HOUR, "the time stays that of the first alert");
  const again = ship({ plain: USED_UP, alerted: now() - 25 * HOUR });
  assert.deepEqual([again.failed, again.tags.includes("logo-plain")], [false, true], again.log);
  assert.ok(Math.abs(again.saved.logo_plain - now()) < 120);
});

test("no plain logo file: no alert, and the step touches nothing", () => {
  const r = ship();
  assert.deepEqual([r.failed, r.tags.includes("logo-plain"), r.saved], [false, false, null], r.log);
  assert.match(r.log, new RegExp(`${ALERT}: exit 0\\nno plain logo alert`));
});

test("a contact who said stop during the deploy gets no plain logo alert, and the time is not taken", () => {
  const r = ship({ plain: USED_UP, at: saysStopDuringDeploy });
  assert.deepEqual([r.tags, r.failed, r.tagsDemoFailed], [SAID_STOP, false, false], r.log);
  assert.equal(r.saved?.logo_plain, undefined);
});

test("GoHighLevel refusing the alert never fails the run, and the time is not taken, so the next plain logo tries again", () => {
  const r = ship({ plain: USED_UP, refuse: { "POST /contacts/ID/notes": 422 } });
  assert.deepEqual([r.failed, r.tagsDemoFailed, r.tags.includes("demo-ready"), r.tags.includes("logo-plain")], [false, false, true, false], r.log);
  assert.equal(r.saved?.logo_plain, undefined);
  assert.match(r.log, /plain logo alert not sent/);
});

test("a dry run with a plain type logo calls nothing and saves nothing", () => {
  const r = ship({ plain: USED_UP, dryRun: true });
  assert.deepEqual([r.calls, r.failed, r.saved?.logo_plain], [[], false, undefined], r.log);
  assert.match(r.log, /dry run: GoHighLevel not called. Would run: ghl.mjs plainlogo/);
});
