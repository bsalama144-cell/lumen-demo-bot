/* LG Depot Appliances and HVAC, page behaviour. Vanilla JS, no dependencies, no build step.
   - sections rise in on scroll, current year, mobile menu, one FAQ answer open at a time
   - the quote and callback forms are his GoHighLevel form, sized by GoHighLevel's form_embed.js; 1 to 3 stars load his
     private GoHighLevel form with the star count on the end of its address. Both load once the page has shown
   - the slideshow of his job photos, the Services menu and the Chat button in the call bar
   - the review funnel: 4 or 5 stars go to Google, 3 or fewer go privately to the owner */
(function () {
  'use strict';
  var PHONE_TEL = "tel:+17547045833";

  // sections and cards rise in as they come into view (styles.css, .reveal); without IntersectionObserver they just show
  var reveals = document.querySelectorAll('.reveal');
  if (reveals.length && 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('js');
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); seen.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    var watching = false;
    var watch = function () { if (watching) return; watching = true; reveals.forEach(function (el) { seen.observe(el); }); };
    if (document.fonts && document.fonts.load) {
      Promise.all([document.fonts.load('800 1em Archivo'), document.fonts.load('400 1em Inter')]).then(watch, watch);
      setTimeout(watch, 1200);
    } else {
      watch();
    }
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
})();

(function () {
  'use strict';
  var root = document.querySelector('.js-rate');
  if (!root) return;
  var stars = [].slice.call(root.querySelectorAll('.rate__star'));
  var hint = root.querySelector('.rate__hint');
  var good = root.querySelector('[data-panel="good"]');
  var bad = root.querySelector('[data-panel="bad"]');
  var frame = bad && bad.querySelector('iframe[data-src]');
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
      if (frame && n < 4) { var src = frame.getAttribute('data-src') + '?stars=' + n; if (frame.getAttribute('src') !== src) frame.src = src; }
      good.hidden = true;
      bad.hidden = n >= 4;
      if (n >= 4) toGoogle();
      else show(bad);
    });
  });
})();

// the first screen is up once the page has finished loading and the hero picture is on screen (Baraa, 2026-11-18). Chrome
// reports the moment it has drawn the picture; a browser that does not report it (Safari) has the picture decoded instead;
// a page with no hero picture has nothing to wait for. Two animation frames later the waiting work starts: his forms and
// the other slideshow photos. If the picture is never reported, the work starts 4 seconds after the load event, and after
// 10 seconds at the very latest, so a customer always gets the forms
var lgFirstScreen = (function () {
  'use strict';
  var waiting = [], over = false, loaded = document.readyState === 'complete', drawn = false;
  function run() {
    if (over) return;
    over = true;
    waiting.forEach(function (fn) { fn(); });
    waiting = [];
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
  return function (fn) { if (over) fn(); else waiting.push(fn); };
})();

// the slideshow: his job photos change by themselves every few seconds while it is on screen, and stop while a pointer or
// the keyboard is on it, while the tab is hidden, after Pause, and always for anyone who asks for less motion. Swipe,
// the arrows and the arrow keys move it by hand. One photo shows at a time: the others are hidden, not parked off screen
(function () {
  'use strict';
  var root = document.querySelector('.js-slides');
  if (!root) return;
  var slides = [].slice.call(root.querySelectorAll('.slide'));
  var count = root.querySelector('.js-slides-count');
  var pause = root.querySelector('.js-slides-pause');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var WAIT = 5000;
  var cur = 0, playing = !reduce, inView = false, held = false, timer = 0;
  if (slides.length < 2) { root.querySelector('.slides__bar').hidden = true; return; }
  // only the first photo loads with the page (Baraa, 2026-11-18). The others keep their address in data-src and get it
  // the way his forms do, once the first screen is up (lgFirstScreen). A slide about to show gets its photo at once, in
  // case someone taps the arrows before that
  function photo(img) { if (img && !img.getAttribute('src') && img.getAttribute('data-src')) img.src = img.getAttribute('data-src'); }
  lgFirstScreen(function () { slides.forEach(function (s) { photo(s.querySelector('img')); }); });
  function show(n) {
    n = (n + slides.length) % slides.length;
    if (n === cur) return;
    photo(slides[n].querySelector('img'));
    slides[cur].classList.remove('is-active');
    slides[cur].setAttribute('aria-hidden', 'true');
    cur = n;
    slides[cur].classList.add('is-active');
    slides[cur].removeAttribute('aria-hidden');
    if (count) count.textContent = (cur + 1) + ' / ' + slides.length;
    var next = slides[(cur + 1) % slides.length].querySelector('img');
    if (next) { next.loading = 'eager'; photo(next); }
  }
  function schedule() {
    clearTimeout(timer);
    if (playing && inView && !held && !document.hidden) timer = setTimeout(function () { show(cur + 1); schedule(); }, WAIT);
  }
  function setPlaying(on) {
    playing = on;
    root.classList.toggle('is-paused', !on);
    pause.setAttribute('aria-label', on ? 'Pause the slideshow' : 'Play the slideshow');
    schedule();
  }
  root.querySelector('.js-slides-prev').addEventListener('click', function () { show(cur - 1); schedule(); });
  root.querySelector('.js-slides-next').addEventListener('click', function () { show(cur + 1); schedule(); });
  pause.addEventListener('click', function () { setPlaying(!playing); });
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
    new IntersectionObserver(function (entries) { inView = entries[0].isIntersecting; schedule(); }, { threshold: 0.5 }).observe(frame);
  } else { inView = true; }
  setPlaying(playing);
})();

// his GoHighLevel forms load once the first screen is up, so they do not hold it up (Baraa, 2026-11-18). Each quote form
// gets its address, then form_embed.js comes in and sizes every form that has one, in the order they had when both sat
// in the page. The private 1 to 3 star form still gets its address when a star is picked
(function () {
  'use strict';
  if (!document.querySelector('.ghl-form iframe')) return;
  lgFirstScreen(function () {
    document.querySelectorAll('.ghl-form iframe[data-src]').forEach(function (frame) {
      if (!frame.closest('.rate__panel') && !frame.getAttribute('src')) frame.src = frame.getAttribute('data-src');
    });
    var embed = document.createElement('script');
    embed.src = 'https://link.msgsndr.com/js/form_embed.js';
    document.body.appendChild(embed);
  });
})();
