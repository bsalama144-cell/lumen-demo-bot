# Weekly Blog Posts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Monday each blog client gets one checked post live on his own domain under `/blog/`, then the approved text and email, with no human step.

**Architecture:** A Monday GitHub Actions run in this repo: a write job (Claude and Apify, no deploy key) hands each post over as JSON, and a ship job (no model) renders every post into static pages in the client's own look, deploys them inside one shared Cloudflare Worker `lumen-blog`, proves them, and signals GoHighLevel. The Worker is routed in front of each client domain, answers `/blog*`, `/feed.xml` and the sitemap from its own files, adds one footer link to pages passing through, and falls back to the plain site on any error. Its `workers.dev` address is a private mirror of one client for previews.

**Tech Stack:** Node 22 ES modules with no dependencies, `node --test`, Cloudflare Workers with static assets and HTMLRewriter (wrangler 4 through `npx`), Claude Code CLI `@anthropic-ai/claude-code@2.1.289`, Apify `apify/google-search-scraper`, GoHighLevel API v2021-07-28.

**Spec:** `docs/superpowers/specs/2026-12-05-weekly-blog-design.md`. Read it first. Section numbers below refer to it.

## Global Constraints

- New files only: `blog/`, `blog-worker/`, `test/blog-*.test.mjs`, `.github/workflows/blog-weekly.yml`. No file on the frozen list in `test/demo-guard.test.mjs` changes, `CLAUDE.md` included. `node --test "test/*.test.mjs"` stays green.
- No npm dependency in `blog/` or `blog-worker/`. Tests may use what `test.yml` installs.
- No long dash (U+2013, U+2014) in any source string, page, message or commit.
- The write job holds only `CLAUDE_CODE_OAUTH_TOKEN` and `APIFY_TOKEN`. The ship job holds `CLOUDFLARE_API_TOKEN` and `GHL_TOKEN` and never runs the model. Values from outside reach scripts through env or files, never interpolated into `run:` lines.
- Nothing GoHighLevel answers is ever printed. Errors carry fixed words and the HTTP status (reuse `makeCall` from `scripts/ghl-client.mjs`).
- A post is data. The model never produces HTML. Every string is escaped by the renderer.
- Exact values: tags `blog-weekly`, `blog-posted`, `blog-failed`. Fields "Blog Post Title", "Blog Post Link", "Blog Caption Facebook", "Blog Caption Instagram". Words 900 to 1,400. Sections 5 to 7. Questions 4. Sameness bar 0.20. Caps 8 requests a client, 40 a run. Schedule 10:23, 11:23 and 13:23 `America/New_York` on Mondays. Model `claude-fable-5-2`. Worker `lumen-blog`. Data branch `blog-data`. Footer link `<li><a href="/blog/">Guides</a></li>`. Index heading "Guides & Resources".

## Review Focus

1. Model strings holding markup (`<script>`, `&`, quotes): the page must show them as text. Test in Task 4.
2. A shell page whose footer list cannot be found: that client fails loudly, no page is published without the link. Test in Task 4. In the Worker the same miss passes the page through unchanged. Test in Task 5.
3. A sitemap that is an index or has no `</urlset>`: passed through untouched. Test in Task 5.
4. A second run while the first is mid-way, or a rerun after a crash between "fields written" and "tag added": never a second text. Test in Task 9.
5. A week id computed near midnight: an instant that is Monday in UTC but Sunday in New York belongs to the earlier week. Test in Task 6.

---

## File Structure

