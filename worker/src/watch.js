// The watch on every demo build this Worker starts, run on Cloudflare's clock, not GitHub's.
// From 18 Dec 2026, 4:23 PM ET, GitHub refused to start any job on the account: the free monthly Actions allowance was
// used up and no card was on file. Each build-demo run failed in 3 seconds without running a step, so the run's own
// notify-failure job never ran either: no demo-failed tag, no note, no alert, and four leads who said yes heard nothing
// for up to 17 hours. Anything that runs on GitHub goes quiet in that case, so the alarm lives here.
//
// When a start goes through (GitHub answered 204), the Worker writes watch:<contact id> with the time. Every 10 minutes
// it reads its watches. Once a build is WATCH_AFTER_MS old, the contact tells what happened. 45 minutes, because when
// GitHub fails partway the bot starts the demo again itself, 5 and then 15 minutes later (scripts/retry.mjs), and its
// third try has shipped or reported by then; a normal demo is out in about 3 minutes:
//   stop-reply             the ship step skipped him on purpose: nothing to say
//   demo-ready             his demo went out (a contact who already had a demo before cannot be told apart: no alarm)
//   demo-failed, with a "Demo build failed" note from after the start: the bot's own failure step already alerted
//   anything else          nothing came back: a note naming the wait, and demo-failed put on fresh (taken off first if
//                          an older failure left it there), so the "Auto Demo: Failed" workflow alerts Baraa
// The watch is dropped once it is answered. A contact GoHighLevel will not read keeps his watch for the next tick, and
// every watch ends by itself after KEEP_SECONDS.
export const WATCH_CLOCK = "*/10 * * * *";
export const WATCH_AFTER_MS = 45 * 60 * 1000;
export const WATCH_PREFIX = "watch:";
const KEEP_SECONDS = 3 * 24 * 3600;

export async function watchBuild(env, contactId, name, now = Date.now()) {
  await env.SEEN.put(WATCH_PREFIX + contactId, String(now), { expirationTtl: KEEP_SECONDS, metadata: { at: now, name: String(name || "").slice(0, 80) } });
}

const FAILED_NOTE = "Demo build failed: ";

// ghl(env, method, path, body) is the Worker's GoHighLevel call. Returns what it did, for the log and the tests.
export async function checkBuilds(env, now, ghl) {
  // every page first, then the answers: a watch dropped while the list is still being read cannot move a page
  const keys = [];
  let cursor;
  do {
    const page = await env.SEEN.list({ prefix: WATCH_PREFIX, cursor });
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const done = [];
  for (const k of keys) {
    const id = k.name.slice(WATCH_PREFIX.length);
    const at = Number(k.metadata && k.metadata.at) || 0;
    if (at && now - at < WATCH_AFTER_MS) continue;
    try {
      const tags = (((await ghl(env, "GET", `/contacts/${id}`)).contact || {}).tags || []).map((t) => String(t).trim().toLowerCase());
      let what;
      if (tags.includes("stop-reply")) what = "said stop";
      else if (tags.includes("demo-ready")) what = "demo out";
      else if (tags.includes("demo-failed") && await failedSince(env, ghl, id, at)) what = "bot alerted";
      else {
        const mins = at ? Math.round((now - at) / 60000) : null;
        const body = FAILED_NOTE + `no demo link ${mins ? mins + " minutes" : "long"} after the build started, and the bot ` +
          "itself never reported. GitHub is likely refusing to run the demo bot (billing or an outage): check its runs on " +
          "GitHub, then tag build-demo again.";
        await ghl(env, "POST", `/contacts/${id}/notes`, { body });
        if (tags.includes("demo-failed")) await ghl(env, "DELETE", `/contacts/${id}/tags`, { tags: ["demo-failed"] });
        await ghl(env, "POST", `/contacts/${id}/tags`, { tags: ["demo-failed"] });
        what = "alarm";
      }
      await env.SEEN.delete(k.name);
      done.push([id, what]);
      console.log(`watch: ${id} (${(k.metadata && k.metadata.name) || "?"}): ${what}`);
    } catch (e) {
      console.log(`watch: ${id} kept for the next tick: ${String((e && e.message) || e)}`);
    }
  }
  return done;
}

// A "Demo build failed" note added after this build started: the bot's notify-failure step (or this watch) said so.
async function failedSince(env, ghl, id, at) {
  const notes = (await ghl(env, "GET", `/contacts/${id}/notes`)).notes || [];
  return notes.some((n) => String(n.body || "").startsWith(FAILED_NOTE) && Date.parse(n.dateAdded || n.createdAt || 0) >= at);
}
