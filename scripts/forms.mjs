// Demos built by the agent (the fallback) carry Joe's Web3Forms code. This swaps it for the fast build's way (Baraa,
// 2026-11-06): the form opens the visitor's own texting app with the request written to the business's number, the
// same number as the call buttons. No server, no Web3Forms, no GoHighLevel. A device that cannot text (a laptop)
// shows the number to call or text instead.
// Runs in the ship job before postprocess. Usage: node forms.mjs <siteDir>
import fs from "node:fs";
import path from "node:path";

const file = path.join(process.argv[2] || ".", "scripts", "app.js");
if (!fs.existsSync(file)) { console.log("forms: no scripts/app.js, nothing to change"); process.exit(0); }
let s = fs.readFileSync(file, "utf8");
const start = s.indexOf("  function send(form, payload) {");
const end = s.indexOf("/* ---- rate us");
if (start < 0 || end < start || !s.includes("api.web3forms.com")) { console.log("forms: app.js is not Joe's Web3Forms version, left as is"); process.exit(0); }
const texting = String.raw`  var SMS_TO = PHONE_TEL.replace(/^tel:/, '');
  var canText = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  document.querySelectorAll('.js-lead-form').forEach(function (form) {
    if (!/\d{7}/.test(SMS_TO.replace(/\D/g, ''))) { form.hidden = true; return; } // no phone number, no form
    var status = form.querySelector('.js-form-status');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var get = function (n) { var f = form.querySelector('[name="' + n + '"]'); return f ? String(f.value || '').trim() : ''; };
      if (!get('name') || !get('phone')) {
        setStatus(status, 'err', 'Please add your name and phone number so we can call you back.');
        form.querySelector(get('name') ? '[name="phone"]' : '[name="name"]').focus();
        return;
      }
      if (!canText) { setStatus(status, 'ok', 'Call or text us at ', true, '.'); return; }
      var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.name; }).join(', ');
      var needs = [get('service'), get('message')].filter(Boolean).join(': ');
      var lines = /private feedback/i.test(form.getAttribute('data-subject') || '')
        ? ['Private feedback from your review page' + (get('rating') ? ' (' + get('rating') + ' stars)' : ''), reasons && 'What went wrong: ' + reasons,
           get('message') && '"' + get('message') + '"', 'From ' + get('name') + ', ' + get('phone')]
        : ['New quote request from your website', 'Name: ' + get('name'), 'Phone: ' + get('phone'),
           (get('location') || get('vehicle')) && 'Where: ' + (get('location') || get('vehicle')), needs && 'Needs: ' + needs];
      setStatus(status, 'ok', 'Your texting app is opening with this ready for ', true, '. Tap send there.');
      window.location.href = 'sms:' + SMS_TO + '?&body=' + encodeURIComponent(lines.filter(Boolean).join('\n'));
    });
  });
})();

`;
s = s.slice(0, start) + texting + s.slice(end);
// no key at all, so postprocess has nothing to swap in
s = s.replace(/var WEB3FORMS_ACCESS_KEY = '[^']*';/, "var WEB3FORMS_ACCESS_KEY = 'none'; // no Web3Forms: the forms open the visitor's texting app");
fs.writeFileSync(file, s);
console.log("forms: the forms open the visitor's texting app, not Web3Forms");
