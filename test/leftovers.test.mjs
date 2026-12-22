// The first demos were copied from Joe Towing's site, so the ship job stops a page that still carries his words
// (scripts/postprocess.mjs). His city is Louisville, and most leads reach GoHighLevel without a city: on 2026-12-22 a
// Louisville tow company said yes and its demo was stopped for naming its own city. A word is a leftover only when it is not
// the business's own. Every business here is made up.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, runNode } from "./helpers/fixture.mjs";

const page = (words, phone) => `<!DOCTYPE html><html lang="en"><head><meta name="robots" content="noindex"><title>${words}</title></head>
<body><p>${words}</p><a href="tel:${phone}">Call</a><section id="feedback"></section></body></html>`;

// the finished site and the business's Google profile, checked the way the ship job checks them
function ship({ words, profile, env }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "leftovers-"));
  const site = path.join(tmp, "harborline"), args = [site, "harborline"];
  fs.mkdirSync(path.join(site, "review"), { recursive: true });
  for (const f of ["index.html", "review/index.html"]) fs.writeFileSync(path.join(site, f), page(words, env.PHONE));
  if (profile) {
    args.push(path.join(tmp, "profile.json"));
    fs.writeFileSync(args[2], JSON.stringify(profile));
  }
  const r = runNode(path.join(ROOT, "scripts/postprocess.mjs"), args, { env: { CLIENT_MODE: undefined, WEB3FORMS_DEMO_KEY: "testkey", CITY: "", BUSINESS_NAME: "", ...env } });
  fs.rmSync(tmp, { recursive: true, force: true });
  return r;
}

test("a Louisville business may name its own city when GoHighLevel has none for it", () => {
  const r = ship({
    words: "24/7 Towing in Louisville, KY. Call (502) 555-0142",
    profile: { title: "Harborline Towing", address: "100 Main St, Louisville, KY 40202", city: "Louisville", phone: "(502) 555-0142" },
    env: { BUSINESS_NAME: "Harborline Towing", PHONE: "+15025550142" },
  });
  assert.equal(r.status, 0, r.stderr);
});

test("a business in the next town may show what its own customers wrote about Louisville", () => {
  const r = ship({
    words: "Towing in New Albany, IN. “They drove me home to Louisville.”",
    profile: { title: "Harborline Towing", city: "New Albany", phone: "(812) 555-0142", reviews: [{ name: "Maria", text: "They drove me home to Louisville." }] },
    env: { BUSINESS_NAME: "Harborline Towing", CITY: "New Albany", PHONE: "+18125550142" },
  });
  assert.equal(r.status, 0, r.stderr);
});

test("a business may carry its own name, whatever older build shares a word with it", () => {
  for (const name of ["Wagner Harborline Plumbing", "Harborline Power House Electric", "Harborline Premium Restoration", "Big Joe Towing of Harborline"]) {
    const words = `${name} in Dayton, OH. https://demo.lumennyc.studio/${name.toLowerCase().replaceAll(" ", "")}/`;
    const env = { BUSINESS_NAME: name, CITY: "Dayton", PHONE: "+19375550142" };
    for (const profile of [{ title: name, city: "Dayton" }, null]) {
      const r = ship({ words, profile, env });
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    }
  }
});

test("the same words still stop the page of a business they do not belong to", () => {
  const words = "Joe Towing, joetowing, (502) 702-6706, Louisville, Wagner, Power House, Premium Restoration, took really good care of my car";
  const profile = { title: "Harborline Plumbing", address: "Dayton, OH", city: "Dayton", phone: "(937) 555-0142", reviews: [{ name: "Maria", text: "Fixed our drain." }] };
  for (const p of [profile, null]) {
    const r = ship({ words, profile: p, env: { BUSINESS_NAME: "Harborline Plumbing", CITY: "Dayton", PHONE: "+19375550142" } });
    assert.equal(r.status, 1);
    for (const word of [/joe\\s\*towing/, /joetowing/, /502\[/, /\\\(502\\\)/, /louisville/, /wagner/, /power house/, /premium restoration/, /took really good care/]) {
      assert.match(r.stderr, new RegExp(`index\\.html matches .*${word.source}`), String(word));
    }
  }
});

test("both builds hand the business's Google profile to the ship job, and the check gets it", () => {
  const y = fs.readFileSync(path.join(ROOT, ".github/workflows/build-demo.yml"), "utf8");
  const pack = y.slice(y.indexOf("- name: Package only what ship needs"), y.indexOf("- uses: actions/upload-artifact@v4", y.indexOf("- name: Package only what ship needs")));
  const copied = pack.indexOf("cp work/profile.json handoff/profile.json");
  assert.ok(copied > 0 && copied < pack.indexOf('if [ "$FAST" = "true" ]'), "the profile is packed before the two builds part ways");
  assert.match(y, /node scripts\/postprocess\.mjs "stage\/\$SLUG" "\$SLUG" incoming\/handoff\/profile\.json /);
});
