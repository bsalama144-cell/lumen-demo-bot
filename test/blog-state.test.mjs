// Week ids and the week files kept on the blog-data branch (design 7.4).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { weekOf, dayOf, isWeek, makeWeek, readWeek, writeWeek, listWeeks, advance, livePosts, STATES, fileOf, readJson, writeJson } from "../blog/state.mjs";

const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "blog-state-")); made.push(d); return d; };
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

const POST = { slug: "signs-your-tint-is-failing", title: "Signs your tint is failing", keyword: "signs of bad tint" };

test("a week is named by its Monday in New York, whatever the day is in UTC", () => {
  assert.equal(weekOf(new Date("2026-12-07T03:30:00Z")), "2026-11-30", "Sunday night in New York is still last week");
  assert.equal(weekOf(new Date("2026-12-07T15:23:00Z")), "2026-12-07", "the 10:23 AM Monday run");
  assert.equal(weekOf(new Date("2026-12-07T05:00:00Z")), "2026-12-07", "midnight Monday in New York starts the week");
  assert.equal(weekOf(new Date("2026-12-07T04:59:59Z")), "2026-11-30");
  assert.equal(weekOf(new Date("2026-12-09T18:00:00Z")), "2026-12-07", "a Wednesday");
  assert.equal(weekOf(new Date("2026-12-13T23:00:00Z")), "2026-12-07", "Sunday evening");
  assert.equal(weekOf(new Date("2027-01-01T12:00:00Z")), "2026-12-28", "a week that crosses the new year");
  assert.equal(weekOf(new Date("2027-03-15T03:30:00Z")), "2027-03-08", "Sunday night after the clocks went forward");
  assert.equal(weekOf(new Date("2027-11-08T04:30:00Z")), "2027-11-01", "Sunday night after the clocks went back");
  assert.equal(weekOf(new Date("2027-11-08T05:30:00Z")), "2027-11-08");
});

test("a post is dated by the day in New York, whatever the day is in UTC", () => {
  assert.equal(dayOf(new Date("2026-12-07T15:23:00Z")), "2026-12-07", "the 10:23 AM Monday run");
  assert.equal(dayOf(new Date("2026-12-08T03:30:00Z")), "2026-12-07", "Monday night in New York is still Monday");
  assert.equal(dayOf(new Date("2026-12-08T05:00:00Z")), "2026-12-08", "midnight in New York starts the day");
  assert.equal(dayOf(new Date("2027-01-01T04:59:59Z")), "2026-12-31", "the last second of the year in New York");
  assert.equal(dayOf(new Date("2027-07-05T03:59:59Z")), "2027-07-04", "summer time: midnight is four hours behind UTC");
  assert.equal(dayOf(new Date("2027-07-05T04:00:00Z")), "2027-07-05");
});

test("the saved look of a client's site has its own file, beside his weeks", () => {
  assert.equal(fileOf.shell("/data", "acmetint.example"), path.join("/data", "acmetint.example", "shell.json"));
  assert.throws(() => fileOf.shell("/data", "../x"), /not a domain/);
});

test("only a real Monday date is a week id", () => {
  assert.equal(isWeek("2026-12-07"), true);
  for (const bad of ["2026-12-08", "2026-13-07", "2026-12-7", "../2026-12-07", "", null, undefined, 20261207]) assert.equal(isWeek(bad), false, String(bad));
});

test("makeWeek gives every field a week file carries", () => {
  assert.deepEqual(makeWeek("2026-12-07", { state: "written", post: POST }), { week: "2026-12-07", state: "written", alerted: false, reason: "", publishedAt: "", post: POST });
  assert.deepEqual(makeWeek("2026-12-07", { state: "failed", reason: "the site could not be read (403)" }), { week: "2026-12-07", state: "failed", alerted: false, reason: "the site could not be read (403)", publishedAt: "", post: null });
  assert.throws(() => makeWeek("2026-12-08", { state: "written", post: POST }), /week/);
  assert.throws(() => makeWeek("2026-12-07", { state: "deployed", post: POST }), /state/, "a week starts as written or failed");
  assert.throws(() => makeWeek("2026-12-07", { state: "written" }), /post/, "a written week carries its post");
});

test("a week file is written under the client's own folder and read back the same", () => {
  const dir = tmp();
  const w = makeWeek("2026-12-07", { state: "written", post: POST });
  assert.equal(readWeek(dir, "acmetint.example", "2026-12-07"), null);
  writeWeek(dir, "acmetint.example", w);
  assert.equal(fs.existsSync(path.join(dir, "acmetint.example", "weeks", "2026-12-07.json")), true);
  assert.deepEqual(readWeek(dir, "acmetint.example", "2026-12-07"), w);
  assert.equal(fs.readFileSync(fileOf.week(dir, "acmetint.example", "2026-12-07"), "utf8").endsWith("\n"), true);
});

