import test from "node:test";
import assert from "node:assert/strict";
import { check, validate } from "../scripts/fastcheck.mjs";
import { CLIENT_SCHEMA, CLIENT_PROMPT } from "../scripts/client-schema.mjs";
import { PROMPT } from "../scripts/fast-schema.mjs";
import { checkClient, verifyClientFacts, claimNumberProblems, draftNote } from "../scripts/client-check.mjs";
import { cleanForm, numbersIn } from "../scripts/client-form.mjs";
import { PROFILE, ANSWER, FORM, clientAnswer } from "./helpers/fixture.mjs";

const form = cleanForm(FORM);
const EMPTY = cleanForm({});

test("the client fixture answer fits the client shape and the prompt grows by the addendum", () => {
  assert.deepEqual(validate(clientAnswer(), CLIENT_SCHEMA), []);
  assert.ok(CLIENT_PROMPT.startsWith(PROMPT));
  assert.match(CLIENT_PROMPT, /<owner_form>/);
});
test("form hours replace Google hours, areas and the after-hours line come through", () => {
  const r = checkClient(clientAnswer(), PROFILE, form, 11);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.equal(r.profile.openingHours[0].hours, "7 AM to 6 PM");
  assert.equal(PROFILE.openingHours[0].hours, "8 AM to 5 PM");
  assert.deepEqual(r.facts, { areas: ["Dayton", "Kettering", "Beavercreek"], emergency: true, domain: "harborline-plumbing.example", hoursFrom: "form" });
});
test("a claim he typed passes in client mode and fails in a demo", () => {
  const a = clientAnswer();
  assert.equal(checkClient(a, PROFILE, form, 11).ok, true);
  const demo = structuredClone(ANSWER);
  demo.about.paragraphs[0] = a.about.paragraphs[0];
  assert.equal(check(demo, PROFILE, 8).ok, false);
});
test("a number that is not his fails the build", () => {
  const a = clientAnswer();
  a.about.paragraphs[0] = a.about.paragraphs[0].replace("15 years", "20 years");
  const r = checkClient(a, PROFILE, form, 11);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /years in business: the number 20 is not in his form or listing/);
  assert.deepEqual(claimNumberProblems("Open 7 days", "anything"), []);
});
test("hours with a number he never wrote fail, with the day named", () => {
  const a = clientAnswer();
  a.client.hours[0].hours = "9 AM to 6 PM";
  const r = checkClient(a, PROFILE, form, 11);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /his form does not show the number 9 used in the hours \(Monday: 9 AM to 6 PM\)/);
});
test("24 hour clock times in his answer count", () => {
  const v = verifyClientFacts({ hours: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({ day, hours: "7 AM to 5 PM" })), areas: [], emergency: false }, { ...EMPTY, hours_areas: "0700 to 17:00 every day" }, PROFILE);
  assert.deepEqual(v.errors, []);
});
test("an area or an after-hours claim he did not write is left off and flagged", () => {
  const v = verifyClientFacts({ hours: [], areas: ["Dayton", "Springfield"], emergency: true }, { ...EMPTY, hours_areas: "We cover Dayton. No emergency calls." }, PROFILE);
  assert.deepEqual(v.areas, ["Dayton"]);
  assert.equal(v.emergency, false);
  assert.equal(v.flags.length, 2);
});
test("a blank form builds from Google alone", () => {
  const a = clientAnswer();
  a.client = { hours: [], areas: [], emergency: false };
  a.about.paragraphs[0] = ANSWER.about.paragraphs[0];
  const r = checkClient(a, PROFILE, EMPTY, 11);
  assert.equal(r.ok, true, r.errors.join("; "));
  assert.deepEqual(r.profile.openingHours, PROFILE.openingHours);
  assert.deepEqual(r.facts, { areas: [], emergency: false, domain: "", hoursFrom: "google" });
  const note = draftNote({ hoursLines: ["Mon to Fri: 8 AM to 5 PM"], hoursFrom: "google", areas: [], emergency: false, domain: "", webAnswer: "", ownSent: 0, ownUsed: 0, flags: [] });
  assert.match(note, /from Google/);
  assert.match(note, /none yet \(no answer\)/);
  assert.match(note, /Areas on the site: his Google town only/);
});
test("a demo answer still passes the demo check with the new optional setting unused", () => {
  assert.equal(check(ANSWER, PROFILE, 8).ok, true);
});
test("spelled-out numbers from thirteen to ninety-nine are read", () => {
  assert.deepEqual([...numbersIn("thirteen, Twenty, twenty five, ninety-nine")].sort(), ["13", "20", "25", "99"]);
});
test("a spelled-out number in a claim is held to his words", () => {
  assert.deepEqual(claimNumberProblems("Twenty years in business.", "We have twenty years in business"), []);
  assert.deepEqual(claimNumberProblems("Twenty years in business.", "15 years in business"), ["years in business: the number 20 is not in his form or listing"]);
  assert.deepEqual(claimNumberProblems("Over twenty-five years of experience.", "25 years"), []);
  assert.deepEqual(claimNumberProblems("Over twenty five years of experience.", "twenty-five years"), []);
  assert.deepEqual(claimNumberProblems("Over twenty-five years of experience.", "20 years"), ["years in business: the number 25 is not in his form or listing"]);
  const a = clientAnswer();
  a.about.paragraphs[0] = a.about.paragraphs[0].replace("15 years", "twenty years");
  const r = checkClient(a, PROFILE, form, 11);
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /years in business: the number 20 is not in his form or listing/);
});
test("a number with thousands commas is one number, written either way", () => {
  assert.deepEqual(claimNumberProblems("We have done over 80,000 cars.", "20 plus years have done over 80000 cars"), []);
  assert.deepEqual(claimNumberProblems("We have done over 80000 cars.", "done over 80,000 cars"), []);
  assert.deepEqual(claimNumberProblems("80,000 cars done.", "8000 cars"), ["jobs completed: the number 80000 is not in his form or listing"]);
});
test("years claims with number words past fifty or in the teens are held to his form or listing", () => {
  assert.deepEqual(claimNumberProblems("Sixty years in business.", "15 years"), ["years in business: the number 60 is not in his form or listing"]);
  assert.deepEqual(claimNumberProblems("Over twelve years of fixing pipes.", "15 years"), ["years in business: the number 12 is not in his form or listing"]);
  assert.deepEqual(claimNumberProblems("Seventy-five years serving Dayton.", "15 years"), ["years in business: the number 75 is not in his form or listing"]);
  assert.deepEqual(claimNumberProblems("Sixty plus years of work.", "15 years"), ["years in business: the number 60 is not in his form or listing"]);
  assert.deepEqual(claimNumberProblems("Sixty years in business.", "We have been at it sixty years"), []);
  assert.deepEqual(claimNumberProblems("Twelve years on the job.", "12 years"), []);
  assert.deepEqual(claimNumberProblems("Seventy-five years serving Dayton.", "75 years"), []);
  assert.deepEqual(claimNumberProblems("A sixty year old house.", "15 years"), []);
});
test("a number word before a claim that holds no number is not read as its count", () => {
  assert.deepEqual(claimNumberProblems("Our one licensed plumber answers.", "licensed and insured"), []);
  assert.deepEqual(claimNumberProblems("Two licensed techs.", "licensed and insured"), []);
  assert.deepEqual(claimNumberProblems("Over twenty-five years of experience.", "25 years"), []);
});
