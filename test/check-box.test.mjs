// The phone check stops words that run out of their box (CUT), and until 1 January 2027 nothing did on a computer: an
// e-mail address stood 40 to 85px out of its contact card on every laptop, on a live client site. check-box.mjs measures it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, runNode, needChrome } from "./helpers/fixture.mjs";

const DIR = path.join(ROOT, "work/check-box");
const CSS = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 Arial,sans-serif}.row{display:flex;gap:16px;padding:20px}
.card{width:250px;padding:20px;background:#eee}.card a{display:inline-flex;font-weight:700}.btn{display:inline-block;width:120px;border:2px solid #000;white-space:nowrap}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}.hp{position:absolute;left:-9999px}
.ticker{overflow:hidden;background:#ddd;white-space:nowrap}.name{font-size:20px;white-space:nowrap}`;
function check(name, body) {
  const site = path.join(DIR, name);
  fs.mkdirSync(site, { recursive: true });
  fs.writeFileSync(path.join(site, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>t</title><style>${CSS}</style></head><body><main><section id="contact">${body}</section></main></body></html>`);
  return runNode(path.join(ROOT, "pages/check-box.mjs"), [DIR, name], { cwd: ROOT });
}

test("words that run out of their card, button or the screen on a computer are found", (t) => {
  if (!needChrome(t)) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  const card = check("card", '<div class="row"><div class="card"><p><a href="mailto:a@b.co">averylongcompanyname@gmail.com</a></p></div></div>');
  assert.equal(card.status, 1, card.stdout + card.stderr);
  assert.match(card.stderr, /OUT in #contact: "averylongcompanyname@gmail\.com" runs \d+px out of div\.card \(820, 1024, 1100, 1280px\)/);
  assert.match(check("button", '<div class="row"><a class="btn" href="/">Get your free quote today</a></div>').stderr, /OUT in #contact: "Get your free quote today" runs \d+px out of a\.btn/);
  const screen = check("screen", `<p class="name">${"Long Name ".repeat(11).trim()}</p>`);
  assert.match(screen.stderr, /EDGE in #contact: "Long Name .*" runs \d+px past the edge of the screen \(820, 1024, 1100px\)/);
});

test("words that fit, and words the page hides on purpose, are left alone", (t) => {
  if (!needChrome(t)) return;
  const r = check("fine", `<div class="row"><div class="card"><p><a href="mailto:a@b.co">averylongcompanyname@<wbr>gmail.com</a></p></div>
    <a class="btn" href="/">Call now<span class="sr-only"> (opens in a new tab, and says so at length)</span></a></div>
    <div class="card"><form><label class="hp">Leave this field empty<input name="x"></label></form></div>
    <div class="ticker"><span>${"Brakes, tires, oil. ".repeat(40)}</span></div>
    <div class="card"><details><summary>Hours?</summary><p>${"x".repeat(60)}</p></details></div>`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /box ok/);
});