test("listWeeks gives the weeks oldest first and reads nothing but week files", () => {
  const dir = tmp();
  assert.deepEqual(listWeeks(dir, "acmetint.example"), []);
  for (const week of ["2026-12-07", "2026-11-23", "2026-11-30"]) writeWeek(dir, "acmetint.example", makeWeek(week, { state: "written", post: { ...POST, slug: `p-${week}` } }));
  fs.writeFileSync(path.join(dir, "acmetint.example", "weeks", "notes.txt"), "x");
  fs.writeFileSync(path.join(dir, "acmetint.example", "weeks", "2026-12-08.json"), "{}");
  assert.deepEqual(listWeeks(dir, "acmetint.example").map((w) => w.week), ["2026-11-23", "2026-11-30", "2026-12-07"]);
});

test("a name that could leave the data folder is refused", () => {
  const dir = tmp();
  const w = makeWeek("2026-12-07", { state: "written", post: POST });
  for (const domain of ["../evil", "a/b", "", ".", "..", "Acme.example", "acme..example", "acme.example/"]) {
    assert.throws(() => writeWeek(dir, domain, w), /domain/, domain);
    assert.throws(() => readWeek(dir, domain, "2026-12-07"), /domain/, domain);
    assert.throws(() => listWeeks(dir, domain), /domain/, domain);
  }
  assert.throws(() => readWeek(dir, "acmetint.example", "../../x"), /week/);
  assert.throws(() => writeWeek(dir, "acmetint.example", { ...w, week: "2026-12-08" }), /week/);
  assert.throws(() => writeWeek(dir, "acmetint.example", { ...w, state: "live" }), /state/);
});

test("a week moves one step forward at a time and never back", () => {
  const w = makeWeek("2026-12-07", { state: "written", post: POST });
  const d = advance(w, "deployed"), p = advance(d, "proven"), s = advance(p, "signalled");
  assert.deepEqual([w.state, d.state, p.state, s.state], ["written", "deployed", "proven", "signalled"]);
  assert.equal(d.post, POST);
  assert.throws(() => advance(s, "written"), /signalled.*written/);
  assert.throws(() => advance(makeWeek("2026-12-07", { state: "failed", reason: "r" }), "written"), /failed/);
  assert.throws(() => advance(w, "proven"), /written.*proven/, "no step is skipped: nothing is proven that was not deployed");
  assert.throws(() => advance(d, "deployed"), /deployed/);
  assert.throws(() => advance(d, "failed"), /failed/);
  assert.throws(() => advance(d, "live"), /live/);
  assert.deepEqual(STATES, ["failed", "written", "deployed", "proven", "signalled"]);
});

test("livePosts keeps the weeks that carry a post, newest first", () => {
  const mk = (week, state) => state === "failed" ? makeWeek(week, { state, reason: "r" }) : { ...makeWeek(week, { state: "written", post: { ...POST, slug: week } }), state };
  const weeks = [mk("2026-11-16", "signalled"), mk("2026-11-23", "failed"), mk("2026-11-30", "deployed"), mk("2026-12-07", "written")];
  assert.deepEqual(livePosts(weeks).map((w) => w.week), ["2026-12-07", "2026-11-30", "2026-11-16"]);
  assert.deepEqual(livePosts(weeks, "deployed").map((w) => w.week), ["2026-11-30", "2026-11-16"], "a preview deploy publishes nothing new");
  assert.deepEqual(livePosts([]), []);
  assert.throws(() => livePosts(weeks, "failed"), /state/);
});

test("data files: a missing one gives the fallback, a broken one stops the run", () => {
  const dir = tmp();
  assert.deepEqual(readJson(fileOf.pool(dir, "acmetint.example"), { candidates: [] }), { candidates: [] });
  writeJson(fileOf.draft(dir, "acmetint.example"), { writtenAt: "2026-12-05T20:00:00Z", post: POST });
  assert.deepEqual(readJson(fileOf.draft(dir, "acmetint.example")).post, POST);
  assert.equal(fileOf.draft(dir, "acmetint.example"), path.join(dir, "acmetint.example", "preview.json"));
  assert.equal(fileOf.pool(dir, "acmetint.example"), path.join(dir, "acmetint.example", "pool.json"));
  assert.equal(fileOf.runAlerts(dir), path.join(dir, "run-alerts.json"));
  fs.writeFileSync(fileOf.runAlerts(dir), "{ not json");
  assert.throws(() => readJson(fileOf.runAlerts(dir), {}), /run-alerts\.json is not valid JSON/);
});
