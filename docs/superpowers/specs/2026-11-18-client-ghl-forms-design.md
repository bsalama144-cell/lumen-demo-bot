# His GoHighLevel forms on client sites

Design, 18 Nov 2026. Branch `client-ghl-forms`. The plan that builds it is `docs/superpowers/plans/2026-11-18-client-ghl-forms.md`.

## 1. What this is and why

Baraa asked for nine things on the client build. Eight were merged the same day in PR #28 (f7277fc). The ninth is new: a client with a GoHighLevel account gets his own quote form and his own 1 to 3 star form on his site, in place of the site's own forms, so every request reaches his account without hand work after the build.

Today a client's quote form opens the visitor's texting app, and swapping in his GoHighLevel form is a step Baraa does by hand on every site. LG Depot's site (`Lumen Clients/lumen-lgdepotappliances`) was done that way and is the working reference for this design: its forms were tested from the live site on 17 Nov and its load timing was measured on 18 Nov.

## 2. Where the nine points stand

| Point | State | Pinned by |
|---|---|---|
| 1. Service page content | On main, PR #28 | `test/client-site.test.mjs`: the four fields, the prompt rules, a bad line dropped alone, numbers, review rules |
| 2. The page shows the blocks | On main, PR #28 | `test/client-pages.test.mjs`: page points, reviews and questions, neighbour links, hero alt |
| 3. JSON-LD | On main, PR #28 | `test/client-pages.test.mjs`: home page, service page, no web address |
| 4. Head tags | On main, PR #28 | `test/client-pages.test.mjs`: head tags, no keywords tag |
| 5. sitemap lastmod | On main, PR #28 | `test/client-pages.test.mjs`: every entry carries the build date |
| 6. Build failures and the look-alike note | On main, PR #28 | `test/client-pages.test.mjs`: each failure, the score, the note line |
| 7. No area pages | On main, PR #28 | `test/client-site.test.mjs`: the pages the bot makes |
| 8. noindex on two pages only | On main, PR #28 | `test/client-site.test.mjs`: the rule both ways |
| 9. His GoHighLevel forms | **This design** | New tests, section 9 |

Points 1 to 8 are not rebuilt here. The new tests run them again for a client with both form fields and a client with neither, so the forms cannot quietly break them.

## 3. Goals

These are Baraa's words from the request of 18 Nov 2026.

1. **The fields.** The build reads two fields on his Lumen contact, the way it reads Google Link and Draft Link: Quote Form ID (field id `O8k8kj4n3i0oUfLTp2bU`, key `contact.quote_form_id`) and Feedback Form ID (field id `cduRlDiQqFD6GTRLdpAO`, key `contact.feedback_form_id`).
2. **Quote Form ID set.** Every quote form on the site becomes his form: an iframe of `https://api.leadconnectorhq.com/widget/form/<ID>` with id `inline-<ID>` and data-form-id `<ID>`, plus `https://link.msgsndr.com/js/form_embed.js` once per page. The heading, the call line and everything else around it stay. His form carries its own consent boxes and privacy and texting terms links, so the site form's own come out with it.
3. **Feedback Form ID set.** The 1 to 3 star form on the review page and in the home page's star section becomes his form, the same way (the home page added by Baraa on 18 Nov, at his go on the pull request). The stars and the 4 and 5 star path to his Google review link stay as they are.
4. **A field that is empty.** That form stays the way the build makes it today.
5. **Load after the page shows** (06_SITE_DESIGN). The iframe gets its address and the script loads only once the page has finished loading, so a form never holds up the first picture. Room is kept for each form at its full height, so nothing jumps when it appears.
6. **Never submit a GoHighLevel form**, not even in a test: each one texts the client and saves a contact in his account.
7. **`client-checks.mjs` fails a build** when a field is set and its form is not on the page, or when `form_embed.js` or a GoHighLevel form address is in the page's HTML before it loads.

## 4. Non-goals and anti-goals

