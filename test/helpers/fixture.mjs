// The test bed: a made-up plumbing business (the fixture), its Google profile and eight photos, the answer the stand-in
// for Claude gives, and helpers that run the build scripts the way the demo workflow runs them.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { cleanForm } from "../../scripts/client-form.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const BASE_SHA = "b7590f3cc302164f1249b4397e089ef76b9bddf7"; // 2026-12-22: the fonts all demos share are kept once, an API key goes before the plan login, a demo is built from Google's own page when the paid reader gives nothing, and a narrow logo is 44px wide at least (moved from 1d44220; the fixture demo changes only in that one .brand line and the version number of its stylesheet); merge its PR with a merge commit so this commit stays in main
export const SLUG = "harborlineplumbingdrain";
const FAKE_CLAUDE = path.join(ROOT, "test/fixtures/fake-claude.mjs");

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const review = (name, text, publishedAtDate) => ({ name, text, stars: 5, publishedAtDate });

// shaped like Apify compass/crawler-google-places output
export const PROFILE = {
  title: "Harborline Plumbing & Drain",
  categoryName: "Plumber",
  categories: ["Plumber", "Drainage service"],
  street: "",
  address: "Dayton, OH",
  city: "Dayton",
  state: "Ohio",
  postalCode: "",
  phone: "(937) 555-0142",
  phoneUnformatted: "+19375550142",
  website: "",
  placeId: "ChIJfixture0000000000000000",
  location: { lat: 39.7589, lng: -84.1916 },
  totalScore: 4.9,
  reviewsCount: 37,
  openingHours: DAYS.map((day, i) => ({ day, hours: i < 5 ? "8 AM to 5 PM" : "Closed" })),
  ownerDescription: "Family plumbing shop in Dayton. We fix leaks, clear drains and replace water heaters.",
  reviewsTags: [{ title: "water heater", count: 4 }, { title: "drain", count: 3 }],
  reviews: [
    review("Maria Lopez", "Our water heater quit on a cold morning. They came out, found the problem and had hot water running again by lunch.", "2026-09-14T15:20:00.000Z"),
    review("Derek Hall", "The kitchen drain kept backing up for weeks. Harborline cleared it, showed us what was causing it and cleaned up after.", "2026-08-02T18:05:00.000Z"),
    review("Priya Shah", "Friendly and honest. They fixed a leak under our bathroom sink and explained everything they did in plain words.", "2026-07-21T13:40:00.000Z"),
    review("Tom Becker", "Called about a slow basement drain. The crew was polite, careful in our home and the drain works like new now.", "2026-06-10T16:30:00.000Z"),
    review("Angela Ross", "They replaced our old water heater and hauled the old one away. Clean work and a fair price. We will call them again.", "2026-05-03T19:10:00.000Z"),
    review("Kevin Ward", "Great family business. They found a hidden leak behind the laundry wall and fixed it without a big mess.", "2026-03-27T14:55:00.000Z"),
  ],
};

