// One real photo shows once on a page (Baraa, 2026-11-10: "never use a photo more than once"). The sections take photos
// in page order: the hero, the service cards, the work gallery, then the about section. A section left without a photo
// gets an AI or library picture (aiart.mjs) where a picture of the trade can stand in: the hero, a service card, the
// about section. The work gallery is the business's own jobs, so it only ever shows real photos; with fewer than 2 left
// it is left out, since a drawn picture there would pass off a job they never did.
// aiart.mjs and fill.mjs both read the answer through these, so what gets drawn is exactly what the page leaves empty.

// the photos that never show in a photo spot: not real photos of the business or its work, crooked, the logo (it goes in
// the header), or carrying another company's name. Owners' Google pages often hold other companies' photos: on 2026-12-22
// two demos of the last 33 had another shop's truck in the about section, its name and phone number readable
export const ANOTHER_COMPANY = "another company";
export const othersPhotos = (A) => (A.lettering || []).filter((x) => x.whose === ANOTHER_COMPANY);
export const offPhotos = (A) => new Set([...A.skip_photos, ...(A.crooked || []), ...othersPhotos(A).map((x) => x.photo), ...(A.logo_photo ? [A.logo_photo] : [])]);

// the hero's real photo, when it keeps one (a before and after collage never heads the page; fill.mjs may then put in a
// wide photo nothing else uses)
export const heroPhoto = (A) => (A.hero.photo && !(A.collages || []).includes(A.hero.photo) ? A.hero.photo : 0);

// which service cards keep their own real photo: not the hero's, and not one an earlier card already shows
export function serviceOwn(A, hero = heroPhoto(A)) {
  const taken = new Set(hero ? [hero] : []);
  return A.services.items.map((it) => {
    const own = !!it.photo && !taken.has(it.photo);
    if (it.photo) taken.add(it.photo);
    return own;
  });
}

// when the service cards show icons (a picture is missing for one of them, and one empty picture box reads as a missing
// photo), the real photos picked for the services are not thrown away: each becomes a gallery tile under its service's
// name. On 2026-11-10 a demo built while the AI allowance was used up left three good job photos off the page this way
export const serviceTiles = (A, own) => A.services.items.filter((it, i) => own[i])
  .map((it) => ({ photo: it.photo, title: it.title, detail: "", alt: it.title, before_after: false }));

// the work tiles and the about photos left once the hero and the service cards have taken theirs. Real photos go as far
// as they can before a drawn picture is needed: the about section keeps one of its own picks the gallery does not show,
// else takes one from a gallery that can spare it (3 or more tiles); the gallery shows up to 8 tiles, and with fewer
// than 2 it is left out and its photos go to the about section. more: tiles added after the work tiles (serviceTiles)
export function laterPhotos(A, taken, more = []) {
  const seen = new Set(taken);
  const tiles = [];
  for (const x of [...A.work.tiles, ...more]) if (x.photo && !seen.has(x.photo)) { seen.add(x.photo); tiles.push(x); }
  const picks = [[A.about.photo, A.about.alt], [A.about.photo2, A.about.alt2]]
    .filter(([n], i, all) => n && !taken.includes(n) && all.findIndex(([m]) => m === n) === i);
  const inGallery = (n) => tiles.some((x) => x.photo === n);
  let mine = picks.filter(([n]) => !inGallery(n));
  if (!mine.length && tiles.length >= 3) {
    // no pick of its own: the gallery's last job photo, never a before and after (the gallery is where that reads right).
    // An answer with no lettering list is from before 2026-12-23: a client site rebuilt from it keeps its photos in place
    const spare = A.lettering ? tiles.filter((x) => !x.before_after).at(-1) : null;
    const p = picks.find(([n]) => inGallery(n)) || (spare && [spare.photo, spare.alt]);
    if (p) { mine = [p]; tiles.splice(tiles.findIndex((x) => x.photo === p[0]), 1); }
  }
  const shown = tiles.length >= 2 ? tiles.slice(0, 8) : [];
  if (!shown.length) mine = picks.length ? picks : tiles.map((x) => [x.photo, x.alt]);
  return { tiles: shown, about: mine.slice(0, 2).map(([n, alt]) => ({ n, alt: alt || "" })) };
}

// the photos the hero and the service cards take, when every card shows a picture
export const takenAbove = (A, own, hero = heroPhoto(A)) =>
  [hero, ...A.services.items.filter((it, i) => own[i]).map((it) => it.photo)].filter(Boolean);

// the spots no real photo fills, by the file name their picture gets (aiart.mjs draws these; stock.mjs looks for a stock
// photo for them first): the hero, each service card without its own photo, and the about section
export function gapSlots(A) {
  const out = [];
  if (!heroPhoto(A)) out.push({ file: "hero.webp", kind: "hero", title: "", scene: A.hero.scene || "", stock: A.hero.stock || "" });
  const own = serviceOwn(A);
  A.services.items.forEach((it, i) => {
    if (!own[i]) out.push({ file: `svc-${i + 1}.webp`, kind: "svc", title: it.title, scene: it.scene || "", stock: it.stock || "" });
  });
  if (!laterPhotos(A, takenAbove(A, own)).about.length) out.push({ file: "about.webp", kind: "about", title: "", scene: "", stock: A.about.stock || "" });
  return out;
}
