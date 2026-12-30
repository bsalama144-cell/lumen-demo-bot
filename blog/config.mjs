// Constants of the weekly blog job. Values come from docs/superpowers/specs/2026-12-05-weekly-blog-design.md.
import fs from "node:fs";

export const TAGS = { weekly: "blog-weekly", posted: "blog-posted", failed: "blog-failed" };
// lumen-pay-hook puts this tag on a client's contact while his card has failed and his bill is open. Its follow-up
// (Card Failed Follow-up) stops at any reply he sends, so the blog tells him nothing while the tag is on.
export const HOLD_TAG = "payment-failed";
export const FIELD_NAMES = { title: "Blog Post Title", link: "Blog Post Link", facebook: "Blog Caption Facebook", instagram: "Blog Caption Instagram" };
// GoHighLevel custom field ids for FIELD_NAMES (contact fields in the Lumen location, made 2026-12-05).
export const FIELD_IDS = { title: "JIiUhcXnXaBsyg3exNLX", link: "mPtBDLyuuFEDC0MTcj9K", facebook: "sUoe2yMy07SU2MVj9fOB", instagram: "4FSO6wfOy2qYcNRXSa2I" };
export const GHL_LOCATION = "bPeNoF2IkR5JPolb6ofW";
// Baraa's own contact: preview samples and whole-run failures land here.
export const BARAA_CONTACT = "nmAeRfXMRgwmJa7UY2By";
export const LIMITS = { minWords: 900, maxWords: 1400, minSections: 5, maxSections: 7, faq: 4, sameness: 0.2, perClient: 8, perRun: 40 };
export const MODEL = "claude-fable-5-2";
export const WORKER = "lumen-blog";
export const DATA_BRANCH = "blog-data";
export const FOOTER_LINK = '<li><a href="/blog/">Guides</a></li>';
export const INDEX_HEADING = "Guides & Resources";
export const ZONE = "America/New_York";
// The Monday starts, in New York time (design 7.4): the second and third pick up what the first could not finish.
// The last one is Monday's last run.
export const CRONS = ["23 10 * * 1", "23 11 * * 1", "23 13 * * 1"];
// One start each morning from Tuesday to Friday, for what Monday could not finish: a post put off because Claude's
// weekly limit was used up (all three starts of 21 Dec 2026), or a message held while a client's card had failed.
// A client who has this week's post and his message is left alone. The workflow file holds these four lines (a test pins
// them), and Cloudflare's clock sends the same ones (worker/src/blog-clock.js).
export const LATER = "23 10 * * 2-5";
// Where the Worker answers outside any client's domain: the private preview lives here, behind the key.
export const PREVIEW_ORIGIN = "https://lumen-blog.bsalama144.workers.dev";

// Alex's title patterns (design 7.5).
export const PATTERNS = [
  { id: "signs", label: "signs you need it" },
  { id: "choose", label: "how to choose" },
  { id: "near-me", label: "near me, in the client's own city only" },
  { id: "mistakes", label: "a count of mistakes (the count equals the number of sections)" },
  { id: "a-or-b", label: "A or B" },
  { id: "how-often", label: "how often" },
  { id: "risks", label: "risks of waiting or of doing it wrong" },
  { id: "best-time", label: "best time of year" },
  { id: "prepare", label: "how to prepare" },
];

// Words a post may use only when the client's own site uses them (design 7.6). "best time" is a title pattern, not a claim.
export const CLAIM_WORDS = [
  { word: "licensed", re: /\blicen[sc]ed\b/i },
  { word: "insured", re: /\binsured\b/i },
  { word: "certified", re: /\bcertif(?:ied|ication|ications)\b/i },
  { word: "warranty", re: /\bwarrant(?:y|ies|ied)\b/i },
  { word: "guarantee", re: /\bguarantee[sd]?\b/i },
  { word: "free estimate", re: /\bfree\s+(?:estimate|quote)s?\b/i },
  { word: "years", re: /\byears\b/i },
  { word: "award", re: /\bawards?\b/i },
  { word: "rated", re: /\brated\b/i },
  { word: "stars", re: /\bstars\b|\b[a-z]+-star\b/i },
  { word: "reviews", re: /\breviews\b/i },
  { word: "best", re: /\bbest\b(?!\s+time)/i },
  { word: "number one", re: /\bnumber\s+one\b|#\s?1\b|\bno\.\s?1\b/i },
  { word: "a currency sign", re: /[$\u20ac\u00a3]/ },
];

// A search holding one of these never reaches the writer: it needs a law, a price or a number to answer.
export const DROP_WORDS = [
  "law", "laws", "legal", "legally", "illegal", "ticket", "tickets", "permit", "permits", "regulation", "regulations", "dmv", "police",
  "price", "prices", "priced", "pricing", "cost", "costs", "cheap", "cheaper", "cheapest", "expensive", "fee", "fees", "discount", "discounts",
  "coupon", "coupons", "financing", "finance", "afford", "affordable", "tax", "taxes", "quote", "quotes", "worth",
  "how much", "how long", "how many", "how fast", "how far", "how old", "percent", "percentage", "lifespan", "last", "lasts",
  "best", "top", "vs", "versus", "brand", "brands", "review", "reviews", "rated", "warranty", "guarantee",
];

// The client list (blog/clients.json): one entry per client site the blog runs for.
// { domain, aliases, contactId, shellPath, footerList, staticDirs, otherTowns } and, for some, focus, avoid or firstSearches
// focus: names of the one service every other post is about, as people type them ("mini split"). It needs its own page on
// his site first: a post says about the business only what his website says.
// avoid: words no post is written for, such as a job that takes a state licence to advertise. A search holding one never
// reaches the writer.
// firstSearches: real Google searches his first posts are written for, read off Google's result pages by hand. For a
// client who starts while the search tool's free credit is used up. Put in his pool once, while nothing was pulled into it.
// contactId null: a client with no GoHighLevel contact. He is in every Monday run, the run never tells him, and an
// alert about him goes on Baraa's own contact.
export function readClients(file = new URL("./clients.json", import.meta.url)) {
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(list)) throw new Error("blog/clients.json must hold a list");
  return list;
}