// the answer the stand-in for Claude gives, in the shape of scripts/fast-schema.mjs
export const ANSWER = {
  trade: "Plumbing & drain service",
  descriptor: "Homes and family shops",
  title_lead: "Plumbing & Drain Repair",
  meta_description: "{NAME} fixes leaks, clears drains and repairs water heaters in {PLACE}. Call {PHONE}.",
  schema_type: "Plumber",
  hero: {
    photo: 1, alt: "Copper water lines running along a basement wall.", scene: "", stock: "",
    h1: "Plumbing and Drain Repair in {PLACE}", h1_em: "{PLACE}",
    sub: "We help {CITY} homes with leaks, slow drains and water heaters. Call or send a request and we will call you back.",
    proof_review: 1,
  },
  form: { heading: "Get a quote", free: false, where_label: "Address or town", message_label: "What do you need?",
    message_placeholder: "Slow kitchen drain and a dripping tap", submit: "Send" },
  highlights: [
    { icon: "calendar", title: "Open weekdays", text: "Call us on weekdays and talk to the people who do the work." },
    { icon: "pin", title: "{CITY} & nearby", text: "A family plumbing shop that works in homes around {CITY}." },
    { icon: "heater", title: "Water heaters", text: "Customers call us most for water heater repair and replacement." },
  ],
  creds: ["Water heaters", "Drain cleaning", "Leak repair", "Kitchen drains", "Basement drains"],
  services: {
    eyebrow: "What we do",
    heading: "From a slow drain to a new [water heater]",
    intro: "The plumbing jobs our neighbours call us for most.",
    items: [
      { icon: "heater", title: "Water heater repair", text: "We find out why the hot water stopped and get it running again, or put in a new heater.",
        bullets: ["Repair or replace", "Old heater hauled away"], photo: 2, scene: "", stock: "" },
      { icon: "pipe", title: "Drain cleaning", text: "We clear kitchen, bathroom and basement drains and show you what was causing the clog.",
        bullets: ["Kitchen and bath drains", "Basement floor drains"], photo: 3, scene: "", stock: "" },
      { icon: "drop", title: "Leak repair", text: "We track down drips and hidden leaks under sinks and behind walls, then fix them cleanly.",
        bullets: ["Sinks and supply lines", "Hidden wall leaks"], photo: 4, scene: "", stock: "" },
    ],
    call_title: "Got a leak?",
    call_text: "Call and tell us what needs doing.",
  },
  work: {
    heading: "Recent [jobs] around {CITY}",
    intro: "A few of the plumbing jobs we have finished for local homes.",
    tiles: [
      { photo: 5, title: "Bathroom sink", detail: "New supply lines", alt: "A bathroom sink with new supply lines underneath.", before_after: false },
      { photo: 6, title: "Kitchen drain", detail: "Clog cleared", alt: "A kitchen sink drain after the clog was cleared.", before_after: false },
    ],
  },
  steps: [
    { title: "Call or send a request", text: "Tell us what is going on and where you are." },
    { title: "Talk it through", text: "We ask a few questions and set a time to come out." },
    { title: "Get it fixed", text: "We do the work, clean up and show you what we did." },
  ],
  about: {
    heading: "A family [plumbing] shop",
    lead: "{NAME} is a family plumbing shop in {CITY} that fixes leaks, clears drains and replaces water heaters.",
    paragraphs: ["We work in homes around {CITY} and treat every house like our own. Customers tell us they like that we explain the job in plain words and clean up after."],
    features: [
      { title: "Family run", text: "A family shop that answers its own phone." },
      { title: "Plain answers", text: "We explain the job before we start." },
      { title: "Clean work", text: "We clean up when the job is done." },
      { title: "Local", text: "We work in homes around {CITY}." },
    ],
    photo: 7, alt: "Our work van parked outside a customer's home.", photo2: 0, alt2: "", stock: "",
  },
  reviews: { heading: "What [neighbours] say", intro: "Real reviews from Google, in the customers' own words.", picks: [1, 2, 3, 4] },
  feedback: { ask: "It takes a minute, and it helps other homeowners in {CITY} find us.", reasons: ["Price", "Communication", "Quality of work", "Cleanup"] },
  faq: [
    { q: "How much does a job cost?", a: "Call {PHONE} for a price. Tell us what needs doing and where." },
    { q: "Do you replace water heaters?", a: "Yes. We repair water heaters and put in new ones when the old one is done." },
  ],
  contact: { heading: "Tell us about the [job]", text: "Call or text {PHONE}, or send the form and we will call you back.",
    card_text: "Tell us what is going on and we will call you back.", message_placeholder: "Leak under the bathroom sink" },
  closer: { heading: "Ready when you [are]", text: "Call us and tell us what needs fixing." },
  footer: "Leak repair, drain cleaning and water heaters across {PLACE}.",
  colors: ["#1F6FB2"],
  logo_photo: 8,
  emblem: "",
  logo_text: "",
  look: { type: "condensed", divider: "waves" },
  logo_crop: [0, 0, 1, 1],
  skip_photos: [],
  collages: [],
  crooked: [],
  address_is_home: false,
  keep_off_names: [],
  flags: [],
};

// the owner's form answers for the client build, as GoHighLevel sends them
export const FORM = {
  hours_areas: "Mon-Fri 7-6, Sat 8-12, closed Sunday. We cover Dayton, Kettering and Beavercreek. Yes we take emergency calls after hours.",
  locations: "Dayton",
  services: "Water heater repair, drain cleaning, leak repair. Leave prices off.",
  web_address: "https://www.Harborline-Plumbing.example/",
  anything_else: "15 years in business, licensed and insured",
  photos: [],
};

