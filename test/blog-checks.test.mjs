// The script checks every post must pass before it can be published (design 7.6), and the shape the writer must return.
import { test } from "node:test";
import assert from "node:assert/strict";
import { POST_SCHEMA, EDIT_SCHEMA, RULES, writerPrompt, editPrompt } from "../blog/schema.mjs";
import { postProblems, postText, allText, topScores } from "../blog/checks.mjs";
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
