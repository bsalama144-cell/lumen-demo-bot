// Blackout Window Tinting: page behavior. No libraries.
//  - the phone menu, the year, today's line in the hours
//  - the quote form: on a phone it opens the visitor's own texting app with the request written out to his number. A computer can't
//    send texts, so there it is emailed to him by lumen-mail; if that can't be reached, the page shows the written request to text or copy
//  - the slider in the hero: tints the glass of his Escalade and the windows in the headline
//  - set your windows: a car, an SUV or a pickup, a film for the front doors and one for behind the driver, what South Carolina says
//    about it, and the choice written out to Blake: on a phone as a text, on a computer in the form
//  - how did we do: 4 or 5 stars open Google's review box in a new tab, 1 to 3 stars open a private note that lumen-mail emails to him
(function () {
  'use strict';
  var root = document.documentElement;
  var PHONE = root.getAttribute('data-phone'), TEL = root.getAttribute('data-tel'), MAIL = root.getAttribute('data-mail'), SITE = root.getAttribute('data-site');
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };

  document.addEventListener('touchstart', function () {}, { passive: true });      // an iPhone shows a pressed button only on a page that listens for touches
  $$('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

  var burger = $('.burger'), menu = $('#menu');
  if (burger && menu) {
    var setMenu = function (open) {
      menu.classList.toggle('open', open);
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      document.body.style.overflow = open ? 'hidden' : '';
    };
    burger.addEventListener('click', function (e) {
      setMenu(!menu.classList.contains('open'));
      if (!e.detail && menu.classList.contains('open')) $('a', menu).focus();      // opened from a keyboard: the menu comes before its button in the page, so Tab would skip it
    });
    $$('a', menu).forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); burger.focus(); } });
    window.addEventListener('resize', function () { if (window.innerWidth > 1060) setMenu(false); });
  }

  // today, on the shop's own clock
  var clock = function (ahead) {
    var o = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(Date.now() + ahead * 864e5)).forEach(function (p) { o[p.type] = p.value; });
    return o;
  };
  // the days most shops close: the page doesn't say "open" on one, it asks to call first
  var holiday = function (o) {
    var m = Number(o.month), d = Number(o.day), w = o.weekday;
    return m === 1 && d === 1 ? 'New Year\u2019s Day' : m === 5 && d > 24 && w === 'Monday' ? 'Memorial Day' : m === 7 && d === 4 ? 'the Fourth of July' : m === 9 && d < 8 && w === 'Monday' ? 'Labor Day'
      : m === 11 && d > 21 && d < 29 && w === 'Thursday' ? 'Thanksgiving' : m === 12 && d === 25 ? 'Christmas' : '';
  };
  var day = '', now = 0, party = '';
  try { var t0 = clock(0); day = t0.weekday; now = Number(t0.hour) * 60 + Number(t0.minute); party = holiday(t0); } catch (e) { day = ''; }
  $$('tr[data-day]').forEach(function (tr) {
    if (tr.getAttribute('data-day') !== day) return;
    var hours = $('td', tr); tr.classList.add('now'); if (party && hours.textContent !== 'Closed') hours.textContent = 'Call first';
  });
  $$('[data-today]').forEach(function (el) {
    var row = $('tr[data-day="' + day + '"]') || null, list = JSON.parse(el.getAttribute('data-today'));
    var h = list[day]; if (!h) return;
    var then = holiday(clock(h.ahead)), next = then ? (h.ahead === 1 ? 'Tomorrow' : clock(h.ahead).weekday) + ' is ' + then + ', so call first.' : h.next;
    if (!h.open) { el.textContent = 'Closed today. ' + next; return; }
    el.textContent = party && now < h.shut ? 'Today is ' + party + '. Call before you drive over.' : now < h.open ? 'Open today, ' + h.text : now < h.shut ? 'Open now, until ' + h.until : 'Closed for today. ' + next;
    if (row) row.classList.add('now');
  });

  var canText = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (!canText && !/Macintosh/.test(navigator.userAgent)) root.classList.add('no-text');      // a button that opens a text does nothing there. A Mac has Messages
  // another app came to the front since the last press
  var left = false;
  ['blur', 'pagehide'].forEach(function (ev) { window.addEventListener(ev, function () { left = true; }); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) left = true; });
  var phoneOk = function (v) { var d = String(v).replace(/\D/g, ''); if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1); return d.length === 10; };
  var flag = function (f, bad) { if (!f) return; if (bad) f.setAttribute('aria-invalid', 'true'); else f.removeAttribute('aria-invalid'); };
  function call() { var a = document.createElement('a'); a.href = 'tel:' + TEL; a.textContent = PHONE; return a; }
  // tell(el, 'err', 'Call ', true, '.') writes a line with his number in it as a link
  function tell(el, state, before, phone, after) {
    el.setAttribute('data-state', state); el.textContent = before;
    if (phone) { el.appendChild(call()); el.appendChild(document.createTextNode(after || '')); }
  }
  function post(form, body) {
    var hp = $('[name="hp_field"]', form);
    body.site = SITE; body.hp = hp ? hp.value : ''; body.ms = Math.round(performance.now()); body.page = location.pathname;
    return fetch(MAIL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error('no'); }); });
  }
  function smsLink(text) { return 'sms:' + TEL + '?&body=' + encodeURIComponent(text); }
  // the written request, to text from any phone or copy
  function noReady(form) { var old = $('.ready', form); if (old) old.remove(); }
  function handOver(form, text, before, after) {
    noReady(form);
    var box = document.createElement('div'); box.className = 'ready';
    var p = document.createElement('p'); p.appendChild(document.createTextNode(before)); p.appendChild(call()); p.appendChild(document.createTextNode(after));
    var q = document.createElement('blockquote'); q.textContent = text;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn black'; b.textContent = 'Copy the message';
    b.addEventListener('click', function () {
      var done = function () { b.textContent = 'Copied'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, pick); else pick();
      function pick() { var r = document.createRange(); r.selectNodeContents(q); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
    });
    box.appendChild(p); box.appendChild(q); box.appendChild(b); form.appendChild(box);
    box.scrollIntoView({ block: 'nearest' });
  }

  if (!canText) $$('[data-note]').forEach(function (n) { n.textContent = 'Blake gets it as a message and calls you back with a price. Rather talk? '; n.appendChild(call()); });

  $$('form.quote').forEach(function (form) {
    var out = $('.status', form), button = $('button[type=submit]', form), label = button.textContent;
    var get = function (n) { var f = form.elements[n]; return f ? String(f.value || '').trim() : ''; };
    $$('input,textarea', form).forEach(function (f) { f.addEventListener('input', function () { flag(f, false); }); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      out.hidden = false;
      var missing = ['name', 'phone', 'vehicle'].filter(function (n) { return !get(n); });
      ['name', 'phone', 'vehicle'].forEach(function (n) { flag(form.elements[n], missing.indexOf(n) >= 0); });
      if (missing.length) { tell(out, 'err', 'Add your ' + missing.map(function (m) { return m === 'phone' ? 'phone number' : m; }).join(', ').replace(/, (?!.*, )/, ' and ') + ' first.'); form.elements[missing[0]].focus(); return; }
      if (!phoneOk(get('phone'))) { flag(form.elements.phone, true); tell(out, 'err', 'Check your phone number. It needs all 10 digits, area code first.'); form.elements.phone.focus(); return; }
      var need = [get('vehicle'), get('spot') && 'The car is at: ' + get('spot'), get('need')].filter(Boolean);
      var text = ['Hi Blake, this is ' + get('name') + '. I want a price on window tint.', 'Vehicle: ' + get('vehicle'), get('need') && 'Tint: ' + get('need'), get('spot') && 'Where it is: ' + get('spot'), 'My number is ' + get('phone') + '.'].filter(Boolean).join('\n');
      noReady(form);
      if (canText) {
        tell(out, 'ok', 'Your texting app is opening with the message to ', true, '. Press send there.');
        left = false; location.href = smsLink(text);
        // still here a moment later: a tablet without texting, or an app that keeps its pages to itself
        setTimeout(function () { if (!left && !document.hidden) { out.hidden = true; handOver(form, text, 'Your texting app didn\u2019t open? Text this to ', ', or call.'); } }, 2500);
        return;
      }
      button.disabled = true; button.textContent = 'Sending';
      post(form, { kind: 'quote', name: get('name'), phone: get('phone'), need: need.join('. ') })
        .then(function () { form.reset(); tell(out, 'ok', 'Sent. Blake has your request. In a hurry? Call ', true, '.'); })
        .catch(function () { out.hidden = true; handOver(form, text, 'That didn\u2019t send. Text this to ', ' from your phone, or call.'); })
        .then(function () { button.disabled = false; button.textContent = label; });
    });
  });

  // the slider under his Escalade. 0 is bare glass, 100 is his photo; in between, the light that gets through a film twice
  var FILMS = [[100, 'No film'], [70, 'Nearly clear'], [50, 'Light'], [35, 'Medium'], [20, 'Dark'], [15, 'Darker'], [5, 'Close to black']];
  var through = function (vlt) { return Math.pow(vlt / 100, 2 / 2.2); };
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var tint = $('[data-tint]');
  if (tint) {
    var pull = $('input', tint), reads = $('output', tint), hero = tint.closest('.hero'), frame = 0;
    var setTint = function (p) {
      var i = p / 100 * (FILMS.length - 1), k = Math.min(FILMS.length - 2, Math.floor(i)), a = FILMS[k][0], b = FILMS[k + 1][0];
      var bare = (through(a * Math.pow(b / a, i - k)) - through(5)) / (1 - through(5)), near = FILMS[Math.round(i)];
      hero.style.setProperty('--clear', Math.max(0, bare).toFixed(3));
      reads.textContent = near[0] === 100 ? 'None' : near[0] + '%';
      pull.setAttribute('aria-valuetext', near[0] === 100 ? 'No film' : near[0] + '%, ' + near[1].toLowerCase());
    };
    var stop = function () { cancelAnimationFrame(frame); frame = -1; };
    pull.addEventListener('input', function () { stop(); setTint(Number(pull.value)); });
    ['pointerdown', 'keydown'].forEach(function (ev) { pull.addEventListener(ev, stop); });
    setTint(Number(pull.value));
    // once, when the page opens: the film goes on by itself, so the car shows what the slider does
    var bareGlass = $('.clear', tint);
    if (!calm && !location.hash && window.scrollY < 40 && bareGlass && bareGlass.decode) bareGlass.decode().then(function () {
      if (frame < 0) return;
      var t0 = 0, run = function (t) {
        if (frame < 0) return;
        if (!t0) t0 = t;
        var s = (t - t0) / 1000, off = Math.min(1, s / .35), on = Math.min(1, Math.max(0, (s - .75) / 1.7));
        var p = on ? 100 * (on < .5 ? 4 * on * on * on : 1 - Math.pow(-2 * on + 2, 3) / 2) : 100 - 100 * off;
        pull.value = p; setTint(p);
        if (on < 1) frame = requestAnimationFrame(run); else frame = 0;
      };
      frame = requestAnimationFrame(run);
    }, function () {});
  }

  // set your windows
  var set = $('[data-set]'), KEEP = 'blackout-windows';
  if (set) {
    var pick = function (n) { return $('input[name="' + n + '"]:checked', set).value; };
    var NAME = { car: 'a car', suv: 'an SUV', pickup: 'a pickup' };
    var ride = function () { $$('[data-rig]', set).forEach(function (r) { r.toggleAttribute('hidden', r.getAttribute('data-rig') !== pick('ride')); }); };
    // the new film slides in and pushes the old one off, on all three vehicles
    var lay = function (side, still) {
      var vlt = Number(pick(side)), a = (1 - through(vlt)).toFixed(3);
      $$('[data-pane="' + side + '"]', set).forEach(function (g) {
        var strip = $('.strip', g), fresh = $('.new', strip), old = $('.old', strip);
        var end = function () { old.setAttribute('fill-opacity', a); strip.classList.remove('go'); };
        $('.shine', g).style.opacity = (.03 + .05 * (1 - vlt / 100)).toFixed(3);
        clearTimeout(strip.timer);
        if (strip.classList.contains('go')) { old.setAttribute('fill-opacity', fresh.getAttribute('fill-opacity')); strip.classList.remove('go'); }
        fresh.setAttribute('fill-opacity', a);
        if (still || calm) { end(); return; }
        strip.getBoundingClientRect(); strip.classList.add('go'); strip.timer = setTimeout(end, 640);
      });
    };
    var law = function () {
      ['front', 'back'].forEach(function (side) {
        var v = Number(pick(side)), p = $('[data-law="' + side + '"]', set), head = document.createElement('b'), is, say;
        if (side === 'back' && pick('ride') === 'suv') { is = 'ok'; head.textContent = 'Legal on most SUVs.'; say = ' The state sets no limit behind the driver.'; }
        else if (v >= 50) { is = 'ok'; head.textContent = 'Inside the limit on clear glass.'; say = ' South Carolina stops at 27%, film and factory glass together.'; }
        else if (v === 35) { is = 'edge'; head.textContent = 'Right on the line.'; say = ' The limit is 27% with the factory glass counted in. Ask Blake how yours measures.'; }
        else { is = 'no'; head.textContent = side === 'front' ? 'Too dark for the front doors.' : 'Too dark behind the driver on ' + NAME[pick('ride')] + '.'; say = ' South Carolina stops at 27%.'; }
        p.setAttribute('data-is', is); p.textContent = ''; p.appendChild(head); p.appendChild(document.createTextNode(say));
      });
    };
    var toBlake = $('[data-send]', set), mine = $('#price textarea[name="need"]');
    var words = function () { return 'Front doors ' + pick('front') + '%, behind the driver ' + pick('back') + '%'; };
    var ready = function () { if (canText) toBlake.href = smsLink('Hi Blake, I want a price on window tint.\nI drive ' + NAME[pick('ride')] + '.\n' + words() + '.\nYear, make and model: '); };
    if (canText) toBlake.textContent = 'Text this to Blake';
    set.addEventListener('change', function (e) { if (e.target.name === 'ride') ride(); else lay(e.target.name); law(); ready(); });
    // on a computer the choice goes into the form: the one on this page, or the one on the home page
    toBlake.addEventListener('click', function (e) {
      if (canText) return;
      if (!mine) { try { sessionStorage.setItem(KEEP, words()); } catch (x) {} return; }
      e.preventDefault(); mine.dispatchEvent(new Event('input'));
      mine.value = [words(), mine.value.replace(/^Front doors \d+%, behind the driver \d+%\n?/, '')].filter(Boolean).join('\n');      // what they wrote themselves stays
      $('#price').scrollIntoView({ block: 'center' }); mine.form.elements.name.focus({ preventScroll: true });
    });
    ride(); lay('front', true); lay('back', true); law(); ready();      // also what a browser kept from the last visit
  }
  try {
    var kept = sessionStorage.getItem(KEEP), box = $('#price textarea[name="need"]');
    if (kept && box && !box.value) { box.value = kept; sessionStorage.removeItem(KEEP); }
  } catch (e) {}

  // the stars
  var rate = $('[data-rate]');
  if (!rate) return;
  var stars = $$('.star', rate), hint = $('.hint', rate), good = $('.panel-good', rate), bad = $('form.bad', rate), go = $('a', good);
  var WORDS = ['', 'Poor', 'Not great', 'Okay', 'Good', 'Excellent'], chosen = 0;
  var light = function (n) { stars.forEach(function (s, i) { s.classList.toggle('lit', i < n); }); hint.textContent = WORDS[n]; };
  // Google's review box opens inside the tap, which phone browsers allow. If it was blocked, or this page is still in front a moment later,
  // the plain button shows
  function toGoogle() {
    var tab = null; left = false;
    try { tab = window.open(go.href, '_blank'); } catch (e) { tab = null; }
    if (!tab) { good.hidden = false; return; }
    try { tab.opener = null; } catch (e) {}
    setTimeout(function () { if (!left && !document.hidden && chosen >= 4) good.hidden = false; }, 1500);
  }
  stars.forEach(function (s, i) {
    var n = i + 1;
    s.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') light(n); });
    s.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') light(chosen); });
    s.addEventListener('click', function () {
      chosen = n; light(n);
      stars.forEach(function (o, k) { o.setAttribute('aria-pressed', String(k === i)); });
      good.hidden = true; bad.hidden = n >= 4;
      if (n >= 4) toGoogle(); else bad.scrollIntoView({ block: 'nearest' });
    });
  });
  var say = $('.status', bad), send = $('button[type=submit]', bad), press = send.textContent;
  var over = function (state, text, after) { say.hidden = false; tell(say, state, text, true, after); send.disabled = false; send.textContent = press; say.scrollIntoView({ block: 'nearest' }); };
  $$('input,textarea', bad).forEach(function (f) { f.addEventListener('input', function () { flag(f, false); }); });
  bad.addEventListener('submit', function (e) {
    e.preventDefault(); say.hidden = false;
    var name = bad.elements.name, phone = bad.elements.phone;
    flag(name, !name.value.trim()); flag(phone, !phoneOk(phone.value));
    if (!name.value.trim() || !phoneOk(phone.value)) { tell(say, 'err', 'Add your name and a 10 digit phone number so Blake can call you back.'); (name.value.trim() ? phone : name).focus(); say.scrollIntoView({ block: 'nearest' }); return; }
    var why = $$('input[type=checkbox]:checked', bad).map(function (c) { return c.value; }).join(', '), msg = bad.elements.message.value.trim();
    send.disabled = true; send.textContent = 'Sending'; say.hidden = true;
    post(bad, { kind: 'feedback', rating: chosen, reasons: why, message: msg, name: name.value.trim(), phone: phone.value.trim() })
      .then(function () { bad.reset(); over('ok', 'Submitted. Thank you for telling us. Rather talk? Call ', '.'); }, function () { over('err', 'That did not go through. Please call ', ' so Blake can hear what happened.'); });
  });
})();
