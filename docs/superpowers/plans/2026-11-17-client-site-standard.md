# Client sites to the Lumen site standard: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every new client site the bot builds ships with full service pages, schema, head tags, a dated sitemap, a 404 page and the checks that hold them, with demos unchanged.

**Architecture:** All changes sit behind `CLIENT_MODE=1` in the existing fill and check scripts. Claude's answer gains four optional fields per service, `fill.mjs` shows them with parts the template already has, and `client-checks.mjs` fails a folder that breaks the rules and reports look-alike service pages in the draft note.

**Tech Stack:** Node 22 ES modules, `node:test`, sharp, Playwright with Google Chrome. No build step.

**Spec:** `docs/superpowers/specs/2026-11-17-client-site-standard-design.md`

## Global Constraints

- `test/demo-guard.test.mjs` stays green and untouched. Nothing on its frozen list changes (`template/`, `site-root/`, `reference/`, `feedback-worker/`, `CLAUDE.md`, `scripts/fast-schema.mjs`, `scripts/fast-rules.mjs`, `scripts/facts.mjs`, `scripts/check-390.mjs`, `scripts/check-layout.mjs`, `scripts/check-phone.mjs`, and the others listed there).
- No new CSS. Every block uses classes `template/styles.css` already has.
- No em or en dashes in any file.
- Tests go in `test/client-pages.test.mjs` and `test/client-site.test.mjs`. The shared fixture stays as it is: tests change a copy of `clientAnswer()` and pass it as `opts.answer`.
- Commits are lowercase imperative and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A service title holding `&` or an apostrophe: the JSON-LD still parses and carries the plain text. Pinned in Task 3.
- A review on a service page that the home page does not show: its row is packed from measured heights like any other. Pinned in Task 2.
- A long service title in the neighbour links on a 320px phone: nothing runs past the edge. Pinned in Task 2.
- A wrong address several folders deep: the 404 page still finds its styles. Pinned in Task 4.
- The same note written twice, or a page with under five words of main text: one line in the note, and a score of 0. Pinned in Task 5.

---

### Task 1: The answer: optional fields, prompt lines and their checks

**Files:**
- Modify: `scripts/client-schema.mjs`, `scripts/fastcheck.mjs`, `scripts/client-check.mjs`
- Test: `test/client-site.test.mjs`

**Interfaces:**
- Produces: each `services.items[n]` may carry `page_points: string[]`, `page_faq: {q, a}[]`, `page_reviews: number[]`, `alt: string`. After `checkClient`, every `page_reviews` number is a usable review.

