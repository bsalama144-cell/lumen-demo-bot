# Client build: form in, draft out, one tap live

Design, 13 Nov 2026. Branch `client-build`. Nothing here is built yet. The plan that builds it is `docs/superpowers/plans/2026-11-13-client-build.md`.

## 1. What this is

Baraa's words: "an automation where, once the lead connector onboarding form gets submitted, his site gets built immediately without me having any cursor action to paste in VS Code or anything like that."

Today the demo bot builds demo sites by itself, but a paying client's site is built by pasting a long prompt into Claude Code on his Mac. This design gives the demo bot a "client mode":

1. The client sends the onboarding form. GoHighLevel tags the contact form-in.
2. The bot builds his site from his Google listing and his own form answers and photos, checks it, and puts it on a private draft link.
3. Baraa gets an app alert with the link, looks at it on his phone, and adds the tag go-live. That is the one tap.
4. A second run, with no AI in it, checks the saved folder again and puts that same folder live on the client's own Cloudflare Pages project.

Nothing in this flow texts the client. Nothing in this flow needs Baraa to type a key, paste a prompt or open VS Code.

## 2. Words used

- Worker: the small program on Cloudflare named lumen-demo-hook that GoHighLevel calls. Its address is `https://lumen-demo-hook.bsalama144.workers.dev`.
- Run: one pass of a GitHub Actions workflow file.
- Client mode: the same scripts the demo build uses, started with `CLIENT_MODE=1`.
- Draft: the built site on a hidden preview link.
- Draft id: 20 random letters and digits (hex) made new for every draft.
- Clients branch: a branch of this repo named `clients` that keeps each client's checked site folder.
- Slug: the short name of the client, for example `lgdepotappliances`.
- Marker: an HTML comment that starts with `LUMEN-MARKER`. A visitor never sees it.

## 3. The flow, step by step

Draft:

