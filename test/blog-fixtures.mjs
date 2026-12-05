// Shared test data for the weekly blog tests. Not a test file.
const SYL = ["ba", "ko", "mi", "tu", "re", "na", "lo", "fi", "su", "de", "ga", "po", "ne", "vi", "zu", "ha", "jo", "ke", "la", "mo"];
// Deterministic filler words: letters only, every word ends in a vowel, so none is a rule word.
export function fill(seed, n) {
  const out = [];
  let x = seed * 7919 + 13;
  for (let i = 0; i < n; i++) {
    let w = "";
    for (let k = 0; k < 3; k++) { x = (x * 1103515245 + 12345) % 2147483648; w += SYL[x % SYL.length]; }
    out.push(w);
  }
  return out.join(" ") + ".";
}

export function goodPost(over = {}) {
  const sections = Array.from({ length: 5 }, (_, i) => ({
    h2: `Sign ${["one", "two", "three", "four", "five"][i]} ${fill(100 + i, 3)}`,
    paragraphs: [fill(200 + i, 80), fill(300 + i, 70)],
    list: [fill(400 + i, 5), fill(500 + i, 5)],
  }));
  return {
    keyword: "how to tell if window tint is failing",
    pattern: "signs",
    title: "Signs Your Window Tint Is Failing",
    h1: "Signs your window tint is failing",
    slug: "signs-your-window-tint-is-failing",
    description: "Bubbles, a purple cast and peeling edges all mean the film is done. Here is what to look for and what to do next.",
    lead: "Failing tint shows itself long before it falls off. Look for bubbles, a purple cast and edges that lift.",
    service_url: "/car-tinting/",
    service_line: "See how Tint Pros handles car window tinting",
    sections,
    closing: { h2: "What to do next", paragraphs: [fill(600, 60)] },
    faq: Array.from({ length: 4 }, (_, i) => ({ q: `Can ${fill(700 + i, 4).slice(0, -1)}?`, a: fill(800 + i, 30) })),
    caption_facebook: "Not sure if your tint is on its way out? We wrote up the signs to look for.",
    caption_instagram: "Is your tint done? Read the signs at tintprosukiah.com #WindowTint #Ukiah #CarTint",
    ...over,
  };
}

export function goodCtx(over = {}) {
  const pages = [
    { path: "/", url: "https://tintprosukiah.com/", title: "Tint Pros", h1: "Window tinting in Ukiah", text: "Tint Pros window tinting in Ukiah " + fill(1, 200), types: ["AutoRepair"] },
    { path: "/car-tinting/", url: "https://tintprosukiah.com/car-tinting/", title: "Car Tinting", h1: "Car window tinting in Ukiah", text: fill(2, 300), types: ["Service", "BreadcrumbList"] },
    { path: "/privacy/", url: "https://tintprosukiah.com/privacy/", title: "Privacy", h1: "Privacy", text: fill(3, 120), types: [] },
  ];
  return {
    domain: "tintprosukiah.com", city: "Ukiah", state: "CA",
    pool: ["how to tell if window tint is failing", "window tinting near me", "can you wash a car after tinting"],
    used: [],
    pages,
    siteText: pages.map((p) => p.text).join("\n"),
    siteNumbers: ["707", "555", "0134", "24"],
    earlierPosts: [],
    otherPosts: [],
    ...over,
  };
}
