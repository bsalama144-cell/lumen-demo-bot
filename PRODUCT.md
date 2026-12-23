# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two viewers, equal weight (Baraa, 2026-11-10). Neither outranks the other.

- **The business owner.** Runs a small local trade business in the US. Gets a text from Lumen with a link to a demo site of their own business. Opens it on a phone and decides in seconds whether it beats what they have now.
- **The owner's customers.** A local person who needs the trade. Lands on the site, wants to know what the business does, see proof, then call or ask for a quote.

Every choice has to work for the owner judging the site and for a customer using it.

## Product Purpose

The demo bot builds one demo website per lead, unattended, from the business's Google profile. The demo is a sales tool for Lumen, which builds and hosts websites for small local businesses.

Success (Baraa, 2026-11-10): the owner replies to the text or books a call after seeing the demo.

## Positioning

Their real business, already built (Baraa, 2026-11-10). The site exists before Lumen and the owner ever talk, and it is made from the owner's own Google profile: their real photos, their real reviews word for word, nothing made up. Another web shop cannot honestly show that without doing the work first.

## Operating Context

- A lead gets the build-demo tag in GoHighLevel. GitHub Actions builds the site, runs the ship checks, deploys it and writes the link back to the contact.
- Demos live under one domain, one folder per business: `demo.lumennyc.studio/SLUG/`. A demo is the homepage plus `/review/`.
- The owner opens the link from a text message, so the phone view is the first view.
- Two build paths: the fast build (template in `template/`, filled by `scripts/fill.mjs`) and the agent build (Joe's reference layout in `reference/`), kept as the fallback.
- Client sites that are paid for use the same template as the fast build.

## Capabilities and Constraints

- Static HTML, CSS and vanilla JS. No framework, no build step. Hosted on Cloudflare Pages.
- The Google profile is the only source of facts. Anything it does not show is left out, never guessed: years in business, job counts, response times, licences, warranties, prices, staff names.
- No review count and no star rating anywhere on a site. Review quotes stay, word for word, first names only.
- Real photos first. AI pictures only as a fallback when the listing has too few or the wrong kind. Never a crooked, blurry or dark photo. Never a photo on a service it does not show. Never another company's truck, van or sign.
- Logo exactly as the business designed it, never recoloured.
- Forms open the visitor's texting app. Phone numbers are tap to call.
- No chat assistant on demos.
- No em dashes or en dashes in any copy.
- Every build must pass the ship checks before it goes live: postprocess, secret scan, 390px check, layout check and phone check (fast builds), live check.

## Brand Commitments

- The demo carries the business's brand, not Lumen's. Colours are sampled from the business's logo or sign.
- No faded decorations (Baraa, 2026-11-09).
- No row of boxes where one box has less in it than its neighbours, and no box stretched tall with blank space around its words (Baraa, 2026-11-09).
- Quality bar: match or beat Alvera Digital's client sites for local trades.

## Evidence on Hand

- Per build: the business's Google profile (`work/profile.json`) and its photos (`work/photos/`).
- Saved test fixtures of real profiles, used to measure every template change.
- Absent, never to be invented: Lumen clients, testimonials about Lumen, portfolio links, statistics, lead or ranking guarantees.

## Product Principles

1. True before impressive. If the profile does not show it, the site does not say it.
2. Judged in seconds on a phone. The first screen has to look finished and look like their business.
3. Serve both viewers. What convinces the owner must also help a customer call or ask for a quote.
4. Measured, not eyeballed. A layout fault is caught by a check that fails the build, not by a screenshot.
5. Unattended. Every rule has to hold with nobody watching the build.

## Accessibility & Inclusion

WCAG 2.1 AA: visible focus states, alt text, labelled inputs, 4.5:1 contrast minimum. Mobile first, every section works at 390px. Respect `prefers-reduced-motion`.
