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
// Repair (FAST_REPAIR=1): the checks refused the first answer. Rather than drop to the slow agent build (about 5 minutes
// more), Claude gets its own answer back with the checks' reasons, once, and returns the whole answer with only those
// lines fixed. The same checks then run on it, so nothing the checks refuse can get through this way.
const REPAIR = process.env.FAST_REPAIR === "1" && fs.existsSync(`${DIR}/answer.json`) && fs.existsSync(`${DIR}/check-errors.txt`);
if (REPAIR) {
  const prev = fs.readFileSync(`${DIR}/answer.json`, "utf8"), why = fs.readFileSync(`${DIR}/check-errors.txt`, "utf8").trim();
  content.push({ type: "text", text: `Your earlier answer is below. The site's checks refused it for these reasons:\n${why}\n\nReturn the whole answer again with only those lines fixed. Fix a line by taking the refused words out (a claim the profile does not show is removed, never reworded into another claim). Keep everything else exactly as it was.\n\n<earlier_answer>\n${prev}\n</earlier_answer>` });
}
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
    // each extra round is the answer sent back for breaking the shape; log why, so the prompt can be fixed where it is
    // broken most (every round costs about 15 to 20 seconds of the demo's wait)
    kid.stderr.on("data", (d) => (err += d));
    kid.on("close", (code) => {
      clearTimeout(timer);
      const msgs = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const result = msgs.find((m) => m.type === "result");
      const limited = msgs.some((m) => m.type === "rate_limit_event" && m.rate_limit_info && m.rate_limit_info.status === "rejected")
        || /rate.?limit|usage limit|hit your limit|429/i.test(`${err} ${result ? result.result || "" : ""}`) && !(result && result.structured_output);
      if (process.env.ASK_TRACE === "1") for (const m of msgs) {
        if (m.type !== "assistant" || !m.message) continue;
        const parts = (m.message.content || []).map((c) => c.type === "tool_use" ? `tool_use ${typeof c.input} ${JSON.stringify(c.input).length} chars: ${JSON.stringify(c.input).slice(0, 160)}` : c.type === "thinking" ? `thinking ${String(c.thinking || "").length} chars` : `${c.type} ${String(c.text || "").slice(0, 120)}`);
        console.error(`trace: stop=${m.message.stop_reason} usage=${JSON.stringify(m.message.usage || {})} ${parts.join(" | ")}`);
      }
      if (process.env.ASK_TRACE === "1" && result) console.error(`trace: result usage=${JSON.stringify(result.usage || {})} ms=${result.duration_ms} api_ms=${result.duration_api_ms}`);
      for (const m of msgs) {
        const parts = m.type === "user" && m.message && Array.isArray(m.message.content) ? m.message.content : [];
        for (const c of parts) if (c && c.type === "tool_result" && c.is_error) console.error(`claude round sent back: ${String(Array.isArray(c.content) ? c.content.map((x) => x.text || "").join(" ") : c.content).slice(0, 400)}`);
      }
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
console.log(`claude ok${REPAIR ? " (repair)" : ""}: ${r.secs}s, ${res.num_turns} turns`);
