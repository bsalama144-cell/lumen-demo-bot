// The pages a shop looks at: the menu, the film over the sun, the shelf, and the order that comes off it.
import { across, api, boxes, calm, canText, cartLines, closest, doneOrders, dollars, dropOpen, esc, fillCount, forNow, glow, hasOpen, land, openKey, openOrder, orderText, pallet, payLink, readCart, readSent, readTyped, rolls, saveCart, saveWaits, sendOrder, seriesBlock, smsLink, stepper, tell, totals, typedCount, waiting, waitsFor, wireCounts, wireMenu } from './shared.js?v=b879ad5b';

const TEL = '+18037074058';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
let store = JSON.parse($('#store')?.textContent || 'null'), cart = readCart();
let open = null, asking = hasOpen();      // an order started here that waits for its payment
const still = matchMedia('(prefers-reduced-motion:reduce)').matches, phone = matchMedia('(max-width:899px)');

wireMenu();

// ---- look through it
$('[data-look]')?.addEventListener('change', (e) => {
  $('[data-stage]').style.setProperty('--f', glow(Number(e.target.value)));
  $('[data-reads]').textContent = `${e.target.value}%`;
});

// ---- the shelf
const sheet = $('[data-films]'), only = sheet?.dataset.films || '';
const shown = () => (only ? store.series.filter((s) => s.id === only) : store.series);
const find = (id) => { for (const s of store.series) for (const v of s.shades) if (v.id === id) return { s, v, name: `${s.name} ${v.vlt}%` }; return null; };
const cell = (id) => $(`[data-shade="${CSS.escape(id)}"]`, sheet);
const topOf = (id) => sheet?.querySelector(`[data-shade="${CSS.escape(id || '')}"] .bay`)?.getBoundingClientRect().top;      // where its stack is on the screen
let wide = 5;

// Draws the shades again only when the list itself changed (he added or hid one); counts and prices are set in place.
function draw() {
  if (!sheet) return;
  wide = across(store.series); sheet.style.setProperty('--c', wide);
  const want = shown().flatMap((s) => s.shades.map((v) => v.id)).join(), have = $$('[data-shade]:not([hidden])', sheet).map((el) => el.dataset.shade).join();
  if (want !== have) {
    for (const s of shown()) {
      const row = $(`[data-series="${CSS.escape(s.id)}"]`, sheet), fresh = document.createRange().createContextualFragment(seriesBlock(s));
      if (row) $('ul', row).replaceWith($('ul', fresh)); else sheet.append(fresh);
    }
  }
  for (const el of $$('[data-shade]', sheet)) paint(el);
}
// One shade as it is right now: a box for every roll that is still on the shelf, so the ones in the order are gone from it.
function paint(el) {
  const f = find(el.dataset.shade); if (!f) return;
  const { v, name } = f, qty = cart[v.id] || 0, pile = $('.pile', el), n = Math.min(wide * wide, Math.max(0, v.left - qty)), had = pile.children.length;
  el.dataset.left = v.left; $('[data-n]', el).textContent = v.left;
  el.classList.toggle('low', v.left > 0 && v.left <= 3); el.classList.toggle('on', qty > 0); el.classList.toggle('full', qty >= v.left);
  $('.bay', el).ariaLabel = v.left ? `Take a roll of ${name}` : `${name} is sold out. Tell me when it’s back`;
  if (qty) $('.bay', el).dataset.q = qty; else delete $('.bay', el).dataset.q;
  for (const i of $$('.step input', el)) fillCount(i, qty);
  const back = $('.notify', el), told = waitsFor().includes(v.id); back.disabled = told; back.textContent = told ? 'We’ll text you' : 'Tell me when it’s back';
  if (n < had) for (const b of [...pile.children].slice(n)) b.remove();
  if (n > had) pile.insertAdjacentHTML('beforeend', boxes(v.vlt, n - had, el.closest('.in') ? 0 : had));
}
// each level fills with its boxes the first time it comes into view
if (sheet) {
  const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } }, { rootMargin: '0px 0px -12% 0px' });
  for (const row of $$('.film-row', sheet)) seen.observe(row);
}

