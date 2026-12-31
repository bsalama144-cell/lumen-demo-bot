// The client sites bridge (bridge/mirror.mjs, .github/workflows/clients-bridge.yml): until 1 Jan 2027 lumen-clients'
// own Actions cannot run, so only the files already live on client sites are copied to this public repo and deployed
// from here. These tests pin down that nothing private of lumen-clients can ride along.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mirrorTree, refuseSecrets, SCRIPTS } from "../bridge/mirror.mjs";
import { pickForDay } from "../bridge/chat-pick.mjs";

function write(root, rel, body = "x") {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
}

function files(root) {
  return fs.readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.relative(root, path.join(d.parentPath ?? d.path, d.name)))
    .sort();
}

function fakeClients() {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "clients-"));
  write(c, ".github/deploy-map.json", JSON.stringify({
    folders: {
      "lumen-site": { mode: "site", project: "lumen-site" },
      "lumen-copy": { mode: "copy", project: "lumen-copy" },
      "lumen-mail": { mode: "worker", worker: "lumen-mail" },
    },
    exclude: { dirs: ["build", "client-assets", "backup", "logo-options", "node_modules", "site"], files: ["verify.config.json"] },
  }));
  for (const s of SCRIPTS) write(c, `.github/scripts/${s}`, "// script");
  write(c, ".github/scripts/secret-helper.mjs", "// not on the list");
  write(c, ".github/workflows/deploy.yml", "name: deploy");
  write(c, "CLAUDE.md", "rules");
  // a site-mode folder
  write(c, "lumen-site/notes.md", "registrar, renewal date, what he said on the call");
  write(c, "lumen-site/CONTENT_PACK.md", "flags for Baraa");
  write(c, "lumen-site/site/index.html", "<h1>Home</h1>");
  write(c, "lumen-site/site/about/index.html", "<h1>About</h1>");
  write(c, "lumen-site/site/.DS_Store", "junk");
  write(c, "lumen-site/build/deploy.sh", "#!/bin/bash\necho deploy");
  write(c, "lumen-site/build/build.sh", "#!/bin/bash\necho build");
  write(c, "lumen-site/build/pages.json", JSON.stringify({ about: { words: "from his call: he wants to sell by spring" } }));
  write(c, "lumen-site/build/areas.json", JSON.stringify({ areas: [{ slug: "dayton", name: "Dayton", source: "his text on 12 Dec" }] }));
  write(c, "lumen-site/client-assets/id-card.jpg", "private");
  // a copy-mode folder
  write(c, "lumen-copy/index.html", "<h1>Copy</h1>");
  write(c, "lumen-copy/styles/site.css", "body{}");
  write(c, "lumen-copy/notes.md", "private notes");
  write(c, "lumen-copy/README.md", "readme");
  write(c, "lumen-copy/build/inputs.json", "{}");
  write(c, "lumen-copy/client-assets/logo-original.png", "private");
  write(c, "lumen-copy/verify.config.json", "{}");
  write(c, "lumen-copy/old.zip", "zip");
  write(c, "lumen-copy/_old-home/index.html", "old");
  write(c, "lumen-copy/.env", "SECRET=1");
  // a worker folder whose code names client emails
  write(c, "lumen-mail/src/clients.js", "export default { joe: 'joe@example.com' }");
  write(c, "lumen-mail/wrangler.toml", "name = 'lumen-mail'");
  // a folder not in the map
  write(c, "PRG CLIENT/prg-site/index.html", "archive");
  return c;
}

test("the copy holds only live site files, the stand-ins deploy.sh reads, the map and the scripts", () => {
  const c = fakeClients();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "mirror-"));
  mirrorTree(c, out);
  assert.deepEqual(files(out), [
    ".github/deploy-map.json",
    ...SCRIPTS.map((s) => `.github/scripts/${s}`).sort(),
    "lumen-copy/index.html",
    "lumen-copy/styles/site.css",
    "lumen-site/build/areas.json",
    "lumen-site/build/deploy.sh",
    "lumen-site/build/pages.json",
    "lumen-site/site/about/index.html",
    "lumen-site/site/index.html",
  ].sort());
});

test("the stand-ins keep none of his words, and the map drops the worker folder", () => {
  const c = fakeClients();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "mirror-"));
  mirrorTree(c, out);
  const pages = fs.readFileSync(path.join(out, "lumen-site/build/pages.json"), "utf8");
  assert.doesNotMatch(pages, /spring|call/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, "lumen-site/build/areas.json"), "utf8")), { areas: [{ slug: "dayton" }] });
  const map = JSON.parse(fs.readFileSync(path.join(out, ".github/deploy-map.json"), "utf8"));
  assert.deepEqual(Object.keys(map.folders).sort(), ["lumen-copy", "lumen-site"]);
  assert.ok(map.exclude.dirs.includes("client-assets"));
});

