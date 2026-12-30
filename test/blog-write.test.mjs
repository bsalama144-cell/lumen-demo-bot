// The write job: one request to the Claude tool (blog/ask.mjs), the write, check, rewrite and give-up steps for one
// client (writeForClient), and the run over every client (runWrite). No test reaches Claude, Apify or a website.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ask } from "../blog/ask.mjs";
import { writeForClient, runWrite, openSearches } from "../blog/run-write.mjs";
import { POST_SCHEMA, EDIT_SCHEMA, WRITER_SYSTEM, EDITOR_SYSTEM, RULES } from "../blog/schema.mjs";
import { LIMITS, MODEL } from "../blog/config.mjs";
import { fileOf, makeWeek, writeWeek, writeJson, readJson } from "../blog/state.mjs";
import { queriesFor } from "../blog/keywords.mjs";
import { postProblems } from "../blog/checks.mjs";
import { goodPost, goodCtx, fill } from "./blog-fixtures.mjs";

// ---------- stand-ins ----------

// A stand-in for child_process.spawn. scripts: one entry per start, the last repeats:
// { lines: [objects printed as JSON lines], stderr, code } | { hang: true } | { hang: true, deaf: true } (its pipes stay
// open even after it is killed) | { error: "why it could not start" }.
function fakeSpawn(scripts) {
  const calls = [];
  const fn = (bin, args, opts) => {
    const s = scripts[Math.min(calls.length, scripts.length - 1)];
    const kid = new EventEmitter();
    kid.stdout = new EventEmitter();
    kid.stderr = new EventEmitter();
    const call = { bin, args, opts, stdin: "", killed: null };
    calls.push(call);
    kid.stdin = {
      on() {},
      end(data) {
        call.stdin += data;
        if (s.error) return void setImmediate(() => kid.emit("error", new Error(s.error)));
        if (s.hang) return;
        setImmediate(() => {
          for (const l of s.lines || []) kid.stdout.emit("data", Buffer.from(JSON.stringify(l) + "\n"));
          if (s.stderr) kid.stderr.emit("data", Buffer.from(s.stderr));
          kid.emit("close", s.code ?? 0);
        });
      },
    };
    kid.kill = (sig) => { call.killed = sig; if (!s.deaf) setImmediate(() => kid.emit("close", null)); return true; };
    return kid;
  };
  fn.calls = calls;
  return fn;
}

// A stand-in for ask(). script: one entry per request, the last repeats: an answer, an Error to throw, or a function (req, kind).
function fakeAsk(script) {
  const calls = [];
  const fn = async (req) => {
    const kind = req.schema === EDIT_SCHEMA ? "edit" : "write";
    calls.push({ kind, ...req });
    const step = script[Math.min(calls.length - 1, script.length - 1)];
    const out = typeof step === "function" ? step(req, kind) : step;
    if (out instanceof Error) throw out;
    return structuredClone(out);
  };
  fn.calls = calls;
  return fn;
}

const SCHEMA = { type: "object", properties: { ok: { type: "boolean" } } };
const okLines = (answer) => [
  { type: "system", subtype: "init", tools: ["StructuredOutput"] },
  { type: "assistant", message: { content: [] } },
  { type: "result", subtype: "success", is_error: false, num_turns: 1, structured_output: answer },
];
const LIMIT_LINES = [
  { type: "rate_limit_event", rate_limit_info: { status: "rejected" } },
  { type: "result", subtype: "success", is_error: true, result: "MODELWORDS about a limit", structured_output: null },
];
const quiet = { log: () => {}, wait: async () => {} };
const askWith = (scripts, over = {}) => {
  const spawnFn = fakeSpawn(scripts);
  const p = ask({ system: "SYS", prompt: "PROMPT TEXT", schema: SCHEMA, spawnFn, env: { PATH: "/bin" }, ...quiet, ...over });
  return { spawnFn, p };
};
const fails = (p, kind, message) => assert.rejects(p, (e) => { assert.equal(e.message, message); assert.equal(e.kind, kind); return true; });

// ---------- ask ----------

test("ask says in the job log which model answered, and says so when it is not the one asked for", async () => {
  const withUsage = (usage) => okLines({ ok: true }).map((l) => (l.type === "result" ? { ...l, modelUsage: usage } : l));
  const said = async (usage) => {
    const lines = [];
    const { p } = askWith([{ lines: usage === undefined ? okLines({ ok: true }) : withUsage(usage) }], { log: (m) => lines.push(m) });
    assert.deepEqual(await p, { ok: true });
    return lines;
  };
  // The model asked for answered. A helper model beside it changes nothing, and neither does a longer name of the same model.
  assert.deepEqual(await said({ [MODEL]: { inputTokens: 10, outputTokens: 5, costUSD: 0.01 } }), [`claude ok: 0s, 1 turns, model ${MODEL}`]);
  assert.deepEqual(await said({ "claude-haiku-5-5": {}, [MODEL]: {} }), [`claude ok: 0s, 1 turns, model claude-haiku-5-5 and ${MODEL}`]);
  assert.deepEqual(await said({ [`${MODEL}-20261101[1m]`]: {} }), [`claude ok: 0s, 1 turns, model ${MODEL}-20261101[1m]`]);
  // Another model answered: the answer is still an answer, and the log says it plainly.
  assert.deepEqual(await said({ "claude-opus-5-5": {} }), ["claude ok: 0s, 1 turns, model claude-opus-5-5", `claude answered with a model other than the one asked for (${MODEL})`]);
  // A name is cut down to plain characters: nothing the tool prints can put a new line or a command in the job log.
  assert.deepEqual((await said({ "claude-x\n::error::boo<script>": {} }))[0], "claude ok: 0s, 1 turns, model claude-xerrorbooscript");
  // No model named (an older tool, or a shape that changed): the line says so and claims nothing.
  assert.deepEqual(await said(undefined), ["claude ok: 0s, 1 turns, model not named"]);
  assert.deepEqual(await said("claude-fable-5-2"), ["claude ok: 0s, 1 turns, model not named"]);
  assert.deepEqual(await said({}), ["claude ok: 0s, 1 turns, model not named"]);
});