| File | Responsibility |
|---|---|
| `blog/config.mjs` | Constants only: tags, field names and ids, limits, title patterns, claim words, model, caps |
| `blog/clients.json` | The client list: `domain`, `aliases`, `contactId`, `shellPath`, `footerList` (zero-based index of the `ul.footer-list` inside `footer.site-footer`), `staticDirs` |
| `blog/text.mjs` | Pure text helpers |
| `blog/site.mjs` | Read a live site into facts |
| `blog/keywords.mjs` | Google result pages into a candidate pool, and the filters |
| `blog/schema.mjs` | The writer's JSON schema, the editor's, and both prompts |
| `blog/checks.mjs` | Every script check on a post (7.6) |
| `blog/ask.mjs` | One Claude CLI request, no tools, structured output |
| `blog/state.mjs` | Week ids and the per-client week files on `blog-data` |
| `blog/render.mjs` | Shell from a live page, post page, index, feed, sitemap entries, page checks |
| `blog/blog.css` | The article stylesheet, built on the site's tokens |
| `blog/ghl-blog.mjs` | The GoHighLevel signals |
| `blog/prove.mjs` | Checks from outside on the real address |
| `blog/check-shape.mjs` | The 390 px and desktop check in Chrome |
| `blog/run-write.mjs` | CLI of the write job |
| `blog/run-ship.mjs` | CLI of the ship job: `who`, `take`, `render`, `mark`, `prove`, `signal`, `fail` subcommands |
| `blog/routes.mjs` | Routes on client zones from the client list (Task 14, after the sample is approved) |
| `blog-worker/wrangler.toml`, `blog-worker/src/index.js`, `blog-worker/src/logic.js` | The Worker; `logic.js` is pure and tested in Node |
| `.github/workflows/blog-weekly.yml` | The run |

