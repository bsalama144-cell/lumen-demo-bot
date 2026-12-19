/* Wagner Motors, page behaviour.
   Vanilla JS, no dependencies, no build step.
   - current year in the footer
   - mobile nav toggle
   - scroll reveal
   - one FAQ answer open at a time
   - lead forms posted to Web3Forms, with a loud failure state
*/
(function () {
  'use strict';

  /* Replace with the live Web3Forms access key before launch. While this
     placeholder is in place the form refuses to submit and shows the phone
     number as a link, so a not-yet-wired form still turns into a call
     instead of quietly swallowing the enquiry. */
  var WEB3FORMS_ACCESS_KEY = 'YOUR_WEB3FORMS_ACCESS_KEY';
  var PHONE_DISPLAY = '(928) 537-3207';
  var PHONE_TEL = 'tel:+19285373207';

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
      subject: form.getAttribute('data-subject') || 'New enquiry from the Wagner Motors website',
      from_name: 'Wagner Motors website'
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
        setStatus(status, 'err', 'This form is not connected yet. Please call the shop on ', true, '.');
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
        setStatus(status, 'ok', 'Thank you. Your message has reached the shop and we will call you back during opening hours. If it cannot wait, call ', true, '.');
      }).catch(function () {
        setStatus(status, 'err', 'That did not go through. Please call the shop on ', true, ' and we will sort it on the phone.');
      }).then(function () {
        button.disabled = false;
        button.textContent = label;
      });
    });
  });
})();
