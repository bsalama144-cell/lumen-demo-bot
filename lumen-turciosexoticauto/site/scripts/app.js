/* Turcios Exotic Auto Body Shop Inc., page behaviour. Vanilla JS, no dependencies, no build step.
   - sections rise in on scroll, current year, mobile menu, one FAQ answer open at a time
   - quote and callback forms open the visitor's texting app with the request written to the business's number; a
     device that cannot text shows the number to call or text. Private feedback is emailed to Lumen (feedback-worker/)
   - the review funnel: 4 or 5 stars go to Google, 3 or fewer go privately to the owner */
(function () {
  'use strict';
  var PHONE_DISPLAY = "(224) 490-5096";
  var PHONE_TEL = "tel:+12244905096";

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

  // the quote form opens the visitor's own texting app, written as they would text it, to the business's number (the
  // same as the call buttons); a device that cannot text (a laptop) gets the number instead (Baraa, 2026-11-06)
  var SMS_TO = PHONE_TEL.replace(/^tel:/, '');
  var canText = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  // private feedback (1 to 3 stars) is emailed to Baraa by feedback-worker/; the visitor stays on the page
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
          site: "turciosexoticauto", kind: 'feedback', hp: '', ms: Math.round(performance.now()), page: window.location.pathname, business: business(), rating: get('rating'), reasons: reasons,
          message: get('message'), name: get('name'), phone: get('phone') }) })
          .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
          .then(function () { form.reset(); setStatus(status, 'ok', 'Thank you, your feedback was sent to the owner. If you would rather talk, call ', true, '.'); })
          .catch(function () { setStatus(status, 'err', 'That did not go through. Please call us on ', true, ' and we will sort it on the phone.'); })
          .then(function () { button.disabled = false; button.textContent = label; });
        return;
      }
      if (!canText) { setStatus(status, 'ok', 'Call or text us at ', true, '.'); return; }
      // written the way the customer would text it themselves
      var lines = ["Hi, this is " + get('name') + ". I'd like to get a quote.", get('message'),
        get('where') && "I'm at " + get('where') + ".", "You can reach me at " + get('phone') + ". Thanks!"];
      setStatus(status, 'ok', 'Your texting app is opening with your message to ', true, '. Tap send there.');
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

// his GoHighLevel forms load once the page has shown, so they never hold it up. Each frame gets its address first, because
// GoHighLevel's script sizes the frames that have one when it starts. They start two animation frames after the load event:
// on a fast connection that event can come before the first paint. If it is held up, they start after 6 seconds. The
// private 1 to 3 star form gets its address when a star is picked, with the count for his alert. The build's own browser
// checks run on this machine's address, and they never open his real form
(function () {
  'use strict';
  var frames = [].slice.call(document.querySelectorAll('.ghl-form iframe[data-form-id]'));
  if (!frames.length || /^(127\.0\.0\.1|localhost)$/.test(window.location.hostname)) return;
  var panel = document.querySelector('.rate__panel .ghl-form iframe[data-form-id]');
  var started = false, stars = 0;
  function address(frame) { return 'https://api.leadconnectorhq.com/widget/form/' + frame.getAttribute('data-form-id'); }
  function loadPrivate() {
    if (!panel || !stars) return;
    var src = address(panel) + '?stars=' + stars;
    if (panel.getAttribute('src') !== src) panel.src = src;
  }
  function start() {
    if (started) return;
    started = true;
    frames.forEach(function (frame) { if (frame !== panel) frame.src = address(frame); });
    loadPrivate();
    var embed = document.createElement('script');
    embed.src = 'https://link.msgsndr.com/js/form_embed.js';
    document.body.appendChild(embed);
  }
  if (panel) document.querySelectorAll('.js-rate .rate__star').forEach(function (star) {
    star.addEventListener('click', function () {
      var n = Number(star.getAttribute('data-rating'));
      if (n >= 4) return;
      stars = n;
      if (started) loadPrivate();
    });
  });
  function afterPaint() { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(start, 0); }); }); }
  if (document.readyState === 'complete') afterPaint();
  else window.addEventListener('load', afterPaint);
  setTimeout(start, 6000);
})();
