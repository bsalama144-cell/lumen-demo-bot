# Weekly blog posts on client sites

Design, 5 Dec 2026. Branch `weekly-blog`. Not built yet. Nothing here is live.

Research behind it (Alex's method, Lumen's state, outside facts with their sources): project file `knowledge/claude/2026-12-05_alex-weekly-blog-research.md`. Baraa's rulings in his own words: project memory `weekly-blog.md`.

## 1. What this is and why

Baraa sells local service businesses a site plus systems for $199 a month. On his sales calls he has told clients that blog posts come with it (Tint Pros, 23 Nov 2026: "we do blog posts for your website every week"). Nothing produces them today. Tint Pros has an open step on his dashboard, "Set up his blog posts".

His ask of 5 Dec 2026: build the weekly blog post automation "fully complete to my liking and exactly how Alex does it". Alex (Alvera Digital) is the web designer he learns from. What Alex ships, as read from his videos and three live client blogs: one search keyword a week for each client, a post written with Claude around it, live on the client's own website under `/blog` on Monday morning Eastern, then an email to the client with the post and ready captions for Facebook and Instagram, plus a text. He touches no buttons. Nothing from the blog goes on the client's Google profile.

Why it matters: it is a promise already made to paying clients, it is the weekly proof of work that keeps a client paying, and it gives each site new pages built around searches its customers use.

## 2. Baraa's rulings (all 5 Dec 2026)

These are decided. Do not reopen them.

1. Exactly like Alex: fully automatic, live on Monday morning, then a text and an email with captions. The blog goes on the website only. Nothing on the Google profile.
2. The keyword comes from Google's own searches (the questions and related searches Google shows), pulled through the demo bot's Apify account. Not Semrush.
3. Who gets it: clients on the $199 service, including ones on that service for less. Today: Tint Pros, Smc Towing, LG Depot, Joe Towing. Not ruled yet: Suncoast Floors, Rehner, The Welding Guy's.
4. The site links the blog from the footer only: one "Guides" link in the footer of every page. The top menu stays as designed.
5. The Monday words, approved as written.
   - Text: `hey, it's Baraa. your new blog post for this week is up: [link]. captions to share it on Facebook and Instagram are in your email.`
   - Email subject: `New blog post on your site: [post title]`
   - Email body: `Your new post is live on your website:` then the post title as a link, then `Captions, ready to share:`, `Facebook: [caption]`, `Instagram: [caption]`, signed `Baraa`.
6. First live test: Tint Pros.
7. Recurring client work runs with no OK from him (2:25 PM ET: "pls ensure these stuff dont need my go in teh future they just run"). Once this is switched on, no weekly post and no Monday message ever waits for Baraa. He hears only when something fails.

## 3. Goals

1. Every Monday morning Eastern, each client carrying the blog tag gets one new post live on his own domain at `/blog/<slug>/`, with no human step.
2. Each post is built around one search Google shows people use, is tied to one service his site lists, and says nothing about the business that his site does not say.
3. Blog pages look like his site: his header, footer, colours and fonts. Every page of his site links to the blog from its footer.
4. Once the post is proven live, he gets the approved text and the approved email with two captions, no earlier than 9 AM in his own time zone.
5. A post that fails its checks is never deployed. A week that fails for a client sends him nothing and tells Baraa why in one sentence, once.
6. His site's files and his Cloudflare Pages project are never touched.
7. The way the Monday message is sent is plain enough that the thread "Set up Google profile optimization" can copy it for its Thursday message.

## 4. Non-goals and anti-goals

Not in scope: posting to the Google profile, posting the captions to the client's social accounts, a monthly report, pictures inside posts (Alex's have none), posts for past weeks, Semrush, a chat or comments on posts.

Anti-goals. Any of these is a failure even if everything else works:

