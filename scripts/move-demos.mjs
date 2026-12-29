// Room on the demos site: its oldest demos move to a second Cloudflare Pages site, and their addresses forward there.
// A site takes 20,000 files (free plan), about 1,000 demos. Run by .github/workflows/move-demos.yml, never by a demo build.
//
//   node scripts/move-demos.mjs plan  <demos-site> <days> <plan.json>              demos nobody has changed for that long
//   node scripts/move-demos.mjs copy  <demos-site> <second-site> <plan.json> <origin>   each one whole, to the second site
//   node scripts/move-demos.mjs leave <demos-site> <plan.json> <origin>            what stays behind, and the forwards
//   node scripts/move-demos.mjs check <saved folder> <origin>                      opens every file and follows every forward
//
// A folder somebody put there by hand never moves: one without a contact, or with more pages than the home and review page.
// What stays on the demos branch for a demo that moved:
//   SLUG/.contact   so slug.sh never gives its address to someone else, and the same person's next build takes it back
//   SLUG/pics/      old texts show their pictures from demo.lumennyc.studio (a demo with .pics-own did not, so none stay)
//   SLUG/**.jpg     the same: the pages only use .webp, so a .jpg elsewhere in a demo was made by hand for a text
//   _redirects      its forwards: the page, with and without the last slash, and its review page. They are part of the deploy
//                   that takes the demo out, so no address is ever dead. Temporary ones (302): a phone must not remember
//                   them, because a demo that is built again answers itself (site-files.mjs drops its forwards).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DEMO_ORIGIN, UA, fail } from "./lib.mjs";

const MAX = Number(process.env.MOVE_MAX_FORWARDS) || 2000; // static lines Cloudflare reads in one _redirects file
const [cmd, ...args] = process.argv.slice(2);
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
const has = (...p) => fs.existsSync(path.join(...p));
const folders = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^[._]/.test(e.name)).map((e) => e.name).sort();
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith("."))
  .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)).map((f) => `${e.name}/${f}`) : [e.name]));
const trees = (dir) => new Map(git(dir, "ls-tree", "-d", "HEAD").split("\n").filter(Boolean).map((l) => { const [head, slug] = l.split("\t"); return [slug, head.split(" ")[2]]; }));
const listed = (plan) => Object.entries(JSON.parse(fs.readFileSync(plan, "utf8")).demos);
const rules = (dir) => (has(dir, "_redirects") ? fs.readFileSync(path.join(dir, "_redirects"), "utf8") : "").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
const FORWARD = /^\/([^/\s]+)(\/review\/|\/|) (https?:\S+)/;
const forwards = (dir) => rules(dir).map((l) => l.match(FORWARD)).filter(Boolean).map(([, slug, at, to]) => ({ from: `/${slug}${at}`, slug, at, to }))
  .filter((f) => !has(dir, f.slug, "index.html")); // a demo that has a page here again lost its forwards (site-files.mjs)

function plan(dir, days, out) {
  // the newest commit that touched each folder. A copy of the branch without its history has one commit, today's: nothing is old
  const changed = new Map();
  let at = 0;
  for (const l of git(dir, "log", "--no-renames", "--format=%x00%ct", "--name-only", "HEAD").split("\n")) {
    if (l.startsWith("\0")) at = Number(l.slice(1));
    else if (l.includes("/") && !changed.has(l.split("/")[0])) changed.set(l.split("/")[0], at);
  }
  const now = Number(process.env.MOVE_NOW) || Date.now() / 1000, tree = trees(dir);
  const here = folders(dir).filter((slug) => has(dir, slug, "index.html"));
  // the bot makes a home page and a review page, and saves the contact. Anything else was put there by hand, and its links
  // and forms may be tied to this address
  const made = (slug) => has(dir, slug, ".contact") && files(path.join(dir, slug)).every((f) => !f.endsWith(".html") || ["index.html", "review/index.html"].includes(f));
  const quiet = here.filter((slug) => tree.has(slug) && now - (changed.get(slug) ?? now) >= Number(days) * 86400);
  const old = quiet.filter(made), hand = quiet.filter((slug) => !made(slug));
  fs.writeFileSync(out, JSON.stringify({ demos: Object.fromEntries(old.map((slug) => [slug, tree.get(slug)])) }, null, 1));
  if (hand.length) console.log(`put there by hand, so these stay: ${hand.join(", ")}`);
  console.log(`${old.length} of ${here.length} demos have not changed for ${days} days`);
}

function copy(dir, second, planFile, origin) {
  // the second site goes up as one whole, so a demo that is missing from it would be gone from the address that forwards there
  const lost = forwards(dir).filter((f) => f.to.startsWith(`${origin}/`) && !has(second, f.slug, "index.html"));
  if (lost.length) fail(`the second site has lost ${[...new Set(lost.map((f) => f.slug))].join(", ")}, and their old addresses forward there. Nothing was put up.`);
  const demos = listed(planFile);
  for (const [slug] of demos) {
    const from = path.join(dir, slug), to = path.join(second, slug);
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true, filter: (f) => !["pics", ".pics-own"].includes(path.relative(from, f)) });
    // its share picture and search data name the page's own address
    const own = new RegExp(`${DEMO_ORIGIN.replace(/\./g, "\\.")}/${slug}(?![a-z0-9-])`, "g");
    for (const f of files(to).filter((n) => /\.(html|css|js|json)$/.test(n))) {
      const s = fs.readFileSync(path.join(to, f), "utf8"), t = s.replace(own, `${origin}/${slug}`);
      if (t !== s) fs.writeFileSync(path.join(to, f), t);
    }
  }
  console.log(`${demos.length} demos copied for ${origin}`);
}

