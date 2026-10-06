// GoHighLevel updates. Usage:
//   node ghl.mjs ready <contactId> <url>      writes contact.demo_link, then adds tag demo-ready
//   node ghl.mjs failed <contactId> <reason>  adds a note, then tag demo-failed
import { fail } from "./lib.mjs";
const [cmd, id, arg] = process.argv.slice(2);
const T = (process.env.GHL_TOKEN || "").replace(/\s+/g, "");
const DEMO_LINK_FIELD = "6YaVS8wkSAfYlub88CRm";
if (!T) fail("GHL_TOKEN not set");
const H = { Authorization: `Bearer ${T}`, Version: "2021-07-28", "Content-Type": "application/json", Accept: "application/json" };
const call = async (method, path, body) => {
  const r = await fetch("https://services.leadconnectorhq.com" + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) fail(`GHL ${method} ${path} -> ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : {};
};
if (cmd === "ready") {
  await call("PUT", `/contacts/${id}`, { customFields: [{ id: DEMO_LINK_FIELD, field_value: arg }] });
  const c = await call("GET", `/contacts/${id}`);
  const got = (c.contact.customFields || []).find((f) => f.id === DEMO_LINK_FIELD);
  if (!got || got.value !== arg) fail("demo_link did not read back; tag NOT added");
  await call("POST", `/contacts/${id}/tags`, { tags: ["demo-ready"] });
  // a success clears an earlier failure tag; only after the link and demo-ready are in
  await call("DELETE", `/contacts/${id}/tags`, { tags: ["demo-failed"] });
  console.log("demo_link written and read back, tag demo-ready added, demo-failed removed");
} else if (cmd === "failed") {
  await call("POST", `/contacts/${id}/notes`, { body: "Demo build failed: " + arg });
  await call("POST", `/contacts/${id}/tags`, { tags: ["demo-failed"] });
  console.log("note and tag demo-failed added");
} else fail("unknown command");