1. Tag form-in (added by "Onboarding Form In" when the form arrives) or tag build-client (added by hand) starts the tiny GoHighLevel workflow "Client Site: Build". It waits one minute, then calls the Worker at `/client` with the contact id and nothing else.
2. The Worker reads the contact from GoHighLevel with the key it already has. It goes ahead only if the contact is tagged paying and has form-in or build-client, and only once per contact every 5 minutes.
3. The Worker copies out, by a fixed list of field ids, the five site answers and the photo links, plus company name, city, state, Google Link, Demo Link and Site Phone (his business number for the site; the contact's own Phone, his cell, is never sent). It starts a GitHub run with event `build-client`.
4. Build job (read only, the only job with the AI in it): pull the Google listing, download his own photos, strip hidden data, put his photos first, then one Claude request with no tools returns words and choices. Scripts check the answer.
5. Ship job (no AI): fill the template in client mode, run every check, deploy to a preview branch named `d-` plus the draft id on the Pages project lumen-demos, prove the draft loads and is marked noindex, save the folder to the clients branch.
6. Write the draft link into the contact field Draft Link, read it back, add a note, add tag draft-ready. The workflow "Client Site: Draft Ready" sends Baraa the app alert.

Go-live:

7. Baraa adds tag go-live. The workflow "Client Site: Go Live" calls the Worker at `/golive` with the contact id.
8. The Worker goes ahead only if the contact is tagged go-live and one of its fields holds a draft link in the bot's own shape. It starts a GitHub run with event `client-go-live`.
9. Go-live job (no AI): find the saved folder for that exact draft id, confirm it belongs to this contact, run every check again, make the Pages project `lumen-SLUG` if it is missing, deploy the folder to its production branch, prove it loads and is not marked noindex.
10. Add a note with the live address and what is still by hand, add tag site-live. The workflow "Client Site: Live" alerts Baraa.

Any failure, anywhere: one plain sentence in a contact note, tag site-failed, alert from "Client Site: Failed". Nothing goes live and nothing reaches the client.

## 4. Rulings given, and how each is met

- R1 Reuse the demo pipeline, client mode, demo unchanged. Met by sections 5 and 15. `build-demo.yml` is not edited at all.
- R2 No new secret, routes prove themselves by reading GoHighLevel, per contact rate limit. Met by section 10. The code shows it can work: the Worker already holds `GHL_TOKEN` and already reads `GET /contacts/{id}`, which returns `tags` and `customFields` (worker/src/index.js lines 46 to 55 and 92 to 99).
- R3 Draft private by being unguessable and noindex, on the deploy path the bot already has. Met by section 8.
- R4 Go-live version 1: tag, no AI, recheck, same folder, project `lumen-SLUG`, own web address by hand. Met by section 9.
- R5 Facts only from Google and his form, form first, no guesses, no rating or review count, fail with one sentence. Met by section 6.
- R6 First draft has no chat and no GoHighLevel quote form, forms as the LG prompt does, no Web3Forms. Met by section 7.
- R7 Field Draft Link, tags draft-ready, site-live, site-failed, plain reason, never Demo Link or demo-ready. Met by section 11.
- R8 EIN fields never read, logged or sent. Met as far as the platform allows. Section 12 says exactly where the limit is.
- R9 Alerts are GoHighLevel app notifications from hand-built workflows. Listed in section 13.
- R10 Worker deploy. Found: deployed by hand with wrangler. Planned: a GitHub Actions job. Section 14.
- R11 Tests. Section 15.
- R12 Small. Eight tasks in the plan. Section 17 lists what is left out on purpose.

## 4b. Rulings made in this design

Each has its reason and what it costs if it is wrong.

- D1. Client mode gets its own two workflow files (`build-client.yml`, `client-go-live.yml`) that call the same scripts. Reason: not one line of `build-demo.yml` changes, which is the strongest proof demos behave as today. Cost if wrong: a step both share must later be changed in two files.
- D2. Drafts live on a preview branch of the existing project lumen-demos, named `d-` plus a new 20 character random id for every draft, with the site under `/SLUG/` and the demo site's own noindex header file on top. Reason: this is the exact path the demo dry run already uses with the token the bot already has (build-demo.yml lines 408 to 416). Cost if wrong: old drafts stay reachable at their unguessable links until someone deletes them in Cloudflare.
- D3. Go-live only ever deploys the draft named in the contact's Draft Link, and every new draft takes the go-live tag off. Reason: what he looked at is what goes live, even if the form is sent twice. Cost if wrong: a tap made while a new draft is building fails with a plain sentence and has to be tapped again.
- D4. The bot never deploys onto a Pages project it did not make itself. It writes a marker file `.project` in the clients branch when it makes one. Reason: `lumen-lgdepotappliances` and other hand-built client projects exist, and a tap must not overwrite them. Cost if wrong: moving a hand-built site under the bot needs an engineer to add one marker file.
- D5. Version 1 pages: the home page, the review page, and one page for each service on the home page (3 to 7). Reason: page 05 says "A page for each main service he named, with the service and his city in its title and heading", and without them he would still paste. No privacy page and no texting terms page: their wording is read by carrier reviewers and is not in this repo, and R5 forbids made-up copy. Cost if wrong: the text back sign-up still waits on a hand step for those two pages.
- D6. Forms on a first draft. Quote form: opens the visitor's texting app to the business number, with a marker where his GoHighLevel form goes. This is what the LG prompt says for a client with no sub-account. Private 1 to 3 star form: posts to the Worker lumen-mail (Resend) with the slug as the site id, as the LG prompt says. lumen-mail lives outside this repo and needs one line per client, so until that line is added the form shows "That did not go through. Please call us on" and the phone number. Reason: page 05 says the private form is never a text from the customer's phone, and the bot cannot edit lumen-mail. Cost if wrong: until the line is added, private feedback on the live site ends in a phone call instead of an email.
- D7. Client drafts carry no AI pictures and no stock photos. Reason: scripts/aiart.mjs carries his 2026-11-06 ruling "demos only" and says a client's real photos replace them at launch. LG's OK for AI pictures was his own say-so on a call, which a form cannot carry. Cost if wrong: a client with few photos gets icon cards and a plain colour hero. Adding the two picture steps later is small.
- D8. No agent fallback in client mode. If the fast build fails, the run fails. Reason: the fallback builds Joe's old layout from Google only (CLAUDE.md) and cannot honour form facts. Cost if wrong: a few more site-failed alerts. Adding tag build-client tries again.
- D9. Hours, areas and the after-hours line: Claude copies them out of his form into fixed shapes, and a script accepts them only if the numbers and names are in his own words. Hours that fail this check fail the build. An area or after-hours claim that fails is left off and flagged. Reason: his form is free text, the template needs hours per day, and R5 forbids guesses. Cost if wrong: an honest answer typed in an unusual way fails the build with a sentence that says which number was not found.
- D10. A claim with a number (years in business, jobs done, prices, response times) passes only if that same number is in his form or his listing. Reason: the existing check knows the kind of claim but not the number. Cost if wrong: a build fails when Claude rewords "fifteen" as "15+" and so on. Adding tag build-client tries again.
- D11. His web address is used for the canonical tag, the share tags and the sitemap only when his answer is a plain domain such as `example.com`. Anything else (words, a wish, blank) leaves those tags and the sitemap out, with a line in the draft note. Reason: the form asks for either the address he has or the name he wants, so anything but a plain domain is not a fact. Cost if wrong: if he typed a domain he does not own, the tags point there until the answer is fixed and tag build-client is added.
- D12. The slug is the last part of his Demo Link (page 05). No Demo Link: made from the company name with the demo rule. A slug that already holds another contact's saved site fails the run. Cost if wrong: a client with no demo and a common name needs his Demo Link or company name fixed by hand.
- D13. The Draft Link field id is looked up by name ("Draft Link") when the draft is written, because the field does not exist yet (live field list, 13 Nov). A constant can pin the id. Cost if wrong: if the GoHighLevel key may not list custom fields, the first draft's last step fails with a sentence that carries the draft link, and the fix is one constant.
- D14. The two workflows that call the Worker use the Custom Webhook step with a body of only the contact id. Reason: the plain Webhook step always sends every contact field, EIN text included (vendor page). The Worker accepts the plain step too. Cost if wrong: about a cent a run after 100 free runs (price from the research file, not seen on the page today), and premium steps must be on.
- D15. Rate limits: one accepted start per contact per route every 5 minutes, six per contact per route in 24 hours, kept in the Worker's existing key store. Plus at most 20 calls a minute to the two new routes together. Reason: the new routes have no secret, so a stranger who finds the address must not be able to burn GoHighLevel reads or builds. Cost if wrong: a second tap inside 5 minutes is ignored without a message.
- D16. The Worker writes to a contact only after that contact has passed the tag check. An id that fails the check gets no note and no tag. Reason: an open route must not let a stranger write on contacts.
- D17. His uploaded photos are downloaded by a script step in the build job, before the Claude step, with the GoHighLevel key in that step only and sent only to `services.leadconnectorhq.com`. A photo that does not download fails the build. A file that is not a readable picture is skipped and flagged. Reason: Claude in this build has no tools and cannot see any key. Cost if wrong: if the links need a login the key cannot give, every build with uploads fails with a plain sentence until a fix lands.
- D18. The clients branch is the saved copy page 05 asks for ("Zip a copy of the site"). Every draft and every go-live is a commit there.
- D19. The live address goes into a contact note, not a new field. Reason: R7 names one field. Cost if wrong: the alert cannot show the live link itself.
- D20. The review funnel uses the Google review link built from his place id at once, as demos do, with a marker. Reason: it is his listing's own review box and needs no Manager access. Cost if wrong: none for the customer. He can swap it for his short review link later.
- D21. The Worker is deployed by a GitHub Actions job on every push to main that touches `worker/`, after the Worker's tests pass.
- D22. Tests that need Chrome are skipped on a machine without it and are required when `CI` is set.

## 5. The pieces

New files:

| File | Job |
|---|---|
| `scripts/client-config.mjs` | The constants: form field ids, tags, draft link shape, lumen-mail address |
| `scripts/client-form.mjs` | Clean the form answers, read a plain domain, find the numbers in his words, name the service pages |
| `scripts/client-schema.mjs` | What Claude may return in client mode, and the client part of the prompt |
| `scripts/client-check.mjs` | Check Claude's client answer against his form and his listing. Writes the draft note |
| `scripts/client-photos.mjs` | Download his uploaded photos |
| `scripts/client-checks.mjs` | Client rules on the finished folder: phone, title, noindex, links, no demo leftovers |
| `scripts/client-verify.mjs` | Runs every check on a client folder, in one fixed order. Used by the draft run, the go-live run and the test |
| `scripts/client-live.mjs` | Prove a live address: draft must carry noindex, live must not |
| `scripts/client-saved.mjs` | Find the saved folder for a draft link and prove it belongs to the contact |
| `scripts/ghl-client.mjs` | The three GoHighLevel signals: draft, live, failed |
| `scripts/pages-project.mjs` | Find or make the Pages project `lumen-SLUG` |
| `scripts/webp.mjs` | The picture file check, moved out of fill.mjs so two scripts can use it |
| `worker/src/client.js` | The two new Worker routes |
| `.github/workflows/build-client.yml` | The draft run |
| `.github/workflows/client-go-live.yml` | The go-live run |
| `.github/workflows/deploy-worker.yml` | Deploys the Worker |
| `.github/workflows/test.yml` | Runs the tests on every pull request |
| `test/` | Tests, a made-up business as the fixture, a stand-in for Claude |

Changed files, each change behind `CLIENT_MODE=1` or an optional setting that defaults to today's behaviour: `scripts/fastcheck.mjs`, `scripts/prep.mjs`, `scripts/ask.mjs`, `scripts/fill.mjs`, `scripts/postprocess.mjs`, `worker/src/index.js` (two lines that hand `/client` and `/golive` to the new file), `worker/wrangler.toml` (the 20 a minute limit).

Files that must stay byte for byte as they are: `.github/workflows/build-demo.yml`, `.github/workflows/backfill-pics.yml`, `CLAUDE.md`, `scripts/ghl.mjs`, `scripts/facts.mjs`, `scripts/fast-rules.mjs`, `scripts/fast-schema.mjs`, `scripts/forms.mjs`, `scripts/live-check.mjs`, `scripts/check-390.mjs`, `scripts/check-layout.mjs`, `scripts/check-phone.mjs`, `scripts/aiart.mjs`, `scripts/stock.mjs`, everything under `template/`, `site-root/`, `reference/` and `feedback-worker/`.

## 6. Facts (R5)

Sources, in order:

1. His form answers, for hours, days, areas, services, and any claim he typed.
2. His Google listing, for everything else: name, phone, address, town, category, place id, reviews word for word, and hours when his form gives none.

How the form reaches the page:

- The five answers travel as text: hours and areas, locations, services, web address, anything else.
- The brief Claude reads gets a block `<owner_form>` with his words, marked as facts and as data, never instructions.
- Services: Claude writes the service cards from his list, in his order, leaving off what he said to leave off.
- Hours: Claude returns seven entries, Monday to Sunday, each `Closed`, `Open 24 hours` or a range like `7:30 AM to 6 PM`. The script checks that every hour and every non-zero minute is a number found in his hours answer (digits, or the words one to twelve, noon, midnight, or the same time on a 24 hour clock such as 1730). All good: those hours replace Google's everywhere on the site (hours strip, footer, FAQ, search data). Any miss: the build fails with "his form does not show the number N used in the hours".
- Areas: each area Claude returns must appear in his hours or locations answer, letter for letter apart from capitals and spacing. A miss is left off and flagged.
- After-hours line: shown only if Claude says he takes such calls and his hours answer mentions emergency, after hours, 24/7, nights or weekends without a "no" or "not" before it. Wording set by the script: "Emergency calls taken after hours." This is page 05's "show an emergency line next to the hours".
- Claims: the existing claims check also counts his five answers as shown. A number inside a claim must be in his answers or his listing (D10).
- No review count and no star rating: the existing rules stay, and the client folder check also fails on `aggregateRating`, on "N reviews" and on "4.9 stars" style text. The five star line on review cards stays (page 05).
- Hidden photo data: every picture is rewritten by sharp with no metadata, and the folder check opens every WebP and fails on EXIF or XMP.
- Anything his form and his listing do not give is left out with a comment in the page source and a line in the draft note. Never placeholder copy.

## 7. Pages and forms (R6)

Pages in version 1:

- `/` the home page: the current template, with his form facts.
- `/review/`: the review page, noindex, as today.
- `/SERVICE/`: one page for each service card, for example `/water-heater-repair/`. Title: service, town and state, business name. Heading: "SERVICE in TOWN, ST" (no town on Google: the service alone). Body: the quote form in the hero, Claude's lead and one or two paragraphs for that service, the service's bullets, the three steps, the closing band. The hero shows the service's own real photo when the home page shows it on that card. The footer's service list links to these pages.
- `sitemap.xml`, only when D11 gives a domain: the home page and the service pages. Never a `robots.txt` (LG prompt).

Not on a first draft: chat, his GoHighLevel quote form, his GoHighLevel private feedback form, privacy page, texting terms page.

Forms:

- Quote form and callback form: unchanged from the template. They open the visitor's texting app to his number, and show "Call or text" with the number on a computer. Marker before each: `LUMEN-MARKER quote-form: his GoHighLevel form embed replaces this form once his sub-account exists (05_NEW_CLIENT, Build)`.
- Private feedback form (1 to 3 stars): posts `{ site: SLUG, kind: "feedback", hp: "", ms, rating, reasons, message, name, phone, page }` to `https://lumen-mail.bsalama144.workers.dev/send`. lumen-mail accepts it only from `https://lumen-SLUG.pages.dev`, previews of that project, or the client's domain, and only once the client has a line in its client list (lumen-mail's own code, read 13 Nov). So it cannot work on the draft link, and it works on the live site after one line is added in lumen-mail. Marker: `LUMEN-MARKER feedback-form: posts to lumen-mail as site SLUG. Add his line to lumen-mail, or swap for his GoHighLevel form`.
- No Web3Forms: the client check fails the folder if the word appears in any page or script.
- 4 and 5 stars open his Google review box, as today. Marker: `LUMEN-MARKER review-link: built from his Google place id`.

