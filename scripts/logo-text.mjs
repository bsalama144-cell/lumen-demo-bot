// The words a logo carries when the business has none of its own: drawn by AI (aiart.mjs) or set in type (wordmark.mjs).
// Only words of the real name, in order, spelt as Google has them (Claude's capitals when the letters are the same), so
// the logo never says anything the business is not called.
const legal = /(^|\s)(l\.?l\.?c|inc|corp|co|ltd|pllc)\.?(?=[\s,]|$)/gi;
const words = (x) => String(x || "").replace(legal, " ").split(/\s+/).map((w) => w.replace(/[^\w&'-]/g, "")).filter(Boolean);
const key = (x) => String(x || "").toUpperCase().replace(/&/g, "AND").replace(/[^A-Z0-9]/g, "");

// title: the name on the Google profile. wanted: Claude's shorter form of it (answer.logo_text), "" for the name itself
export function logoText(title, wanted) {
  const name = words(title), want = words(wanted);
  const picked = [];
  let i = 0;
  const inOrder = want.length && want.every((w) => {
    while (i < name.length && key(name[i]) !== key(w)) i++;
    if (i >= name.length) return false;
    picked.push(name[i].toLowerCase() === w.toLowerCase() ? w : name[i]);
    return ++i;
  });
  const small = /^(and|of|the|for|&)$/i;
  const txt = (inOrder ? picked : name.map((w) => (w === w.toLowerCase() && !small.test(w) ? w[0].toUpperCase() + w.slice(1) : w))).join(" ");
  // a long name keeps its first words up to 24 letters, never ending on "and" or "of"
  const cut = [];
  for (const w of txt.split(" ")) { if ([...cut, w].join(" ").length > 24) break; cut.push(w); }
  while (cut.length > 1 && small.test(cut[cut.length - 1])) cut.pop();
  return cut.join(" ");
}
