// Real photos go as far as they can before a drawn or a stock picture is needed (scripts/photo-plan.mjs). When Claude
// picks no photo for the about section, a gallery that can spare one gives it one: of the 43 demos sent by 2026-12-22
// with a stand-in picture there, 14 had 3 to 8 real job photos in the gallery just above it.
import test from "node:test";
import assert from "node:assert/strict";
import { laterPhotos } from "../scripts/photo-plan.mjs";

const tile = (photo, before_after = false) => ({ photo, title: `Job ${photo}`, detail: "", alt: `Photo ${photo}`, before_after });
const answer = (tiles, about = {}) => ({ lettering: [], work: { tiles }, about: { photo: 0, alt: "", photo2: 0, alt2: "", ...about } });
const plan = (A, taken = []) => { const r = laterPhotos(A, taken); return { gallery: r.tiles.map((x) => x.photo), about: r.about }; };

test("no photo picked for the about section: the gallery gives its last one when it can spare it", () => {
  assert.deepEqual(plan(answer([tile(5), tile(6), tile(7), tile(8)])), { gallery: [5, 6, 7], about: [{ n: 8, alt: "Photo 8" }] });
  assert.deepEqual(plan(answer([tile(5), tile(6), tile(7)])), { gallery: [5, 6], about: [{ n: 7, alt: "Photo 7" }] });
});

test("a gallery of 2 keeps both, and the about section waits for a stand-in", () => {
  assert.deepEqual(plan(answer([tile(5), tile(6)])), { gallery: [5, 6], about: [] });
  assert.deepEqual(plan(answer([tile(5), tile(6), tile(7)]), [7]), { gallery: [5, 6], about: [] });
});

test("a before and after photo stays in the gallery", () => {
  assert.deepEqual(plan(answer([tile(5), tile(6), tile(7, true)])), { gallery: [5, 7], about: [{ n: 6, alt: "Photo 6" }] });
  assert.deepEqual(plan(answer([tile(5, true), tile(6, true), tile(7, true)])), { gallery: [5, 6, 7], about: [] });
});

test("a photo Claude did pick for the about section still goes first", () => {
  assert.deepEqual(plan(answer([tile(5), tile(6), tile(7)], { photo: 9, alt: "The van" })), { gallery: [5, 6, 7], about: [{ n: 9, alt: "The van" }] });
  assert.deepEqual(plan(answer([tile(5), tile(6), tile(7)], { photo: 5, alt: "The van" })), { gallery: [6, 7], about: [{ n: 5, alt: "The van" }] });
});

test("an answer saved before 2026-12-23 keeps the page it was built as: client sites are rebuilt from those", () => {
  const { lettering, ...saved } = answer([tile(5), tile(6), tile(7), tile(8)]);
  assert.deepEqual(plan(saved), { gallery: [5, 6, 7, 8], about: [] });
});
