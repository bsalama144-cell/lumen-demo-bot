// The AI picture library (Baraa, 2026-11-09: logos and pictures on every demo, still free). Cloudflare's free 10,000
// neurons a day is the only recurring free image allowance left, so every service and hero picture drawn for a demo is
// kept and used again for a later demo in the same trade whose service has the same name; the allowance then goes to
// logos and to pictures nobody has drawn yet. Pictures only, never logos (a logo carries one business's name).
// Lives in its own branch, library (index.json plus <family>/<id>.webp), never in the demos branch: anything there can
// reach the public site with a deploy. The ship job checks it out beside the demos and pushes it back in Save demo.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// trade families: a picture is reused inside its family (a "Roof cleaning" picture from a pressure washer is not a
// roofer's "Roof repair"). The family named first in the trade line wins ("Pressure washing & pool decks" is pressure)
const FAMILIES = [
  ["junk", /junk|haul|debris|clean ?out|dumpster|demolition/],
  ["tree", /\btree|stump|arbor/],
  ["pool", /\bpool|\bspa\b|hot tub/],
  ["pressure", /pressure|power wash|soft wash|exterior clean|house wash|roof clean|window clean|gutter clean|bin clean|trash bin/],
  ["lawn", /lawn|mow|turf|\bsod\b|landscap|garden|mulch|hardscap|yard|snow/],
  ["plumbing", /plumb|drain|sewer|water heater|septic|hydro ?jet|pipe/],
  ["electrical", /electric|solar|generator|lighting|ev charger|wiring/],
  ["hvac", /hvac|heating|cooling|air condition|\bac\b|furnace|\bducts?\b|ductwork|chimney|heat pump/],
  ["roofing", /roof|gutter|siding/],
  ["painting", /paint/],
  ["cleaning", /clean|maid|janitor|carpet|upholster/],
  ["auto", /auto|\bcar\b|cars|tow|truck|mechanic|tint|wrap|detail|tire|roadside|vehicle/],
  ["moving", /moving|mover/],
  ["pest", /pest|exterminat|termite|rodent/],
  ["appliance", /appliance|refrigerat|washer|dryer/],
  ["home", /handyman|repair|remodel|carpent|drywall|floor|tile|cabinet|kitchen|bath|construct|deck|fence|home improvement|concrete|mason|window|door|glass/],
];
export const family = (text) => {
  const t = String(text || "").toLowerCase();
  let best = ["general", Infinity];
  for (const [name, re] of FAMILIES) { const at = t.search(re); if (at >= 0 && at < best[1]) best = [name, at]; }
  return best[0];
};

const STOP = new Set(["and", "the", "a", "an", "of", "for", "to", "in", "on", "with", "your", "our", "at", "by", "or", "service", "services", "work", "job", "jobs"]);
// the words that carry a service's name, singular, lower case: "Junk Removal & Hauling" is junk, removal, hauling
export const words = (title) => [...new Set(String(title || "").toLowerCase().replace(/&/g, " ").replace(/[^a-z ]+/g, " ").split(/\s+/)
  .filter((w) => w.length > 1 && !STOP.has(w)).map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)))].sort();

// the same service: the same words, or two of three alike ("house washing" and "house soft washing"); one shared word
// is never enough ("gutter cleaning" is not "window cleaning")
const same = (a, b) => {
  const A = new Set(a), shared = b.filter((w) => A.has(w)).length;
  return shared === a.length && shared === b.length || (shared >= 2 && shared / new Set([...a, ...b]).size >= 0.66);
};

export function load(dir) {
  const file = path.join(dir, "index.json");
  let index = [];
  try { index = JSON.parse(fs.readFileSync(file, "utf8")); } catch { index = null; }
  return { dir, file, index, fresh: index === null, added: 0 };
}

// drawn pictures that show nothing of their trade, never used again: a machine that does not exist, drawn as the tools of
// a mobile auto glass shop
const WRONG = new Set(["82c9e9263614"]);

// a picture from the library for this service (or, at the top of the page and in the about section, for this trade), or
// null; `pick` spreads the matches over demos, `used` keeps one demo from showing the same picture twice. Every kind goes
// by the name, never by the family alone: on 2026-12-22 a diesel shop's about section showed buckets of plaster, because
// "repair" had put it in the family of a drywall picture
export function match(lib, fam, kind, title, pick, used) {
  const w = words(title);
  if (!lib.index || !w.length) return null;
  const ok = (e) => e.kind === kind && !WRONG.has(e.id) && !used.has(e.id) && fs.existsSync(path.join(lib.dir, e.file));
  let hits = lib.index.filter((e) => ok(e) && e.family === fam && same(w, e.words));
  // named the same in two or more words, it is the same picture in any family ("Gutter cleaning", "Snow removal")
  if (!hits.length && w.length >= 2) hits = lib.index.filter((e) => ok(e) && e.words.join(" ") === w.join(" "));
  return hits.length ? hits[pick % hits.length] : null;
}

export function add(lib, fam, kind, title, scene, src, from) {
  if (!lib.index) lib.index = [];
  const buf = fs.readFileSync(src);
  const id = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 12);
  if (lib.index.some((e) => e.id === id)) return null;
  const file = `${fam}/${id}.webp`;
  fs.mkdirSync(path.join(lib.dir, fam), { recursive: true });
  fs.writeFileSync(path.join(lib.dir, file), buf);
  const e = { id, family: fam, kind, title: String(title).slice(0, 80), words: words(title), scene: String(scene || "").slice(0, 240), file, from, date: new Date().toISOString().slice(0, 10) };
  lib.index.push(e);
  lib.added++;
  return e;
}

export function save(lib) {
  if (!lib.index || (!lib.added && !lib.fresh)) return;
  fs.mkdirSync(lib.dir, { recursive: true });
  fs.writeFileSync(lib.file, JSON.stringify(lib.index, null, 1) + "\n");
}

// the first time: the AI pictures already on saved demos (service cards and heroes), with the card titles they carry
const unesc = (s) => s.replace(/&middot;/g, "·").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/<[^>]+>/g, "").trim();
export function seed(lib, demosDir) {
  if (!fs.existsSync(demosDir)) return 0;
  let n = 0;
  for (const slug of fs.readdirSync(demosDir).sort()) {
    if (/^(test|zz|_)/.test(slug)) continue;
    const page = path.join(demosDir, slug, "index.html");
    if (!fs.existsSync(page)) continue;
    const html = fs.readFileSync(page, "utf8");
    // the hero's eyebrow is the trade line; the page title is the fallback
    const tradeText = unesc((html.match(/<p class="eyebrow">([^<]*)/) || [])[1] || "") || unesc((html.match(/<title>([^<]*)<\/title>/) || [])[1] || "");
    const fam = family(tradeText);
    for (const m of html.matchAll(/src="images\/(svc-\d+\.webp)(?:\?v=[0-9a-f]+)?"[\s\S]{0,500}?<h3>([^<]{2,80})<\/h3>/g)) {
      const src = path.join(demosDir, slug, "images", m[1]);
      if (fs.existsSync(src) && add(lib, fam, "svc", unesc(m[2]), "", src, slug)) n++;
    }
    if (/class="hero__media" src="images\/hero\.webp(?:\?v=[0-9a-f]+)?"/.test(html)) {
      const src = path.join(demosDir, slug, "images", "hero.webp");
      if (fs.existsSync(src) && add(lib, fam, "hero", tradeText.split("|")[0], "", src, slug)) n++;
    }
  }
  return n;
}