// the answer the stand-in for Claude gives on a client build: his three photos come first, so every Google photo
// number moves up by 3, and the client block holds his hours, areas and after-hours line from FORM.
// clientAnswer({ town: false }) is the same answer with every {CITY} and {PLACE} token worded out, for a listing with no town
export function clientAnswer({ town = true } = {}) {
  const a = structuredClone(ANSWER);
  a.hero.photo = 1;
  const pages = [
    ["We repair water heaters around {CITY} and put in new ones when the old heater is done.",
      "We find out why the hot water stopped, tell you what it needs and get it running again. When a heater is worn out we put in a new one and haul the old one away."],
    ["We clear kitchen, bathroom and basement drains for homes around {CITY}.",
      "We find what is causing the clog, clear the line and show you what we found, so you know what happened and how to keep the drain running."],
    ["We track down drips and hidden leaks in homes around {CITY} and fix them cleanly.",
      "We check under sinks, along supply lines and behind walls until we find where the water is coming from, then fix it and clean up after."],
  ];
  a.services.items.forEach((it, i) => {
    it.photo += 3;
    it.page_lead = pages[i][0];
    it.page_paragraphs = [pages[i][1]];
  });
  for (const t of a.work.tiles) t.photo += 3;
  a.about.photo += 3;
  a.logo_photo += 3;
  a.about.paragraphs[0] = "We have fixed pipes in homes around {CITY} for 15 years, and we are licensed and insured. Customers tell us they like that we explain the job in plain words and clean up after.";
  a.client = {
    hours: DAYS.map((day, i) => ({ day, hours: i < 5 ? "7 AM to 6 PM" : i === 5 ? "8 AM to 12 PM" : "Closed" })),
    areas: ["Dayton", "Kettering", "Beavercreek"],
    emergency: true,
  };
  return town ? a : noTown(a);
}

// every string in the answer with its town tokens worded out so it still reads: "in {PLACE}" and the like go,
// "{CITY} & nearby" and "{CITY} homes" become local
function noTown(v) {
  if (Array.isArray(v)) return v.map(noTown);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noTown(x)]));
  if (typeof v !== "string") return v;
  const s = v.replace(/^\{(CITY|PLACE)\}$/, "")
    .replace(/\{CITY\} & nearby/g, "Local & nearby")
    .replace(/ (in|around|across) \{(CITY|PLACE)\}/g, "")
    .replace(/\{(CITY|PLACE)\} /g, "local ");
  if (/\{(CITY|PLACE)\}/.test(s)) throw new Error(`noTown left a town token in: ${s}`);
  return s;
}

// eight drawings, laid out differently enough that prep's near-duplicate check keeps all eight. Photo 8 is the logo.
const W = 1200, H = 800;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
const DRAWINGS = [
  // 1 copper lines along a basement wall: light wall, dark floor, three pipes across
  svg(`<rect width="1200" height="800" fill="#d9d2c5"/><rect y="560" width="1200" height="240" fill="#4a4038"/>
    <rect y="200" width="1200" height="34" fill="#b8733f"/><rect y="300" width="1200" height="34" fill="#c98448"/><rect y="400" width="1200" height="34" fill="#a5612f"/>`),
  // 2 a water heater: tall cylinder on the left, dark room on the right
  svg(`<rect width="1200" height="800" fill="#2b3440"/><rect x="0" width="520" height="800" fill="#e8e4dc"/>
    <rect x="150" y="90" width="260" height="640" rx="40" fill="#f4f4f2" stroke="#8a8f96" stroke-width="10"/><circle cx="280" cy="520" r="40" fill="#c2412f"/>`),
  // 3 a floor drain: dark round grate in the middle of light tiles
  svg(`<rect width="1200" height="800" fill="#eef1f3"/><circle cx="600" cy="400" r="260" fill="#1d2329"/><circle cx="600" cy="400" r="150" fill="#7d8790"/>
    <rect x="590" y="140" width="20" height="520" fill="#eef1f3"/>`),
  // 4 a leak: one pipe down the right side, blue drops on the left
  svg(`<rect width="1200" height="800" fill="#f6efe2"/><rect x="900" width="140" height="800" fill="#5a6470"/>
    <circle cx="200" cy="200" r="70" fill="#2f7fd0"/><circle cx="330" cy="480" r="90" fill="#2f7fd0"/><circle cx="560" cy="640" r="60" fill="#2f7fd0"/>`),
  // 5 a bathroom sink: dark top half, white basin bottom left
  svg(`<rect width="1200" height="800" fill="#33404d"/><rect y="400" width="1200" height="400" fill="#c9ccd0"/>
    <ellipse cx="380" cy="560" rx="300" ry="150" fill="#ffffff"/><rect x="860" y="430" width="70" height="300" fill="#8a8f96"/>`),
  // 6 a kitchen sink: bright window top right, counter band, dark cabinets below
  svg(`<rect width="1200" height="800" fill="#a8b4a0"/><rect x="700" y="40" width="440" height="300" fill="#fbfbf4"/>
    <rect y="380" width="1200" height="90" fill="#d8d0c0"/><rect y="470" width="1200" height="330" fill="#3c2e26"/><rect x="200" y="395" width="360" height="60" fill="#6d7378"/>`),
  // 7 the work van: sky, road, a white van in the middle
  svg(`<rect width="1200" height="800" fill="#8fc1e8"/><rect y="560" width="1200" height="240" fill="#55595e"/>
    <rect x="300" y="300" width="560" height="270" rx="30" fill="#ffffff"/><rect x="720" y="330" width="120" height="100" fill="#4a6a86"/>
    <circle cx="420" cy="580" r="55" fill="#1b1b1b"/><circle cx="760" cy="580" r="55" fill="#1b1b1b"/>`),
  // 8 the logo: white field, dark blue rounded box, HARBORLINE in white
  svg(`<rect width="1200" height="800" fill="#ffffff"/><rect x="200" y="280" width="800" height="240" rx="40" fill="#123d6b"/>
    <text x="600" y="432" font-family="DejaVu Sans, Arial, sans-serif" font-size="96" font-weight="bold" fill="#ffffff" text-anchor="middle">HARBORLINE</text>`),
];

