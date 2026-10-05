// Allowlist. A site id that is not a key here is rejected, and a request from
// a domain not listed under its site id is rejected. Add a client by adding
// one facts file and one entry here.
import demoPlumbing from "../facts/demo-plumbing.json";
import joetowing from "../facts/joetowing.json";
import kingdompainting from "../facts/kingdompainting.json";

export const SITES = {
  "demo-plumbing": {
    facts: demoPlumbing,
    // Test site only. Local dev and the Worker's own workers.dev hostname.
    origins: [],
    allowLocal: true,
    allowWorkersDev: true,
    // Test hooks for forcing the quota error and the timeout. Test site only.
    allowTestHooks: true
  },

  "joetowing": {
    facts: joetowing,
    origins: ["https://lumen-joetowing.pages.dev", "https://lumen-joetowing-live.pages.dev", "https://joetowingandrecovery.com", "https://www.joetowingandrecovery.com"]
  },

  "kingdompainting": {
    facts: kingdompainting,
    origins: ["https://lumen-kingdompainting.pages.dev"]
  }

  // "prg": {
  //   facts: prgFacts,
  //   origins: ["https://premiumrestorationgroup.com", "https://www.premiumrestorationgroup.com"]
  // }
};

export function getSite(siteId) {
  if (typeof siteId !== "string") return null;
  return Object.prototype.hasOwnProperty.call(SITES, siteId) ? SITES[siteId] : null;
}

export function originAllowed(site, origin) {
  if (!origin) return false;
  if (site.origins.includes(origin)) return true;

  let host;
  try {
    host = new URL(origin);
  } catch {
    return false;
  }

  if (site.allowLocal && (host.hostname === "localhost" || host.hostname === "127.0.0.1")) {
    return true;
  }
  if (site.allowWorkersDev && host.protocol === "https:" && host.hostname.endsWith(".workers.dev")) {
    return true;
  }
  return false;
}
