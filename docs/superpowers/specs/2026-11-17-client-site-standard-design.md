# Client sites to the Lumen site standard

Design, 17 Nov 2026. Branch `client-site-standard`. The plan that builds it is `docs/superpowers/plans/2026-11-17-client-site-standard.md`.

## 1. What this is and why

Baraa wants every new client site the bot builds to ship to the Lumen site standard (Notion 06_SITE_DESIGN, "Found on Google"), so a client's service pages are worth finding on Google without hand work after the build. Today a service page is a lead, a paragraph and the card's bullets, with no schema and thin head tags.

The eight points below are Baraa's, from the request of 17 Nov 2026. Sections 4 and 5 are the calls made while designing, each marked as such, so they can be overruled.

## 2. Goals

1. **Service page content.** Each `services` item in `CLIENT_SCHEMA` may also carry `page_points` (0 to 6 short lines on what the job includes), `page_faq` (0 to 3 questions only this service raises, each with an answer), `page_reviews` (0 to 3 review numbers that mention this service) and `alt` (one factual sentence for its photo). All optional: empty beats padded. `CLIENT_PROMPT` says: only from his answers, his Google profile and his reviews; a review number goes on at most 2 service pages; never repeat a sentence across service pages. The existing claim checks cover the new words.
2. **The page shows them** with the parts it already has: `page_points` as the ticks list (when present, in place of the card's bullets), reviews with the review card, questions with the FAQ block. Each service page links by name to the service before it and the service after it. The hero photo uses the item's `alt`.
3. **JSON-LD, only when the client has a web address**, like the canonical tag. Home page: `@id` (BASE plus `#business`) and a WebSite entry (name, url). Service pages: Service (name, serviceType, provider `@id`, areaServed, url) and a BreadcrumbList (Home, then the page). No FAQPage, Review or AggregateRating.
4. **Head tags.** Service pages: og:description, og:image (when the home page has one), og:site_name and twitter:card. Home page: og:site_name. The meta keywords tag goes in client mode.
5. **sitemap.xml** gets `lastmod` with the build date on every entry.
6. **`client-checks.mjs` fails a build** when a service page has no JSON-LD or it does not parse, any page carries FAQPage, Review or AggregateRating, a review shows on more than 2 service pages, or the keywords tag is there. It does not fail on sameness. It writes every pair of service pages scoring over 0.50 into the draft note (5-word runs, shared runs divided by all runs, on the text inside `<main>` without forms, header, nav and footer).
7. **No area pages from the bot.** Areas stay a list on the home page. Area pages get added by hand when there are real local facts.
8. **noindex on the review page and the 404 page only** (`/404` answers 200 on Cloudflare Pages). `client-checks.mjs` fails a build when any other page carries noindex or either of those two is missing it.

## 3. Non-goals and anti-goals

- Demos do not change. `test/demo-guard.test.mjs` stays green and untouched, and every file on its frozen list stays byte for byte (`template/`, `scripts/fast-schema.mjs`, `scripts/fast-rules.mjs`, `scripts/facts.mjs`, the three browser checks and the rest).
- No new CSS. The template is frozen, so every new block is built from classes it already has.
- Nothing here deploys. Merging waits for Baraa's go.
- A build never fails because two pages read alike. That is a note for Baraa, not a stop.
- Not in scope: the site icon that 06_SITE_DESIGN also asks for, AI or stock pictures on client sites, the 404 pages of the sites already built by hand.

## 4. What the code forced

Each of these came from reading the code. Without them the eight points cannot hold.

- **F1. The bot has no 404 page.** Point 8 needs one, and with no `404.html` Cloudflare Pages answers every wrong address with the home page and a 200. Client mode now writes `404.html`. Demos still have none.
- **F2. The closing band repeats a review on every service page.** `closer` quotes a review, and service pages use it. With three or more services every build would break the 2 page limit in point 6. Service pages get the band without the quote. The home page keeps it.
- **F3. The old noindex check reads the word, not the tag.** The review page's own comment says "noindex", so the check passed with the tag gone. The new check reads the robots meta tag.
- **F4. Point 3 limits point 6.** JSON-LD exists only with a web address, so "a service page has no JSON-LD" fails only when the client has one. Without a web address a service page must carry none, the same way the canonical tag is checked today.
- **F5. One bad line would cost a whole service.** The existing check treats any problem under `services.items[n]` as a problem with that whole service: it drops the service, or fails the build when only three are left. Optional lines must not do that, so a bad `page_points` line, a bad `page_faq` entry or a bad `alt` is dropped alone, the way a bad bullet is today. A number the client did not give still fails the build through the existing number check.
- **F6. A review number needs the review rules.** `page_reviews` are held to the rules home page picks follow (the review exists and passes `reviewProblems`). Without this, a review with a long dash would stop the build at postprocess, and one naming a star rating would reach the page.
- **F7. Old saved drafts will fail the go-live recheck.** Go-live reruns every check on the saved folder with the current scripts. A draft built before this change has no 404 page and no service page schema, so it needs tag build-client to rebuild first. The clients branch holds two today, LG Depot and The Welding Guy's, and both live sites were built by hand.

## 5. Calls made in this design

Baraa did not rule on these. Each is the simplest reading, and each can be overruled.

- **C1. Before and after wrap around.** The first service's "before" is the last service, and the last service's "after" is the first, so each page links to two others.
- **C2. The links are a plain sentence** in the page's main text ("Also see Drain cleaning and Leak repair."). A sentence wraps at any title length and needs no new CSS.
- **C3. Home page schema without a web address.** The home page keeps today's business entry either way. Only the new `@id` and WebSite entry wait for a web address.
- **C4. og:image on a service page** is the home page's share picture.
- **C5. "All runs" is every distinct 5-word run on either page**, so the score is shared runs divided by the runs of both pages together.
- **C6. The sameness line goes at the top of the draft note**, one line naming each pair and its score. It is written to `note.txt` beside `site.json` when that file exists. The go-live run has no note file there, so it writes nothing.
- **C7. `lastmod` is the UTC date of the fill run.**
- **C8. No check refuses extra pages.** Point 7 is pinned by a test on what the bot builds. A check in `client-checks.mjs` would fail the area pages Baraa adds by hand at the go-live recheck.

## 6. The 404 page

Cloudflare serves `404.html` at any wrong address, however deep (`/old/page/`), and the draft sits under `/SLUG/` on a preview address. Plain relative links would break on a deep address, and root paths would break on the draft.

Approaches considered:

| Approach | What it costs | Verdict |
|---|---|---|
| A small script at the top of the head sets the page's base address: `/SLUG/` on the draft, `/` once live | A few lines of inline script. With scripts off the words and links still show, without styling | **Picked** |
| Root paths (`/styles/...`), as the hand-built sites use | `postprocess.mjs` rewrites them, and they are broken on the draft | Rejected |
| All the CSS inlined into the page | 56 KB on one page, fonts still break on deep addresses, and two copies of the styles to keep | Rejected |

The page uses the site's header, footer and call bar, the plain hero, and two buttons in the template's `footer-actions` row, because the template hides `hero__actions` on phones and a 404 page must keep its home button there. The skip link is left off: under a base address it would leave the page. `client-verify.mjs` runs the layout and phone checks on it.

## 7. How the pieces change

| File | Change |
|---|---|
| `scripts/client-schema.mjs` | The four optional fields and the prompt lines |
| `scripts/fastcheck.mjs` | A bad optional line is dropped alone. Only paths demos cannot have |
| `scripts/client-check.mjs` | `page_reviews` held to the review rules |
| `scripts/fill.mjs` | Service page blocks, neighbour links, hero alt, JSON-LD, head tags, sitemap dates, the 404 page, the closing band without its quote on service pages. All behind `CLIENT` |
| `scripts/client-checks.mjs` | The new failures, the noindex rule, the sameness score and the note line |
| `scripts/client-verify.mjs` | Layout and phone checks on the 404 page |
| `test/client-pages.test.mjs`, `test/client-site.test.mjs` | A test for each point above |

Service page order: hero with the quote form, what the job is (lead, paragraphs, ticks, neighbour links), reviews, how it works, questions, closing band. Reviews and questions are left out when the answer has none.

## 8. Tests

Written first, in `test/client-pages.test.mjs` and `test/client-site.test.mjs`, one group per point, run with `node --test "test/*.test.mjs"`:

1. The fields are optional, reach the prompt, and a bad line is dropped alone.
2. The blocks show with the existing parts, the links wrap around, and the hero uses the alt.
3. JSON-LD on the home and service pages with a web address, none on service pages without one.
4. Head tags present, keywords gone.
5. Every sitemap entry has the build date.
6. Each failure fires on a broken page, including the closing band staying off service pages, and a pair over 0.50 reaches the note without failing the build.
7. The bot's folder holds only the home, review, 404 and service pages.
8. The noindex rule both ways, including a review page with the tag gone and its comment still there.

The full dry run (`client-verify.mjs` in Chrome) and the demo guard stay green.
