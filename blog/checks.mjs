// Script checks on a post (design 7.6). Every one must pass before the edit pass sees the draft.
import { LIMITS, CLAIM_WORDS, PATTERNS } from "./config.mjs";
import { wordCount, shareOfDraft, hasLongDash, digitRuns, slugOf } from "./text.mjs";

const RESERVED = ["feed", "index", "blog", "page", "tag", "category"];
const COUNT_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const LAW = /\b(?:law|laws|lawful|unlawful|legal|legally|illegal|illegally|statute|statutes|ordinance|ordinances)\b/i;
const PHONE = /\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
const RATING = /\bgoogle\s+(?:reviews?|ratings?)\b|\bstar\s+(?:ratings?|reviews?)\b|\b(?:customer|online)\s+ratings?\b/i;
const low = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const sentences = (s) => (String(s || "").match(/[.!?]+(?=\s|$)/g) || []).length;
const isStr = (v) => typeof v === "string" && v.trim().length > 0;
const strs = (v, min, max) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(isStr);

// The words of the page itself, in page order: what counts for length and sameness.
export function postText(post) {
  const out = [post.h1, post.lead, post.service_line];
  for (const s of post.sections || []) out.push(s.h2, ...(s.paragraphs || []), ...(s.list || []));
  out.push(post.closing && post.closing.h2, ...((post.closing && post.closing.paragraphs) || []));
  for (const f of post.faq || []) out.push(f.q, f.a);
  return out.filter(Boolean).join("\n");
}
// Every string a person will read: the page, its title and description, and the two captions.
export const allText = (post) => [post.title, post.description, postText(post), post.caption_facebook, post.caption_instagram].filter(Boolean).join("\n");

// The sentences in which the business speaks for itself: it says "we", "us" or "our", or it uses its own name. Each one
// is said in the client's name, so the edit pass ties each one to words of his website (design 7.6, rule 2).
const OWN = /\b(?:we|us|our|ours|ourselves)\b/i;
const plainRe = (s) => String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
export function ownVoice(post, siteName) {
  const name = String(siteName || "").trim();
  const named = name ? new RegExp(`(?<![\\p{L}\\p{N}])${plainRe(name)}(?![\\p{L}\\p{N}])`, "iu") : null;
  const out = [];
  for (const block of allText(post).split("\n")) {
    for (const raw of block.split(/(?<=[.!?])\s+/)) {
      const s = raw.trim();
      if (s && (OWN.test(s) || (named && named.test(s))) && !out.includes(s)) out.push(s);
    }
  }
  return out;
}

