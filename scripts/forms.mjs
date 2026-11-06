// Demos built by the agent (the fallback) carry Joe's Web3Forms code. This swaps it for the fast build's way (Baraa,
// 2026-11-06): the quote form opens the visitor's own texting app with the request written to the business's number
// (the same as the call buttons); a laptop shows the number instead. Private feedback (1 to 3 stars) is emailed to
// Lumen by feedback-worker/ and the visitor stays on the page. No Web3Forms, no GoHighLevel.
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
  // private feedback (1 to 3 stars) is emailed to Baraa by feedback-worker/; the visitor stays on the page
  var FEEDBACK_URL = 'https://lumen-demo-feedback.bsalama144.workers.dev';
  var business = function () {
    var b = document.querySelector('a.brand[aria-label]');
    return (b ? b.getAttribute('aria-label').replace(/,\s*home$/i, '') : '') || document.title.split('|').pop().trim();
  };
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
      if (/private feedback/i.test(form.getAttribute('data-subject') || '')) {
        var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.name; }).join(', ');
        var button = form.querySelector('button[type="submit"]');
        var label = button.textContent;
        button.disabled = true;
        button.textContent = 'Sending...';
        fetch(FEEDBACK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          page: window.location.pathname, business: business(), rating: get('rating'), reasons: reasons,
          message: get('message'), name: get('name'), phone: get('phone') }) })
          .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
          .then(function () { form.reset(); setStatus(status, 'ok', 'Thank you, your feedback was sent to the owner. If you would rather talk, call ', true, '.'); })
          .catch(function () { setStatus(status, 'err', 'That did not go through. Please call us on ', true, ' and we will sort it on the phone.'); })
          .then(function () { button.disabled = false; button.textContent = label; });
        return;
      }
      if (!canText) { setStatus(status, 'ok', 'Call or text us at ', true, '.'); return; }
      // written the way the customer would text it themselves
      var where = get('location') || get('vehicle');
      var lines = ["Hi, this is " + get('name') + ". I'd like to get a quote" + (get('service') ? " for " + get('service').toLowerCase() : "") + ".",
        get('message'), where && "I'm at " + where + ".", "You can reach me at " + get('phone') + ". Thanks!"];
      setStatus(status, 'ok', 'Your texting app is opening with your message to ', true, '. Tap send there.');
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