- Demos do not change. `test/demo-guard.test.mjs` stays green and untouched, and every file on its frozen list stays byte for byte, the template included.
- Nothing here submits a form, in a test or by hand. Tests answer for GoHighLevel with stand-ins and fail on any request that is not a GET.
- Nothing here deploys. Merging waits for Baraa's go. Merging does redeploy the `lumen-demo-hook` Worker by itself (section 5, F2).
- Not in scope: the sites already built by hand, and the site icon 06_SITE_DESIGN also asks for.

## 5. What the code forced

Each of these came from reading the code. Without them the goals cannot hold.

- **F1. GitHub takes 10 top-level keys in a dispatch.** The Worker already sends 9 (`contact_id`, `slug`, `business_name`, `google_link`, `city`, `state`, `phone`, `form`, `photos`). Two more keys would make GitHub refuse every client build, so both ids travel under one key, `ghl_forms: { quote, feedback }`.
- **F2. The Worker has to change, and merging deploys it.** Google Link is read by the Worker from the contact, so these two fields are too. `deploy-worker.yml` deploys `lumen-demo-hook` on any push to main that touches `worker/`. That Worker also serves the demo hook, and its tests run before the deploy.
- **F3. The address cannot be in the page at all.** Goal 7 fails a page with a form address in its HTML, so LG's way of keeping the address in `data-src` will not do. The page holds only the form's id, and `scripts/app.js` builds the address when it is time to load.
- **F4. The script sizes only frames that have an address when it starts**, and looks again when a frame reports it has loaded. So the frames get their addresses first and `form_embed.js` is added after them.
- **F5. The load event is too early on its own.** LG's measurements of 18 Nov: starting at the load event left the largest paint at 11.8 to 12.3 seconds, because that event can come before the first paint. Starting two animation frames after it brought the live page to 3.1 seconds. The bot copies that timing.
- **F6. The home page has two quote forms and one form id.** Both frames carry `inline-<ID>`. `form_embed.js` gives the second its own id before it sizes it, as on LG's live home page.
- **F7. His alert needs the star count.** The snapshot's private form has a hidden field filled from `?stars=N`, so his alert says how many stars. That form therefore gets its address when a customer picks 1 to 3 stars, never earlier, as on LG's site.
- **F8. `postprocess.mjs` refuses unknown hosts in scripts.** In client mode it now allows `api.leadconnectorhq.com` and `link.msgsndr.com`. Demos keep today's list.
- **F9. The build's browser checks must not open his real form.** They load every page at up to nine widths, and they are on the demo guard's frozen list, so they cannot be told to skip it. The loader stays off on `127.0.0.1` and `localhost`, and the checks measure the room held for the form.
- **F10. The template is frozen.** The form styles and the loader are added to the site's own copies of `styles.css` and `app.js`, only when a field is set. A client with neither field gets exactly today's files.
- **F11. A form's height follows the width of its own box, not the screen's.** LG's site sets the room by screen width. Opened read-only on 18 Nov at 37 screen widths, LG's real forms came out 20 to 60px taller than that room at 320 wide and between 480 and 820 wide, so the page would jump there. The room is set by the width of the form's own box instead (a container query), from those measurements. A box cannot size itself from its own width, so the frame sits in a second box, `ghl-form__room`, that holds the height while GoHighLevel's script hides the frame to measure it.

## 6. Approaches

**Reading the ids.**

| Approach | What it costs | Verdict |
|---|---|---|
| The Worker reads them with Google Link and passes them in the dispatch | One nested key, and the Worker redeploys on merge | **Picked**: the same road as Google Link |
| The build job asks GoHighLevel for the contact | A GoHighLevel key beside the step that runs the model | Rejected |
| Two new top-level keys | GitHub refuses the dispatch (F1) | Rejected |

**Keeping the address out of the page.**

| Approach | What it costs | Verdict |
|---|---|---|
| The frame holds only the id, and the loader builds the address | A few lines in the loader | **Picked**: the page holds no address at all |
| The address in `data-src`, as on LG's site | Fails goal 7 as written | Rejected |

**Keeping room for the form.**