// his own uploads on a client build: three more drawings, unlike the eight
const CLIENT_DRAWINGS = [
  // 1 a new water heater: green wall, tall grey tank on the right
  svg(`<rect width="1200" height="800" fill="#6f8f6a"/><rect x="700" y="80" width="300" height="660" rx="50" fill="#b9bec4"/>
    <rect y="740" width="1200" height="60" fill="#3a332c"/><rect x="760" y="160" width="40" height="500" fill="#e6e8ea"/>`),
  // 2 pipes under a sink: dark cabinet, white trap in a U across the middle
  svg(`<rect width="1200" height="800" fill="#1e1a17"/><path d="M200 200 V520 Q200 640 400 640 H800 Q1000 640 1000 520 V200" fill="none" stroke="#f2f2f2" stroke-width="70"/>`),
  // 3 a shop front: yellow band on top, red door, brick below
  svg(`<rect width="1200" height="800" fill="#9b4a32"/><rect width="1200" height="220" fill="#f2c230"/>
    <rect x="480" y="360" width="240" height="440" fill="#b81f24"/><rect x="100" y="360" width="260" height="200" fill="#cfe3ef"/><rect x="840" y="360" width="260" height="200" fill="#cfe3ef"/>`),
];

export async function makeFixture(dir, opts = {}) {
  const photos = path.join(dir, "work/photos");
  fs.mkdirSync(photos, { recursive: true });
  fs.writeFileSync(path.join(dir, "work/profile.json"), JSON.stringify(PROFILE, null, 1));
  for (const [i, s] of DRAWINGS.entries()) {
    await sharp(Buffer.from(s)).resize(W, H).jpeg({ quality: 88 }).toFile(path.join(photos, `photo-${i + 1}.jpg`));
  }
  if (!opts.client) return;
  const own = path.join(dir, "work/client-photos");
  fs.mkdirSync(own, { recursive: true });
  for (const [i, s] of CLIENT_DRAWINGS.entries()) {
    await sharp(Buffer.from(s)).resize(W, H).jpeg({ quality: 88 }).toFile(path.join(own, `photo-${i + 1}.jpg`));
  }
  fs.writeFileSync(path.join(dir, "work/form.json"), JSON.stringify(cleanForm(FORM), null, 1));
}

// runs a Node script with this Node; env is laid over process.env, and a key set to undefined is removed
export function runNode(script, args, opts = {}) {
  const env = { ...process.env };
  for (const [k, v] of Object.entries(opts.env || {})) if (v === undefined) delete env[k]; else env[k] = v;
  const r = spawnSync(process.execPath, [script, ...args], { cwd: opts.cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status === null ? -1 : r.status, stdout: r.stdout || "", stderr: r.stderr || String(r.error || "") };
}

// relative path (with /) to sha256 hex of every file under dir, keys sorted
export function treeHash(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else out[path.relative(dir, f).split(path.sep).join("/")] = crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
    }
  };
  walk(dir);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// true when Google Chrome starts through Playwright, as the browser checks start it. In CI a missing Chrome fails the test.
let chrome;
export function needChrome(t) {
  if (chrome === undefined) {
    const probe = "import { chromium } from 'playwright'; const b = await chromium.launch({ channel: 'chrome' }); await b.close();";
    chrome = spawnSync(process.execPath, ["--input-type=module", "-e", probe], { cwd: ROOT, encoding: "utf8", timeout: 60000 }).status === 0;
  }
  if (chrome) return true;
  if (process.env.CI) throw new Error("Google Chrome cannot be started, and CI needs the browser checks");
  t.skip("no Chrome on this machine");
  return false;
}

