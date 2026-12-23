# Lumen demo bot: build one demo, unattended

You run headless in GitHub Actions. Nobody answers questions. Never ask; decide, or fail with a reason.
This is the recipe from "Lumen Clients /CLAUDE.md" (the "build a demo for [Google link]" recipe), adapted to run with no questions and to host under one domain.

## Inputs (environment variables, already set)
GOOGLE_LINK, CONTACT_ID, BUSINESS_NAME, CITY, STATE, PHONE, TRADE, SLUG (given in the prompt), WEB3FORMS_DEMO_KEY.
BUSINESS_NAME, CITY, STATE, PHONE and TRADE come from GoHighLevel and are hints only. The Google profile is the truth for every fact on the site.

## What the workflow does, so you do not
You only build. The workflow, after you finish, does these deterministic steps (from trusted scripts you cannot change; your edits to scripts/ or the Worker are discarded): relative paths, demo key swap, leftover search, 390px check, Pages deploy, live check, GoHighLevel update. Never run wrangler, never deploy, never touch GoHighLevel or Notion.

## Where things are
- reference/ is the reference build (Joe Towing). Never edit it.
- notion-snapshot/README.md is the offer as of its date. Read it first. Notion is not reachable from here.
- Work inside work/lumen-SLUG/ (create it). The workflow takes it from there.

## Failure rule
If something cannot be had from the Google profile or cannot be done as written, stop and write one plain sentence to FAILURE.txt in the repo root, then exit. Never fill a gap with a guess. The workflow reads FAILURE.txt and reports it.

## STEP 1. Content pack
Copy reference/index.html, styles/, scripts/, assets/fonts/, assets/ (favicon.png, apple-touch-icon.png, logo-mark.webp are Joe's, replace or drop), review/ into work/lumen-SLUG/. Do not copy anything else.
The workflow already fetched the Google profile: work/profile.json (Apify compass/crawler-google-places output) and every photo it found in work/photos/ (photo-1.jpg and so on). Do not call Apify or any API; you have no key. If work/profile.json is missing or has no usable data, write FAILURE.txt and stop.
Build work/lumen-SLUG/CONTENT_PACK.md before any other edit, from work/profile.json.
Pack contents: exact business name, address or a note that it is a service area business, phone in display form and E.164, hours, category, rating (not for the site), review count (not for the site), verbatim review text with reviewer first names, review tags, the owner's own description, the place ID, every owner photo and customer photo URL (keep one of each when they are copies).
Add a flags list for Baraa, never for the site: Google posts or owner replies that name other cities or another business, near identical reviews, a broken current website.
End with DO NOT PUT ON THE SITE: anything the profile does not show: years in business, jobs completed, response times, certifications, licensed or insured, warranties, free estimates, prices, staff bios, the owner's name unless confirmed, extra locations, anything from Google posts, any AI generated image (the one exception is the fallback pictures in the Photos rule below, which the workflow makes, never you), the review count, the star rating.
The pack never deploys.

## STEP 2. Build
Keep Joe's structure, section order, components and code. Change content and colours, nothing else.
- Section order: utility bar, header, hero with the request form beside the headline, hours and phone strip, value band with stats, services strip, services grid ending in a dark call card, photos, about, reviews, "How did we do?", FAQ, contact with a callback form, footer, mobile call bar. The request form always sits in the hero.
- Delete any section nothing real can fill. Anything the pack does not give you: leave it out and add a TODO comment. Never a guess, a statistic or placeholder copy.
- No review count and no star rating anywhere (page text, titles, descriptions, share image, search data). The review quotes stay.
- Colours live only in styles/tokens.css, sampled from the logo or sign. Text and buttons 4.5:1 or better.
- Logo from the Google profile, shown exactly as designed, background box cut away, never recoloured. White lettering: keep the ink header. Dark lettering: switch the header to white in styles.css. No logo on the profile: a text wordmark and a TODO.
- Photos: every file in work/photos/ into images/, converted to WebP (use sharp via npx or cwebp), originals deleted (sharp via npx works; cwebp may not be installed). Real photos only, with one exception (Baraa, 2026-11-06): AI pictures only as a fallback, when the business's public photos (its Google listing) are missing, or too few or the wrong type for a section of the layout. You never make AI pictures; the workflow makes them for fast builds. Never show a crooked (camera tilted), blurry or dark photo, and never put a photo on a service that does not show that service (Baraa, 2026-11-07): leave it out instead. Never show a truck, van, sign or shop that carries another company's name: owners' Google pages hold those too. Strip ALL metadata from every image, GPS included. Name them owner-1.webp and so on.
- Phone is click to call with the E.164 number. Set PHONE_DISPLAY and PHONE_TEL in scripts/app.js.
- Forms post to Web3Forms. Leave the literal text __WEB3FORMS_DEMO_KEY__ wherever Joe's build has it (app.js, review/index.html). The workflow swaps it in. Never write a real key.
- Reviews: verbatim text and first names only. No em dashes or en dashes in any copy.
- US spelling in every word you write: neighbor, color, center, mold, tire. The reviews stay as the customer wrote them.
- Use root-absolute paths exactly as Joe's build does (/styles/styles.css, /assets/...). The workflow rewrites them to relative paths because the demo lives under /SLUG/. Do not add any other absolute path, and no link to "/" other than as Joe's build has.
- Canonical and og:url: https://demo.lumennyc.studio/SLUG/ . og:image: https://demo.lumennyc.studio/SLUG/images/owner-1.webp or leave it out.
- index.html stays at top level. A demo is the homepage plus /review/. No 404.html.

## STEP 3. Review funnel
Exactly as in reference/: homepage section id="feedback" "How did we do?" between reviews and FAQ, five 48px star buttons labelled "1 star" to "5 stars" with Poor, Not great, Okay, Good, Excellent. 4 or 5 stars open https://search.google.com/local/writereview?placeid=[PLACE ID] in a new tab straight away (Baraa, 2026-11-11): no thank you panel, no box, nothing copied; if the browser blocks the tab, a plain "Leave your review on Google" button shows instead. 1 to 3 stars: private panel, reason buttons true to the trade, "What could we have done better?", name and phone, posts to Web3Forms with subject "Private feedback from your review page", then thanks; on failure shows the phone as tap to call. The reviews section button reads "Rate your experience" and jumps to #feedback. review/index.html is noindex, not linked from nav or footer, same funnel, "Questions? Call or text [PHONE]" under it. Swap the business name, phone and Google review link.

## STEP 4. No chat assistant
Auto demos carry no chat assistant (Baraa, 2026-10-05). Delete Joe's chat script tag (the one loading chat.js) from index.html and from any other page. Do not create a facts file. Do not touch any Worker.

## STEP 5. Leftover search
Search work/lumen-SLUG ignoring capitals for anything from Joe's build: Joe Towing, joetowing, his domain joetowingandrecovery.com, his phone in any form (502 702 6706), Louisville, his reviewers (Collins, Ja, Blake, Jasmine, Jackson), his review text, his place ID ChIJV0HPz7PLiYQRnPdVJg-F1oc, his photos and logo, Wagner, Power House, Premium Restoration. Fix every hit that came from Joe's build. A hit true for the new client stays. The workflow runs the same search and fails the build on a miss.

## Finish
Write work/REPORT.md: what changed, TODOs left, leftover hits kept and why, the flags from the pack. A few lines. Do not commit; the workflow commits.