- [ ] **Step 1: Write the failing tests** in `test/client-site.test.mjs`
  - `"the four service page fields are optional and limited"`: `validate(clientAnswer(), CLIENT_SCHEMA)` is `[]`; 7 `page_points`, 4 `page_faq` and 4 `page_reviews` each give an error; all four fields filled give none.
  - `"the prompt holds the three rules for service pages"`: `CLIENT_PROMPT` matches `/only from his answers, his Google profile and his reviews/`, `/at most 2 service pages/` and `/never repeat a sentence across service pages/i`.
  - `"a bad optional line is dropped alone and the service stays"`: a `page_points` line with "free estimates", a `page_faq` entry with "free estimates" in `a`, and an `alt` with "free estimates": `checkClient` is ok, three services remain, the good lines remain, `alt` is `""`, and `dropped` names all three.
  - `"a number the client did not give fails the build from a service page line"`: `page_points: ["20 years in business"]` gives `ok === false` and the error `/the number 20 is not in his form or listing/`.
  - `"a service page review follows the review rules"`: with a profile whose review 2 holds a long dash, `page_reviews: [1, 2, 1, 99]` comes back `[1]` and `dropped` names `R2` and `R99`.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test/client-site.test.mjs`
Expected: the five new tests FAIL.

- [ ] **Step 3: Add the fields and prompt lines to `scripts/client-schema.mjs`**

Limits: `page_points` is `arr(str(3, 90), 0, 6)`, `page_faq` is `arr(obj({ q: str(5, 90), a: str(5, 260) }), 0, 3)`, `page_reviews` is `arr({ type: "integer", minimum: 1, maximum: 40 }, 0, 3)`, `alt` is `str(0, 150)`. None goes in `required`.

- [ ] **Step 4: Drop a bad optional line alone in `scripts/fastcheck.mjs`**

Widen the bullet pattern to `/^(services\.items\[\d+\]\.(?:bullets|page_points|page_faq))\[(\d+)\]/`. Add `services\.items\[\d+\]\.alt` to `MAY_BE_EMPTY`. A problem at `services.items[n].alt` sets that alt to `""` and adds a line to `dropped`.

- [ ] **Step 5: Hold `page_reviews` to the review rules in `checkClient` (`scripts/client-check.mjs`)**

For each item with `page_reviews`, keep a number only when `reviewList(profile)` has it, `reviewProblems` finds nothing and it is not already kept. Each refusal adds `R<n> on the <title> page: <why>` to `base.dropped`.

- [ ] **Step 6: Run the tests and see them pass**

Run: `node --test test/client-site.test.mjs test/client-check.test.mjs`
Expected: PASS.

- [ ] **Step 7: Commit** `add optional service page fields and hold them to the claim rules`

### Task 2: The service page shows the new blocks

**Files:**
- Modify: `scripts/fill.mjs`
- Test: `test/client-pages.test.mjs`

**Interfaces:**
- Consumes: the Task 1 fields.
- Produces: `reviewCard({ r, span, col })` and `closerBand(quote)` inside `fill.mjs`.

- [ ] **Step 1: Write the failing tests** in `test/client-pages.test.mjs`, from a helper `fuller()` that returns `clientAnswer()` with all four fields filled on the first service and none on the third
  - `"page points replace the card's bullets, and a page with none keeps them"`.
  - `"reviews use the review card and questions use the FAQ block"`: `class="review reveal s`, `<details class="faq">`, the question text, and no such blocks on the page with none.
  - `"a review the home page does not show is packed and shown on a service page"`: a `page_reviews` number outside `reviews.picks` shows, and the build exits 0.
  - `"each page links by name to the service before and after it, wrapping round"`: the first page links `../leak-repair/` and `../drain-cleaning/`, the last links `../drain-cleaning/` and `../water-heater-repair/`.
  - `"the hero photo uses the service's alt"`.
  - `"the closing band on a service page carries no review, and the home page keeps its quote"`.
  - `"a long service title stays on a 320px phone"`: a 40 character title passes `check-phone.mjs` on its page and on its neighbour's (Chrome).

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test/client-pages.test.mjs`
Expected: the new tests FAIL.

- [ ] **Step 3: Measure the page reviews with the home page's** in `fill.mjs`

Measure `[...reviewPicks, ...pageOnly]`, where `pageOnly` is the client's page reviews that are not picks. `pickAt` covers them all. Demo mode measures exactly `reviewPicks` as today.

- [ ] **Step 4: Pull out `reviewCard` and `closerBand`**, with the demo output byte for byte the same.

- [ ] **Step 5: Build the blocks into `servicePages`** in this order: the job (lead, paragraphs, ticks, neighbour sentence), reviews, steps, questions, the closing band without its quote.

The sentence reads `Also see <a>First</a> and <a>Second</a>.` The hero `alt` is `t(it.alt)` when the page shows a photo.

- [ ] **Step 6: Run the tests and the demo guard**

Run: `node --test test/client-pages.test.mjs test/demo-guard.test.mjs`
Expected: PASS.

- [ ] **Step 7: Commit** `show page points, reviews, questions and neighbour links on service pages`

### Task 3: Schema, head tags and sitemap dates

**Files:**
- Modify: `scripts/fill.mjs`
- Test: `test/client-pages.test.mjs`

**Interfaces:**
- Produces: `jsonLd(data)` inside `fill.mjs`, returning one `<script type="application/ld+json">` block.

- [ ] **Step 1: Write the failing tests**, with a helper `ldOf(html)` that parses every JSON-LD block
  - `"the home page names the business and the website"`: the business entry's `@id` is `https://harborline-plumbing.example/#business`, and a `WebSite` entry has the name and `url`.
  - `"a service page carries Service and BreadcrumbList"`: name, serviceType, provider `{ "@id": ".../#business" }`, areaServed `["Dayton", "Kettering", "Beavercreek"]`, url, and breadcrumb items Home then the page.
  - `"a service title with an ampersand stays plain text in the schema"`.
  - `"without a web address the service pages carry no JSON-LD and the home page no WebSite"`.
  - `"head tags on service pages and the home page, and no keywords tag"`: og:description, og:image equal to the home page's, og:site_name, twitter:card, and no `name="keywords"` on any page.
  - `"no share picture on the home page means none on a service page"`: a build with no web address.
  - `"every sitemap entry carries the build date"`.
  - Update `"the canonical tags and the sitemap must match..."` so its pattern removes an entry that now holds `lastmod`.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test/client-pages.test.mjs`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement in `fill.mjs`**, behind `CLIENT` and, for schema, `BASE`. The `lastmod` value is `new Date().toISOString().slice(0, 10)`.

- [ ] **Step 4: Run the tests and the demo guard**

Run: `node --test test/client-pages.test.mjs test/demo-guard.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit** `add service schema, share tags and sitemap dates to client sites`

