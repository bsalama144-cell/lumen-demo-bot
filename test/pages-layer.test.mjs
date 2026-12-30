// The multi-page layer (pages/multipage.mjs) on the fixture client site: what it writes, and what it refuses to write.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, clientBuild, runNode } from "./helpers/fixture.mjs";

const LAYER = path.join(ROOT, "pages/multipage.mjs");
const fresh = (name) => { const d = path.join(ROOT, "work", name); fs.rmSync(d, { recursive: true, force: true }); return d; };
// one client build for every test here: the layer never changes the folder it reads
const base = (() => { let b; return () => (b ||= clientBuild(fresh("test-layer-base"))); })();

const REVIEWS = [
  { by: "Maria", when: "Jan 2026", text: "Our water heater quit on a cold morning. They came out the same day and had hot water running by lunch." },
  { by: "Derek", when: "Feb 2026", text: "The kitchen drain kept backing up for weeks. Harborline cleared it and showed me what was down there." },
  { by: "Priya", when: "Mar 2026", text: "Friendly and honest. They fixed a leak under our bathroom sink and explained what had gone wrong." },
];
const town = (name, slug, miles, road, review) => ({
  slug, name, chip: `${miles} mi`,
  blurb: `${name} is ${miles} miles from our shop by ${road}.`,
  description: `Plumbing in ${name}, OH from Harborline Plumbing & Drain, ${miles} miles away by ${road}.`,
  sub: `We drive ${miles} miles down ${road} to reach ${name}.`,
  pills: [`${miles} miles away`, "Real Google reviews"],
  lead_h2: `From our shop to *${name}*`,
  lead: [`The drive to ${name} is ${miles} miles, most of it on ${road}.`, `Jobs in ${name} are booked by phone, the same as jobs in Dayton.`],
  facts: [{ b: `${miles} miles`, s: `by ${road}` }],
  sections: [{ h2: `What a visit to ${name} looks like`, p: [`We load the truck in Dayton and take ${road}. ${name === "Kettering" ? "Kettering sits south of Dayton, past the university." : "Oakwood is the small city between Dayton and Kettering, with older homes on narrow lots."}`] }],
  review, review_h2: `A customer near *${name}*`,
  faq: [{ q: `Do you come to ${name}?`, a: `Yes. ${name} is ${miles} miles from the shop.` }],
});
const pages = () => ({
  updated: "2026-12-10", trade: "Plumbing", areaWord: "in", picsDir: "pics",
  areas: [town("Kettering", "kettering", 6, "Far Hills Avenue", "Maria"), town("Oakwood", "oakwood", 3, "Oakwood Avenue", "Derek")],
  // each service page needs words of its own, or the layer calls two of them copies
  services: {
    "water-heater-repair": {
      sections: [
        { h2: "When a heater *quits*", p: ["A tank that stops heating usually shows it first: lukewarm showers, a pilot that will not stay lit, rusty water from the hot tap or a puddle under the tank.", "We test the thermostat, the heating elements and the gas valve before we talk about a new tank, because a twenty dollar part is often the whole problem."] },
        { h2: "Repair or *replace*", p: ["A tank past ten years that leaks from the shell is finished. A younger tank with a bad element, a stuck relief valve or a worn anode rod is worth fixing, and we say which one you have."] },
      ],
    },
    "drain-cleaning": {
      description: "Drain cleaning in Dayton, OH from Harborline Plumbing & Drain.",
      pic: { src: "images/extra-1.webp", alt: "A cleared kitchen drain." },   // a picture from pics/, beside pages.json
      sections: [
        { h2: "What a customer *wrote*", p: ["One customer wrote: “The kitchen drain kept backing up for weeks.” We cleared it the same visit.", "Kitchen lines clog with grease and food, bathroom lines with hair and soap, and basement floor drains with roots and silt from the yard."] },
        { h2: "How a clog is *cleared*", p: ["A hand auger reaches a sink trap, a drum machine reaches the branch line under the floor, and a camera shows whether the main line to the street is cracked or only blocked."] },
      ],
      faq: [{ q: "How long does a drain take?", a: "Most drains are cleared in one visit." }],
    },
    "leak-repair": {
      sections: [
        { h2: "Where leaks *hide*", p: ["A water bill that climbs with no new habits points at a hidden leak: a toilet flapper that seeps all night, a pinhole in a copper line behind drywall, or a hose bib that froze last winter.", "We shut fixtures off one at a time and watch the meter, which finds the leaking branch without opening a wall."] },
        { h2: "Fixing it for *good*", p: ["A clamp buys a week. We cut out the bad stretch of pipe, sweat or press in a new piece, pressure test the line and leave the patch ready for a painter."] },
      ],
    },
  },
  servicesIndex: { description: "Every plumbing service from Harborline in Dayton, OH.", sub: "Three services, one crew." },
  areasIndex: { description: "The towns Harborline Plumbing & Drain works in around Dayton, OH.", sub: "Dayton and the towns beside it.", h2: "Two towns, *one crew*" },
  about: { description: "About Harborline Plumbing & Drain in Dayton, OH.", sub: "A plumbing crew in Dayton.", sections: [{ h2: "Who we *are*", p: ["Harborline Plumbing & Drain works in Dayton, OH."] }], reviews: ["Derek", "Priya"] },
  work: { description: "Recent plumbing jobs by Harborline in Dayton, OH.", sub: "Jobs from the last few months.", shots: [{ src: "images/owner-3.webp", alt: "A new water heater.", cap: "Water heater" }, { src: "images/owner-4.webp", alt: "A repaired pipe.", cap: "Leak repair" }] },
  reviews: { description: "Google reviews of Harborline Plumbing & Drain, word for word.", sub: "What customers wrote on Google.", h2: "In their *own words*", items: REVIEWS },
  process: { description: "What to expect from a visit by Harborline Plumbing & Drain.", sub: "From the call to the cleanup.", steps: [{ h2: "Call us", p: ["Tell us what is wrong."] }, { h2: "We come out", p: ["We fix it and clean up."] }] },
  contact: { description: "Contact Harborline Plumbing & Drain in Dayton, OH.", sub: "Call or send the form." },
});
const build = (name, cfg, src = base().out, prep = null) => {
  const dir = fresh(name), out = path.join(dir, "site"), file = path.join(dir, "pages.json");
  fs.mkdirSync(path.join(dir, "pics"), { recursive: true });
  fs.copyFileSync(path.join(base().out, "images/owner-6.webp"), path.join(dir, "pics/extra-1.webp"));
  if (prep) prep(dir);
  fs.writeFileSync(file, JSON.stringify(cfg));
  const r = runNode(LAYER, [src, file, out], { cwd: dir });
  return { ...r, out, page: (p) => fs.readFileSync(path.join(out, p), "utf8") };
};

