// Facts from the Google profile (Apify compass/crawler-google-places output). The only source of facts on a fast demo:
// name, phone, address, city, hours, category, place id and reviews never come from Claude.
const STATES = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS",
  kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA",
  "west virginia": "WV", wisconsin: "WI", wyoming: "WY" };
const NAMES = Object.fromEntries(Object.entries(STATES).map(([n, a]) => [a, n.replace(/\b\w/g, (c) => c.toUpperCase())]));
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SHORT = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun" };

// no em or en dashes anywhere in copy; Google writes ranges with them and with narrow spaces
export const clean = (s) => String(s == null ? "" : s).replace(/[   ]/g, " ").replace(/\s*[‒–—―]\s*/g, " to ").replace(/[ \t]+/g, " ").trim();

const stateCode = (s) => {
  const t = String(s || "").trim();
  if (/^[A-Z]{2}$/.test(t)) return t;
  return STATES[t.toLowerCase()] || "";
};

function parseHours(list) {
  // [{ day: "Monday", hours: "8 AM to 5 PM" }] -> per day text, in Monday..Sunday order
  const by = {};
  for (const h of Array.isArray(list) ? list : []) {
    const d = DAYS.find((x) => x.toLowerCase() === String(h.day || "").toLowerCase());
    if (d) by[d] = clean(h.hours).replace(/\bto\s+to\b/g, "to");
  }
  if (!Object.keys(by).length) return null;
  return DAYS.map((d) => ({ day: d, hours: by[d] || "Closed" }));
}

// business names: a spaced dash or bar separates the brand from keywords Google lets owners stuff in
// ("Professional Cleaning Group – Sofa, Carpet & Auto Detailing Albany"). The page shows the brand; the dash never
// becomes "to", which is only right for opening hours.
const DASHES = /[\u2012\u2013\u2014\u2015]/g;
// a comma or colon left at the end of a Google name ("Carrillo's Tree Service & Landscaping LLC,") is a typo, not the name
const fullName = (t) => String(t || "").replace(/\s+[\u2012-\u2015]\s+/g, ": ").replace(DASHES, "-").replace(/\s+/g, " ").trim().replace(/[\s,;:]+$/, "");
const brandName = (t) => {
  const first = String(t || "").split(/\s+[\u2012-\u2015|]\s+/)[0];
  return fullName(first.length >= 3 ? first : t);
};

// Google's review tags are topics, not praise ("Scammed 2" appeared on a demo). Tags about conduct or complaints never
// reach the page; trade topics such as "water damage", "leak" or "dent" stay
const BAD_TAG = /\b(scam\w*|fraud\w*|rip(ped)? ?offs?|rude\w*|unprofessional\w*|liar|lied|lies|lying|steal\w*|stole|stolen|theft|thief|police|lawsuits?|sued|court|refunds?|money back|over ?charg\w*|over ?priced|expensive|pricey|worst|terrible|horrible|awful|avoid\w*|beware|warnings?|complain\w*|disappoint\w*|no.?shows?|never show\w*|ghost\w*|bad|poor\w*|careless\w*|sloppy|incompetent\w*|nightmare|threat\w*|cancel\w*|late|lateness|delay\w*|wait\w*|excuses?|bbb|attitude)\b/i;
// a topic that says nothing on its own ("Company 2" appeared on a demo) is left off the page too
export const GENERIC_TAG = /^(company|business|work|job|jobs|service|services|time|home|house|people|guy|guys|man|owner|place|experience|area|day|call|phone|quote|estimate|team|crew|staff|price|prices|thing|things)$/i;

export function facts(p) {
  const hours = parseHours(p.openingHours);
  const all24 = !!hours && hours.every((h) => /open 24 hours/i.test(h.hours));
  const openDays = hours ? hours.filter((h) => !/^closed$/i.test(h.hours)) : [];
  // group runs of days with the same hours: "Mon to Fri: 8 AM to 5 PM"
  const groups = [];
  for (const h of hours || []) {
    const g = groups[groups.length - 1];
    if (g && g.hours === h.hours) g.to = h.day; else groups.push({ from: h.day, to: h.day, hours: h.hours });
  }
  const label = (g) => (g.from === g.to ? SHORT[g.from] : `${SHORT[g.from]} to ${SHORT[g.to]}`);
  const hoursLines = all24 ? ["Open 24 hours, 7 days a week"] : groups.map((g) => `${label(g)}: ${/open 24 hours/i.test(g.hours) ? "Open 24 hours" : g.hours}`);
  const st = stateCode(p.state) || stateCode((String(p.address || "").match(/,\s*([A-Z]{2})\s+\d{5}/) || [])[1]);
  const city = clean(p.city);
  const digits = String(p.phoneUnformatted || p.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const cats = [...new Set([p.categoryName, ...(p.categories || [])].filter(Boolean).map(clean))];
  return {
    name: brandName(p.title),
    fullName: fullName(p.title),
    categories: cats,
    category: cats[0] || "",
    address: p.street ? clean(p.address) : "",
    street: clean(p.street),
    postalCode: clean(p.postalCode),
    serviceArea: !p.street,
    city,
    state: st,
    stateName: NAMES[st] || clean(p.state),
    place: city ? `${city}, ${st}`.replace(/, $/, "") : NAMES[st] || "",
    phoneDigits: digits.length === 10 ? digits : "",
    phoneDisplay: digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : "",
    phoneTel: digits.length === 10 ? `+1${digits}` : "",
    hours,
    all24,
    daysOpen: openDays.length,
    hoursLines,
    hoursText: hours ? hoursLines.join("; ") : "",
    description: String(p.ownerDescription || p.description || "").trim(),
    tags: (p.reviewsTags || []).map((t) => clean(t.title)).filter((t) => t && !BAD_TAG.test(t) && !GENERIC_TAG.test(t)).slice(0, 8),
    tagCounts: (p.reviewsTags || []).filter((t) => t && t.title && !BAD_TAG.test(clean(t.title)) && !GENERIC_TAG.test(clean(t.title))).map((t) => ({ title: clean(t.title), count: Number(t.count) || 0 })).sort((a, b) => b.count - a.count),
    placeId: String(p.placeId || ""),
    website: String(p.website || ""),
    lat: p.location && p.location.lat, lng: p.location && p.location.lng,
  };
}

// how many reviews the agent shows, read off its demos: 8 when there are at least 8 five-star reviews with words and
// at least 70% of them are short (200 characters or less), else 6, else 4 or 2 when fewer exist
export function reviewTarget(list) {
  const five = list.filter((r) => r.stars === 5);
  const short = five.length ? five.filter((r) => r.text.length <= 200).length / five.length : 0;
  return five.length >= 8 && short >= 0.7 ? 8 : five.length >= 6 ? 6 : five.length >= 4 ? 4 : five.length >= 2 ? 2 : five.length;
}

// reviews with words, numbered in profile order. First names only; the text stays exactly as written.
export function reviewList(p) {
  const out = [];
  for (const r of p.reviews || []) {
    // Apify writes line breaks as literal <br>; they are formatting, not words
    const text = String(r.text || "").replace(/\r/g, "").replace(/<br\s*\/?>/gi, "\n").trim();
    if (!text) continue;
    const first = String(r.name || "").trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'.-]/gu, "");
    out.push({ n: out.length + 1, first: first || "A customer", text, stars: Number(r.stars || r.rating || 0), reply: clean(r.responseFromOwnerText || ""), date: String(r.publishedAtDate || "") });
  }
  return out;
}