## 8. The draft (R3)

- Where: `https://d-DRAFTID.lumen-demos-djs.pages.dev/SLUG/`. DRAFTID is 20 random hex characters, new for each draft.
- Unguessable: 80 random bits in the host name. The link goes only into the contact field and Baraa's app alert.
- Noindex: Cloudflare says every preview deployment carries `X-Robots-Tag: noindex`. The draft upload also includes `site-root/_headers`, which sets the same header on every path. The run then loads the draft and fails unless the header is there.
- Public by default: Cloudflare says preview links are public to anyone who has them. Cloudflare Access can lock previews. It is not turned on here.
- The files under `/SLUG/` are the exact files saved to the clients branch. Only the header file sits outside them.

Could not verify: that the alias link carries Cloudflare's own noindex header (so the run adds and checks its own), and whether branch names have a length limit (the name is 22 characters).

## 9. Go-live (R4)

1. The Worker passes contact id, draft link and company name.
2. `client-saved.mjs` reads the slug and draft id from the draft link, and fails unless `clients/SLUG/.contact` is this contact and `clients/SLUG/.draft` is this draft id.
3. `client-verify.mjs` runs every check on the saved folder: the same script the draft run used.
4. `pages-project.mjs` asks Cloudflare for the project `lumen-SLUG`. Missing: it makes it with production branch `main` and writes `clients/SLUG/.project`. There but with no `.project` file: fail (D4).
5. `wrangler pages deploy` uploads the saved `site` folder to branch `main` of `lumen-SLUG`.
6. Prove: the pages.dev address Cloudflare reports for the project loads, names the business, and is not noindex. The review page is noindex.
7. Signal: note and tag site-live. The go-live tag is taken off on success and on failure.