// a demo build of the fixture in dir, as the demo workflow runs it, with the scripts under scriptsRoot/scripts/
export function demoBuild(scriptsRoot, dir) {
  const S = (name) => path.join(scriptsRoot, "scripts", name);
  const answerFile = path.join(dir, "fake-claude-answer.json"), logFile = path.join(dir, "fake-claude-log.json");
  fs.writeFileSync(answerFile, JSON.stringify(ANSWER));
  const base = { CLIENT_MODE: undefined };
  const step = (script, args, env = {}) => {
    const r = runNode(S(script), args, { cwd: dir, env: { ...base, ...env } });
    if (r.status !== 0) throw new Error(`${script} exited ${r.status}: ${r.stderr}`);
    return r;
  };
  step("prep.mjs", []);
  step("ask.mjs", [], { CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_ANSWER: answerFile, FAKE_CLAUDE_LOG: logFile,
    PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ""}` }); // the fake's #! finds this Node
  step("fastcheck.mjs", ["work/fast"]);
  const logo = step("logo.mjs", ["work/fast/images/owner-8.webp", "work/fast/logo.webp", "0,0,1,1"]);
  fs.writeFileSync(path.join(dir, "work/fast/logo.json"), logo.stdout);
  step("fill.mjs", ["work/fast", `out/${SLUG}`, SLUG, "work/fast/REPORT.md"]);
  step("postprocess.mjs", [`out/${SLUG}`, SLUG], { WEB3FORMS_DEMO_KEY: "testkey", PHONE: "+19375550142", CITY: "Dayton" });
  return { fast: path.join(dir, "work/fast"), out: path.join(dir, "out", SLUG), log: JSON.parse(fs.readFileSync(logFile, "utf8")) };
}

// a client build of the fixture in dir, as the draft run builds it, with CLIENT_MODE=1 and no network: the fixture with
// his form and uploads (opts.form and opts.profile written over them when given), prep, the stand-in for Claude answering
// opts.answer (clientAnswer() by default, with no town when opts.profile has no city), the client check, the logo (Google photo 8 is owner-11 after his 3 uploads), fill
export function clientBuild(dir, opts = {}) {
  // makeFixture draws with sharp, which is async; a child Node runs it so this helper can stay synchronous
  const made = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { makeFixture } from ${JSON.stringify(pathToFileURL(fileURLToPath(import.meta.url)).href)}; await makeFixture(process.argv[1], { client: true });`, dir],
  { cwd: ROOT, encoding: "utf8" });
  if (made.status !== 0) throw new Error(`makeFixture exited ${made.status}: ${made.stderr}`);
  if (opts.form) fs.writeFileSync(path.join(dir, "work/form.json"), JSON.stringify(opts.form, null, 1));
  if (opts.profile) fs.writeFileSync(path.join(dir, "work/profile.json"), JSON.stringify(opts.profile, null, 1));
  const answerFile = path.join(dir, "fake-claude-answer.json"), logFile = path.join(dir, "fake-claude-log.json");
  fs.writeFileSync(answerFile, JSON.stringify(opts.answer ?? clientAnswer({ town: !(opts.profile && opts.profile.city === "") })));
  const S = (name) => path.join(ROOT, "scripts", name);
  const step = (script, args, env = {}) => {
    const r = runNode(S(script), args, { cwd: dir, env: { CLIENT_MODE: "1", ...env } });
    if (r.status !== 0) throw new Error(`${script} exited ${r.status}: ${r.stderr}`);
    return r;
  };
  step("prep.mjs", []);
  step("ask.mjs", [], { CLAUDE_BIN: FAKE_CLAUDE, FAKE_CLAUDE_ANSWER: answerFile, FAKE_CLAUDE_LOG: logFile,
    PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ""}` }); // the fake's #! finds this Node
  step("client-check.mjs", ["work/fast"]);
  const logo = step("logo.mjs", ["work/fast/images/owner-11.webp", "work/fast/logo.webp", "0,0,1,1"]);
  fs.writeFileSync(path.join(dir, "work/fast/logo.json"), logo.stdout);
  step("fill.mjs", ["work/fast", `out/${SLUG}`, SLUG, "work/fast/REPORT.md"]);
  const fast = path.join(dir, "work/fast");
  return { fast, out: path.join(dir, "out", SLUG), site: JSON.parse(fs.readFileSync(path.join(fast, "site.json"), "utf8")),
    note: fs.readFileSync(path.join(fast, "note.txt"), "utf8") };
}
