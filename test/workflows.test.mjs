import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const wf = (n) => fs.readFileSync(new URL(`../.github/workflows/${n}`, import.meta.url), "utf8");

test("the draft run can never go live, text a client, or fall back to the old build", () => {
  const y = wf("build-client.yml");
  assert.match(y, /types: \[build-client\]/);
  assert.match(y, /CLIENT_MODE: "1"/);
  assert.match(y, /--project-name lumen-demos --branch "d-\$DRAFT_ID"/);
  assert.doesNotMatch(y, /--branch main|ghl\.mjs|demo-ready|demo-failed|claude-code-action|aiart|stock\.mjs|WEB3FORMS|CF_AI_TOKEN|PIXABAY/);
  assert.match(y, /group: client-site/);
  assert.ok(y.indexOf("client-verify.mjs") < y.indexOf("pages deploy"));
  assert.ok(y.indexOf("client-live.mjs") < y.indexOf("ghl-client.mjs draft \"$CONTACT_ID\""));
  // values from outside reach scripts through env only
  const runs = y.split(/\n\s+run: /).slice(1).join("\n");
  assert.doesNotMatch(runs, /\$\{\{\s*(github\.event\.client_payload|inputs)\./);
  // the build job, which holds the model, has no deploy key
  const build = y.slice(y.indexOf("\n  build:"), y.indexOf("\n  ship:"));
  assert.doesNotMatch(build, /CLOUDFLARE_API_TOKEN|contents: write/);
});

test("the go-live run has no model in it, rechecks before it deploys, and deploys only his own project", () => {
  const y = wf("client-go-live.yml");
  assert.match(y, /types: \[client-go-live\]/);
  assert.doesNotMatch(y, /claude|anthropic/i);
  assert.doesNotMatch(y, /fill\.mjs|ask\.mjs|prep\.mjs|ghl\.mjs|demo-ready|lumen-demos\b/);
  assert.match(y, /--project-name "lumen-\$SLUG" --branch main/);
  assert.match(y, /group: client-site/);
  const order = ["client-saved.mjs", "client-verify.mjs", "pages-project.mjs ensure", "pages deploy", "client-live.mjs", "ghl-client.mjs live"].map((s) => y.indexOf(s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order.every((i) => i > 0));
  const runs = y.split(/\n\s+run: /).slice(1).join("\n");
  assert.doesNotMatch(runs, /\$\{\{\s*(github\.event\.client_payload|inputs)\./);
});

// Every key directly under any env: block (workflow, job or step level), block or flow style.
function envKeys(y) {
  const keys = [];
  const lines = y.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*(?:- )?)env:\s*(.*)$/);
    if (!m) continue;
    if (m[2].startsWith("{")) { for (const k of m[2].matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)) keys.push(k[1]); continue; }
    let child = -1;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim() || /^\s*#/.test(lines[j])) continue;
      const ind = lines[j].match(/^\s*/)[0].length;
      if (ind <= m[1].length) break;
      if (child < 0) child = ind;
      const k = ind === child && lines[j].match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/);
      if (k) keys.push(k[1]);
    }
  }
  return keys;
}
// The text of every run block, single line or "run: |".
function runBlocks(y) {
  const out = [];
  const lines = y.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*(?:- )?)run:\s*(.*)$/);
    if (!m) continue;
    if (!/^[|>]/.test(m[2])) { out.push(m[2]); continue; }
    const body = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() && lines[j].match(/^\s*/)[0].length <= m[1].length) break;
      body.push(lines[j]);
    }
    out.push(body.join("\n"));
  }
  return out;
}
const CONTACT_VALUES = ["BUSINESS_NAME", "CITY", "STATE", "PHONE", "FORM_JSON", "PHOTOS_JSON"];

