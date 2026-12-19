/* The Welding Guy's, page behaviour. Vanilla JS, no dependencies, no build step.
   - sections rise in on scroll, current year, mobile menu, one FAQ answer open at a time
   - quote forms: his GoHighLevel form, started once the page is up (the end of this file). Private feedback (1 to 3
     stars) is emailed to him by the lumen-mail Worker
   - the review funnel: 4 or 5 stars go to Google, 3 or fewer go privately to the owner */
(function () {
  'use strict';
  var PHONE_DISPLAY = "(518) 425-9353";
  var PHONE_TEL = "tel:+15184259353";

  // sections and cards rise in as they come into view (styles.css, .reveal); without IntersectionObserver they just show
  var reveals = document.querySelectorAll('.reveal');
  if (reveals.length && 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('js');
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); seen.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { seen.observe(el); });
    // anything a jump link lands on shows at once
    window.addEventListener('hashchange', function () { reveals.forEach(function (el) { el.classList.add('is-in'); }); });
  }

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

  // Services opens the list of service pages
  document.querySelectorAll('.nav-drop').forEach(function (drop) {
    var btn = drop.querySelector('.nav-drop__btn');
    var menu = drop.querySelector('.nav-drop__menu');
    if (!btn || !menu) return;
    var setMenu = function (open) { menu.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); };
    btn.addEventListener('click', function () { setMenu(menu.hidden); });
    document.addEventListener('click', function (e) { if (!drop.contains(e.target)) setMenu(false); });
    drop.addEventListener('focusout', function (e) { if (e.relatedTarget && !drop.contains(e.relatedTarget)) setMenu(false); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); btn.focus(); } });
  });

  // the call bar's Chat button opens the chat (its bubble is hidden on phones); if the chat cannot load, it calls
  document.querySelectorAll('.js-open-chat').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var bubble = document.querySelector('.lmc-bubble');
      if (bubble) bubble.click(); else window.location.href = PHONE_TEL;
    });
  });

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

  // his quote forms are his GoHighLevel form "Quote request", started once the page is up (the end of this file), so
  // only the private 1 to 3 star form below posts from here (Baraa, 2026-11-23)
  var SMS_TO = PHONE_TEL.replace(/^tel:/, '');
  // private feedback (1 to 3 stars) is emailed to him by the lumen-mail Worker; the visitor stays on the page
  var FEEDBACK_URL = 'https://lumen-mail.bsalama144.workers.dev/send';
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
      if (form.getAttribute('data-kind') === 'feedback') {
        var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.value; }).join(', ');
        var button = form.querySelector('button[type="submit"]');
        var label = button.textContent;
        button.disabled = true;
        button.textContent = 'Sending...';
        fetch(FEEDBACK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          site: "theweldingguys", kind: 'feedback', hp: '', ms: Math.round(performance.now()), page: window.location.pathname, business: business(), rating: get('rating'), reasons: reasons,
          message: get('message'), name: get('name'), phone: get('phone') }) })
          .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
          .then(function () { form.reset(); setStatus(status, 'ok', "Submitted. Antonio will reach out."); })
          .catch(function () { setStatus(status, 'err', 'That did not go through. Please call us on ', true, ' and we will sort it on the phone.'); })
          .then(function () { button.disabled = false; button.textContent = label; });
        return;
      }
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

(function () {
  'use strict';
  if (!document.querySelector('.ghl-form iframe[data-src]')) return;
  var over = false, loaded = document.readyState === 'complete', drawn = false;
  function run() {
    if (over) return;
    over = true;
    document.querySelectorAll('.ghl-form iframe[data-src]').forEach(function (frame) {
      if (!frame.getAttribute('src')) frame.src = frame.getAttribute('data-src');
    });
    var embed = document.createElement('script');
    embed.src = 'https://link.msgsndr.com/js/form_embed.js';
    document.body.appendChild(embed);
  }
  function frames() {
    if (loaded && drawn) requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(run, 0); }); });
  }
  function isDrawn() {
    if (drawn) return;
    drawn = true;
    frames();
  }
  var hero = document.querySelector('.hero__media');
  if (!hero) {
    isDrawn();
  } else {
    hero.addEventListener('error', isDrawn);
    var kinds = window.PerformanceObserver && PerformanceObserver.supportedEntryTypes;
    if (kinds && kinds.indexOf('largest-contentful-paint') !== -1) {
      var report = new PerformanceObserver(function (list) {
        if (list.getEntries().some(function (e) { return e.element === hero; })) { report.disconnect(); isDrawn(); }
      });
      report.observe({ type: 'largest-contentful-paint', buffered: true });
    } else if (hero.decode) {
      hero.decode().then(isDrawn, isDrawn);
    } else {
      isDrawn();
    }
  }
  function onLoad() {
    loaded = true;
    frames();
    setTimeout(isDrawn, 4000);
  }
  if (loaded) onLoad();
  else window.addEventListener('load', onLoad);
  setTimeout(run, 10000);
})();