test("ask sends one request to the Claude tool: no tools, the schema, the prompt on stdin, and gives back the structured answer", async () => {
  const { spawnFn, p } = askWith([{ lines: okLines({ ok: true }) }], { env: { PATH: "/bin", CLAUDE_BIN: "/x/claude" } });
  assert.deepEqual(await p, { ok: true });
  assert.equal(spawnFn.calls.length, 1);
  const { bin, args, stdin } = spawnFn.calls[0];
  assert.equal(bin, "/x/claude");
  const after = (flag) => { const i = args.indexOf(flag); assert.ok(i >= 0, `${flag} is passed`); return args[i + 1]; };
  assert.ok(args.includes("-p"));
  assert.equal(after("--model"), MODEL);
  assert.equal(after("--tools"), "", "no tools at all");
  assert.equal(after("--system-prompt"), "SYS");
  assert.deepEqual(JSON.parse(after("--json-schema")), SCHEMA);
  assert.equal(after("--max-turns"), "5");
  assert.equal(after("--setting-sources"), "");
  assert.equal(after("--input-format"), "stream-json");
  assert.equal(after("--output-format"), "stream-json");
  for (const flag of ["--strict-mcp-config", "--no-session-persistence", "--verbose"]) assert.ok(args.includes(flag), flag);
  assert.ok(!args.some((a) => a.includes("PROMPT TEXT")), "the prompt is not an argument");
  assert.deepEqual(stdin.trim().split("\n").map((l) => JSON.parse(l)), [{ type: "user", message: { role: "user", content: [{ type: "text", text: "PROMPT TEXT" }] } }]);
});

test("the Claude tool starts in an empty folder, with the Claude sign-in and none of the other keys", async () => {
  const env = { PATH: "/bin", HOME: "/home/x", HTTPS_PROXY: "http://proxy", CLAUDE_CODE_OAUTH_TOKEN: " tok \n", APIFY_TOKEN: "a", GHL_TOKEN: "g", CLOUDFLARE_API_TOKEN: "c", GITHUB_TOKEN: "t", SOME_API_KEY: "k", DB_PASSWORD: "p", MY_SECRET: "s" };
  const { spawnFn, p } = askWith([{ lines: okLines({ ok: true }) }], { env });
  await p;
  const { opts } = spawnFn.calls[0];
  assert.deepEqual(Object.keys(opts.env).sort(), ["CLAUDE_CODE_OAUTH_TOKEN", "HOME", "HTTPS_PROXY", "PATH"]);
  assert.equal(opts.env.CLAUDE_CODE_OAUTH_TOKEN, "tok");
  assert.deepEqual(fs.readdirSync(opts.cwd), [], "an empty folder, so no file of this repository is picked up");
  assert.notEqual(path.resolve(opts.cwd), process.cwd());
});

test("a rate limit is tried once more after 20 seconds", async () => {
  const waits = [];
  const { spawnFn, p } = askWith([{ lines: LIMIT_LINES, code: 1 }, { lines: okLines({ ok: true }) }], { wait: async (ms) => { waits.push(ms); } });
  assert.deepEqual(await p, { ok: true });
  assert.deepEqual(waits, [20000]);
  assert.equal(spawnFn.calls.length, 2);
});

test("a rate limit that shows only in the tool's error text is seen too", async () => {
  const { spawnFn, p } = askWith([{ lines: [], stderr: "API Error: 429 too many requests", code: 1 }, { lines: okLines({ ok: false }) }]);
  assert.deepEqual(await p, { ok: false });
  assert.equal(spawnFn.calls.length, 2);
});

test("a second rate limit ends with a plain sentence that carries none of Claude's words", async () => {
  const { spawnFn, p } = askWith([{ lines: LIMIT_LINES, code: 1 }]);
  await fails(p, "service", "Claude's usage limit was reached");
  assert.equal(spawnFn.calls.length, 2, "one more try, not more");
});

test("an answer with nothing usable in it is told apart from a fault on Claude's side", async () => {
  for (const lines of [
    [{ type: "result", subtype: "success", is_error: false, result: "MODELWORDS I can't help with that", structured_output: null }],
    [{ type: "result", subtype: "error_max_turns", is_error: true, structured_output: null }],
    [{ type: "result", subtype: "error_max_structured_output_retries", is_error: true }],
    [{ type: "result", subtype: "success", is_error: false, structured_output: "not an object" }],
  ]) {
    const { spawnFn, p } = askWith([{ lines }]);
    await fails(p, "answer", "Claude gave no usable answer");
    assert.equal(spawnFn.calls.length, 1, "the caller decides whether to ask again");
  }
});

test("a refused sign-in, an error on Claude's side and a tool that stops without a word each get their own plain sentence", async () => {
  const signIn = [{ type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: null, result: "Authentication error \u00b7 Claude Code isn't signed in MODELWORDS", structured_output: null }];
  await fails(askWith([{ lines: signIn, code: 1 }]).p, "service", "Claude's sign-in was refused");
  const status = [{ type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: 401, result: "MODELWORDS" }];
  await fails(askWith([{ lines: status, code: 1 }]).p, "service", "Claude's sign-in was refused");
  const broken = [{ type: "result", subtype: "error_during_execution", is_error: true, terminal_reason: "api_error", api_error_status: 500, result: "API Error: 500 MODELWORDS" }];
  await fails(askWith([{ lines: broken, code: 1 }]).p, "service", "Claude could not answer (an error on Claude's side)");
  await fails(askWith([{ lines: [{ type: "system", subtype: "init" }], stderr: "MODELWORDS crash", code: 1 }]).p, "service", "the Claude tool stopped without an answer");
});

test("a request that outlives its time is killed", async () => {
  const { spawnFn, p } = askWith([{ hang: true }], { timeoutMs: 20 });
  await fails(p, "service", "Claude took too long to answer");
  assert.equal(spawnFn.calls[0].killed, "SIGKILL");
  assert.equal(spawnFn.calls.length, 1);
});

test("a killed tool whose pipes never close still ends the request", { timeout: 3000 }, async () => {
  const { spawnFn, p } = askWith([{ hang: true, deaf: true }], { timeoutMs: 20 });
  await fails(p, "service", "Claude took too long to answer");
  assert.equal(spawnFn.calls[0].killed, "SIGKILL");
});

test("a Claude tool that cannot be started says so", async () => {
  await fails(askWith([{ error: "spawn claude ENOENT" }]).p, "service", "the Claude tool could not be started");
});

// ---------- one client ----------

