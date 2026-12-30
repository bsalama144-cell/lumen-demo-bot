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

test("ask-why.txt: on or off, then the rule, how to ask, and the patterns for the second look", () => {
  const file = read("ask-why.txt");
  const [, head, rule, ask, look] = /^(on|off)\n\n\[rule\]\n([\s\S]+?)\n\n\[ask\]\n([\s\S]+?)\n\n\[look\]\n([\s\S]+)\n$/.exec(file) ?? [];
  assert.ok(head, "on or off, [rule], [ask], [look], with an empty line before each");
  assert.ok(rule.length < 1500 && ask.length < 300);
  for (const line of look.split("\n")) {
    const [, find, say] = /^(\S.*?) => (\S.*)$/.exec(line) ?? [];
    assert.ok(find, `not "pattern => words": ${line}`);
    assert.ok(!new RegExp(find, "i").test("Hey, your update is live, take a look"), `this would stop every text: ${find}`);
    assert.ok(say.length < 220, say);
  }
  assert.doesNotMatch(file, /[^\x20-\x7e\n]/);
  assert.doesNotMatch(file, /\S@\S|\d{3}\D?\d{3}\D?\d{4}/); // no address or number of anybody
});

test("card.txt: off on the first line, or the words that hold a card, in plain text a shell can carry", () => {
  const card = read("card.txt");
  assert.match(card, /^(off\n\n)?HELD /);
  assert.doesNotMatch(card, /[\\"\t]|[^\x20-\x7e\n]/);
  assert.ok(card.split(/\s+/).length < 240);
});
