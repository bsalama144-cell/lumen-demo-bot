// The files the send lock reads: a Claude plugin that holds a client text with a site Baraa has not approved for
// sending. This repo is public, so the list holds addresses and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (name) => fs.readFileSync(new URL(`../send-lock/${name}`, import.meta.url), "utf8");

test("approved-sites.txt: plain addresses, one on a line, each one once", () => {
  const sites = read("approved-sites.txt").split("\n").filter((l) => l && !l.startsWith("#"));
  assert.ok(sites.length > 0);
  for (const site of sites) assert.match(site, /^(?!www\.)(?:[a-z0-9-]+\.)+[a-z]{2,}$/);
  assert.equal(new Set(sites).size, sites.length);
});

test("approved-sites.txt: no notes under the header, no demo", () => {
  const list = read("approved-sites.txt");
  const body = list.slice(list.search(/^[^#\n]/m));
  assert.doesNotMatch(body, /#/);
  assert.doesNotMatch(body, /lumen-demos|lumennyc\.studio|workers\.dev/);
});

test("ask-why.txt: on or off", () => {
  assert.match(read("ask-why.txt"), /^(on|off)\n$/);
});

test("card.txt: off on the first line, or the words that hold a card, in plain text a shell can carry", () => {
  const card = read("card.txt");
  assert.match(card, /^(off\n\n)?HELD /);
  assert.doesNotMatch(card, /[\\"\t]|[^\x20-\x7e\n]/);
  assert.ok(card.split(/\s+/).length < 240);
});
