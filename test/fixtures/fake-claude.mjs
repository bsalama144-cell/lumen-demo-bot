#!/usr/bin/env node
// Stand-in for the Claude command line in tests. Reads the whole request from stdin, records it with the arguments in
// the file named by FAKE_CLAUDE_LOG, and answers with one result line whose structured output is the JSON in the file
// named by FAKE_CLAUDE_ANSWER. It never reaches the network.
import fs from "node:fs";

let stdin = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) stdin += chunk;
fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ argv: process.argv.slice(2), stdin }));
const answer = JSON.parse(fs.readFileSync(process.env.FAKE_CLAUDE_ANSWER, "utf8"));
process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 1, structured_output: answer }) + "\n");