test("the layer writes every page with the one menu, the towns in the footer, and a sitemap of all of them", () => {
  const b = build("test-layer", pages());
  assert.equal(b.status, 0, b.stderr);
  const want = ["services", "service-areas", "area/kettering", "area/oakwood", "about", "our-work", "reviews", "what-to-expect", "contact"];
  for (const p of want) assert.ok(fs.existsSync(path.join(b.out, p, "index.html")), `${p} was not written`);
  const map = [...b.page("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace("https://harborline-plumbing.example", ""));
  assert.deepEqual(map.sort(), ["/", "/water-heater-repair/", "/drain-cleaning/", "/leak-repair/", ...want.map((p) => `/${p}/`)].sort());
  // a new page and an old page carry the same menu: both town links, the towns column, the phone menu's two lists
  for (const [p, up] of [["index.html", ""], ["drain-cleaning/index.html", "../"], ["area/oakwood/index.html", "../../"], ["about/index.html", "../"], ["404.html", "/"]]) {
    const h = b.page(p);
    if (p !== "404.html") assert.match(h, new RegExp(`<a href="${up.replace(/\./g, "\\.")}area/kettering/">Kettering</a>`), `${p} menu`);
    assert.equal(h.split('<details class="mnav">').length - 1, 2, `${p} phone menu`);
    assert.equal(h.split('class="footer-areas"').length - 1, 1, `${p} footer towns`);
    assert.match(h, /styles\/pages\.css\?v=/, `${p} stylesheet`);
  }
  assert.doesNotMatch(b.page("review/index.html"), /footer-areas|class="mnav"/);
  // a town page: its own title, one h1, the trail, the review picked for it, search markup that parses
  const oak = b.page("area/oakwood/index.html");
  assert.match(oak, /<title>Plumbing in Oakwood, OH \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.equal(oak.split("<h1").length - 1, 1);
  assert.match(oak, /<nav class="crumbs" aria-label="Breadcrumb">/);
  assert.match(oak, /The kitchen drain kept backing up for weeks\. Harborline cleared it/);
  const types = [...oak.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])["@type"]);
  assert.deepEqual(types.sort(), ["BreadcrumbList", "Service"]);   // never questions, reviews or ratings (the site standard)
  // a service page keeps its own words and gains the picture, the new section, the question and its own search line
  const drain = b.page("drain-cleaning/index.html");
  assert.match(drain, /<img class="hero__media" src="\.\.\/images\/extra-1\.webp/);
  assert.match(drain, /<meta name="description" content="Drain cleaning in Dayton, OH from Harborline Plumbing &amp; Drain\.">/);
  assert.match(drain, /<meta property="og:image" content="https:\/\/harborline-plumbing\.example\/images\/extra-1\.webp">/);
  assert.match(drain, /How long does a drain take\?/);
  // the home page links the new pages and keeps one h1; the drain card shows the new picture, which came along
  const home = b.page("index.html");
  assert.equal(home.split("images/extra-1.webp").length - 1, 1);
  assert.ok(fs.existsSync(path.join(b.out, "images/extra-1.webp")));
  assert.match(home, /href="service-areas\/"/);
  assert.equal(home.split("<h1").length - 1, 1);
  // the small line over a headline never repeats it: About and Contact carry the trade and the city there
  for (const p of ["about/index.html", "contact/index.html"]) {
    const [, eyebrow, h1] = /<section class="hero[^"]*">[\s\S]*?<p class="eyebrow">([\s\S]*?)<\/p>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/.exec(b.page(p));
    assert.equal(eyebrow.trim(), "Plumbing · Dayton", `${p} top line`);
    assert.notEqual(eyebrow.trim().toLowerCase(), h1.replace(/<[^>]+>/g, "").trim().toLowerCase());
  }
  // the folder it read is untouched
  assert.ok(!fs.existsSync(path.join(base().out, "services")));
});

test("the layer stops on words quoted from no review, on a lopsided pair of reviews, and on town pages that are copies", () => {
  const quoted = pages();
  quoted.about.sections[0].p.push("A customer wrote: “Best plumber in the whole state.”");
  const q = build("test-layer-quote", quoted);
  assert.notEqual(q.status, 0);
  assert.match(q.stderr, /quotes words that are in no review: "Best plumber in the whole state\./);

  const lopsided = pages();
  lopsided.reviews.items = [...REVIEWS, { by: "Tom", when: "Apr 2026", text: "Great." }];
  lopsided.about.reviews = ["Derek", "Tom"];
  const l = build("test-layer-pair", lopsided);
  assert.notEqual(l.status, 0);
  assert.match(l.stderr, /Derek's and Tom's are too far apart in length/);

  const copies = pages();
  const same = (name, slug) => ({ ...town(name, slug, 5, "Main Street", "Maria"), blurb: "Five miles by Main Street.", description: `Plumbing in ${name}.`, sub: "Five miles away.", lead_h2: "From our shop", lead: ["The drive is five miles, most of it on Main Street, and jobs are booked by phone the same way as jobs in Dayton are booked."], sections: [{ h2: "What a visit looks like", p: ["We load the truck in Dayton and take Main Street out, fix what is wrong, clean up after the work and leave the room the way we found it."] }], review_h2: "A customer nearby", faq: [{ q: "Do you come out here?", a: "Yes. It is five miles from the shop and we come out most days of the week." }], pills: ["Five miles away"], facts: [{ b: "5 miles", s: "by Main Street" }] });
  copies.areas = [same("Kettering", "kettering"), same("Oakwood", "oakwood")];
  const c = build("test-layer-copies", copies);
  assert.notEqual(c.status, 0);
  assert.match(c.stderr, /area\/kettering\/index\.html and area\/oakwood\/index\.html are \d+% the same/);
});

test("a picture that is not in the site, a long dash and a missing page each stop the layer with the reason", () => {
  const noPic = pages();
  noPic.services["drain-cleaning"].pic.src = "images/not-there.webp";
  assert.match(build("test-layer-nopic", noPic).stderr, /the picture images\/not-there\.webp is not in the site/);

  const dash = pages();
  dash.about.sections[0].p.push("Open Monday \u2013 Friday.");
  assert.match(build("test-layer-dash", dash).stderr, /a long dash/);

  const noAbout = pages();
  delete noAbout.about;
  assert.match(build("test-layer-noabout", noAbout).stderr, /pages\.json has no about page/);
});

test("a site with no map shows the home page's area card on its Contact page, and name sets the name the page titles carry", () => {
  // a business that comes to the customer has no street address: its home page shows a card with its area in place of the map
  const src = fresh("test-layer-nomap-src");
  fs.cpSync(base().out, src, { recursive: true });
  const home = fs.readFileSync(path.join(src, "index.html"), "utf8");
  const card = '<div class="area"><strong>Harborline</strong><span>Dayton area</span><a class="btn btn--light" href="https://www.google.com/maps/search/?api=1&amp;query=Harborline">Open in Google Maps</a></div>';
  const cut = home.replace(/<div class="map">[\s\S]*?<\/div>\s*<a class="btn btn--ink map-link"[\s\S]*?<\/a>/, card);
  assert.notEqual(cut, home, "the fixture home page has a map to take out");
  fs.writeFileSync(path.join(src, "index.html"), cut);
  const b = build("test-layer-nomap", { ...pages(), name: "Harborline Plumbing Co" }, src);
  assert.equal(b.status, 0, b.stderr);
  const contact = b.page("contact/index.html");
  assert.ok(contact.includes(card), "the area card is on the Contact page");
  assert.ok(!contact.includes('<div class="map">'), "no map box");
  assert.ok(!/<div class="reveal" style="--i: 1">\s*<\/div>/.test(contact), "no empty column");
  assert.match(contact, /<title>[^<]*Harborline Plumbing Co[^<]*<\/title>/);
  // with a map, the Contact page still carries the map and its button
  const withMap = build("test-layer-map", pages()).page("contact/index.html");
  assert.ok(withMap.includes('<div class="map">') && withMap.includes("map-link"));
});

test("a card photo the home page's About photos also show is swapped there for a gallery photo, so no photo shows twice", () => {
  const src = fresh("test-layer-about-src");
  fs.cpSync(base().out, src, { recursive: true });
  let home = fs.readFileSync(path.join(src, "index.html"), "utf8");
  const srcs = (id) => { const i = home.indexOf(`id="${id}"`); return [...home.slice(i, home.indexOf("</section>", i)).matchAll(/src="(images\/owner-[^"?]+)/g)].map((m) => m[1]); };
  const [aboutPic] = srcs("about"), gallery = srcs("work");
  assert.ok(aboutPic && gallery.length === 2, "the fixture home page has one About photo and two gallery photos");
  // a third gallery photo, so two are left once one moves to the About photos
  fs.copyFileSync(path.join(src, gallery[0]), path.join(src, "images/owner-9.webp"));
  const fig = /<figure class="shot[^"]*"[^>]*>[\s\S]*?<\/figure>/.exec(home)[0];
  home = home.replace(fig, fig + "\n" + fig.replace(gallery[0], "images/owner-9.webp"));
  fs.writeFileSync(path.join(src, "index.html"), home);
  const cfg = pages();
  cfg.services["water-heater-repair"].pic = { src: aboutPic, alt: "A plumber's van outside a house." };
  const b = build("test-layer-about", cfg, src);
  assert.equal(b.status, 0, b.stderr);
  const out = b.page("index.html");
  const part = (id) => { const i = out.indexOf(`id="${id}"`); return out.slice(i, out.indexOf("</section>", i)); };
  assert.equal(out.split(`src="${aboutPic}`).length - 1, 1, "the photo shows once on the home page");
  assert.ok(part("services").includes(aboutPic), "on its service card");
  assert.ok(part("about").includes(gallery[0]), "the About photos took the first gallery photo");
  assert.ok(!part("work").includes(`src="${gallery[0]}`), "which left the gallery");
  assert.match(b.stdout, /home About: 1 photo/);
});

