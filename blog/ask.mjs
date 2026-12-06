// One request to Claude through the Claude Code tool, in the pattern of scripts/ask.mjs (design 7.5 and C9).
// Claude gets no tools at all (--tools ""): it cannot run a command, read a file or reach the network. All it sees is the
// prompt, and all it can give back is an answer in the schema's shape. A rate limit is tried once more after 20 seconds.
// An error is a plain sentence of this file's own. Nothing Claude wrote and nothing from the prompt is ever in one,
// because the sentence travels on to a week file and to a note in GoHighLevel.
//   kind "service": Claude or its tool could not do the work. A later run can try again.
//   kind "answer":  Claude answered, with nothing usable in it. The caller decides whether to ask again.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { MODEL } from "./config.mjs";

const SECRET = /TOKEN|KEY|SECRET|PASSWORD|CREDENTIAL/i;
const OWN = /^(?:CLAUDE_|ANTHROPIC_)/;
const problem = (kind, message) => Object.assign(new Error(message), { kind });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const word = (v) => String(v ?? "none").replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "none";
// The models that answered, as the tool's result line names them (modelUsage: one entry per model), cut down to plain
// characters. The tool may use a small helper model beside the one asked for.
const modelsOf = (res) => {
  const usage = res && res.modelUsage;
  if (!usage || typeof usage !== "object" || Array.isArray(usage)) return [];
  return Object.keys(usage).map((k) => k.replace(/[^a-z0-9_.[\]-]/gi, "").slice(0, 60)).filter(Boolean);
};

// What the tool is started with: everything but the keys of other services. The write job holds the Apify key too.
function childEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (OWN.test(k) || !SECRET.test(k)) out[k] = v;
  if (out.CLAUDE_CODE_OAUTH_TOKEN) out.CLAUDE_CODE_OAUTH_TOKEN = out.CLAUDE_CODE_OAUTH_TOKEN.trim();
  return out;
}

// An empty folder to start the tool in, so no CLAUDE.md or settings file of this repository can reach the request.
let emptyDir = null;
function emptyFolder() {
  if (!emptyDir || !fs.existsSync(emptyDir)) emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-ask-"));
  return emptyDir;
}

function once({ bin, args, input, env, timeoutMs, spawnFn }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = "", err = "", timedOut = false, done = false, timer = null, grace = null;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); clearTimeout(grace); resolve({ secs: Math.round((Date.now() - t0) / 1000), ...r }); };
    let kid;
    try { kid = spawnFn(bin, args, { stdio: ["pipe", "pipe", "pipe"], env, cwd: emptyFolder() }); } catch { return finish({ started: false }); }
    timer = setTimeout(() => {
      timedOut = true;
      kid.kill("SIGKILL");
      // A killed tool can leave its pipes open (a process it started still holds them): the close is not waited for forever.
      grace = setTimeout(() => finish({ started: true, code: null, result: null, usable: false, limited: false, timedOut: true }), Math.min(5000, timeoutMs));
    }, timeoutMs);
    kid.on("error", () => finish({ started: false }));
    kid.stdout.on("data", (d) => (out += d));
    kid.stderr.on("data", (d) => (err += d));
    kid.on("close", (code) => {
      const msgs = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const result = msgs.filter((m) => m.type === "result").pop() || null;
      const answer = result && !result.is_error ? result.structured_output : null;
      const usable = !!answer && typeof answer === "object" && !Array.isArray(answer);
      const said = `${err} ${result && result.is_error ? result.result || "" : ""}`;
      const limited = !usable && (msgs.some((m) => m.type === "rate_limit_event" && m.rate_limit_info && m.rate_limit_info.status === "rejected")
        || /rate.?limit|usage limit|hit your limit|\b429\b/i.test(said));
      finish({ started: true, code, result, usable, limited, timedOut });
    });
    kid.stdin.on("error", () => {});   // a tool that died before it read: the close event tells the rest
    kid.stdin.end(input);
  });
}

export async function ask({ system, prompt, schema, model = MODEL, timeoutMs = 300000, spawnFn = spawn, env = process.env, wait = sleep, log = console.error }) {
  const args = ["-p", "--model", model, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    "--tools", "", "--max-turns", "5", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
    "--system-prompt", String(system), "--json-schema", JSON.stringify(schema)];
  const input = JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: String(prompt) }] } }) + "\n";
  const run = () => once({ bin: env.CLAUDE_BIN || "claude", args, input, env: childEnv(env), timeoutMs, spawnFn });

  let r = await run();
  if (r.started && !r.timedOut && r.limited) {
    log("Claude hit a rate limit; one more try in 20 seconds");
    await wait(20000);
    r = await run();
  }
  if (!r.started) throw problem("service", "the Claude tool could not be started");
  if (r.timedOut) throw problem("service", "Claude took too long to answer");
  const res = r.result;
  if (r.usable) {
    const models = modelsOf(res);
    log(`claude ok: ${r.secs}s, ${word(res.num_turns)} turns, model ${models.join(" and ") || "not named"}`);
    if (models.length && !models.some((m) => m.startsWith(model))) log(`claude answered with a model other than the one asked for (${model})`);
    return res.structured_output;
  }
  // What went wrong goes to the job log only: the tool's own labels, and its error text when the tool itself reports an error.
  log(`claude failed after ${r.secs}s: exit ${word(r.code)}, ${res ? `subtype ${word(res.subtype)}, reason ${word(res.terminal_reason)}, status ${word(res.api_error_status)}${res.is_error ? `, said: ${String(res.result || "").replace(/\s+/g, " ").slice(0, 200)}` : ""}` : "no result line"}`);
  if (r.limited) throw problem("service", "Claude's usage limit was reached");
  if (!res) throw problem("service", "the Claude tool stopped without an answer");
  if (!res.is_error || /^error_max/.test(String(res.subtype || ""))) throw problem("answer", "Claude gave no usable answer");
  if (res.api_error_status === 401 || res.api_error_status === 403 || /authentication|not signed in|invalid api key|oauth token/i.test(String(res.result || ""))) throw problem("service", "Claude's sign-in was refused");
  throw problem("service", "Claude could not answer (an error on Claude's side)");
}
