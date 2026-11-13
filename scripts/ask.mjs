// Fast build, step 2 (build job). One Claude request: the contact sheet image plus the brief in, words and choices out.
// Claude gets no tools at all (--tools ""), so it cannot run commands, write files, reach the network or open any other
// file; the only thing it sees is this message. At most 5 turns: an answer that breaks the schema is sent back to it. The answer must match scripts/fast-schema.mjs.
// A refusal for a rate limit is retried once after 20 seconds. Usage: node ask.mjs   (CLAUDE_BIN = path to claude)
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fail } from "./lib.mjs";
import { SCHEMA, PROMPT } from "./fast-schema.mjs";

const CLIENT = process.env.CLIENT_MODE === "1"; // client build: the client answer shape and prompt (scripts/client-schema.mjs)
const ASK = CLIENT ? await import("./client-schema.mjs").then((m) => ({ schema: m.CLIENT_SCHEMA, prompt: m.CLIENT_PROMPT })) : { schema: SCHEMA, prompt: PROMPT };

const DIR = "work/fast";
const brief = fs.readFileSync(`${DIR}/brief.txt`, "utf8");
const content = [];
if (fs.existsSync(`${DIR}/sheet.jpg`)) {
  content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(`${DIR}/sheet.jpg`).toString("base64") } });
}
if (fs.existsSync(`${DIR}/graphics.jpg`)) { // logo-like photos, large, with a grid for logo_crop
  content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(`${DIR}/graphics.jpg`).toString("base64") } });
}
if (fs.existsSync(`${DIR}/levels.jpg`)) { // photos that may be crooked, large, with a grid of true verticals, for crooked
  content.push({ type: "text", text: "Level check image:" });
  content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: fs.readFileSync(`${DIR}/levels.jpg`).toString("base64") } });
}
content.push({ type: "text", text: `${ASK.prompt}\n\n<profile>\n${brief}</profile>` });
const input = JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";

const args = ["-p", "--model", "claude-sonnet-5-5", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
  "--tools", "", "--max-turns", "5", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
  "--system-prompt", "You write the words for a small local business website from its Google profile. You answer only through the structured output.",
  "--json-schema", JSON.stringify(ASK.schema)];

function once() {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const env = { ...process.env };
    if (env.CLAUDE_CODE_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = env.CLAUDE_CODE_OAUTH_TOKEN.trim();
    const kid = spawn(process.env.CLAUDE_BIN || "claude", args, { stdio: ["pipe", "pipe", "pipe"], env });
    let out = "", err = "";
    const timer = setTimeout(() => kid.kill("SIGKILL"), 180000);
    kid.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, result: null, limited: false, err: String(e.message || e), secs: 0 }); });
    kid.stdout.on("data", (d) => (out += d));
    kid.stderr.on("data", (d) => (err += d));
    kid.on("close", (code) => {
      clearTimeout(timer);
      const msgs = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const result = msgs.find((m) => m.type === "result");
      const limited = msgs.some((m) => m.type === "rate_limit_event" && m.rate_limit_info && m.rate_limit_info.status === "rejected")
        || /rate.?limit|usage limit|hit your limit|429/i.test(`${err} ${result ? result.result || "" : ""}`) && !(result && result.structured_output);
      resolve({ code, result, limited, err: err.slice(-400), secs: Math.round((Date.now() - t0) / 1000) });
    });
    kid.stdin.end(input);
  });
}

let r = await once();
if (r.limited) {
  console.error("Claude hit a rate limit; one more try in 20 seconds");
  await new Promise((s) => setTimeout(s, 20000));
  r = await once();
}
const res = r.result;
if (!res || res.is_error || !res.structured_output) {
  fail(`fast Claude request failed${r.limited ? " (rate limit)" : ""}: ${res ? `${res.subtype} ${String(res.result || "").slice(0, 200)}` : `exit ${r.code} ${r.err}`}`);
}
fs.writeFileSync(`${DIR}/answer.json`, JSON.stringify(res.structured_output, null, 1));
console.log(`claude ok: ${r.secs}s, ${res.num_turns} turns`);
