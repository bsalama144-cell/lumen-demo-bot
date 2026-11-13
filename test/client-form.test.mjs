import test from "node:test";
import assert from "node:assert/strict";
import { cleanForm, domainOf, numbersIn, pageSlugs } from "../scripts/client-form.mjs";

test("domainOf keeps a plain domain and nothing else", () => {
  assert.equal(domainOf("HTTPS://WWW.Site.com/"), "site.com");
  assert.equal(domainOf("https://www.Harborline-Plumbing.example/"), "harborline-plumbing.example");
  assert.equal(domainOf("joes plumbing dot com"), "");
  assert.equal(domainOf("I want joesplumbing"), "");
  assert.equal(domainOf("site.com/contact"), "");
  assert.equal(domainOf(""), "");
});
test("numbersIn reads digits and number words", () => {
  assert.deepEqual([...numbersIn("Mon-Fri 07:30 to six, noon Sat")].sort(), ["12", "30", "6", "7"]);
});
test("cleanForm fills gaps, trims, and stops on a very long answer", () => {
  const f = cleanForm({ hours_areas: "  9 to 5 ", photos: ["https://a/b.jpg", "ftp://x", 7] });
  assert.deepEqual(f, { hours_areas: "9 to 5", locations: "", services: "", web_address: "", anything_else: "", photos: ["https://a/b.jpg"] });
  assert.throws(() => cleanForm({ services: "x".repeat(6001) }), /his services answer is longer than 6,000 characters/);
  assert.deepEqual(cleanForm(null).photos, []);
});
test("pageSlugs are url safe, unique and never a reserved folder", () => {
  assert.deepEqual(pageSlugs(["AC repair", "A/C Repair", "Review", "Tile & stone"]), ["ac-repair", "a-c-repair", "review-2", "tile-and-stone"]);
  assert.deepEqual(pageSlugs(["Leak repair", "Leak repair"]), ["leak-repair", "leak-repair-2"]);
});