- A post states something about the business that his live site does not state: a number, a price, a guarantee, a licence, insurance, years in business, a rating or review count, a response time, a service or a town.
- A post states a law, a price or a statistic at all (section 8, C3).
- A client's site is down, slower to the eye, or looks different because of this, other than the one footer link.
- A client is texted about a post that is not live, or texted twice for one post, or gets two posts in one week.
- Two posts on one site read alike, or a post reads like a page of the site.
- A page made for a service in a town other than his own (a doorway page, named in Google's spam policies).
- A `robots.txt` is deployed, or a page carries FAQPage, Review or AggregateRating data (the site standard of 17 Nov 2026, point 3).
- A long dash (em or en) in anything a client or Baraa reads.
- The demo build changes. `test/demo-guard.test.mjs` stays green and its frozen files stay byte for byte, `CLAUDE.md` included.

## 5. Constraints found

**Sites.** Each client site is static files on its own Cloudflare Pages project, on its own .com with Cloudflare nameservers. A Pages deploy replaces the whole site. The live sites were finished by hand on Baraa's Mac and no longer match the copies saved in this repo's `clients` branch (LG Depot: 12 service pages live, 5 saved; Joe Towing and Rehner: no saved copy). So a cloud job cannot rebuild and redeploy a site without wiping by-hand work.

**Site shape.** The sites share one template family: `styles/tokens.css` and `styles/styles.css?v=...`, `<header class="site-header">`, `<main id="main">`, `<footer class="site-footer">` with `ul.footer-list` lists. Inner pages use relative paths (`../styles/tokens.css`), sit one level deep with a trailing slash (`https://tintprosukiah.com/car-tinting/`), and carry Service and BreadcrumbList data. Review cards also use a bare `<footer>` element, so `footer` alone is never a safe selector. Menus and footers differ from site to site.

**Cloudflare** (developers.cloudflare.com, read 5 Dec 2026).
- A Worker route on a zone runs the Worker in front of whatever serves that hostname, and `fetch(request)` inside it passes the request on to that origin. Cloudflare's own Pages guide (pages/how-to/add-custom-http-headers) does this in front of a Pages custom domain.
- A Worker's own `fetch()` to its zone does not run a route Worker again ("Routes cannot be the target of a same-zone fetch() call").
- Workers Free: 100,000 requests a day for the whole account, reset at midnight UTC. Past it, each route either fails open (the Worker is skipped and the site answers as if there were no Worker) or fails closed (an error page). The account already runs 10 Workers on this allowance.
- A Worker can carry static files. With `run_worker_first = true` the Worker code always runs first and reads a file with `env.ASSETS.fetch()`, which looks only at the path, not the hostname. Requests that run the Worker count toward the daily allowance.
- A Pages custom domain cannot be added while a Worker is routed on that hostname. Order for a new site: Pages domain first, route second.

**This repo.** Plain Node scripts, no `package.json`. Claude is called through the pinned Claude Code CLI with no tools and a JSON schema (`scripts/ask.mjs`). The job that holds the model has no deploy key (`test/workflows.test.mjs`). GoHighLevel signals take a tag off before adding it, write fields and read them back, and never print what GoHighLevel answers (`scripts/ghl-client.mjs`). `deploy-worker.yml` deploys `worker/` on a push to main. The bot's Cloudflare token deploys Workers and Pages projects. This repo makes no zone-level API call today, so whether that token can add routes on a client's zone is unknown.

**GoHighLevel.** Workflows are built in its builder, by hand; the public API does not create them. Every Lumen automation is a tag starting a workflow, written up on the Notion page 09B_GHL_WORKFLOWS, which must be updated in the same turn as any change. Contact records read 5 Dec 2026: Tint Pros is on Pacific time and carries the tags `stop-reply`, `failed` and `dead-number` from before he paid; Smc Towing carries `failed` and `dead-number`; LG Depot shows text, call and email blocks all off. All three have a phone and an email. Joe Towing has no contact. No workflow in the Lumen location emails a client today.

**GitHub Actions.** A `schedule` takes a time zone. Scheduled runs can start late or be dropped at busy times such as the top of the hour.

**Google** (developers.google.com/search, read 5 Dec 2026). The spam policies name scaled content abuse (many pages made without adding value, with AI or otherwise) and doorway pages. FAQ rich results show only for well-known government and health sites.

## 6. Approaches

How the blog gets onto a site that cannot be redeployed:

| Approach | What it gives | What it costs | Verdict |
|---|---|---|---|
| A. One shared Worker routed in front of each client domain. It answers `/blog`, `/feed.xml` and the sitemap, and adds the footer link to pages as they pass through | Site files and Pages projects untouched. One place to fix. Every page is checked before it is public | Every page view of a client site passes through the Worker, so its failure modes must all end in "the plain site shows" | **Picked** |
| B. Keep every site's files in this repo and redeploy the whole site each week | Plain files, no Worker | The saved copies do not match the live sites and two have none. After that, any deploy from the Mac wipes the blog, or the blog deploy wipes the Mac's work | Rejected |
| C. The blog on its own address (`blog.client.com`) as its own Pages project | No Worker in front of the main site | Not on the website the way Alex does it, a separate host in Google's eyes, and the footer link still needs the main site changed | Rejected |
| D. Like A, but each blog page is put together when someone asks for it, from the live site's header and footer | Always matches the site | Nothing is checked before a visitor sees it. A site change can break every post at once, unseen | Rejected |

How the Monday message is sent:

| Approach | Verdict |
|---|---|
| S1. The job writes the post's title, link and captions into fields on the client's GoHighLevel contact and adds a tag. A workflow sends the text and the email | **Picked.** The words sit where Baraa can read and change them, it is how every other Lumen automation works, the messages land in the client's conversation, the time window by time zone is a workflow setting, and it needs no new GoHighLevel key permission |
| S2. The job sends both through GoHighLevel's messages API | Rejected. The words would live in code, the key may lack the permission, and the 9 AM rule would have to be coded |
| S3. The email goes through `lumen-mail` (Resend) | Fallback only, if email from the Lumen location turns out not to reach inboxes (section 10, U4) |

## 7. The design

### 7.1 Parts

```
GitHub Actions, Monday 10:23 AM New York (catch-up runs 11:23 AM and 1:23 PM)
  write job  (holds Claude and Apify, no deploy key, no GoHighLevel key)
     for each blog client: read his live site, pick the keyword, write, check, edit pass
     hands over each post as data (JSON)
  ship job   (holds the Cloudflare and GoHighLevel keys, no model)
     render every post of every client into static pages in his site's look
     page checks, then deploy the Worker lumen-blog with all pages
     prove each new post on the client's real domain
     write fields on his contact, read back, note, tag blog-posted
     on any failure: note with one sentence, tag blog-failed, nothing sent to the client

Cloudflare Worker lumen-blog, routed on each client domain
     /blog/, /blog/<slug>/, /feed.xml   answered from its own files
     /sitemap.xml                       the site's sitemap plus the blog addresses
     every other page                   passed through, footer link added
     any error                          the plain site

GoHighLevel workflow "Weekly Blog: Post Live" (starts on tag blog-posted)
     waits for 9 AM his time if it is earlier, text, email, alert to Baraa, takes the tag off
GoHighLevel workflow "Weekly Blog: Failed" (starts on tag blog-failed)
     alert and task to Baraa
```

New code lives in new folders only: `blog/` (the job's scripts), `blog-worker/` (the Worker), `test/blog-*.test.mjs`, one workflow file. Post data lives on its own branch, `blog-data`, the way saved sites live on `clients`.

### 7.2 The Worker `lumen-blog`

One Worker for all clients, deployed from this repo by the ship job. It carries every client's rendered blog as static files under a folder named for the hostname, and a small table of per-client settings.

Routes, on each client's zone: `<domain>/*` to the Worker, set to **fail open**, read back after it is set. Plus routes with no Worker for the site's own static folders (for Tint Pros: `/styles/*`, `/scripts/*`, `/assets/*`, `/images/*`), so pictures, fonts and style files never touch the Worker or its daily allowance. Routes are kept by a script from the client list, not by hand, so the list in the repo is the truth.

What it does with a GET or HEAD request, by hostname and path:

- A hostname it has no settings for, any other method, or any error: `fetch(request)`, untouched. `ctx.passThroughOnException()` is set first, and the whole handler sits in a try.
- `/blog` redirects to `/blog/`. `/blog/` and `/blog/<slug>/` answer from the Worker's files. An unknown address under `/blog/` passes through to the site, so the site's own 404 page shows.
- `/feed.xml` answers from the Worker's files.
- `/sitemap.xml`: fetch the site's own. If it is a 200 with a `</urlset>`, add the blog's entries (with `lastmod`) before it. Anything else passes through untouched.
- Every other address: fetch from the site. If the answer is a 200 HTML page, add one list item, `<li><a href="/blog/">Guides</a></li>`, at the end of the footer list named in that client's settings, first match only. If the selector matches nothing, the page goes out unchanged. A conditional request must still get its 304.

It never changes anything else on a page, never caches, and never answers for a hostname's static folders.

The Worker's own `workers.dev` address is the private preview: it shows one chosen client's blog as it will look, with his real site fetched behind it, `noindex` on every answer, and it answers only after a secret key in the address has set a cookie. Baraa sees a sample post there before anything is public.

### 7.3 Post data and pages

A post is data, never HTML from the model: plain strings in a fixed shape (7.5). The renderer escapes every string and builds the page.

The page shell comes from the client's live site at run time, from one inner page named in his settings (a service page; the home page for a one-page site). The renderer keeps the shell's charset, viewport, colour, icon, font and stylesheet tags, its header, footer and call bar, and the scripts those need. It turns every relative address into a root address (`../styles/tokens.css` becomes `/styles/tokens.css`), points in-page menu links at the home page, adds the footer link, and replaces the title, description, canonical, share tags, page data and everything inside `<main>`.

Each Monday the renderer rebuilds every post of every client from data and the fresh shell, so a change to a site's header or phone number reaches its blog within a week. A manual run rebuilds one client at once without sending anything.

One post page, in Alex's order: breadcrumb (Home, Guides, the post), H1, a two-sentence lead, one line linking the service page it belongs to, the business name and the publish date, an "On this page" list, five to seven H2 sections, a closing section with the call to action, links to up to three earlier posts, then four questions with answers. About 900 to 1,400 words.

The index page `/blog/`: heading "Guides & Resources", every post newest first with its date and lead.

Head and page data follow the site standard of 17 Nov 2026: canonical, `og:` tags with the site's share picture, `twitter:card`, an Article entry (headline, dates, the business as publisher, its address on the web) and a BreadcrumbList. No FAQPage, Review or AggregateRating. No `noindex`.

Styling uses the classes the site's inner pages already use wherever they exist. What an article needs beyond that (reading width, heading spacing, the contents list) is one small stylesheet served under `/blog/`, built on the site's own colour and font tokens.

### 7.4 The weekly run

A week is named by its Monday's date in New York. One post per client per week. Every step is safe to run again: a later run does only what is still missing.

A client's week is in exactly one state, kept on `blog-data`: nothing yet, `failed` (writing gave up), `written` (the post passed every check), `deployed`, `proven`, `signalled`. Runs only move a week forward. A `failed` week is never written again that week. Baraa is alerted once per client per week, and the state records that the alert went out.

Write job, for each client that has tag `blog-weekly` in GoHighLevel and an entry in the client list:

1. Skip him if this week's post is already written.
2. Read his live site: the sitemap's pages, each page's title, H1, text and page data. If the site cannot be read, he fails for the week.
3. Keyword (7.5). Write and check (7.6).
4. Hand the post over as a file. The job ends with no secrets used beyond Claude and Apify.

Ship job:

5. Render all clients. Run the page checks on the new pages: every link resolves on the live site or in the new pages, the page data parses, nothing forbidden is in it, no long dash, the page holds its shape at 390 px and at desktop width.
6. Deploy the Worker with all pages. One deploy for everyone. If it fails nothing changed.
7. Push the new posts to `blog-data`.
8. Prove each new post from outside: the post address answers 200 with its H1 and canonical, the index lists it first, the home page still answers 200 with its own title and exactly one Guides link, the sitemap and feed carry the address.
   - If any client's home page fails this check right after a deploy, the Worker is rolled back to its last version at once and the run fails. A client's site matters more than a post.
   - If only the post's own proof fails, the post stays where it is (it passed every page check before the deploy), its week stays `deployed`, nothing is sent, and the next run proves it again.
9. Signal GoHighLevel for each client whose proof passed. First read his contact: no cell, no email, or GoHighLevel's own block on his texts or email (DND) means no tag; the post stays live and Baraa gets the failure alert "the post is live, he could not be told" with the reason. Otherwise: take the tags off, write the four fields, read them back, add a note with the address, add tag `blog-posted`. If the link field already holds this week's address, the signal was sent and is not sent again: when in doubt, no second text.
10. Anything that failed for one client: a note on his contact with one sentence, tag `blog-failed`. A failure of the whole run: the same on Baraa's own contact. The 1:23 PM run also raises the failure for any blog client whose week is still at nothing (the earlier runs never started).

A failed week is skipped. The next Monday writes one post, not two.

Manual runs (`workflow_dispatch`) take a client, a mode (`dry`: write and check only; `preview`: also render and deploy to the private preview; `live`) and a switch for whether to signal GoHighLevel.

### 7.5 Keyword, then writing

**Candidates.** For each client the job keeps a pool of real searches. To fill it: a few Google result pages for his services with and without his city (Apify `apify/google-search-scraper`, United States, English), keeping the "People also ask" questions and the related searches. The pool is refilled when it runs low, not every week.

**Dropped by script before the model sees them:** anything about law, tickets or permits, anything about price or cost, any other town, and anything already used on this site.

**A client's focus** (23 Dec 2026, LG Depot's mini splits). An entry in `blog/clients.json` may carry `focus`: the names of one service his blog pushes, as people type them. That service has every other post: when his last post was not about it, Google is asked about it and only searches holding one of its names are offered; the week after, only the others are. When nothing is open for the turn, the other searches are offered, so no week goes without a post. The service needs its own page on his site first, because a post says about the business only what his website says. To end it, take `focus` off his entry.

**One request to Claude** (model in C9), no tools, JSON schema, in the pattern of `scripts/ask.mjs`. It is given the text of his site, the candidates, and the titles of his earlier posts. It returns: the candidate it chose, which of Alex's title patterns it used, title tag, H1, slug, description, the two-sentence lead, the service page address it belongs to and the line that links it, the sections, the closing, four questions with answers, a Facebook caption and an Instagram caption.

**What the post may say.** General trade knowledge that needs no number, written plainly. About the business: only what his site says. Never a law, a price, a statistic, a brand comparison, a lifespan or a measurable promise, however it is worded. No long dashes. Title patterns are Alex's: signs you need it, how to choose, near me in his own city, a count of mistakes, A or B, how often, risks, best time of year, how to prepare.

### 7.6 Checks, and what happens on a miss

Script checks, all must pass:

- The answer matches the schema, the chosen candidate is in the pool and unused, the service address is a page of his site.
- 900 to 1,400 words, five to seven sections, four questions.
- No digits except ones his site shows (phone, address) and the count in a "mistakes" style title, which must equal the number of sections.
- None of the claim words unless the same words are on his site: licensed, insured, certified, warranty, guarantee, free estimate, years, award, rated, stars, reviews, best, number one, a currency sign.
- No long dash, no review count, no rating.
- Sameness: at most 0.20 of the draft's own 5-word runs may also appear in any one other text. The other texts are every page of his site, every earlier post on his site, and every post on every other client's site. This is not the site standard's measure (`pageScore` divides by the runs of both texts together, so a long post that swallows a short page whole still scores low); it is the share of the draft that is not new. The run summary prints the three highest scores for each post, so the bar can be tightened from real numbers in stage 2.
- A candidate already used on another client's site is skipped while unused ones remain.

Then an edit pass: a second request with no tools that sees his site's text, the titles and leads of his earlier posts, and the draft, and answers pass or fail with reasons against the rules above. It cannot rewrite.

A miss at either gate sends the reasons back for one rewrite. A second miss moves to the next candidate, once. After that the client fails for the week. At most 8 requests a client and 40 a run, so a fault cannot run up Baraa's Claude plan.

### 7.7 GoHighLevel

Four new contact fields: Blog Post Title, Blog Post Link, Blog Caption Facebook, Blog Caption Instagram. Three new tags: `blog-weekly` (a person adds it: this client gets the blog), `blog-posted` and `blog-failed` (the job adds them).

Workflow "Weekly Blog: Post Live". Starts on tag `blog-posted` added. Allow re-entry on, stop on response off. Its actions run 9 AM to 8 PM in the contact's time zone, every day. Steps: the approved text with the link field; the approved email with the title, link and caption fields; an app alert to Baraa, "Blog live: [Company]", that opens the post; take `blog-posted` off.

Workflow "Weekly Blog: Failed". Starts on tag `blog-failed` added. App alert and task to Baraa, "Blog post failed: [Company]", the reason being the newest note on the contact; take `blog-failed` off.

Both get an entry on 09B_GHL_WORKFLOWS in the turn they are built.

### 7.8 Adding a client, and stopping one

Adding: (1) check his contact has a cell that takes texts, an email and the right time zone; (2) add his entry to the client list: domain, contact id, shell page, footer selector, static folders; (3) the route script adds his routes, fail open, and reads them back; (4) a `preview` run, looked at by a Claude session at phone and desktop width; (5) tag `blog-weekly`. His first post goes out the next Monday.

Stopping: take `blog-weekly` off. His posts stay up. To take the blog down: remove his routes, and the site is exactly as it was.

## 8. Calls made in this design

Baraa did not rule on these. Each is Claude's call with its reason, shown to him in the plan, and each can be overruled.

- **C1. The four questions show on the page, with no FAQPage data.** Alex's posts carry it. Baraa's own site standard of 17 Nov 2026 forbids it, and Google shows FAQ results only for government and health sites.
- **C2. The post shows the business name and the date, not "written by the team".** The team did not write it.
- **C3. No post states a law, a price or a statistic, and keywords that need one are skipped.** Alex writes state law explainers. A wrong law or price on a client's site is the client's problem, and no script can check one.
- **C4. "Near me" titles only for the client's own city.** Never a page for another town.
- **C5. No client message before 9 AM in his own time zone.** Tint Pros is on Pacific time; 10:30 AM Eastern is 7:30 AM for him.
- **C6. Baraa gets an app alert for each post that goes live, and an alert with a task for each failure.**
- **C7. Addresses are `/blog/` and `/blog/<slug>/`, with the trailing slash his sites already use.** The slug is short, lower case, from the keyword.
- **C8. The index heading is "Guides & Resources" (Alex's) and the footer link says "Guides".**
- **C9. The writer and the edit pass use Fable 5.2 (`claude-fable-5-2`).** If the pinned CLI refuses that model, the builder updates the CLI pin for the blog job only, or falls back to the model the bot uses today and says so.
- **C10. Sameness stops a post, and it is measured as the share of the draft that is not new (7.6), with the bar at 0.20.** The site standard only notes sameness, and its measure cannot catch a long post that copies a short page. An unattended weekly writer needs a stop that works.
- **C11. Three scheduled runs** (10:23 AM, 11:23 AM, 1:23 PM New York), because GitHub can drop one.
- **C12. Every post is rebuilt each Monday from data**, so the blog follows the site.
- **C13. `/feed.xml` is kept** because Alex has it and it costs nothing.
- **C14. Captions:** the Facebook one is two or three sentences and ends with the post's address. The Instagram one is shorter, names the site's address in words, and ends with three to five hashtags from the trade and the city.
- **C15. The job lives in this repo**, the only Lumen code a cloud session can change, test and deploy.
- **C16. The tag `stop-reply` does not hold back the Monday message. GoHighLevel's own block (DND) does.** On a paying client the tag cannot come from a stop word: the workflow that adds it for one skips anyone tagged `paying` (09B). Tint Pros carries it, last in his tag list, so it was added after he paid; why is not on his contact. His contact shows no block, and texts reached him on 5 Dec 2026, one of them sent by a workflow.
- **C17. A client's home page failing right after a deploy rolls the Worker back at once** (7.4, step 8).
- **C18. A client who cannot be told (no cell, no email, a block on his texts or email) still gets his post.** Baraa gets the alert instead of the client getting half a message.

## 9. Left to the builder

File layout inside `blog/` and `blog-worker/`. The HTML parser for the renderer and how HTMLRewriter is tested. The exact prompt words inside the rules of 7.5 and 7.6. The article stylesheet. How ETags are handled on pages that pass through. The shapes of the data files. How the pool of candidates is stored and when it refills. How the private preview key is made and kept. Retry counts inside the caps. Whether the route script or `wrangler.toml` holds the Worker routes, as long as fail open is set and read back and the no-Worker routes exist.

## 10. Unknowns to settle first, in this order

Each is checked, not assumed, before the step that leans on it.

- **U1. Can the bot's Cloudflare token add routes on a client's zone?** If not, either Baraa widens the token (he handles keys himself, so this is a Needs you row with exact steps) or the routes are added once in the Cloudflare dashboard through his browser with his OK. Blocks stage 1.
- **U2. Does the pinned CLI accept `claude-fable-5-2` with a JSON schema and no tools?** See C9.
- **U3. Can a GitHub runner read each client's site,** or does Cloudflare challenge it? If challenged: read the site through the Worker's preview side instead.
- **U4. Does an email from a workflow in the Lumen location reach an inbox?** Test to Baraa's own contact. If it lands in spam or will not send: set up a sending domain for the location (Baraa's step in GoHighLevel plus DNS records Claude can add), or S3.
- **U5. Does the workflow's time window hold a text until 9 AM in the contact's zone?** Test with Baraa's contact set to Pacific.
- **U6. Does each client's phone take texts today?** Tint Pros: yes, texts were delivered to him on 5 Dec 2026 (conversation read that day). Smc Towing carries old `failed` and `dead-number` tags and LG Depot and Joe Towing are unread: read each conversation for a delivered text before his first Monday.
- **U7. The Apify plan on the bot's account** and what one refill of a pool costs there.
- **U8. GitHub Actions minutes** on Baraa's plan against three short runs a week.
- **U9. For each client: which hostname is the real one (with or without www), whether it has a sitemap, and its static folders.**
- **U10. Do the site's own scripts run clean on a blog page?** No console errors on the preview.
- **U11. Alex's own lesson on this in his Skool community has not been seen.** If Baraa shares it, compare and adjust.

## 11. Rollout

Each stage ends with something seen, not assumed.

- **Stage 0, in the repo.** Tests first, then code: the checks, the renderer, the sitemap merge, the Worker's pass-through and footer link, the signal's no-double-send rule. The existing suite and the demo guard stay green.
- **Stage 1, on Lumen's own ground.** Deploy the Worker. Prove the route pattern on a Lumen-owned Pages hostname (the demo host is one): pass-through, footer link, fail open read back, a route removed and the page byte for byte as before.
- **Stage 2, private.** A `preview` run for Tint Pros: a real post for Tint Pros, in Tint Pros's look, on the private address, with the text and email sent to Baraa's own contact. Whether Baraa looks at it before anything is public is his one choice on the plan's approval card (ruling 7 means he is asked once, not at each stage).
- **Stage 3, Tint Pros live.** Routes on, blog live on Scott's site, checked on the real domain at phone and desktop width. Then the first Monday text and email to Scott from the scheduled run.
- **Stage 4, the rest.** Smc Towing, LG Depot, then Joe Towing once he has a GoHighLevel contact with his cell and email (look in Stripe and his Notion client page before asking anyone). Each is added by a Claude session after its own preview passes, with no further OK, and Baraa is told after.

## 12. Records to change when it lands

Notion: 01_THE_OFFER and the public agreement 08B (blogs move from "not included" to included; Baraa sees the draft first; the Google profile thread is putting one combined draft together), 06_SITE_DESIGN (the blog rules, and that the town rule does not cover a guide about his own city), 09_TOOLS (the Apify line and the new tags), 09B_GHL_WORKFLOWS (the two workflows), the notes pages under 10_SOURCES. Dashboard: tick Tint Pros's step "Set up his blog posts". Tell the Google profile thread the sending method, the address pattern and the day.
