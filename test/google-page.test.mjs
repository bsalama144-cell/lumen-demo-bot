// The backup for the paid Google reader (scripts/gpage.mjs): the facts and reviews a visitor sees on the business's own
// Google page, in the shape the paid reader gives, so a demo is still built when the month's free credit is used up.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { ROOT, needChrome } from "./helpers/fixture.mjs";
import { dataFrom, placeIn, profileOf, readFacts } from "../scripts/gpage.mjs";
import { facts, reviewList } from "../scripts/facts.mjs";

const DAYS = ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Monday"]; // Google starts at today
const day = (d, hours, note) => [d, 1, [2026, 12, 22], hours.map((h) => [h, [[8], [17]]]), 0, 1, ...(note ? [note] : [])];
const HOURS = DAYS.map((d) => day(d, d === "Sunday" ? ["Closed"] : d === "Saturday" ? ["8 AM–12 PM", "1–5 PM"] : ["8 AM–5 PM"],
  d === "Friday" ? ["Christmas might affect these hours", "Christmas", 2] : null));
// the list Google puts in the page: places in it are fixed numbers, and most are empty
const listOf = (at) => { const a = Array(Math.max(...Object.keys(at).map(Number)) + 1).fill(null); for (const [i, v] of Object.entries(at)) a[i] = v; return a; };
const SHOP = {
  2: ["120 Main St", "Dayton, OH 45402"], 7: ["https://harborline.example/", "harborline.example"], 9: [null, null, 39.7589, -84.1916],
  11: "Harborline Plumbing & Drain", 13: ["Plumber", "Drainage service"], 78: "ChIJfixture0000000000000000",
  153: [[["a", "water heater", null, [null, null, null, null, 4, 1]], ["b", "drain", null, [null, null, null, null, 3, 1]]]],
  154: [["Family plumbing shop in Dayton."]], 178: [["(937) 555-0142", [["(937) 555-0142", 1]], null, "+19375550142"]],
  183: [[], [null, "120 Main St", "120 Main St", "Dayton", "45402", "Ohio", "US"]], 203: [HOURS, [HOURS[0]]],
};
const block = (place) => `)]}'\n${JSON.stringify([null, null, null, null, null, null, place])}`;
const REVIEWS = [{ name: "Maria Lopez", stars: 5, text: "Fixed our water heater.", responseFromOwnerText: "Thank you Maria" }];

test("a shop's page gives the same facts the paid reader gives", () => {
  const p = profileOf(placeIn(["{}", block(listOf(SHOP))]), REVIEWS);
  const F = facts(p);
  assert.equal(F.name, "Harborline Plumbing & Drain");
  assert.equal(F.placeId, "ChIJfixture0000000000000000");
  assert.deepEqual(F.categories, ["Plumber", "Drainage service"]);
  assert.equal(F.address, "120 Main St, Dayton, OH 45402");
  assert.deepEqual([F.street, F.city, F.state, F.postalCode, F.serviceArea], ["120 Main St", "Dayton", "OH", "45402", false]);
  assert.equal(F.phoneTel, "+19375550142");
  assert.equal(F.website, "https://harborline.example/");
  assert.equal(F.description, "Family plumbing shop in Dayton.");
  assert.deepEqual([F.lat, F.lng], [39.7589, -84.1916]);
  assert.deepEqual(F.hoursLines, ["Mon to Fri: 8 AM to 5 PM", "Sat: 8 AM to 12 PM, 1 to 5 PM", "Sun: Closed"]);
  assert.deepEqual(F.tagCounts, [{ title: "water heater", count: 4 }, { title: "drain", count: 3 }]);
  assert.deepEqual(reviewList(p).map((r) => [r.first, r.stars, r.text, r.reply]), [["Maria", 5, "Fixed our water heater.", "Thank you Maria"]]);
});

test("a business that hides its address stays without one, wherever Google keeps the rest of the list", () => {
  // Google writes the far end of a mostly empty list as an object, keyed by place + 1
  const near = Object.fromEntries(Object.entries(SHOP).filter(([i]) => ![2, 153, 154, 178, 183, 203].includes(Number(i))));
  const place = [...listOf(near).slice(0, 79), Object.fromEntries([153, 154, 178, 203].map((i) => [String(i + 1), SHOP[i]]))];
  const F = facts(profileOf(placeIn([block(place)]), []));
  assert.deepEqual([F.serviceArea, F.address, F.street, F.city, F.state], [true, "", "", "", ""]);
  assert.equal(F.phoneTel, "+19375550142");
  assert.equal(F.placeId, "ChIJfixture0000000000000000");
  assert.equal(F.hoursLines[0], "Mon to Fri: 8 AM to 5 PM");
  assert.equal(F.tags.length, 2);
});

