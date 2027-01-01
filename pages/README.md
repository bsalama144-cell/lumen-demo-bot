# The page builder: every client site as a multi-page site

Baraa, 2026-12-09: every finalized live client site gets what Alvera Digital's client sites have: a page for every
service, a page for every service area, About, Our work, Reviews, What to expect and Contact pages, many more words,
the right picture on every page, and nothing invented. New client sites are built this way too. The demo stays one page.

This folder is that step. It does not touch `template/` or the demo build (both are held still by
`test/demo-guard.test.mjs`).

## When it runs

At the finish stage of a paid client's site, in his folder in the lumen-clients repo, after his one-page-per-service
site is done (the bot's client build, or his own client layer script). It never runs in the unattended draft build:
the new pages need words from his own facts and from public sources opened and named, and an unattended build can
open neither.

## What it takes and what it writes

    node pages/multipage.mjs <finished site> <pages.json> <output folder>
    node pages/check-pages.mjs <output folder>        # phone, layout, colour and box checks on every page, and the bar at the top (Chrome, Playwright, sharp)

- `<finished site>`: his v2 site as it stands: home, a page for each service, `review/`, `404.html`, legal pages.
- `pages.json`: his words and pictures for the new pages (below).
- Output: the whole site again. Every page gets the same menus (Services and Service areas open a list) and the same
  footer. Each service page keeps what it had and gains sections, questions, area chips and cards to the other
  services. New pages: Services, Service areas, a page for each area, About, Our work, Reviews, What to expect,
  Contact. Search data (Service, BreadcrumbList, the areas on the business entry) and a sitemap of every page meant
  for search. Questions, reviews and star ratings never go in the search data: the site standard rules them out
  (06_SITE_DESIGN, Found on Google), and Google stopped showing the FAQ result in Search on 7 May 2026
  (https://developers.google.com/search/updates, entries of 8 May and June 2026, read 2026-12-10). The questions
  stay on the page for the reader; the build stops if any page's search data holds one.

It writes no copy of its own: every sentence comes from the site it was given or from `pages.json`.

It stops with the reason when: a link is dead, a page has no h1 or two, a picture shows twice on a page, a picture is
missing, two service pages or two area pages are more than half alike (runs of 5 words), a long dash got in, words in
quotation marks are in no review, two reviews side by side are lopsided (two short ones, under 80 letters apart, are
fine), the menus differ between pages, or a call link carries a number that is not his.

`check-pages.mjs` then measures what only a browser shows: the phone check and the layout check on every page,
`check-colour.mjs` on every page (words under 4.5 to 1 against the solid colour behind them, such as an outlined
button drawn for a dark band that landed on a light section; words over a picture are not measured),
`check-box.mjs` on every page (words that run out of the card, button or column they stand in, or off the screen, on a
tablet and two computer widths: an e-mail address is one long word, so give it a `<wbr>` after its @), and
`check-header.mjs` on the bar at the top (the business name cut short, a part pressed to nothing, words that wrap, the
bar running past the screen, or a menu button that opens nothing to tap, tried at the top of the page and scrolled
down it), at a phone, a tablet and three computer widths. A long name beside the longer menu is the usual cause of the
first four: fix it in the client's own stylesheet (`css`).

The home page's service cards are written again so each opens its service's page. Cards with pictures keep them; cards
with icons keep their icons on every page the builder writes; a call card that closes the home page's cards (an older
build) stays at their end.

After a build, compare the site with the one before it: `node pages/lost-parts.mjs <site before> <site after>` lists,
page by page, the lines of words and the parts (class names) each page had and no longer has. The checks measure a
page as it is and do not know what it used to hold: a build once dropped a call card and the icons on the cards and
passed every check. Read each line it prints and say why it went, or put it back; then look at the home page top to
bottom.

## The kinds of site it reads

1. Folders (`/services/`, `/area/<town>/`): the bot's client build. Addresses relative or from the top of the domain.
2. A pale site (white page tops): it keeps them pale.
3. Flat pages (`/name` served from `name.html`), with the styles and `app.js` inside each page and the search data in
   one `@graph` block (LG Depot): new pages are written the same way, as `services.html`, `area-<slug>.html` and so on.
4. An older build with pages of its own (Rehner: flat pages, the template as it stood in early November 2026, and
   his own About, photo and town pages). Its build chain stays as it is and the builder runs on what it writes.
   `replaces` names the older pages the builder now writes itself, area `page` and `work.page` keep their addresses,
   and `css` names a stylesheet beside pages.json for what the older styles lack (today's phone rules, the review
   card, the bar at the top). An older design has no dark sections: that stylesheet says so.

## In the client's folder (lumen-clients)

    build/base/         his finished site, the input (kept in git)
    build/pages.json    his words and pictures for the new pages
    build/areas.json    his areas, one entry each (when "areasFile" names it)
    build/reviews.json  his Google reviews for the Reviews page (when "reviews.itemsFile" names it)
    build/pics/         extra pictures, WebP, no metadata (when "picsDir" names it)
    build/build.sh      runs the builder, his own check script if he has one, and with CHECK=1 the phone checks
    site/               what deploys (a "copy" folder gets the files at its top instead)

Run: `LUMEN_BOT=<this repo> CHECK=1 <his folder>/build/build.sh`. Worked examples: lumen-tintpros (folders),
lumen-suncoastfloors (pale, a "copy" folder), lumen-theweldingguys (own check script, no areas), lumen-lgdepotappliances
(flat pages, counties), lumen-rehnerconstruction (an older build: its own chain first, `replaces`, `css`).

## pages.json in short

Top: `updated`, `trade`, `areaWord` ("near" for a shop customers drive to, "in" for a business that comes to the
customer), `blog` (true once his weekly blog has a post), `areasFile`, `areasLine`, `areaServices`, `homeAreas`,
`quote` (the quote band on new pages), optional `name`, `city`, `state`, `picsDir`, `homeCards: "keep"` (leave the home
page's own service cards alone), `css` (a stylesheet beside pages.json, added after the builder's own), `replaces`
(pages of the site the builder now writes itself, such as `["about.html", "photos.html"]`).

`services`: one entry per service page, keyed by its address. `sections` (each `h2`, `p[]`, optional `points`, `facts`,
`pic`, `link`), `faq` (each `q`, `a`), optional `description`, `pic`, `intro_pic`, `card` (a picture for its card),
`card_text` (other words for its card on the new pages), `areas_h2`, `areas_line`.
Its page top, each left as the site has it when the field is not there: `title` (the whole title, business name included;
the line a shared link shows gets it too), `h1` (the headline, `*word*` for the accent), `pills` (the short lines above the
headline). The menus, the trail and the cards keep the service's own name. `reviews` (first names, as in `reviews.items`)
puts a box with those reviews after the page's own words, under `reviews_h2` or "What customers say". Only a review that
names the service belongs there, and a sentence on the page that quotes the same review comes out. The build stops when
the page already shows a review.

`home`: `title`, `h1` and `pills` for the home page, the same way.

A review is asked for by first name everywhere (`reviews` on a service and on About, `review` on an area). Where two
customers share a first name, the build stops until the name comes with the month, as `when` has it: `"Maria, Jan 2026"`.

Pages: `servicesIndex`, `areasIndex`, `about`, `work` (`shots[]` with `src`, `alt`, `cap`, `note`; `more[]` for further
rows of photos, each with `h2`, `intro[]`, `shots[]`; `page` to keep an address such as `photos`), `reviews` (`items[]` with
`by`, `text`, `when`, or `itemsFile`), `process` (`steps[]`), `contact`. Each takes `description`, `sub`, `sections`,
`faq` and optional `title`, `h1`, `pic`.

Areas (`areas.json`): each `slug`, `name`, `blurb`, `description`, `sub`, `pills[]`, `lead_h2`, `lead[]`, `facts[]`
(`b`, `s`), `sections[]`, `faq[]`, optional `st` (the area's own state when it is not the shop's: its
pages and its search data carry it), `ld_type` ("Place" for a neighbourhood, "AdministrativeArea" for a county, "State"
for a whole state, named alone with no state letters after it, a City when left out), `review` (a reviewer's first name), `review_h2`, `pic`, `title`, `h1`, `page` (the
address of a town page the site already has, such as `remodeling-medina-oh`).

Marks inside any text: `*word*` for the accent colour, `{call}` and `{phone}` for his number, `[words](address)` for a
link (the address as seen from the top of the site).

The fixture in `test/pages-layer.test.mjs` (`pages()`) is a complete small example.

## Rules for the words and pictures

- Only his own facts (his form, his calls, his folder's notes.md) and public sources named in the sentence that uses
  them. Never a brand, a price, a time or a promise he did not give. List the sources in his notes.md.
- Reviews word for word, first names only. A review with a long dash is left out.
- A business that comes to the customer: road miles only, never drive minutes. A shop: "about N minutes", rounded up
  to 5. `pages/area-facts.mjs` measures each town (Nominatim, OSRM, Wikipedia).
- His own photos first. No photo on a service it does not show. Alt text says only what the picture shows.
- Service pages and area pages must stay under half alike: give each its own sections and questions.
