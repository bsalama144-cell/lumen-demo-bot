/* UV Protect Window Tint & Wraps: page behaviour. Plain JS, no libraries.
   - the phone menu, one question open at a time, the year in the footer, the shade guide
   - the quote form: on a phone it opens the visitor's own texting app with the request written out to (916) 832-5692
     (his cell, which takes texts; calls go to the main line, (916) 430-6569);
     on a computer or a tablet lumen-mail emails the request to the shop (kind quote)
   - Chat in the phone call bar opens the chat (lumen-chat); if the chat did not load, it opens a text to the shop
   - how did we do: 4 or 5 stars open the Google review box, 1 to 3 stars open a private note to the owner, which
     lumen-mail emails to him (site uvprotectauto)
   - his videos: muted loops that play only while on screen, no buttons; the still frame for anyone whose phone asks
     for less motion
   - the bar at the top: clear over a page's big picture, black once the page moves or the menu opens */
(function () {
  'use strict';
  var PHONE_DISPLAY = '(916) 430-6569';
  var PHONE_TEL = 'tel:+19164306569';
  var SMS_TO = '+19168325692';
  var FEEDBACK_URL = 'https://lumen-mail.bsalama144.workers.dev/send';

  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  document.querySelectorAll('.js-open-chat').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var bubble = document.querySelector('.lmc-bubble');
      if (bubble) bubble.click();
      else window.location.href = 'sms:' + SMS_TO;
    });
  });

  // a shop closed for a while (build/closed.json): the chat's own answers still say both shops are open, so an answer that
  // names the shops gets the closed line after it until the shop opens again
  var root = document.documentElement;
  var closed = root.getAttribute('data-closed');
  if (closed && !root.classList.contains('reopened') && 'MutationObserver' in window) {
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1 || !n.classList.contains('lmc-msg-bot')) return;
          if (/both (of our )?shops|Julliard/i.test(n.textContent) && n.textContent.indexOf(closed) < 0) n.appendChild(document.createTextNode(' ' + closed));
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  var toggle = document.getElementById('nav-toggle');
  var menu = document.getElementById('mobile-nav');
  var bar = document.querySelector('.site-header');
  var solid = function () {
    if (!bar) return;
    var open = menu && menu.getAttribute('data-open') === 'true';
    bar.classList.toggle('is-solid', open || window.scrollY > 24);
  };
  if (bar && document.body.classList.contains('has-cover')) {
    solid();
    window.addEventListener('scroll', solid, { passive: true });
  }
  if (toggle && menu) {
    var setMenu = function (open) {
      menu.setAttribute('data-open', open ? 'true' : 'false');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      solid();
    };
    toggle.addEventListener('click', function () { setMenu(menu.getAttribute('data-open') !== 'true'); });
    menu.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.getAttribute('data-open') === 'true') { setMenu(false); toggle.focus(); } });
  }

  var faqs = document.querySelectorAll('details.faq');
  faqs.forEach(function (item) {
    item.addEventListener('toggle', function () {
      if (item.open) faqs.forEach(function (o) { if (o !== item && o.parentNode === item.parentNode) o.open = false; });
    });
  });

  function status(el, state, before, phone, after) {
    if (!el) return;
    el.setAttribute('data-state', state);
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(document.createTextNode(before));
    if (phone) {
      var a = document.createElement('a');
      a.href = PHONE_TEL;
      a.textContent = PHONE_DISPLAY;
      el.appendChild(a);
      el.appendChild(document.createTextNode(after || '.'));
    }
  }
  // the answer stands under the button, often below the edge of the window or behind the Call bar, and the form empties when
  // it is sent: the page moves up until the answer shows. Not for an empty field: there the page stays at the field
  function answer(el, state, before, withPhone, after) {
    status(el, state, before, withPhone, after);
    if (!el) return;
    var bar = document.querySelector('.mobile-bar'), view = window.visualViewport;
    var edge = bar && bar.offsetHeight ? bar.getBoundingClientRect().top : window.innerHeight;
    if (view) edge = Math.min(edge, view.offsetTop + view.height); // a phone's keyboard, when it is still open
    var hidden = el.getBoundingClientRect().bottom + 24 - edge;
    if (hidden > 0) window.scrollBy(0, hidden);
  }

  // phones only: a tablet often cannot send a text (an iPad without an iPhone), so its request is emailed like a computer's
  var canText = /iPhone|iPod/i.test(navigator.userAgent) || (/Android/i.test(navigator.userAgent) && /Mobile/i.test(navigator.userAgent));
  var business = function () {
    var b = document.querySelector('a.brand[aria-label]');
    return b ? b.getAttribute('aria-label').replace(/,\s*home$/i, '') : document.title.split('|').pop().trim();
  };

  // a phone number we can call back: 10 digits, or 11 starting with 1
  var phoneOk = function (v) { var d = String(v).replace(/\D/g, ''); if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1); return d.length === 10; };
  var flag = function (field, bad) { if (!field) return; if (bad) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid'); };

  // a computer cannot open a text and a tablet often cannot, so there the quote form emails the shop instead, and its note says so
  if (!canText) {
    document.querySelectorAll('.js-quote-note').forEach(function (note) {
      while (note.firstChild) note.removeChild(note.firstChild);
      note.appendChild(document.createTextNode('Sending emails your request to the shop. Prefer to talk? Call '));
      var a = document.createElement('a');
      a.href = PHONE_TEL;
      a.textContent = PHONE_DISPLAY;
      note.appendChild(a);
      note.appendChild(document.createTextNode('.'));
    });
  }

  document.querySelectorAll('.js-lead-form').forEach(function (form) {
    var out = form.querySelector('.js-form-status');
    var nameField = form.querySelector('[name="name"]');
    var phoneField = form.querySelector('[name="phone"]');
    [nameField, phoneField].forEach(function (f) { if (f) f.addEventListener('input', function () { flag(f, false); }); });
    var button = form.querySelector('button[type="submit"]');
    var label = button ? button.textContent : '';
    var busy = function (on) { if (!button) return; button.disabled = on; button.textContent = on ? 'Sending...' : label; };
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var get = function (n) { var f = form.querySelector('[name="' + n + '"]'); return f ? String(f.value || '').trim() : ''; };
      if (!get('name') || !get('phone')) {
        flag(nameField, !get('name'));
        flag(phoneField, !get('phone'));
        status(out, 'err', 'Please add your name and phone number so we can get back to you.');
        (get('name') ? phoneField : nameField).focus();
        return;
      }
      if (!phoneOk(get('phone'))) {
        flag(phoneField, true);
        phoneField.focus({ preventScroll: true });
        answer(out, 'err', 'Please check your phone number. It needs all 10 digits, area code first.');
        return;
      }
      flag(nameField, false);
      flag(phoneField, false);
      var send = function (payload, done, fail) {
        busy(true);
        fetch(FEEDBACK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
          .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
          .then(function () { form.reset(); done(); })
          .catch(fail)
          .then(function () { busy(false); });
      };
      var base = { site: 'uvprotectauto', hp: get('hp_field'), ms: Math.round(performance.now()), page: window.location.pathname, name: get('name'), phone: get('phone') };
      if (form.getAttribute('data-kind') === 'feedback') {
        var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.value; }).join(', ');
        base.kind = 'feedback';
        base.business = business();
        base.rating = get('rating');
        base.reasons = reasons;
        base.message = get('message');
        send(base,
          function () { answer(out, 'ok', 'Submitted. Thank you for telling us. If you would rather talk, call ', true, '.'); },
          function () { answer(out, 'err', 'That did not go through. Please call us at ', true, ' so we can hear what happened.'); });
        return;
      }
      if (!canText) {
        base.kind = 'quote';
        base.need = get('message');
        send(base,
          function () { answer(out, 'ok', 'Sent. Your request is with the shop. In a hurry? Call ', true, '.'); },
          function () { answer(out, 'err', 'That did not go through. Please call or text us at ', true, '.'); });
        return;
      }
      var lines = ['Hi, this is ' + get('name') + ". I'd like to get a quote.", get('message'), 'You can reach me at ' + get('phone') + '. Thanks!'];
      // no number here: texts go to his cell, and the note under the button already names it (calls go to the main line)
      answer(out, 'ok', 'Your texting app is opening with your request written out. Tap send there.');
      window.location.href = 'sms:' + SMS_TO + '?&body=' + encodeURIComponent(lines.filter(Boolean).join('\n'));
    });
  });
})();

