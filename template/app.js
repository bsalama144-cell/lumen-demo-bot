/* __NAME__, page behaviour. Vanilla JS, no dependencies, no build step.
   - current year, mobile menu, one FAQ answer open at a time
   - quote, callback and private feedback forms open the visitor's texting app with the request written to the
     business's number; a device that cannot text shows the number to call or text
   - the review funnel: 4 or 5 stars go to Google, 3 or fewer go privately to the owner */
(function () {
  'use strict';
  var PHONE_DISPLAY = '__PHONE_DISPLAY__';
  var PHONE_TEL = '__PHONE_TEL__';

  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  var toggle = document.getElementById('nav-toggle');
  var mobileNav = document.getElementById('mobile-nav');
  if (toggle && mobileNav) {
    var setNav = function (open) {
      mobileNav.setAttribute('data-open', open ? 'true' : 'false');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', function () { setNav(mobileNav.getAttribute('data-open') !== 'true'); });
    mobileNav.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { setNav(false); }); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mobileNav.getAttribute('data-open') === 'true') { setNav(false); toggle.focus(); }
    });
  }

  var faqs = document.querySelectorAll('details.faq');
  faqs.forEach(function (item) {
    item.addEventListener('toggle', function () {
      if (!item.open) return;
      faqs.forEach(function (o) { if (o !== item) o.open = false; });
    });
  });

  function setStatus(el, state, before, withPhone, after) {
    if (!el) return;
    el.setAttribute('data-state', state);
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(document.createTextNode(before));
    if (withPhone) {
      var a = document.createElement('a');
      a.href = PHONE_TEL;
      a.textContent = PHONE_DISPLAY;
      el.appendChild(a);
      el.appendChild(document.createTextNode(after || '.'));
    }
  }

  // the visitor's own phone texts the business (Baraa, 2026-11-06): no server, no key, nothing to sign up for.
  // Same number as the call buttons. A device that cannot text (a laptop) gets the number to call or text instead.
  var SMS_TO = PHONE_TEL.replace(/^tel:/, '');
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
      var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.value; }).join(', ');
      var lines = form.getAttribute('data-kind') === 'feedback'
        ? ['Private feedback from your review page' + (get('rating') ? ' (' + get('rating') + ' stars)' : ''), reasons && 'What went wrong: ' + reasons,
           get('message') && '"' + get('message') + '"', 'From ' + get('name') + ', ' + get('phone')]
        : ['New quote request from your website', 'Name: ' + get('name'), 'Phone: ' + get('phone'), get('where') && 'Where: ' + get('where'),
           get('message') && 'Needs: ' + get('message')];
      setStatus(status, 'ok', 'Your texting app is opening with this ready for ', true, '. Tap send there.');
      window.location.href = 'sms:' + SMS_TO + '?&body=' + encodeURIComponent(lines.filter(Boolean).join('\n'));
    });
  });
})();

(function () {
  'use strict';
  var root = document.querySelector('.js-rate');
  if (!root) return;
  var stars = [].slice.call(root.querySelectorAll('.rate__star'));
  var hint = root.querySelector('.rate__hint');
  var good = root.querySelector('[data-panel="good"]');
  var bad = root.querySelector('[data-panel="bad"]');
  var value = root.querySelector('.js-rate-value');
  var words = ['Tap to rate', 'Poor', 'Not great', 'Okay', 'Good', 'Excellent'];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var chosen = 0;
  function light(n) { stars.forEach(function (s, i) { s.classList.toggle('is-lit', i < n); }); }
  stars.forEach(function (star, i) {
    var n = i + 1;
    star.addEventListener('pointerenter', function () { light(n); hint.textContent = words[n]; });
    star.addEventListener('pointerleave', function () { light(chosen); hint.textContent = words[chosen]; });
    star.addEventListener('click', function () {
      chosen = n;
      light(n);
      hint.textContent = words[n];
      stars.forEach(function (o, k) { o.setAttribute('aria-pressed', String(k === i)); });
      var happy = n >= 4;
      good.hidden = !happy;
      bad.hidden = happy;
      if (value) value.value = String(n);
      (happy ? good : bad).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
    });
  });
  var go = root.querySelector('.js-rate-google');
  var note = root.querySelector('.js-rate-note');
  var text = root.querySelector('#rate-text');
  go.addEventListener('click', function () {
    var w = (text.value || '').trim();
    if (w && navigator.clipboard) { navigator.clipboard.writeText(w).catch(function () {}); }
    note.textContent = w
      ? 'Your review is copied. On Google, pick your stars, tap the box, paste it and tap Post.'
      : 'Google opened in a new tab. Pick your stars, write a few words and tap Post.';
  });
})();
