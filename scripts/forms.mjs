// Demos built by the agent (the fallback) carry Joe's Web3Forms code. This points their forms at the demos site's own
// endpoint, /api/lead (functions/api/lead.js), like the fast build, so no demo uses Web3Forms (Baraa, 2026-11-06).
// Runs in the ship job before postprocess. Usage: node forms.mjs <siteDir>
import fs from "node:fs";
import path from "node:path";

const file = path.join(process.argv[2] || ".", "scripts", "app.js");
if (!fs.existsSync(file)) { console.log("forms: no scripts/app.js, nothing to change"); process.exit(0); }
let s = fs.readFileSync(file, "utf8");
const start = s.indexOf("  function send(form, payload) {");
const end = s.indexOf("  document.querySelectorAll('.js-lead-form')");
if (start < 0 || end < start || !s.includes("api.web3forms.com")) { console.log("forms: app.js is not Joe's Web3Forms version, left as is"); process.exit(0); }
const send = `  function send(form, payload) {
    var known = ['name', 'phone', 'message', 'location', 'vehicle', 'service', 'rating'];
    var reasons = Object.keys(payload).filter(function (k) { return payload[k] === 'yes' && known.indexOf(k) < 0; }).join(', ');
    var body = {
      page: window.location.pathname,
      kind: /private feedback/i.test(form.getAttribute('data-subject') || '') ? 'feedback' : 'quote',
      name: payload.name || '', phone: payload.phone || '',
      where: payload.location || payload.vehicle || '',
      message: [payload.service, payload.message].filter(Boolean).join(': '),
      rating: payload.rating || '', reasons: reasons
    };
    return fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().then(function (json) {
          if (!res.ok || !json.ok) throw new Error('submission rejected');
          return json;
        });
      });
  }

`;
s = s.slice(0, start) + send + s.slice(end);
// no key at all, so postprocess has nothing to swap in; Joe's "not connected" guard still compares against its own text
s = s.replace(/var WEB3FORMS_ACCESS_KEY = '[^']*';/, "var WEB3FORMS_ACCESS_KEY = 'none'; // no Web3Forms: the forms post to /api/lead");
fs.writeFileSync(file, s);
console.log("forms: the forms post to /api/lead, not Web3Forms");