Data on `blog-data`: `<domain>/weeks/<week>.json` = `{ week, state, alerted, reason, publishedAt, post }`, `<domain>/preview.json` = `{ writtenAt, post }` (the one draft a `dry` or `preview` run writes; it is outside the week states and scheduled runs never read it), `<domain>/pool.json` = `{ pulledAt, candidates: [{ text, kind }] }` (a candidate is used when a week's post or the draft carries it as `keyword`; nothing is flagged in the pool), and `run-alerts.json` = `{ "<week>": true }`.

Worker files (built into `blog-worker/dist/`, never committed): `<domain>/blog/index.html`, `<domain>/blog/<slug>/index.html`, `<domain>/blog/blog.css`, `<domain>/feed.xml`, `<domain>/sitemap-entries.xml`, and the same tree again under `_preview/<domain>/` with the draft as the newest post. The public side never reads `_preview/`. Per-host settings are written to `blog-worker/src/hosts.json` by the render step.

## Rulings made while planning (the design leaves these to the builder or is silent)

- **Who gets a post.** The write job has no GoHighLevel key, so a first job `who` (GoHighLevel key, no model) reads each listed client's contact and hands the write job the domains that carry `blog-weekly`. A manual run that names one client skips the tag check (7.8 adds the tag after the preview).
- **Drafts.** `dry` and `preview` write into the draft slot, never into a week, so a sample can never go out on a Monday by accident. A manual `live` run with `adopt` moves the draft into the current week as `written`.
- **Preview.** One deployed Worker previews any listed client: `https://<worker>.workers.dev/blog/?k=<key>&site=<domain>` sets two cookies. The key is the first 32 hex characters of SHA-256 over the Cloudflare token plus `|lumen-blog-preview`, so it is stable, never stored, and passed on every deploy as `--var PREVIEW_KEY`. Preview deploys publish nothing new: public folders hold only weeks at `deployed` or later.
- **Two Workers in a row.** The preview side fetches the client's real site, which may itself be routed through this Worker. It sends the header `x-lumen-blog: pass`, and a request carrying that header is passed through untouched.
- **Old weeks are never signalled.** `prove` and `signal` act on the current week only.
- **Shape and scripts.** `blog/check-shape.mjs` opens each new page in Chrome at 390 and 1280 px with the page's own address, serving `/blog/*` from the built files and everything else from the live site, and fails on sideways scroll or a page error (U10).

---

### Task 1: Text helpers and constants

**Files:** Create `blog/config.mjs`, `blog/text.mjs`. Test `test/blog-text.test.mjs`.

**Produces:**
- `words(text: string): string[]` lower-case word tokens, same token rule as `mainWords` in `scripts/client-checks.mjs`.
- `mainText(html: string): string` the text inside `<main>` without forms, header, nav, footer, script, style, comments, tags.
- `runs5(text: string): Set<string>`.
- `shareOfDraft(draftText: string, otherText: string): number` = draft runs also in other, divided by draft runs (0 when the draft has fewer than 5 words).
- `hasLongDash(s: string): boolean`.
- `esc(s: string): string` HTML escape of `& < > " '`.
- `slugOf(s: string): string` lower case, ASCII letters, digits and single hyphens, at most 60 characters, no leading or trailing hyphen.
- `wordCount(s: string): number`.
- `config.mjs`: `TAGS`, `FIELD_NAMES`, `FIELD_IDS` (empty strings until Task 13), `LIMITS = { minWords: 900, maxWords: 1400, minSections: 5, maxSections: 7, faq: 4, sameness: 0.2, perClient: 8, perRun: 40 }`, `MODEL = "claude-fable-5-2"`, `PATTERNS` (the nine title patterns of 7.5 as `{ id, label }`), `CLAIM_WORDS`, `DROP_WORDS` (law, legal, illegal, ticket, permit, price, prices, cost, costs, cheap, cheapest, how much, quote), `GHL_LOCATION`, `BARAA_CONTACT` (empty until Task 13).

- [ ] Test: `shareOfDraft` of a 900-word draft that contains a 300-word page whole is above 0.30 (the case `pageScore` misses), is 0 for unrelated texts, and is 1 for identical texts. `esc("<script>&\"'")` has no raw `<`, `>`, `"` or `'`. `slugOf("Signs You Need New Tint \u2013 Now!")` is `signs-you-need-new-tint-now`. `hasLongDash` true for both dashes, false for a hyphen.
- [ ] Run, see it fail. Implement. Run, see it pass. Commit.

### Task 2: Post schema, prompts and checks

**Files:** Create `blog/schema.mjs`, `blog/checks.mjs`. Test `test/blog-checks.test.mjs`.

**Consumes:** Task 1.

**Produces:**
- `POST_SCHEMA`: object, all required, no extra properties: `keyword`, `pattern` (enum of `PATTERNS` ids), `title` (max 60), `h1`, `slug`, `description` (max 155), `lead` (two sentences), `service_url`, `service_line`, `sections` (5 to 7 of `{ h2, paragraphs: string[1..4], list: string[0..8] }`), `closing` `{ h2, paragraphs: string[1..3] }`, `faq` (exactly 4 of `{ q, a }`), `caption_facebook`, `caption_instagram`.
- `EDIT_SCHEMA`: `{ verdict: "pass" | "fail", problems: string[] }`.
- `writerPrompt({ site, candidates, earlier, problems }): string` and `editPrompt({ site, earlier, post }): string`. The rules of 7.5 verbatim in both. `problems` (from a failed first try) is appended when present.
- `postText(post): string` every reader-facing string of the post joined in page order.
- `postProblems(post, ctx): string[]` where `ctx = { pool: string[], used: string[], pages: [{ url, text }], siteText, siteNumbers: string[], earlierPosts: [{ slug, text }], otherPosts: [{ domain, slug, text }] }`. One plain sentence per problem. Checks, in 7.6 order: candidate in pool and unused; `service_url` is one of `pages[].url`; slug equals `slugOf(slug)` and is not an earlier slug and is not `feed`, `index` or `blog`; word count; section and question counts; digits (every digit run must appear in `siteNumbers`, or be the count in a `mistakes` pattern title equal to the number of sections); claim words unless the same words are in `siteText`; long dash; "review" counts or ratings; sameness against each page, each earlier post and each other client's post, naming the worst.
- `topScores(post, ctx): [{ against, score }]` the three highest sameness scores, for the run summary.

- [ ] Tests: a valid fixture post passes with `[]`. One test per rule with the fixture mutated: a price ("$200"), "licensed" when the site lacks it and allowed when the site has it, a digit not on the site, a "7 mistakes" title with 6 sections, a long dash in an FAQ answer, 5 questions, 880 words, a `service_url` not on the site, a slug reused, a draft that copies a site page (sameness problem names that page).
- [ ] Run, fail, implement, pass, commit.

### Task 3: Site reader

**Files:** Create `blog/site.mjs`. Test `test/blog-site.test.mjs` with small synthetic HTML and XML strings in the test file (the template family's shape: `header.site-header`, `main#main`, `footer.site-footer`, a review `blockquote` with its own `footer`, relative asset paths).

**Produces:**
- `parseSitemap(xml: string): string[]` the `<loc>` values of a urlset, `[]` for an index or junk.
- `pageFacts(html: string, url: string): { url, title, h1, text, types: string[], noindex: boolean, siteName }` (`types` = JSON-LD `@type` values, `siteName` from `og:site_name`).
- `readSite(domain: string, fetchFn = fetch): Promise<{ domain, origin, pages, siteText, siteNumbers, siteName, hasSitemap }>`: sitemap pages on the same host, at most 40, skipping `noindex` pages and anything under `/blog/`; with no sitemap, the home page alone. Throws `Error("the site could not be read (<status>)")` when the home page is not a 200 HTML page. `siteNumbers` = every digit run in the text of all pages and in `tel:` links.

- [ ] Tests: sitemap index gives `[]`; a `noindex` review page is skipped; a 403 home page throws that sentence; `siteNumbers` holds the phone digits from a `tel:` link.
- [ ] Run, fail, implement, pass, commit.

### Task 4: Renderer

**Files:** Create `blog/render.mjs`, `blog/blog.css`. Test `test/blog-render.test.mjs`.

**Consumes:** Tasks 1 to 3.

**Produces:**
- `shellFrom(html: string, pageUrl: string, client): { lang, head, bodyAttrs, top, bottom, siteName, businessId }`. `head` keeps every tag except title, description, canonical, robots, `og:*`, `twitter:*`, JSON-LD and image preloads. `top` is the body before `<main`, `bottom` the body after `</main>`. Every `href`, `src`, `srcset`, `action` and `poster` in all three is resolved against `pageUrl` to a root path when it is on the same host, left alone otherwise (`tel:`, `mailto:`, `sms:`, `data:`, `#x`, other hosts). The footer link is added at the end of the `client.footerList`th `ul.footer-list` inside `footer.site-footer` of `bottom`. Throws `Error("the footer list was not found on <pageUrl>")` when it is not there, and when `<main` is missing.
- `renderPost(post, meta, shell, earlier): string`, `renderIndex(posts, shell, site): string`, `renderFeed(posts, site): string`, `sitemapEntries(posts, site): string`. `meta = { domain, origin, week, publishedAt }`. Page order of 7.3. JSON-LD: one `BlogPosting` and one `BreadcrumbList`. No FAQPage.
- `buildSite(client, shell, weeks, outDir): string[]` writes the files listed under File Structure and returns their paths.
- `pageProblems(dir: string, domain: string, knownPaths: string[]): string[]`: every internal link resolves to a built page or a known site path; JSON-LD parses and has none of FAQPage, Review, AggregateRating; no `noindex`; no long dash; exactly one `<h1>`; exactly one link to `/blog/` in the footer.

- [ ] Tests: a post whose strings are `<script>alert(1)</script>` and `Tom & "Jerry"` renders with none of them raw (Review Focus 1). `../styles/tokens.css?v=1` in the shell becomes `/styles/tokens.css?v=1`, `tel:` and `https://other.example/x` are untouched, `../#reviews` becomes `/#reviews`. The footer link lands in the right list and only once; a shell with no `footer.site-footer` throws; a review card's bare `<footer>` is never touched (Review Focus 2). The rendered page has the canonical `https://<domain>/blog/<slug>/`, one `<h1>`, the JSON-LD types above, and `pageProblems` returns `[]`; a page with a dead internal link returns that link.
- [ ] Run, fail, implement, pass, commit.

### Task 5: The Worker

**Files:** Create `blog-worker/wrangler.toml`, `blog-worker/src/logic.js`, `blog-worker/src/index.js`, `blog-worker/src/hosts.json` (`{}` placeholder, rewritten by the render step). Test `test/blog-worker.test.mjs`.

**Produces:**
- `wrangler.toml`: `name = "lumen-blog"`, `main = "src/index.js"`, `workers_dev = true`, `[assets] directory = "./dist"`, `binding = "ASSETS"`, `run_worker_first = true`, `html_handling = "none"`, var `PREVIEW_KEY` (empty; the deploy step passes it). No routes here: Task 14 owns them.
- `logic.js`: `decide(pathname: string): { kind: "redirect", to } | { kind: "asset", file } | { kind: "feed" } | { kind: "sitemap" } | { kind: "page" }` (`/blog` and `/blog/<slug>` redirect to the slash form; `/blog/` and `/blog/<slug>/` map to `…/index.html`; `/blog/blog.css` maps to itself; any other path under `/blog/` is `page`). `mergeSitemap(xml: string, entries: string): string | null` (null unless a `</urlset>` is present; inserts before the last one). `hostFor(hostname, hosts): { site, cfg } | null` (exact name or alias). `gate(url: URL, cookieHeader: string, key: string, hosts): { kind: "ok", site } | { kind: "set", site, to } | { kind: "deny" }` (`set` when `?k=` equals the key and `?site=` is a listed domain; `ok` when both cookies `lbk` and `lbs` hold them; `deny` otherwise and whenever the key is empty).
- `index.js` default export `{ fetch(request, env, ctx) }` as 7.2 says. A request carrying `x-lumen-blog: pass` is passed through untouched. On a hostname ending `.workers.dev` it is the preview: `deny` is a 404, `set` a 302 with the two cookies (HttpOnly, Secure, SameSite=Lax, one week), `ok` mirrors that site with assets read from `/_preview/<site>/…`, origin requests sent to `https://<site><path>` with the pass header, and every answer carrying `x-robots-tag: noindex, nofollow` and `cache-control: no-store`. On a client host origin requests are `fetch(request)`. A missing asset under `/blog/` falls through to the origin. Only 200 HTML answers to GET are rewritten.

- [ ] Tests with stubbed `env.ASSETS.fetch`, `globalThis.fetch` and a small fake `HTMLRewriter`: an unknown hostname passes through and never touches assets; POST passes through; `/blog` redirects to `/blog/`; `/blog/x/` asks assets for `/<site>/blog/x/index.html`; an asset 404 falls through to the origin; `/sitemap.xml` with a urlset gains the entries, with a sitemap index is returned byte for byte (Review Focus 3); a thrown error inside the handler ends in the origin answer; a 304 from the origin is returned as is; on the preview host a request without the cookies gets 404, with `?k=<key>&site=<domain>` gets a redirect that sets them, an unlisted `site` gets 404, answers carry the noindex header and read `/_preview/…`; a request with the pass header on a client host is returned untouched.
- [ ] Run, fail, implement, pass, commit.

### Task 6: Weeks and state

**Files:** Create `blog/state.mjs`. Test `test/blog-state.test.mjs`.

**Produces:**
- `weekOf(date: Date): string` the Monday (YYYY-MM-DD) of that instant's week in `America/New_York`.
- `readWeek(dir, domain, week)`, `writeWeek(dir, domain, weekObj)`, `listWeeks(dir, domain): weekObj[]` oldest first.
- `advance(weekObj, to): weekObj` moves only forward through `failed | written | deployed | proven | signalled`; moving backward or out of `failed` throws.
- `livePosts(weeks): post-bearing weeks` (state `written` or later), newest first.

- [ ] Tests: `weekOf(new Date("2026-12-07T03:30:00Z"))` is `2026-11-30` (Sunday night in New York) and `weekOf(new Date("2026-12-07T15:23:00Z"))` is `2026-12-07` (Review Focus 5). `advance` refuses `signalled` to `written` and `failed` to `written`.
- [ ] Run, fail, implement, pass, commit.

### Task 7: Keywords

**Files:** Create `blog/keywords.mjs`. Test `test/blog-keywords.test.mjs`.

**Produces:**
- `fromSerp(items: object[]): { text, kind }[]` from the actor's dataset items: `peopleAlsoAsk[].question` (kind `question`) and `relatedQueries[].title` (kind `related`), trimmed, de-duplicated case-blind.
- `usable(text: string, ctx: { city, otherTowns: string[] }): boolean` false for any `DROP_WORDS` hit, a long dash, a digit, fewer than 3 words, more than 12 words, or another town's name.
- `queriesFor(site, client): string[]` at most 4: each of the first two service page H1s with and without the city.
- `refill(pool, items, ctx, now): pool` (adds usable new candidates, sets `pulledAt`) and `pick(pool, used: string[], usedElsewhere: string[]): string[]` unused candidates, ones not used on another client's site first; used ones are matched case-blind.
- `fetchSerp(queries, token, fetchFn = fetch): Promise<object[]>` one `run-sync-get-dataset-items` call to `apify~google-search-scraper` (`countryCode: "us"`, `languageCode: "en"`, `resultsPerPage: 10`, `maxPagesPerQuery: 1`), with the retry-on-busy of `scripts/scrape.mjs`. The token is never printed.

- [ ] Tests: "how much does window tint cost" and "is 5% tint legal in california" are not usable; "how long does window tint last" is; a question naming another town is not; `fromSerp` de-duplicates "How long does tint last?" and "how long does tint last?".
- [ ] Run, fail, implement, pass, commit.

### Task 8: The write job

**Files:** Create `blog/ask.mjs`, `blog/run-write.mjs`. Test `test/blog-write.test.mjs`.

**Produces:**
- `ask({ system, prompt, schema, model = MODEL, timeoutMs = 300000 }): Promise<object>` in the pattern of `scripts/ask.mjs` (same flags, `--tools ""`, one retry after 20 seconds on a rate limit). Throws a plain sentence on failure.
- `writeForClient({ client, week, site, pool, weeks, otherPosts, askFn, budget }): Promise<{ weekObj, scores }>` implements 7.6: write, script checks, edit pass; one rewrite with the reasons; then the next candidate once; then `state: "failed"` with the reason. Never exceeds `LIMITS.perClient` requests and stops when `budget.left` hits 0.
- CLI `node blog/run-write.mjs <dataDir> <outDir>` reading `BLOG_DOMAINS` (comma list from the `who` job), `BLOG_MODE`, `BLOG_REWRITE` from env. `live`: each client whose current week has no file. `dry` and `preview`: each client with no draft, or every one with `BLOG_REWRITE=1`. For each: read the site, refill the pool when fewer than 4 unused candidates remain, write, and put `<outDir>/<domain>.json` = `{ kind: "week" | "draft", domain, week?, state?, reason?, post?, scores, requests }` and `<outDir>/<domain>.pool.json`. It prints each post's title, word count and three highest sameness scores to the run summary. A client whose site cannot be read gets a `failed` week with that sentence. Exit code 0 unless nothing could run at all.

- [ ] Tests with a fake `askFn`: a good first answer costs 2 requests (write, edit); a first answer with a price costs 4 and passes on the rewrite; two bad answers move to the second candidate; all bad ends `failed` with the last reason and at most 8 requests; a budget of 3 stops early with a reason that names the cap.
- [ ] Run, fail, implement, pass, commit.

### Task 9: GoHighLevel signals

**Files:** Create `blog/ghl-blog.mjs`. Test `test/blog-ghl.test.mjs`.

**Consumes:** `makeCall` from `scripts/ghl-client.mjs`.

**Produces:**
- `hasBlogTag(contact): boolean` (tag `blog-weekly`, case-blind).
- `blocked(contact): string | null` a sentence when there is no phone, no email, `dnd === true`, or `dndSettings.SMS` or `dndSettings.Email` (any letter case) is `active`. The tag `stop-reply` is not a block.
- `signalPosted(contactId, { title, link, facebook, instagram }, call, ids = FIELD_IDS): Promise<"sent" | "already" | string>`: GET the contact; if the link field already equals `link`, return `"already"` and call nothing else; if `blocked`, return that sentence without tagging; else DELETE the three job tags, PUT the four fields, GET and compare all four, POST a note `Blog post live: <link>`, POST tag `blog-posted`, return `"sent"`.
- `signalFailed(contactId, reason, call)`: note `Blog post failed: <reason>`, tag off then on `blog-failed`.
- CLI used by `run-ship.mjs`.

- [ ] Tests with a fake `call` in the style of `test/ghl-client.test.mjs`: the exact call order for `"sent"`; a contact whose link field already holds the link gets one GET and nothing else (Review Focus 4); a contact with `dndSettings.sms.status: "active"` gets no PUT and no tag; a read-back that differs throws and adds no tag; a contact carrying `stop-reply` and no block is `"sent"`.
- [ ] Run, fail, implement, pass, commit.

### Task 10: The ship job

**Files:** Create `blog/prove.mjs`, `blog/run-ship.mjs`. Test `test/blog-ship.test.mjs`.

**Produces:**
- `proveProblems({ origin, post, homeTitle, hasSitemap, headers }, fetchFn = fetch, waitMs = 60000): Promise<{ home: string[], post: string[] }>` (7.4 step 8), retrying every 2 seconds until clean or out of time. `home` problems mean roll back.
- `shapeProblems({ origin, distDir, paths, widths = [390, 1280], launch }): Promise<string[]>` in `blog/check-shape.mjs`.
- `node blog/run-ship.mjs who <outFile>`: reads `BLOG_CLIENT` and `BLOG_MODE`; writes the comma list of domains to `<outFile>`. `all` keeps the listed clients whose contact carries `blog-weekly`; one named client is kept without the tag check; a name not on the list fails.
- `… take <dataDir> <incomingDir>`: puts each handed-over week or draft and pool into the data dir. With `BLOG_ADOPT=1` and `BLOG_MODE=live` it first moves a client's draft into the current week as `written` when that week has no file.
- `… render <dataDir> <distDir>`: reads each client's live shell, `buildSite` twice (public: weeks at `written` or later in `live` mode, at `deployed` or later otherwise; preview: the same plus the draft), `pageProblems`, writes `hosts.json`. A client whose shell cannot be read or whose new pages fail keeps his already public pages only if they still build; his reason goes to the week (or `reason/<domain>.txt` for a draft) and the others go on.
- `… mark <dataDir> deployed`: after a good live deploy, moves `written` weeks to `deployed` and stamps `publishedAt` when empty.
- `… prove <dataDir>`: `live` proves each client's current week when `deployed` and moves it to `proven`; `preview` proves the draft on `BLOG_PREVIEW_URL` with the cookies and the pass of `home` skipped. Exit code 3 when any `home` problem is found (the workflow rolls back on 3).
- `… signal <dataDir>`: `BLOG_SIGNAL=client` signals each current week at `proven` and moves it to `signalled` (a blocked contact stays `proven` with the reason); `baraa` signals `BARAA_CONTACT` with the draft and its preview link; `none` does nothing.
- `… fail <dataDir>`: `signalFailed` once per client whose current week has a `reason` and `alerted` false; with `BLOG_LAST_RUN=1` also for each tagged client whose current week has no file; and once per week on `BARAA_CONTACT` for `reason/run.txt` (recorded in `run-alerts.json`).

- [ ] Tests: `proveProblems` flags a home page with two Guides links as a `home` problem and a wrong H1 as a `post` problem; `render` with one good and one unreadable client builds the good one and writes the other's reason; a preview render never puts a `written` week or the draft in a public folder; `take` with adopt moves the draft into the week only when the week is empty; `signal` skips weeks that are not `proven` and weeks that are not the current one; `fail` alerts once and sets `alerted`; `shapeProblems` reports a page wider than the screen and a page whose script throws, against a local server.
- [ ] Run, fail, implement, pass, commit.

### Task 11: The workflow

**Files:** Create `.github/workflows/blog-weekly.yml`, `blog/trigger.json`. Test `test/blog-workflow.test.mjs`.

**Produces:** triggers `schedule` (three crons, `timezone: "America/New_York"`), `workflow_dispatch` (inputs `client` default `all`, `mode` `dry | preview | live` default `dry`, `rewrite` boolean, `adopt` boolean, `signal` `client | baraa | none` default `none`), and `push` on branch `weekly-blog` for path `blog/trigger.json` only (the pre-merge way to run it; the file holds the same five inputs). Scheduled runs are `client: all, mode: live, signal: client`. Jobs: `who` (secret `GHL_TOKEN` only; outputs `domains`, `mode`, `rewrite`, `adopt`, `signal`), `write` (needs who; permissions `contents: read`; secrets `CLAUDE_CODE_OAUTH_TOKEN`, `APIFY_TOKEN` only; uploads the handoff), `ship` (needs write; `contents: write`; concurrency group `blog-ship`, no cancel; secrets `CLOUDFLARE_API_TOKEN`, `GHL_TOKEN`; steps: checkout the code and `blog-data` (made empty when the branch does not exist), download the handoff, `take`, `render`, shape check, then for `preview` and `live`: `wrangler deploy --var PREVIEW_KEY:…`, `mark`, push `blog-data`, `prove`, `wrangler rollback` on exit 3, `signal`, push `blog-data` again with `if: always()`), `notify-failure` (`fail`, then push). `dry` stops after the shape check and still pushes the draft.

- [ ] Test (style of `test/workflows.test.mjs`): the write job text has no `CLOUDFLARE_API_TOKEN`, `GHL_TOKEN` or `contents: write`; the `who` and ship job texts have no `claude`, `CLAUDE_CODE_OAUTH_TOKEN` or `run-write`; no `run:` line interpolates `inputs.` or `github.event.`; the push trigger names only branch `weekly-blog` and path `blog/trigger.json`; the three crons and the time zone are present; `prove` comes after `wrangler deploy` and `signal` after `prove`.
- [ ] Run, fail, implement, pass, commit. Push the branch.

### Task 12: First runs on the branch

- [ ] `blog/clients.json`: Tint Pros (`tintprosukiah.com`, shell `/car-tinting/`, footer list index and static folders read from the live page through Firecrawl).
- [ ] Trigger a `dry` run for Tint Pros through `blog/trigger.json`. Read the run. This settles U2 (the CLI and the model), U3 (the runner reading the site) and U7 (Apify). Fix what it shows, with a test for each fix.
- [ ] Trigger a `preview` run. Open the preview at phone and desktop width (screenshots). Check: his header, footer, fonts and colours; the Guides link; no console errors (U10); every link. Fix and repeat.

### Task 13: GoHighLevel set-up and the sample

- [ ] Create the four contact fields through the connector, put their ids in `FIELD_IDS`. Find Baraa's own contact id, put it in `BARAA_CONTACT`.
- [ ] Build "Weekly Blog: Post Live" and "Weekly Blog: Failed" in the builder through Baraa's Chrome (7.7). Read each back after a reload. Settle U4 and U5 with Baraa's own contact.
- [ ] Write both on 09B_GHL_WORKFLOWS in the same turn.
- [ ] Run `preview` with `signal: baraa`. Confirm the text and the email arrived (message status in his conversation).
- [ ] Give Baraa the private link.

### Task 14: Go live (after Baraa says the sample is good)

- [ ] `blog/routes.mjs` with tests: desired routes from `clients.json` (`<host>/*` to `lumen-blog`, fail open; no-Worker routes for `staticDirs`), list, create, update, delete, read back `request_limit_fail_open`. Settle U1.
- [ ] Prove the route pattern on a Lumen-owned Pages hostname, then Tint Pros.
- [ ] Remove the push trigger and `blog/trigger.json`, open the pull request that puts the schedule on main.
- [ ] Records of design section 12.
