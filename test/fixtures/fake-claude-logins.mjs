#!/usr/bin/env node
// Stand-in for the Claude command line in the login tests. It never reaches the network. Each call adds a line to
// FAKE_CALLS saying which logins it was given, and answers as FAKE_KEY says for a call with an API key and as FAKE_PLAN
// says for a call with the plan token: "ok", or how it fails, in the words the command line really uses (2.1.289).
import fs from "node:fs";

let stdin = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) stdin += chunk;
const key = process.env.ANTHROPIC_API_KEY, plan = process.env.CLAUDE_CODE_OAUTH_TOKEN;
const login = key !== undefined ? "key" : plan !== undefined ? "plan" : "none";
fs.appendFileSync(process.env.FAKE_CALLS, JSON.stringify({ login, key, plan, retries: process.env.CLAUDE_CODE_MAX_RETRIES, asked: stdin.length > 0 }) + "\n");
const nth = fs.readFileSync(process.env.FAKE_CALLS, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((c) => c.login === login).length;
const how = String((login === "key" ? process.env.FAKE_KEY : process.env.FAKE_PLAN) || "ok").split(",");
const say = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const no = (result, status) => { say({ type: "result", subtype: "success", is_error: true, api_error_status: status, num_turns: 1, result }); process.exit(1); };
switch (how[Math.min(nth, how.length) - 1]) {
  case "bad key": no("Invalid API key · Fix external API key", 401); break;
  case "no credit": no("Credit balance is too low", 400); break;
  case "limit": say({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }); no("You've hit your limit · resets 3pm", 429); break;
  case "bad answer": say({ type: "result", subtype: "error_max_turns", is_error: true, num_turns: 5 }); process.exit(1); break;
  default: say({ type: "result", subtype: "success", is_error: false, num_turns: 1, structured_output: JSON.parse(fs.readFileSync(process.env.FAKE_CLAUDE_ANSWER, "utf8")) });
}
