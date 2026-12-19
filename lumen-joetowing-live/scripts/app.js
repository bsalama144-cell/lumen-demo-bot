/* Joe Towing & Recovery, page behaviour.
   Vanilla JS, no dependencies, no build step.
   - current year in the footer
   - mobile nav toggle
   - scroll reveal
   - one FAQ answer open at a time
   - lead forms posted to Web3Forms, with a loud failure state
*/
(function () {
  'use strict';

  /* Demo key: never ships on a live site. At launch swap in the client's own
     Web3Forms key. If the placeholder is ever put back the form refuses to submit and shows the phone
     number as a link, so a not-yet-wired form still turns into a call
     instead of quietly swallowing the enquiry. */
  var WEB3FORMS_ACCESS_KEY = '7d2f88b8-05fc-41f5-9428-7a544cc8d129';
  var PHONE_DISPLAY = '(502) 702-6706';
  var PHONE_TEL = 'tel:+15027026706';

  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ---- mobile nav ---- */
  var toggle = document.getElementById('nav-toggle');
  var mobileNav = document.getElementById('mobile-nav');
  if (toggle && mobileNav) {
    var setNav = function (open) {
      mobileNav.setAttribute('data-open', open ? 'true' : 'false');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', function () {
      setNav(mobileNav.getAttribute('data-open') !== 'true');
    });
    mobileNav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () { setNav(false); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mobileNav.getAttribute('data-open') === 'true') {
        setNav(false);
        toggle.focus();
      }
    });
  }

  /* ---- scroll reveal ---- */
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var targets = document.querySelectorAll('.card, .tile, .step, .review, .value-item, .feature, .fit');
  if (!reduced && 'IntersectionObserver' in window) {
    targets.forEach(function (el) { el.classList.add('reveal'); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -60px 0px', threshold: 0.08 });
    targets.forEach(function (el) { io.observe(el); });

    /* Two safety nets so nothing stays hidden for anyone who never scrolls:
       print, and any renderer that captures the page without moving it. */
    var revealAll = function () {
      targets.forEach(function (el) { el.classList.add('is-visible'); io.unobserve(el); });
    };
    window.addEventListener('beforeprint', revealAll);
    window.setTimeout(revealAll, 4000);
  }

  /* ---- FAQ, one open at a time ---- */
  var faqs = document.querySelectorAll('details.faq');
  faqs.forEach(function (item) {
    item.addEventListener('toggle', function () {
      if (!item.open) return;
      faqs.forEach(function (other) { if (other !== item) other.open = false; });
    });
  });

  /* ---- lead forms ---- */
  /* Status messages are built as nodes rather than text so the phone number
     is a real click to call link inside the failure message. */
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

  function send(form, payload) {
    var body = {
      access_key: WEB3FORMS_ACCESS_KEY,
      subject: form.getAttribute('data-subject') || 'New tow request from the Joe Towing & Recovery website',
      from_name: 'Joe Towing & Recovery website'
    };
    Object.keys(payload).forEach(function (key) { body[key] = payload[key]; });

    return fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().then(function (json) {
        if (!res.ok || !json.success) throw new Error('submission rejected');
        return json;
      });
    });
  }

  document.querySelectorAll('.js-lead-form').forEach(function (form) {
    var status = form.querySelector('.js-form-status');

    form.addEventListener('submit', function (event) {
      event.preventDefault();

      /* honeypot: real people never see or tick this */
      var trap = form.querySelector('[name="botcheck"]');
      if (trap && trap.checked) return;

      var name = form.querySelector('[name="name"]');
      var phone = form.querySelector('[name="phone"]');
      if (!name.value.trim() || !phone.value.trim()) {
        setStatus(status, 'err', 'Please add your name and phone number so we can call you back.');
        (name.value.trim() ? phone : name).focus();
        return;
      }

      if (WEB3FORMS_ACCESS_KEY === 'YOUR_WEB3FORMS_ACCESS_KEY') {
        setStatus(status, 'err', 'This form is not connected yet. Please call us at ', true, '.');
        return;
      }

      var payload = {};
      new FormData(form).forEach(function (value, key) { if (key !== 'botcheck') payload[key] = value; });

      var button = form.querySelector('button[type="submit"]');
      var label = button.textContent;
      button.disabled = true;
      button.textContent = 'Sending...';

      send(form, payload).then(function () {
        form.reset();
        setStatus(status, 'ok', form.getAttribute('data-success') || 'Thank you. Your message was sent and we will call you back. If it cannot wait, call ', true, '.');
      }).catch(function () {
        setStatus(status, 'err', 'That did not go through. Please call us at ', true, ' and we will sort it on the phone.');
      }).then(function () {
        button.disabled = false;
        button.textContent = label;
      });
    });
  });
})();

