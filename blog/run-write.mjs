// The write job (design 7.4 steps 1 to 4, 7.5, 7.6). For each client: read his live site, take the real searches still
// open for him, have Claude write one post, check it by script, have a second request judge it, and hand the result over
// as files. This job holds the Claude sign-in and the Apify key and nothing else. It never writes the data folder: the
// ship job takes the handed-over files. Usage: node blog/run-write.mjs <dataDir> <outDir>
//   BLOG_DOMAINS  comma list of client domains, from the who job
//   BLOG_MODE     dry | preview (both write the one draft) | live (writes this week's post)
//   BLOG_REWRITE  1 = write the draft again even when one is there
//   BLOG_ADOPT    1 = live only: a client's waiting draft becomes this week's post (the ship job moves it), so nothing is written for him
// What a client ends a run with:
//   written  a post that passed every check (a week in live mode, the draft otherwise)
//   failed   no post this week, for good: the site could not be read, or the writer gave up (design 7.6)
//   later    nothing decided: Claude or Apify could not be used, or a cap was hit. The week stays open for the next run.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { LIMITS, readClients } from "./config.mjs";
import { ask } from "./ask.mjs";
import { readSite } from "./site.mjs";
import { postProblems, postText, topScores, ownVoice, unbacked } from "./checks.mjs";
import { POST_SCHEMA, EDIT_SCHEMA, WRITER_SYSTEM, EDITOR_SYSTEM, writerPrompt, editPrompt } from "./schema.mjs";
import { usable, siteWordsOf, pick, queriesFor, refill, emptyPool, startPool, fetchSerp, onFocus } from "./keywords.mjs";
import { weekOf, isDomain, fileOf, readJson, writeJson, listWeeks, makeWeek, livePosts } from "./state.mjs";
import { wordCount, oneLine as plain } from "./text.mjs";

const MODES = ["dry", "preview", "live"];
const OFFER = 12;       // searches shown to the writer at once
const LOW_WATER = 4;    // fewer open searches than this: pull more (design 7.5)
const PULLS = 2;        // pulls for one client in one run, each from a new set of searches
const MINUTES = 40;     // no request starts after this long, so a slow run still hands over what it has
const APIFY_SAID = /^(?:APIFY_TOKEN is not set|there are no searches to send to Apify|Apify could not be reached|Apify answered \d{3}|Apify gave no result pages)$/;

const NO_CITY = "the site does not say which city the business is in";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
// The writer's answer with the spaces around every string taken off.
const tidy = (v) => (typeof v === "string" ? v.trim() : Array.isArray(v) ? v.map(tidy) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)])) : v);

class Halt extends Error { constructor(kind, reason) { super(reason); this.stop = { kind, reason }; } }   // no verdict on the week
class GiveUp extends Error {}                                                                                // the week fails with this sentence

const searchCtx = (client, site) => ({ city: site.city, state: site.state, otherTowns: client.otherTowns || [], avoid: client.avoid || [], siteWords: siteWordsOf(site) });
// A client may have a focus: one service his blog pushes (clients.json). It has every other post: this week is the focus's
// when his last post was not about it. used: his posts' searches, newest first.
const focusWeek = (client, used) => Boolean(client.focus && client.focus.length) && !onFocus(used[0], client.focus);
// The searches still open for a client, in the order they are offered. Each is checked against today's rules again.
// With a focus, only the searches of this week's turn are offered: about it, or not about it. None left for the turn: the others.
export function openSearches({ client, site, pool, used = [], usedElsewhere = [] }) {
  const ctx = searchCtx(client, site), about = focusWeek(client, used);
  const open = pick(pool, used, usedElsewhere, (text, c) => usable(c, ctx));
  const turn = open.filter((text) => onFocus(text, client.focus) === about);
  return turn.length ? turn : open;
}