| Approach | What it costs | Verdict |
|---|---|---|
| The real heights of LG's forms, by the width of the form's own box | Off for a form whose fields were changed (C5) | **Picked**: every new sub-account is made from LG's snapshot, so its forms are LG's |
| LG's own room, set by screen width | The page jumps at 320 wide and between 480 and 820 wide (F11) | Rejected |
| Measuring his real form in Chrome on each build | Opens his real form from CI on every build, and a GoHighLevel outage stops the build | Rejected |
| A height field on his contact | A third field to fill by hand, for a number nobody has | Rejected |

## 7. Calls made in this design

Baraa did not rule on these. Each can be overruled.

- **C1. A bad id stops the build.** A value that is not 20 letters and digits (a pasted link, say) fails the build with one plain sentence on his contact. Falling back to the site's form would ship a client without his form and nobody would know.
- **C2. Settled by Baraa, 18 Nov.** The home page's star section carries his form too, under the same rules as the review page. With his id set, his line in lumen-mail is no longer needed, and the by-hand list says so.
- **C3. A 6 second backstop.** If the load event is held up, the forms start anyway after 6 seconds, as on LG's site, so one slow picture cannot leave a customer with no form.
- **C4. The embed attributes are GoHighLevel's own**, copied from LG's working embed: layout, trigger, activation, name, height and cookie consent.
- **C5. The room held fits the snapshot's forms.** It was measured on LG's real forms on 18 Nov. A client whose form has different fields gets a small jump or a little white space under it. The draft note reminds Baraa to look.
- **C6. A form that is not his fails the build.** A frame whose id is neither of the two on his contact is a problem, because his leads would go to someone else's account.
- **C7. The note says what happened.** The draft note gains one line for each form, and the by-hand list no longer claims the quote form is by hand when his id was set.

## 8. How the pieces change

| File | Change |
|---|---|
| `scripts/client-config.mjs` | The two field ids, the two addresses, the id shape, the reworded by-hand list |
| `worker/src/client.js` | Reads the two fields and sends `ghl_forms` |
| `scripts/client-form.mjs` | Checks the ids and keeps them in `form.json` |
| `scripts/client-check.mjs` | The two lines in the draft note |
| `scripts/fill.mjs` | The frames, the loader and the styles, behind `CLIENT` and only when an id is set. `site.json` records the ids |
| `scripts/postprocess.mjs` | The two hosts, in client mode only |
| `scripts/client-checks.mjs` | The new failures |
| `.github/workflows/build-client.yml` | The comment and the hand-run input's description |
| `test/client-pages.test.mjs`, `test/client-site.test.mjs`, `test/worker.test.mjs` | Section 9 |

The id reaches the page like this: contact field, Worker, dispatch `ghl_forms`, `client-form.mjs` into `form.json`, `fill.mjs`, `site.json`. The go-live run reads `site.json`, so the recheck knows which forms the saved folder must carry.

## 9. Tests

Written first. Two clients run through them: one with both fields and one with neither. No test submits a form or reaches GoHighLevel.

1. The two ids are read from the contact, sent under one key, and the dispatch stays within 10 keys.
2. A good id is kept, an empty one leaves the form alone, and a bad one stops the build with its sentence.
3. Both fields: every quote form is his frame with the right id, the call line and heading stay, the consent box goes, and no site quote form is left. The review page and the home page's star section carry his private form, and the stars and the Google link stay.
4. Neither field: the pages, `app.js` and `styles.css` are the same as today's build.
5. Points 1 to 8 hold for both clients.
6. Each new failure fires on a broken page, and a clean build passes.
7. In Chrome, with GoHighLevel answered by stand-ins: nothing is requested from GoHighLevel before the load event, each frame gets its address after it, the script loads once, 1 to 3 stars load the private form with the count, 4 and 5 stars do not, the room held is the measured height at each screen width and does not change when the form appears, and on `127.0.0.1` no form loads at all.
8. The full dry run (`client-verify.mjs` in Chrome) passes for both clients, and the demo guard stays green.
