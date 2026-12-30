// The pool of real searches a post is built around (design 7.5): what Google's result pages give, and what is dropped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromSerp, usable, serviceNames, queriesFor, refill, pick, fetchSerp, emptyPool, siteWordsOf, onFocus, startPool } from "../blog/keywords.mjs";

const SITE = {
  domain: "acmetint.example", city: "Springfield", state: "OR",
  siteText: "Acme Tint does car tinting, house tinting and headlight restoration at our shop in Springfield, OR. We tint cars, trucks and homes. Window film keeps the sun out.",
  pages: [
    { path: "/", title: "Window Tinting in Springfield, OR | Acme Tint", h1: "Window Tinting in Springfield, OR", types: ["AutomotiveBusiness"] },
    { path: "/car-tinting/", title: "Car tinting", h1: "Car tinting in Springfield, OR", types: ["Service", "BreadcrumbList"] },
    { path: "/house-tinting/", title: "House tinting", h1: "House Tinting in Springfield", types: ["Service"] },
    { path: "/headlight-restoration/", title: "Headlights", h1: "Headlight restoration", types: ["Service"] },
    { path: "/privacy/", title: "Privacy", h1: "Privacy", types: [] },
  ],
};
const CTX = { city: "Springfield", state: "OR", otherTowns: ["Eugene", "Cottage Grove"], siteWords: siteWordsOf(SITE) };
const q = (text) => ({ text, kind: "question" });
const r = (text) => ({ text, kind: "related" });

test("fromSerp keeps the questions and the related searches, once each whatever the case", () => {
  const items = [
    { searchQuery: { term: "car tinting" }, peopleAlsoAsk: [{ question: "How long does tint last?", answer: "x" }, { question: "  Can you wash a car   after tinting? " }, { answer: "no question here" }, null],
      relatedQueries: [{ title: "car tinting near me", url: "https://www.google.com/search?q=x" }, { title: "" }, "junk"] },
    { searchQuery: { term: "car tinting springfield" }, peopleAlsoAsk: [{ question: "how long does tint last?" }], relatedQueries: [{ title: "Car Tinting Near Me" }, { title: "window film for homes" }] },
    { searchQuery: { term: "no boxes on this page" } },
    "not an object",
  ];
  assert.deepEqual(fromSerp(items), [
    q("How long does tint last?"), q("Can you wash a car after tinting?"), r("car tinting near me"), r("window film for homes"),
  ]);
  assert.deepEqual(fromSerp(null), []);
  assert.deepEqual(fromSerp([{ peopleAlsoAsk: "no", relatedQueries: {} }]), []);
});

test("a search that needs a price, a law, a number or a lifespan to answer is dropped", () => {
  for (const bad of ["how much does window tint cost", "is 5% tint legal in california", "how long does window tint last", "what is the darkest legal tint", "is ceramic tint worth it",
    "best window tint for cars", "window tint prices near me", "can you get a ticket for tint", "ceramic tint vs regular tint", "window tint \u2013 is it safe", "what tint do police use"]) {
    assert.equal(usable(bad, CTX), false, bad);
  }
  for (const good of ["can you roll windows down after tinting", "why is my window tint bubbling", "does window tint keep a car cooler", "what is the best time of year to tint windows"]) {
    assert.equal(usable(good, CTX), true, good);
  }
});

test("a search is three to twelve plain words", () => {
  assert.equal(usable("window tint", CTX), false);
  assert.equal(usable("can you put new window tint over the old window tint on a car door glass", CTX), false);
  assert.equal(usable("does tint <b>fade</b> over time", CTX), false);
  assert.equal(usable("does tint fade: read https://x.example", CTX), false);
  assert.equal(usable("", CTX), false);
  assert.equal(usable(null, CTX), false);
});

test("a search that names another town, another state or a brand is dropped", () => {
  assert.equal(usable(q("Where can I get my windows tinted in Eugene?"), CTX), false, "a listed town");
  assert.equal(usable("window tinting cottage grove", CTX), false, "a listed town, two words, lower case");
  assert.equal(usable(q("Where can I get my windows tinted in Sacramento?"), CTX), false, "a town nobody listed: a name in a question");
  assert.equal(usable(q("Does Costco tint car windows?"), CTX), false, "a brand");
  assert.equal(usable("can you tint windows in texas", CTX), false, "another state");
  assert.equal(usable(q("Where can I get my windows tinted in Springfield?"), CTX), true, "his own city");
  assert.equal(usable(q("Is window tint allowed on a leased car in Oregon?"), CTX), true, "his own state");
  assert.equal(usable(q("Can I tint my own car windows?"), CTX), true);
  assert.equal(usable(q("Does tint block UV rays on an SUV?"), CTX), true, "short all-capital words are not names");
});