// Something above a stack opens, closes or goes away: the stack stays where it is on the screen, so a second tap still finds it. (Chrome does this by itself, a moment later. Safari doesn't.)
function steady(id, change) {
  const was = topOf(id); change(); const off = topOf(id) - was;
  if (Math.abs(off) > 1) scrollBy({ top: off, behavior: 'instant' });
}
async function set(id, to) {
  if (!await letGo(id)) return cart[id] || 0;
  const f = find(id); if (!f) return 0;
  const was = cart[id] || 0, qty = Math.max(0, Math.min(f.v.left, Math.floor(to(was)) || 0)), el = sheet && cell(id);
  if (qty === was + 1 && el) carry(el);
  cart = saveCart({ ...cart, [id]: qty });
  for (const a of $$('[data-go]')) a.href = goes();      // a number typed and then straight to this link: it carries the new order
  calm(() => steady(id, () => { if (el) paint(el); if (more.id === id) showMore(); tally(); }));
  if (qty !== was) tell(`${qty ? `${rolls(qty)} of ${f.name} in your order` : `${f.name} is out of your order`}. ${f.v.left - qty} left on the shelf.`);
  return qty;
}
// the roll you took, on its way to your order
function carry(el) {
  const from = $('.pile i:last-child', el)?.getBoundingClientRect(), to = (slip?.offsetParent ? $('.pallet', slip) : bar)?.getBoundingClientRect();
  if (still || !from || !to || from.bottom < 0 || from.top > innerHeight || !document.body.animate) return;
  const b = document.createElement('i'); b.className = 'fly'; b.dataset.v = find(el.dataset.shade).v.vlt;
  b.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;font-size:${from.width * 0.3}px`;
  document.body.append(b);
  const x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2;
  b.animate([{ transform: 'none' }, { transform: `translate(${x * 0.45}px,${y * 0.45 - 60}px) scale(1.5)`, offset: 0.45 }, { transform: `translate(${x}px,${y}px) scale(1)`, opacity: 1, offset: 0.92 }, { transform: `translate(${x}px,${y}px) scale(.9)`, opacity: 0 }], { duration: 460, easing: 'cubic-bezier(.35,.1,.3,1)' }).finished.finally(() => b.remove());
}

// ---- the panel under a level: the buttons for the stack you tapped on a phone, or the form for a shade that is sold out
const more = { id: '', ask: false };
function showMore(id = more.id, ask = more.ask) {
  if (!sheet) return;
  steady(id, () => { for (const el of $$('[data-more]', sheet)) if (el.childElementCount && !el.closest('.film-row').contains(cell(id))) el.replaceChildren(); });
  for (const el of $$('.shade.open', sheet)) el.classList.remove('open');
  Object.assign(more, { id, ask }); const f = id && find(id), el = f && cell(id); if (!el) return;
  const panel = $('[data-more]', el.closest('.film-row')), qty = cart[id] || 0;
  if (ask && f.v.left > 0) { more.ask = ask = false; }
  el.classList.add('open');
  if (!ask) {
    if (!phone.matches) { panel.replaceChildren(); return; }
    if (panel.dataset.for !== id || !$('.step', panel)) panel.innerHTML = `<div class="take" data-for="${esc(id)}"><p><b>${esc(f.name)}</b><span></span></p>${stepper(f.name, qty)}</div>`;
    panel.dataset.for = id; $('.take span', panel).textContent = f.v.left - qty > 0 ? `${rolls(f.v.left - qty)} left on the shelf` : f.v.left === 1 ? 'That’s the last one' : `That’s all ${f.v.left}`;
    fillCount($('.step input', panel), qty);
    return;
  }
  if (panel.dataset.for === id && $('form', panel)) return;
  panel.dataset.for = id;
  const near = closest(store, id), told = waitsFor().includes(id);
  panel.innerHTML = `<form class="wait" data-back="${esc(id)}"><p><b>${esc(f.name)} is sold out.</b> ${told ? 'You’re on the list. We’ll text you when it’s back.' : 'Leave your number and we’ll text you when it’s back.'}</p>
${told ? '' : `<div class="ask-in"><label for="back-phone">Your phone number</label><input id="back-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" required><button class="btn dark" type="submit">Text me</button></div><p class="err" role="alert" hidden></p>`}
${near.length ? `<p class="near">On the shelf now: ${near.map((n) => `<button type="button" data-near="${esc(n.id)}">${esc(n.name)}, ${rolls(n.left)}</button>`).join(' ')}</p>` : ''}</form>`;
}
// What a tap opened can sit behind the bar at the bottom of a phone, so the page moves up to show it, but only once the taps have stopped: a page that
// moves at the first tap has something else under the finger for the second. A slower tap that comes after it moved, on that same spot, is still for the same stack.
let soon = 0, tap = null;      // tap: the stack tapped last, where the finger was, where the stack was at the first and at the last tap, and when the page moved
const moved = () => Boolean(tap?.moved) && performance.now() - tap.moved < 900;
const spot = (id, e, more) => (e.detail ? { id, x: e.clientX, y: e.clientY, top: topOf(id), last: topOf(id), moved: 0, ...more } : null);      // a key has no spot
function reveal() {
  clearTimeout(soon);
  soon = setTimeout(() => {
    const panel = $('[data-more]:not(:empty)', sheet), box = panel?.getBoundingClientRect(), edge = getComputedStyle(document.documentElement);
    if (!box || (tap && Math.abs(topOf(tap.id) - tap.last) > 4) || document.activeElement?.matches('input')) return;      // they are scrolling or typing themselves by now
    if (box.top >= (parseFloat(edge.scrollPaddingTop) || 0) && box.bottom <= innerHeight - (parseFloat(edge.scrollPaddingBottom) || 0)) return;      // all of it is in sight
    if (tap) tap.moved = performance.now();
    panel.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, 700);
}
const away = () => !(Math.abs(topOf(tap.id) - tap.top) <= 4);      // the stack is not where it was tapped
function tapped(id, e) {
  const f = find(id); if (!f) return;
  if (e.detail && moved() && tap.id === id) Object.assign(tap, { moved: performance.now(), last: topOf(id) }); else tap = spot(id, e);
  if (!f.v.left) { showMore(id, true); reveal(); return; }
  more.id = id; more.ask = false; set(id, (n) => n + 1).then(() => { showMore(id, false); if (!stuck) reveal(); });
}
const sameSpot = (e) => e.detail && moved() && away() && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 28 && e.target.closest('[data-take]')?.closest('[data-shade]').dataset.shade !== tap.id;
// a finger that starts to scroll cancels its tap: from then on the page is where they put it, and the next tap is for what is under it
for (const on of ['pointercancel', 'wheel']) document.addEventListener(on, () => { clearTimeout(soon); tap = null; }, { passive: true });
sheet?.addEventListener('mousedown', (e) => { if (sameSpot(e)) e.preventDefault(); }, true);      // or a field that lies there now would open the keyboard
sheet?.addEventListener('click', (e) => { if (sameSpot(e)) { e.preventDefault(); e.stopPropagation(); if (tap.id) tapped(tap.id, e); } }, true);
sheet?.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-back]'); if (!form) return;
  e.preventDefault(); const id = form.dataset.back, b = $('[type=submit]', form), err = $('.err', form); if (b.disabled) return;
  b.disabled = true; const r = await api('/api/wait', { shade: id, phone: form.phone.value }); b.disabled = false;
  if (Number.isInteger(r.data.left)) { await refresh(); return; }
  if (!r.ok) { err.textContent = r.data.error; err.hidden = false; form.phone.focus(); return; }
  saveWaits([...waitsFor(), id]); paint(cell(id)); const panel = $('[data-more]', form.closest('.film-row')); panel.dataset.for = ''; showMore(id, true); land($('.wait p', panel));
});

sheet?.addEventListener('click', (e) => {
  const at = e.target.closest('[data-shade],[data-for]'), id = at?.dataset.shade || at?.dataset.for;
  const by = e.target.closest('[data-by]'), near = e.target.closest('[data-near]');
  if (near) {
    const to = near.dataset.near, bay = cell(to) && $('.bay', cell(to)); tap = spot(to, e, { top: NaN, moved: performance.now() }); showMore('', false); land(bay);
    set(to, (n) => n + 1).then(() => { showMore(to, false); bay?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' }); }); return;
  }
  if (by) { reveal(); set(id, (n) => n + Number(by.dataset.by)); return; }      // the page waits for these taps too
  if (e.target.closest('[data-wait]')) { tap = null; showMore(id, true); $('[data-more] input', at.closest('.film-row'))?.focus({ preventScroll: phone.matches }); reveal(); return; }
  if (e.target.closest('[data-take]')) tapped(id, e);
});
sheet?.addEventListener('change', (e) => { const i = e.target; if (i.matches('.step input')) { const at = i.closest('[data-shade],[data-for]'), n = typedCount(i); if (n === null) i.value = ''; else set(at.dataset.shade || at.dataset.for, () => n); } });
if (sheet) wireCounts(sheet);

// ---- an order put on the shelf in one go: typed, sent by somebody, or the last one again. Says what it took and what isn't there.
async function take(want, { fresh = false, lost = [] } = {}) {
  if (!await letGo()) return stuck;
  await refresh(); if (fresh) { cart = saveCart({}); draw(); }
  const got = [], few = []; let gone = 0;
  for (const [id, q] of Object.entries(want)) {
    const f = find(id); if (!f) { gone++; continue; }
    const had = cart[id] || 0, now = await set(id, (n) => n + q); if (now > had) got.push(`${now - had} ${f.name}`);
    if (now - had < q) few.push(f.v.left ? `we have ${f.v.left} ${f.name}` : `${f.name} is sold out`);
  }
  const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const says = [got.length ? `Took ${list(got)} off the shelf.` : '', few.length ? `${cap(list(few))}.` : '', gone ? `${gone === 1 ? 'One shade in it isn’t' : `${gone} shades in it aren’t`} on the shelf anymore.` : '',
    lost.length ? `Didn’t get “${lost.join('”, “')}”. Type it like 5 standard 20.` : ''].filter(Boolean).join(' ');
  tell(says); return says;
}
const typed = $('[data-typed]');
typed?.addEventListener('submit', async (e) => {
  e.preventDefault(); const i = typed.order, says = $('[data-typed-says]', typed), add = $('[type=submit]', typed); if (add.ariaBusy === 'true') return;      // two quick taps are one order
  if (!i.value.trim()) { i.focus(); return; }
  const { got, lost } = readTyped(i.value, store), left = lost.join(', ');
  add.ariaBusy = 'true';
  try { says.textContent = await take(got, { lost }) || 'Type the film and the shade, like 5 standard 20.'; says.hidden = false; if (!stuck && Object.keys(got).length) i.value = left; } finally { add.ariaBusy = 'false'; }      // only what it didn't get stays, so pressing Add again doesn't double the rest
});
// a list copied from a text or a note has its rolls on lines of their own, and this field holds one line
typed?.order.addEventListener('paste', (e) => {
  const list = (e.clipboardData?.getData('text/plain') || '').split(/\s*[\r\n]+\s*/).filter(Boolean); if (list.length < 2) return;
  e.preventDefault(); e.target.setRangeText(list.join(', '), e.target.selectionStart, e.target.selectionEnd, 'end');
});

// ---- an order waiting for its payment: changing it lets go of it first, so its rolls are back on the shelf to pick from
let stuck = '', going = null;      // why it couldn't be let go, and the one try that is on its way
async function letGo(id) {
  if (!open && !hasOpen()) return true;
  return going ||= (async () => {
    const r = await dropOpen(openKey() || open?.k); stuck = r.ok ? '' : r.data.error; if (r.ok) { open = null; cart = readCart(); }
    await refresh(id); if (tap && !tap.id) tap.moved = performance.now(); if (r.ok || !hasOpen()) return true;      // paid in the meantime: this starts the next order
    const box = $('[data-waiting]'), at = box?.getBoundingClientRect(); land($('[data-waiting] .err')); if (at && (at.top < 80 || at.bottom > innerHeight - 80)) box.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' }); return false;
  })().finally(() => { going = null; });
}

// ---- the line above the shelf: an order somebody sent, or the last one from this device
const asks = new URLSearchParams(location.search), again = /^SS-\d{1,9}$/.exec(asks.get('again') || '')?.[0] || '';      // "again" is this shop's own old order
let sent = readSent(asks.get('o'));
if (sheet && Object.keys(sent).length) history.replaceState(null, '', `${location.pathname}#order`);
const hint = $('[data-hint]');
function hints() {
  if (!hint) return;
  const last = doneOrders()[0], many = Object.values(sent).reduce((n, q) => n + q, 0);
  if (many) hint.innerHTML = `<p><b>${again ? `${again} had ${rolls(many)}.` : `Somebody sent you an order: ${rolls(many)}.`}</b> You already have ${rolls(totals(cartLines(cart, store), store.ship).rolls)} ${again ? 'in your order' : 'in yours'}.</p><p class="row"><button class="btn dark" type="button" data-use>${again ? `Start over with ${again}` : 'Use theirs'}</button><button class="btn line" type="button" data-keep>${again ? 'Keep what I have' : 'Keep mine'}</button></p>`;
  else if (hint.dataset.hint !== 'quiet' && last && !open && !cartLines(cart, store).length && !hint.dataset.says) hint.innerHTML = `<p><b>Need the same again?</b> Your last order was ${esc(last.number)}.</p><p class="row"><button class="btn dark" type="button" data-same="${esc(last.k)}">Order it again</button></p>`;
  else if (!hint.dataset.says) hint.replaceChildren();
}
async function useSent() { const want = sent; sent = {}; hint.dataset.says = 1; hint.replaceChildren(); const t = await take(want, { fresh: true }); if (stuck) { sent = want; delete hint.dataset.says; hints(); return; }      // the order that was waiting is still there, and so is the one they were sent
  hint.innerHTML = `<p><b>${again ? `Same as ${again}.` : 'This order was sent to you.'}</b> ${esc(t)}${Object.keys(cart).length ? ' Change it or check out.' : ''}</p>`; }

document.addEventListener('click', async (e) => {
  const change = e.target.closest('[data-change]'); if (change) { change.ariaBusy = 'true'; tap = spot('', e); letGo(); }
  const send = e.target.closest('[data-send]'); if (send) sendOrder(cart, send);
  if (e.target.closest('[data-use]')) useSent().then(() => { if (!stuck) land($('p', hint)); });
  if (e.target.closest('[data-keep]')) { sent = {}; hints(); land($('.order h2')); }
  const same = e.target.closest('[data-same]');
  if (same && !same.disabled) {
    same.disabled = true; const r = await api(`/api/order?k=${encodeURIComponent(same.dataset.same)}`);
    if (!r.ok) { same.disabled = false; same.textContent = 'Try again'; return; }
    hint.dataset.says = 1; const t = await take(Object.fromEntries(r.data.items.map((i) => [i.id, i.qty]))); hint.innerHTML = `<p><b>Same as ${esc(r.data.number)}.</b> ${esc(t)}</p>`; land($('p', hint));
  }
});

// ---- what the shop has so far: the pallet beside the shelf, the header, the phone's bottom bar
const bar = $('[data-bar]'), barStart = bar?.innerHTML, slip = $('[data-slip]'), badge = $('[data-cart]');
const pays = () => store.canPay || !canText();      // on a computer that can't text, checkout writes the order out
const goes = () => (pays() ? payLink(cart) : smsLink(TEL, orderText(cartLines(cart, store))));
function tally() {
  const lines = cartLines(cart, store), t = totals(lines, store.ship);
  $('.counter [data-waiting]')?.remove();
  if (sheet && open) sheet.insertAdjacentHTML('afterbegin', waiting(open, stuck));
  else if (sheet && stuck && hasOpen()) sheet.insertAdjacentHTML('afterbegin', `<div class="warn" data-waiting><b>You have an order waiting for payment.</b><p class="err" role="alert">${esc(stuck)}</p></div>`);
  if (badge) { badge.hidden = !t.rolls; badge.textContent = t.rolls; }
  const go = [goes(), pays() ? 'Check out' : 'Text us this order'];
  if (slip) {
    const past = doneOrders().slice(0, 4).map((o) => `<a href="/order/?k=${encodeURIComponent(o.k)}">${esc(o.number)}</a>`).join(', ');
    slip.innerHTML = `${pallet(lines)}${!lines.length ? '<p class="none">Nothing on the pallet yet. Tap a stack to take a roll.</p>'
      : `<ul class="lines">${lines.map((l) => `<li><span><b>${l.qty}</b> x ${esc(l.name)} ${l.vlt}%</span><span>${dollars(l.qty * l.price)}</span></li>`).join('')}</ul>
<dl class="sums"><dt>${rolls(t.rolls)}</dt><dd>${dollars(t.subtotal)}</dd><dt>Shipping</dt><dd>${t.shipping ? dollars(t.shipping) : 'Free'}</dd><dt class="all">Total</dt><dd class="all">${dollars(t.total)}</dd></dl>
${open ? '' : `<a class="btn sun" data-go href="${esc(go[0])}">${go[1]}</a>${store.canPay ? `<small>We hold your rolls for ${store.holdMinutes} minutes while you pay.</small>` : ''}<button class="send" type="button" data-send>Send this order to someone</button>`}`}${past ? `<small>Orders from this device: ${past}</small>` : ''}`;
  }
  if (bar) {
    const [href, word] = open ? [open.payUrl, `Pay ${dollars(open.total)}`] : go;
    bar.classList.toggle('has', t.rolls > 0);
    bar.innerHTML = t.rolls ? `<a class="bar-a" href="${esc(payLink(cart))}"><span>${rolls(t.rolls)}<br>${dollars(t.subtotal)}</span></a><a class="bar-b"${open ? '' : ' data-go'} href="${esc(href)}">${word}</a>` : barStart;
  }
  hints();
}

// ---- what a car costs: their feet, today's prices
const feet = $('[data-feet]');
function cost() {
  if (!feet || !store) return;
  const n = Number(feet.value), of = (feet.value - feet.min) / (feet.max - feet.min);
  feet.style.setProperty('--of', of); for (const el of $$('[data-feet-now]')) el.textContent = n;
  for (const s of store.series) for (const el of $$(`[data-car="${CSS.escape(s.id)}"]`)) el.textContent = dollars(Math.round((s.price * n) / 100));
  const cars = $('[data-cars]'); if (cars) cars.textContent = Math.floor(100 / n);
}
feet?.addEventListener('input', cost);

function prices() {
  for (const s of store.series) {
    for (const el of $$(`[data-price="${CSS.escape(s.id)}"]`)) el.textContent = dollars(s.price);
    for (const el of $$(`[data-foot="${CSS.escape(s.id)}"]`)) el.textContent = dollars(Math.round(s.price / 100));
  }
  const some = $('[data-shiptable]');
  if (some) some.innerHTML = (store.ship.states.length ? [1, 2, 5, 10] : []).map((n) => { const c = totals([{ qty: n, price: 0 }], store.ship).shipping; return `<div><dt>${rolls(n)}</dt><dd>${c ? dollars(c) : 'Free'}</dd></div>`; }).join('');
  cost();
}

// More rolls in the order than on the shelf: somebody else got them. Not while our own unpaid order is what holds them,
// or one that was sent and never answered.
function trim() {
  if (open || asking || hasOpen() || forNow('sent')) return;
  const cut = Object.keys(cart).filter((id) => cart[id] > (find(id)?.v.left ?? 0)); if (!cut.length) return;
  cart = saveCart({ ...cart, ...Object.fromEntries(cut.map((id) => [id, find(id)?.v.left ?? 0])) });
  if (hint) { hint.dataset.says = 1; hint.innerHTML = '<p><b>Some rolls sold while you were away.</b> We changed your order to what is left on the shelf.</p>'; tell(hint.textContent); }
}
function show(id) {
  steady(id, () => { for (const el of $$('[data-practice]')) el.hidden = !store.practice; trim(); draw(); prices(); if (more.id) showMore(); tally(); });
}
let asked = Date.now();
async function refresh(id) {
  asked = Date.now();
  if (hasOpen()) { const was = open; open = await openOrder() || (hasOpen() ? was : null); } else open = null;      // no answer: what it knew stays on the page
  if (!hasOpen()) stuck = '';
  cart = readCart(); asking = false;
  const r = await api('/api/stock'); if (r.ok && r.data.series) { store = r.data; delete document.body.dataset.down; }
  if (store) show(id);
}
async function begin() {
  if (!store && !document.hidden) await refresh();
  if (!store) { setTimeout(begin, 15000); return; }      // the counts can't be read: the page says so and keeps asking while somebody looks at it
  show();
  if (sheet && Object.keys(sent).length) {      // straight in when there is nothing to lose
    if (!Object.keys(cart).length) useSent(); else if (JSON.stringify(Object.entries(cart).sort()) === JSON.stringify(Object.entries(sent).sort())) { sent = {}; hints(); }
  }
  if (asking) refresh();       // an order still waiting
  if (typed?.dataset.early) typed.requestSubmit?.();      // Add was pressed before this file was here
}
begin();
phone.addEventListener('change', () => showMore('', false));
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - asked > 20000) { stuck = ''; refresh(); } });
addEventListener('pageshow', (e) => { if (e.persisted) { cart = readCart(); stuck = ''; refresh(); } });
