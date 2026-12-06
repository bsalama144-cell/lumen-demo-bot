// The script checks every post must pass before it can be published (design 7.6), and the shape the writer must return.
import { test } from "node:test";
import assert from "node:assert/strict";
import { POST_SCHEMA, EDIT_SCHEMA, RULES, writerPrompt, editPrompt } from "../blog/schema.mjs";
import { postProblems, postText, allText, topScores, ownVoice, unbacked } from "../blog/checks.mjs";
import { wordCount } from "../blog/text.mjs";
import { fill, goodPost, goodCtx } from "./blog-fixtures.mjs";

const problems = (postOver, ctxOver) => postProblems(goodPost(postOver), goodCtx(ctxOver));
const has = (list, re) => assert.ok(list.some((p) => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(list)}`);
const withSection = (text) => { const p = goodPost(); p.sections[1].paragraphs[0] += " " + text; return p; };

test("a post that follows every rule has no problems", () => {
  const post = goodPost();
  assert.ok(wordCount(postText(post)) >= 900 && wordCount(postText(post)) <= 1400, String(wordCount(postText(post))));
  assert.deepEqual(postProblems(post, goodCtx()), []);
});

test("the search must be one that was offered and not used before on this site", () => {
  has(problems({ keyword: "something the model made up" }), /not one of the searches/);
  has(problems({}, { used: ["How to tell if window tint is failing"] }), /already used/);
});

test("the service address must be a page of the site, and a service page when the site has them", () => {
  has(problems({ service_url: "/boat-tinting/" }), /not a page of the site/);
  has(problems({ service_url: "/privacy/" }), /not a service page/);
  assert.deepEqual(problems({ service_url: "/" }, { pages: goodCtx().pages.map((p) => ({ ...p, types: [] })) }), []);
});

test("the slug is clean, new and not a reserved name", () => {
  has(problems({ slug: "Signs_Your Tint" }), /slug/);
  has(problems({}, { earlierPosts: [{ slug: "signs-your-window-tint-is-failing", title: "Old", text: fill(9, 50) }] }), /slug .* already/);
  has(problems({ slug: "feed" }), /slug/);
});

test("length, section count and question count are held", () => {
  const short = goodPost(); short.sections.forEach((s) => { s.paragraphs = [fill(1234, 60)]; });
  has(postProblems(short, goodCtx()), /words/);
  const long = goodPost(); long.sections.forEach((s, i) => { s.paragraphs.push(fill(5000 + i, 120)); });
  has(postProblems(long, goodCtx()), /words/);
  const four = goodPost(); four.sections.pop(); four.sections[0].paragraphs.push(fill(77, 200));
  has(postProblems(four, goodCtx()), /sections/);
  const five = goodPost(); five.faq.push({ q: "One more?", a: fill(78, 20) });
  has(postProblems(five, goodCtx()), /questions/);
});

test("a price is stopped twice over: the currency sign and the digits", () => {
  const list = postProblems(withSection("It runs about $200 for a sedan."), goodCtx());
  has(list, /currency sign/);
  has(list, /number 200/);
});

test("a number is allowed only in the website's own words", () => {
  has(postProblems(withSection("Wait 3 days before you roll the windows down."), goodCtx()), /number 3/);
  assert.deepEqual(postProblems(withSection("We answer 24 hours a day."), goodCtx()), []);
  has(postProblems(withSection("The job takes 24 minutes."), goodCtx()), /number 24/);
  has(postProblems(withSection("We are open 24/7."), goodCtx()), /number 24\/7/);
  has(problems({ slug: "signs-your-tint-is-failing-2026" }), /slug holds the number 2026/);
});

test("a mistakes title must carry a count equal to the number of sections", () => {
  has(problems({ pattern: "mistakes", h1: "7 window tint mistakes to avoid", title: "7 Window Tint Mistakes to Avoid" }), /count/);
  const five = { pattern: "mistakes", h1: "5 window tint mistakes to avoid", title: "5 Window Tint Mistakes to Avoid", slug: "5-window-tint-mistakes-to-avoid" };
  assert.deepEqual(problems(five), []);
  assert.deepEqual(problems({ ...five, h1: "Five window tint mistakes to avoid", title: "Five Window Tint Mistakes to Avoid", slug: "five-window-tint-mistakes" }), []);
  has(problems({ pattern: "mistakes" }), /count/);
});

test("a claim word is stopped unless the site itself uses it", () => {
  has(postProblems(withSection("Always pick a licensed installer."), goodCtx()), /licensed/);
  assert.deepEqual(postProblems(withSection("Always pick a licensed installer."), goodCtx({ siteText: "Tint Pros is licensed. " + fill(1, 50) })), []);
  has(postProblems(withSection("This is the best film."), goodCtx()), /best/);
  assert.deepEqual(postProblems(withSection("Spring is the best time to book."), goodCtx()), []);
  has(problems({ caption_facebook: "Our work comes with a warranty. Read more." }), /warranty/);
});

test("a long dash anywhere in the post is stopped", () => {
  const post = goodPost(); post.faq[2].a += " It works \u2014 mostly.";
  has(postProblems(post, goodCtx()), /long dash/);
  has(problems({ title: "Signs Your Tint Is Failing \u2013 A Guide" }), /long dash/);
});

test("law words and phone numbers are stopped", () => {
  has(postProblems(withSection("Dark film may be illegal where you live."), goodCtx()), /law/);
  has(postProblems(withSection("Call us at (707) 555-0134 today."), goodCtx()), /phone number/);
});

test("a draft that copies a page of the site, an earlier post or another client's post is stopped, and the text is named", () => {
  const copied = goodCtx().pages[1].text;
  has(postProblems(withSection(copied), goodCtx()), /reads like .*\/car-tinting\//);
  const other = fill(4242, 320);
  const p = goodPost(); p.sections[2].paragraphs = [other];
  has(postProblems(p, goodCtx({ otherPosts: [{ domain: "smctowing.com", slug: "old-post", text: other }] })), /reads like .*smctowing\.com/);
  has(postProblems(p, goodCtx({ earlierPosts: [{ slug: "older-post", title: "Older", text: other }] })), /reads like .*older-post/);
});

test("title, description and lead keep their sizes", () => {
  has(problems({ title: "Signs Your Window Tint Is Failing And What You Should Do About It" }), /title/);
  has(problems({ description: fill(5, 40) }), /description/);
  has(problems({ lead: "One. Two. Three." }), /lead/);
});

test("captions: no link in the Facebook one, the site and three to five hashtags in the Instagram one", () => {
  has(problems({ caption_facebook: "New post. Read it at https://tintprosukiah.com/blog/x/" }), /Facebook/);
  has(problems({ caption_instagram: "Is your tint done? #WindowTint #Ukiah #CarTint" }), /Instagram/);
  has(problems({ caption_instagram: "Read it at tintprosukiah.com #WindowTint" }), /Instagram/);
});

test("a near me title names the client's own city", () => {
  has(problems({ pattern: "near-me", keyword: "window tinting near me", h1: "Window tinting near me: how to pick a shop", title: "Window Tinting Near Me" }), /city/);
  assert.deepEqual(problems({ pattern: "near-me", keyword: "window tinting near me", h1: "Window tinting near me in Ukiah: how to pick a shop", title: "Window Tinting Near Me in Ukiah" }), []);
});

test("topScores lists the three texts the draft is closest to, highest first", () => {
  const a = fill(9001, 200), b = fill(9002, 100);
  const p = goodPost(); p.sections[0].paragraphs = [a, b];
  const scores = topScores(p, goodCtx({ earlierPosts: [{ slug: "aaa", title: "A", text: a }], otherPosts: [{ domain: "x.com", slug: "bbb", text: b }] }));
  assert.equal(scores.length, 3);
  assert.match(scores[0].against, /aaa/);
  assert.match(scores[1].against, /x\.com/);
  assert.ok(scores[0].score > scores[1].score && scores[1].score > scores[2].score - 1e-9);
});

test("allText holds every string a person will read, the captions and title included", () => {
  const t = allText(goodPost());
  for (const s of ["Signs Your Window Tint Is Failing", "tintprosukiah.com", "What to do next", "See how Tint Pros handles"]) assert.ok(t.includes(s), s);
});

test("the schema asks for every field and nothing else", () => {
  assert.equal(POST_SCHEMA.additionalProperties, false);
  assert.deepEqual([...POST_SCHEMA.required].sort(), Object.keys(goodPost()).sort());
  assert.equal(POST_SCHEMA.properties.sections.minItems, 5);
  assert.equal(POST_SCHEMA.properties.sections.maxItems, 7);
  assert.equal(POST_SCHEMA.properties.faq.minItems, 4);
  assert.equal(POST_SCHEMA.properties.faq.maxItems, 4);
  assert.deepEqual(POST_SCHEMA.properties.pattern.enum, ["signs", "choose", "near-me", "mistakes", "a-or-b", "how-often", "risks", "best-time", "prepare"]);
  assert.deepEqual(EDIT_SCHEMA.properties.verdict.enum, ["pass", "fail"]);
  assert.deepEqual([...EDIT_SCHEMA.required].sort(), ["backing", "problems", "verdict"]);
  assert.deepEqual([...EDIT_SCHEMA.properties.backing.items.required].sort(), ["sentence", "website"]);
  assert.equal(EDIT_SCHEMA.properties.backing.items.additionalProperties, false);
});

test("the writer's request carries the site, the searches, the service pages, earlier titles, the rules and any problems", () => {
  const ctx = goodCtx({ earlierPosts: [{ slug: "old", title: "An older guide", lead: "Old lead.", text: "x" }] });
  const out = writerPrompt({ ctx, siteName: "Tint Pros", candidates: ctx.pool, problems: ["The post holds the number 3."] });
  for (const s of ["Tint Pros", "tintprosukiah.com", "Ukiah", "how to tell if window tint is failing", "window tinting near me", "/car-tinting/", "An older guide", "The post holds the number 3.", RULES]) assert.ok(out.includes(s), s.slice(0, 40));
  assert.ok(!out.includes("/privacy/ :"), "only service pages are offered when the site has them");
  assert.equal(/[\u2013\u2014]/.test(out), false);
  assert.ok(!writerPrompt({ ctx, siteName: "Tint Pros", candidates: ctx.pool }).includes("PROBLEMS"), "no problems block on a first try");
});

test("the editor's request carries the draft, the site, earlier titles and leads, and the same rules", () => {
  const ctx = goodCtx({ earlierPosts: [{ slug: "old", title: "An older guide", lead: "Old lead.", text: "x" }] });
  const out = editPrompt({ ctx, siteName: "Tint Pros", post: goodPost() });
  for (const s of ["Signs your window tint is failing", "An older guide", "Old lead.", RULES, "pass", "fail"]) assert.ok(out.includes(s), s.slice(0, 40));
});

// ---------- the business's own voice ----------

const VOICE = () => goodPost({
  title: "Signs Your Window Tint Is Failing",
  service_line: "See how Tint Pros handles car window tinting",
  sections: [
    { h2: "What we look at first", paragraphs: ["The film is done. We check each window before the car leaves. Your call."], list: ["Bring it to us.", "Just use your eyes for the first hours."] },
    { h2: "Sign two", paragraphs: ["A purple cast means the dye has gone. That is all."], list: [] },
  ],
  closing: { h2: "What to do next", paragraphs: ["Come by TINT PROS in Ukiah! We check each window before the car leaves."] },
  faq: [{ q: "Is our car safe to wash?", a: "Yes. Wash it." }, { q: "Can I focus on one window?", a: "Yes, ours is a small shop, and we're happy to." }],
  caption_facebook: "Not sure if your tint is on its way out? We wrote up the signs to look for.",
  caption_instagram: "Is your tint done? Read the signs at tintprosukiah.com #WindowTint #Ukiah #CarTint",
});

test("ownVoice lists each sentence where the business says we, us or our, or names itself: once each, in page order", () => {
  assert.deepEqual(ownVoice(VOICE(), "Tint Pros"), [
    "See how Tint Pros handles car window tinting",
    "What we look at first",
    "We check each window before the car leaves.",
    "Bring it to us.",
    "Come by TINT PROS in Ukiah!",
    "Is our car safe to wash?",
    "Yes, ours is a small shop, and we're happy to.",
    "We wrote up the signs to look for.",
  ]);
});

test("ownVoice does not mistake your, use, just, hours or focus for the business speaking, and needs no name", () => {
  const quiet = goodPost({ service_line: "Read about car window tinting", caption_facebook: "Not sure if your tint is on its way out? Use the signs in this post." });
  assert.deepEqual(ownVoice(quiet, "Tint Pros"), []);
  assert.deepEqual(ownVoice(quiet, ""), []);
  assert.deepEqual(ownVoice(quiet, undefined), []);
  assert.deepEqual(ownVoice(goodPost(), "A+ Tint (Ukiah)"), ["We wrote up the signs to look for."], "a name with signs in it is matched as plain text");
});

const SAID = "Tint Pros window tinting in Ukiah. Open 24 hours. We check each window before the car leaves, and we clean up after.";
const S1 = "We check each window before the car leaves.", S2 = "Our new post walks through the signs.", S3 = "We have seen every kind of failed film.";
const loose = (backing, own = [S1, S2]) => unbacked(own, backing, SAID);

test("unbacked: words that stand on the website back a sentence, and so does a plain no claim", () => {
  assert.deepEqual(loose([{ sentence: S1, website: "We check each window before the car leaves" }, { sentence: S2, website: "no claim" }]), []);
  assert.deepEqual(loose([{ sentence: S1, website: "  we CHECK each   window before the car leaves, " }, { sentence: S2, website: "No claim." }]), [], "case, spacing and end marks do not count");
  assert.deepEqual(loose([{ sentence: S1, website: "We check each window ... we clean up after." }, { sentence: S2, website: "no claim" }]), [], "two runs joined by dots each stand on the website");
  assert.deepEqual(loose([{ sentence: S1, website: "We check each window \u2026 we clean up after." }, { sentence: S2, website: "no claim" }]), []);
  assert.deepEqual(loose([{ sentence: S2, website: "no claim" }, { sentence: S1, website: "Open 24 hours. We check each window" }]), [], "the order of the entries does not count");
});

test("unbacked: a sentence with no words from the website is named, in a line the writer can act on", () => {
  const out = loose([{ sentence: S1, website: "We check each window before the car leaves" }, { sentence: S3, website: "" }], [S1, S3]);
  assert.equal(out.length, 1);
  assert.ok(out[0].includes(`"${S3}"`), out[0]);
  assert.match(out[0], /website does not say/);
  assert.equal(/[\u2013\u2014]/.test(out[0]), false);
});

test("unbacked fails closed: a missing entry, words that are not on the website, and words too few to mean anything", () => {
  assert.equal(loose([{ sentence: S1, website: "We check each window before the car leaves" }]).length, 1, "no entry for the second sentence");
  assert.equal(loose([{ sentence: S1, website: "We hand polish every window twice" }, { sentence: S2, website: "no claim" }]).length, 1, "made-up backing");
  assert.equal(loose([{ sentence: S1, website: "We check each window ... and wax the car" }, { sentence: S2, website: "no claim" }]).length, 1, "one run of the two is made up");
  assert.equal(loose([{ sentence: S1, website: "We check" }, { sentence: S2, website: "no claim" }]).length, 1, "two words back nothing");
  assert.equal(loose([{ sentence: S1, website: "Tint Pros" }, { sentence: S2, website: "no claim" }]).length, 1);
  assert.equal(loose([{ sentence: S1, website: "... ..." }, { sentence: S2, website: "no claim" }]).length, 1);
  for (const junk of [undefined, null, "pass", {}, [null, 7, "x", { sentence: 3, website: 4 }, { website: "no claim" }]]) assert.equal(loose(junk).length, 2, JSON.stringify(junk));
});

test("unbacked pairs an entry with its sentence by its words, and by its place when the editor reworded it", () => {
  assert.deepEqual(loose([{ sentence: "we check each window before the car leaves", website: "We check each window before the car leaves" }, { sentence: S2 + " ", website: "no claim" }]), [], "end marks, case and spacing");
  assert.deepEqual(loose([{ sentence: "Sentence one", website: "We check each window before the car leaves" }, { sentence: "Sentence two", website: "no claim" }]), [], "same count: taken in order");
  assert.equal(loose([{ sentence: "Sentence two", website: "no claim" }]).length, 2, "a different count and no match: nothing is paired");
  assert.deepEqual(unbacked([], [{ sentence: "x", website: "" }], SAID), [], "no sentence, nothing to back");
});

test("the editor's request lists the business's own sentences by number and asks for the website's words for each", () => {
  const post = VOICE();
  const out = editPrompt({ ctx: goodCtx(), siteName: "Tint Pros", post, own: ownVoice(post, "Tint Pros") });
  assert.match(out, /WHERE THE BUSINESS SPEAKS FOR ITSELF/);
  assert.match(out, /\n1\. See how Tint Pros handles car window tinting\n2\. What we look at first\n3\. We check each window before the car leaves\.\n/);
  assert.match(out, /\n8\. We wrote up the signs to look for\.\n/);
  for (const s of ["backing", "letter for letter", "no claim", "one entry for each"]) assert.ok(out.includes(s), s);
  assert.equal(/[\u2013\u2014]/.test(out), false);
  const none = editPrompt({ ctx: goodCtx(), siteName: "Tint Pros", post, own: [] });
  assert.match(none, /WHERE THE BUSINESS SPEAKS FOR ITSELF[^\n]*\n- nowhere\n/);
  assert.match(editPrompt({ ctx: goodCtx(), siteName: "Tint Pros", post }), /- nowhere\n/, "left out: the same as none");
});

test("rule 2 says that we, us, our and the business's name carry only what the website says, or an invitation", () => {
  const two = RULES.split("\n").find((l) => l.startsWith("2. "));
  for (const s of ["only what its website says", "\"we\", \"us\" or \"our\"", "names the business", "invites the reader"]) assert.ok(two.includes(s), s);
});

// ---------- steps ----------

test("the schema asks each section how its list is drawn: ticks, or numbered steps", () => {
  const sec = POST_SCHEMA.properties.sections.items;
  assert.deepEqual(sec.properties.list_style.enum, ["ticks", "steps"]);
  assert.deepEqual([...sec.required].sort(), ["h2", "list", "list_style", "paragraphs"]);
  const out = writerPrompt({ ctx: goodCtx(), siteName: "Tint Pros", candidates: goodCtx().pool });
  assert.match(out, /list_style \("steps" when the list is steps done in that order, which the page numbers; otherwise "ticks"\)/);
});

test("a list style the page cannot draw is a shape problem, and a post saved before the field existed still passes", () => {
  const odd = goodPost(); odd.sections[2].list_style = "numbers";
  has(postProblems(odd, goodCtx()), /does not match the shape asked for: sections/);
  const steps = goodPost(); steps.sections[2].list_style = "steps";
  assert.deepEqual(postProblems(steps, goodCtx()), []);
  const older = goodPost(); older.sections.forEach((s) => { delete s.list_style; });
  assert.deepEqual(postProblems(older, goodCtx()), []);
});