test("a search holding a word this client's blog avoids is dropped, a word that only contains it is not", () => {
  const ctx = { ...CTX, avoid: ["house", "window film"] };
  assert.equal(usable(q("Does house tint keep a room cooler?"), ctx), false, "a word to avoid");
  assert.equal(usable(r("window film for homes"), ctx), false, "two words to avoid");
  assert.equal(usable(q("Does a warehouse need tinted glass?"), ctx), true, "warehouse is not house");
  assert.equal(usable(q("Does house tint keep a room cooler?"), CTX), true, "a client with nothing to avoid");
});

test("a pool nothing was pulled into starts with the client's first searches, any other pool is left as it is", () => {
  const first = ["Can a torn awning be repaired?", "how to clean an awning"];
  const started = startPool(emptyPool(), first);
  assert.deepEqual(started.candidates, [{ text: first[0], kind: "question" }, { text: first[1], kind: "related" }]);
  assert.deepEqual({ pulledAt: started.pulledAt, refills: started.refills }, { pulledAt: "", refills: 0 }, "no pull is counted");
  const full = { pulledAt: "2026-12-01T00:00:00.000Z", refills: 1, candidates: [q("Does tint fade in the sun?")] };
  assert.equal(startPool(full, first), full, "a pool with searches of its own");
  assert.deepEqual(startPool(emptyPool()), emptyPool(), "a client with no first searches");
});

test("a related search is kept only when the site itself uses every word of it", () => {
  assert.equal(usable(r("car tinting near me"), CTX), true);
  assert.equal(usable(r("house tinting springfield or"), CTX), true);
  assert.equal(usable(r("car tinting sacramento ca"), CTX), false, "a town nobody listed");
  assert.equal(usable(r("mobile car tinting service"), CTX), false, "the site never says mobile");
  assert.equal(usable(r("car tinting sacramento ca"), { ...CTX, siteWords: null }), true, "without the site's words this check is off");
});

test("serviceNames are the service pages' headings without the town", () => {
  assert.deepEqual(serviceNames(SITE), ["car tinting", "house tinting", "headlight restoration"]);
  assert.deepEqual(serviceNames({ ...SITE, pages: [SITE.pages[0], SITE.pages[4]] }), ["window tinting"], "a one-page site: the home heading");
  assert.deepEqual(serviceNames({ ...SITE, pages: [] }), []);
});

test("queriesFor gives four searches a round and no search twice until every angle is used", () => {
  assert.deepEqual(queriesFor(SITE, 0), ["car tinting", "car tinting springfield", "house tinting", "house tinting springfield"]);
  assert.deepEqual(queriesFor(SITE, 1), ["headlight restoration", "headlight restoration springfield", "car tinting problems", "how to choose car tinting"]);
  const seen = new Set();
  let rounds = 0;
  for (; rounds < 50; rounds++) {
    const qs = queriesFor(SITE, rounds);
    assert.ok(qs.length >= 1 && qs.length <= 4);
    if (qs.some((x) => seen.has(x))) break;
    qs.forEach((x) => seen.add(x));
  }
  assert.ok(rounds >= 6, `only ${rounds} rounds before a repeat`);
  assert.deepEqual(queriesFor({ ...SITE, pages: [] }, 0), []);
  for (const x of seen) assert.ok(x.split(/\s+/).length <= 32);
});

test("queriesFor asks about the names it is handed instead of the site's services", () => {
  const names = ["mini split", "ductless air conditioner"];
  assert.deepEqual(queriesFor(SITE, 0, names), ["mini split", "mini split springfield", "ductless air conditioner", "ductless air conditioner springfield"]);
  assert.deepEqual(queriesFor(SITE, 1, names), ["mini split problems", "how to choose mini split", "ductless air conditioner problems", "how to choose ductless air conditioner"]);
});

test("a search is about a client's focus when it holds one of its names, plural or hyphenated, whatever the case", () => {
  const focus = ["mini split", "ductless air conditioner"];
  for (const yes of ["What is the downside of a mini split?", "are mini-splits noisy", "MINI SPLITS near me", "how to clean a ductless air conditioner filter"]) assert.equal(onFocus(yes, focus), true, yes);
  for (const no of ["how to repair an air conditioner", "how to split a mini blind", "mini splitter box", "ductless range hood", ""]) assert.equal(onFocus(no, focus), false, no);
  assert.equal(onFocus("are mini splits noisy", undefined), false, "a client with no focus");
});

test("a pull about the focus is counted on its own, and neither count loses the other", () => {
  const items = [{ peopleAlsoAsk: [{ question: "Why is my window tint bubbling?" }] }];
  const now = new Date("2026-12-07T15:23:00Z");
  const one = refill({ pulledAt: "x", refills: 3, candidates: [] }, items, CTX, now, "focusRefills");
  assert.deepEqual(one, { pulledAt: "2026-12-07T15:23:00.000Z", refills: 3, focusRefills: 1, candidates: [q("Why is my window tint bubbling?")] });
  assert.deepEqual(refill(one, [], CTX, now), { ...one, refills: 4 });
});

