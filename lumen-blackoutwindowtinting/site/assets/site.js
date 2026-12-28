// Blackout Window Tinting: page behavior. No libraries.
//  - the phone menu, the year, today's line in the hours
//  - the quote form: on a phone it opens the visitor's own texting app with the request written out to his number. A computer can't
//    send texts, so there it is emailed to him by lumen-mail; if that can't be reached, the page shows the written request to text or copy
//  - how did we do: 4 or 5 stars open Google's review box in a new tab, 1 to 3 stars open a private note that lumen-mail emails to him
(function () {
  'use strict';
  var root = document.documentElement;
  var PHONE = root.getAttribute('data-phone'), TEL = root.getAttribute('data-tel'), MAIL = root.getAttribute('data-mail'), SITE = root.getAttribute('data-site');
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };

  $$('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

  var burger = $('.burger'), menu = $('#menu');
  if (burger && menu) {
    var setMenu = function (open) {
      menu.classList.toggle('open', open);
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      document.body.style.overflow = open ? 'hidden' : '';
    };
    burger.addEventListener('click', function () { setMenu(!menu.classList.contains('open')); });
    $$('a', menu).forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); burger.focus(); } });
    window.addEventListener('resize', function () { if (window.innerWidth > 1060) setMenu(false); });
  }

  // today, on the shop's own clock
  var day = '', now = 0;
  try {
    var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    var part = function (t) { return (parts.filter(function (p) { return p.type === t; })[0] || {}).value || ''; };
    day = part('weekday'); now = Number(part('hour')) * 60 + Number(part('minute'));
  } catch (e) { day = ''; }
  $$('tr[data-day]').forEach(function (tr) { if (tr.getAttribute('data-day') === day) tr.classList.add('now'); });
  $$('[data-today]').forEach(function (el) {
    var row = $('tr[data-day="' + day + '"]') || null, list = JSON.parse(el.getAttribute('data-today'));
    var h = list[day]; if (!h) return;
    if (!h.open) { el.textContent = 'Closed today. ' + h.next; return; }
    el.textContent = now < h.open ? 'Open today, ' + h.text : now < h.shut ? 'Open now, until ' + h.until : 'Closed for today. ' + h.next;
    if (row) row.classList.add('now');
  });

  var canText = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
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
    return fetch(MAIL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error('no'); }); });
  }
  function smsLink(text) { return 'sms:' + TEL + '?&body=' + encodeURIComponent(text); }
  // the written request, to text from any phone or copy
  function handOver(form, text) {
    var old = $('.ready', form); if (old) old.remove();
    var box = document.createElement('div'); box.className = 'ready';
    var p = document.createElement('p'); p.appendChild(document.createTextNode('Text this to ')); p.appendChild(call()); p.appendChild(document.createTextNode(' from your phone, or call.'));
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
      if (missing.length) { tell(out, 'err', 'Add your ' + missing.map(function (m) { return m === 'phone' ? 'phone number' : m === 'vehicle' ? 'vehicle' : 'name'; }).join(' and ') + ' first.'); form.elements[missing[0]].focus(); return; }
      if (!phoneOk(get('phone'))) { flag(form.elements.phone, true); tell(out, 'err', 'Check your phone number. It needs all 10 digits, area code first.'); form.elements.phone.focus(); return; }
      var need = [get('vehicle'), get('need'), get('spot') && 'The car is at: ' + get('spot')].filter(Boolean);
      var text = ['Hi Blake, this is ' + get('name') + '. I want a price on window tint.', 'Vehicle: ' + get('vehicle'), get('need') && 'Tint: ' + get('need'), get('spot') && 'Where it is: ' + get('spot'), 'My number is ' + get('phone') + '.'].filter(Boolean).join('\n');
      if (canText) { tell(out, 'ok', 'Your texting app is opening with the message to ', true, '. Press send there.'); location.href = smsLink(text); return; }
      button.disabled = true; button.textContent = 'Sending';
      post(form, { kind: 'quote', name: get('name'), phone: get('phone'), need: need.join('. ') })
        .then(function () { form.reset(); tell(out, 'ok', 'Sent. Blake has your request. In a hurry? Call ', true, '.'); })
        .catch(function () { out.hidden = true; handOver(form, text); })
        .then(function () { button.disabled = false; button.textContent = label; });
    });
  });

  // the stars
  var rate = $('[data-rate]');
  if (!rate) return;
  var stars = $$('.star', rate), hint = $('.hint', rate), good = $('.panel-good', rate), bad = $('form.bad', rate), go = $('a', good);
  var WORDS = ['', 'Poor', 'Not great', 'Okay', 'Good', 'Excellent'], chosen = 0, left = false;
  var light = function (n) { stars.forEach(function (s, i) { s.classList.toggle('lit', i < n); }); hint.textContent = WORDS[n]; };
  ['blur', 'pagehide'].forEach(function (ev) { window.addEventListener(ev, function () { left = true; }); });
  // Google's review box opens inside the tap, which phone browsers allow. If it was blocked, or this page is still in front a moment later,
  // the plain button shows
  function toGoogle() {
    var tab = null; left = false;
    try { tab = window.open(go.href, '_blank'); } catch (e) { tab = null; }
    if (!tab) { good.hidden = false; return; }
    try { tab.opener = null; } catch (e) {}
    setTimeout(function () { if (!left && !document.hidden) good.hidden = false; }, 1500);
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
  var say = $('.status', bad), send = $('button[type=submit]', bad);
  $$('input,textarea', bad).forEach(function (f) { f.addEventListener('input', function () { flag(f, false); }); });
  bad.addEventListener('submit', function (e) {
    e.preventDefault(); say.hidden = false;
    var name = bad.elements.name, phone = bad.elements.phone;
    flag(name, !name.value.trim()); flag(phone, !phoneOk(phone.value));
    if (!name.value.trim() || !phoneOk(phone.value)) { tell(say, 'err', 'Add your name and a 10 digit phone number so Blake can call you back.'); (name.value.trim() ? phone : name).focus(); return; }
    var why = $$('input[type=checkbox]:checked', bad).map(function (c) { return c.value; }).join(', '), msg = bad.elements.message.value.trim();
    send.disabled = true;
    post(bad, { kind: 'feedback', rating: chosen, reasons: why, message: msg, name: name.value.trim(), phone: phone.value.trim() })
      .then(function () { tell(say, 'ok', 'Submitted. Thank you for telling us. Rather talk? Call ', true, '.'); bad.reset(); })
      .catch(function () { tell(say, 'err', 'That did not go through. Please call ', true, ' so Blake can hear what happened.'); })
      .then(function () { send.disabled = false; });
  });
})();
