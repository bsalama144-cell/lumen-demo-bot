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
