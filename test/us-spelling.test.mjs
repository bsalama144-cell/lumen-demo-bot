// Every prospect is in the US, so the words on his demo are spelled the way he spells them. On 2026-12-22, 32 of the 395 live
// demos had a British spelling in our own words ("A neighbourhood tire shop"), because the prompt itself was written that way.
import test from "node:test";
import assert from "node:assert/strict";
import { check } from "../scripts/fastcheck.mjs";
import { PROMPT } from "../scripts/fast-schema.mjs";
import { usSpelling } from "../scripts/fast-rules.mjs";
import { PROFILE, ANSWER } from "./helpers/fixture.mjs";

const withAnswer = (f) => { const a = structuredClone(ANSWER); f(a); return a; };

test("British spelling in Claude's words reaches the page in US spelling, capitals as they were", () => {
  const a = withAnswer((x) => {
    x.hero.h1 = "Your Neighbourhood Plumber in {PLACE}";
    x.hero.h1_em = "Neighbourhood";
    x.hero.sub = "We match the colour of your trim. NEIGHBOURS call us first.";
    x.about.heading = "A neighbourhood [plumbing] shop";
    x.services.items[0].bullets[0] = "Two-storey homes, mould and fibreglass";
  });
  const r = check(a, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.hero.h1, "Your Neighborhood Plumber in {PLACE}");
  assert.equal(r.answer.hero.h1_em, "Neighborhood");
  assert.equal(r.answer.hero.sub, "We match the color of your trim. NEIGHBORS call us first.");
  assert.equal(r.answer.about.heading, "A neighborhood [plumbing] shop");
  assert.equal(r.answer.services.items[0].bullets[0], "Two-story homes, mold and fiberglass");
  assert.deepEqual(r.dropped, []);
});

test("names, notes and the answer that was handed in stay as they were", () => {
  const a = withAnswer((x) => { x.keep_off_names = ["Colourman"]; x.flags = ["The owner writes colour"]; x.trade = "Colour matching & drains"; });
  const r = check(a, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.trade, "Color matching & drains");
  assert.deepEqual(r.answer.keep_off_names, ["Colourman"]);
  assert.deepEqual(r.answer.flags, ["The owner writes colour"]);
  assert.equal(a.trade, "Colour matching & drains");
});

test("the usual trade words change", () => {
  for (const [was, now] of [
    ["discoloured siding", "discolored siding"], ["Pet odours", "Pet odors"], ["favourite", "favorite"], ["labour", "labor"],
    ["We specialise in customised, modernised kitchens", "We specialize in customized, modernized kitchens"],
    ["Specialising in sanitisation", "Specializing in sanitization"], ["Winterising sprinklers", "Winterizing sprinklers"],
    ["Tyres and kerbs", "Tires and curbs"], ["aluminium gutters", "aluminum gutters"], ["centred, in the centre", "centered, in the center"],
    ["both storeys", "both stories"], ["Mouldy grout", "Moldy grout"], ["Snow ploughing", "Snow plowing"], ["draughty windows", "drafty windows"],
    ["a cosy porch", "a cozy porch"], ["Enquire by phone, or send an enquiry", "Inquire by phone, or send an inquiry"], ["whilst you wait", "while you wait"],
  ]) assert.equal(usSpelling(was), now);
});

test("US words, look-alikes and place names stay as they are", () => {
  for (const s of [
    "Four hours on your tour, pour the contour", "Drain specialists and a mini split specialist", "Key fobs programmed", "Grey tile",
    "Crown moulding", "Rockville Centre", "Harbour Island", "A promise, an exercise, a franchise", "Metered parking", "Our glamour shots", "{NAME} in {PLACE}",
  ]) assert.equal(usSpelling(s), s);
});

test("the prompt asks for US spelling and is written in it", () => {
  assert.match(PROMPT, /US spelling/);
  assert.equal(usSpelling(PROMPT), PROMPT);
});
