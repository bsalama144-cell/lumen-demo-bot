/* __NAME__, page behaviour. Vanilla JS, no dependencies, no build step.
   - current year, mobile menu, one FAQ answer open at a time
   - quote, callback and private feedback forms post to /api/lead (the demos site's own endpoint), which texts the
     owner the request; on any failure the form shows the phone number as a link, so nothing is quietly lost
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

  document.querySelectorAll('.js-lead-form').forEach(function (form) {
    var status = form.querySelector('.js-form-status');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var trap = form.querySelector('[name="botcheck"]');
      var name = form.querySelector('[name="name"]');
      var phone = form.querySelector('[name="phone"]');
      if (!name.value.trim() || !phone.value.trim()) {
        setStatus(status, 'err', 'Please add your name and phone number so we can call you back.');
        (name.value.trim() ? phone : name).focus();
        return;
      }
      var get = function (n) { var f = form.querySelector('[name="' + n + '"]'); return f ? (f.type === 'checkbox' ? (f.checked ? 'yes' : '') : f.value) : ''; };
      var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.value; }).join(', ');
      var body = {
        page: window.location.pathname, kind: form.getAttribute('data-kind') || 'quote',
        name: name.value, phone: phone.value, where: get('where'), message: get('message'),
        consent: get('consent'), rating: get('rating'), reasons: reasons, botcheck: trap && trap.checked ? 'on' : ''
      };
      var button = form.querySelector('button[type="submit"]');
      var label = button.textContent;
      button.disabled = true;
      button.textContent = 'Sending...';
      fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
        .then(function () {
          form.reset();
          setStatus(status, 'ok', form.getAttribute('data-success') || 'Thank you. Your request was sent and we will call you back. If it cannot wait, call ', true, '.');
        })
        .catch(function () { setStatus(status, 'err', 'That did not go through. Please call us on ', true, ' and we will sort it on the phone.'); })
        .then(function () { button.disabled = false; button.textContent = label; });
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
