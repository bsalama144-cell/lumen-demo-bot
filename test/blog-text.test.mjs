// Text helpers and constants of the weekly blog job.
import { test } from "node:test";
import assert from "node:assert/strict";
import { words, mainText, runs5, shareOfDraft, hasLongDash, esc, slugOf, wordCount, digitRuns } from "../blog/text.mjs";
import { TAGS, FIELD_NAMES, FIELD_IDS, BARAA_CONTACT, LIMITS, MODEL, PATTERNS, CLAIM_WORDS, DROP_WORDS, WORKER, DATA_BRANCH, FOOTER_LINK, INDEX_HEADING } from "../blog/config.mjs";

const seq = (from, n, p = "w") => Array.from({ length: n }, (_, i) => p + (from + i)).join(" ");

test("words are lower case and keep an apostrophe inside a word", () => {
  assert.deepEqual(words("Don't park it. It's 2 CARS!"), ["don't", "park", "it", "it's", "2", "cars"]);
});

test("mainText keeps what a reader reads inside main and drops forms, menus, footers, scripts and comments", () => {
  const html = `<html><body><header class="site-header"><a href="/">Menu word</a></header>
    <main id="main"><h1>Tom &amp; Jerry</h1><!-- hidden note --><p>First&nbsp;line.</p>
    <form><label>Your name</label></form><blockquote>Great job<footer>Sam</footer></blockquote>
    <script>var secret = 1;</script><style>.x{}</style></main><footer class="site-footer">Foot word</footer></body></html>`;
  assert.equal(mainText(html), "Tom & Jerry First line. Great job");
});

test("mainText falls back to the body when a page has no main", () => {
  assert.equal(mainText("<html><head><title>T</title></head><body><p>Only this.</p></body></html>"), "Only this.");
});

test("shareOfDraft is the share of the draft's own 5-word runs found in the other text", () => {
  const page = seq(1, 300);
  const draft = seq(1000, 300) + " " + page + " " + seq(2000, 300);
  assert.ok(shareOfDraft(draft, page) > 0.3, "a 900-word draft that holds a 300-word page whole");
  assert.equal(shareOfDraft(seq(1, 900), seq(5000, 900)), 0);
  assert.equal(shareOfDraft(seq(1, 900), seq(1, 900)), 1);
  assert.equal(shareOfDraft("only four words here", "only four words here"), 0);
  assert.equal(runs5(seq(1, 7)).size, 3);
});

test("hasLongDash finds an em dash and an en dash and leaves a hyphen alone", () => {
  assert.equal(hasLongDash("a \u2014 b"), true);
  assert.equal(hasLongDash("a \u2013 b"), true);
  assert.equal(hasLongDash("a - b, well-made"), false);
});

test("esc leaves no raw markup character", () => {
  const out = esc(`<script>&"'`);
  assert.equal(out, "&lt;script&gt;&amp;&quot;&#39;");
  assert.equal(esc(null), "");
});

test("slugOf gives a short lower-case address part", () => {
  assert.equal(slugOf("Signs You Need New Tint \u2013 Now!"), "signs-you-need-new-tint-now");
  assert.equal(slugOf("  Caf\u00e9 & Bar  "), "cafe-bar");
  const long = slugOf("how to choose a window tint shop that will do the job right the first time around");
  assert.ok(long.length <= 60 && !long.endsWith("-") && !long.startsWith("-"), long);
});

test("wordCount counts words and digitRuns lists every run of digits", () => {
  assert.equal(wordCount("One two, three. Four-five"), 5);
  assert.deepEqual(digitRuns("Call (707) 555-0134 or see 24/7"), ["707", "555", "0134", "24", "7"]);
});

test("the GoHighLevel field ids and Baraa's own contact are filled in: four different fields and a contact that is none of them", () => {
  const ID = /^[A-Za-z0-9]{6,40}$/;
  assert.deepEqual(Object.keys(FIELD_IDS).sort(), ["facebook", "instagram", "link", "title"]);
  for (const [k, v] of Object.entries(FIELD_IDS)) assert.match(v, ID, `FIELD_IDS.${k}`);
  assert.equal(new Set(Object.values(FIELD_IDS)).size, 4, "each field has its own id");
  assert.match(BARAA_CONTACT, ID);
  assert.ok(!Object.values(FIELD_IDS).includes(BARAA_CONTACT), "the contact id is not a field id");
});

test("the constants hold the design's exact values", () => {
  assert.deepEqual(TAGS, { weekly: "blog-weekly", posted: "blog-posted", failed: "blog-failed" });
  assert.deepEqual(FIELD_NAMES, { title: "Blog Post Title", link: "Blog Post Link", facebook: "Blog Caption Facebook", instagram: "Blog Caption Instagram" });
  assert.deepEqual(LIMITS, { minWords: 900, maxWords: 1400, minSections: 5, maxSections: 7, faq: 4, sameness: 0.2, perClient: 8, perRun: 40 });
  assert.equal(MODEL, "claude-fable-5-2");
  assert.equal(WORKER, "lumen-blog");
  assert.equal(DATA_BRANCH, "blog-data");
  assert.equal(FOOTER_LINK, '<li><a href="/blog/">Guides</a></li>');
  assert.equal(INDEX_HEADING, "Guides & Resources");
  assert.deepEqual(PATTERNS.map((p) => p.id), ["signs", "choose", "near-me", "mistakes", "a-or-b", "how-often", "risks", "best-time", "prepare"]);
  for (const w of ["licensed", "insured", "certified", "warranty", "guarantee", "free estimate", "years", "award", "rated", "stars", "reviews", "best", "number one"]) assert.ok(CLAIM_WORDS.some((c) => c.word === w), w);
  for (const w of ["law", "legal", "illegal", "ticket", "permit", "price", "cost", "cheap", "how much", "how long", "quote"]) assert.ok(DROP_WORDS.includes(w), w);
});

test("no source string in blog/ holds a long dash", async () => {
  const fs = await import("node:fs");
  for (const f of fs.readdirSync(new URL("../blog/", import.meta.url))) {
    const s = fs.readFileSync(new URL("../blog/" + f, import.meta.url), "utf8");
    assert.equal(/[\u2013\u2014]/.test(s), false, f);
  }
});
