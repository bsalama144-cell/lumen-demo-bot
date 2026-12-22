// GoHighLevel updates. Usage:
//   node ghl.mjs stopcheck <contactId>           prints said_stop=true and adds a note if the contact has tag stop-reply, else said_stop=false
//   node ghl.mjs ready <contactId> <url> [own]   writes contact.demo_link (and the 3 picture links, on own), then adds tag
//                                                demo-ready, or a note instead if the contact has tag stop-reply. own is
//                                                the demo on its deployment's own address (https://HASH.PROJECT.pages.dev/slug/)
//   node ghl.mjs pics <contactId> <url>          writes only the 3 picture links (backfill for demos built before pictures)
//   node ghl.mjs failed <contactId> <reason>     adds a note, then tag demo-failed
//   node ghl.mjs plainlogo <contactId> <why>     adds a note, then tag logo-plain (GoHighLevel alerts Baraa on it); exits 3
//                                                with no change if the contact has tag stop-reply
// Picture links are pics/1.jpg to 3.jpg (scripts/pics.mjs). The Send workflow attaches them to the picture texts seconds
// after ready. For a while after a deploy some of Cloudflare's servers still answer the demos domain with the site as it
// was, and one such "not found" makes Twilio drop the whole text, link included (error 11200, seen 2026-12-21). So ready
// uses the deployment's own address, which has only ever had this one deployment behind it. A deployment that is deleted
// takes its pictures with it.
import { fail } from "./lib.mjs";
const [cmd, id, arg, own] = process.argv.slice(2);
const T = (process.env.GHL_TOKEN || "").replace(/\s+/g, "");
const DEMO_LINK_FIELD = "6YaVS8wkSAfYlub88CRm";
const PIC_FIELDS = ["idkKpqpiWnzK5bveyZSA", "wm5EjUEaaM5FrmueNDjS", "jIApOK4bYctO1aAoNMmw"]; // Demo Pic 1, 2, 3
const PICS_RETRY_MS = Number(process.env.PICS_RETRY_MS || 2000);
const isLive = async (pic) => {
  for (let i = 0; i < 6; i++) { // one missed answer is asked again, for up to 10 seconds
    if (i) await new Promise((s) => setTimeout(s, PICS_RETRY_MS));
    const r = await fetch(pic + "?v=" + Date.now()).catch(() => null);
    if (r && r.status === 200 && (r.headers.get("content-type") || "").startsWith("image/jpeg")) return true;
    console.log(`${pic} answered ${r ? r.status : "nothing"}`);
  }
  return false;
};
const picValues = async (url) => {
  const vals = PIC_FIELDS.map((f, i) => ({ id: f, field_value: `${url}pics/${i + 1}.jpg` }));
  for (const v of vals) if (!await isLive(v.field_value)) return null; // only point the texts at pictures that are really live
  return vals;
};
if (!T) fail("GHL_TOKEN not set");
const H = { Authorization: `Bearer ${T}`, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" };
const call = async (method, path, body, refused = fail) => {
  const r = await fetch("https://services.leadconnectorhq.com" + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) return refused(`GHL ${method} ${path} -> ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : {};
};
// A lead can say stop while the run waits in line; GoHighLevel's Stop SMS Replies workflow then adds tag stop-reply. That
// contact gets a note and no tags. A note that cannot be added is only reported: a failed run would tag demo-failed.
const saidStop = (c) => (c.contact.tags || []).includes("stop-reply");
const stopNote = async (what) => {
  const body = what + ": he said stop before his site was ready.";
  try { await call("POST", `/contacts/${id}/notes`, { body }, (m) => { throw new Error(m); }); return "note added: " + body; }
  catch (e) { return "note NOT added: " + e.message; }
};
if (cmd === "stopcheck") {
  const said = saidStop(await call("GET", `/contacts/${id}`));
  console.log("said_stop=" + said); // for $GITHUB_OUTPUT; before the note, so a note that hangs cannot undo it
  console.error(said ? "tag stop-reply: this ship is skipped; " + await stopNote("Demo build skipped") : "no tag stop-reply: shipping");
} else if (cmd === "ready") {
  // pictures are extra: if they are not live, the picture fields are emptied (so a text never points at an old or
  // missing picture) and the demo still goes out. An empty field_value clears a field (tested 2026-10-24).
  const pics = own ? await picValues(own) : null;
  const picFields = pics || PIC_FIELDS.map((f) => ({ id: f, field_value: "" }));
  await call("PUT", `/contacts/${id}`, { customFields: [{ id: DEMO_LINK_FIELD, field_value: arg }, ...picFields] });
  const c = await call("GET", `/contacts/${id}`);
  if (saidStop(c)) { // the stop came during the deploy
    console.log("tag stop-reply: demo-ready NOT added; " + await stopNote("Demo built but not sent"));
    process.exit(0);
  }
  const got = (c.contact.customFields || []).find((f) => f.id === DEMO_LINK_FIELD);
  if (!got || got.value !== arg) fail("demo_link did not read back; tag NOT added");
  console.log(pics ? "picture links written" : "no live pictures; picture fields emptied");
  await call("POST", `/contacts/${id}/tags`, { tags: ["demo-ready"] });
  // a success clears an earlier failure tag; only after the link and demo-ready are in
  await call("DELETE", `/contacts/${id}/tags`, { tags: ["demo-failed"] });
  console.log("demo_link written and read back, tag demo-ready added, demo-failed removed");
} else if (cmd === "pics") {
  const pics = await picValues(arg);
  if (!pics) fail(`pictures for ${arg} are not live`);
  await call("PUT", `/contacts/${id}`, { customFields: pics });
  const c = await call("GET", `/contacts/${id}`);
  const ok = pics.every((p) => (c.contact.customFields || []).some((f) => f.id === p.id && f.value === p.field_value));
  if (!ok) fail("picture links did not read back");
  console.log("picture links written and read back");
} else if (cmd === "failed") {
  await call("POST", `/contacts/${id}/notes`, { body: "Demo build failed: " + arg });
  await call("POST", `/contacts/${id}/tags`, { tags: ["demo-failed"] });
  console.log("note and tag demo-failed added");
} else if (cmd === "plainlogo") {
  // his demo went out with the name in plain type because Cloudflare would not draw a logo (aiart.mjs); build-demo.yml
  // sends this once an outage (alerts.mjs). The tag is taken off first, so adding it is always new and the alert fires
  const c = await call("GET", `/contacts/${id}`);
  if (saidStop(c)) { console.log("tag stop-reply: no plain logo alert on his contact"); process.exit(3); }
  await call("DELETE", `/contacts/${id}/tags`, { tags: ["logo-plain"] });
  await call("POST", `/contacts/${id}/notes`, { body: `Demo logo is the name in plain type: ${String(arg || "Cloudflare would not draw it").slice(0, 200)}.` });
  await call("POST", `/contacts/${id}/tags`, { tags: ["logo-plain"] });
  console.log("note and tag logo-plain added");
} else fail("unknown command");