const A = "how to tell if window tint is failing", B = "can you wash a car after tinting", C = "what causes window tint to bubble";
const D = "why does window tint turn purple", E = "how do you clean tinted windows";
const c0 = goodCtx();
const SITE = { domain: c0.domain, origin: `https://${c0.domain}`, city: c0.city, state: c0.state, siteName: "Tint Pros", pages: c0.pages, siteText: c0.siteText, html: {}, hasSitemap: true, phone: null, homeTitle: "Tint Pros", homeIds: [] };
const CLIENT = { domain: c0.domain, otherTowns: [] };
const WEEK = "2026-12-07";
const pool = (...texts) => ({ pulledAt: "2026-12-01T00:00:00.000Z", refills: 1, candidates: texts.map((text) => ({ text, kind: "question" })) });
const GOOD = goodPost();                                           // its search is A
const PRICE = goodPost({ lead: "Failing tint shows itself long before it falls off. A new job runs $200 or so." });
const LONG = goodPost({ title: "Signs Your Window Tint Is Failing And What You Should Do About It Now" });
// The two sentences in which goodPost() speaks for the business, each tied to the website the way the edit pass must.
const BACKED = [{ sentence: "See how Tint Pros handles car window tinting", website: "Tint Pros window tinting in Ukiah" }, { sentence: "We wrote up the signs to look for.", website: "no claim" }];
const PASS = { verdict: "pass", problems: [], backing: BACKED };
const turnDown = (...problems) => ({ verdict: "fail", problems, backing: BACKED });
const unusable = () => Object.assign(new Error("Claude gave no usable answer"), { kind: "answer" });
const down = () => Object.assign(new Error("Claude's usage limit was reached"), { kind: "service" });
// The searches a writer prompt offers, in order.
const offered = (prompt) => { const m = prompt.match(/SEARCHES PEOPLE TYPE INTO GOOGLE[^\n]*\n((?:\d+\. [^\n]*\n?)+)/); return m ? m[1].trim().split("\n").map((l) => l.replace(/^\d+\. /, "")) : []; };
// A whole post that shares no wording with goodPost() or with another n.
function distinct(n, over = {}) {
  const w = fill(n * 1000 + 7, 1).slice(0, -1);
  return goodPost({
    title: `Tint notes ${w}`, h1: `Tint notes ${w}`, slug: `tint-notes-${w}`,
    lead: `${fill(n * 1000 + 8, 9)} ${fill(n * 1000 + 9, 9)}`,
    sections: Array.from({ length: 5 }, (_, i) => ({ h2: fill(n * 1000 + 10 + i, 3).slice(0, -1), paragraphs: [fill(n * 1000 + 20 + i, 80), fill(n * 1000 + 30 + i, 70)], list: [] })),
    closing: { h2: "What to do next", paragraphs: [fill(n * 1000 + 40, 60)] },
    faq: Array.from({ length: 4 }, (_, i) => ({ q: `Can ${fill(n * 1000 + 50 + i, 4).slice(0, -1)}?`, a: fill(n * 1000 + 60 + i, 30) })),
    ...over,
  });
}
async function one(script, over = {}) {
  const askFn = fakeAsk(script);
  const budget = over.budget || { left: LIMITS.perRun };
  const r = await writeForClient({ client: CLIENT, week: WEEK, site: SITE, pool: pool(A, B, C, D), weeks: [], otherPosts: [], askFn, log: () => {}, ...over, budget });
  return { ...r, askFn, budget, kinds: askFn.calls.map((c) => c.kind) };
}

test("the sample posts of these tests are what they are meant to be", () => {
  assert.deepEqual(postProblems(GOOD, c0), []);
  assert.deepEqual(postProblems(distinct(1), c0), []);
  assert.deepEqual(postProblems(distinct(2, { keyword: B }), { ...c0, otherPosts: [{ domain: "x.example", slug: "s", text: fill(1, 1) + " " + JSON.stringify(distinct(1)) }] }), []);
  assert.ok(postProblems(PRICE, c0).length > 0);
  assert.ok(postProblems(LONG, c0).length > 0);
});

