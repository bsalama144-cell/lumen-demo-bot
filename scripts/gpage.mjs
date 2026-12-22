// The backup for the paid Google reader (scrape.mjs, Apify): the facts and the few reviews a visitor sees on the
// business's own Google Maps page, in the paid reader's shape. gphotos.mjs has that page open for every demo and saves
// them to work/gprofile.json. A build uses them only when the paid reader gave nothing: its free credit is $5 a month,
// and on 2026-12-12 a demo was lost when it ran out.
// Google keeps the facts in a list inside the page, at fixed places (read off 13 real businesses, 2026-12-22).
// A visitor who is not signed in gets at most 5 reviews; the paid reader gives 20.
// Usage: node gpage.mjs use    copies work/gprofile.json to work/profile.json, or says why it cannot
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const START = ")]}'"; // Google starts a data block with this
const text = (v) => (typeof v === "string" ? v.trim() : "");
// a list that is mostly empty ends in an object, keyed by place + 1
const at = (list, i) => {
  if (!Array.isArray(list)) return undefined;
  const last = list[list.length - 1];
  const tail = last && typeof last === "object" && !Array.isArray(last) ? last : null;
  if (i < list.length - (tail ? 1 : 0)) return list[i];
  return tail ? tail[String(i + 1)] : undefined;
};
const all = (v) => (Array.isArray(v) ? v : []);

// the business's own list among the data blocks of the page, or null
export function placeIn(blocks) {
  for (const b of blocks) {
    if (typeof b !== "string" || !b.startsWith(START)) continue;
    let place;
    try { place = at(JSON.parse(b.slice(START.length)), 6); } catch { continue; }
    if (text(at(place, 11)) && text(at(place, 78))) return place;
  }
  return null;
}

export function profileOf(place, reviews = []) {
  if (!place) return null;
  const get = (...way) => way.reduce(at, place);
  const cats = all(get(13)).map(text).filter(Boolean);
  return {
    title: text(get(11)),
    placeId: text(get(78)),
    categoryName: cats[0] || "",
    categories: cats,
    address: all(get(2)).map(text).filter(Boolean).join(", "),
    street: text(get(183, 1, 1)),
    city: text(get(183, 1, 3)),
    postalCode: text(get(183, 1, 4)),
    state: text(get(183, 1, 5)),
    phone: text(get(178, 0, 0)),
    phoneUnformatted: text(get(178, 0, 3)),
    website: text(get(7, 0)),
    location: { lat: get(9, 2), lng: get(9, 3) },
    openingHours: all(get(203, 0)).map((d) => ({ day: text(at(d, 0)), hours: all(at(d, 3)).map((h) => text(at(h, 0))).filter(Boolean).join(", ") })),
    description: text(get(154, 0, 0)),
    reviewsTags: all(get(153, 0)).map((t) => ({ title: text(at(t, 1)), count: Number([3, 4].reduce(at, t)) || 0 })).filter((t) => t.title),
    reviews,
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// the data blocks in the page itself; where Google puts them differs from page to page, so the whole state is walked
const blocksIn = (page) => page.evaluate((start) => {
  const out = [], walk = (v, deep) => {
    if (typeof v === "string") { if (v.startsWith(start)) out.push(v); }
    else if (v && typeof v === "object" && deep < 8) for (const x of Object.values(v)) walk(x, deep + 1);
  };
  walk(window.APP_INITIALIZATION_STATE, 0);
  return out;
}, START).catch(() => []);

// Every review the page shows, whole and in the customer's own words: a review still cut short is left out
async function reviewsOn(page) {
  await page.getByRole("tab", { name: /^reviews/i }).first().click({ timeout: 3000 });
  await page.waitForSelector("[data-review-id]", { timeout: 6000 });
  const closed = () => page.evaluate(() => {
    const left = [...document.querySelectorAll('[data-review-id] button')]
      .filter((b) => b.getAttribute("aria-expanded") === "false" && /^see more$/i.test(b.getAttribute("aria-label") || "") || /^see original/i.test(b.textContent.trim()));
    for (const b of left) b.click();
    return left.length;
  });
  for (let i = 0; i < 6 && await closed(); i++) await wait(250);
  return page.evaluate(() => [...document.querySelectorAll("[data-review-id]")].filter((c) => !c.parentElement.closest("[data-review-id]")).map((c) => {
    const words = [...c.querySelectorAll("[lang]")], replied = /Response from the owner/.test(c.innerText);
    const reply = replied ? words[words.length - 1] : null, body = words[0] === reply ? null : words[0];
    // the words come first in their block; under them can stand Google's own questions ("Price assessment: Great price")
    const say = (e) => {
      if (!e || e.querySelector('button[aria-expanded="false"]')) return "";
      const first = [...e.childNodes].find((n) => n.textContent.trim());
      return ((first && first.nodeType === 1 ? first : e).innerText || "").trim();
    };
    const stars = [...c.querySelectorAll('[role="img"]')].map((e) => /^(\d) stars?$/i.exec(e.getAttribute("aria-label") || "")).find(Boolean);
    return { name: c.getAttribute("aria-label") || "", stars: stars ? Number(stars[1]) : 0, text: say(body), responseFromOwnerText: say(reply) };
  }).filter((r) => r.text && !r.text.endsWith("…")));
}

// some pages come without the facts and ask for them right after; called before the page is opened, this collects the answers
export function dataFrom(page) {
  const got = [];
  page.on("response", (r) => { if (r.url().includes("/maps/preview/place?")) r.text().then((t) => got.push(t), () => {}); });
  return got;
}

export async function readFacts(page, data, ms = 8000) {
  let place = null;
  for (const end = Date.now() + ms; ;) {
    place = placeIn([...await blocksIn(page), ...data]);
    if (place || Date.now() >= end) break;
    await wait(250);
  }
  return place && profileOf(place, await reviewsOn(page).catch(() => []));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stop = (why) => { console.error(`the free page reader: ${why}`); process.exit(1); };
  let p;
  try { p = JSON.parse(fs.readFileSync("work/gprofile.json", "utf8")); } catch { stop("no facts were read off the business's Google page"); }
  if (!p.title || !p.placeId) stop("no name or place id on the business's Google page");
  if (!p.phone && !p.phoneUnformatted) stop("no phone number on the business's Google page");
  fs.writeFileSync("work/profile.json", JSON.stringify(p, null, 1));
  const n = all(p.reviews).length;
  console.log(`::warning title=Google reader::The paid reader gave nothing, so this demo is built from the business's own Google page, with ${n} review${n === 1 ? "" : "s"} instead of up to 20.`);
}