Stays by hand in version 1: attaching his own web address and the www redirect (page 05, "Web address to Cloudflare"), Search Console, the phone tests on the launch checklist, his line in lumen-mail, his sub-account forms, the chat, the two legal pages, the "Site's live" texts.

If the bot's Cloudflare token cannot make a project: the run fails with "The bot's Cloudflare key could not make the Pages project lumen-SLUG (Cloudflare answered CODE). Make the project by hand, or give the key Pages Edit." Cloudflare's pages say Pages Edit covers making projects. It has not been tried with his token.

## 10. The Worker routes (R2)

Both routes: `POST`, JSON body, the only thing read from the request is the contact id (`contact_id`, also accepted as `contactId`, `id`, or `customData.contact_id`). The id must be 6 to 40 letters and digits.

Order of work, same for both:

1. The 20 a minute limit (`env.LIMIT`). Over: answer 429.
2. Id shape. Bad: answer 400. Nothing else happens.
3. Repeat check in the key store: `client:ID` or `golive:ID` present means "repeat within 5 minutes", and `clientday:ID` or `goliveday:ID` at 6 means "6 starts in 24 hours". Either: answer 200 with `ignored`. No GoHighLevel read.
4. Read the contact. GoHighLevel says no such contact: answer 200 with `ignored`. No write.
5. Tag check. `/client`: paying, and form-in or build-client. `/golive`: go-live. Tags are compared in small letters with spaces trimmed. Fails: answer 200 with `ignored`. No write.
6. Write the two limit keys, answer 202, and do the rest in the background.

