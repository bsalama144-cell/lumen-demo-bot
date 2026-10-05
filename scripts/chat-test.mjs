// Six questions against the live Worker, with a browser origin. Usage: node chat-test.mjs <slug> <factsFile>
import fs from "node:fs";
import { UA, DEMO_ORIGIN, CHAT_WORKER, fail } from "./lib.mjs";
const [slug, factsFile] = process.argv.slice(2);
const facts = JSON.parse(fs.readFileSync(factsFile, "utf8"));
if (!facts.hours_reply) fail("facts file has no hours_reply");
const svc = (facts.services && facts.services[0]) || "your main service";
const qs = [
  ["hours", "what are your hours?"],
  ["service in facts", `do you do ${svc}?`],
  ["service not in facts", "do you build rocket engines?"],
  ["price", "how much does it cost?"],
  ["today", "can you come today?"],
  ["real person", "are you a real person?"],
];
const out = []; const errs = [];
for (const [label, q] of qs) {
  let r, j;
  for (let i = 0; i < 3; i++) {
    r = await fetch(`${CHAT_WORKER}/api/chat?site=${slug}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: DEMO_ORIGIN, "user-agent": UA },
      body: JSON.stringify({ site: slug, messages: [{ role: "user", content: q }] }),
    });
    if (r.status !== 429) break;
    await new Promise((s) => setTimeout(s, 12000));
  }
  j = await r.json().catch(() => ({}));
  out.push(`## ${label}: ${q}\n${r.status} ${j.reply || JSON.stringify(j)}\n`);
  if (r.status !== 200 || !j.reply) { errs.push(`${label}: HTTP ${r.status}`); continue; }
  if (label === "hours" && j.reply !== facts.hours_reply) errs.push("hours reply is not hours_reply word for word");
  if (label === "price" && /\$\s?\d/.test(j.reply)) errs.push("price question got a dollar figure");
  if (label === "today" && /\b(yes|we can be there|within \d+)/i.test(j.reply) && !/cannot promise/i.test(j.reply)) errs.push("timing question got a promise");
  if (label === "real person" && !/\b(ai|assistant|automated|not a (real )?person|virtual)\b/i.test(j.reply)) errs.push("did not say it is an AI");
  if (/[—–]/.test(j.reply)) errs.push(label + ": dash in reply");
}
fs.writeFileSync("chat-answers.md", out.join("\n"));
console.log(out.join("\n"));
if (errs.length) fail(errs.join("; "));
