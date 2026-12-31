(function () {
  'use strict';
  var PHONE_TEL = document.body.getAttribute('data-tel') || '';

  var slides = document.querySelectorAll('[data-slide]');
  if (slides.length && 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    Array.prototype.forEach.call(slides, function (box) {
      Array.prototype.forEach.call(box.children, function (c, i) { c.classList.add('reveal'); c.style.transitionDelay = (i % 3) * 90 + 'ms'; io.observe(c); });
    });
  }

  var head = document.querySelector('.site-header');
  if (head) {
    var onScroll = function () { head.classList.toggle('is-scrolled', window.scrollY > 24); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  var onFloat = function () { document.body.classList.toggle('show-float', window.scrollY > window.innerHeight * 0.6); };
  onFloat();
  window.addEventListener('scroll', onFloat, { passive: true });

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
    window.addEventListener('resize', function () { if (window.innerWidth >= 1240 && mobileNav.getAttribute('data-open') === 'true') setNav(false); });
  }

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
      faqs.forEach(function (o) { if (o !== item && o.parentElement === item.parentElement) o.open = false; });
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

(function () {
  'use strict';
  var forms = [].slice.call(document.querySelectorAll('.js-lead-form'));
  if (!forms.length) return;
  var body = document.body;
  var PHONE_TEL = body.getAttribute('data-tel') || '';
  var PHONE_DISPLAY = body.getAttribute('data-phone') || '';
  var SITE_ID = body.getAttribute('data-mail-site') || '';
  var OK = body.getAttribute('data-mail-ok') || 'Submitted.';
  var MAIL_URL = 'https://lumen-mail.bsalama144.workers.dev/send';
  var SMS_TO = PHONE_TEL.replace(/^tel:/, '');
  var canText = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var loadedAt = Date.now();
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
  function answer(el, state, before, withPhone, after) {
    setStatus(el, state, before, withPhone, after);
    if (!el) return;
    var bar = document.querySelector('.mobile-bar'), view = window.visualViewport;
    var edge = bar && bar.offsetHeight ? bar.getBoundingClientRect().top : window.innerHeight;
    if (view) edge = Math.min(edge, view.offsetTop + view.height); // a phone's keyboard, when it is still open
    var hidden = el.getBoundingClientRect().bottom + 24 - edge;
    if (hidden > 0) window.scrollBy(0, hidden);
  }
  forms.forEach(function (form) {
    if (!/\d{7}/.test(SMS_TO.replace(/\D/g, ''))) { form.hidden = true; return; }
    var status = form.querySelector('.js-form-status');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var get = function (n) { var f = form.querySelector('[name="' + n + '"]'); return f ? String(f.value || '').trim() : ''; };
      if (!get('name') || !get('phone')) {
        setStatus(status, 'err', 'Please add your name and phone number so we can call you back.');
        var miss = form.querySelector(get('name') ? '[name="phone"]' : '[name="name"]');
        if (miss) miss.focus();
        return;
      }
      if (form.getAttribute('data-kind') === 'feedback') {
        var reasons = [].slice.call(form.querySelectorAll('.rate__issues input:checked')).map(function (i) { return i.value; }).join(', ');
        var button = form.querySelector('button[type="submit"]');
        var label = button.textContent;
        var rating = get('rating') || String(document.querySelectorAll('.js-rate .rate__star.is-lit').length || '');
        button.disabled = true;
        button.textContent = 'Sending...';
        fetch(MAIL_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          site: SITE_ID, kind: 'feedback', page: window.location.pathname, rating: rating, reasons: reasons,
          message: get('message'), name: get('name'), phone: get('phone'), hp: get('hp') || '', ms: Date.now() - loadedAt }) })
          .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
          .then(function () { form.reset(); answer(status, 'ok', OK); })
          .catch(function () { answer(status, 'err', 'That did not go through. Please call us on ', true, ' and we will sort it on the phone.'); })
          .then(function () { button.disabled = false; button.textContent = label; });
        return;
      }
      var tablet = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ||
        (/Android/.test(navigator.userAgent) && !/Mobile/.test(navigator.userAgent));
      if (!canText || tablet) {
        var phoneField = form.querySelector('[name="phone"]');
        if (get('phone').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10) {
          phoneField.focus({ preventScroll: true });
          answer(status, 'err', 'Please check your phone number. It needs all 10 digits, area code first.');
          return;
        }
        var sendButton = form.querySelector('button[type="submit"]');
        var sendLabel = sendButton.textContent;
        sendButton.disabled = true;
        sendButton.textContent = 'Sending...';
        fetch(MAIL_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          site: SITE_ID, kind: 'quote', page: window.location.pathname, name: get('name'), phone: get('phone'),
          need: [get('service'), get('where') && 'Address or town: ' + get('where'), get('message')].filter(Boolean).join(' | '),
          hp: get('hp') || '', ms: Date.now() - loadedAt }) })
          .then(function (res) { return res.json().then(function (j) { if (!res.ok || !j.ok) throw new Error('rejected'); }); })
          .then(function () { form.reset(); answer(status, 'ok', OK + ' In a hurry? Call ', true, '.'); })
          .catch(function () { answer(status, 'err', 'That did not go through. Please call or text us at ', true, '.'); })
          .then(function () { sendButton.disabled = false; sendButton.textContent = sendLabel; });
        return;
      }
      if (!canText) { answer(status, 'ok', 'Call or text us at ', true, '.'); return; }
      var lines = ["Hi, this is " + get('name') + ". I'd like to get a quote.", get('service') && "It's for " + get('service') + ".", get('message'),
        get('where') && "I'm at " + get('where') + ".", "You can reach me at " + get('phone') + ". Thanks!"];
      answer(status, 'ok', 'Your texting app is opening with your message to ', true, '. Tap send there.');
      window.location.href = 'sms:' + SMS_TO + '?&body=' + encodeURIComponent(lines.filter(Boolean).join('\n'));
    });
  });
})();