### Task 4: The 404 page

**Files:**
- Modify: `scripts/fill.mjs`, `scripts/client-verify.mjs`
- Test: `test/client-site.test.mjs`

**Interfaces:**
- Produces: `404.html` at the top of every client folder.

- [ ] **Step 1: Write the failing tests**
  - `"a client site has a 404 page marked noindex, with a way home"`: robots meta, `<h1>`, a link to `./`, the client's `tel:` link, no canonical tag, and no skip link.
  - `"the bot builds no area pages"`: the folder's HTML files are exactly the home, review, 404 and service pages (point 7).
  - `"the 404 page finds its files from a deep address and on a draft"`: in Chrome, the page copied to `SLUG/old/page/index.html` loads every stylesheet with no failed request.
  - The dry run test passes with the 404 page in the phone and layout checks.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test/client-site.test.mjs`
Expected: the new tests FAIL.

- [ ] **Step 3: Build the page in `fill.mjs`** as section 6 of the spec says, write it in client mode only, and stamp its file links.

- [ ] **Step 4: Run the layout and phone checks on it in `client-verify.mjs`**

The checks open a folder's index page, so copy `404.html` to `<folder>/404/index.html` while they run and remove it on exit, also when a check fails.

- [ ] **Step 5: Run the tests**

Run: `node --test test/client-site.test.mjs test/demo-guard.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit** `give client sites a 404 page that works at any address`

### Task 5: The folder checks and the sameness note

**Files:**
- Modify: `scripts/client-checks.mjs`
- Test: `test/client-site.test.mjs`, `test/client-pages.test.mjs`

**Interfaces:**
- Produces: `export function pageScore(htmlA: string, htmlB: string): number`, `export function samePairs(dir: string, pages: string[]): { a, b, score }[]`.

- [ ] **Step 1: Write the failing tests**
  - `"a service page without JSON-LD, or with JSON-LD that does not parse, fails"`, and neither fails nor is required without a web address, where JSON-LD on a service page is the failure.
  - `"FAQPage, Review and AggregateRating fail on any page"`: as `@type`, nested, in a list, and as microdata. The words "Review" and "FAQ" in page text do not fail.
  - `"a review on three service pages fails, on two passes"`.
  - `"a keywords tag fails"`.
  - `"noindex belongs on the review page and the 404 page only"`: a service page with the tag fails; the review page with the tag removed and its comment still there fails; a missing `404.html` fails; the tag on `404.html` removed fails.
  - `"look-alike service pages reach the note and do not fail the build"`: two near identical pages exit 0, and `note.txt` starts with one line naming the pair and its score.
  - `"the score counts shared runs over all runs, inside main only"`: forms, header, nav and footer do not count, under five words scores 0, and identical text scores 1.
  - `"running the checks twice leaves one sameness line, and no note file means none is made"`.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test/client-site.test.mjs test/client-pages.test.mjs`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement in `scripts/client-checks.mjs`** the failures, the robots meta reading, `pageScore`, `samePairs` and the note line in the CLI.

The note line reads `Service pages that read alike (score over 0.50): a and b 0.63; c and d 0.55`.

- [ ] **Step 4: Run the whole suite**

Run: `node --test "test/*.test.mjs"`
Expected: PASS, with the demo guard green.

- [ ] **Step 5: Commit** `fail client builds that miss the site standard and note look-alike pages`

### Task 6: Pull request

- [ ] **Step 1: Look at a built service page and the 404 page in Chrome** at 390px and 1280px.
- [ ] **Step 2: Push the branch and open the pull request** with a plain summary. Do not merge.
