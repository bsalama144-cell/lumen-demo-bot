// Finds or makes a client's own Cloudflare Pages project (spec section 9, step 4, and D4). The bot deploys only onto a
// project it made itself: when it makes one it writes the project name to <recordDir>/.project in the clients branch.
// A project that exists with no such file (a hand-built client site) stops the run and nothing is deployed.
// Usage: node pages-project.mjs ensure <name> <recordDir>   env CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
//   prints "subdomain=..." and "created=true|false"
// Nothing Cloudflare answers is ever printed: an error carries fixed words and the HTTP status only.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fail } from "./lib.mjs";

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,57}$/;
const SUB_RE = /^[a-z0-9][a-z0-9-]*\.pages\.dev$/;

const subdomainOf = (name, json) => {
  const sub = json && json.result && json.result.subdomain;
  if (typeof sub !== "string" || !SUB_RE.test(sub)) throw new Error(`Cloudflare gave the Pages project ${name} no pages.dev address, so nothing was deployed.`);
  return sub;
};

export async function ensureProject(name, recordDir, api) {
  if (!NAME_RE.test(String(name || ""))) throw new Error("the Pages project name is not a plain project name");
  const marker = path.join(recordDir, ".project");
  const got = await api("GET", `/pages/projects/${name}`);
  if (got.status === 200) {
    let mine = "";
    try { mine = fs.readFileSync(marker, "utf8").trim(); } catch {}
    if (mine !== name) throw new Error(`A Pages project named ${name} already exists and this bot did not make it, so nothing was deployed.`);
    return { subdomain: subdomainOf(name, got.json), created: false };
  }
  if (got.status !== 404) throw new Error(`Cloudflare answered ${got.status} when asked about the Pages project ${name}.`);
  const made = await api("POST", "/pages/projects", { name, production_branch: "main" });
  if (made.status < 200 || made.status > 299) {
    throw new Error(`The bot's Cloudflare key could not make the Pages project ${name} (Cloudflare answered ${made.status}). Make the project by hand, or give the key Pages Edit.`);
  }
  // the marker first: the project is the bot's from here on, even if the address check below stops the run
  fs.mkdirSync(recordDir, { recursive: true });
  fs.writeFileSync(marker, name + "\n");
  return { subdomain: subdomainOf(name, made.json), created: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, name, recordDir] = process.argv.slice(2);
  if (cmd !== "ensure" || !name || !recordDir) fail("usage: pages-project.mjs ensure <name> <recordDir>");
  const T = (process.env.CLOUDFLARE_API_TOKEN || "").replace(/\s+/g, "");
  const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || "";
  if (!T) fail("CLOUDFLARE_API_TOKEN not set");
  if (!/^[0-9a-f]{32}$/.test(ACCOUNT)) fail("CLOUDFLARE_ACCOUNT_ID is not a Cloudflare account id");
  const api = async (method, p, body) => {
    let r;
    try {
      r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}${p}`, {
        method, headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json", Accept: "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw new Error(`Cloudflare could not be reached (${method} ${p.split("/").slice(0, 3).join("/")})`); }
    let json = {};
    try { json = await r.json(); } catch {}
    return { status: r.status, json };
  };
  try {
    const { subdomain, created } = await ensureProject(name, recordDir, api);
    console.log(`subdomain=${subdomain}`);
    console.log(`created=${created}`);
  } catch (e) { fail(String((e && e.message) || e)); }
}