test("the env parser sees keys at every level, so the next test means something", () => {
  const y = "env:\n  A: 1\njobs:\n  j:\n    env: { B: 2, C: 3 }\n    steps:\n      - name: s\n        env:\n          D: x\n        run: |\n          echo \"${{ x }}\"\n      - env:\n          E: y\n        run: echo hi\n";
  assert.deepEqual(envKeys(y).sort(), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(runBlocks(y).map((s) => s.trim()), ['echo "${{ x }}"', "echo hi"]);
});

test("nothing from the contact record sits under any env: key, and no run block holds ${{ or set -x", () => {
  for (const n of ["build-client.yml", "client-go-live.yml"]) {
    const y = wf(n);
    const keys = envKeys(y);
    assert.ok(keys.includes("CONTACT_ID"), n);
    for (const k of CONTACT_VALUES) assert.ok(!keys.includes(k), `${n}: ${k} is under env:`);
    for (const r of runBlocks(y)) {
      assert.doesNotMatch(r, /\$\{\{/, `${n}: a run block holds \${{`);
      assert.doesNotMatch(r, /set -[a-wyz]*x|set -o xtrace/, `${n}: set -x`);
    }
    // the live check gets the Google name the page shows, from site.json
    assert.doesNotMatch(y, /live-check\.mjs [^\n]*BUSINESS_NAME/);
    assert.match(y, /site\.json"?\)?\.name/);
  }
  const b = wf("build-client.yml");
  // the form answers and photo links come from the event file, which also holds a manual run's inputs
  assert.match(b, /\$GITHUB_EVENT_PATH/);
  assert.match(b, /client-form\.mjs write work\/form\.json/);
});

test("a failed save of the draft still tells the owner where the draft is", () => {
  const y = wf("build-client.yml");
  const save = y.slice(y.indexOf("- name: Save the draft"), y.indexOf("- name: Tell GoHighLevel"));
  assert.match(save, /the draft is up at \$DRAFT_URL but could not be saved to the clients branch; add tag build-client to try again" > reason\/ship\.txt; exit 1/);
});

test("form and photo steps write a reason only when they fail, and ship checks its installs", () => {
  const y = wf("build-client.yml");
  assert.doesNotMatch(y, /tee reason\/build\.txt/);
  assert.match(y, /client-form\.mjs write work\/form\.json 2> "\$RUNNER_TEMP\/form\.err"/);
  assert.match(y, /client-photos\.mjs work\/form\.json work\/client-photos 2> "\$RUNNER_TEMP\/photos\.err"/);
  const ship = y.slice(y.indexOf("\n  ship:"), y.indexOf("\n  notify-failure:"));
  assert.match(ship, /\[ "\$\(cat "\$RUNNER_TEMP\/tools\.done" 2>\/dev\/null\)" = "0" \] \|\| \{ echo "could not install the check tools" > reason\/ship\.txt; exit 1; \}/);
  assert.match(ship, /\[ "\$\(cat "\$RUNNER_TEMP\/wrangler\.done" 2>\/dev\/null\)" = "0" \] \|\| \{ echo "could not install wrangler" > reason\/ship\.txt; exit 1; \}/);
});

test("the failure jobs are short, read-only and keep the token off disk", () => {
  for (const n of ["build-client.yml", "client-go-live.yml"]) {
    const y = wf(n);
    const job = y.slice(y.indexOf("\n  notify-failure:"));
    assert.match(job, /\n    timeout-minutes: 5\n/, n);
    assert.match(job, /\n    permissions:\n      contents: read\n/, n);
    assert.match(job, /actions\/checkout@v4\n\s+with: \{ persist-credentials: false \}/, n);
  }
});

// Every actions/upload-artifact step: the artifact name, retention-days and continue-on-error, block or flow style.
function uploadSteps(y) {
  const lines = y.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*(?:- )?uses:\s*actions\/upload-artifact@/.test(lines[i])) continue;
    let s = i;
    while (!/^\s*- /.test(lines[s])) s--;
    const dash = lines[s].match(/^\s*/)[0].length;
    let e = s + 1;
    while (e < lines.length && !(lines[e].trim() && lines[e].match(/^\s*/)[0].length <= dash)) e++;
    const text = lines.slice(s, e).join("\n");
    const w = text.slice(text.indexOf("with:"));
    const key = (t, k) => t.match(new RegExp(`(?:^|[\\s{,])${k}:\\s*([^,}\\n]+)`))?.[1].trim();
    out.push({ name: key(w, "name"), retention: key(w, "retention-days"), coe: text.match(/^\s*(?:- )?continue-on-error:\s*(\S+)/m)?.[1] });
    i = e - 1;
  }
  return out;
}
const UPLOAD_WORKFLOWS = fs.readdirSync(new URL("../.github/workflows/", import.meta.url)).filter((n) => /\.ya?ml$/.test(n));
const EVIDENCE_UPLOADS = ["evidence", "pictures", "stock-sheets"];

test("the upload parser sees block and flow style, so the next tests mean something", () => {
  const y = "jobs:\n  j:\n    steps:\n      - uses: actions/upload-artifact@v4\n        if: always()\n        continue-on-error: true\n        with:\n          name: evidence\n          retention-days: 1\n      - name: x\n        uses: actions/upload-artifact@v4\n        with: { name: stock-sheets, path: \"a/*.jpg\", retention-days: 7 }\n      - run: echo hi\n";
  assert.deepEqual(uploadSteps(y), [
    { name: "evidence", retention: "1", coe: "true" },
    { name: "stock-sheets", retention: "7", coe: undefined },
  ]);
  const found = UPLOAD_WORKFLOWS.flatMap((n) => uploadSteps(wf(n)).map((u) => `${n}:${u.name}`)).sort();
  assert.deepEqual(found, [
    "backfill-pics.yml:pictures",
    "blog-weekly.yml:evidence", "blog-weekly.yml:handoff", "blog-weekly.yml:pictures",
    "build-client.yml:evidence", "build-client.yml:handoff",
    "build-demo.yml:evidence", "build-demo.yml:handoff", "build-demo.yml:stock-sheets",
    "call-notes.yml:handoff",
    "client-go-live.yml:evidence",
    "transcribe-call.yml:handoff",
  ]);
});

test("every saved file is deleted after one day, so the storage quota can never fill again", () => {
  for (const n of UPLOAD_WORKFLOWS) {
    for (const u of uploadSteps(wf(n))) assert.equal(u.retention, "1", `${n}: ${u.name} keeps its files ${u.retention ?? "the default"} days`);
  }
});

test("a failed evidence or pictures upload never fails the run; a failed handoff still does", () => {
  for (const n of UPLOAD_WORKFLOWS) {
    for (const u of uploadSteps(wf(n))) {
      if (u.name === "handoff") assert.equal(u.coe, undefined, `${n}: the handoff upload must still fail the run`);
      else {
        assert.ok(EVIDENCE_UPLOADS.includes(u.name), `${n}: ${u.name} is a new upload; decide whether it is handoff or evidence`);
        assert.equal(u.coe, "true", `${n}: a failed ${u.name} upload would fail the run`);
      }
    }
  }
});

test("the call notes run: one per call, named so the Worker can find it, and it hands out a file only sealed, only in a test", () => {
  const y = wf("call-notes.yml");
  assert.match(y, /repository_dispatch:\n\s+types: \[call-notes\]/);
  // worker/src/calls.js reads this name to see whether a call's run was green
  assert.match(y, /\nrun-name: call notes \$\{\{ github\.event\.client_payload\.message_id \|\| inputs\.message_id \}\}\n/);
  assert.match(y, /group: call-notes-\$\{\{ github\.event\.client_payload\.message_id \|\| inputs\.message_id \}\}/);
  for (const r of runBlocks(y)) {
    assert.doesNotMatch(r, /\$\{\{/, "a run block holds ${{");
    assert.doesNotMatch(r, /set -[a-wyz]*x|set -o xtrace/);
  }
  const seal = y.indexOf("node scripts/seal.mjs seal out"), upload = y.indexOf("actions/upload-artifact@v4");
  assert.ok(seal > 0 && seal < upload);
  assert.match(y.slice(upload), /^actions\/upload-artifact@v4\n\s+if: \$\{\{ inputs\.seal_to != '' \}\}/);
  assert.ok(y.indexOf("node scripts/seal.mjs check") < y.indexOf("node scripts/call-notes.mjs"));
  assert.doesNotMatch(y, /CLOUDFLARE_API_TOKEN|CF_AI_TOKEN|contents: write/);
  // the scripts read the token's two uses from the same place: nothing else in this run may hold it
  assert.equal(y.match(/secrets\.GHL_TOKEN/g).length, 1);
});
