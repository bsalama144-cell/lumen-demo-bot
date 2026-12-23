// The fast prompt and the fast checks must agree on where a claim (free estimates, years, licensed...) counts as shown:
// the owner's own description or Google's review tags. When they disagreed, Claude followed the prompt, the checks threw
// the fast answer away and the prospect got the old agent-built page (Eugene Handyman, MD Property Solutions, 2026-11-20/21:
// "free estimate" on a business card or flyer; American West Roofing: "for 30 remarkable years" in the description).
import test from "node:test";
import assert from "node:assert/strict";
import { check } from "../scripts/fastcheck.mjs";
import { PROMPT } from "../scripts/fast-schema.mjs";
import { shownClaims, textProblems } from "../scripts/fast-rules.mjs";
import { PROFILE, ANSWER } from "./helpers/fixture.mjs";

const withAnswer = (f) => { const a = structuredClone(ANSWER); f(a); return a; };
const withDescription = (d) => ({ ...PROFILE, ownerDescription: d });

test("a free estimate heading the profile does not show becomes Get a quote, and the fast build stays on", () => {
  const a = withAnswer((x) => { x.form.heading = "Get a free estimate"; x.form.free = true; });
  const r = check(a, PROFILE, 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.form.heading, "Get a quote");
  assert.equal(r.answer.form.free, false);
  assert.ok(r.dropped.some((d) => /^form\.heading/.test(d)), r.dropped.join("; "));
});

test("a free estimate heading the owner's description shows is kept", () => {
  const a = withAnswer((x) => { x.form.heading = "Get a free estimate"; x.form.free = true; });
  const r = check(a, withDescription(`${PROFILE.ownerDescription} Free estimates on every job.`), 8);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.answer.form.heading, "Get a free estimate");
  assert.deepEqual(r.dropped, []);
});

test("claims the owner's description shows with a word or two in between count as shown", () => {
  assert.ok(shownClaims("the premier destination for exceptional service for 30 remarkable years").has("years in business"));
  assert.ok(shownClaims("We have served over 500 happy customers").has("jobs completed"));
  assert.ok(shownClaims("We offer free in-home estimates").has("free estimates"));
  assert.ok(!shownClaims("Family plumbing shop in Dayton.").has("years in business"));
});

test("years the owner's description shows pass in Claude's words; years it does not show still fail", () => {
  const a = withAnswer((x) => { x.about.lead = "We are a plumbing crew with 30 years of work behind us."; });
  const shown = check(a, withDescription("Family plumbing shop in Dayton, fixing leaks for 30 remarkable years."), 8);
  assert.equal(shown.ok, true, shown.errors.join("; "));
  const unshown = check(a, PROFILE, 8);
  assert.equal(unshown.ok, false);
  assert.match(unshown.errors.join("; "), /about\.lead: years in business/);
});

test("the prompt lets claims come only from the owner's description or the review tags, never from photos or logos", () => {
  const rule = PROMPT.split("\n").find((l) => l.startsWith("- Only what the profile shows."));
  assert.ok(rule, "the claims rule is in the prompt");
  assert.match(rule, /owner's own description or the review tags/);
  assert.match(rule, /never count/);
  const form = PROMPT.split("\n").find((l) => l.startsWith("- form:"));
  assert.match(form, /only if the owner's description or the review tags say free estimates/);
  assert.doesNotMatch(PROMPT, /logo or photo the owner made|description, logo or photos/);
});

// 22 Dec 2026, a tire shop: "Tires for your car, truck or [SUV]" was taken for a blank nobody filled, twice, so its fast
// answer was thrown away. The prompt asks for one bracketed word in a heading, and some of those are capitals by nature.
test("a heading's bracketed word may be capitals by nature", () => {
  for (const word of ["SUV", "HVAC", "RV", "AC", "ATV"]) {
    const a = withAnswer((x) => { x.services.heading = `We look after your [${word}]`; });
    const r = check(a, PROFILE, 8);
    assert.equal(r.ok, true, r.errors.join("; "));
    assert.equal(r.answer.services.heading, `We look after your [${word}]`);
  }
});

test("a blank nobody filled still stops the words", () => {
  for (const s of ["Plumbing in [CITY]", "Call [NAME] today", "[TOWN]", "[AREA] and nearby", "Call [PHONE]", "Ask [BUSINESS NAME]", "In [CITY_NAME]", "Hi {{name}}"]) {
    assert.deepEqual(textProblems(s, []), ["empty or placeholder"], s);
  }
});
