// The client list (blog/clients.json), checked the way the jobs read it. A key spelled wrong is no error to the jobs:
// the page maker falls back to the home page as the shell and to the first footer list, and the Worker drops an alias
// that is not a host name. So a wrong entry has to stop here, before it reaches a run.
import test from "node:test";
import assert from "node:assert/strict";
import { readClients } from "../blog/config.mjs";
import { isDomain } from "../blog/state.mjs";
import { onFocus, usable } from "../blog/keywords.mjs";

const KEYS = ["aliases", "contactId", "domain", "footerList", "otherTowns", "shellPath", "staticDirs"];
const MAY = ["avoid", "firstSearches", "focus"];                         // fields only some entries have
const CONTACT = /^[A-Za-z0-9]{6,40}$/;                                   // the same shape blog/ghl-blog.mjs asks for
// A page address as his sitemap writes it, because the ship job finds the shell page by that exact address: "/",
// "/car-tinting/" on a site of folders, "/refrigerator-repair" on a site of .html files (LG Depot's, Joe Towing's).
const PAGE = /^\/(?:[a-z0-9][a-z0-9-]*\/)*(?:[a-z0-9][a-z0-9-]*)?$/;
const FOLDER = /^\/(?:[a-z0-9][a-z0-9._-]*\/)+\*$/;                      // "/styles/*"
const TOWN = /^\p{L}[\p{L} .'-]*$/u;
const NAME = /^[a-z]+(?: [a-z]+){0,3}$/;

// What is wrong with a client list, as plain sentences. None: every job can use it as it stands.
function problems(list) {
  const out = [];
  if (!Array.isArray(list)) return ["the list is not a list"];
  const hosts = new Map();   // every host name the Worker would answer on, and whose it is
  const claim = (host, who) => { if (hosts.has(host)) out.push(`${who}: ${host} is already ${hosts.get(host)}'s`); else hosts.set(host, who); };
  list.forEach((c, i) => {
    const who = c && typeof c === "object" && typeof c.domain === "string" ? c.domain : `entry ${i + 1}`;
    const say = (s) => out.push(`${who}: ${s}`);
    if (!c || typeof c !== "object" || Array.isArray(c)) { say("is not an entry"); return; }
    const keys = Object.keys(c).sort();
    for (const k of KEYS) if (!keys.includes(k)) say(`${k} is missing`);
    for (const k of keys) if (![...KEYS, ...MAY].includes(k)) say(`${k} is not a field the jobs read`);
    if (!isDomain(c.domain)) say("domain is not a lower-case host name"); else claim(c.domain, who);
    if (!Array.isArray(c.aliases)) say("aliases is not a list");
    else for (const a of c.aliases) { if (!isDomain(a)) say("an alias is not a lower-case host name"); else claim(a, who); }
    // null: a client with no GoHighLevel contact (Joe Towing). The run never tells him, and his alerts go to Baraa.
    if (c.contactId !== null && (typeof c.contactId !== "string" || !CONTACT.test(c.contactId))) say("contactId is not 6 to 40 letters and digits, or null");
    if (typeof c.shellPath !== "string" || !PAGE.test(c.shellPath)) say("shellPath is not a page address like /car-tinting/");
    if (!Number.isInteger(c.footerList) || c.footerList < 0) say("footerList is not a whole number from 0 up");
    if (!Array.isArray(c.staticDirs)) say("staticDirs is not a list");
    else for (const d of c.staticDirs) {
      if (typeof d !== "string" || !FOLDER.test(d)) say("a static folder is not written like /styles/*");
      else if (/^\/blog\//.test(d) || d === "/*") say("a static folder covers the blog's own addresses");
    }
    if (!Array.isArray(c.otherTowns)) say("otherTowns is not a list");
    else for (const t of c.otherTowns) if (typeof t !== "string" || !TOWN.test(t)) say("a town is not a plain name");
    // What every other post is about: names of one service as people type them, such as "mini split".
    if ("focus" in c) {
      if (!Array.isArray(c.focus) || !c.focus.length) say("focus is not a list of names");
      else for (const f of c.focus) if (typeof f !== "string" || !NAME.test(f)) say("a focus is not one to four plain lower-case words");
    }
    // Words no post is written for, such as a job that takes a state licence to advertise.
    if ("avoid" in c) {
      if (!Array.isArray(c.avoid) || !c.avoid.length) say("avoid is not a list of words");
      else for (const w of c.avoid) if (typeof w !== "string" || !NAME.test(w)) say("a word to avoid is not one to four plain lower-case words");
    }
    // Real Google searches his first posts are written for. One the rules drop would never reach the writer.
    if ("firstSearches" in c) {
      if (!Array.isArray(c.firstSearches) || !c.firstSearches.length) say("firstSearches is not a list of searches");
      else for (const t of c.firstSearches) if (typeof t !== "string" || !usable(t, { otherTowns: c.otherTowns || [], avoid: c.avoid || [] })) say("a first search is one the rules drop");
    }
  });
  return out;
}

const GOOD = { domain: "acmetint.example", aliases: ["www.acmetint.example"], contactId: "contactAAAA0000001", shellPath: "/car-tinting/", footerList: 1, staticDirs: ["/styles/*", "/assets/fonts/*"], otherTowns: ["Santa Rosa", "St. Helena"] };
const without = (k) => { const c = { ...GOOD }; delete c[k]; return c; };

test("the check itself: a whole entry passes, and each kind of wrong entry is named", () => {
  assert.deepEqual(problems([]), []);
  assert.deepEqual(problems([GOOD]), []);
  assert.deepEqual(problems([GOOD, { ...GOOD, domain: "otherco.example", aliases: [], shellPath: "/", footerList: 0, staticDirs: [], otherTowns: [] }]), []);
  assert.deepEqual(problems([{ ...GOOD, shellPath: "/refrigerator-repair" }]), [], "a page of a site of .html files, as its sitemap writes it");
  assert.deepEqual(problems({}), ["the list is not a list"]);
  const bad = (entry, re) => { const said = problems([entry]); assert.ok(said.some((s) => re.test(s)), `${JSON.stringify(entry).slice(0, 120)} gave ${JSON.stringify(said)}`); };
  for (const k of KEYS) bad(without(k), new RegExp(`${k} is missing`));
  bad(null, /is not an entry/);
  bad([GOOD], /is not an entry/);
  bad({ ...without("footerList"), footerlist: 1 }, /footerlist is not a field the jobs read/);
  bad({ ...GOOD, domain: "AcmeTint.example" }, /domain is not a lower-case host name/);
  bad({ ...GOOD, domain: "https://acmetint.example" }, /domain is not a lower-case host name/);
  bad({ ...GOOD, aliases: "www.acmetint.example" }, /aliases is not a list/);
  bad({ ...GOOD, aliases: ["www.acmetint.example/"] }, /an alias is not a lower-case host name/);
  bad({ ...GOOD, aliases: ["acmetint.example"] }, /acmetint\.example is already acmetint\.example's/);
  bad({ ...GOOD, contactId: "" }, /contactId is not 6 to 40 letters and digits/);
  bad({ ...GOOD, contactId: "abc/def123" }, /contactId is not 6 to 40 letters and digits/);
  bad({ ...GOOD, contactId: undefined }, /contactId is not 6 to 40 letters and digits/);
  assert.deepEqual(problems([{ ...GOOD, contactId: null }]), [], "a client with no GoHighLevel contact");
  for (const p of ["car-tinting/", "/Car-Tinting/", "//", "/a//b/", "/car-tinting/?x", "/car-tinting.html", "/car-tinting#x", ""]) bad({ ...GOOD, shellPath: p }, /shellPath is not a page address/);
  for (const n of [-1, 1.5, "1", null]) bad({ ...GOOD, footerList: n }, /footerList is not a whole number from 0 up/);
  bad({ ...GOOD, staticDirs: "/styles/*" }, /staticDirs is not a list/);
  for (const d of ["/styles/", "styles/*", "/styles", "/styles/**", "/sty les/*", 7]) bad({ ...GOOD, staticDirs: [d] }, /a static folder is not written like/);
  for (const d of ["/blog/*", "/blog/feed/*"]) bad({ ...GOOD, staticDirs: [d] }, /a static folder covers the blog's own addresses/);
  bad({ ...GOOD, otherTowns: "Santa Rosa" }, /otherTowns is not a list/);
  for (const t of ["", "Santa Rosa, CA 95401", 5, " Willits"]) bad({ ...GOOD, otherTowns: [t] }, /a town is not a plain name/);
  assert.deepEqual(problems([{ ...GOOD, focus: ["mini split", "ductless air conditioner"] }]), [], "a client whose every other post is about one service");
  for (const f of ["mini split", [], null]) bad({ ...GOOD, focus: f }, /focus is not a list of names/);
  for (const f of ["Mini split", "mini-split", "", " mini split", "one two three four five", 7]) bad({ ...GOOD, focus: [f] }, /a focus is not one to four plain lower-case words/);
  assert.deepEqual(problems([{ ...GOOD, avoid: ["propane", "gas line"] }]), [], "a client with a job no post is about");
  for (const w of ["propane", [], null]) bad({ ...GOOD, avoid: w }, /avoid is not a list of words/);
  for (const w of ["Propane", "lp-gas", "", " gas", 7]) bad({ ...GOOD, avoid: [w] }, /a word to avoid is not one to four plain lower-case words/);
  assert.deepEqual(problems([{ ...GOOD, firstSearches: ["Can a torn awning be repaired?", "how to clean an awning"] }]), [], "a client with first searches");
  for (const t of ["Can a torn awning be repaired?", [], null]) bad({ ...GOOD, firstSearches: t }, /firstSearches is not a list of searches/);
  for (const t of ["How much does an awning cost?", "awning repair santa rosa", "", 7]) bad({ ...GOOD, firstSearches: [t] }, /a first search is one the rules drop/);
  bad({ ...GOOD, avoid: ["propane"], firstSearches: ["Can a propane line be repaired?"] }, /a first search is one the rules drop/);
  // Two clients may not answer on one host name: the Worker could only give it to one of them.
  assert.ok(problems([GOOD, { ...GOOD, aliases: [] }]).some((s) => /acmetint\.example is already acmetint\.example's/.test(s)));
  assert.ok(problems([GOOD, { ...GOOD, domain: "otherco.example" }]).some((s) => /otherco\.example: www\.acmetint\.example is already acmetint\.example's/.test(s)));
});

test("the client list the jobs run on is whole", () => {
  assert.deepEqual(problems(readClients()), []);
});

test("Tint Pros is on the list: the first client the blog runs for", () => {
  const c = readClients().find((x) => x.domain === "tintprosukiah.com");
  assert.ok(c, "tintprosukiah.com is not on the list");
  // The shell is one of his service pages and the Guides link goes in the second footer list (Company), not the first (Services).
  assert.equal(c.shellPath, "/car-tinting/");
  assert.equal(c.footerList, 1);
  // Since his multi-page site went live (10 Dec 2026) it has a page for each of these twelve towns and names these
  // counties and Clear Lake. A post is only ever about his own city, Ukiah, so a search naming any of them never reaches
  // the writer: a post about Lakeport would compete with his own Lakeport page.
  for (const t of ["Talmage", "Calpella", "Redwood Valley", "Hopland", "Potter Valley", "Willits", "Boonville", "Upper Lake", "Cloverdale", "Nice", "Philo", "Lakeport", "Mendocino", "Lake County", "Sonoma County", "Clear Lake"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Ukiah"), "his own city is in his other towns");
});

test("Smc Towing is on the list, with every other town his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "smctowing.com");
  assert.ok(c, "smctowing.com is not on the list");
  assert.equal(c.contactId, "6Zc7ZjKx3jgRCy76m5Zc");
  // www.smctowing.com answers 301 to smctowing.com, so the bare name is the only one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // Junk car buying is his first service. The Guides link goes in the second footer list (Company), as on Tint Pros.
  assert.equal(c.shellPath, "/junk-car-buying/");
  assert.equal(c.footerList, 1);
  // His site names these towns and counties (its areaServed and FAQ, from his 6 Dec 2026 call). A post is only ever
  // about his own city, Dayton, so a search naming any of them never reaches the writer.
  // His multi-page site (10 Dec 2026) names Greene County too, on his Xenia page.
  for (const t of ["Trotwood", "Brookville", "Lewisburg", "Centerville", "Springboro", "Kettering", "Xenia", "Riverside", "Troy", "Tipp City", "Vandalia", "Englewood", "Montgomery", "Preble", "Miami", "Greene"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Dayton"), "his own city is in his other towns");
});

test("Turcios Exotic is on the list, with every town his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "turciosexoticauto.com");
  assert.ok(c, "turciosexoticauto.com is not on the list");
  assert.equal(c.contactId, "sv7bTKGdHossVrAE6CfN");
  // www.turciosexoticauto.com answers 301 to turciosexoticauto.com (his zone's redirect rule), so the bare name is the
  // only one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // Collision repair is his first service page. His footer has three lists (Services, Company, Service areas): the
  // Guides link goes in the second, Company, as on the others.
  assert.equal(c.shellPath, "/collision-repair/");
  assert.equal(c.footerList, 1);
  // His site has a page for each of these twelve towns and names Chicago and Lake County. A post is only ever about his
  // own city, Waukegan, so a search naming any of them never reaches the writer.
  for (const t of ["Park City", "North Chicago", "Gurnee", "Beach Park", "Lake Bluff", "Lake Forest", "Libertyville", "Zion", "Grayslake", "Lindenhurst", "Winthrop Harbor", "Round Lake", "Chicago", "Lake County"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Waukegan"), "his own city is in his other towns");
});

test("LG Depot is on the list, with every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "lgdepothomeservice.com");
  assert.ok(c, "lgdepothomeservice.com is not on the list");
  assert.equal(c.contactId, "VIR0pBwVGF2cGYDi2RMA");
  // www.lgdepothomeservice.com answers 301 to lgdepothomeservice.com (his zone's redirect rule, notes.md in lumen-clients),
  // so the bare name is the only one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // His site is .html files served without the ending, and his sitemap writes /refrigerator-repair: refrigerator repair
  // is the first service in his footer. His footer has three lists (Services, Company, Service areas): the Guides link
  // goes in the second, Company, as on the others.
  assert.equal(c.shellPath, "/refrigerator-repair");
  assert.equal(c.footerList, 1);
  // His site has a page for each of the three counties and, since 23 Dec 2026, for ten towns. It names West Palm Beach
  // and Miami too, and Lauderhill in the company line of its footer. A post is only ever about his own city, Coral
  // Springs, so a search naming any of them never reaches the writer. The short names catch a search without "County".
  for (const t of ["Broward County", "Broward", "Miami-Dade County", "Miami-Dade", "Miami", "Palm Beach County", "Palm Beach", "West Palm Beach", "Fort Lauderdale", "Lauderhill",
    "Pompano Beach", "Sunrise", "Boca Raton", "Deerfield Beach", "Tamarac", "Plantation", "Hollywood", "Pembroke Pines", "Miami Gardens"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Coral Springs"), "his own city is in his other towns");
  // He sells ductless mini splits from January 2027 and wants posts about them (his call of 22 Dec 2026): every other post.
  assert.deepEqual(c.focus, ["mini split", "ductless air conditioner", "ductless air conditioning", "ductless ac"]);
  // Google's own words for the same thing, from his first pull. One that no name caught would be offered in the other weeks.
  for (const t of ["What are the downsides of ductless air conditioning?", "Is ductless AC worth it?"]) assert.ok(onFocus(t, c.focus), `${t} is not about his focus`);
  assert.ok(!onFocus("ductless dryer repair", c.focus), "a ductless dryer is one of his appliances, not a mini split");
});

test("Joe Towing is on the list with no contact, and every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "joetowingandrecovery.com");
  assert.ok(c, "joetowingandrecovery.com is not on the list");
  // Baraa texts Joe from his own phone and keeps him out of Lumen's GoHighLevel, so the run never tells him: his
  // 4-week update names the new posts.
  assert.equal(c.contactId, null);
  // www.joetowingandrecovery.com redirects to joetowingandrecovery.com (notes.md in lumen-clients), so the bare name is
  // the only one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // His site is .html files served without the ending: his sitemap writes /local-towing, his first service. His footer
  // has three lists (Services, the one that starts with Home, Service areas): the Guides link goes in the second.
  assert.equal(c.shellPath, "/local-towing");
  assert.equal(c.footerList, 1);
  // His site has a page for each of these ten towns and names the two counties, Springmill, Hollow Creek and
  // Shelbyville. A post is only ever about his own city, Louisville, so a search naming any of them never reaches the
  // writer. St. Matthews is also written without the stop, and in full, as searches write it.
  for (const t of ["Shively", "Middletown", "St. Matthews", "St Matthews", "Saint Matthews", "Jeffersontown", "Shepherdsville", "Highview", "Okolona", "Fern Creek", "Pleasure Ridge Park", "Valley Station", "Springmill", "Hollow Creek", "Shelbyville", "Jefferson County", "Bullitt County"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.some((t) => /louisville/i.test(t)), "his own city is in his other towns");
});

test("UV Protect is on the list, with every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "uvprotectwindowtint.com");
  assert.ok(c, "uvprotectwindowtint.com is not on the list");
  assert.equal(c.contactId, "g4riBjE50fz1OejSbSXf");
  // www.uvprotectwindowtint.com answers 301 to uvprotectwindowtint.com (his zone's redirect rule, notes.md in
  // lumen-clients), so the bare name is the only one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // Auto window tint is his first service page. His footer has two lists (Services, Company) beside his two shops: the
  // Guides link goes in the second, Company, as on the others.
  assert.equal(c.shellPath, "/auto-window-tint/");
  assert.equal(c.footerList, 1);
  // His home page and Our work play his own videos from /video/, so that folder stays with his site like the other four.
  for (const d of ["/styles/*", "/scripts/*", "/assets/*", "/images/*", "/video/*"]) {
    assert.ok(c.staticDirs.includes(d), `${d} is not in his static folders`);
  }
  // His site has a page for each of these eight towns and names Sacramento, Yolo and Placer counties. A post is only ever
  // about his own city, Sacramento, so a search naming any of them never reaches the writer. The short county names
  // catch a search that leaves out "County".
  for (const t of ["Elk Grove", "Rancho Cordova", "West Sacramento", "Galt", "Folsom", "Citrus Heights", "Davis", "Roseville", "Sacramento County", "Yolo County", "Yolo", "Placer County", "Placer"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Sacramento"), "his own city is in his other towns");
});

test("Atlan Auto Glass is on the list, with every town his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "atlanautoglass.com");
  assert.ok(c, "atlanautoglass.com is not on the list");
  assert.equal(c.contactId, "6k9ijJmqOV06lnAPK0Vd");
  // www.atlanautoglass.com sends to atlanautoglass.com (notes.md in lumen-clients, 17 Dec), so the bare name is the only
  // one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // Windshield replacement is his first service page. His footer has two lists (Services, Company): the Guides link goes
  // in the second, Company, as on the others.
  assert.equal(c.shellPath, "/windshield-replacement/");
  assert.equal(c.footerList, 1);
  for (const d of ["/styles/*", "/scripts/*", "/assets/*", "/images/*"]) {
    assert.ok(c.staticDirs.includes(d), `${d} is not in his static folders`);
  }
  // His site names these eleven towns, his service areas besides Portland (Vancouver and Camas are in Washington). A post
  // is only ever about his own city, Portland, the city in his home page's address, so a search naming any of them never
  // reaches the writer.
  for (const t of ["Beaverton", "Hillsboro", "Tigard", "Tualatin", "Milwaukie", "Happy Valley", "Oregon City", "Gresham", "Fairview", "Vancouver", "Camas"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Portland"), "his own city is in his other towns");
});

test("McKenzie Electric is on the list, with every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "mckenzieelectricservice.com");
  assert.ok(c, "mckenzieelectricservice.com is not on the list");
  assert.equal(c.contactId, "4nDicowJXRZyZ8iJ1VIm");
  // www.mckenzieelectricservice.com answers 301 to mckenzieelectricservice.com (notes.md in lumen-clients), so the bare
  // name is the only one the blog answers on.
  assert.deepEqual(c.aliases, []);
  // Panel upgrades is the first service in his footer. His footer has three lists (Services, Company, Service areas):
  // the Guides link goes in the second, Company, as on the others.
  assert.equal(c.shellPath, "/panel-upgrades/");
  assert.equal(c.footerList, 1);
  // His site has a page for seven of these towns and names Nashville and the counties they are in. A post is only ever
  // about his own city, Tullahoma, so a search naming any of them never reaches the writer.
  for (const t of ["Manchester", "McMinnville", "Smithville", "Murfreesboro", "Lynchburg", "Cookeville", "Woodbury", "Nashville", "Coffee County", "Franklin County", "Franklin", "Warren County", "DeKalb County", "DeKalb", "Rutherford County", "Rutherford", "Moore County", "Putnam County", "Putnam", "Cannon County"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Tullahoma"), "his own city is in his other towns");
});

test("ISI Mobile Detailing is on the list, with every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "isimobiledetailing.com");
  assert.ok(c, "isimobiledetailing.com is not on the list");
  assert.equal(c.contactId, "FafA4GFQq2NVnzAJJRWA");
  // www redirects to the bare name (his zone's rule, notes.md in lumen-clients).
  assert.deepEqual(c.aliases, []);
  // Interior detailing is the first service in his footer; the Guides link goes in the second list, Company.
  assert.equal(c.shellPath, "/interior-detailing/");
  assert.equal(c.footerList, 1);
  // His own city is Wichita, the city in his home page's address. His site has a page for each of these two towns and
  // names the two counties.
  for (const t of ["Goddard", "Andover", "Sedgwick County", "Butler County"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Wichita"), "his own city is in his other towns");
});

test("Carlos Cleaning is on the list, with every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "carloscleaningservice.com");
  assert.ok(c, "carloscleaningservice.com is not on the list");
  assert.equal(c.contactId, "hRtFmIo6qoTyEIWwISQy");
  // www redirects to the bare name (his zone's rule, notes.md in lumen-clients).
  assert.deepEqual(c.aliases, []);
  // Commercial cleaning is the first service in his footer; the Guides link goes in the second list, Company.
  assert.equal(c.shellPath, "/commercial-cleaning/");
  assert.equal(c.footerList, 1);
  // His own city is Sedalia. His site has a page for three of these towns and four of the counties, and names the rest.
  for (const t of ["Warrensburg", "Smithton", "Warsaw", "Marshall", "Versailles", "Pettis County", "Pettis", "Johnson County", "Saline County", "Saline", "Morgan County", "Benton County", "Lafayette County", "Lafayette", "Lake of the Ozarks"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Sedalia"), "his own city is in his other towns");
});

test("Best Tire is on the list, with every place his site names kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "besttiresaz.com");
  assert.ok(c, "besttiresaz.com is not on the list");
  assert.equal(c.contactId, "LYnda1S3bkOOGcrbtEFM");
  // www redirects to the bare name (his zone's rule, notes.md in lumen-clients).
  assert.deepEqual(c.aliases, []);
  // New commercial tires is the first service in his footer; the Guides link goes in the second list, Company.
  assert.equal(c.shellPath, "/new-commercial-tires/");
  assert.equal(c.footerList, 1);
  // His own city is Phoenix. His site has a page for the first twelve of these towns and names the rest.
  for (const t of ["Tolleson", "Glendale", "Tempe", "Avondale", "Goodyear", "Litchfield Park", "Peoria", "Chandler", "Mesa", "Surprise", "Gilbert", "Buckeye", "Scottsdale", "El Mirage", "Youngtown", "Guadalupe", "Maricopa County", "Maricopa", "Yavapai"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  assert.ok(!c.otherTowns.includes("Phoenix"), "his own city is in his other towns");
});

test("ADM Diesel is on the list, and the places with Chicago in their name are kept out of his searches", () => {
  const c = readClients().find((x) => x.domain === "admdiesel.com");
  assert.ok(c, "admdiesel.com is not on the list");
  assert.equal(c.contactId, "jjlwUs7xIdWH8rbyHh1b");
  // www redirects to the bare name (his zone's rule, notes.md in lumen-clients).
  assert.deepEqual(c.aliases, []);
  // Roadside truck repair is the first service in his footer; the Guides link goes in the second list, Company.
  assert.equal(c.shellPath, "/roadside-truck-repair/");
  assert.equal(c.footerList, 1);
  // His own city is Chicago, and his site names no other town: he goes everywhere. A related search with a word his site
  // does not use is dropped already, so these are the places that read like his own city, and the two counties.
  for (const t of ["North Chicago", "West Chicago", "East Chicago", "Chicago Heights", "Chicago Ridge", "Cook County", "Will County"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in his other towns`);
  }
  for (const t of ["Chicago", "Chicagoland"]) assert.ok(!c.otherTowns.includes(t), "his own area is in his other towns");
});

test("Inland Mobile RV Repair is on the list, with every place its site names and propane work kept out of its searches", () => {
  const c = readClients().find((x) => x.domain === "inlandmobile.com");
  assert.ok(c, "inlandmobile.com is not on the list");
  assert.equal(c.contactId, "XMkjLLrBnNUaBRGsH8Ea");
  // www redirects to the bare name (the zone's rule, notes.md in lumen-clients).
  assert.deepEqual(c.aliases, []);
  // Slide-out repair is the first service in the footer; the Guides link goes in the second list, Company.
  assert.equal(c.shellPath, "/rv-slide-out-repair/");
  assert.equal(c.footerList, 1);
  // Nampa is the home town. The other six have a page each, and the counties are named on those pages.
  for (const t of ["Boise", "Meridian", "Caldwell", "Kuna", "Mountain Home", "Ontario", "Canyon County", "Elmore County", "Malheur County"]) {
    assert.ok(c.otherTowns.includes(t), `${t} is not in the other towns`);
  }
  assert.ok(!c.otherTowns.includes("Nampa"), "the home town is in the other towns");
  // Advertising propane work takes a state licence in Idaho, so no post is about it.
  for (const w of ["propane", "gas", "lp"]) assert.ok(c.avoid.includes(w), `${w} is not kept out`);
});
