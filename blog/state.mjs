// Week ids and the data files kept on the blog-data branch (design 7.4).
// A client's week is in one state and only ever moves forward, one step at a time:
//   failed (writing gave up, final)  |  written -> deployed -> proven -> signalled
import fs from "node:fs";
import path from "node:path";

export const STATES = ["failed", "written", "deployed", "proven", "signalled"];

const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" });
const BACK = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

const nyParts = (date) => Object.fromEntries(NY.formatToParts(date).map((x) => [x.type, x.value]));

// The Monday (YYYY-MM-DD) of the week this instant falls in, by the calendar in New York.
export function weekOf(date) {
  const p = nyParts(date);
  return new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) - BACK[p.weekday])).toISOString().slice(0, 10);
}

// The day (YYYY-MM-DD) this instant falls on, by the calendar in New York. A post is dated with it.
export function dayOf(date) {
  const p = nyParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function isWeek(s) {
  if (typeof s !== "string" || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && d.getUTCDay() === 1;
}

// Names become folder names, so only a plain lower-case host name is taken.
export const isDomain = (s) => typeof s === "string" && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(s);
const domainOk = (domain) => { if (!isDomain(domain)) throw new Error(`not a domain: ${domain}`); return domain; };
const weekOk = (week) => { if (!isWeek(week)) throw new Error(`not a week id: ${week}`); return week; };

export const fileOf = {
  week: (dir, domain, week) => path.join(dir, domainOk(domain), "weeks", `${weekOk(week)}.json`),
  draft: (dir, domain) => path.join(dir, domainOk(domain), "preview.json"),   // the one draft of a dry or preview run
  pool: (dir, domain) => path.join(dir, domainOk(domain), "pool.json"),
  shell: (dir, domain) => path.join(dir, domainOk(domain), "shell.json"),     // the look of his site, as last read
  runAlerts: (dir) => path.join(dir, "run-alerts.json"),
};

// A missing file gives the fallback. A broken one stops the run: data is never quietly started over.
export function readJson(file, fallback = null) {
  if (!fs.existsSync(file)) return fallback;
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new Error(`${file} is not valid JSON`); }
}

export function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`);
}

export function makeWeek(week, { state, post = null, reason = "" }) {
  weekOk(week);
  if (state !== "written" && state !== "failed") throw new Error(`a new week's state is written or failed, not ${state}`);
  if (state === "written" && !post) throw new Error("a written week carries its post");
  return { week, state, alerted: false, reason: String(reason || ""), publishedAt: "", post: post || null };
}

export const readWeek = (dir, domain, week) => readJson(fileOf.week(dir, domain, week));

export function writeWeek(dir, domain, weekObj) {
  if (!STATES.includes(weekObj?.state)) throw new Error(`no such state: ${weekObj?.state}`);
  writeJson(fileOf.week(dir, domain, weekObj.week), weekObj);
}

export function listWeeks(dir, domain) {
  const folder = path.join(dir, domainOk(domain), "weeks");
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder)
    .map((name) => /^(\d{4}-\d\d-\d\d)\.json$/.exec(name)?.[1])
    .filter(isWeek).sort()
    .map((week) => readWeek(dir, domain, week));
}

export function advance(weekObj, to) {
  const from = weekObj?.state, at = STATES.indexOf(from), next = STATES.indexOf(to);
  if (next < 1) throw new Error(`a week cannot move to ${to}`);
  if (from === "failed") throw new Error("a failed week is never written again that week");
  if (next !== at + 1) throw new Error(`a week cannot move from ${from} to ${to}`);
  return { ...weekObj, state: to };
}

// The weeks that carry a post at state `from` or later, newest first.
export function livePosts(weeks, from = "written") {
  const min = STATES.indexOf(from);
  if (min < 1) throw new Error(`no such state to count from: ${from}`);
  return weeks.filter((w) => w?.post && STATES.indexOf(w.state) >= min).sort((a, b) => (a.week < b.week ? 1 : -1));
}