function leave(dir, planFile, origin) {
  const tree = trees(dir), moving = [];
  for (const [slug, was] of listed(planFile)) {
    if (tree.get(slug) === was && has(dir, slug, "index.html")) moving.push(slug);
    else console.log(`${slug}: changed since it was copied, stays`);
  }
  // what earlier moves and people left in the file stays
  const byHand = rules(dir).filter((l) => !FORWARD.test(l)), all = forwards(dir);
  for (const slug of moving) {
    for (const at of ["", "/", ...(has(dir, slug, "review/index.html") ? ["/review/"] : [])]) all.push({ from: `/${slug}${at}`, slug, at, to: `${origin}/${slug}${at || "/"}` });
  }
  // every text carries the address with the last slash. The one without is for someone typing it, and the review page's
  // address never went out in a text. Short of room, the last of these goes first
  const kept = [];
  for (const at of ["/", "", "/review/"]) {
    const more = all.filter((f) => f.at === at), n = byHand.length + kept.length + more.length;
    if (n <= MAX) kept.push(...more);
    else if (at === "/") fail(`${n} forwards, and Cloudflare takes ${MAX} a site. Nothing was changed.`);
    else break;
  }
  for (const slug of moving) {
    const at = path.join(dir, slug), own = has(at, ".pics-own");
    for (const f of fs.readdirSync(at, { recursive: true })) {
      const stays = f === ".contact" || (f.endsWith(".jpg") && !(own && f.startsWith("pics/")));
      if (!stays && fs.statSync(path.join(at, f)).isFile()) fs.rmSync(path.join(at, f));
    }
  }
  kept.sort((a, b) => (a.from < b.from ? -1 : 1));
  fs.writeFileSync(path.join(dir, "_redirects"), [...byHand, "# demos that moved to the second site: scripts/move-demos.mjs", ...kept.map((f) => `${f.from} ${f.to} 302`)].join("\n") + "\n");
  console.log(`${moving.length} demos moved, ${new Set(kept.map((f) => f.slug)).size} forward in all`);
}

// Opens a site the way a visitor does and compares it with the folder it was made from: every file of every demo, byte for
// byte, and every forward to a page that opens. Right after a deploy some of Cloudflare's servers still answer with the site
// as it was (test/pics-address.test.mjs), so what is wrong is asked again, for CHECK_SECONDS at most: a demo may be waiting.
async function check(dir, origin) {
  const until = Date.now() + (Number(process.env.CHECK_SECONDS) || 90) * 1000, wait = Number(process.env.CHECK_WAIT_MS) || 4000, answer = Number(process.env.CHECK_ANSWER_MS) || 10000;
  // Cloudflare adds its visitor counter to a page on our own domain
  const plain = (b) => b.toString("utf8").replace(/<script[^>]*static\.cloudflareinsights\.com[^>]*><\/script>\n?/g, "");
  const get = (url, redirect) => fetch(url, { redirect, headers: { "user-agent": UA }, signal: AbortSignal.timeout(answer) });
  const jobs = [], demos = folders(dir).filter((slug) => has(dir, slug, "index.html"));
  for (const slug of folders(dir)) {
    const off = has(dir, slug, ".pics-own"); // site-files.mjs keeps these pictures off the site
    for (const f of files(path.join(dir, slug)).filter((n) => !(off && n.startsWith("pics/")))) {
      const at = `/${slug}/${f.replace(/(^|\/)index\.html$/, "$1")}`;
      jobs.push({ at, async ask() {
        const r = await get(origin + at, "manual"), body = Buffer.from(await r.arrayBuffer());
        if (r.status !== 200) return `answered ${r.status}`;
        const saved = fs.readFileSync(path.join(dir, slug, f));
        return (f.endsWith(".html") ? plain(body) === plain(saved) : body.equals(saved)) ? "" : "opens, but it is not the saved file";
      } });
    }
  }
  const pages = jobs.length, leads = forwards(dir);
  for (const { from, to } of leads) {
    jobs.push({ at: from, async ask() {
      const r = await get(origin + from, "manual");
      await r.arrayBuffer();
      if (r.status !== 302 || r.headers.get("location") !== to) return `answered ${r.status} ${r.headers.get("location") || ""}, not a forward to ${to}`;
      const end = await get(to, "manual"), html = await end.text();
      return end.status === 200 && /<title>/i.test(html) ? "" : `forwards to ${to}, which answered ${end.status}`;
    } });
  }
  const late = () => Date.now() > until;
  let left = jobs;
  for (;;) {
    const queue = [...left], wrong = [];
    await Promise.all(Array.from({ length: 40 }, async () => {
      for (let j; (j = queue.shift());) {
        const why = late() ? j.why || "was not opened in time" : await j.ask().catch((e) => `no answer (${e.cause?.code || e.name})`);
        if (why) wrong.push(Object.assign(j, { why }));
      }
    }));
    left = wrong;
    if (!left.length || late()) break;
    await new Promise((s) => setTimeout(s, wait));
  }
  const what = `${origin}: ${demos.length} demos, ${pages} files, ${leads.length} forwards`;
  if (left.length) fail(`${what}: ${left.length} wrong\n${left.slice(0, 40).map((j) => `  ${j.at} ${j.why}`).join("\n")}`);
  console.log(`${what}: all right`);
}

const run = { plan, copy, leave, check }[cmd];
if (!run || args.length !== run.length) { console.error("usage: move-demos.mjs plan|copy|leave|check, see the top of the file"); process.exit(2); }
await run(...args);
