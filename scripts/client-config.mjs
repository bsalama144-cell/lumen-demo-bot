// Client build constants: GoHighLevel ids, tags, the draft link shape and limits. Constants only, no imports.
export const FORM_FIELDS = { hours_areas: "ZwzjBrUvbmKChaMurhW6", locations: "uBKqZzi2xW3mhYDuRAI0", services: "J4nu6DFObjTLdLatq6R1", web_address: "AwCqi9nofGkw1WF94ObK", anything_else: "X14IcfdqxUExM5Mo9hNq" };
export const PHOTOS_FIELD = "v2rQ9AzNt7lV2mbMUngx";
// his own GoHighLevel forms, on his Lumen contact: contact.quote_form_id and contact.feedback_form_id
export const QUOTE_FORM_FIELD = "O8k8kj4n3i0oUfLTp2bU";
export const FEEDBACK_FORM_FIELD = "cduRlDiQqFD6GTRLdpAO";
// the number his site shows in place of his Google listing's (his GoHighLevel business number), on his Lumen contact:
// contact.site_phone, made 5 Dec 2026. Empty keeps the listing's number.
export const SITE_PHONE_FIELD = "eUKk4YKBjKxexAzpSEZN";
export const GHL_FORM_ID = /^[A-Za-z0-9]{20}$/;
export const GHL_FORM_URL = "https://api.leadconnectorhq.com/widget/form/";
export const GHL_EMBED_URL = "https://link.msgsndr.com/js/form_embed.js";
export const MAX_ANSWER = 6000;
export const MAX_PHOTOS = 20;
export const TAGS = { paying: "paying", formIn: "form-in", build: "build-client", goLive: "go-live", draftReady: "draft-ready", live: "site-live", failed: "site-failed" };
export const DRAFT_PROJECT = "lumen-demos";
export const DRAFT_RE = /^https:\/\/d-([0-9a-f]{20})\.lumen-demos-djs\.pages\.dev\/([a-z0-9]{2,30})\/$/;
export const MAIL_URL = "https://lumen-mail.bsalama144.workers.dev/send";
export const GHL_LOCATION = "bPeNoF2IkR5JPolb6ofW";
export const DRAFT_LINK_FIELD_NAME = "Draft Link";
export const DRAFT_LINK_FIELD_ID = "kBynHR5gfPXmOKUb4GvX"; // the contact field "Draft Link", made 13 Nov 2026. Empty means look it up by name, which the repo's GoHighLevel key may not do: it answered 401 on the first real build
export const GHL_FILE_HOST = "services.leadconnectorhq.com";
export const PHOTO_HOSTS = /(^|\.)leadconnectorhq\.com$|(^|\.)msgsndr\.com$|(^|\.)filesafe\.space$|^storage\.googleapis\.com$/;
export const RESERVED_PAGES = ["review", "images", "styles", "scripts", "assets", "pics"];
// the full by-hand list from spec section 9 (controller ruling R-6)
export const BY_HAND = "Still by hand: his GoHighLevel quote form if his contact had no Quote Form ID, his line in lumen-mail for the private feedback form if his contact had no Feedback Form ID, chat, privacy and texting terms pages, his web address and the www redirect, Search Console, the phone tests on the launch checklist, the \"Site's live\" texts.";
