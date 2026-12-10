#!/usr/bin/env node
// Measured facts for a client's town pages, so no town page is a copy with the name swapped (06_SITE_DESIGN, Found on Google).
// For each town: where it is (OpenStreetMap Nominatim), the drive from the client's address (the public OSRM router:
// miles, minutes, the roads the route uses), the main roads and named places inside the town (OpenStreetMap Overpass)
// and the opening lines of its Wikipedia article. Nothing here is written by a model: every value is read from a source,
// and the source of each is kept beside it.
//
// usage: node pages/area-facts.mjs <input.json> <output.json>
//        NO_OVERPASS=1 leaves out the roads and places inside each town (the drive and Wikipedia are enough for a page)
//        Run it where the public map servers can be reached (a laptop; a cloud container may block them).
// input:  { "origin": "859 N State St, Ukiah, CA 95482", "state": "California", "towns": ["Willits", "Hopland"] }
//         origin may also be { "lat": 39.16, "lon": -123.21, "label": "..." }
// output: { origin: {...}, measured: "2026-12-10", towns: [ { name, slug, lat, lon, county, miles, minutes, heading,
//           route: [{ road, miles }], roads: [...], places: [{ name, kind }], wikipedia: { title, url, extract } } ] }
import fs from "node:fs";

const UA = "LumenSiteResearch/1.0 (local business site builder)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slugOf = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-");

async function getJson(url, opts = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(30000), headers: { "user-agent": UA, accept: "application/json", ...(opts.headers || {}) } });
      if (res.status === 429 || res.status >= 500) { await sleep(4000 * (i + 1)); continue; }
      if (!res.ok) return { error: `${res.status} from ${new URL(url).host}` };
      return await res.json();
    } catch (e) { if (i === tries - 1) return { error: String(e.message || e) }; await sleep(2000 * (i + 1)); }
  }
  return { error: `no answer from ${new URL(url).host}` };
}

async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=us&q=${encodeURIComponent(q)}`;
  const hit = await getJson(url);
  await sleep(1100);   // Nominatim's usage policy: one request a second at most
  if (!Array.isArray(hit) || !hit.length) return null;
  const h = hit[0];
  return { lat: Number(h.lat), lon: Number(h.lon), label: h.display_name, county: (h.address && h.address.county) || "", kind: h.addresstype || h.type || "", source: "nominatim.openstreetmap.org" };
}

const HEADINGS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
function heading(a, b) {   // the compass direction from a to b
  const rad = Math.PI / 180, y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return HEADINGS[Math.round((((Math.atan2(y, x) / rad) + 360) % 360) / 45) % 8];
}

async function drive(a, b) {
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false&steps=true`;
  const r = await getJson(url);
  await sleep(600);
  if (r.error || !r.routes || !r.routes.length) return { error: r.error || "no route" };
  const route = r.routes[0], byRoad = new Map();
  for (const leg of route.legs) for (const st of leg.steps) {
    const road = [st.ref, st.name].filter(Boolean).join(", ").trim();
    if (!road) continue;
    byRoad.set(road, (byRoad.get(road) || 0) + st.distance);
  }
  const roads = [...byRoad].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([road, m]) => ({ road, miles: Math.round((m / 1609.344) * 10) / 10 }));
  return { miles: Math.round((route.distance / 1609.344) * 10) / 10, minutes: Math.round(route.duration / 60), route: roads, source: "router.project-osrm.org (free-flow driving time)" };
}

async function inside(t, radius) {
  if (process.env.NO_OVERPASS) return { roads: [], places: [], error: "skipped (NO_OVERPASS)" };   // for a day the public Overpass server is down
  const q = `[out:json][timeout:40];(
way["highway"~"^(motorway|trunk|primary|secondary)$"]["name"](around:${radius},${t.lat},${t.lon});
nwr["leisure"~"^(park|nature_reserve|golf_course|stadium)$"]["name"](around:${radius},${t.lat},${t.lon});
nwr["amenity"~"^(college|university|hospital|townhall|library|fairground|theatre)$"]["name"](around:${radius},${t.lat},${t.lon});
nwr["tourism"~"^(museum|attraction|zoo)$"]["name"](around:${radius},${t.lat},${t.lon});
nwr["aeroway"="aerodrome"]["name"](around:${radius},${t.lat},${t.lon});
nwr["natural"="water"]["name"](around:${radius},${t.lat},${t.lon});
nwr["railway"="station"]["name"](around:${radius},${t.lat},${t.lon});
);out tags 120;`;
  const r = await getJson("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "content-type": "application/x-www-form-urlencoded" } });
  await sleep(1500);
  if (r.error || !r.elements) return { roads: [], places: [], error: r.error || "no answer" };
  const roads = new Map(), places = new Map();
  for (const el of r.elements) {
    const g = el.tags || {};
    if (g.highway) { const k = [g.ref, g.name].filter(Boolean).join(", "); roads.set(k, g.highway); continue; }
    const kind = g.leisure || g.amenity || g.tourism || (g.aeroway && "airport") || (g.natural && (g.water || "water")) || (g.railway && "station") || "";
    if (g.name && !places.has(g.name)) places.set(g.name, kind);
  }
  return { roads: [...roads.keys()].slice(0, 12), places: [...places].slice(0, 24).map(([name, kind]) => ({ name, kind })), source: `overpass-api.de, named features within ${radius} m of the town centre` };
}

async function wikipedia(name, state) {
  for (const title of [`${name}, ${state}`, name]) {
    const r = await getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`);
    await sleep(300);
    if (r && !r.error && r.extract && r.type === "standard") return { title: r.title, url: r.content_urls && r.content_urls.desktop ? r.content_urls.desktop.page : "", extract: r.extract };
  }
  return null;
}

const [inFile, outFile] = process.argv.slice(2);
if (!inFile || !outFile) { console.error("usage: node pages/area-facts.mjs <input.json> <output.json>"); process.exit(2); }
const input = JSON.parse(fs.readFileSync(inFile, "utf8"));
const st = input.state || "";
const origin = typeof input.origin === "string" ? await geocode(input.origin) : input.origin;
if (!origin) { console.error(`the address was not found: ${input.origin}`); process.exit(1); }
const out = { origin: { ...origin, asked: input.origin }, measured: new Date().toISOString().slice(0, 10), towns: [] };
for (const name of input.towns) {
  const place = await geocode(`${name}, ${st}`);
  if (!place) { out.towns.push({ name, error: "not found on OpenStreetMap" }); console.error(`${name}: not found`); continue; }
  const d = await drive(origin, place);
  const near = await inside(place, input.radius || 2500);
  const wiki = await wikipedia(name, st);
  out.towns.push({ name, slug: slugOf(name), lat: place.lat, lon: place.lon, county: place.county, kind: place.kind, label: place.label, heading: heading(origin, place), ...d, roads: near.roads, places: near.places, placesSource: near.source || near.error, wikipedia: wiki });
  console.error(`${name}: ${d.miles ?? "?"} mi, ${d.minutes ?? "?"} min, ${near.roads.length} roads, ${near.places.length} places${wiki ? "" : ", no Wikipedia page"}`);
}
out.towns.sort((a, b) => (a.minutes ?? 1e9) - (b.minutes ?? 1e9));
fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + "\n");
console.error(`wrote ${outFile}: ${out.towns.length} towns`);
