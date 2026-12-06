// The shape the writer must return, the editor's answer, and the words both are sent (design 7.5, 7.6).
import { PATTERNS, LIMITS } from "./config.mjs";

const str = { type: "string" };
const obj = (properties) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const arr = (items, min, max) => ({ type: "array", items, minItems: min, maxItems: max });

export const POST_SCHEMA = obj({
  keyword: str,
  pattern: { type: "string", enum: PATTERNS.map((p) => p.id) },
  title: str,
  h1: str,
  slug: str,
  description: str,
  lead: str,
  service_url: str,
  service_line: str,
  sections: arr(obj({ h2: str, paragraphs: arr(str, 1, 4), list: arr(str, 0, 8), list_style: { type: "string", enum: ["ticks", "steps"] } }), LIMITS.minSections, LIMITS.maxSections),
  closing: obj({ h2: str, paragraphs: arr(str, 1, 3) }),
  faq: arr(obj({ q: str, a: str }), LIMITS.faq, LIMITS.faq),
  caption_facebook: str,
  caption_instagram: str,
});

export const EDIT_SCHEMA = obj({ verdict: { type: "string", enum: ["pass", "fail"] }, problems: arr(str, 0, 12), backing: arr(obj({ sentence: str, website: str }), 0, 60) });

export const WRITER_SYSTEM = "You write one blog post for the website of a local service business. You know the trade well and you write plainly, for customers. You answer only with the JSON asked for.";
export const EDITOR_SYSTEM = "You are the last check before a blog post goes live on a local service business's website. You judge the draft against the rules you are given. You do not rewrite it. You answer only with the JSON asked for.";

export const RULES = `WHAT THE POST MAY SAY
1. General knowledge of the trade, written plainly for a customer, that needs no number to be true.
2. About this business: only what its website says. Add no service, town, claim, promise, person or fact about it. That holds for what it sees, uses, knows or has done too: a sentence that says "we", "us" or "our", or names the business, either repeats what the website says or only invites the reader (to call, come by, send a request or read the post).
3. No law. Never state a law or a government rule, and never use the words law, legal, illegal, statute or ordinance. If a point cannot be made without one, leave the point out.
4. No price. Never state what anything costs, and never call this business cheap, affordable or lower priced.
5. No statistic. Never state how many, what share, how likely or how common in numbers. No digits anywhere, with two exceptions: the count in a "mistakes" title, and a number the website itself shows, repeated in the website's exact words (the number together with the word that follows it there).
6. No brand. Never name or compare product brands.
7. No lifespan and no measurable promise. Never say how long something lasts or how long a job takes, and never promise a result that could be measured (same day, within the hour, lasts for years).
8. Never use these words unless the website uses them about this business: licensed, insured, certified, warranty, guarantee, free estimate, years, award, rated, stars, reviews, best, number one. The phrase "best time" is allowed.
9. No review count and no rating.
10. No long dashes. Use commas, colons, parentheses and periods.
11. No phone number and no street address. The page already shows the call button.
12. Only this business's own city. Never name or write for another town.

HOW IT READS
13. The way a person who does this work would explain it to a customer at the counter. Short sentences mixed with longer ones. Say "you".
14. Every section starts with its point. No warm-up, no "in today's world", no "when it comes to", no "it's important to note".
15. No hedging. No "furthermore", "additionally" or "moreover". No sentence at the end of a section that sums it up or says why it matters.
16. Concrete over general: what the customer would see, hear, smell or feel, and what to do about it.
17. Lists only where the reader has to check things off. Most of the post is paragraphs.
18. Every section says something the others do not. Nothing is said twice.`;

const SHAPE = (ctx) => `WHAT TO RETURN
- keyword: the one search you chose from the list, copied letter for letter.
- pattern: the title pattern you used. One of: ${PATTERNS.map((p) => `${p.id} (${p.label})`).join("; ")}.
- title: the page title shown in Google, at most 60 characters. No business name in it.
- h1: the heading at the top of the post. It answers or names the search.
- slug: the last part of the address. Lower case words joined by hyphens, short, taken from the search.
- description: one or two sentences shown under the title in Google, at most 155 characters.
- lead: exactly two sentences that answer the search straight away.
- service_url: the address of the one service page this post belongs to, copied from the list.
- service_line: one plain line that points the reader to that service. The page makes the whole line the link.
- sections: ${LIMITS.minSections} to ${LIMITS.maxSections}. Each has h2 (its heading), paragraphs (one to four), list (zero to eight short points; leave it empty unless the reader has to check things off) and list_style ("steps" when the list is steps done in that order, which the page numbers; otherwise "ticks").
- closing: h2 and one to three paragraphs on what to do next, pointing to this business. No phone number.
- faq: exactly ${LIMITS.faq} questions a customer would ask next, each ending in a question mark, each answered in two to four sentences. They do not repeat the sections.
- caption_facebook: two or three sentences for the owner to post on Facebook about this post. No link and no web address: the link is added after your text.
- caption_instagram: shorter than the Facebook one. It tells people to read the post at ${ctx.domain} and ends with three to five hashtags from the trade and the city.
- Length: ${LIMITS.minWords} to ${LIMITS.maxWords} words across h1, lead, sections, closing and questions. Aim for the middle.`;