// the shade guide: tap a shade to see it across the whole picture, tap it again to see all five side by side
(function () {
  'use strict';
  document.querySelectorAll('.js-shades').forEach(function (box) {
    var pic = box.querySelector('.shades__pic');
    var btns = [].slice.call(box.querySelectorAll('.shades__btn'));
    btns.forEach(function (b) {
      b.addEventListener('click', function () {
        var on = b.getAttribute('aria-pressed') !== 'true';
        btns.forEach(function (o) { o.setAttribute('aria-pressed', String(on && o === b)); });
        if (on) { pic.style.setProperty('--one', b.getAttribute('data-dark')); box.setAttribute('data-one', ''); }
        else box.removeAttribute('data-one');
      });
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
  var words = ['', 'Poor', 'Not great', 'Okay', 'Good', 'Excellent'];
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var chosen = 0;
  var light = function (n) { stars.forEach(function (s, i) { s.classList.toggle('is-lit', i < n); }); };
  var show = function (panel) { panel.hidden = false; panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' }); };
  // 4 or 5 stars open Google's review box in a new tab at once (Baraa, 2026-11-11). window.open runs inside the tap,
  // which phone browsers allow; if it is blocked, or this page is still in front 1.5 seconds later, the plain link shows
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
    star.addEventListener('pointerenter', function () { light(n); if (hint) hint.textContent = words[n]; });
    star.addEventListener('pointerleave', function () { light(chosen); if (hint) hint.textContent = words[chosen]; });
    star.addEventListener('click', function () {
      chosen = n;
      light(n);
      if (hint) hint.textContent = words[n];
      stars.forEach(function (o, k) { o.setAttribute('aria-pressed', String(k === i)); });
      if (value) value.value = String(n);
      good.hidden = true;
      bad.hidden = n >= 4;
      if (n >= 4) toGoogle(); else show(bad);
    });
  });
})();

(function () {
  'use strict';
  // his videos: each plays (muted, looping) only while it is on screen, with no buttons. A phone set to reduce
  // motion keeps the still frame. A phone that refuses to play video by itself (Low Power Mode, for one) keeps the
  // still frame until the visitor first taps the page, then plays what is on screen
  var clips = Array.prototype.slice.call(document.querySelectorAll('.js-clip'));
  if (!clips.length) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var wide = window.matchMedia && window.matchMedia('(min-width: 1024px)').matches;
  var refused = false;
  var start = function (c) {
    // the file is only asked for the first time the video plays: the smaller cut on a phone where there is one
    if (!c.video.getAttribute('src')) c.video.setAttribute('src', (!wide && c.video.getAttribute('data-src-small')) || c.video.getAttribute('data-src'));
    var p = c.video.play();
    if (p && p.catch) p.catch(function (err) {
      if (!err || err.name !== 'NotAllowedError' || refused) return;
      refused = true;
      var retry = function () {
        document.removeEventListener('touchend', retry);
        document.removeEventListener('click', retry);
        clips.forEach(function (box) { if (box.clipState.onScreen) start(box.clipState); });
      };
      document.addEventListener('touchend', retry, { passive: true });
      document.addEventListener('click', retry);
    });
  };
  var seen = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var c = e.target.clipState;
      c.onScreen = e.isIntersecting;
      if (c.onScreen) start(c); else c.video.pause();
    });
  }, { threshold: 0.2 }) : null;
  clips.forEach(function (box) {
    var c = { video: box.querySelector('video'), onScreen: !seen };
    box.clipState = c;
    // the still frame stays until the video really moves, so a slow phone never shows a blank box
    c.video.addEventListener('playing', function () { box.classList.add('is-live'); });
    if (seen) seen.observe(box); else start(c);
  });
})();
