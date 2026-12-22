// The paid Google reader runs on Apify's free $5 a month. Every build says how much of it is used, and warns from $4, so
// it can be seen coming: on 2026-12-12 it ran out unseen and a demo was lost.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "./helpers/fixture.mjs";
import { creditLines } from "../scripts/apify-credit.mjs";

const data = (used) => ({ data: { monthlyUsageCycle: { startAt: "2026-12-21T00:00:00.000Z", endAt: "2027-01-20T23:59:59.999Z" }, limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: used } } });

test("a normal day is one quiet line", () => {
  assert.deepEqual(creditLines(data(0.377)), ["paid Google reader: $0.38 of $5.00 used until 2027-01-20"]);
  assert.equal(creditLines(data(3.99)).length, 1);
});

test("from 80% used it warns, with the date it comes back and what happens meanwhile", () => {
  const [line, warning] = creditLines(data(4));
  assert.equal(line, "paid Google reader: $4.00 of $5.00 used until 2027-01-20");
  assert.match(warning, /^::warning title=Google reader credit::/);
  assert.match(warning, /2027-01-20/);
  assert.match(warning, /business's own Google page/);
});

test("an answer it does not know says so and nothing else", () => {
  for (const x of [null, {}, { data: {} }, { data: { limits: { maxMonthlyUsageUsd: 5 } } }, { error: { type: "token-not-valid" } }]) assert.deepEqual(creditLines(x), ["paid Google reader: credit not read"]);
});

test("it never stops a build: no token, no network", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/apify-credit.mjs")], { encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "paid Google reader: credit not read");
});
