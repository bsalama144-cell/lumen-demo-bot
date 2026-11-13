// Finds the saved client folder for the draft named in Draft Link, and proves it is that contact's and that draft
// (spec section 9, step 2). The slug and the draft id come only from the draft link shape, so no path part can come
// from anywhere else.
// Usage: node client-saved.mjs <clientsDir> <contactId> <draftLink>   prints the slug
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fail } from "./lib.mjs";
import { DRAFT_RE } from "./client-config.mjs";

const read = (f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return null; } };

export function savedFor(clientsDir, contactId, draftLink) {
  const m = DRAFT_RE.exec(String(draftLink || ""));
  if (!m) throw new Error("the Draft Link on the contact is not a link this bot made");
  const [, draftId, slug] = m;
  const dir = path.join(clientsDir, slug);
  if (!fs.existsSync(path.join(dir, "site", "index.html"))) throw new Error(`no saved draft for ${slug}; add tag build-client to build one`);
  if (read(path.join(dir, ".contact")) !== String(contactId || "")) throw new Error(`the saved site ${slug} belongs to another contact; nothing was deployed`);
  if (read(path.join(dir, ".draft")) !== draftId) throw new Error("the saved draft is not the one in Draft Link; wait for the new Draft ready alert and add tag go-live again");
  return { slug, draftId, dir };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [clientsDir, contactId, draftLink] = process.argv.slice(2);
  if (!clientsDir || !contactId) fail("usage: client-saved.mjs <clientsDir> <contactId> <draftLink>");
  try { console.log(savedFor(clientsDir, contactId, draftLink).slug); }
  catch (e) { fail(String((e && e.message) || e)); }
}
