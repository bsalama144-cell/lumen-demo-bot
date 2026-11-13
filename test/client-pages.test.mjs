import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteProblems } from "../scripts/client-checks.mjs";
import { ROOT, SLUG, PROFILE, clientBuild, runNode, needChrome } from "./helpers/fixture.mjs";

const fresh = (name) => { const d = path.join(ROOT, "work", name); fs.rmSync(d, { recursive: true, force: true }); return d; };

test("each service gets its own page with the service and the town in title and heading", async (t) => {
  const dir = fresh("test-pages");
  const b = clientBuild(dir);
  assert.deepEqual(b.site.pages, ["water-heater-repair", "drain-cleaning", "leak-repair"]);
  const page = fs.readFileSync(path.join(b.out, "water-heater-repair/index.html"), "utf8");
  assert.match(page, /<title>Water heater repair in Dayton, OH \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.match(page, /<h1>Water heater repair in Dayton, OH<\/h1>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/harborline-plumbing\.example\/water-heater-repair\/">/);
  assert.match(page, /href="\.\.\/#faq"/);
  assert.match(page, /href="#request"/);
  assert.match(page, /href="\.\.\/drain-cleaning\/"/);
  assert.match(page, /LUMEN-MARKER quote-form:/);
  assert.doesNotMatch(page, /noindex/);
  const home = fs.readFileSync(path.join(b.out, "index.html"), "utf8");
  assert.match(home, /<li><a href="water-heater-repair\/">Water heater repair<\/a><\/li>/);
  const map = fs.readFileSync(path.join(b.out, "sitemap.xml"), "utf8");
  assert.deepEqual([...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), ["https://harborline-plumbing.example/", "https://harborline-plumbing.example/water-heater-repair/", "https://harborline-plumbing.example/drain-cleaning/", "https://harborline-plumbing.example/leak-repair/"]);
  assert.doesNotMatch(map, /review/);
  assert.deepEqual(siteProblems(b.out, b.site), []);
  const env = needChrome(t) ? {} : { SKIP_BROWSER: "1" };
  const v = runNode(path.join(ROOT, "scripts/client-verify.mjs"), [path.dirname(b.out), SLUG, path.join(b.fast, "site.json")], { cwd: dir, env });
  assert.equal(v.status, 0, v.stderr);
});

test("a listing with no town: pages carry no town and nothing demands one", async () => {
  const b = clientBuild(fresh("test-pages-notown"), { profile: { ...PROFILE, city: "", address: "Ohio" } });
  const page = fs.readFileSync(path.join(b.out, "leak-repair/index.html"), "utf8");
  assert.match(page, /<h1>Leak repair<\/h1>/);
  assert.match(page, /<title>Leak repair \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.equal(b.site.city, "");
  assert.deepEqual(siteProblems(b.out, b.site), []);
});

test("a missing or mistitled service page is caught", async () => {
  const b = clientBuild(fresh("test-pages-bad"));
  const f = path.join(b.out, "drain-cleaning/index.html");
  const html = fs.readFileSync(f, "utf8");
  fs.writeFileSync(f, html.replace(/<title>[^<]*<\/title>/, "<title>Plumbing in Dayton, OH | Harborline Plumbing &amp; Drain</title>"));
  assert.match(siteProblems(b.out, b.site).join(" | "), /drain-cleaning\/index\.html title does not name/);
  fs.writeFileSync(f, html.replace(/<h1>[^<]*<\/h1>/, "<h1>Drain cleaning</h1>"));
  assert.match(siteProblems(b.out, b.site).join(" | "), /drain-cleaning\/index\.html heading does not name/);
  fs.writeFileSync(f, html);
  fs.rmSync(path.join(b.out, "leak-repair"), { recursive: true });
  assert.match(siteProblems(b.out, b.site).join(" | "), /leak-repair/);
});

test("the canonical tags and the sitemap must match his web address, or be absent without one", async () => {
  const b = clientBuild(fresh("test-pages-canon"));
  const map = path.join(b.out, "sitemap.xml");
  const xml = fs.readFileSync(map, "utf8");
  fs.writeFileSync(map, xml.replace(/\s*<url><loc>[^<]*leak-repair\/<\/loc><\/url>/, ""));
  assert.match(siteProblems(b.out, b.site).join(" | "), /sitemap\.xml/);
  fs.writeFileSync(map, xml);
  const f = path.join(b.out, "leak-repair/index.html");
  const html = fs.readFileSync(f, "utf8");
  fs.writeFileSync(f, html.replace(/<link rel="canonical"[^>]*>/, ""));
  assert.match(siteProblems(b.out, b.site).join(" | "), /leak-repair\/index\.html has no canonical tag for its own address/);
  fs.writeFileSync(f, html);
  assert.deepEqual(siteProblems(b.out, b.site), []);
  const none = { ...b.site, domain: "" };
  const p = siteProblems(b.out, none).join(" | ");
  assert.match(p, /sitemap\.xml must not ship without his web address/);
  assert.match(p, /index\.html has a canonical tag but he has no web address/);
});
