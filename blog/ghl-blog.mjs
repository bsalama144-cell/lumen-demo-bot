// The weekly blog's two GoHighLevel signals (design 7.4 steps 9 and 10, and 7.7).
//   signalPosted  the post is live: writes the four contact fields, then adds tag blog-posted, which starts his workflow
//                 "Weekly Blog: Post Live" (the text, the email, Baraa's alert).
//   signalFailed  a note with the reason, then tag blog-failed, which starts "Weekly Blog: Failed".
// A client never gets a second text for one post. The Blog Post Link field is the mark that he was told. It is written
// last, after the other fields have read back, and a contact whose link field already holds the link is left alone.
// So a run that stops between the link and the tag tells him nothing, and no later run does either: when in doubt, no
// second text. The job adds and removes blog-posted and blog-failed only; blog-weekly is a person's to add and remove.
// Nothing GoHighLevel answers is ever printed: an error here carries fixed words and the HTTP status.
import { TAGS, FIELD_IDS, FIELD_NAMES, HOLD_TAG } from "./config.mjs";
import { oneLine } from "./text.mjs";

const ID_RE = /^[A-Za-z0-9]{6,40}$/;
const KEYS = ["title", "link", "facebook", "instagram"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const fieldValue = (f) => (f && typeof f === "object" ? f.value ?? f.field_value ?? f.fieldValue : undefined);
const valueOf = (contact, id) => fieldValue((Array.isArray(contact && contact.customFields) ? contact.customFields : []).find((f) => f && f.id === id));
const tagsOf = (contact) => (Array.isArray(contact && contact.tags) ? contact.tags.map((t) => String(t).trim().toLowerCase()) : []);
const said = (e) => (e && e.status ? `GoHighLevel answered ${e.status}` : "GoHighLevel did not answer");
const contactId = (v) => { const id = String(v || ""); if (!ID_RE.test(id)) throw new Error("the contact id is not 6 to 40 letters and digits"); return id; };

export const hasBlogTag = (contact) => tagsOf(contact).includes(TAGS.weekly);
// His card failed: a text or an email now could draw a reply, and a reply ends the follow-up that collects the bill.
export const isHeld = (contact) => tagsOf(contact).includes(HOLD_TAG);

export async function readContact(id, call) {
  const c = await call("GET", `/contacts/${contactId(id)}`);
  return (c && c.contact) || null;
}

// GoHighLevel's own block (DND) on one channel. Its API gives a status of active, inactive or permanent
// (DndSettingSchema in GoHighLevel's published API description). Only "inactive" lets a message through.
function channelBlocked(settings, name) {
  if (!settings || typeof settings !== "object") return false;
  const key = Object.keys(settings).find((k) => k.toLowerCase() === name);
  const one = key ? settings[key] : null;
  const status = one && typeof one === "object" ? String(one.status ?? "").trim().toLowerCase() : "";
  return status !== "" && status !== "inactive";
}

// Why this contact cannot be told, as one sentence, or null when he can. The tag stop-reply is not a block:
// it marks a reply he sent, and GoHighLevel's own block is what stops a message.
// needEmail false (the sample to Baraa's own contact only): a contact with no email address still gets the text.
export function blocked(contact, { needEmail = true } = {}) {
  if (!contact || typeof contact !== "object") return "his contact could not be read";
  if (!squash(contact.phone)) return "his contact has no cell number";
  if (needEmail && !squash(contact.email)) return "his contact has no email address";
  if (contact.dnd === true) return "GoHighLevel has every message to him switched off (DND)";
  if (channelBlocked(contact.dndSettings, "sms")) return "GoHighLevel has texts to him switched off (DND)";
  if (channelBlocked(contact.dndSettings, "email")) return "GoHighLevel has email to him switched off (DND)";
  return null;
}

// Gives "sent", "already" (his link field holds this link: he was told, or a run stopped half way; either way no text
// now), "held" (his card failed: nothing is written, and a later run tells him once the tag is off), or the sentence
// why he cannot be told (nothing was written). Throws when GoHighLevel would not take a step.
// With needEmail false, a contact with no email address is still sent, and the answer is "sent-text-only".
export async function signalPosted(id, post, call, ids = FIELD_IDS, wait = sleep, { needEmail = true } = {}) {
  const who = contactId(id);
  if (!KEYS.every((k) => ID_RE.test(String((ids || {})[k] || "")))) throw new Error("the blog field ids are not set (FIELD_IDS in blog/config.mjs)");
  const link = String((post && post.link) || "");
  if (!/^https:\/\/\S{4,480}$/.test(link)) throw new Error("the post link is not an https address");
  const title = squash(post.title), facebook = String(post.facebook ?? "").trim(), instagram = String(post.instagram ?? "").trim();
  if (!title) throw new Error("the post title is empty");
  if (!facebook) throw new Error("the Facebook caption is empty");
  if (!instagram) throw new Error("the Instagram caption is empty");

  const contact = await readContact(who, call);
  if (squash(valueOf(contact, ids.link)) === link) return "already";
  if (isHeld(contact)) return "held";
  const why = blocked(contact, { needEmail });
  if (why) return why;
  const textOnly = !squash(contact.email);

  await call("DELETE", `/contacts/${who}/tags`, { tags: [TAGS.posted, TAGS.failed] });
  const three = [["title", title], ["facebook", facebook], ["instagram", instagram]];
  await call("PUT", `/contacts/${who}`, { customFields: three.map(([k, v]) => ({ id: ids[k], field_value: v })) });
  let back = await readContact(who, call);
  const off = three.filter(([k, v]) => squash(valueOf(back, ids[k])) !== squash(v)).map(([k]) => FIELD_NAMES[k]);
  if (off.length) throw new Error(`${off.join(" and ")} did not read back from GoHighLevel, so he was not told. The next run tries again.`);

  // The mark, written only now that the rest is in place.
  await call("PUT", `/contacts/${who}`, { customFields: [{ id: ids.link, field_value: link }] });
  back = await readContact(who, call);
  if (squash(valueOf(back, ids.link)) !== link) throw new Error(`${FIELD_NAMES.link} did not read back from GoHighLevel, so he was not told. The next run tries again.`);

  // The tag starts the text and the email. A refused call is tried again, but only after a read shows the tag is not
  // there: a call can fail on the way back after GoHighLevel took it, and adding it twice could text him twice.
  let refused = null;
  for (let t = 0; t < 3; t++) {
    if (t) {
      await wait(2000);
      let now = null;
      try { now = await readContact(who, call); } catch { /* judged by the next try */ }
      if (tagsOf(now).includes(TAGS.posted)) { refused = null; break; }
    }
    try { await call("POST", `/contacts/${who}/tags`, { tags: [TAGS.posted] }); refused = null; break; } catch (e) { refused = e; }
  }
  if (refused) throw new Error(`The post is live and its fields are written, but tag ${TAGS.posted} could not be added (${said(refused)}). He has not been told, and a later run will not tell him: add tag ${TAGS.posted} to his contact by hand.`);

  try { await call("POST", `/contacts/${who}/notes`, { body: `Blog post live: ${link}` }); } catch { /* the signal went out: a missing note changes nothing */ }
  return textOnly ? "sent-text-only" : "sent";
}

export async function signalFailed(id, reason, call) {
  const who = contactId(id);
  const why = oneLine(reason, 500);
  if (!why) throw new Error("the failure reason is empty");
  await call("POST", `/contacts/${who}/notes`, { body: `Blog post failed: ${why}` });
  await call("DELETE", `/contacts/${who}/tags`, { tags: [TAGS.failed] });
  await call("POST", `/contacts/${who}/tags`, { tags: [TAGS.failed] });
  return `failure note added, tag ${TAGS.failed} added`;
}
