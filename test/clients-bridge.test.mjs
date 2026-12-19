// The client sites bridge (bridge/mirror.mjs, .github/workflows/clients-bridge.yml): until 1 Jan 2027 lumen-clients'
// own Actions cannot run, so only the files already live on client sites are copied to this public repo and deployed
// from here. These tests pin down that nothing private of lumen-clients can ride along.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mirrorTree, refuseSecrets, SCRIPTS } from "../bridge/mirror.mjs";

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