// Write one post for one client (design 7.6): write, script checks, edit pass. A miss at either gate sends the reasons
// back for one rewrite; a second miss moves to the next search, once; then the week fails. A good first answer costs 2
// requests, the worst case 8. Gives { weekObj, stop, scores, requests }: weekObj is the week (written or failed), or null
// with stop = { kind: "cap" | "service" | "search", reason } when nothing could be decided.
export async function writeForClient({ client, week, site, pool, weeks = [], otherPosts = [], extraUsed = [], askFn = ask, budget }) {
  let requests = 0, scores = [];
  const done = (weekObj, stop = null) => ({ weekObj, stop, scores, requests });
  const failed = (reason) => done(makeWeek(week, { state: "failed", reason: plain(reason) }));
  if (!site.city) return failed(NO_CITY);

  const posts = livePosts(weeks).map((w) => w.post);
  const used = [...posts.map((p) => p.keyword), ...extraUsed].filter(Boolean);
  const earlierPosts = posts.map((p) => ({ slug: p.slug, title: p.h1, lead: p.lead, text: postText(p) }));
  const open = openSearches({ client, site, pool, used, usedElsewhere: otherPosts.map((p) => p.keyword).filter(Boolean) });
  if (!open.length) return done(null, { kind: "search", reason: "no usable search was found" });
  const base = { domain: site.domain, city: site.city, state: site.state, used, pages: site.pages, siteText: site.siteText, earlierPosts, otherPosts };

  // One counted request. An answer with nothing usable in it is asked for once more. A fault on Claude's side ends his turn.
  const request = async (req) => {
    for (let again = 0; ; again++) {
      if (requests >= LIMITS.perClient) throw new GiveUp(`the limit of ${LIMITS.perClient} Claude requests for one client was reached`);
      if (budget.until && Date.now() >= budget.until) throw new Halt("cap", "the run ran out of time before every post was written");
      if (budget.left <= 0) throw new Halt("cap", `the run's limit of ${LIMITS.perRun} Claude requests was reached`);
      budget.left--;
      requests++;
      try { return await askFn(req); } catch (e) {
        if (!e || e.kind !== "answer") throw new Halt("service", e && e.kind === "service" ? e.message : "the Claude request failed");
        if (again) throw new GiveUp("Claude gave no usable answer twice in a row");
      }
    }
  };

  // One try: the write, the script checks, and only then the edit pass. Gives the post and the reasons it missed (none: it passed).
  const attempt = async (candidates, problems, previous) => {
    const ctx = { ...base, pool: candidates };
    const post = tidy(await request({ system: WRITER_SYSTEM, prompt: writerPrompt({ ctx, siteName: site.siteName, candidates, problems, previous }), schema: POST_SCHEMA }));
    const bad = postProblems(post, ctx);
    try { scores = topScores(post, ctx); } catch { scores = []; }
    if (bad.length) return { post, problems: bad };
    // What the post says in the business's own voice is tied to the website sentence by sentence: the editor names the
    // website's words for each, and the script looks those words up. A sentence left without them goes back to the writer.
    const own = ownVoice(post, site.siteName);
    const verdict = await request({ system: EDITOR_SYSTEM, prompt: editPrompt({ ctx, siteName: site.siteName, post, own }), schema: EDIT_SCHEMA });
    const said = [
      ...(Array.isArray(verdict && verdict.problems) ? verdict.problems : []).map((p) => plain(p, 300)).filter(Boolean),
      ...unbacked(own, verdict && verdict.backing, site.siteText).map((p) => plain(p, 500)),
    ];
    if (verdict && verdict.verdict === "pass" && !said.length) return { post, problems: [] };
    return { post, problems: said.length ? said : ["The edit pass turned the draft down without saying why. Check it against every rule again."] };
  };

  try {
    let offer = open.slice(0, OFFER), last = [];
    for (let search = 0; search < 2 && offer.length; search++) {
      let candidates = offer, problems = [], previous, chosen = null;
      for (let t = 0; t < 2; t++) {
        const r = await attempt(candidates, problems, previous);
        if (!r.problems.length) return done(makeWeek(week, { state: "written", post: r.post }));
        last = r.problems;
        const hit = candidates.find((c) => same(c) === same(r.post && r.post.keyword));
        if (hit) { chosen = hit; candidates = [hit]; }      // the rewrite keeps its search: fix the post, do not start another
        problems = r.problems;
        previous = r.post && typeof r.post === "object" ? r.post : undefined;
      }
      offer = (chosen ? open.filter((c) => c !== chosen) : open).slice(0, OFFER);   // a second miss: the next search, once
    }
    return failed(`the post did not pass its checks. What was wrong last: ${last.slice(0, 3).join(" ")}`);
  } catch (e) {
    if (e instanceof Halt) return done(null, e.stop);
    if (e instanceof GiveUp) return failed(e.message);
    throw e;
  }
}

// The posts already live on the other clients' sites. A client whose data cannot be read is left out, and said so.
function otherLive(dataDir, clients, domain, log) {
  const out = [];
  for (const c of clients) {
    if (c.domain === domain || !isDomain(c.domain)) continue;
    try {
      for (const w of livePosts(listWeeks(dataDir, c.domain))) out.push({ domain: c.domain, slug: w.post.slug, keyword: w.post.keyword, text: postText(w.post) });
    } catch { log(`the saved posts of ${c.domain} could not be read; they are not compared this run`); }
  }
  return out;
}

