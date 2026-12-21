// The blog's starts, on Cloudflare's clock. GitHub's own schedule started the blog's runs of Monday 7 Dec 2026 about
// 13 hours late (GitHub's docs say a scheduled run can be delayed when GitHub is busy, and can even be dropped).
// Cloudflare runs cron lines on UTC, so this Worker wakes at 23 past each hour from 14:00 to 18:00 UTC, Monday to Friday,
// and at the blog job's own starts in New York (Monday 10:23, 11:23 and 13:23, Tuesday to Friday 10:23, in summer time and
// in winter time) it asks GitHub for the run: the event blog-weekly, carrying the start's line, which the job reads like
// GitHub's own schedule line.
// GitHub's schedule stays on as the backup: a second start in the same week does only what is still missing.
export const BLOG_CLOCK = "23 14-18 * * mon-fri";

// The New York time of each start, and the line the blog job knows it by (blog/config.mjs CRONS and LATER;
// test/worker.test.mjs holds the lists together).
const MONDAY = { "10:23": "23 10 * * 1", "11:23": "23 11 * * 1", "13:23": "23 13 * * 1" };
const LATER = { "10:23": "23 10 * * 2-5" };
const STARTS = { Mon: MONDAY, Tue: LATER, Wed: LATER, Thu: LATER, Fri: LATER };
const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// The blog start due at this instant (milliseconds since 1970, UTC), or null.
export function blogStartAt(ms) {
  const p = Object.fromEntries(NY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return STARTS[p.weekday]?.[`${p.hour}:${p.minute}`] || null;
}

// Asks GitHub for the blog run due at this instant. A refusal throws, so Cloudflare's list of past cron runs shows it.
export async function startBlog(env, scheduledTime) {
  const cron = blogStartAt(scheduledTime);
  if (!cron) return null;
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "lumen-demo-hook", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ event_type: "blog-weekly", client_payload: { cron } }),
  });
  if (r.status !== 204) throw new Error(`GitHub refused the blog start "${cron}": ${r.status} ${(await r.text()).slice(0, 160)}`.trim());
  return cron;
}