`/client` in the background: company name and Google Link must be there, else fail. Slug per D12. Send GitHub `build-client` with exactly 10 values: `contact_id`, `slug`, `business_name`, `google_link`, `city`, `state`, `site_phone` (the Site Phone field, empty keeps the Google listing's number), `form` (the five answers), `photos` (up to 20 links), `ghl_forms`. GitHub allows at most 10 top-level values and less than 64KB. An answer longer than 6,000 characters fails.

`/golive` in the background: find a field value in the draft link shape. None: fail with "tag go-live was added but this contact has no Draft Link yet". Send GitHub `client-go-live` with `contact_id`, `draft_link`, `business_name`.

A background failure: clear the 5 minute key so a retry works, add the note "Client site build failed: REASON", take off site-failed, build-client and go-live, add site-failed. Never tag demo-failed.

If this could not work: it can. The one thing the code cannot do is tell GoHighLevel to leave fields out of the contact it returns. See section 12.

## 11. Signals back to GoHighLevel (R7)

All in `scripts/ghl-client.mjs`. It never names the Demo Link field or the tags demo-ready and demo-failed, and a test proves no call it makes carries them.

| Moment | Calls, in order |
|---|---|
| Draft ready | Take off draft-ready, site-failed, build-client, go-live. Write Draft Link. Read the contact back and stop unless a field now holds the link. Add note "Client site draft: LINK" plus the draft note. Add draft-ready |
| Live | Add note "Client site is live: ADDRESS" plus the list of what is still by hand. Take off site-live, go-live, site-failed. Add site-live |
| Failed | Add note "Client site build failed: REASON (run link)". Take off site-failed, build-client, go-live. Add site-failed |

A tag is taken off before it is added so the "tag added" trigger fires on a second draft too.

The draft note tells him what to compare: the hours used and whether they came from his form or Google, the areas, whether the after-hours line shows, the web address used, how many of his photos were sent and used, what is still by hand, and any flags.

## 12. The EIN fields (R8)

The two fields are "Your EIN and the business name exactly as on the EIN letter..." and "Easier: upload a photo of your EIN letter...". Their ids are not written in any code or test.

What the code does:

- The Worker copies values out of the contact only by a fixed list of eight field ids: the five site answers, the photo upload, Google Link, Demo Link. It never loops over all fields, never logs the contact or any field, and sends GitHub only the 9 values in section 10.
- A test gives the Worker a contact with marker text in other fields and proves the marker is in no outgoing call and no log line.
- The GitHub runs never read the contact's fields at all. They only write.

What cannot be promised, and why:

- GoHighLevel's contact read returns every field in one answer. So the EIN text passes through the Worker's memory for the length of one request. It is not copied, logged or sent on. Not checked: a way to ask GoHighLevel for only some fields.
- GoHighLevel's plain Webhook step sends "All standard and custom fields associated with the contact" (vendor page). If that step is used, GoHighLevel itself posts the EIN text to the Worker, where it is dropped. D14 uses the Custom Webhook step so only the contact id leaves GoHighLevel.

## 13. GoHighLevel pieces to build by hand (R9)

These are outside the repo. Build them in the browser, in the Lumen sub-account.

Field:

- Contact custom field, type Single Line text, name exactly `Draft Link`, in the folder that holds Demo Link.

Workflows:

1. "Client Site: Build". Triggers: Contact Tag, tag added, `form-in`. Second trigger: Contact Tag, tag added, `build-client`. Steps: Wait 1 minute. Then Custom Webhook: method POST, URL `https://lumen-demo-hook.bsalama144.workers.dev/client`, header `Content-Type: application/json`, body `{"contact_id":"{{contact.id}}"}`.
2. "Client Site: Go Live". Trigger: Contact Tag, tag added, `go-live`. Step: Custom Webhook: method POST, URL `https://lumen-demo-hook.bsalama144.workers.dev/golive`, header `Content-Type: application/json`, body `{"contact_id":"{{contact.id}}"}`.
3. "Client Site: Draft Ready". Trigger: Contact Tag, tag added, `draft-ready`. Step: Send Internal Notification, type Notification (app), to Baraa. Title: `Draft ready: {{contact.company_name}}`. Message: `Look at it on your phone: {{contact.draft_link}} Happy: add tag go-live. Not happy: fix his answers on the contact, then add tag build-client. What to compare is in the newest note.`
4. "Client Site: Live". Trigger: Contact Tag, tag added, `site-live`. Step: Send Internal Notification, app, to Baraa. Title: `Live: {{contact.company_name}}`. Message: `His site is live. The address and what is still by hand are in the newest note on his contact. Do the launch checklist on 05 before you text him.`
5. "Client Site: Failed". Trigger: Contact Tag, tag added, `site-failed`. Step: Send Internal Notification, app, to Baraa. Title: `Client site failed: {{contact.company_name}}`. Message: `Nothing went live and nothing was sent to him. The reason is in the newest note on his contact. Fix it, then add tag build-client. If it was the go-live that failed, add tag go-live again.`

If the Custom Webhook step is not available (premium steps off): use the plain Webhook step with the same URL and one Custom Data pair, key `contact_id`, value `{{contact.id}}`. Section 12 says what that costs.

If a tag added by "Onboarding Form In" does not start "Client Site: Build" (Not checked): add the same Wait and Custom Webhook steps to the end of "Onboarding Form In" instead.

Pick the two merge values (`company_name`, `draft_link`) from the builder's own picker. Their exact spelling is Not checked.

## 14. Deploying the Worker (R10)

Found: no workflow in the repo deploys the Worker. The live code is wrangler's bundle of `worker/src/index.js`, last changed 30 Oct 2026, and matches the repo line for line (read through the Cloudflare connector, 13 Nov). `setup-secrets.sh` sets its secrets with wrangler from a computer. So it is deployed by hand.

Planned: `.github/workflows/deploy-worker.yml`. On a push to main that touches `worker/`, and by hand. It runs the Worker's tests, then `npx wrangler@4 deploy` in `worker/` with the secrets the repo already has (`CLOUDFLARE_API_TOKEN`, made with "Pages Edit + Workers Scripts Edit" per setup-secrets.sh) and the account id already in build-demo.yml. Then it posts a bad id to `/client` and fails unless the answer is 400, which only the new code gives.

Cloudflare's pages say: deploying a Worker that has bindings needs edit rights on the Worker and no extra rights on the bound store.

If the token lacks the right: the deploy step fails, the job goes red, GitHub emails whoever pushed. The live Worker keeps running the old code, so demos keep building, and `/client` answers 404, so no client build starts. Fix: run `npx wrangler@4 deploy` in `worker/` from his Mac as before, or widen the token. Not checked on a vendor page: that a refused deploy leaves the live Worker as it was.

Not checked on a vendor page: that a deploy leaves the Worker's secrets in place. The live Worker was last deployed on 30 Oct, weeks after its secrets were set, and the repo's own notes record demo builds on 10 and 11 Nov.

## 15. Tests and guards (R1, R11)

Run with `node --test "test/*.test.mjs"` after `npm i --no-save --no-audit --no-fund sharp@0.34.5 playwright@1.49`.

- Demo guard. The test takes `scripts/` and `template/` as they were at commit `c748bd5f43322118a930ac8e61c0dede835df278` (main on 13 Nov) and as they are now, runs the whole demo build on a made-up business both ways with no `CLIENT_MODE` (prep, the Claude step with a stand-in, the checks, the logo, the fill, postprocess), and fails unless every output file and the exact request sent to Claude are byte for byte the same. It also fails if any file on the "must stay as they are" list differs from that commit. This test belongs to this change: the first later change that means to alter demo output moves the pinned commit or retires the test.
- Worker guard. The `/hook` route is tested for today's behaviour: 404 on a wrong secret, 202 and one GitHub call with the eight demo values on a good one, repeat ignored for 30 minutes.
- Logic tests for the form helpers, the client checks, the folder checks, the GoHighLevel signals, the Pages project helper, the saved folder check and the Worker routes.
- The dry run. One test builds the made-up business in client mode from start to finish with no network and no Claude: prep, the Claude step with the stand-in, the client check, the logo, the fill, then `client-verify.mjs` (postprocess, secret scan, the 390px, layout and phone checks on the home page, layout and phone checks on every service page, the client folder check). It proves a client folder is made and passes the existing checks.
- Workflow file tests: the draft workflow never names `--branch main`, `demo-ready`, `ghl.mjs`, the agent action or the picture steps, and the go-live workflow never names Claude.

## 16. Failure sentences

Every stop writes one plain sentence. Examples, with their source:

- Worker: "the contact has no Google Link", "tag go-live was added but this contact has no Draft Link yet", "his hours answer is longer than 6,000 characters".
- Build: "2 of his 12 uploaded photos could not be downloaded (GoHighLevel answered 403)", "his form does not show the number 7 used in the hours (Monday: 7 AM to 6 PM)", "years in business: the number 20 is not in his form or listing".
- Ship: any check's own sentence, "the slug SLUG already holds another client's site; nothing was overwritten", "the draft did not answer with a noindex header".
- Signals: "The draft is up at LINK but GoHighLevel has no contact field named Draft Link. Make the field, then add tag build-client."
- Go-live: "the saved draft is not the one in Draft Link; wait for the new Draft ready alert and add tag go-live again", "A Pages project named lumen-SLUG already exists and this bot did not make it, so nothing was deployed."

## 17. Not in version 1

- Attaching his web address, the www redirect, Search Console.
- Privacy page, texting terms page, and the fuller consent wording that links to them.
- Chat, his GoHighLevel quote form, his GoHighLevel private feedback form, and adding his line to lumen-mail.
- AI pictures and stock photos on client sites.
- Photos he texts instead of uploading. They reach the bot only if they are added to the contact's photo field.
- Things said on a call that the form cannot hold (LG's slideshow).
- A lock on drafts with Cloudflare Access.
- Deleting old draft deployments.
- Finding the Google listing for a contact with no Google Link.

## 18. What was checked today, and what was not

Checked (13 Nov 2026):

- Cloudflare, preview deployments: "By default, these deployment URLs are public." "By default, every preview deployment generated by Cloudflare Pages includes the X-Robots-Tag: noindex HTTP response header." "Branch name aliases are lowercased and non-alphanumeric characters are replaced with a hyphen". https://developers.cloudflare.com/pages/configuration/preview-deployments/
- Cloudflare, wrangler: `wrangler pages deploy [DIRECTORY]` with `--project-name` and `--branch`; `wrangler pages project create`. https://developers.cloudflare.com/workers/wrangler/commands/pages/
- Cloudflare API: `GET /accounts/{account_id}/pages/projects/{project_name}` (Pages Read or Pages Write), `POST /accounts/{account_id}/pages/projects` with `name` and `production_branch` (Pages Write), answer field `result.subdomain`. https://developers.cloudflare.com/api/resources/pages/subresources/projects/methods/get/ and .../methods/create/
- Cloudflare, token for uploads from CI: Account, Cloudflare Pages, Edit. https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/
- Cloudflare, Worker bindings: "You do not need separate permissions on the bound resources to deploy the Worker." https://developers.cloudflare.com/workers/authorization/workers/
- Cloudflare, rate limit binding: `[[ratelimits]]` with `name`, `namespace_id`, `simple` (limit, period 10 or 60), counted per Cloudflare location and approximate. https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- GitHub, repository dispatch: fine-grained token needs "Contents" write, at most 10 top-level values in `client_payload`, less than 64KB, answer 204. https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event
- GoHighLevel, Webhook (Outbound): sends "All standard and custom fields associated with the contact", Custom Data values take custom values, "we cannot send images/files using webhook action". https://help.gohighlevel.com/support/solutions/articles/155000003299-workflow-action-webhook-outbound-
- GoHighLevel, Custom Webhook: custom values in any body shape, headers, 100 free runs. https://help.gohighlevel.com/support/solutions/articles/48001238167-guide-to-custom-webhook-workflow-action
- GoHighLevel API descriptions, through its connector: Update Contact takes `customFields` items with `id` (marked required) and `field_value`; a file upload value is a map of entries with `url` under `https://services.leadconnectorhq.com/documents/download/`; Get Custom Fields is `GET /locations/{locationId}/customFields` and needs the scope `locations/customFields.readonly`.
- Live GoHighLevel settings read (contact custom fields only): the form's field ids, and that no field named Draft Link exists.
- Live Cloudflare reads: the Worker list, the code of lumen-demo-hook and lumen-mail. One plain GET to each Worker address: lumen-demo-hook answered its own 404, lumen-mail answered 405 "use POST".
- Notion pages 05_NEW_CLIENT, 06_SITE_DESIGN, 09_TOOLS, fetched today. Their rules are not labelled on the page as Baraa's dated rulings, so they are cited as "page 05 says".

Not checked:

1. Whether the form's photo links open for the bot, with or without the GoHighLevel key, and the exact shape of the photo field when a real contact is read. The first real form settles it.
2. Whether the bot's Cloudflare token can deploy the Worker and make a Pages project. The vendor pages say its two rights cover both.
3. Whether the GoHighLevel key may list custom fields.
4. Whether a tag added by one workflow starts another workflow, and whether taking a tag off and adding it seconds later fires the trigger again.
5. Whether premium workflow steps are on in his agency, and today's price per run.
6. What either Webhook step does when the Worker answers 429 or an error.
7. The exact merge value spellings in notifications.
8. GoHighLevel API rate limits, Cloudflare free plan limits for Workers and the key store, GitHub Actions minutes and price.
9. That `wrangler pages deploy` still prints an alias line for a branch upload. The demo dry run relies on the same line today.
10. Whether GoHighLevel can return a contact without some fields.
11. The three project docs named in the brief could not be opened here (no Projects tool). The LG prompt wording used above comes from the 11 Nov chat where that prompt was written. The Rehner docs were not read.
12. The research file's vendor claims that were not reopened today: Anthropic's pages on headless runs and the plan token, the GoHighLevel premium price, the file upload field's file types.

## 19. What still needs Baraa

Once, to turn it on: one tap to merge the finished branch into main (a pull request's Merge button). GitHub only starts a workflow file that is on the main branch, so nothing runs before that. The GoHighLevel field and the five workflows can be built for him in his logged-in browser.

For every client, by design: look at the draft, add tag go-live.

For every client, still by hand until later versions: the list in section 9.
