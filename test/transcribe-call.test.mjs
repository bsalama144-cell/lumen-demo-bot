// The call transcriber (scripts/transcribe-call.mjs): where it cuts a long call, how it writes the lines, and that its
// workflow takes outside values through env only and keeps the transcript one day.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseSilences, pickCuts, clock, linesFrom, freeDayUsedUp, pickEngine, leavesTheChats } from "../scripts/transcribe-call.mjs";

test("pauses pair up, and one still open at the end closes there", () => {
  const log = [
    "[silencedetect @ 0x1] silence_start: 12.5",
    "[silencedetect @ 0x1] silence_end: 13.5 | silence_duration: 1",
    "[silencedetect @ 0x1] silence_start: -0.02",
    "[silencedetect @ 0x1] silence_end: 0.8 | silence_duration: 0.82",
    "[silencedetect @ 0x1] silence_start: 3800",
  ].join("\n");
  assert.deepEqual(parseSilences(log, 3823), [{ start: 12.5, end: 13.5 }, { start: 0, end: 0.8 }, { start: 3800, end: 3823 }]);
});

test("a short call is one piece", () => {
  assert.deepEqual(pickCuts(300, []), [0, 300]);
  assert.deepEqual(pickCuts(720, []), [0, 720]);
});

test("a long call with no pauses is cut every 10 minutes, and no piece is too short or too long", () => {
  const cuts = pickCuts(3823, []);
  assert.deepEqual(cuts, [0, 600, 1200, 1800, 2400, 3000, 3600, 3823]);
  for (let i = 1; i < cuts.length; i++) {
    assert.ok(cuts[i] - cuts[i - 1] >= 120, `piece ${i} is ${cuts[i] - cuts[i - 1]}s`);
    assert.ok(cuts[i] - cuts[i - 1] <= 600 + 120 + 90, `piece ${i} is ${cuts[i] - cuts[i - 1]}s`);
  }
});

test("a cut moves to the nearest pause within 90 seconds, never to one further away", () => {
  const near = pickCuts(1500, [{ start: 640, end: 642 }, { start: 560, end: 561 }]);
  assert.equal(near[1], 560.5); // 39.5s from 600, nearer than 641
  const far = pickCuts(1500, [{ start: 700, end: 702 }]);
  assert.equal(far[1], 600);
});

test("a pause near the very end never leaves a sliver of a piece", () => {
  // 1290 is within 90s of the aim (1200.5) but only 110s before the end, so the cut stays at the aim
  const cuts = pickCuts(1400, [{ start: 1289.5, end: 1290.5 }, { start: 600, end: 601 }]);
  assert.deepEqual(cuts, [0, 600.5, 1200.5, 1400]);
});

test("times read as minutes and seconds from the start of the recording", () => {
  assert.equal(clock(0), "00:00");
  assert.equal(clock(65.9), "01:05");
  assert.equal(clock(3823), "63:43");
  assert.deepEqual(linesFrom({ segments: [{ start: 1.2, text: "  Hi, this is  Baraa. " }, { start: 5, text: " " }] }, 600), ["[10:01] Hi, this is Baraa."]);
  assert.deepEqual(linesFrom({ text: "No segments came back." }, 0), ["[00:00] No segments came back."]);
});