test("a private file that slips into a site folder stops the copy", () => {
  const map = { "lumen-site": { mode: "site" }, "lumen-copy": { mode: "copy" } };
  for (const rel of ["lumen-site/site/notes.md", "lumen-site/build/build.sh", "lumen-site/notes.txt", "lumen-copy/build/x.json",
    "lumen-copy/client-assets/a.png", "lumen-site/site/CONTENT_PACK.txt", "lumen-mail/src/clients.js", "CLAUDE.md",
    ".github/scripts/other.mjs", ".github/workflows/deploy.yml", "lumen-copy/files.zip"]) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "mirror-"));
    write(out, rel);
    assert.throws(() => refuseSecrets(out, map), /refused/, rel);
  }
  const ok = fs.mkdtempSync(path.join(os.tmpdir(), "mirror-"));
  write(ok, "lumen-site/site/index.html");
  write(ok, "lumen-copy/review/index.html");
  write(ok, ".github/deploy-map.json");
  refuseSecrets(ok, map);
});

test("the bridge workflow runs only by hand or on its two clocks, on the copy, and marks a copy live only after a whole deploy", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/clients-bridge.yml", import.meta.url), "utf8");
  assert.doesNotMatch(y, /pull_request|issue_comment|issues:|push:/);
  const runs = y.split("\n").filter((l) => /^\s*(?:- )?run:/.test(l)).join("\n");
  assert.doesNotMatch(runs, /\$\{\{/);
  assert.equal((y.match(/persist-credentials: false/g) || []).length, (y.match(/uses: actions\/checkout/g) || []).length);
  assert.equal((y.match(/ref: client-sites/g) || []).length, 4);
  assert.match(y, /- name: mark this copy as live\n        if: success\(\) && inputs\.folder == ''/);
  assert.match(y, /-ge 20270101/);
  assert.equal((y.match(/contents: write/g) || []).length, 1);
  assert.doesNotMatch(y, /upload-artifact|GHL_TOKEN|CLAUDE_CODE|APIFY/);
});

// The daily uptime run also asks five chats a question. From 17 to 27 Dec 2026 every chat gave an error to all but its
// fixed answers, and no check saw it: the hours question the live check asks has a fixed answer.
const CHATS = Array.from({ length: 15 }, (_, i) => `shop${i}=https://shop${i}.com`);

test("the daily question goes to five chats a day, and to every one of them in three days", () => {
  const day = (n) => pickForDay(CHATS, 5, new Date(Date.UTC(2026, 11, 28 + n, 11, 13)));
  assert.equal(day(0).length, 5);
  assert.deepEqual([...day(0), ...day(1), ...day(2)].sort(), [...CHATS].sort());
  assert.deepEqual(day(3), day(0));
  assert.deepEqual(pickForDay(CHATS.slice(0, 3), 5, new Date()), CHATS.slice(0, 3));
  const sixteen = [...CHATS, "new=https://new.com"];
  const seen = new Set([0, 1, 2, 3].flatMap((n) => pickForDay(sixteen, 5, new Date(Date.UTC(2026, 11, 28 + n)))));
  assert.equal(seen.size, 16);
  assert.deepEqual(pickForDay([], 5, new Date()), []);
});

function ask(env, answer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ask-"));
  fs.writeFileSync(path.join(dir, "stub.mjs"), `globalThis.setTimeout = (f) => { queueMicrotask(f); };
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).includes("/api/chat")) return { ok: true, status: 200, text: async () => "x" };
  const a = ${answer};
  return { ok: a.status === 200, status: a.status, json: async () => a.body };
};`);
  if (env.CHATS_LIST) fs.writeFileSync(path.join(dir, "chats.txt"), env.CHATS_LIST.join("\n") + "\n");
  const { CHATS_LIST, ...rest } = env;
  const r = spawnSync(process.execPath, ["--import", path.join(dir, "stub.mjs"), new URL("../bridge/chat-ask.mjs", import.meta.url).pathname],
    { env: { PATH: process.env.PATH, ...(CHATS_LIST ? { SITES_FILE: path.join(dir, "chats.txt") } : {}), ...rest }, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("the daily question passes only on an answer the AI model itself wrote", () => {
  const model = `{ status: 200, body: { reply: "We fix cars.", model: "@cf/google/gemma-4-26b-a4b-it" } }`;
  const good = ask({ CHATS_LIST: CHATS, PICK: "5" }, model);
  assert.equal(good.code, 0, good.out);
  assert.equal((good.out.match(/^PASS {2}shop/gm) || []).length, 5);
  assert.match(good.out, /5 of 15 chats today/);
  const fixed = ask({ CHATS_LIST: CHATS, PICK: "5" }, `{ status: 200, body: { reply: "We are open.", model: "scripted" } }`);
  assert.equal(fixed.code, 1);
  assert.match(fixed.out, /FAILED: shop\d+\.com chat: a fixed answer/);
  const broken = ask({ CHATS_LIST: CHATS, PICK: "5" }, `{ status: 502, body: { error: "upstream" } }`);
  assert.equal(broken.code, 1);
  assert.match(broken.out, /FAILED: shop\d+\.com chat answered 502 upstream/);
  const spent = ask({ CHATS_LIST: CHATS, PICK: "5" }, `{ status: 503, body: { error: "quota" } }`);
  assert.equal(spent.code, 1);
  assert.match(spent.out, /free AI allowance is used up: it comes back about 24 hours after it was spent/);
});

test("the backup model answering is said, and does not fail the day", () => {
  const r = ask({ CHATS_LIST: CHATS.slice(0, 2), PICK: "5" }, `{ status: 200, body: { reply: "We fix cars.", model: "@cf/zai-org/glm-4.7-flash" } }`);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /note: glm-4\.7-flash answered/);
});

test("an answer from the chat's own facts fails the day, and says the AI model was out and why", () => {
  const facts = (why) => `{ status: 200, body: { reply: "We offer the following services: cars", model: "scripted", why: "${why}" } }`;
  const spent = ask({ CHATS_LIST: CHATS, PICK: "5" }, facts("quota"));
  assert.equal(spent.code, 1);
  assert.match(spent.out, /FAILED: shop\d+\.com chat: the AI model was out/);
  assert.match(spent.out, /free AI allowance is used up: it comes back about 24 hours after it was spent/);
  assert.doesNotMatch(spent.out, /Ask another question/);
  const down = ask({ CHATS_LIST: CHATS, PICK: "5" }, facts("upstream"));
  assert.equal(down.code, 1);
  assert.match(down.out, /FAILED: shop\d+\.com chat: the AI model was out \(no model answered\)/);
  const byHand = ask({ SITES: CHATS[0], QUESTIONS: "What kind of work do you do?" }, facts("quota"));
  assert.equal(byHand.code, 0, byHand.out);
  assert.match(byHand.out, /^PASS .*\| 200 from its facts, the AI model was out \(the free AI allowance is used up/m);
});

test("no chat on any site fails the daily question", () => {
  const r = ask({ CHATS_LIST: [], PICK: "5" }, `{ status: 200, body: {} }`);
  assert.equal(r.code, 1);
  assert.match(r.out, /no site has a chat/);
});

test("asked by hand, a fixed answer is still an answer", () => {
  const r = ask({ SITES: CHATS[0], QUESTIONS: "What are your hours?" }, `{ status: 200, body: { reply: "We are open.", model: "scripted" } }`);
  assert.equal(r.code, 0, r.out);
});

test("the uptime check writes down each site's chat, and says which site has none", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "up-"));
  // a stand-in for curl: every site answers, and only suncoastfloors.com has no chat tag
  fs.writeFileSync(path.join(dir, "curl"), `#!/usr/bin/env bash
out=""; heads=""; url="\${@: -1}"
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -D) heads="$2"; shift ;; esac; shift; done
[ -n "$heads" ] && : > "$heads"
case "$url" in
  */robots.txt) echo "User-agent: *" > "$out" ;;
  *) d="\${url#https://}"; d="\${d%/}"
     n=$(grep "^$d " "$NUMBERS" | cut -d' ' -f2)
     { echo "<a href=\\"tel:+1$n\\">Call</a>"
       [ "$d" = suncoastfloors.com ] || echo "<script src=\\"https://lumen-chat.bsalama144.workers.dev/chat.js?v=7\\" data-site=\\"slug-\${d%.com}\\" defer></script>"; } > "$out" ;;
esac
printf 200
`, { mode: 0o755 });
  const script = new URL("../bridge/uptime.sh", import.meta.url).pathname;
  const list = fs.readFileSync(script, "utf8").match(/<<'EOF'\n([\s\S]*?)\nEOF/)[1];
  fs.writeFileSync(path.join(dir, "numbers"), list + "\n");
  const r = spawnSync("bash", [script], { env: { PATH: `${dir}:${process.env.PATH}`, NUMBERS: path.join(dir, "numbers"), CHATS: path.join(dir, "chats.txt") }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ok: suncoastfloors\.com \(note: no chat on the home page\)/);
  assert.match(r.stdout, /^ok: smctowing\.com$/m);
  const chats = fs.readFileSync(path.join(dir, "chats.txt"), "utf8").trim().split("\n");
  assert.equal(chats.length, list.split("\n").length - 1);
  assert.ok(chats.includes("slug-smctowing=https://smctowing.com"));
});
