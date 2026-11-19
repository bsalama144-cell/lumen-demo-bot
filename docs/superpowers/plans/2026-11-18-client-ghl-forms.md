# His GoHighLevel forms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A client with a Quote Form ID or Feedback Form ID on his Lumen contact gets his own GoHighLevel form on his site, loaded after the page has shown.

**Architecture:** The Worker reads the two fields and sends them under one dispatch key. `client-form.mjs` checks them into `form.json`, `fill.mjs` swaps the forms and adds a loader and styles to the site's own files, and `client-checks.mjs` holds the finished folder to it.

**Tech Stack:** Node 22 ES modules, `node:test`, Playwright with Chrome, Cloudflare Workers.

**Spec:** `docs/superpowers/specs/2026-11-18-client-ghl-forms-design.md`

## Global Constraints

- Demos do not change: `test/demo-guard.test.mjs` stays green and untouched, and nothing on its frozen list is edited.
- Never submit a GoHighLevel form. Tests answer for GoHighLevel with stand-ins and fail on any request that is not a GET.
- Every client difference sits behind `CLIENT` in `fill.mjs` and `postprocess.mjs`.
- A client with neither field gets exactly today's `app.js`, `styles.css` and pages.
- Nothing from a contact is logged or placed under `env:` in a workflow.
- No long dashes in any file. Commits are lowercase imperative.

## Review Focus

1. A pasted link or embed code in a field: the build stops with one plain sentence (Task 1).
2. Only one of the two fields set: that form swaps, the other stays, and a page with no frame loads no script (Task 2).
3. A star tapped before the page has finished loading: the private form waits for the page (Task 4).
4. A customer who changes from 2 stars to 3, then to 5: the form reloads with the new count, and 5 stars still goes to Google (Task 4).
5. A draft saved before this change, at the go-live recheck: no `forms` in `site.json`, and it passes (Task 3).

---

### Task 1: The ids travel from his contact to `form.json`

**Files:**
- Modify: `scripts/client-config.mjs`, `worker/src/client.js`, `scripts/client-form.mjs`, `.github/workflows/build-client.yml` (comments only)
- Test: `test/worker.test.mjs`, `test/client-site.test.mjs`

**Interfaces:**
- Produces in `client-config.mjs`: `QUOTE_FORM_FIELD = "O8k8kj4n3i0oUfLTp2bU"`, `FEEDBACK_FORM_FIELD = "cduRlDiQqFD6GTRLdpAO"`, `GHL_FORM_ID = /^[A-Za-z0-9]{20}$/`, `GHL_FORM_URL = "https://api.leadconnectorhq.com/widget/form/"`, `GHL_EMBED_URL = "https://link.msgsndr.com/js/form_embed.js"`.
- Produces in `client-form.mjs`: `formIds(raw) -> { quote: string, feedback: string }`, which throws on a bad id. `cleanForm` sets `ghl_forms` only when an id is set.
- Dispatch: `client_payload.ghl_forms = { quote, feedback }`.

- [ ] **Step 1: Write the failing tests**

`test/worker.test.mjs`: the constants match the config, the payload keys are the nine of today plus `ghl_forms` and number at most 10, both ids arrive trimmed, and empty fields send empty strings.