test("the workflow takes its inputs through env only and keeps the transcript one day", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/transcribe-call.yml", import.meta.url), "utf8");
  assert.match(y, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(y, /schedule:|pull_request|push:/);
  const runs = y.split("\n").filter((l) => /^\s*(?:- )?run:/.test(l)).join("\n");
  assert.doesNotMatch(runs, /\$\{\{/);
  assert.match(y, /MESSAGE_ID: \$\{\{ inputs\.message_id \}\}/);
  assert.match(y, /permissions:\n      contents: read/);
  assert.doesNotMatch(y, /contents: write|claude-code-action|ANTHROPIC/);
  assert.match(y, /name: handoff\n          path: out\/\n          retention-days: 1/);
});

test("only Workers AI's used-up free day sends a call to this machine's Whisper", () => {
  const real = '429 [{"message":"AiError: AiError: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare\'s Workers Paid plan if you would like to continue usage. (48725d18)","code":4006}]';
  assert.equal(freeDayUsedUp(real), true);
  assert.equal(freeDayUsedUp('429 [{"message":"Rate limited","code":3040}]'), false);
  assert.equal(freeDayUsedUp('500 "upstream error"'), false);
  assert.equal(freeDayUsedUp(""), false);
});

// 15 Dec 2026: 13 calls sent to Workers AI in one batch (215 minutes, 10,044 neurons) used the whole free allowance the
// demo logos draw from, and the next day's demo went out with its name in plain type.
test("a call goes through this machine's Whisper unless Workers AI is asked for by name", () => {
  assert.equal(pickEngine(undefined), "local");
  assert.equal(pickEngine(""), "local");
  assert.equal(pickEngine(" Local "), "local");
  assert.equal(pickEngine(" Auto "), "auto");
  assert.equal(pickEngine("workers-ai"), "workers-ai");
});

// The chats on client sites answer from the same allowance (scripts/budget.mjs)
test("a call sent to Workers AI leaves the chats on client sites their share", () => {
  const left = (used, minutes) => leavesTheChats(used, minutes * 60);
  assert.equal(left("8533", 10), true); // 10 minutes are 466.3, and the last 1,000 are the chats'
  assert.equal(left("8534", 10), false);
  assert.equal(left("0", 180), true);
  for (const none of [undefined, "", " ", "none"]) assert.equal(left(none, 60), true, "no count: Cloudflare itself refuses when it is used up");
});

test("the key that reads the count is held by that step alone, and only when Workers AI was asked for", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/transcribe-call.yml", import.meta.url), "utf8");
  const steps = y.split(/\n {6}(?=- )/);
  const holds = steps.filter((s) => s.includes("CLOUDFLARE_API_TOKEN"));
  assert.equal(holds.length, 1);
  assert.match(holds[0], /^- name: Read what is left of the free AI allowance\n {8}id: allowance\n {8}if: inputs\.engine != '' && inputs\.engine != 'local'\n {8}continue-on-error: true\n {8}timeout-minutes: 1\n/);
  assert.match(holds[0], /\n {8}run: node scripts\/ai-used\.mjs >> "\$GITHUB_OUTPUT"/);
  const call = steps.findIndex((s) => s.startsWith("- name: Transcribe\n"));
  assert.ok(call > steps.indexOf(holds[0]));
  assert.match(steps[call], /AI_USED: \$\{\{ steps\.allowance\.outputs\.used \}\}/);
});

test("a run started with no engine named spends none of the logos' allowance", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/transcribe-call.yml", import.meta.url), "utf8");
  assert.match(y, /^      engine: \{ description: "[^"\n]*", required: false, default: "local" \}$/m);
});

test("a second reading can name another model and a second to start at; a run that names neither stays as it was", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/transcribe-call.yml", import.meta.url), "utf8");
  assert.match(y, /^      local_model: \{ description: "[^"\n]*", required: false, default: "" \}$/m);
  assert.match(y, /^      from_second: \{ description: "[^"\n]*", required: false, default: "" \}$/m);
  assert.match(y, /\n {10}LOCAL_WHISPER_MODEL: \$\{\{ inputs\.local_model \}\}\n/);
  assert.match(y, /\n {10}FROM_SECOND: \$\{\{ inputs\.from_second \}\}\n/);
  const py = fs.readFileSync(new URL("../scripts/transcribe-local.py", import.meta.url), "utf8");
  assert.match(py, /os\.environ\.get\("LOCAL_WHISPER_MODEL"\) or \("medium\.en"/, "an empty name falls back to the usual model");
});

test("the fallback is free, pinned and keeps the words out of the log", () => {
  const sh = fs.readFileSync(new URL("../scripts/transcribe-local.sh", import.meta.url), "utf8");
  assert.match(sh, /faster-whisper==\d+\.\d+\.\d+/);
  assert.doesNotMatch(sh, /curl|wget|api[_-]?key|token/i);
  const py = fs.readFileSync(new URL("../scripts/transcribe-local.py", import.meta.url), "utf8");
  assert.match(py, /device="cpu"/);
  assert.doesNotMatch(py, /print\([^)]*\.text/);
  const y = fs.readFileSync(new URL("../.github/workflows/transcribe-call.yml", import.meta.url), "utf8");
  assert.match(y, /ENGINE: \$\{\{ inputs\.engine \}\}/);
});