const cap = (text, n) => { const w = String(text || "").split(/\s+/); return w.length > n ? w.slice(0, n).join(" ") + " ..." : w.join(" "); };

function siteBlock(ctx) {
  let left = 22000;
  const out = [];
  for (const p of ctx.pages) {
    if (left <= 0) break;
    const text = cap(p.text, Math.min(1500, left));
    left -= text.split(/\s+/).length;
    out.push(`--- page ${p.path} | ${p.title || ""} | ${p.h1 || ""} ---\n${text}`);
  }
  return out.join("\n\n");
}

export const servicePages = (ctx) => {
  const svc = ctx.pages.filter((p) => (p.types || []).includes("Service"));
  return svc.length ? svc : ctx.pages;
};

const head = (ctx, siteName) => `BUSINESS
Name: ${siteName}
Website: https://${ctx.domain}/
City: ${ctx.city}, ${ctx.state}

WHAT ITS WEBSITE SAYS (this is everything you know about the business)
${siteBlock(ctx)}`;

export function writerPrompt({ ctx, siteName, candidates, problems, previous }) {
  const earlier = (ctx.earlierPosts || []).map((e) => `- ${e.title}`).join("\n") || "- none yet";
  const parts = [
    head(ctx, siteName),
    `SEARCHES PEOPLE TYPE INTO GOOGLE (choose exactly one that this business's customers would ask and that you can answer well inside the rules)\n${candidates.map((c, i) => `${i + 1}. ${c}`).join("\n")}`,
    `SERVICE PAGES (the post belongs to one of them)\n${servicePages(ctx).map((p) => `- ${p.path} : ${p.h1 || p.title || ""}`).join("\n")}`,
    `EARLIER POSTS ON THIS SITE (do not repeat a topic, a title or their wording)\n${earlier}`,
    RULES,
    SHAPE(ctx),
  ];
  if (problems && problems.length) {
    parts.push(`PROBLEMS WITH YOUR LAST TRY (fix every one, keep what was good, and return the whole post again)\n${problems.map((p) => `- ${p}`).join("\n")}`);
    if (previous) parts.push(`YOUR LAST TRY\n${JSON.stringify(previous, null, 1)}`);
  }
  parts.push("Write the post now.");
  return parts.join("\n\n");
}

// own: the draft's sentences in the business's own voice (ownVoice in checks.mjs). The editor ties each to the website.
export function editPrompt({ ctx, siteName, post, own = [] }) {
  const earlier = (ctx.earlierPosts || []).map((e) => `- ${e.title}: ${e.lead || ""}`).join("\n") || "- none yet";
  return [
    head(ctx, siteName),
    `EARLIER POSTS ON THIS SITE (title, then lead)\n${earlier}`,
    RULES,
    `THE DRAFT\n${JSON.stringify(post, null, 1)}`,
    `WHERE THE BUSINESS SPEAKS FOR ITSELF (every sentence of the draft that says "we", "us" or "our", or names the business)\n${own.length ? own.map((s, i) => `${i + 1}. ${s}`).join("\n") : "- nowhere"}`,
    `YOUR JOB
Read the draft the way the business owner's most careful customer would, then the way the owner would.
Answer "fail" if any of these is true, with one plain sentence for each problem that quotes the words at fault:
- It breaks any of rules 1 to 12, in any wording. A law, price, statistic, brand, lifespan or measurable promise counts however softly it is put.
- It says anything about this business that the website above does not say.
- It does not answer the search in "keyword", or it repeats the topic of an earlier post.
- It states something about the trade that is wrong or that could lead a customer to damage, injury or loss.
- It clearly breaks rules 13 to 18 in a way a reader would notice (filler, repetition, a summary sentence after each section).
- The captions say something the post does not, or break a rule above.
Otherwise answer "pass" with an empty list. Do not fail a draft for taste, and do not rewrite it.

Then fill "backing". Take the numbered sentences above one at a time and give one entry for each, in the same order: "sentence" is the sentence as it stands, and "website" is one of these.
- If any part of the sentence says something about the business (what it does, offers, uses, sees, knows or has done, where it is, when it is open), copy the words of the website above that say the same thing, in one unbroken run, letter for letter.
- If the website does not say it, leave "website" empty. That draft fails.
- If the sentence says nothing about the business and only speaks to the reader (it asks them to call, come by, send a request or read the post), write: no claim
With no numbered sentence, "backing" is an empty list.`,
  ].join("\n\n");
}