test("refill adds the usable new searches and counts the round", () => {
  const items = [{ peopleAlsoAsk: [{ question: "Why is my window tint bubbling?" }, { question: "How much does tint cost?" }], relatedQueries: [{ title: "car tinting near me" }, { title: "car tinting sacramento" }] }];
  const now = new Date("2026-12-07T15:23:00Z");
  const first = refill(emptyPool(), items, CTX, now);
  assert.deepEqual(first, { pulledAt: "2026-12-07T15:23:00.000Z", refills: 1, candidates: [q("Why is my window tint bubbling?"), r("car tinting near me")] });
  const second = refill(first, [{ peopleAlsoAsk: [{ question: "why is my window tint bubbling?" }, { question: "Can you roll windows down after tinting?" }] }], CTX, now);
  assert.equal(second.refills, 2);
  assert.deepEqual(second.candidates.map((c) => c.text), ["Why is my window tint bubbling?", "car tinting near me", "Can you roll windows down after tinting?"]);
  assert.equal(first.candidates.length, 2, "the pool handed in is not changed");
  assert.deepEqual(emptyPool(), { pulledAt: "", refills: 0, candidates: [] });
});

test("pick offers what this site has not used, questions first, and leaves out what another client used while fresh ones remain", () => {
  const pool = { pulledAt: "x", refills: 1, candidates: [r("car tinting near me"), q("Why is my window tint bubbling?"), q("Can you roll windows down after tinting?"), q("Does tint keep a car cooler?")] };
  assert.deepEqual(pick(pool, [], []), ["Why is my window tint bubbling?", "Can you roll windows down after tinting?", "Does tint keep a car cooler?", "car tinting near me"]);
  assert.deepEqual(pick(pool, ["WHY IS MY WINDOW TINT BUBBLING?"], []), ["Can you roll windows down after tinting?", "Does tint keep a car cooler?", "car tinting near me"]);
  assert.deepEqual(pick(pool, ["why is my window tint bubbling"], ["does tint keep a car cooler?"]), ["Can you roll windows down after tinting?", "car tinting near me"]);
  const allElsewhere = pool.candidates.map((c) => c.text);
  assert.equal(pick(pool, [], allElsewhere).length, 4, "when every one was used elsewhere they are offered anyway");
  assert.deepEqual(pick(pool, allElsewhere, []), []);
  assert.deepEqual(pick(pool, [], [], (t) => !/cooler/.test(t)).length, 3, "a search that no longer passes the rules is not offered");
});

test("fetchSerp asks Apify once, with the token in a header and never in the address", async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 201, text: async () => JSON.stringify([{ peopleAlsoAsk: [] }]) }; };
  const items = await fetchSerp(["car tinting", "car tinting springfield"], "tok_SECRET", fetchFn);
  assert.deepEqual(items, [{ peopleAlsoAsk: [] }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.apify.com/v2/acts/apify~google-search-scraper/run-sync-get-dataset-items?timeout=180");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer tok_SECRET");
  assert.deepEqual(JSON.parse(calls[0].init.body), { queries: "car tinting\ncar tinting springfield", countryCode: "us", languageCode: "en", maxPagesPerQuery: 1, mobileResults: false, saveHtml: false, saveHtmlToKeyValueStore: false });
});

test("fetchSerp waits out a busy account, and a refusal is one sentence without the token", async () => {
  let n = 0;
  const waits = [];
  const busy = async () => (++n < 3 ? { ok: false, status: 402, text: async () => "By launching this job you will exceed the memory limit" } : { ok: true, status: 201, text: async () => "[]" });
  assert.deepEqual(await fetchSerp(["a b c"], "tok_SECRET", busy, async (ms) => { waits.push(ms); }), []);
  assert.deepEqual(waits, [5000, 5000]);

  const refused = async () => ({ ok: false, status: 401, text: async () => "bad token tok_SECRET" });
  await assert.rejects(fetchSerp(["a b c"], "tok_SECRET", refused, async () => {}), (e) => /Apify answered 401/.test(e.message) && !e.message.includes("tok_SECRET"));
  const junk = async () => ({ ok: true, status: 200, text: async () => "{\"error\":1}" });
  await assert.rejects(fetchSerp(["a b c"], "tok_SECRET", junk, async () => {}), /Apify/);
  const down = async () => { throw new Error("socket hang up tok_SECRET"); };
  await assert.rejects(fetchSerp(["a b c"], "tok_SECRET", down, async () => {}), (e) => /Apify could not be reached/.test(e.message) && !e.message.includes("tok_SECRET"));
  await assert.rejects(fetchSerp([], "tok_SECRET", refused), /no searches/);
  await assert.rejects(fetchSerp(["a b c"], "", refused), /APIFY_TOKEN/);
});
