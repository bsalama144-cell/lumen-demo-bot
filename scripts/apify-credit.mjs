// How much of the paid Google reader's free monthly credit (Apify) is used. Every build prints one line, and from 80% a
// warning on the run. Never stops a build. Usage: node apify-credit.mjs   (APIFY_TOKEN)
import path from "node:path";
import { fileURLToPath } from "node:url";

// the answer of https://docs.apify.com/api/v2/users-me-limits-get, in lines for the log
export function creditLines(answer) {
  const d = (answer && answer.data) || {};
  const used = d.current && d.current.monthlyUsageUsd, most = d.limits && d.limits.maxMonthlyUsageUsd;
  if (!(typeof used === "number" && most > 0)) return ["paid Google reader: credit not read"];
  const until = String((d.monthlyUsageCycle && d.monthlyUsageCycle.endAt) || "").slice(0, 10) || "the end of its month";
  const line = `paid Google reader: $${used.toFixed(2)} of $${most.toFixed(2)} used until ${until}`;
  return used < most * 0.8 ? [line] : [line, `::warning title=Google reader credit::${line}. When it is used up, demos are built from the business's own Google page, with 5 reviews at most, until it comes back.`];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const token = (process.env.APIFY_TOKEN || "").replace(/\s+/g, "");
  const answer = token && await fetch("https://api.apify.com/v2/users/me/limits", { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => null);
  console.log(creditLines(answer).join("\n"));
}