`test/client-site.test.mjs`: `formIds({ quote: QUOTE, feedback: "" })` keeps the id; `cleanForm(FORM)` has no `ghl_forms` key; `cleanForm` of an already clean form gives the same form; a value of `https://api.leadconnectorhq.com/widget/form/abc` throws `the Quote Form ID on his contact is not a GoHighLevel form id (20 letters and digits)`; the same for Feedback Form ID; `client-form.mjs write` takes `client_payload.ghl_forms` from the event file and, on a hand run, `ghl_forms` inside `form_json`.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test/worker.test.mjs test/client-site.test.mjs`
Expected: FAIL on the missing exports.

- [ ] **Step 3: Implement**

Add the constants. In `siteFields`, read both fields with `text(valueById(...)).slice(0, 200)` into `ghl_forms`, and send it in `startClient`. In `client-form.mjs`, add `formIds`, call it in `cleanForm`, and in the CLI pass `event.client_payload.ghl_forms` for a Worker run. Reword `BY_HAND` to begin `Still by hand: his GoHighLevel quote form if his contact had no Quote Form ID,`.

- [ ] **Step 4: Run them and see them pass**

Run: `node --test test/worker.test.mjs test/client-site.test.mjs test/client-form.test.mjs test/ghl-client.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/client-config.mjs worker/src/client.js scripts/client-form.mjs .github/workflows/build-client.yml test/worker.test.mjs test/client-site.test.mjs
git commit -m "read his two form ids from his contact and carry them into the build"
```

### Task 2: The frames, the loader and the styles

**Files:**
- Modify: `scripts/fill.mjs`, `scripts/postprocess.mjs`, `scripts/client-check.mjs`
- Test: `test/client-pages.test.mjs`

**Interfaces:**
- Consumes: `formIds`, `GHL_FORM_URL`, `GHL_EMBED_URL` from Task 1.
- Produces: `site.json` gains `forms: { quote, feedback }` only when an id is set. Each frame sits in `<div class="ghl-form">` with no `src`. `draftNote(info)` reads `info.forms`.

- [ ] **Step 1: Write the failing tests**

Fixture ids: `QUOTE = "QuoteFormFixture0001"`, `FEEDBACK = "FeedbackFixture00002"`. Builds: `both`, `quoteOnly`, `feedbackOnly`, and `plain` (neither).

- `both`: the home page has 2 frames and each service page 1, each with `id="inline-QuoteFormFixture0001"` and `data-form-id="QuoteFormFixture0001"` and no `src`. No page has `data-kind="quote"`, a consent box or a `quote-form` marker. The heading and `Prefer to talk? Call` stay on every quote form.
- `both`: the review page has one frame with the feedback id inside `data-panel="bad"`, keeps its five stars and its Google link, and has no `data-kind="feedback"`. The home page's star section keeps `data-kind="feedback"`.
- `both`: `scripts/app.js` holds `form_embed.js` once, `styles/styles.css` holds `.ghl-form`, and no HTML file holds `form_embed.js`, `msgsndr.com` or `leadconnectorhq.com/widget`.
- `quoteOnly` and `feedbackOnly`: only that form swaps.
- `plain`: `app.js` and `styles.css` hold no `ghl-form` or `form_embed`, `site.json` has no `forms`, and `styles.css` equals `template/styles.css`.
- The note says which form each place has.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test --test-name-pattern="his form" test/client-pages.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement**

In `fill.mjs`: `QUOTE_ID` and `FEEDBACK_ID` from `formIds(form.ghl_forms)` (a throw goes to `fail`). `ghlBox(id, name, height)` holds GoHighLevel's embed attributes as on LG's site, with `data-height` 1001 for `Quote request` and 737 for `Private feedback (1 to 3 stars)`. `quoteForm` returns the box and the call line when `QUOTE_ID` is set. `funnel(h, feedbackId)` takes the id on the review page only. Append the loader to `js` and the styles to `styles.css` when an id is set.

The loader: frames in `.ghl-form iframe[data-form-id]`; do nothing with no frames or on `127.0.0.1` or `localhost`. Start two animation frames after the load event, or after 6 seconds. At start, give every frame outside `.rate__panel` its address, then add the script once. A frame in `.rate__panel` gets `address + "?stars=" + n` when a star under 4 is picked, and waits for the start if the page is still loading.

The styles are LG's block from `lumen-lgdepotappliances/build/client.cjs`, the `.ghl-form` rules with their measured heights.

In `postprocess.mjs`, allow the two hosts in client mode. In `draftNote`, add one line per form.

- [ ] **Step 4: Run them and see them pass**

Run: `node --test test/client-pages.test.mjs test/client-site.test.mjs test/client-check.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/fill.mjs scripts/postprocess.mjs scripts/client-check.mjs test/client-pages.test.mjs
git commit -m "put his gohighlevel forms on the site and load them after the page"
```

### Task 3: The build fails when his forms are wrong

**Files:**
- Modify: `scripts/client-checks.mjs`
- Test: `test/client-pages.test.mjs`

**Interfaces:**
- Consumes: `site.forms` from Task 2.

- [ ] **Step 1: Write the failing tests**

On a `both` build, each edit fails with its own message: a quote frame gone from a service page (`does not carry his quote form`); a site quote form left on a page (`still has the site's own quote form`); the feedback frame gone from the review page (`does not carry his 1 to 3 star form`); `form_embed.js` in a page's HTML; a form address in a page's HTML; a frame with an `src`; a frame with another id (`is not one of his`); the loader gone from `app.js`. A `plain` build with a frame added fails. A saved folder with no `forms` in `site.json` and no frames passes. Clean builds pass.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test --test-name-pattern="his form" test/client-pages.test.mjs`
Expected: FAIL on the new messages.

- [ ] **Step 3: Implement the checks in `siteProblems`**

- [ ] **Step 4: Run them and see them pass**

Run: `node --test test/client-pages.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/client-checks.mjs test/client-pages.test.mjs
git commit -m "fail client builds whose gohighlevel forms are missing or load too early"
```

### Task 4: Proof in Chrome, and points 1 to 8 for both clients

**Files:**
- Test: `test/client-site.test.mjs`, `test/client-pages.test.mjs`

**Interfaces:**
- Consumes: the built folders from Task 2.

- [ ] **Step 1: Write the tests**

Serve the built folder from a made-up https address through Playwright routes, answer the two GoHighLevel hosts with stand-ins, and record every request to them. Fail on any request that is not a GET.

- No request to GoHighLevel before the load event, with a picture held back to make the load late.
- After load, each quote frame has its address and the script was requested once.
- The private form has no address until a star is picked; 2 stars gives `?stars=2`, then 3 gives `?stars=3`; 5 stars leaves it alone and the Google link stays.
- A star picked before the load event waits for it.
- The `.ghl-form` height is the same before and after the address arrives, at 390 and 1280 wide.
- Served on `127.0.0.1`, no frame gets an address and nothing is requested.

For `both` and `plain`: JSON-LD parses on every service page, the head tags are there, no keywords tag, every sitemap entry has `lastmod`, only the expected pages exist, and noindex is on the review and 404 pages only. `client-verify.mjs` passes for both in Chrome.

- [ ] **Step 2: Run the whole suite**

Run: `node --test "test/*.test.mjs"`
Expected: PASS, with `test/demo-guard.test.mjs` untouched and green.

- [ ] **Step 3: Commit**

```bash
git add test/client-site.test.mjs test/client-pages.test.mjs
git commit -m "prove in chrome that his forms load after the page and never submit"
```
