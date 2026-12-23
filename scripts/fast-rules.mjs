// Content rules for the fast build, shared by the build job (before handoff) and the ship job (again, before filling).
// Claude's own words must pass every rule, or the fast build fails and the agent build runs instead.
// A chosen review that breaks a review rule is dropped, never edited.

// claims from the DO NOT PUT ON THE SITE list ("anything the profile does not show"). In Claude's words a claim passes only
// when the owner's description or Google's review tags show it; ratings and review counts never pass.
// review: false means a customer's own words may say it. Tuned on the 41 live demos and on Joe's reference build, whose
// reviews say "showed up in less than 10 minutes" and "reasonable price"; customers there also mention years, same-day
// visits, free estimates and their own insurance company.
export const CLAIMS = [
  { id: "years in business", review: false, shown: /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty)\+?\s+([\p{L}'-]+\s+){1,2}years?\b(?! old)/iu, re: /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty)\+?\s*(plus\s+)?years?\b(?! old)|\bsince\s+(19|20)\d\d\b|\bdecades?\b|\bestablished in\b|\byears of experience\b/i },
  { id: "jobs completed", review: false, shown: /\b\d[\d,]*\+?\s+([\p{L}'-]+\s+){1,2}(jobs|projects|customers|clients|homes|houses|cars|vehicles|installs|installations|tows|repairs|roofs|lawns|properties)\b/iu, re: /\b\d[\d,]*\+?\s+(jobs|projects|customers|clients|homes|houses|cars|vehicles|installs|installations|tows|repairs|roofs|lawns|properties)\b|\b(hundreds|thousands) of\b/i },
  { id: "response times", review: false, re: /\b(within|in under|in less than|under|less than)\s+(an?|one|\d+)\s*(minutes?|mins?|hours?|hrs?)\b|\b\d+\s*-?\s*(minute|min)s?\b|\bsame[- ]day\b|\b(fast|quick|rapid|prompt|speedy)\s+response\b|\brespond(s|ing)?\s+(fast|quickly|right away|promptly)\b|\bon time,? every time\b/i },
  { id: "certifications", review: false, re: /\bcertifi|\baccredit|\bBBB\b|\bNATE[- ]certified\b|\bEPA[- ]certified\b|\bmaster (plumber|electrician)\b/i },
  { id: "licensed or insured", review: false, re: /\blicen[cs]ed\b|\binsured\b|\bbonded\b|\binsurance\b/i },
  { id: "warranties", review: false, re: /\bwarrant(y|ies|ied)\b|\bguarantee/i },
  { id: "free estimates", review: false, shown: /\bfree\s+([\p{L}'-]+\s+){1,2}(estimates?|quotes?|consultations?|inspections?|assessments?)\b/iu, re: /\bfree\s+(estimates?|quotes?|consultations?|inspections?|assessments?|diagnos\w*|pick-?ups?|deliver\w*|service calls?)\b|\bfor free\b|\bfree of charge\b|\bno[- ](cost|charge|obligation)\b/i },
  { id: "prices", review: false, re: /\$\s?\d|\b\d+\s*(dollars|bucks)\b|\b\d+\s?%\s*off\b|\bcheapest\b|\blowest price/i },
  { id: "ratings", review: true, never: true, re: /\b[0-5](\.\d)?\s*-?\s*stars?\b|[★☆⭐]|\bfive[- ]stars?\b|\btop[- ]rated\b|\bhighest[- ]rated\b|\b(rated|rating)\b/i },
  { id: "review counts", review: true, never: true, re: /\b\d+\s+(google\s+)?(reviews?|ratings?)\b|\b(dozens|hundreds|thousands) of (reviews|ratings)\b/i },
];

// Joe's build. postprocess.mjs fails the whole ship on these, so a review carrying one is dropped here first.
const JOE = [/joe\s*towing/i, /joetowing/i, /502[\s.\-)]*702[\s.\-]*6706/, /ChIJV0HPz7PLiYQRnPdVJg/, /took really good care/i,
  /came fast and was very helpful/i, /i blew two tires/i, /wagner/i, /power house/i, /premium restoration/i];

const DASH = /[‒–—―−]/;
const LINK = /<\/?[a-z][^>]*>|&[a-z#0-9]+;|https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|us|biz|info)\b/i;
// a blank nobody filled ([CITY], [BUSINESS NAME]) stops the words. A heading's one bracketed word is its brand color word,
// and a short one can be capitals by nature ([SUV], [HVAC], [RV]): that is a word, not a blank
const EMPTY = /^\s*$|\b(undefined|null|NaN)\b|lorem ipsum|\bTODO\b|\bTBD\b|\[([A-Z _]{5,}|CITY|TOWN|NAME|AREA)\]|\{\{/;
const ECHO = /^\s*(one|two|a|short)( short)? (sentence|line|paragraph)s?\s*:|^\s*e\.g\./i; // the prompt's own wording copied back
const PHONE = /\(?\b\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4}\b/;
const TOKEN = /\{(?!(NAME|CITY|PLACE|PHONE)\})[A-Z_]+\}/;

// names match as written or in capitals ("Mike", "MIKE"), so a reviewer called "SupeR" never knocks out "super nice"
const wordRe = (n) => {
  const q = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}])(${q(n)}|${q(n.toUpperCase())})($|[^\\p{L}])`, "u");
};

// names that must stay off the page: Claude's list, minus any word that is part of the business name (confirmed by it)
export function offNames(list, businessName) {
  const own = new Set(String(businessName || "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean));
  return [...new Set((list || []).map((s) => String(s).trim()).filter((s) => s.length >= 2 && !own.has(s.toLowerCase())))];
}

// the claims the profile itself shows (owner's description and review tags). shown also matches the looser way owners
// write them ("for 30 remarkable years", "500 happy customers", "free in-home estimates"), so a claim the description makes
// never fails Claude's plain repeat of it
export function shownClaims(profileWords) {
  const w = String(profileWords || "");
  return new Set(CLAIMS.filter((c) => !c.never && (c.re.test(w) || (c.shown && c.shown.test(w)))).map((c) => c.id));
}

// Every prospect is in the US, so Claude's words are spelled the way he spells them (32 of 395 live demos were not, 2026-12-22).
// Each line is a British spelling and the US one; capitals stay as they were. Left alone on purpose: "grey" and "moulding",
// both common in the US, and Centre, Harbour or Armour with a capital, which are names (Rockville Centre, NY).
const US_SPELLING = [
  [/(neighb|col|fav|hon|lab|od|vap|behavi|flav)our/, "$1or"],
  [/\b(special|organ|recogn|custom|personal|sanit|modern|minim|maxim|real|priorit|winter|pressur|galvan|optim|util|final|deodor|author|standard)is(e|es|ed|er|ers|ing|ations?)\b/, "$1iz$2"],
  [/\bmould(s|y)?\b/, "mold$1"],
  [/\btyre(s)?\b/, "tire$1"],
  [/\bkerb(s|side|ing|stones?)?\b/, "curb$1"],
  [/\baluminium\b/, "aluminum"],
  [/\bfibre(s|glass)?\b/, "fiber$1"],
  [/\b(lit|met)re(s)?\b/, "$1er$2"],
  [/\bstorey\b/, "story"],
  [/\bstoreys\b/, "stories"],
  [/\blicence(s|d)?\b/, "license$1"],
  [/\bplough(s|ed|ing)?\b/, "plow$1"],
  [/\bdraught(s|y)?\b/, "draft$1"],
  [/\bcosy\b/, "cozy"],
  [/\benquir(e|es|ed|er|ers|ing|y|ies)\b/, "inquir$1"],
  [/\bprogramme(s)?\b/, "program$1"],
  [/\bcheque(s)?\b/, "check$1"],
  [/\bjewellery\b/, "jewelry"],
  [/\btravell(ed|er|ers|ing)\b/, "travel$1"],
  [/\bwhilst\b/, "while"],
];
const likeIt = (was, now) => (was === was.toUpperCase() ? now.toUpperCase() : was[0] === was[0].toUpperCase() ? now[0].toUpperCase() + now.slice(1) : now);
export function usSpelling(s) {
  for (const [re, us] of US_SPELLING) s = s.replace(new RegExp(re, "gi"), (m) => likeIt(m, m.toLowerCase().replace(re, us)));
  return s.replace(/\bcentred\b/g, "centered").replace(/\bcentre(s)?\b/g, "center$1");
}

// problems with one piece of Claude's text
export function textProblems(s, names, shown = new Set()) {
  const out = [];
  if (typeof s !== "string" || EMPTY.test(s) || ECHO.test(s)) out.push("empty or placeholder");
  else {
    if (DASH.test(s)) out.push("em or en dash");
    if (LINK.test(s)) out.push("link or HTML");
    if (PHONE.test(s)) out.push("a phone number (facts come from the profile)");
    if (TOKEN.test(s)) out.push("an unknown {TOKEN}");
    for (const c of CLAIMS) if (c.re.test(s) && !shown.has(c.id)) out.push(c.id);
    for (const re of JOE) if (re.test(s)) out.push("Joe's build");
    for (const n of names) if (wordRe(n).test(s)) out.push(`names ${n}`);
  }
  return out;
}

// problems with one review (its text exactly as the profile has it). A review is never dropped for naming someone.
export function reviewProblems(r) {
  const out = [];
  if (!r || !String(r.text || "").trim()) return ["no text"];
  if (!(r.stars >= 4)) out.push(`${r.stars} stars`);
  const s = r.text;
  if (DASH.test(s)) out.push("em or en dash");
  if (LINK.test(s)) out.push("link or HTML");
  for (const c of CLAIMS) if (c.review && c.re.test(s)) out.push(c.id);
  for (const re of JOE) if (re.test(s)) out.push("Joe's build");
  return out;
}