test("a good first answer costs two requests: the write, then the edit pass", async () => {
  const r = await one([GOOD, PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.equal(r.weekObj.week, WEEK);
  assert.deepEqual(r.weekObj.post, GOOD);
  assert.equal(r.stop, null);
  assert.equal(r.requests, 2);
  assert.deepEqual(r.kinds, ["write", "edit"]);
  assert.equal(r.askFn.calls[0].system, WRITER_SYSTEM);
  assert.equal(r.askFn.calls[0].schema, POST_SCHEMA);
  assert.equal(r.askFn.calls[1].system, EDITOR_SYSTEM);
  assert.equal(r.askFn.calls[1].schema, EDIT_SCHEMA);
  assert.deepEqual(offered(r.askFn.calls[0].prompt), [A, B, C, D]);
  assert.match(r.askFn.calls[1].prompt, /THE DRAFT/);
  assert.equal(r.budget.left, LIMITS.perRun - 2);
  assert.ok(r.scores.length > 0 && r.scores.length <= 3 && r.scores.every((s) => typeof s.score === "number" && s.against));
});

test("a first answer that names a price never reaches the edit pass: it goes back once with the reasons, three requests in all", async () => {
  const r = await one([PRICE, GOOD, PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.equal(r.requests, 3);
  assert.deepEqual(r.kinds, ["write", "write", "edit"]);
  const again = r.askFn.calls[1].prompt;
  assert.match(again, /PROBLEMS WITH YOUR LAST TRY/);
  assert.match(again, /a currency sign/);
  assert.match(again, /YOUR LAST TRY/);
  assert.match(again, /runs \$200 or so/, "the last try is shown to the writer");
  assert.deepEqual(offered(again), [A], "the rewrite keeps its search");
});

test("a draft the edit pass turns down goes back once with the editor's reasons, four requests in all", async () => {
  const r = await one([GOOD, turnDown("The draft says tint lasts ten seasons."), GOOD, PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.equal(r.requests, 4);
  assert.deepEqual(r.kinds, ["write", "edit", "write", "edit"]);
  assert.match(r.askFn.calls[2].prompt, /PROBLEMS WITH YOUR LAST TRY\b[^\n]*\n- The draft says tint lasts ten seasons\./);
});

test("an edit pass that says pass but lists a problem counts as a miss", async () => {
  const r = await one([GOOD, { verdict: "pass", problems: ["It names a brand."] }, GOOD, PASS]);
  assert.equal(r.requests, 4);
  assert.match(r.askFn.calls[2].prompt, /- It names a brand\./);
});

test("an edit pass that turns a draft down without a reason still sends it back", async () => {
  const r = await one([GOOD, turnDown(), GOOD, PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.deepEqual(r.kinds, ["write", "edit", "write", "edit"]);
  assert.match(r.askFn.calls[2].prompt, /PROBLEMS WITH YOUR LAST TRY\b[^\n]*\n- \S/);
});

// ---------- the business's own voice (rule 2) ----------

const OWN_1 = "See how Tint Pros handles car window tinting", OWN_2 = "We wrote up the signs to look for.";
const ownProblem = (s) => `In the business's own voice the post says: "${s}"`;

test("the edit pass is shown the sentences where the business speaks for itself, by number", async () => {
  const r = await one([GOOD, PASS]);
  assert.match(r.askFn.calls[1].prompt, /WHERE THE BUSINESS SPEAKS FOR ITSELF[^\n]*\n1\. See how Tint Pros handles car window tinting\n2\. We wrote up the signs to look for\.\n/);
});

test("a pass that leaves one of the business's own sentences without the website's words is a miss, and the writer is told which", async () => {
  const r = await one([GOOD, { verdict: "pass", problems: [], backing: [BACKED[0], { sentence: OWN_2, website: "" }] }, GOOD, PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.equal(r.requests, 4);
  assert.deepEqual(r.kinds, ["write", "edit", "write", "edit"]);
  assert.ok(r.askFn.calls[2].prompt.includes(`- ${ownProblem(OWN_2)}`), "the sentence is quoted to the writer");
  assert.ok(!r.askFn.calls[2].prompt.includes(ownProblem(OWN_1)), "the backed sentence is not named");
});

test("words given as backing that are not on the website are a miss", async () => {
  const r = await one([GOOD, { verdict: "pass", problems: [], backing: [{ sentence: OWN_1, website: "Tint Pros has tinted every car in Ukiah" }, BACKED[1]] }, GOOD, PASS]);
  assert.equal(r.requests, 4);
  assert.ok(r.askFn.calls[2].prompt.includes(`- ${ownProblem(OWN_1)}`));
});

test("an edit pass that sends no backing at all is a miss for every sentence the business says", async () => {
  const r = await one([GOOD, { verdict: "pass", problems: [] }, GOOD, PASS]);
  assert.equal(r.requests, 4);
  for (const s of [OWN_1, OWN_2]) assert.ok(r.askFn.calls[2].prompt.includes(`- ${ownProblem(s)}`), s);
});

test("the editor's own reasons come first, then the sentences it could not back", async () => {
  const r = await one([GOOD, { verdict: "fail", problems: ["The draft says tint lasts ten seasons."], backing: [BACKED[0]] }, GOOD, PASS]);
  assert.match(r.askFn.calls[2].prompt, /PROBLEMS WITH YOUR LAST TRY\b[^\n]*\n- The draft says tint lasts ten seasons\.\n- In the business's own voice the post says: "We wrote up the signs to look for\."/);
});

test("a draft in which the business never speaks for itself needs no backing", async () => {
  const quiet = goodPost({ service_line: "Read about car window tinting", caption_facebook: "Not sure if your tint is on its way out? Use the signs in this post." });
  for (const verdict of [{ verdict: "pass", problems: [], backing: [] }, { verdict: "pass", problems: [] }]) {
    const r = await one([quiet, verdict]);
    assert.equal(r.weekObj.state, "written");
    assert.equal(r.requests, 2);
    assert.match(r.askFn.calls[1].prompt, /WHERE THE BUSINESS SPEAKS FOR ITSELF[^\n]*\n- nowhere\n/);
  }
});

test("two misses on one search move to the next search, once", async () => {
  const r = await one([LONG, LONG, goodPost({ keyword: B }), PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.equal(r.weekObj.post.keyword, B);
  assert.equal(r.requests, 4);
  const third = r.askFn.calls[2].prompt;
  assert.deepEqual(offered(third), [B, C, D], "the search that missed twice is not offered again");
  assert.doesNotMatch(third, /YOUR LAST TRY/, "a new search starts clean");
});

test("when every try is turned down, the week fails with the last reason after eight requests and not one more", async () => {
  const r = await one([GOOD, turnDown("First reason."), GOOD, turnDown("Second reason."), goodPost({ keyword: B }), turnDown("Third reason."), goodPost({ keyword: B }), turnDown("The last reason.")]);
  assert.equal(r.weekObj.state, "failed");
  assert.equal(r.weekObj.post, null);
  assert.equal(r.stop, null);
  assert.equal(r.requests, LIMITS.perClient);
  assert.equal(r.askFn.calls.length, 8);
  assert.match(r.weekObj.reason, /The last reason\./);
  assert.doesNotMatch(r.weekObj.reason, /First reason/);
});

test("answers the script checks catch every time fail the week in four requests", async () => {
  const r = await one([LONG]);
  assert.equal(r.weekObj.state, "failed");
  assert.equal(r.requests, 4);
  assert.deepEqual(r.kinds, ["write", "write", "write", "write"], "the edit pass never sees a draft the script turned down");
  assert.match(r.weekObj.reason, /The title is 69 characters/);
});

test("a failure reason is one plain line with no long dash", async () => {
  const said = turnDown(`Line one \u2014 with a dash\nand a second line. ${"x".repeat(900)}`);
  const r = await one([(req, kind) => (kind === "edit" ? said : goodPost({ keyword: offered(req.prompt)[0] }))]);
  assert.equal(r.requests, 8);
  assert.equal(r.weekObj.state, "failed");
  assert.ok(!/[\u2012-\u2015\n\r\t]/.test(r.weekObj.reason), r.weekObj.reason);
  assert.ok(r.weekObj.reason.length <= 400);
  assert.match(r.weekObj.reason, /Line one, with a dash and a second line\./);
});

test("a run budget of three stops the client with a reason that names the cap, and gives no verdict on the week", async () => {
  const r = await one([GOOD, turnDown("No."), GOOD, turnDown("No.")], { budget: { left: 3 } });
  assert.equal(r.weekObj, null);
  assert.equal(r.stop.kind, "cap");
  assert.match(r.stop.reason, /limit of 40 Claude requests/);
  assert.equal(r.requests, 3);
  assert.equal(r.askFn.calls.length, 3);
  assert.equal(r.budget.left, 0);
});

test("the run's time limit stops the client the same way", async () => {
  const r = await one([GOOD, PASS], { budget: { left: 40, until: Date.now() - 1 } });
  assert.equal(r.weekObj, null);
  assert.equal(r.stop.kind, "cap");
  assert.match(r.stop.reason, /out of time/);
  assert.equal(r.askFn.calls.length, 0);
});

test("an unusable answer is asked for once more", async () => {
  const r = await one([unusable(), GOOD, PASS]);
  assert.equal(r.weekObj.state, "written");
  assert.equal(r.requests, 3);
  assert.equal(r.askFn.calls[1].prompt, r.askFn.calls[0].prompt, "the same request again");
});

test("two unusable answers in a row fail the week", async () => {
  const r = await one([unusable(), unusable(), GOOD, PASS]);
  assert.equal(r.weekObj.state, "failed");
  assert.equal(r.weekObj.reason, "Claude gave no usable answer twice in a row");
  assert.equal(r.requests, 2);
});

test("a fault on Claude's side stops the client with no verdict on the week", async () => {
  const r = await one([GOOD, down()]);
  assert.equal(r.weekObj, null);
  assert.deepEqual(r.stop, { kind: "service", reason: "Claude's usage limit was reached" });
  assert.equal(r.requests, 2);
  const odd = await one([new Error("MODELWORDS something unexpected")]);
  assert.deepEqual(odd.stop, { kind: "service", reason: "the Claude request failed" }, "an unknown error never passes its own words on");
});

test("the writer is offered only searches not used on this site, and ones no other client used while fresh ones remain", async () => {
  const weeks = [makeWeek("2026-11-30", { state: "written", post: distinct(1, { keyword: A, h1: "An earlier post", title: "An Earlier Post" }) })];
  const otherPosts = [{ domain: "other.example", slug: "x", keyword: B, text: fill(9000, 400) }];
  const r = await one([goodPost({ keyword: C }), PASS], { weeks, otherPosts });
  assert.equal(r.weekObj.state, "written");
  assert.deepEqual(offered(r.askFn.calls[0].prompt), [C, D]);
  assert.match(r.askFn.calls[0].prompt, /EARLIER POSTS ON THIS SITE[^\n]*\n- An earlier post/);
  assert.match(r.askFn.calls[1].prompt, /EARLIER POSTS ON THIS SITE[^\n]*\n- An earlier post: /, "the editor sees the earlier title and lead");
  const last = await one([goodPost({ keyword: B }), PASS], { pool: pool(A, B), weeks, otherPosts });
  assert.deepEqual(offered(last.askFn.calls[0].prompt), [B], "with nothing fresh left, a search another client used is offered");
});

test("a search held back by the caller is not offered either", async () => {
  const r = await one([GOOD, PASS], { extraUsed: [B] });
  assert.deepEqual(offered(r.askFn.calls[0].prompt), [A, C, D]);
});

test("a new post that repeats an earlier post's wording is caught by the script", async () => {
  const weeks = [makeWeek("2026-11-30", { state: "written", post: goodPost({ keyword: B, slug: "an-older-post-on-tint", h1: "An older post", title: "An Older Post" }) })];
  const r = await one([GOOD], { weeks });
  assert.equal(r.weekObj.state, "failed");
  assert.match(r.weekObj.reason, /reads like the earlier post an-older-post-on-tint/);
});

test("no search left means no request and no verdict", async () => {
  const r = await one([GOOD], { pool: pool() });
  assert.equal(r.weekObj, null);
  assert.deepEqual(r.stop, { kind: "search", reason: "no usable search was found" });
  assert.equal(r.askFn.calls.length, 0);
});

// A client's focus (clients.json): of the searches below, A, C and D are about window tint, B and E are not.
const FOCUS = ["window tint"];
const turn = (searches, used, client = { ...CLIENT, focus: FOCUS }) => openSearches({ client, site: SITE, pool: pool(...searches), used });

test("a client's focus has the week after a post that was not about it, and the other searches have the week after one that was", () => {
  assert.deepEqual(turn([A, B, C, D, E], []), [A, C, D], "his first post");
  assert.deepEqual(turn([A, B, C, D, E], [B]), [A, C, D]);
  assert.deepEqual(turn([A, B, C, D, E], [A, B]), [E], "used is newest first: his last post was about it");
  assert.deepEqual(turn([A, B, C, D, E], [B, A]), [C, D]);
  assert.deepEqual(turn([A, B, C, D, E], [B], CLIENT), [A, C, D, E], "a client with no focus: every open search, as before");
});

test("when nothing is open for the turn, the other searches are offered, so no week goes without a post", () => {
  assert.deepEqual(turn([B, E], []), [B, E]);
  assert.deepEqual(turn([A, C, D], [A]), [C, D]);
});

test("a site that does not name its city fails the week before any request", async () => {
  const r = await one([GOOD], { site: { ...SITE, city: null } });
  assert.equal(r.weekObj.state, "failed");
  assert.match(r.weekObj.reason, /city/);
  assert.equal(r.askFn.calls.length, 0);
});

test("spaces around the writer's strings are trimmed before the checks", async () => {
  const r = await one([goodPost({ slug: " signs-your-window-tint-is-failing\n", title: "Signs Your Window Tint Is Failing " }), PASS]);
  assert.equal(r.requests, 2);
  assert.equal(r.weekObj.post.slug, "signs-your-window-tint-is-failing");
  assert.equal(r.weekObj.post.title, "Signs Your Window Tint Is Failing");
});

// ---------- the run ----------

const OTHER = "second.example", THIRD = "third.example";
const CLIENTS = [{ domain: c0.domain, otherTowns: [] }, { domain: OTHER, otherTowns: [] }, { domain: THIRD, otherTowns: [] }];
const NOW = new Date("2026-12-07T15:23:00Z");                      // Monday 10:23 AM in New York
const SERP = [{ searchQuery: { term: "car window tinting" }, peopleAlsoAsk: [{ question: "Why does window tint turn purple?" }, { question: "How do you clean tinted windows?" }, { question: "How much does window tint cost?" }], relatedQueries: [{ title: "window tinting ukiah" }] }];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "blog-write-"));
// Answers for any client: a post of its own on the first search offered, and an edit pass that lets it through.
function smartAsk() {
  let n = 0;
  return fakeAsk([(req, kind) => {
    if (kind === "edit") return PASS;
    const domain = req.prompt.match(/Website: https:\/\/([^/\s]+)\//)[1];
    return distinct(++n, { keyword: offered(req.prompt)[0], caption_instagram: `Read it at ${domain} #WindowTint #Ukiah #CarTint` });
  }]);
}
function world(deps = {}) {
  const dataDir = tmp(), outDir = tmp();
  const asked = { sites: [], serp: [] };
  const all = {
    readSiteFn: async (domain) => { asked.sites.push(domain); return { ...SITE, domain, origin: `https://${domain}` }; },
    fetchSerpFn: async (queries) => { asked.serp.push(queries); return SERP; },
    askFn: fakeAsk([GOOD, PASS]),
    wait: async () => {}, log: () => {}, apifyToken: "t",
    ...deps,
  };
  const seed = (domain, p = pool(A, B, C, D)) => writeJson(fileOf.pool(dataDir, domain), p);
  const out = (domain) => readJson(path.join(outDir, `${domain}.json`));
  const handedPool = (domain) => readJson(path.join(outDir, `${domain}.pool.json`));
  const runNote = () => (fs.existsSync(path.join(outDir, "run.txt")) ? fs.readFileSync(path.join(outDir, "run.txt"), "utf8").trim() : null);
  const go = (args = {}) => runWrite({ dataDir, outDir, clients: CLIENTS, now: NOW, domains: [c0.domain], mode: "live", ...args, deps: all });
  return { dataDir, outDir, asked, deps: all, seed, out, handedPool, runNote, go };
}

test("live: a client with no week file gets his post, handed over with his pool", async () => {
  const w = world();
  w.seed(c0.domain);
  const res = await w.go();
  const out = w.out(c0.domain);
  assert.deepEqual({ kind: out.kind, domain: out.domain, week: out.week, state: out.state, requests: out.requests }, { kind: "week", domain: c0.domain, week: "2026-12-07", state: "written", requests: 2 });
  assert.deepEqual(out.post, GOOD);
  assert.ok(Array.isArray(out.scores) && out.scores.length > 0);
  assert.deepEqual(w.handedPool(c0.domain).candidates.map((c) => c.text), [A, B, C, D]);
  assert.equal(res.ok, true);
  assert.equal(res.runReason, "");
  assert.equal(w.runNote(), null);
  assert.deepEqual(w.asked.serp, [], "four unused searches are enough: Apify is not asked");
  assert.ok(!fs.existsSync(fileOf.week(w.dataDir, c0.domain, "2026-12-07")), "the write job never writes into the data folder");
});

test("live: a client whose week already has a file is left alone", async () => {
  const w = world();
  w.seed(c0.domain);
  writeWeek(w.dataDir, c0.domain, makeWeek("2026-12-07", { state: "failed", reason: "an earlier run gave up" }));
  const res = await w.go();
  assert.deepEqual(w.asked.sites, []);
  assert.equal(w.deps.askFn.calls.length, 0);
  assert.deepEqual(fs.readdirSync(w.outDir), []);
  assert.equal(res.ok, true);
});

test("dry and preview write a draft, never a week", async () => {
  for (const mode of ["dry", "preview"]) {
    const w = world();
    w.seed(c0.domain);
    await w.go({ mode });
    const out = w.out(c0.domain);
    assert.equal(out.kind, "draft");
    assert.deepEqual(out.post, GOOD);
    assert.ok(!("week" in out) && !("state" in out), "a draft is outside the week states");
  }
});

test("an existing draft is left alone unless a rewrite is asked for", async () => {
  const w = world();
  w.seed(c0.domain);
  writeJson(fileOf.draft(w.dataDir, c0.domain), { writtenAt: "2026-12-05T20:00:00.000Z", post: GOOD });
  const res = await w.go({ mode: "preview" });
  assert.equal(w.deps.askFn.calls.length, 0);
  assert.deepEqual(fs.readdirSync(w.outDir), []);
  assert.equal(res.ok, true);
  await w.go({ mode: "preview", rewrite: true });
  assert.equal(w.out(c0.domain).kind, "draft");
  assert.deepEqual(offered(w.deps.askFn.calls[0].prompt), [A, B, C, D], "a rewrite may take the old draft's search again");
});

test("live with adopt: a waiting draft is this week's post, so nothing new is written for that client", async () => {
  const w = world();
  w.seed(c0.domain);
  writeJson(fileOf.draft(w.dataDir, c0.domain), { writtenAt: "2026-12-05T20:00:00.000Z", post: GOOD });
  const res = await w.go({ adopt: true });
  assert.equal(w.deps.askFn.calls.length, 0);
  assert.deepEqual(w.asked.sites, [], "his site is not even read");
  assert.deepEqual(fs.readdirSync(w.outDir), []);
  assert.equal(res.ok, true);
  assert.match(res.summary, /his draft is taken as this week's post/);

  const none = world();
  none.seed(c0.domain);
  await none.go({ adopt: true });
  assert.equal(none.out(c0.domain).state, "written", "with no draft waiting the post is written as on any Monday");

  const taken = world();
  taken.seed(c0.domain);
  writeJson(fileOf.draft(taken.dataDir, c0.domain), { writtenAt: "2026-12-05T20:00:00.000Z", post: GOOD });
  writeWeek(taken.dataDir, c0.domain, makeWeek(WEEK, { state: "failed", reason: "the site could not be read" }));
  const again = await taken.go({ adopt: true });
  assert.doesNotMatch(again.summary, /his draft is taken/, "a week that already has a file keeps it");

  const preview = world();
  preview.seed(c0.domain);
  writeJson(fileOf.draft(preview.dataDir, c0.domain), { writtenAt: "2026-12-05T20:00:00.000Z", post: GOOD });
  await preview.go({ mode: "preview", adopt: true, rewrite: true });
  assert.equal(preview.out(c0.domain).kind, "draft", "outside a live run adopt means nothing");
});

test("live: the search of a waiting draft is not offered", async () => {
  const w = world({ askFn: fakeAsk([goodPost({ keyword: B }), PASS]) });
  w.seed(c0.domain, pool(A, B, C, D, E));
  writeJson(fileOf.draft(w.dataDir, c0.domain), { writtenAt: "2026-12-05T20:00:00.000Z", post: GOOD });
  await w.go();
  assert.deepEqual(offered(w.deps.askFn.calls[0].prompt), [B, C, D, E]);
  assert.equal(w.out(c0.domain).state, "written");
});

test("a site that cannot be read is tried twice, then the week fails with that sentence", async () => {
  let tries = 0;
  const readSiteFn = async () => { tries++; throw new Error("the site could not be read (503)"); };
  const w = world({ readSiteFn });
  const res = await w.go();
  const out = w.out(c0.domain);
  assert.deepEqual({ kind: out.kind, state: out.state, reason: out.reason, requests: out.requests }, { kind: "week", state: "failed", reason: "the site could not be read (503)", requests: 0 });
  assert.equal(tries, 2);
  assert.equal(res.ok, true, "a verdict was reached");
  const d = world({ readSiteFn: async () => { throw new TypeError("MODELWORDS odd failure"); } });
  await d.go({ mode: "dry" });
  const note = d.out(c0.domain);
  assert.deepEqual({ kind: note.kind, reason: note.reason }, { kind: "draft", reason: "the site could not be read" });
  assert.ok(!note.post, "in a dry run the failure is a note, not a week");
});

test("a site that does not name its city fails before anything is pulled or asked", async () => {
  const w = world({ readSiteFn: async (domain) => ({ ...SITE, domain, city: null }) });
  await w.go();
  const out = w.out(c0.domain);
  assert.equal(out.state, "failed");
  assert.match(out.reason, /city/);
  assert.deepEqual(w.asked.serp, [], "no paid pull for a post that cannot be written");
  assert.equal(w.deps.askFn.calls.length, 0);
});

test("the pool is topped up when fewer than four unused searches remain", async () => {
  const w = world();
  w.seed(c0.domain, { ...pool(A, B), refills: 3 });
  await w.go();
  assert.deepEqual(w.asked.serp, [queriesFor(SITE, 3)]);
  const handed = w.handedPool(c0.domain);
  assert.equal(handed.refills, 4);
  assert.equal(handed.pulledAt, NOW.toISOString());
  assert.deepEqual(handed.candidates.map((c) => c.text), [A, B, "Why does window tint turn purple?", "How do you clean tinted windows?", "window tinting ukiah"]);
  assert.equal(w.out(c0.domain).state, "written");
});

const MORE = ["how to clean car windows", "should you tint a leased car", "can you tint your own car"];   // open, and not about window tint
const FOCUSED = [{ domain: c0.domain, otherTowns: [], focus: FOCUS }];

test("in the focus's week only searches about it count as open: they are pulled, and the writer is offered nothing else", async () => {
  const w = world({ askFn: fakeAsk([goodPost({ keyword: "Why does window tint turn purple?" }), PASS]) });
  w.seed(c0.domain, { ...pool(B, E, ...MORE), refills: 3 });
  await w.go({ clients: FOCUSED });
  assert.deepEqual(w.asked.serp, [queriesFor(SITE, 0, FOCUS), queriesFor(SITE, 1, FOCUS)], "five open searches, none about it");
  assert.deepEqual(offered(w.deps.askFn.calls[0].prompt), ["Why does window tint turn purple?"]);
  const handed = w.handedPool(c0.domain);
  assert.deepEqual([handed.refills, handed.focusRefills], [3, 2]);
  assert.equal(w.out(c0.domain).state, "written");
});

test("in the other weeks nothing is pulled about the focus, and none of its searches is offered", async () => {
  const w = world({ askFn: fakeAsk([goodPost({ keyword: B }), PASS]) });
  w.seed(c0.domain, pool(C, D, B, E, ...MORE));
  writeWeek(w.dataDir, c0.domain, makeWeek("2026-11-30", { state: "written", post: distinct(3, { keyword: A }) }));
  await w.go({ clients: FOCUSED });
  assert.deepEqual(w.asked.serp, []);
  assert.deepEqual(offered(w.deps.askFn.calls[0].prompt), [B, E, ...MORE]);
});

test("in the other weeks the focus's open searches do not stand in for the ones his services are short of: those are pulled", async () => {
  const w = world({ askFn: fakeAsk([goodPost({ keyword: "How do you clean tinted windows?" }), PASS]) });
  w.seed(c0.domain, pool(C, D, "does window tint fade", "can window tint be repaired", "why does window tint peel"));
  writeWeek(w.dataDir, c0.domain, makeWeek("2026-11-30", { state: "written", post: distinct(3, { keyword: A }) }));
  await w.go({ clients: FOCUSED });
  assert.deepEqual(w.asked.serp, [queriesFor(SITE, 1), queriesFor(SITE, 2)]);
  assert.deepEqual(offered(w.deps.askFn.calls[0].prompt), ["How do you clean tinted windows?", "window tinting ukiah"]);
});

test("a focus Google gives nothing for does not cost the client his post: his services are asked about as well", async () => {
  const pulls = [];
  const none = [{ peopleAlsoAsk: [], relatedQueries: [] }];
  const other = [{ peopleAlsoAsk: [{ question: "How do you clean tinted windows?" }], relatedQueries: [] }];
  const w = world({ askFn: fakeAsk([goodPost({ keyword: "How do you clean tinted windows?" }), PASS]), fetchSerpFn: async (q) => { pulls.push(q); return pulls.length > 2 ? other : none; } });
  await w.go({ clients: FOCUSED });
  assert.deepEqual(pulls, [queriesFor(SITE, 0, FOCUS), queriesFor(SITE, 1, FOCUS), queriesFor(SITE, 0), queriesFor(SITE, 1)]);
  assert.equal(w.out(c0.domain).state, "written");
});

test("a failed pull is forgiven while searches remain", async () => {
  const w = world({ fetchSerpFn: async () => { throw new Error("Apify answered 402"); } });
  w.seed(c0.domain, pool(A, B));
  await w.go();
  assert.equal(w.out(c0.domain).state, "written");
  assert.equal(w.handedPool(c0.domain).refills, 1, "a pull that failed does not count as one");
});

test("a new client's first searches stand in for a pull: no search tool, and he still gets his post", async () => {
  const FIRST = ["Why does window tint turn purple?", "How do you clean tinted windows?", "Can you wash a car after tinting?", "What causes window tint to bubble?"];
  const clients = [{ domain: c0.domain, otherTowns: [], firstSearches: FIRST }];
  const down402 = async () => { throw new Error("Apify answered 402"); };
  const w = world({ askFn: smartAsk(), fetchSerpFn: down402 });
  await w.go({ clients });
  assert.equal(w.out(c0.domain).state, "written");
  assert.equal(w.out(c0.domain).post.keyword, FIRST[0]);
  assert.deepEqual(w.handedPool(c0.domain).candidates.map((c) => c.text), FIRST, "they are saved as his pool");
  assert.equal(w.handedPool(c0.domain).refills, 0, "his first pull still asks from the first angle");
  // A run that found nothing had saved an empty pool before the list was written: the list still counts.
  const again = world({ askFn: smartAsk(), fetchSerpFn: down402 });
  again.seed(c0.domain, { pulledAt: "", refills: 0, candidates: [] });
  await again.go({ clients });
  assert.equal(again.out(c0.domain).state, "written");
});

test("an empty pool is pulled twice in one run, from two sets of searches, before the client is put off to a later run", async () => {
  const pulls = [];
  const w = world({ fetchSerpFn: async (q) => { pulls.push(q); return []; } });
  const res = await w.go();
  assert.deepEqual(pulls, [queriesFor(SITE, 0), queriesFor(SITE, 1)]);
  const out = w.out(c0.domain);
  assert.deepEqual({ kind: out.kind, reason: out.reason }, { kind: "later", reason: "no usable search was found" });
  assert.equal(w.handedPool(c0.domain).refills, 2, "the next run asks from other angles");
  assert.equal(w.deps.askFn.calls.length, 0);
  assert.equal(res.ok, false, "nothing could run");
  assert.equal(w.runNote(), "no usable search was found");
});

test("no search and no Apify puts one client off, and the next client still gets his post", async () => {
  const w = world({ askFn: smartAsk(), fetchSerpFn: async () => { throw new Error("Apify answered 402"); } });
  w.seed(OTHER);
  const res = await w.go({ domains: [c0.domain, OTHER] });
  const first = w.out(c0.domain);
  assert.deepEqual({ kind: first.kind, reason: first.reason }, { kind: "later", reason: "no search could be pulled (Apify answered 402)" });
  assert.equal(w.out(OTHER).state, "written");
  assert.equal(res.ok, true);
  assert.equal(w.runNote(), null, "the run went on");
  assert.deepEqual(res.results.map((r) => [r.domain, r.outcome]), [[c0.domain, "later"], [OTHER, "written"]]);
});

test("one fault on Claude's side puts that client off and the run goes on", async () => {
  let n = 0;
  const smart = smartAsk();
  const askFn = async (req) => { if (++n === 1) throw down(); return smart(req); };
  const w = world({ askFn });
  w.seed(c0.domain); w.seed(OTHER);
  const res = await w.go({ domains: [c0.domain, OTHER] });
  assert.deepEqual({ kind: w.out(c0.domain).kind, reason: w.out(c0.domain).reason }, { kind: "later", reason: "Claude's usage limit was reached" });
  assert.equal(w.out(OTHER).state, "written");
  assert.equal(res.ok, true);
  assert.equal(w.runNote(), null);
});

test("two faults on Claude's side in a row stop the run, and the reason is written down", async () => {
  const w = world({ askFn: fakeAsk([down()]) });
  for (const d of [c0.domain, OTHER, THIRD]) w.seed(d);
  const res = await w.go({ domains: [c0.domain, OTHER, THIRD] });
  assert.equal(w.out(c0.domain).kind, "later");
  assert.equal(w.out(OTHER).kind, "later");
  assert.ok(!fs.existsSync(path.join(w.outDir, `${THIRD}.json`)), "the third client is not touched");
  assert.deepEqual(w.asked.sites, [c0.domain, OTHER]);
  assert.equal(w.deps.askFn.calls.length, 2);
  assert.equal(res.ok, false);
  assert.equal(res.runReason, "Claude's usage limit was reached");
  assert.equal(w.runNote(), "Claude's usage limit was reached");
});

test("an error of the job's own for one client puts him off and the others go on", async () => {
  const logged = [];
  const w = world({
    askFn: smartAsk(), log: (line) => logged.push(String(line)),
    readSiteFn: async (domain) => (domain === c0.domain ? { domain, city: "Ukiah", state: "CA" } : { ...SITE, domain, origin: `https://${domain}` }),   // a site with no pages: the job trips over it
  });
  for (const d of [c0.domain, OTHER]) w.seed(d);
  const res = await w.go({ domains: [c0.domain, OTHER] });
  assert.deepEqual({ kind: w.out(c0.domain).kind, reason: w.out(c0.domain).reason }, { kind: "later", reason: "the write job hit an error of its own" });
  assert.equal(w.out(OTHER).state, "written");
  assert.equal(res.ok, true);
  assert.ok(logged.some((l) => l.includes(c0.domain) && /error/i.test(l)), "the job log says what happened");
});

test("the run's request limit stops the run at once", async () => {
  const w = world({ askFn: smartAsk() });
  for (const d of [c0.domain, OTHER]) w.seed(d);
  const res = await w.go({ domains: [c0.domain, OTHER], limit: 3 });
  assert.equal(w.out(c0.domain).state, "written");
  assert.equal(w.out(OTHER).kind, "later");
  assert.match(w.out(OTHER).reason, /limit of 40 Claude requests/);
  assert.equal(w.deps.askFn.calls.length, 3);
  assert.match(w.runNote(), /limit of 40 Claude requests/);
  assert.equal(res.ok, true, "one client was done");
});

test("a post written earlier in the same run counts as another client's post", async () => {
  const w = world({ askFn: smartAsk() });
  for (const d of [c0.domain, OTHER]) w.seed(d, pool(A, B, C, D, E));
  await w.go({ domains: [c0.domain, OTHER] });
  const writes = w.deps.askFn.calls.filter((c) => c.kind === "write");
  assert.deepEqual(offered(writes[0].prompt), [A, B, C, D, E]);
  assert.deepEqual(offered(writes[1].prompt), [B, C, D, E], "the search the first client just took is held back while fresh ones remain");
  assert.deepEqual(w.asked.serp, [], "four fresh searches are enough");
  assert.equal(w.out(OTHER).post.keyword, B);
});

test("another client's posts already live are read from the data folder", async () => {
  const w = world({ askFn: smartAsk() });
  w.seed(OTHER, pool(A, B, C, D, E));
  writeWeek(w.dataDir, c0.domain, { ...makeWeek("2026-11-30", { state: "written", post: distinct(7, { keyword: A }) }), state: "signalled" });
  await w.go({ domains: [OTHER] });
  assert.deepEqual(offered(w.deps.askFn.calls[0].prompt), [B, C, D, E]);
});

test("a name that is not on the client list is refused without reading anything", async () => {
  const w = world();
  const res = await w.go({ domains: ["evil.example", "../x"] });
  assert.deepEqual(w.asked.sites, []);
  assert.equal(w.deps.askFn.calls.length, 0);
  assert.equal(res.ok, false);
  assert.deepEqual(res.results.map((r) => r.outcome), ["refused", "refused"]);
  assert.deepEqual(fs.readdirSync(w.outDir), ["run.txt"]);
  assert.equal(w.runNote(), "a name handed to the write job is not on the client list");
});

test("with no client to write for, the run ends well and says so", async () => {
  const w = world();
  const res = await w.go({ domains: [] });
  assert.equal(res.ok, true);
  assert.match(res.summary, /no client to write for/i);
  assert.deepEqual(fs.readdirSync(w.outDir), []);
});

test("a mode the job does not know is refused", async () => {
  const w = world();
  await assert.rejects(w.go({ mode: "publish" }), /mode/);
});

test("the summary gives each post's title, word count, closest texts and requests", async () => {
  const w = world();
  w.seed(c0.domain);
  const res = await w.go();
  assert.ok(res.summary.includes(GOOD.h1));
  assert.match(res.summary, /\b\d{3,4} words\b/);
  assert.ok((res.summary.match(/\d+%/g) || []).length >= 3, "three sameness scores");
  assert.match(res.summary, /2 requests/);
  assert.ok(res.summary.includes(c0.domain));
});

test("the command reads its settings from the environment and ends well when there is no client", () => {
  const script = fileURLToPath(new URL("../blog/run-write.mjs", import.meta.url));
  const dataDir = tmp(), outDir = tmp(), summary = path.join(tmp(), "summary.md");
  const env = { PATH: process.env.PATH, BLOG_DOMAINS: " , ", BLOG_MODE: "dry", GITHUB_STEP_SUMMARY: summary };
  const ok = spawnSync(process.execPath, [script, dataDir, outDir], { env, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(fs.readFileSync(summary, "utf8"), /no client to write for/i);
  const noArgs = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
  assert.equal(noArgs.status, 2);
  const badMode = spawnSync(process.execPath, [script, dataDir, outDir], { env: { ...env, BLOG_MODE: "publish" }, encoding: "utf8" });
  assert.equal(badMode.status, 2);
});

// ---------- the writer's rules ----------

test("rule 5 tells the writer that a number from the website may only be repeated in the website's exact words", () => {
  assert.match(RULES, /\n5\. No statistic\.[^\n]*in the website's exact words/);
});