/* ---- rate us: 4 or 5 stars go to Google, 3 or fewer go to the owner ---- */
(function () {
  'use strict';
  var root = document.querySelector('.js-rate');
  if (!root) return;
  var stars = [].slice.call(root.querySelectorAll('.rate__star'));
  var hint = root.querySelector('.rate__hint');
  var good = root.querySelector('[data-panel="good"]');
  var bad = root.querySelector('[data-panel="bad"]');
  var value = root.querySelector('.js-rate-value');
  var go = root.querySelector('.js-rate-google');
  var words = ['Tap to rate', 'Poor', 'Not great', 'Okay', 'Good', 'Excellent'];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var chosen = 0;

  function light(n) { stars.forEach(function (s, i) { s.classList.toggle('is-lit', i < n); }); }
  function show(panel) { panel.hidden = false; panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' }); }

  // 4 or 5 stars open the Google review box straight away, in a new tab (Baraa, 2026-11-11: no thank you box, nothing
  // copied). window.open runs inside the tap, with nothing awaited before it, which is what phone browsers allow. If
  // the browser blocks it anyway, or this page is still in front 1.5 seconds later, the plain "Leave your review on
  // Google" link shows: a tap on a link always opens.
  var left = false;
  window.addEventListener('blur', function () { left = true; });
  window.addEventListener('pagehide', function () { left = true; });
  document.addEventListener('visibilitychange', function () { if (document.hidden) left = true; });
  function toGoogle() {
    var tab = null;
    left = false;
    try { tab = window.open(go.href, '_blank'); } catch (e) { tab = null; }
    if (!tab) { show(good); return; }
    try { tab.opener = null; } catch (e) {}
    setTimeout(function () { if (!left && !document.hidden) show(good); }, 1500);
  }

  stars.forEach(function (star, i) {
    var n = i + 1;
    star.addEventListener('pointerenter', function () { light(n); hint.textContent = words[n]; });
    star.addEventListener('pointerleave', function () { light(chosen); hint.textContent = words[chosen]; });
    star.addEventListener('click', function () {
      chosen = n;
      light(n);
      hint.textContent = words[n];
      stars.forEach(function (o, k) { o.setAttribute('aria-pressed', String(k === i)); });
      if (value) value.value = String(n);
      good.hidden = true;
      bad.hidden = n >= 4;
      if (n >= 4) toGoogle();
      else show(bad);
    });
  });
})();

/* ---- text path: on a phone, forms marked data-sms get a button that opens the
   visitor's own messaging app, addressed to Joe, with what they typed written in.
   The email button stays underneath it. Desktop keeps the email path only. ---- */
(function () {
  'use strict';
  var TO = '+15027026706';
  if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
  document.querySelectorAll('form[data-sms]').forEach(function (form) {
    var submit = form.querySelector('button[type="submit"]');
    var status = form.querySelector('.js-form-status');
    if (!submit) return;
    var text = document.createElement('a');
    text.className = 'btn btn--accent btn--block js-sms';
    text.href = 'sms:' + TO;
    text.textContent = 'Text it to us';
    submit.parentNode.insertBefore(text, submit);
    submit.classList.remove('btn--accent');
    submit.classList.add('btn--outline');
    submit.textContent = 'Or send the form';
    text.addEventListener('click', function (event) {
      var val = function (n) { var el = form.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
      var name = val('name');
      var phone = val('phone');
      if (!name || !phone) {
        event.preventDefault();
        if (status) {
          status.setAttribute('data-state', 'err');
          status.textContent = 'Please add your name and phone number so we can call you back.';
        }
        return;
      }
      var body = [name + ', ' + phone, val('service'), val('location'), val('message')].filter(Boolean).join('. ');
      // iOS reads &body= and Android reads ?body=, so ?&body= carries both.
      text.href = 'sms:' + TO + '?&body=' + encodeURIComponent(body);
    });
  });
})();
