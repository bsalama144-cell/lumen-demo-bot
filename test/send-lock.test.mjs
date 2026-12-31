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

test("ask-why.txt: a finished site, a customer who waits, a new idea and a question get the second look, a usual text doesn't", () => {
  const look = read("ask-why.txt").split("\n[look]\n")[1].trim().split("\n").map((line) => new RegExp(line.split(" => ")[0], "i"));
  const hit = (text) => look.some((find) => find.test(text));
  for (const text of [
    "Good news Pete, your website is all done!",
    "I finished building your site with the photos you sent.",
    "Ya quedo lista su pagina web, quiere verla?",
    "(555) 010-0199 wants a flatbed fixed tonight. Can you call them?",
    "Maria is waiting for your quote.",
    "It's live! Google your name and look.",
    "We put it online last night, have a look.",
    "The site has been published.",
    "A lady called about a fence this morning.",
    "New quote request from your site: Mike, lockout in Dayton.",
    "Somebody filled out your quote form last night.",
    "Un cliente le escribio anoche.",
    "A new lead just came in from your site.",
    "A new quote request just came in, take a look.",
    "There is a new lead for you in the app.",
    "I see nobody picked up at 2:10, it was a caller from Mesa.",
    "I noticed nobody answered your line this morning.",
    "While Google checks your page can you put your site on your Facebook? Old customers see it there.",
    "Can you post your website on Facebook this week?",
    "Share the link to your site on your own Instagram, it brings people in.",
    "You could add your new site to your Facebook page.",
    "Can you check the number on your business cards? A digit was wrong once.",
    "Can you send me a photo of your truck? It goes on your Google page.",
    "What's the link to your Facebook page? It goes on your site.",
    "What days and times can people call or book you?",
    "Hey, got any photos of jobs you did?",
  ]) assert.ok(hit(text), text);
  for (const text of [
    "Your new hours are on the site now.",
    "The photos you sent are on your site.",
    "Quotes come in under Conversations, tap the name to answer.",
    "Your call with Baraa is Tuesday at 2 PM.",
    "Every new lead from your site goes straight to your phone.",
    "I texted you about the photos last week.",
    "Still waiting to hear back from Google on your page.",
    "Thanks, you've filled out the form.",
    "I called you at 3 and nobody picked up, is 5 better?",
    "I just tried your cell and the shop, nobody answered. When is a good time?",
    "Your new blog post for this week is up. Captions to share it on Facebook and Instagram are in your email.",
    "The Facebook link you sent is on your site now.",
    "Hey, it's Baraa. Your 4-week update: 4 people asked you for work. Got a photo from a job this month? Text it to me.",
    "I can call you at 2 or at 4. What time should I call you?",
    "Your code page is at https://example.com/details?id=com.app, tap it and sign in.",
    "I put your Facebook page on the site like you asked.",
  ]) assert.ok(!hit(text), text);
});

test("card.txt: off on the first line, or the words that hold a card, in plain text a shell can carry", () => {
  const card = read("card.txt");
  assert.match(card, /^(off\n\n)?HELD /);
  assert.doesNotMatch(card, /[\\"\t]|[^\x20-\x7e\n]/);
  assert.ok(card.split(/\s+/).length < 240);
});