test("a page with only a name, a number and a place id still gives a profile", () => {
  const F = facts(profileOf(placeIn([block(listOf({ 11: "Harborline", 78: "ChIJfixture0000000000000000", 178: [["(937) 555-0142"]] }))]), []));
  assert.equal(F.phoneTel, "+19375550142");
  assert.equal(F.hours, null);
  assert.deepEqual(F.categories, []);
});

test("nothing that is not a business page is taken for one", () => {
  assert.equal(placeIn([]), null);
  assert.equal(placeIn(["not json", ")]}'\n[1,2]", ")]}'\n{broken", block(listOf({ 11: 7 })), block(listOf({ 11: "A list of plumbers" }))]), null);
});

// a stand-in for the page: the data block, the tabs, and reviews that open and close as Google's do
const PAGE = (place) => `<!doctype html><title>Harborline - Google Maps</title><h1>Harborline Plumbing &amp; Drain</h1>
<button role="tab" aria-label="Overview of Harborline">Overview</button><button role="tab" aria-label="Reviews for Harborline" onclick="document.getElementById('r').hidden=false;document.getElementById('r').innerHTML=R">Reviews</button><div id="r" hidden></div>
<script>window.APP_INITIALIZATION_STATE=[null,null,null,{ab:[null,null,")]}'\\n[]",${JSON.stringify(block(place)).replace(/</g, "\\u003c")}]}];
const card=(id,name,stars,body,reply)=>'<div data-review-id="'+id+'" aria-label="'+name+'"><button data-review-id="'+id+'" aria-label="Photo of '+name+'"></button><span role="img" aria-label="'+stars+'"></span>'+body+(reply?'<div><div><span>Response from the owner</span> <span>a day ago</span></div><div lang="en">'+reply+'</div></div>':'')+'</div>';
const long=(id,cut,all)=>'<div id="'+id+'" lang="en"><span>'+cut+'</span><span><button aria-label="See more" aria-expanded="false" onclick="this.closest(\\'[lang]\\').innerHTML=\\'<span>'+all+'</span>\\'">More</button></span></div>';
const R=card("1","Maria Lopez","5 stars",long("a","Fixed our water heater and…","Fixed our water heater and<br>cleaned up after."),"Thank you Maria")
+card("2","Derek Hall","4 stars",'<div lang="en"><span>Cleared the drain.</span><span> …</span><div><div>Price assessment</div><div>Great price</div></div></div>')
+card("3","No Words","5 stars","","Thanks for the stars")
+card("4","Ana Ruiz","5 stars",'<div lang="es"><span>Great work</span></div><div>Translated by Google <button onclick="this.closest(\\'[aria-label]\\').querySelector(\\'[lang]\\').textContent=\\'Muy buen trabajo\\';this.parentElement.remove()">See original (Spanish)</button></div>')
+card("6","Cut Short","5 stars",'<div lang="en"><span>Came out the same day …</span></div>')
+card("5","Stuck Open","5 stars",'<div lang="en"><span>This one never opens…</span><span><button aria-label="See more" aria-expanded="false">More</button></span></div>');</script>`;

test("the facts and the reviews are read off the page, whole and in the customers' own words", async (t) => {
  if (!needChrome(t)) return;
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE(listOf(SHOP)));
    const p = await readFacts(page, []);
    assert.equal(p.title, "Harborline Plumbing & Drain");
    assert.equal(p.placeId, "ChIJfixture0000000000000000");
    assert.deepEqual(p.reviews, [
      { name: "Maria Lopez", stars: 5, text: "Fixed our water heater and\ncleaned up after.", responseFromOwnerText: "Thank you Maria" },
      { name: "Derek Hall", stars: 4, text: "Cleared the drain.", responseFromOwnerText: "" },
      { name: "Ana Ruiz", stars: 5, text: "Muy buen trabajo", responseFromOwnerText: "" },
    ]);
  } finally { await browser.close(); }
});