(function () {
  'use strict';
  [].forEach.call(document.querySelectorAll('.js-slides'), function (root) {
    var slides = [].slice.call(root.querySelectorAll('.slide'));
    if (slides.length < 2) return;
    var count = root.querySelector('.js-slides-count');
    var pause = root.querySelector('.js-slides-pause');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var WAIT = 5000, cur = 0, playing = !reduce, inView = false, held = false, timer = 0;
    function photo(n) { var im = slides[n].querySelector('img'); if (im && im.loading === 'lazy') im.loading = 'eager'; }
    function show(n) {
      n = (n + slides.length) % slides.length;
      if (n === cur) return;
      photo(n);
      slides[cur].classList.remove('is-active');
      slides[cur].setAttribute('aria-hidden', 'true');
      cur = n;
      slides[cur].classList.add('is-active');
      slides[cur].removeAttribute('aria-hidden');
      if (count) count.textContent = (cur + 1) + ' / ' + slides.length;
      photo((cur + 1) % slides.length);
    }
    function schedule() {
      clearTimeout(timer);
      if (playing && inView && !held && !document.hidden) timer = setTimeout(function () { show(cur + 1); schedule(); }, WAIT);
    }
    function setPlaying(on) {
      playing = on;
      root.classList.toggle('is-paused', !on);
      if (pause) pause.setAttribute('aria-label', on ? 'Pause the slideshow' : 'Play the slideshow');
      schedule();
    }
    root.querySelector('.js-slides-prev').addEventListener('click', function () { show(cur - 1); schedule(); });
    root.querySelector('.js-slides-next').addEventListener('click', function () { show(cur + 1); schedule(); });
    if (pause) pause.addEventListener('click', function () { setPlaying(!playing); });
    root.addEventListener('mouseenter', function () { held = true; schedule(); });
    root.addEventListener('mouseleave', function () { held = false; schedule(); });
    root.addEventListener('focusin', function () { held = true; schedule(); });
    root.addEventListener('focusout', function (e) { if (!root.contains(e.relatedTarget)) { held = false; schedule(); } });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { show(cur - 1); e.preventDefault(); }
      if (e.key === 'ArrowRight') { show(cur + 1); e.preventDefault(); }
    });
    var frame = root.querySelector('.slides__frame'), x0 = null;
    frame.addEventListener('pointerdown', function (e) { x0 = e.clientX; });
    frame.addEventListener('pointerup', function (e) {
      if (x0 === null) return;
      var dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 40) { show(cur + (dx < 0 ? 1 : -1)); schedule(); }
    });
    frame.addEventListener('pointercancel', function () { x0 = null; });
    document.addEventListener('visibilitychange', schedule);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) { inView = entries[0].isIntersecting; if (inView) photo(1); schedule(); }, { threshold: 0.5 }).observe(frame);
    } else { inView = true; }
    setPlaying(playing);
  });
})();
