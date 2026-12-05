// One alert an outage, not one a demo. When Cloudflare's free drawing runs out, every demo built until it comes back
// carries the name in plain type instead of a drawn logo: 21 demos in a row from 2026-11-30 23:00 UTC to 12-01 20:00 UTC.
// Baraa asked to hear of it (2026-12-05), so the first of them tags its contact logo-plain (build-demo.yml, "Alert when
// the logo is plain type") and the time goes here. The next ones stay quiet until a logo is drawn again (aiart.mjs
// clears the time) or a day has passed, so an outage that lasts days gives one alert a day.
// The times live in alerts.json on the library branch: only ship jobs write that branch, one at a time.
// Usage: node alerts.mjs due <libraryDir> <name>   exits 0 when an alert may go out, 1 when one went out for this outage
//        node alerts.mjs mark <libraryDir> <name>  records that one went out now
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY = 24 * 3600;
const fileOf = (dir) => path.join(dir, "alerts.json");

export function load(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(fileOf(dir), "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? j : {};
  } catch { return {}; }
}
const save = (dir, j) => fs.writeFileSync(fileOf(dir), JSON.stringify(j) + "\n");

// a time from the future (a wrong clock) counts as none, so it can never silence the alert
export function due(dir, name, now = Date.now() / 1000) {
  const t = Number(load(dir)[name]);
  return !(t > now - DAY && t <= now + 600);
}
export function mark(dir, name, now = Date.now() / 1000) {
  save(dir, { ...load(dir), [name]: Math.round(now) });
}
// true when there was a time to clear
export function clear(dir, name) {
  const j = load(dir);
  if (!Object.prototype.hasOwnProperty.call(j, name)) return false;
  delete j[name];
  save(dir, j);
  return true;
}

// run as a command (also through a link to the scripts folder, as the tests run it), not when imported
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) {
  const [cmd, dir, name] = process.argv.slice(2);
  if (!dir || !/^[a-z_]+$/.test(name || "")) { console.error("usage: node alerts.mjs due|mark <libraryDir> <name>"); process.exit(2); }
  if (cmd === "due") process.exit(due(dir, name) ? 0 : 1);
  else if (cmd === "mark") { fs.mkdirSync(dir, { recursive: true }); mark(dir, name); }
  else { console.error("unknown command"); process.exit(2); }
}