test("the facts may also come in a file the page asks for, and a page without a reviews tab still gives them", async (t) => {
  if (!needChrome(t)) return;
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.route("https://google.example/**", (r) => (r.request().url().includes("/maps/preview/place?")
      ? r.fulfill({ contentType: "application/json", body: block(listOf(SHOP)) })
      : r.fulfill({ contentType: "text/html", body: '<h1>Harborline</h1><script>setTimeout(() => fetch("/maps/preview/place?hl=en"), 300)</script>' })));
    const data = dataFrom(page);
    await page.goto("https://google.example/maps/place/harborline");
    const p = await readFacts(page, data);
    assert.equal(p.title, "Harborline Plumbing & Drain");
    assert.deepEqual(p.reviews, []);
    assert.equal(await readFacts(page, [], 300), null);
  } finally { await browser.close(); }
});

// the whole visit (scripts/gphotos.mjs), as the workflow runs it, against a stand-in page on this machine
async function visit(html) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "visit-"));
  const server = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(html); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = await new Promise((r) => execFile(process.execPath, [path.join(ROOT, "scripts/gphotos.mjs"), `http://127.0.0.1:${server.address().port}/maps?cid=1`],
    { cwd, env: { ...process.env, NODE_OPTIONS: `--import=${path.join(ROOT, "test/fixtures/fake-photos.mjs")}` } }, (e, stdout, stderr) => r({ code: e ? e.code : 0, stdout, stderr })));
  server.close();
  const read = (f) => (fs.existsSync(path.join(cwd, f)) ? JSON.parse(fs.readFileSync(path.join(cwd, f), "utf8")) : null);
  return { ...out, profile: read("work/gprofile.json"), photos: read("work/gphotos.json"), files: fs.readdirSync(path.join(cwd, "work/gphotos")) };
}
const PHOTOS = ["a", "b"].map((x) => `<button aria-label="Photo of Harborline"><img src="https://lh3.googleusercontent.com/p/${x}=w400"></button>`).join("");

test("one visit saves the photos and the facts, and neither one is lost when the other is not there", async (t) => {
  if (!needChrome(t)) return;
  const page = PAGE(listOf(SHOP));
  const [both, noFacts, noPhotos] = await Promise.all([visit(page + PHOTOS), visit(`<h1>Harborline</h1>${PHOTOS}`), visit(page)]);
  assert.equal(both.code, 0, both.stderr);
  assert.equal(both.photos.photos.length, 2);
  assert.deepEqual(both.files.sort(), ["photo-1.jpg", "photo-2.jpg"]);
  assert.equal(both.profile.title, "Harborline Plumbing & Drain");
  assert.equal(both.profile.reviews.length, 3);
  assert.match(both.stdout.trim().split("\n").pop(), /2 found, 2 downloaded.*facts read, 3 reviews/);
  assert.equal(noFacts.files.length, 2);
  assert.equal(noFacts.profile, null);
  assert.match(noFacts.stdout.trim().split("\n").pop(), /2 found, 2 downloaded.*facts not read/);
  assert.equal(noPhotos.files.length, 0);
  assert.equal(noPhotos.profile.title, "Harborline Plumbing & Drain");
});

const use = (profile) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "gpage-"));
  fs.mkdirSync(path.join(cwd, "work"));
  if (profile) fs.writeFileSync(path.join(cwd, "work/gprofile.json"), JSON.stringify(profile));
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/gpage.mjs"), "use"], { cwd, encoding: "utf8" });
  return { ...r, made: fs.existsSync(path.join(cwd, "work/profile.json")) ? JSON.parse(fs.readFileSync(path.join(cwd, "work/profile.json"), "utf8")) : null };
};

test("when the paid reader gave nothing, the build goes on with the page's facts and says so", () => {
  const profile = profileOf(placeIn([block(listOf(SHOP))]), REVIEWS);
  const r = use(profile);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.made, JSON.parse(JSON.stringify(profile)));
  assert.match(r.stdout, /^::warning title=Google reader::.*1 review/m);
});

test("without the page's facts, or without a place id or a phone number, the build stops and says why", () => {
  for (const [p, why] of [[null, /no facts/], [{ title: "Harborline", phone: "(937) 555-0142" }, /place id/], [{ title: "Harborline", placeId: "ChIJx" }, /phone/]]) {
    const r = use(p);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, why);
    assert.equal(r.made, null);
  }
});