const bare = (s) => low(String(s || "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const NO_CLAIM = /^no claim\.?$/i;
// The editor's backing, checked: every one of the business's own sentences must come with words that stand on the
// website (one run, or runs joined by dots, three words or more in all), or with a plain "no claim" for a sentence that
// only speaks to the reader. Anything else is a problem the writer gets back. An answer that cannot be read backs nothing.
export function unbacked(own, backing, siteText) {
  const list = Array.isArray(backing) ? backing : [];
  const site = bare(siteText);
  const entryFor = (s, i) => list.find((b) => b && typeof b.sentence === "string" && bare(b.sentence) === bare(s)) || (list.length === own.length ? list[i] : null);
  const out = [];
  own.forEach((s, i) => {
    const e = entryFor(s, i);
    const said = e && typeof e.website === "string" ? e.website.trim() : "";
    if (NO_CLAIM.test(said)) return;
    const runs = said.split(/\s*(?:\.{3,}|\u2026)\s*/).map(bare).filter(Boolean);
    const ok = runs.length > 0 && runs.every((r) => site.includes(r)) && wordCount(runs.join(" ")) >= 3;
    if (!ok) out.push(`In the business's own voice the post says: "${s}" The website does not say that. Say only what the website says about the business, or take the sentence out.`);
  });
  return out;
}

function shapeProblems(post) {
  const bad = [];
  if (!post || typeof post !== "object") return ["The answer is not a post."];
  for (const k of ["keyword", "pattern", "title", "h1", "slug", "description", "lead", "service_url", "service_line", "caption_facebook", "caption_instagram"]) if (!isStr(post[k])) bad.push(k);
  if (!PATTERNS.some((p) => p.id === post.pattern)) bad.push("pattern");
  if (!Array.isArray(post.sections) || !post.sections.length || !post.sections.every((s) => s && isStr(s.h2) && strs(s.paragraphs, 1, 4) && strs(s.list, 0, 8) && [undefined, "ticks", "steps"].includes(s.list_style))) bad.push("sections");
  if (!post.closing || !isStr(post.closing.h2) || !strs(post.closing.paragraphs, 1, 3)) bad.push("closing");
  if (!Array.isArray(post.faq) || !post.faq.length || !post.faq.every((f) => f && isStr(f.q) && isStr(f.a))) bad.push("faq");
  return bad.length ? [`The answer does not match the shape asked for: ${[...new Set(bad)].join(", ")}.`] : [];
}

function others(ctx) {
  return [
    ...(ctx.pages || []).map((p) => ({ against: `the page ${p.path}`, text: p.text })),
    ...(ctx.earlierPosts || []).map((p) => ({ against: `the earlier post ${p.slug}`, text: p.text })),
    ...(ctx.otherPosts || []).map((p) => ({ against: `the post ${p.slug} on ${p.domain}`, text: p.text })),
  ];
}
function scores(post, ctx) {
  const body = postText(post);
  return others(ctx).map((o) => ({ against: o.against, score: shareOfDraft(body, o.text) })).sort((a, b) => b.score - a.score);
}
// The three texts the draft is closest to, for the run summary.
export const topScores = (post, ctx) => scores(post, ctx).slice(0, 3);

function countIn(h1) {
  const d = String(h1 || "").match(/\d+/);
  if (d) return Number(d[0]);
  for (const w of low(h1).split(/[^a-z]+/)) if (w in COUNT_WORDS) return COUNT_WORDS[w];
  return null;
}

// Number tokens in the text that do not repeat the website's own words: the number with the word after it
// (or, at the end of a sentence, the word before it) must appear on the site just like that.
function looseNumbers(text, siteNorm, allowed) {
  const out = new Set();
  for (const m of text.matchAll(/\d[\d,.:\/-]*\d|\d/g)) {
    const tok = m[0];
    if (allowed && tok === allowed) continue;
    const after = text.slice(m.index + tok.length).match(/^[ \t]+([\p{L}\p{N}]+)/u);
    const before = text.slice(0, m.index).match(/([\p{L}\p{N}]+)[ \t]+$/u);
    const ok = after ? siteNorm.includes(low(`${tok} ${after[1]}`)) : !!before && siteNorm.includes(low(`${before[1]} ${tok}`));
    if (!ok) out.add(tok);
  }
  return [...out];
}

export function postProblems(post, ctx) {
  const shape = shapeProblems(post);
  if (shape.length) return shape;
  const out = [];
  const body = postText(post), all = allText(post), n = wordCount(body);

  if (!(ctx.pool || []).some((c) => low(c) === low(post.keyword))) out.push(`The keyword "${post.keyword}" is not one of the searches offered. Copy one from the list letter for letter.`);
  else if ((ctx.used || []).some((u) => low(u) === low(post.keyword))) out.push(`The search "${post.keyword}" was already used on this site.`);

  const page = (ctx.pages || []).find((p) => p.path === post.service_url);
  const svc = (ctx.pages || []).filter((p) => (p.types || []).includes("Service"));
  if (!page) out.push(`The service address ${post.service_url} is not a page of the site.`);
  else if (svc.length && !svc.includes(page)) out.push(`The service address ${post.service_url} is not a service page.`);

  if (post.slug !== slugOf(post.slug) || post.slug.length < 8 || RESERVED.includes(post.slug)) out.push(`The slug "${post.slug}" must be lower case words joined by hyphens, 8 to 60 characters, and not a reserved name.`);
  else if ((ctx.earlierPosts || []).some((e) => e.slug === post.slug)) out.push(`The slug "${post.slug}" is already used by an earlier post.`);
  if ((ctx.earlierPosts || []).some((e) => low(e.title) === low(post.h1) || low(e.title) === low(post.title))) out.push("The title repeats an earlier post.");

  if (n < LIMITS.minWords || n > LIMITS.maxWords) out.push(`The post is ${n} words. It must be ${LIMITS.minWords} to ${LIMITS.maxWords} words.`);
  if (post.sections.length < LIMITS.minSections || post.sections.length > LIMITS.maxSections) out.push(`The post has ${post.sections.length} sections. It must have ${LIMITS.minSections} to ${LIMITS.maxSections}.`);
  if (post.faq.length !== LIMITS.faq) out.push(`The post has ${post.faq.length} questions. It must have exactly ${LIMITS.faq}.`);
  if (post.faq.some((f) => !f.q.trim().endsWith("?"))) out.push("Each question must end with a question mark.");
  if (post.title.length > 60) out.push(`The title is ${post.title.length} characters. It must be at most 60.`);
  if (post.description.length > 155) out.push(`The description is ${post.description.length} characters. It must be at most 155.`);
  if (sentences(post.lead) !== 2) out.push("The lead must be exactly two sentences.");

  const count = countIn(post.h1);
  if (post.pattern === "mistakes" && count !== post.sections.length) out.push(`A "mistakes" title must carry a count equal to the number of sections (${post.sections.length}).`);
  if (post.pattern === "near-me" && !(low(post.h1).includes(low(ctx.city)) && low(post.h1).includes("near me"))) out.push(`A "near me" title must say "near me" and name the client's own city (${ctx.city}).`);

  if (PHONE.test(all)) out.push("The post holds a phone number. The page already shows the call button.");
  else for (const tok of looseNumbers(all, low(ctx.siteText), post.pattern === "mistakes" ? String(post.sections.length) : null)) out.push(`The post holds the number ${tok}. A post states no numbers, unless it repeats one in the website's own words.`);
  for (const run of new Set(digitRuns(post.slug))) if (!(post.pattern === "mistakes" && run === String(post.sections.length))) out.push(`The slug holds the number ${run}.`);

  for (const c of CLAIM_WORDS) if (c.re.test(all) && !c.re.test(ctx.siteText || "")) out.push(`The post uses "${c.word}", which the website does not say about this business.`);
  const lawWord = all.match(LAW);
  if (lawWord) out.push(`The post uses the word "${lawWord[0]}". A post never states a law or talks about what is legal.`);
  if (RATING.test(all)) out.push("The post talks about reviews or ratings.");
  if (hasLongDash(all)) out.push("The post holds a long dash. Use a comma, a colon, parentheses or a period.");

  if (/https?:|www\./i.test(post.caption_facebook) || sentences(post.caption_facebook) < 2 || sentences(post.caption_facebook) > 3) out.push("The Facebook caption must be two or three sentences with no link (the address is added after it).");
  const tags = (post.caption_instagram.match(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u) || [""])[0].match(/#/g) || [];
  if (!low(post.caption_instagram).includes(low(ctx.domain)) || tags.length < 3 || tags.length > 5) out.push(`The Instagram caption must name ${ctx.domain} and end with three to five hashtags.`);

  for (const s of scores(post, ctx).filter((x) => x.score > LIMITS.sameness).slice(0, 3)) out.push(`The post reads like ${s.against}: ${Math.round(s.score * 100)}% of it is the same wording. The limit is ${Math.round(LIMITS.sameness * 100)}%.`);
  return out;
}