test("an older build (no share picture, no share line on its service pages, a 404 page that writes addresses from the top of the domain) comes out the same way", () => {
  const src = fresh("test-layer-older-src");
  fs.cpSync(base().out, src, { recursive: true });
  const each = (dir, fn) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) each(p, fn); else if (e.name.endsWith(".html")) fs.writeFileSync(p, fn(fs.readFileSync(p, "utf8"), path.relative(src, p))); } };
  each(src, (h, f) => {
    h = h.replace(/<meta property="og:(image|site_name)"[^>]*>\n?/g, "");
    if (f !== "index.html") h = h.replace(/<meta property="og:description"[^>]*>\n?/, "");
    if (f === "404.html") {
      const cut = h.replace(/<script>\(function \(\) \{ var m = location\.pathname[\s\S]*?<\/script>\n?/, "");
      assert.notEqual(cut, h, "the fixture 404 page sets a base address to take out");
      h = cut.replace(/((?:href|src)=")([^"]*)"/g, (m, pre, v) => (/^[a-z][a-z0-9+.-]*:/i.test(v) ? m : `${pre}/${v.replace(/^\.\//, "")}"`));
    }
    return h;
  });
  const cfg = () => ({ ...pages(), name: "Harborline Plumbing & Drain" });
  const b = build("test-layer-older", cfg(), src);
  assert.equal(b.status, 0, b.stderr);
  // no page gains a share picture the client never had
  for (const p of ["index.html", "drain-cleaning/index.html", "about/index.html", "area/oakwood/index.html", "404.html"]) assert.doesNotMatch(b.page(p), /og:image/, `${p} share picture`);
  // a service page with a line of its own now shares it too, and a new page carries its own
  assert.match(b.page("drain-cleaning/index.html"), /<meta property="og:description" content="Drain cleaning in Dayton, OH from Harborline Plumbing &amp; Drain\.">/);
  assert.match(b.page("about/index.html"), /<meta property="og:description" content="About Harborline Plumbing &amp; Drain in Dayton, OH\.">/);
  // the 404 page still writes every address from the top of the domain, the new menu and stylesheet included
  const lost = b.page("404.html");
  assert.doesNotMatch(lost, /<base\b|createElement\("base"\)/);
  assert.match(lost, /<link rel="stylesheet" href="\/styles\/pages\.css\?v=/);
  assert.match(lost, /href="\/area\/kettering\/"/);
  assert.match(lost, /href="\/about\/"/);
  const loose = [...lost.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]).filter((v) => !/^(\/|#|[a-z][a-z0-9+.-]*:)/i.test(v));
  assert.deepEqual(loose, [], "404 addresses that do not start at the top of the domain");
  // and a link on it to a page the site does not have stops the layer
  const page = path.join(src, "404.html");
  fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace("</main>", '<a href="/gone/">Gone</a></main>'));
  const dead = build("test-layer-older-dead", cfg(), src);
  assert.notEqual(dead.status, 0);
  assert.match(dead.stderr, /404\.html: dead link \/gone\//);
});

test("a site that writes every address from the top of the domain on every page comes out its own way, and keeps its footer link to the star section", () => {
  const src = fresh("test-layer-rooted-src");
  fs.cpSync(base().out, src, { recursive: true });
  const each = (dir, fn) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) each(p, fn); else if (e.name.endsWith(".html")) fs.writeFileSync(p, fn(fs.readFileSync(p, "utf8"), path.relative(src, p).split(path.sep).join("/"))); } };
  const top = (v, dir) => { const u = path.posix.normalize(path.posix.join("/", dir, v)); return v.endsWith("/") && !u.endsWith("/") ? `${u}/` : u; };
  each(src, (h, f) => {
    const dir = f.includes("/") ? path.posix.dirname(f) : "";
    if (f === "404.html") h = h.replace(/<script>\(function \(\) \{ var m = location\.pathname[\s\S]*?<\/script>\n?/, "");
    h = h.replace(/((?:href|src|poster)=")([^"]*)"/g, (m, pre, v) => (!v || /^(#|\/|\?|[a-z][a-z0-9+.-]*:)/i.test(v) ? m : `${pre}${top(v, dir)}"`));
    // this site's footer carries the link to its star section
    return h.replace(/(<h3 class="footer-h">Company<\/h3>\s*<ul class="footer-list">[\s\S]*?)(<\/ul>)/, `$1<li><a href="${f === "index.html" ? "" : "/"}#feedback">Rate your experience</a></li>\n$2`);
  });
  assert.match(fs.readFileSync(path.join(src, "drain-cleaning/index.html"), "utf8"), /<link rel="stylesheet" href="\/styles\/styles\.css/, "the fixture copy writes addresses from the top");
  const b = build("test-layer-rooted", pages(), src);
  assert.equal(b.status, 0, b.stderr);
  for (const p of ["index.html", "drain-cleaning/index.html", "services/index.html", "about/index.html", "area/oakwood/index.html", "contact/index.html", "404.html"]) {
    const h = b.page(p);
    const loose = [...h.matchAll(/(?:href|src|poster)="([^"]*)"/g)].map((m) => m[1]).filter((v) => v && !/^(\/|#|\?|[a-z][a-z0-9+.-]*:)/i.test(v));
    assert.deepEqual(loose, [], `${p}: addresses that do not start at the top of the domain`);
    assert.match(h, /<link rel="stylesheet" href="\/styles\/pages\.css\?v=/, `${p} stylesheet`);
    assert.match(h, /<a href="\/area\/kettering\/">Kettering<\/a>/, `${p} menu`);
    assert.match(h, /<li><a href="\/#feedback">Rate your experience<\/a><\/li>/, `${p} footer link to the star section`);
  }
  assert.match(b.page("drain-cleaning/index.html"), /<img class="hero__media" src="\/images\/extra-1\.webp/);
  assert.match(b.page("area/oakwood/index.html"), /<nav class="crumbs" aria-label="Breadcrumb"><a href="\/">Home<\/a>/);
  // the same pages reach the sitemap as on a site with addresses by folder
  const map = [...b.page("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace("https://harborline-plumbing.example", ""));
  assert.ok(map.includes("/area/oakwood/") && map.includes("/drain-cleaning/") && map.includes("/"), map.join(" "));
  // a link to a page the site does not have, or to a part the home page does not have, stops the layer
  const page = path.join(src, "leak-repair/index.html"), was = fs.readFileSync(page, "utf8");
  fs.writeFileSync(page, was.replace("</main>", '<a href="/gone/">Gone</a></main>'));
  const dead = build("test-layer-rooted-dead", pages(), src);
  assert.notEqual(dead.status, 0);
  assert.match(dead.stderr, /leak-repair\/index\.html: dead link \/gone\//);
  fs.writeFileSync(page, was.replace("</main>", '<a href="/#nowhere">Nowhere</a></main>'));
  const part = build("test-layer-rooted-part", pages(), src);
  assert.notEqual(part.status, 0);
  assert.match(part.stderr, /leak-repair\/index\.html: \/#nowhere points at a part that is not on that page/);
});

test("a client's own pale site keeps its pale page tops, a top picture held in a picture element and its share card, and takes a picture beside its contact details", () => {
  const src = fresh("test-layer-pale-src");
  fs.cpSync(base().out, src, { recursive: true });
  const edit = (f, fn) => { const p = path.join(src, f), was = fs.readFileSync(p, "utf8"), now = fn(was); assert.notEqual(now, was, `${f} changed`); fs.writeFileSync(p, now); };
  // its own wash over a top picture is a pale colour: dark words on a light page top
  fs.appendFileSync(path.join(src, "styles/tokens.css"), "\n:root { --scrim-hero: linear-gradient(90deg, rgba(234,245,252,.97) 0%, rgba(234,245,252,.18) 100%); }\n");
  // a share card made to size on every page
  for (const f of ["index.html", "water-heater-repair/index.html", "drain-cleaning/index.html", "leak-repair/index.html"]) edit(f, (h) => h.replace(/(<meta property="og:image" content="[^"]*">)/, '$1\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">'));
  // top pictures held in a <picture> with a smaller file for phones, fetched early from the page head
  for (const [f, name] of [["leak-repair/index.html", "top-leak"], ["drain-cleaning/index.html", "top-drain"]]) {
    fs.copyFileSync(path.join(src, "images/owner-6.webp"), path.join(src, `images/${name}.webp`));
    edit(f, (h) => h.replace(/<section class="hero">\s*<img class="hero__media"[^>]*>\s*<span class="hero__scrim"[^>]*><\/span>/, `<section class="hero">\n<picture><source media="(max-width: 47.9375rem)" srcset="../images/${name}.webp?v=1"><img class="hero__media" src="../images/${name}.webp?v=1" alt="" width="1280" height="832" fetchpriority="high" decoding="async"></picture>\n<span class="hero__scrim" aria-hidden="true"></span>`)
      .replace("</title>", `</title>\n<link rel="preload" as="image" href="../images/${name}.webp?v=1" fetchpriority="high">`));
  }
  // no map and no area card on the home page: the areas are a row of the contact list
  edit("index.html", (h) => h.replace(/<div class="map">[\s\S]*?<\/div>\s*<a class="btn btn--ink map-link"[\s\S]*?<\/a>/, ""));
  const cfg = pages();
  cfg.services["leak-repair"].pic = { src: "images/top-leak.webp", alt: "A copper pipe joint." };   // the same picture the page already shows
  cfg.contact.side_pic = { src: "images/extra-1.webp", alt: "A cleared kitchen drain." };
  const b = build("test-layer-pale", cfg, src);
  assert.equal(b.status, 0, b.stderr);
  for (const p of ["about/index.html", "drain-cleaning/index.html", "leak-repair/index.html", "area/oakwood/index.html", "contact/index.html"]) assert.match(b.page(p), /<section class="hero hero--page hero--(plain|photo) hero--light">/, `${p}: a pale page top`);
  assert.match(fs.readFileSync(path.join(b.out, "styles/pages.css"), "utf8"), /\.hero--light\.hero--photo \.hero__scrim \{ background: var\(--scrim-hero-sm\); \}/);
  // the same picture: the <picture> stays as built and gets its words; nothing is added beside it
  const leak = b.page("leak-repair/index.html");
  assert.match(leak, /<picture><source media="\(max-width: 47\.9375rem\)" srcset="\.\.\/images\/top-leak\.webp\?v=1"><img class="hero__media" src="\.\.\/images\/top-leak\.webp\?v=1" alt="A copper pipe joint\."/);
  assert.equal(leak.split('class="hero__media"').length - 1, 1, "one top picture");
  assert.match(leak, /<link rel="preload" as="image" href="\.\.\/images\/top-leak\.webp/, "its early fetch stays");
  // another picture: it replaces the <picture>, and the page no longer fetches the old one early
  const drain = b.page("drain-cleaning/index.html");
  assert.ok(!drain.includes("<picture>") && !drain.includes("top-drain"), "the old top picture is gone");
  assert.match(drain, /<img class="hero__media" src="\.\.\/images\/extra-1\.webp/);
  // the share card stays on a page with a picture of its own
  assert.match(drain, /<meta property="og:image" content="https:\/\/harborline-plumbing\.example\/images\/owner-1\.webp">/);
  // the picture from pages.json sits beside the contact details
  assert.match(b.page("contact/index.html"), /<figure class="split__pic"><img src="\.\.\/images\/extra-1\.webp\?v=[0-9a-f]+" alt="A cleared kitchen drain\."/);
  // a site with light words on a dark page top is not marked
  assert.ok(!build("test-layer-pale-not", pages()).page("about/index.html").includes("hero--light"));
});

test("a site with its pages as name.html at the top, its styles inside each page and its search data in one block keeps all three, and keeps its home cards when asked", () => {
  const src = fresh("test-layer-flat-src");
  fs.cpSync(base().out, src, { recursive: true });
  const each = (dir, fn) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) each(p, fn); else if (e.name.endsWith(".html")) fs.writeFileSync(p, fn(fs.readFileSync(p, "utf8"), path.relative(src, p).split(path.sep).join("/"))); } };
  const top = (v, dir) => { const u = path.posix.normalize(path.posix.join("/", dir, v)); return v.endsWith("/") && !u.endsWith("/") ? `${u}/` : u; };
  // 1. every address from the top of the domain
  each(src, (h, f) => {
    const dir = f.includes("/") ? path.posix.dirname(f) : "";
    if (f === "404.html") h = h.replace(/<script>\(function \(\) \{ var m = location\.pathname[\s\S]*?<\/script>\n?/, "");
    return h.replace(/((?:href|src|poster)=")([^"]*)"/g, (m, pre, v) => (!v || /^(#|\/|\?|[a-z][a-z0-9+.-]*:)/i.test(v) ? m : `${pre}${top(v, dir)}"`));
  });
  // 2. each page a file at the top, linked by its name with no ending (the hidden review page keeps its folder)
  const moved = fs.readdirSync(src, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== "review" && fs.existsSync(path.join(src, e.name, "index.html"))).map((e) => e.name);
  assert.ok(moved.includes("drain-cleaning") && moved.includes("leak-repair"), moved.join(" "));
  for (const d of moved) { fs.renameSync(path.join(src, d, "index.html"), path.join(src, `${d}.html`)); fs.rmSync(path.join(src, d), { recursive: true }); }
  const css = ["tokens", "styles"].map((n) => fs.readFileSync(path.join(src, "styles", `${n}.css`), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("\.\.\/assets\//g, 'url("/assets/');
  const SERVICES = ["water-heater-repair", "drain-cleaning", "leak-repair"];
  each(src, (h, f) => {
    for (const d of moved) h = h.split(`"/${d}/"`).join(`"/${d}"`).split(`.example/${d}/"`).join(`.example/${d}"`);
    // 3. the styles inside the page
    h = h.replace(/<link rel="stylesheet" href="\/styles\/tokens\.css[^"]*">\s*<link rel="stylesheet" href="\/styles\/styles\.css[^"]*">/, () => `<style>\n${css}</style>`);
    // 4. the search data in one block
    const found = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>\n?/g)];
    if (found.length) {
      const graph = found.map((m) => { const o = JSON.parse(m[1]); delete o["@context"]; return o; });
      let first = true;
      h = h.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g, () => { if (!first) return ""; first = false; return `<script type="application/ld+json">\n${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2)}\n</script>\n`; });
    }
    // 5. a service page of this kind: chips above its trade line, its words in a plain section named details, and its
    //    first picture preloaded
    if (SERVICES.includes(f.replace(/\.html$/, ""))) {
      h = h.replace(/(<div class="wrap hero__grid">\s*<div class="reveal">\s*)(<p class="eyebrow">)/, '$1<ul class="pills"><li>Open Mon to Fri</li></ul>\n$2');
      h = h.replace('<section class="section section--paper">', '<section class="section" id="details">');
      h = h.replace("</head>", '<link rel="preload" as="image" href="/images/owner-1.webp">\n</head>');
    }
    // the home page's first card carries a mark, to tell the site's own cards from cards written again
    if (f === "index.html") { const at = h.indexOf('id="services"'); h = h.slice(0, at) + h.slice(at).replace(/<article class="card\b[^"]*"/, (m) => `${m} data-kept="1"`); }
    return h;
  });
  const srcPage = (p) => fs.readFileSync(path.join(src, p), "utf8");
  assert.match(srcPage("index.html"), /<a class="brand" href="\/"/, "the fixture's home link starts at the top");
  assert.doesNotMatch(srcPage("drain-cleaning.html"), /<link rel="stylesheet"/, "the fixture copy carries its styles inside the page");
  assert.match(srcPage("drain-cleaning.html"), /<ul class="pills">[\s\S]*<section class="section" id="details">/, "the fixture copy has the chips and the details section");

  const cfg = { ...pages(), homeCards: "keep" };
  cfg.services["leak-repair"].card_text = "Leaks found and *fixed*.";
  const b = build("test-layer-flat", cfg, src);
  assert.equal(b.status, 0, b.stderr);
  for (const f of ["services.html", "service-areas.html", "area-oakwood.html", "area-kettering.html", "about.html", "our-work.html", "reviews.html", "what-to-expect.html", "contact.html"]) assert.ok(fs.existsSync(path.join(b.out, f)), `${f} was not written`);
  for (const d of ["about", "area", "services"]) assert.ok(!fs.existsSync(path.join(b.out, d)), `a folder ${d}/ beside the pages at the top`);
  for (const p of ["index.html", "drain-cleaning.html", "services.html", "area-oakwood.html", "about.html", "contact.html"]) {
    const h = b.page(p);
    assert.doesNotMatch(h, /<link rel="stylesheet"/, `${p}: a stylesheet link on a site that carries its styles inside the page`);
    assert.match(h, /<style data-pages="[0-9a-f]+">/, `${p}: the layer's styles are not inside the page`);
    assert.match(h, /<a href="\/area-kettering">Kettering<\/a>/, `${p} menu`);
    assert.match(h, /<a href="\/about">/, `${p}: the link to About has an ending`);
    const loose = [...h.matchAll(/(?:href|src|poster)="([^"]*)"/g)].map((m) => m[1]).filter((v) => v && !/^(\/|#|\?|[a-z][a-z0-9+.-]*:)/i.test(v));
    assert.deepEqual(loose, [], `${p}: addresses that do not start at the top of the domain`);
    assert.doesNotMatch(h, /href="\/[a-z-]+\.html"/, `${p}: a link that names the file`);
  }
  // the sitemap names each page with no ending
  const map = [...b.page("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace("https://harborline-plumbing.example", ""));
  for (const u of ["/", "/drain-cleaning", "/services", "/area-oakwood", "/about"]) assert.ok(map.includes(u), `${u} is not in the sitemap: ${map.join(" ")}`);
  // the search data stays one block: the towns go into the business entry, and the page's own entries stay readable
  const blocks = (p) => [...b.page(p).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const home = blocks("index.html");
  assert.ok(Array.isArray(home[0]["@graph"]), "the home page's block is no longer one list");
  const biz = home.flatMap((o) => o["@graph"] || [o]).find((n) => n.telephone);
  assert.ok((biz.areaServed || []).some((a) => /Kettering/.test(a.name)), "the towns are not in the business entry");
  assert.ok(!blocks("drain-cleaning.html").flatMap((o) => o["@graph"] || [o]).some((n) => n["@type"] === "FAQPage"), "the questions are in the service page's search data");
  // the service page: the trail above its chips, the new words after its details section, its questions, its preload
  const svc = b.page("drain-cleaning.html");
  assert.match(svc, /<nav class="crumbs"[\s\S]*?<\/nav>\s*<ul class="pills">/, "the trail is not above the chips");
  assert.ok(svc.indexOf('<section class="section" id="details">') < svc.indexOf("How a clog is"), "the new words are not after the details section");
  assert.match(svc, /How long does a drain take\?/);
  assert.match(svc, /<link rel="preload" as="image" href="\/images\/owner-1\.webp">/, "the service page lost its own preload");
  // a new page does not preload a picture of the page it was built on
  for (const p of ["about.html", "services.html", "area-oakwood.html", "contact.html"]) assert.doesNotMatch(b.page(p), /<link rel="preload" as="image"/, `${p} preloads a picture it does not show`);
  // "homeCards": "keep" leaves the home page's cards alone; without it they are written again
  assert.match(b.page("index.html"), /data-kept="1"/, "the home page's own cards were replaced");
  assert.doesNotMatch(b.page("index.html"), /Leaks found and/, "card_text reached the home page's own card");
  // card_text words the card on the pages the layer writes
  assert.match(b.page("services.html"), /<h3>Leak repair<\/h3><p>Leaks found and <em>fixed<\/em>\.<\/p>/i);
  const again = build("test-layer-flat-cards", pages(), src);
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.page("index.html"), /data-kept="1"/, "without keep, the home page's cards are the layer's");
});

test("a client's older pages are replaced at their own addresses, with his own stylesheet, a photo page in full rows, cards of one kind to a row and two short reviews side by side", () => {
  const src = fresh("test-layer-older-src");
  fs.cpSync(base().out, src, { recursive: true });
  // the site already has an About page, a photo page and a town page of its own, at its own addresses
  const OLD = ["about", "photos", "plumbing-kettering-oh"];
  for (const d of OLD) { fs.mkdirSync(path.join(src, d), { recursive: true }); fs.writeFileSync(path.join(src, d, "index.html"), "<!doctype html><title>old</title><p>an older page</p>"); }
  // and the last card on its home page carries no list of points
  const homeFile = path.join(src, "index.html");
  const home = fs.readFileSync(homeFile, "utf8"), at = home.indexOf("<h3>Leak repair</h3>");
  assert.ok(at > 0, "the fixture's home page has a Leak repair card");
  fs.writeFileSync(homeFile, home.slice(0, at) + home.slice(at).replace(/<ul class="ticks">[\s\S]*?<\/ul>/, ""));

  const shot = (n, dir = "images", name = `owner-${n}`) => ({ src: `${dir}/${name}.webp`, alt: `Job photo ${name}.`, cap: `Job ${name}` });
  const cfg = () => {
    const c = pages();
    c.css = "own.css";
    c.replaces = OLD.map((d) => `${d}/index.html`);
    c.areas[0].page = "plumbing-kettering-oh";
    c.work = { page: "photos", description: "Photos of plumbing jobs by Harborline in Dayton, OH.", sub: "Photos from our own jobs.",
      shots: [1, 2, 3, 4, 5, 6, 7].map((n) => shot(n)),
      more: [{ eyebrow: "One job", h2: "A heater, *start to finish*", intro: ["The old tank, the new one going in, then the finished job."], shots: [1, 2, 3].map((n) => shot(n, "images", `extra-${n}`)) }],
      faq: [{ q: "Are these your own jobs?", a: "Yes. Every photo here is from one of our jobs." }] };
    c.reviews.items = [...REVIEWS, { by: "Sam", when: "Apr 2026", text: "They came the same day and fixed it. Thank you." }];
    c.about.reviews = ["Derek", "Sam"];   // 100 letters beside 47: under two thirds, but a line apart at most
    return c;
  };
  const prep = (dir) => {
    for (const n of [2, 3]) fs.copyFileSync(path.join(base().out, "images/owner-6.webp"), path.join(dir, `pics/extra-${n}.webp`));
    fs.writeFileSync(path.join(dir, "own.css"), ".own-rule { color: red; }\n");
  };

  // without "replaces" the layer will not write over a page the site already has
  const kept = cfg(); delete kept.replaces;
  const k = build("test-layer-older-kept", kept, src, prep);
  assert.notEqual(k.status, 0);
  assert.match(k.stderr, /the site already has (about|photos|plumbing-kettering-oh)\/index\.html/);
  // and "replaces" has to name a page the site has
  const wrong = cfg(); wrong.replaces = [...wrong.replaces, "gallery/index.html"];
  const w = build("test-layer-older-wrong", wrong, src, prep);
  assert.notEqual(w.status, 0);
  assert.match(w.stderr, /"replaces" in pages\.json names gallery\/index\.html, and the site has no such page/);

  const b = build("test-layer-older", cfg(), src, prep);
  assert.equal(b.status, 0, b.stderr);
  // the three pages are the layer's now, at the addresses they had
  for (const d of OLD) assert.doesNotMatch(b.page(`${d}/index.html`), /an older page/, `${d}: the older page is still there`);
  assert.match(b.page("plumbing-kettering-oh/index.html"), /<h1[^>]*>[\s\S]*?Kettering/);
  assert.ok(!fs.existsSync(path.join(b.out, "area/kettering")), "the town page was also written at the layer's own address");
  assert.ok(fs.existsSync(path.join(b.out, "area/oakwood/index.html")), "a town with no address of its own keeps the layer's");
  assert.ok(!fs.existsSync(path.join(b.out, "our-work")), "the photo page was also written at the layer's own address");
  const homeOut = b.page("index.html");
  assert.match(homeOut, /<a href="plumbing-kettering-oh\/">Kettering<\/a>/, "the menu links the town at its own address");
  assert.match(homeOut, /<a href="photos\/">Our work<\/a>/, "the menu links the photo page at its own address");
  const map = b.page("sitemap.xml");
  for (const u of ["/plumbing-kettering-oh/", "/photos/", "/about/"]) assert.match(map, new RegExp(`<loc>https://harborline-plumbing\\.example${u}</loc>`), `${u} is not in the sitemap`);
  assert.doesNotMatch(map, /our-work|area\/kettering/);
  // his own stylesheet closes the layer's
  assert.match(fs.readFileSync(path.join(b.out, "styles/pages.css"), "utf8"), /this client's own \(own\.css\)[\s\S]*\.own-rule \{ color: red; \}\s*$/);
  // the photo page: 7 photos as a row of four and a row of three, then the second set as a row of three under its own
  // heading, then its questions (and their search data)
  const photos = b.page("photos/index.html");
  const rows = [...photos.matchAll(/<div class="gallery g12 g12--pairs">([\s\S]*?)\n<\/div>/g)].map((m) => [...m[1].matchAll(/<figure class="shot reveal (s\d+)"/g)].map((x) => x[1]).join(" "));
  assert.deepEqual(rows, ["s3 s3 s3 s3 s4 s4 s4", "s4 s4 s4"]);
  assert.match(photos, /<p class="eyebrow">One job<\/p><h2>A heater, <em>start to finish<\/em><\/h2>/);
  assert.match(photos, /Are these your own jobs\?/);
  assert.doesNotMatch(photos, /"@type": "FAQPage"/);
  // cards: the two with a list of points share a row, the one without stands in its own
  const cards = [...b.page("services/index.html").matchAll(/<article class="card[^"]*? (s\d+)"[^>]*>([\s\S]*?)<\/article>/g)].map((m) => `${m[1]}${/<ul class="ticks">/.test(m[2]) ? "+" : "-"}`);
  assert.deepEqual(cards, ["s6+", "s6+", "s12-"]);
  // the short pair of reviews stands side by side on About
  const about = b.page("about/index.html");
  assert.ok(about.includes("They came the same day and fixed it. Thank you.") && about.includes("showed me what was down there."), "the pair of reviews is not on About");
});

test("cards with icons, not pictures, keep their icons on every page, and a call card that closes the home page's cards stays at their end", () => {
  const src = fresh("test-layer-icons-src");
  fs.cpSync(base().out, src, { recursive: true });
  // an older home page: each service card carries an icon where today's carry a picture, and the grid ends in a call card
  const homeFile = path.join(src, "index.html");
  let home = fs.readFileSync(homeFile, "utf8");
  const ICON = (n) => `<span class="card__icon" aria-hidden="true"><svg viewBox="0 0 24 24" data-icon="${n}"><path d="M2 2h20"/></svg></span>`;
  let n = 0;
  home = home.replace(/<article class="card card--media reveal( s\d+)" style="([^"]*)">\s*<figure class="card__media">[\s\S]*?<\/figure>\s*<div class="card__body">([\s\S]*?)<\/div>\s*<\/article>/g,
    (m, span, style, inner) => `<article class="card reveal${span}" style="${style}">\n${ICON(++n)}\n${inner}\n</article>`);
  assert.equal(n, 3, "the fixture's home page has three picture cards");
  const CALL = `<div class="card card--dark s4"><h3>Got a job?</h3><p>Call and tell us what needs doing.</p></div>`;
  home = home.replace(/(<\/article>)(\s*<\/div>\s*<div class="card card--dark card--band)/, `$1\n${CALL}$2`);
  assert.ok(home.includes(CALL), "the call card went into the fixture's grid");
  fs.writeFileSync(homeFile, home);

  // told to keep the home cards, the layer leaves them as built, call card included
  const k = build("test-layer-icons-kept", { ...pages(), homeCards: "keep" }, src);
  assert.equal(k.status, 0, k.stderr);
  assert.ok(k.page("index.html").includes(CALL), "the kept home page lost its call card");
  // two cards that are no service: a grid the layer does not know
  const two = fresh("test-layer-icons-two");
  fs.cpSync(src, two, { recursive: true });
  fs.writeFileSync(path.join(two, "index.html"), home.replace(CALL, CALL + "\n" + CALL));
  const t2 = build("test-layer-icons-two-out", pages(), two);
  assert.notEqual(t2.status, 0);
  assert.match(t2.stderr, /more than one card that is not a service: add "homeCards": "keep"/);

  const b = build("test-layer-icons", pages(), src);
  assert.equal(b.status, 0, b.stderr);
  // the home page's cards are written again with their icons, and the call card closes them: the three services
  // carry a list of points and share a row, the call card has none and stands in its own
  const homeOut = b.page("index.html");
  const grid = /<div class="cards g12">([\s\S]*?)\n<\/div>/.exec(homeOut)[1];
  assert.deepEqual([...grid.matchAll(/data-icon="(\d)"/g)].map((m) => m[1]), ["1", "2", "3"], "the home page's cards lost their icons");
  assert.deepEqual([...grid.matchAll(/<(?:article|div) class="card[^"]*? (s\d+)"/g)].map((m) => m[1]), ["s4", "s4", "s4", "s12"]);
  assert.ok(grid.trimEnd().endsWith(`<div class="card card--dark s12"><h3>Got a job?</h3><p>Call and tell us what needs doing.</p></div>`), "the call card does not close the home page's cards");
  // and the cards the layer writes carry each service's own icon: with their points on Services, without on About
  for (const pg of ["services/index.html", "about/index.html"]) {
    const icons = [...b.page(pg).matchAll(/<article class="card reveal[^"]*"[^>]*>\s*<span class="card__icon" aria-hidden="true"><svg viewBox="0 0 24 24" data-icon="(\d)">/g)].map((m) => m[1]);
    assert.deepEqual(icons, ["1", "2", "3"], `${pg}: the service cards do not carry their icons`);
  }
  // a service page shows the other two services (the next one first), each with its own icon
  const others = [...b.page("drain-cleaning/index.html").matchAll(/data-icon="(\d)"/g)].map((m) => m[1]);
  assert.deepEqual(others, ["3", "1"]);
});

test("an e-mail link written in pages.json carries Cloudflare's leave-alone markers, like the sites' own e-mail links; other links do not", () => {
  // without the markers Cloudflare rewrites the address and adds its own script to the page
  const cfg = pages();
  cfg.about.sections[0].p.push("Write to [hello@harborline.example](mailto:hello@harborline.example) or see [our services](services/).");
  const b = build("test-layer-email", cfg);
  assert.equal(b.status, 0, b.stderr);
  const about = b.page("about/index.html");
  assert.ok(about.includes('<!--email_off--><a href="mailto:hello@harborline.example">hello@harborline.example</a><!--/email_off-->'), "the e-mail link is marked");
  assert.match(about, /see <a href="[^"]*services\/">our services<\/a>\./, "a page link is written as before");
});

test("an area in another state carries that state's letters, and a whole state is named alone, on its page, in the area list and in the search data", () => {
  const cfg = pages();
  cfg.areas[0] = { ...cfg.areas[0], st: "IN" };
  cfg.areas[1] = { ...town("Rhode Island", "rhode-island", 31, "Interstate 195", "Derek"), description: "Plumbing in Rhode Island from Harborline Plumbing & Drain.", st: "RI", ld_type: "State" };
  const b = build("test-layer-states", cfg);
  assert.equal(b.status, 0, b.stderr);
  const lds = (p) => [...b.page(p).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const ri = b.page("area/rhode-island/index.html");
  assert.match(ri, /<title>Plumbing in Rhode Island \| Harborline Plumbing &amp; Drain<\/title>/);
  assert.match(ri, /<h1[^>]*>Plumbing in Rhode Island<\/h1>/);
  assert.deepEqual(lds("area/rhode-island/index.html").find((o) => o["@type"] === "Service").areaServed, { "@type": "State", name: "Rhode Island" });
  assert.deepEqual(lds("area/kettering/index.html").find((o) => o["@type"] === "Service").areaServed, { "@type": "City", name: "Kettering, IN" });
  const list = b.page("service-areas/index.html");
  assert.match(list, />Kettering, IN<\/a><\/h2>/);
  assert.match(list, />Rhode Island<\/a><\/h2>/);
  assert.doesNotMatch(list + ri, /Rhode Island, (RI|OH)/);
  const names = lds("service-areas/index.html").find((o) => o["@type"] === "ItemList").itemListElement.map((x) => x.name);
  assert.deepEqual(names, ["Kettering, IN", "Rhode Island"]);
});

test("the shop's own town with a page of its own is named once in the search data", () => {
  const cfg = pages();
  cfg.areas.unshift(town("Dayton", "dayton", 2, "Main Street", "Priya"));
  const b = build("test-layer-own-town", cfg);
  assert.equal(b.status, 0, b.stderr);
  const lds = (p) => [...b.page(p).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => { const o = JSON.parse(m[1]); return o["@graph"] || [o]; });
  const names = (o) => o.areaServed.map((a) => a.name);
  assert.deepEqual(names(lds("index.html").find((o) => o.telephone)), ["Dayton, OH", "Kettering, OH", "Oakwood, OH"]);
  assert.deepEqual(names(lds("drain-cleaning/index.html").find((o) => o["@type"] === "Service")), ["Dayton, OH", "Kettering, OH", "Oakwood, OH"]);
});

test("a service's own picture leaves the home page's photos alone while the service cards show icons, not pictures", () => {
  const src = fresh("test-layer-one-pic-src");
  fs.cpSync(base().out, src, { recursive: true });
  const homeFile = path.join(src, "index.html");
  let n = 0;
  const home = fs.readFileSync(homeFile, "utf8").replace(/<article class="card card--media reveal( s\d+)" style="([^"]*)">\s*<figure class="card__media">[\s\S]*?<\/figure>\s*<div class="card__body">([\s\S]*?)<\/div>\s*<\/article>/g,
    (m, span, style, inner) => `<article class="card reveal${span}" style="${style}">\n<span class="card__icon" aria-hidden="true"><svg viewBox="0 0 24 24" data-icon="${++n}"><path d="M2 2h20"/></svg></span>\n${inner}\n</article>`);
  assert.equal(n, 3, "the fixture's home page has three picture cards");
  fs.writeFileSync(homeFile, home);
  const shots = (h) => [...h.matchAll(/<figure class="shot[^"]*"[^>]*>[\s\S]*?<\/figure>/g)].map((m) => (/src="([^"?]+)/.exec(m[0]) || [])[1]);
  const before = shots(home);
  assert.ok(before.length >= 2, "the fixture's home page has photos");
  const cfg = pages();
  cfg.services["leak-repair"].pic = { src: before[0], alt: "A repaired pipe." };   // one service with its own picture: the cards stay icon cards
  const b = build("test-layer-one-pic", cfg, src);
  assert.equal(b.status, 0, b.stderr);
  assert.deepEqual(shots(b.page("index.html")), before);
  assert.match(b.page("leak-repair/index.html"), new RegExp(before[0].replace(/[.]/g, "\\.")), "the service page shows its picture");
});

test("title, h1 and pills in pages.json word a service page's top and the home page's top, and everything left out stays as built", () => {
  const plain = build("test-layer-top-before", pages());
  assert.equal(plain.status, 0, plain.stderr);
  const cfg = pages();
  cfg.home = { title: "Plumber in Dayton, OH: Drains & Water Heaters | Harborline Plumbing & Drain", h1: "*Plumber* in Dayton, OH", pills: ["Open Mon to Fri", "Drains & water heaters"] };
  cfg.services["drain-cleaning"] = { ...cfg.services["drain-cleaning"], title: "Clogged Drain Cleaning in Dayton, OH | Harborline Plumbing & Drain", h1: "Clogged Drain *Cleaning* in Dayton, OH", pills: ["Kitchen, bath & basement"] };
  const b = build("test-layer-top", cfg);
  assert.equal(b.status, 0, b.stderr);
  const pick = (h, re) => (re.exec(h) || [])[1];
  const top = (h) => h.slice(h.search(/<main\b/), h.search(/<\/h1>/));   // the page's own part down to the headline
  for (const [p, title, h1, pills] of [
    ["index.html", "Plumber in Dayton, OH: Drains &amp; Water Heaters | Harborline Plumbing &amp; Drain", "<em>Plumber</em> in Dayton, OH", ["Open Mon to Fri", "Drains &amp; water heaters"]],
    ["drain-cleaning/index.html", "Clogged Drain Cleaning in Dayton, OH | Harborline Plumbing &amp; Drain", "Clogged Drain <em>Cleaning</em> in Dayton, OH", ["Kitchen, bath &amp; basement"]],
  ]) {
    const h = b.page(p);
    assert.equal(pick(h, /<title>([^<]*)<\/title>/), title, `${p} title`);
    assert.equal(pick(h, /<meta property="og:title" content="([^"]*)"/), title, `${p} share title`);
    assert.equal(pick(h, /<h1[^>]*>([\s\S]*?)<\/h1>/), h1, `${p} headline`);
    assert.equal(h.split("<h1").length - 1, 1, `${p} has one headline`);
    assert.deepEqual([...top(h).matchAll(/<ul class="pills">([\s\S]*?)<\/ul>/g)].map((m) => [...m[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => x[1])), [pills], `${p} short lines, once`);
    assert.ok(top(h).indexOf('<ul class="pills">') < top(h).indexOf('<p class="eyebrow">'), `${p}: the short lines stand above the line over the headline`);
  }
  // the page keeps its description, and the menus, the trail and the cards keep the service's own name
  const drain = b.page("drain-cleaning/index.html");
  assert.match(drain, /<meta name="description" content="Drain cleaning in Dayton, OH from Harborline Plumbing &amp; Drain\.">/);
  assert.match(drain, /<a href="\.\.\/drain-cleaning\/">Drain cleaning<\/a>/i);
  assert.match(b.page("services/index.html"), /<h3>Drain cleaning<\/h3>/i);
  assert.doesNotMatch(b.page("services/index.html"), /Clogged/);
  // every page that was given nothing comes out byte for byte as before
  for (const p of ["leak-repair/index.html", "water-heater-repair/index.html", "services/index.html", "about/index.html", "area/kettering/index.html", "contact/index.html", "sitemap.xml", "404.html"]) assert.equal(b.page(p), plain.page(p), `${p} changed`);
});

test("short lines replace the ones a page has, and stand above the headline of a page that has none", () => {
  const src = fresh("test-layer-pills-src");
  fs.cpSync(base().out, src, { recursive: true });
  const file = path.join(src, "leak-repair/index.html");
  const was = fs.readFileSync(file, "utf8");
  const without = was.replace(/<ul class="pills">[\s\S]*?<\/ul>\s*/g, "");
  const list = (words) => `<ul class="pills"><li>${words}</li></ul>`;
  const tops = (h) => { const a = h.search(/<main\b/); return h.slice(a, a + h.slice(a).search(/<h1\b/)).split('<ul class="pills">').length - 1; };
  for (const [name, html] of [["none", without], ["one", without.replace('<p class="eyebrow">', `${list("The old line")}\n<p class="eyebrow">`)]]) {
    fs.writeFileSync(file, html);
    const cfg = pages();
    cfg.services["leak-repair"].pills = ["Copper, PEX & galvanized"];
    const b = build(`test-layer-pills-${name}`, cfg, src);
    assert.equal(b.status, 0, b.stderr);
    const h = b.page("leak-repair/index.html");
    assert.equal(tops(h), 1, name);
    assert.match(h, /<ul class="pills"><li>Copper, PEX &amp; galvanized<\/li><\/ul>\s*<p class="eyebrow">/, name);
    assert.doesNotMatch(h, /The old line/, name);
  }
});

test("a home page with no stars, because no Google page of his is live, gets a Reviews page with no button to them", () => {
  const src = path.join(fresh("test-layer-nostars-src"), "base");
  fs.cpSync(base().out, src, { recursive: true });
  const file = path.join(src, "index.html"), whole = fs.readFileSync(file, "utf8");
  const none = whole.replace(/<section class="section section--paper" id="feedback">[\s\S]*?<\/section>\n/, "").replace(/ *<div class="actions"><a class="btn btn--accent" href="#feedback">[^<]*<\/a><\/div>\n/, "");
  assert.doesNotMatch(none, /#feedback|id="feedback"/, "the test's own home page still has the stars");
  fs.writeFileSync(file, none);
  const b = build("test-layer-nostars", pages(), src);
  assert.equal(b.status, 0, b.stderr);
  assert.doesNotMatch(b.page("reviews/index.html"), /#feedback|Rate your experience/);
  assert.match(b.page("reviews/index.html"), /Our water heater quit on a cold morning/);
  // with the stars on his home page the button is there
  const w = build("test-layer-stars", pages());
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.page("reviews/index.html"), /<a class="btn btn--accent" href="\.\.\/#feedback">Rate your experience<\/a>/);
});

test("a service page takes a box with the reviews it asks for, and the layer stops when it already shows one or when two customers share the name", () => {
  const box = (h) => [...h.matchAll(/<blockquote class="review[^"]*"[^>]*>[\s\S]*?<p>&ldquo;([\s\S]*?)&rdquo;<\/p>[\s\S]*?<b>([^<]*)<\/b>/g)].map((m) => [m[2], m[1]]);
  // the fixture's service pages may carry a review of their own: this one is given to the layer without
  const src = fresh("test-layer-svc-review-src");
  fs.cpSync(base().out, src, { recursive: true });
  const file = path.join(src, "leak-repair/index.html");
  const bare = fs.readFileSync(file, "utf8").replace(/<blockquote class="review[\s\S]*?<\/blockquote>/g, "");
  fs.writeFileSync(file, bare);

  const cfg = pages();
  cfg.services["leak-repair"].reviews = ["Priya"];
  const b = build("test-layer-svc-review", cfg, src);
  assert.equal(b.status, 0, b.stderr);
  const leak = b.page("leak-repair/index.html");
  assert.deepEqual(box(leak), [["Priya", REVIEWS[2].text]]);
  assert.match(leak, /<h2>What customers <em>say<\/em><\/h2>/);
  assert.ok(leak.indexOf("What customers <em>say</em>") < leak.indexOf("Other <em>services</em>"), "the box stands before the other services");
  for (const m of leak.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) assert.doesNotMatch(m[1], /review|rating/i);

  // its own heading
  const named = pages();
  named.services["leak-repair"].reviews = ["Priya"];
  named.services["leak-repair"].reviews_h2 = "About a leak we *fixed*";
  const n = build("test-layer-svc-review-h2", named, src);
  assert.equal(n.status, 0, n.stderr);
  assert.match(n.page("leak-repair/index.html"), /<h2>About a leak we <em>fixed<\/em><\/h2>/);

  // a page that already shows a review
  fs.writeFileSync(file, bare.replace("</main>", '<section class="section section--dark"><div class="wrap"><blockquote class="review s12"><p>&ldquo;Fast and tidy.&rdquo;</p></blockquote></div></section>\n</main>'));
  const twice = build("test-layer-svc-review-twice", cfg, src);
  assert.notEqual(twice.status, 0);
  assert.match(twice.stderr, /leak-repair\/index\.html: pages\.json gives this page "reviews" and it already shows one/);
  fs.writeFileSync(file, bare);

  // two customers with one first name: the name alone stops, name and month picks the one that is meant
  const two = pages();
  two.reviews.items = [...REVIEWS, { by: "Priya", when: "May 2026", text: "They found the leak behind our shower wall and fixed it the same week." }];
  two.about.reviews = ["Derek"];
  two.services["leak-repair"].reviews = ["Priya"];
  const unsure = build("test-layer-svc-review-two", two, src);
  assert.notEqual(unsure.status, 0);
  assert.match(unsure.stderr, /2 reviews in reviews\.items go by that name: ask by name and month \("Priya, Mar 2026" or "Priya, May 2026"\)/);
  two.services["leak-repair"].reviews = ["Priya, May 2026"];
  const sure = build("test-layer-svc-review-may", two, src);
  assert.equal(sure.status, 0, sure.stderr);
  assert.deepEqual(box(sure.page("leak-repair/index.html")), [["Priya", "They found the leak behind our shower wall and fixed it the same week."]]);

  // a name no review carries
  const gone = pages();
  gone.services["leak-repair"].reviews = ["Zoe"];
  const g = build("test-layer-svc-review-gone", gone, src);
  assert.notEqual(g.status, 0);
  assert.match(g.stderr, /asks for a review by Zoe that is not in reviews\.items/);
});
