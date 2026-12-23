// A demo borrows a picture from the library (scripts/library.mjs) only when it was drawn for the same trade. Until
// 2026-12-23 the top of the page and the about section took any picture of the trade's family, and a family is wide:
// "repair" and "window" put diesel, boat and tint shops in with the drywall pictures, so a diesel shop's about section
// showed buckets of plaster. With nothing of its own trade a page has one drawn, or keeps its plain ground.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import * as library from "../scripts/library.mjs";
import { ROOT, makeFixture, demoBuild, runNode } from "./helpers/fixture.mjs";

const WORK = path.join(ROOT, "work/test-own-trade");

// a library with one picture for each [family, kind, title], each file different so each gets its own id
let made = 0;
async function store(dir, pictures) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const lib = library.load(dir);
  for (const [fam, kind, title] of pictures) {
    const src = path.join(WORK, `picture-${++made}.webp`);
    await sharp({ create: { width: 768, height: 512, channels: 3, background: { r: made * 9, g: 90, b: 160 } } }).webp().toFile(src);
    library.add(lib, fam, kind, title, "", src, "another demo");
  }
  library.save(lib);
  return library.load(dir);
}
const borrow = (lib, kind, trade, category = "") => library.match(lib, library.family(`${trade} ${category}`), kind, trade, 0, new Set())?.title ?? null;

test("a picture drawn for another trade never lands on a demo, at the top or in the about section", async () => {
  const lib = await store(path.join(WORK, "other-trades"), ["hero", "about"].flatMap((kind) => [
    ["home", kind, "drywall & plaster repair"], ["home", kind, "Handyman & home repair"], ["auto", kind, "mobile auto glass"],
    ["auto", kind, "24/7 mobile truck repair"], ["pressure", kind, "Trash bin cleaning"], ["moving", kind, "moving & storage"]]));
  for (const [trade, category] of [["24/7 mobile diesel repair", "Car repair and maintenance service"], ["mobile window tinting", "Window tinting service"],
    ["mobile boat repair", "Boat repair shop"], ["mobile car detailing", "Car detailing service"], ["mobile tire service", "Tire shop"],
    ["window cleaning", "Window cleaning service"], ["pressure washing", "Pressure washing service"], ["shed moving & grading", "Mover"]]) {
    for (const kind of ["hero", "about"]) assert.equal(borrow(lib, kind, trade, category), null, `${trade}, ${kind}`);
  }
});

test("a demo still borrows a picture drawn for its own trade", async () => {
  const lib = await store(path.join(WORK, "own-trade"), [["auto", "hero", "24/7 mobile truck repair"], ["hvac", "about", "heating and cooling"],
    ["home", "about", "drywall & plaster repair"], ["electrical", "hero", "24/7 electrician"]]);
  assert.equal(borrow(lib, "hero", "mobile truck repair", "Truck repair shop"), "24/7 mobile truck repair");
  assert.equal(borrow(lib, "about", "heating & cooling repair", "HVAC contractor"), "heating and cooling");
  assert.equal(borrow(lib, "about", "drywall repair", "Dry wall contractor"), "drywall & plaster repair");
  assert.equal(borrow(lib, "hero", "electrician", "Electrician"), "24/7 electrician");
});

test("a drawn picture that shows nothing of its trade is never used again, not even by that trade", async () => {
  const dir = path.join(WORK, "wrong"), lib = await store(dir, [["auto", "about", "mobile auto glass"]]);
  assert.equal(borrow(lib, "about", "mobile auto glass", "Auto glass shop"), "mobile auto glass");
  lib.index[0].id = "82c9e9263614"; // the real picture's id: a machine that does not exist, on 9 demos by 2026-12-22
  assert.equal(borrow(lib, "about", "mobile auto glass", "Auto glass shop"), null);
});

// aiart.mjs as the ship job runs it, on a shop with no photo for the top of the page or the about section, with
// Cloudflare's free drawing used up (test/fixtures/fake-cf.mjs) and one picture of each kind in the library
async function shipPictures(name, title) {
  const dir = path.join(WORK, name), fast = path.join(dir, "work/fast"), lib = path.join(dir, "library-store");
  fs.rmSync(dir, { recursive: true, force: true });
  await makeFixture(dir);
  demoBuild(ROOT, dir);
  const file = path.join(fast, "answer.json"), a = JSON.parse(fs.readFileSync(file, "utf8"));
  a.hero = { ...a.hero, photo: 0, alt: "", scene: "copper water lines along a clean basement wall", stock: "basement pipes" };
  a.about = { ...a.about, photo: 0, alt: "", photo2: 0, alt2: "", stock: "plumbing tools" };
  fs.writeFileSync(file, JSON.stringify(a));
  await store(lib, [["plumbing", "hero", title], ["plumbing", "about", title]]);
  const r = runNode(path.join(ROOT, "scripts/aiart.mjs"), [fast, lib, dir], { cwd: dir, env: {
    NODE_OPTIONS: `--import=${pathToFileURL(path.join(ROOT, "test/fixtures/fake-cf.mjs")).href}`, FAKE_CF: "used",
    CF_AI_TOKEN: "not-a-real-token", CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    HF_TOKEN: undefined, MODAL_LOGO_URL: undefined, MODAL_LOGO_TOKEN: undefined, AIART_FORCE_MODAL: undefined } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { log: r.stdout + r.stderr, pictures: ["hero.webp", "about.webp"].filter((f) => fs.existsSync(path.join(fast, "ai", f))) };
}

test("the ship step: a plumber takes nothing from a septic company's pictures, and takes a plumber's", async () => {
  const other = await shipPictures("ship-other", "septic tank pumping");
  assert.deepEqual(other.pictures, [], other.log);
  const own = await shipPictures("ship-own", "drain & plumbing service");
  assert.deepEqual(own.pictures, ["hero.webp", "about.webp"], own.log);
});