function summaryOf({ mode, week, results, runReason }) {
  const lines = [`### Weekly blog, write job (${mode}, week of ${week})`, ""];
  if (!results.length) lines.push("There was no client to write for.");
  for (const r of results) {
    if (r.outcome === "written") lines.push(`- ${r.domain}: written. "${r.post.h1}" (${wordCount(postText(r.post))} words, ${r.requests} requests). Closest texts: ${r.scores.map((s) => `${s.against} ${Math.round(s.score * 100)}%`).join(", ") || "none"}.`);
    else if (r.outcome === "failed") lines.push(`- ${r.domain}: failed (${r.requests} requests). ${r.reason}`);
    else if (r.outcome === "later") lines.push(`- ${r.domain}: put off to a later run. ${r.reason}`);
    else if (r.outcome === "skipped") lines.push(r.adopted ? `- ${r.domain}: his draft is taken as this week's post, so nothing new was written.` : `- ${r.domain}: already done, left alone.`);
    else lines.push(`- ${r.domain}: refused, not on the client list.`);
  }
  if (runReason) lines.push("", `Why the run did not finish: ${runReason}.`);
  return `${lines.join("\n")}\n`;
}

// adopt (live only): a client's waiting draft becomes this week's post in the ship job, so nothing is written for him here.
export async function runWrite({ dataDir, outDir, domains = [], mode = "dry", rewrite = false, adopt = false, clients = [], now = new Date(), limit = LIMITS.perRun, minutes = MINUTES, deps = {} }) {
  const { readSiteFn = readSite, fetchSerpFn = fetchSerp, askFn = ask, wait = sleep, log = console.log, apifyToken = process.env.APIFY_TOKEN } = deps;
  if (!MODES.includes(mode)) throw new Error(`the mode must be one of ${MODES.join(", ")}`);
  const live = mode === "live", week = weekOf(now);
  const budget = { left: limit, until: Date.now() + minutes * 60000 };
  const results = [], written = [];   // written: this run's posts, which count as another client's posts for the next client
  let runReason = "", faults = 0;
  fs.mkdirSync(outDir, { recursive: true });
  const hand = (domain, body) => writeJson(path.join(outDir, `${domain}.json`), { kind: live ? "week" : "draft", domain, ...body });
  const putOff = (domain, reason, requests = 0) => {
    writeJson(path.join(outDir, `${domain}.json`), { kind: "later", domain, reason, requests });
    results.push({ domain, outcome: "later", reason, requests });
  };
  const fail = (domain, reason, requests = 0, scores = []) => {
    hand(domain, live ? { week, state: "failed", reason, scores, requests } : { reason, scores, requests });
    results.push({ domain, outcome: "failed", reason, requests });
  };

  // One client. Gives true when the whole run must stop here.
  const forOne = async (domain, client) => {
    if (live ? fs.existsSync(fileOf.week(dataDir, domain, week)) : !rewrite && fs.existsSync(fileOf.draft(dataDir, domain))) { results.push({ domain, outcome: "skipped" }); return false; }
    if (live && adopt && (readJson(fileOf.draft(dataDir, domain)) || {}).post) { results.push({ domain, outcome: "skipped", adopted: true }); return false; }

    // His live site. One more try after a moment, then he fails for the week (design 7.4 step 2).
    let site = null, siteSaid = "";
    for (let t = 0; t < 2 && !site; t++) {
      if (t) await wait(5000);
      try { site = await readSiteFn(domain); } catch (e) { siteSaid = /^the site could not be read\b/.test(String(e && e.message)) ? e.message : "the site could not be read"; }
    }
    if (!site) { fail(domain, siteSaid); return false; }
    if (!site.city) { fail(domain, NO_CITY); return false; }   // before any paid pull: this post cannot be written

    let weeks, draft, pool;
    try {
      weeks = listWeeks(dataDir, domain);
      draft = readJson(fileOf.draft(dataDir, domain));
      pool = startPool(readJson(fileOf.pool(dataDir, domain), emptyPool()), client.firstSearches);
    } catch { putOff(domain, "his saved posts or searches could not be read"); return false; }

    const used = livePosts(weeks).map((w) => w.post.keyword);
    // In a live run the search of a waiting draft is held back: the draft may still become a post.
    const extraUsed = live && draft && draft.post && draft.post.keyword ? [draft.post.keyword] : [];
    const otherPosts = [...otherLive(dataDir, clients, domain, log), ...written.filter((p) => p.domain !== domain)];
    const open = () => openSearches({ client, site, pool, used: [...used, ...extraUsed], usedElsewhere: otherPosts.map((p) => p.keyword).filter(Boolean) });

    // Top the pool up when it runs low. A pull that fails is forgiven while searches remain.
    let pullSaid = "";
    const topUp = async (count, names, short) => {
      for (let p = 0; p < PULLS && short(); p++) {
        try { pool = refill(pool, await fetchSerpFn(queriesFor(site, pool[count] || 0, names), apifyToken), searchCtx(client, site), now, count); } catch (e) {
          pullSaid = APIFY_SAID.test(String(e && e.message)) ? e.message : "Apify failed";
          log(`${domain}: no searches were pulled (${pullSaid})`);
          break;
        }
      }
    };
    // Only the searches of this week's turn count as open: his focus's, or his services'. A focus Google gives nothing
    // for falls back on his services, so it never costs him a post.
    const few = (about) => open().filter((text) => onFocus(text, client.focus) === about).length < LOW_WATER;
    const about = focusWeek(client, [...used, ...extraUsed]);
    if (about) await topUp("focusRefills", client.focus, () => few(true));
    if (!about || !open().length) await topUp("refills", undefined, () => few(false));
    writeJson(path.join(outDir, `${domain}.pool.json`), pool);
    if (!open().length) { putOff(domain, pullSaid ? `no search could be pulled (${pullSaid})` : "no usable search was found"); return false; }

    const r = await writeForClient({ client, week, site, pool, weeks, otherPosts, extraUsed, askFn, budget });
    if (r.weekObj && r.weekObj.state === "written") {
      const post = r.weekObj.post;
      hand(domain, live ? { week, state: "written", post, scores: r.scores, requests: r.requests } : { post, scores: r.scores, requests: r.requests });
      results.push({ domain, outcome: "written", post, scores: r.scores, requests: r.requests });
      written.push({ domain, slug: post.slug, keyword: post.keyword, text: postText(post) });
      faults = 0;
    } else if (r.weekObj) {
      fail(domain, r.weekObj.reason, r.requests, r.scores);
      if (r.requests) faults = 0;
    } else {
      putOff(domain, r.stop.reason, r.requests);
      // A cap ends the run at once. One fault on Claude's side may be this client's alone; two in a row are not.
      if (r.stop.kind === "cap" || (r.stop.kind === "service" && ++faults >= 2)) { runReason = r.stop.reason; return true; }
    }
    return false;
  };

  for (const name of domains) {
    const domain = String(name || "").trim().toLowerCase();
    const client = isDomain(domain) ? clients.find((c) => c.domain === domain) : null;
    if (!client) { results.push({ domain: isDomain(domain) ? domain : "(not a domain name)", outcome: "refused" }); continue; }
    let stop = false;
    try { stop = await forOne(domain, client); } catch (e) {
      // A fault in this job's own code for one client must not cost the others their posts. The job log holds the detail.
      log(`${domain}: an error of the write job's own: ${String((e && e.stack) || e)}`);
      if (!results.some((r) => r.domain === domain)) putOff(domain, "the write job hit an error of its own");
    }
    if (stop) break;
  }

  const ok = !domains.length || results.some((r) => r.outcome === "written" || r.outcome === "failed" || r.outcome === "skipped");
  if (!ok && !runReason) runReason = (results.find((r) => r.outcome === "later") || {}).reason || "a name handed to the write job is not on the client list";
  if (runReason) fs.writeFileSync(path.join(outDir, "run.txt"), `${runReason}\n`);
  return { ok, runReason, results, summary: summaryOf({ mode, week, results, runReason }) };
}

async function main() {
  const [dataDir, outDir] = process.argv.slice(2);
  const mode = String(process.env.BLOG_MODE || "dry").trim();
  if (!dataDir || !outDir || !MODES.includes(mode)) {
    console.error(`usage: node blog/run-write.mjs <dataDir> <outDir>, with BLOG_MODE one of ${MODES.join(", ")}`);
    process.exitCode = 2;
    return;
  }
  const domains = String(process.env.BLOG_DOMAINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const on = (name) => /^(?:1|true)$/.test(String(process.env[name] || "").trim());
  const res = await runWrite({ dataDir, outDir, domains, mode, rewrite: on("BLOG_REWRITE"), adopt: on("BLOG_ADOPT"), clients: readClients() });
  console.log(res.summary);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, res.summary);
  process.exitCode = res.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`the write job stopped: ${String(e && e.message)}`); process.exitCode = 1; });
}
