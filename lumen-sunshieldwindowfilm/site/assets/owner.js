// Blake's side of the store: orders to ship, what is on the shelf, and the settings. Made for his phone first.
import { STATES, api, dollars, esc, fillCount, land, rolls, smsLink, trackLink, typedCount, wireCounts } from './shared.js?v=b879ad5b';

const root = document.querySelector('[data-desk]'), $ = (s, el = root) => el.querySelector(s), $$ = (s, el = root) => [...el.querySelectorAll(s)];
let data = null, tab = location.hash.slice(1) || 'orders', openForm = '', toastTimer;
const shown = new Set();      // the lists he opened: shipped, refunded
const act = (name, body = {}) => api(`/api/owner/${name}`, body);
// "$180", "1,800", "7%" and "10 rolls" are numbers. A box left empty is not a zero: it goes out as nothing, and the store says what is missing.
const num = (v) => { const t = String(v).replace(/[^0-9.-]/g, ''); return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null; };
const cents = (v) => { const n = num(v); return n === null ? null : Math.round(n * 100); };
const when = (t) => new Date(t * 1000).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function say(text, bad = false) {
  let t = document.querySelector('.toast'); if (!t) { t = document.createElement('p'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = text; t.classList.toggle('bad', bad); t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), bad ? 6000 : 2600);
}

// ---------------------------------------------------------------- sign in
function signIn(text = '') {
  keep(); known = false;      // a new password took this phone off the store's list, so after signing in it goes on again
  document.title = 'SunShield store desk';
  root.innerHTML = `<form class="login" data-do="login"><img src="/assets/logo.webp" width="540" height="152" alt="SunShield Window Film"><h1>Store desk</h1>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><p class="err" role="alert"${text ? '' : ' hidden'}>${esc(text)}</p>
<button class="btn sun" type="submit">Sign in</button><p class="fine"><a href="/">Back to the store</a></p></form>`;
}
let turn = 0, saves = 0;
async function load(quiet = false, mark) {
  const mine = ++turn, at = saves, r = await act('state', { mark });
  if (mine !== turn) return;      // a newer look is on its way
  if (r.ok && !r.data.same && at !== saves) return load(quiet, mark);      // read before a count was saved, so it still has the old one
  if (r.status === 401) { data = null; signIn(); return; }
  if (r.data.same || (mark && !free())) return;      // nothing new, or he started on something while it was looking
  if (!r.ok) { if (quiet) return; if (!data) root.innerHTML = `<div class="login"><h1>Store desk</h1><p class="err">${esc(r.data.error)}</p><button class="btn sun" data-act="retry">Try again</button></div>`; else say(r.data.error, true); return; }
  data = r.data; draw();
}

// ---------------------------------------------------------------- this phone buzzes when an order comes in
// On an iPhone that works only from the Home Screen (Apple's rule), so in Safari the page tells him how to put it there.
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const HERE = matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer', BUZZES = HERE === 'phone' ? 'buzz' : 'show an alert';
const canBuzz = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const worker = canBuzz ? navigator.serviceWorker.register('/owner/sw.js').then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
let buzz = '', known = false;      // on, off, blocked, home (an iPhone that has to add it first), or nothing where there are no alerts
async function lookBuzz() {
  if (!data) return;
  const reg = await worker, sub = await reg?.pushManager.getSubscription();
  const was = buzz; buzz = sub ? 'on' : !reg ? (iPhone && !canBuzz ? 'home' : '') : Notification.permission === 'denied' ? 'blocked' : 'off';
  if (sub && !known) known = (await act('phone', { sub: sub.toJSON() })).ok;      // the store drops every phone when the password changes
  if (data && buzz !== was) draw();
}
const BUZZ = {
  on: `<p><b>This ${HERE} ${HERE === 'phone' ? 'buzzes' : 'shows an alert'} when an order comes in,</b> even when this page is closed.</p><div class="acts"><button class="btn line" data-act="hush">Turn it off</button></div>`,
  off: `<p><b>Want this ${HERE} to ${BUZZES} when an order comes in?</b> It works even when this page is closed.</p><div class="acts"><button class="btn dark" data-act="buzz">Turn it on</button></div>`,
  home: '<p><b>Want your iPhone to buzz when an order comes in?</b> Put this page on your Home Screen first.</p><ol><li>Tap the Share button. If you don’t see one, tap the menu button next to the web address, then Share.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Leave <b>Open as Web App</b> on and tap Add.</li><li>Open Store desk from your Home Screen, sign in, and turn it on there.</li></ol>',
  blocked: `<p><b>Order alerts are blocked on this ${HERE}.</b> ${iPhone ? 'Open your iPhone’s Settings, then Notifications, then Store desk, and allow them.' : 'Allow notifications for this page in your browser’s settings.'} Then come back here.</p>`,
};

// ---------------------------------------------------------------- the page
const toShip = () => data.orders.filter((o) => o.status === 'paid');
// What he typed and hasn't saved stays when the page is drawn again: after another button, another tab, or signing in again.
const typed = new Map(), settled = new WeakSet();
const nameOf = (f) => `${f.dataset.do} ${f.closest('[data-order]')?.dataset.order || f.closest('[data-series]')?.dataset.series || ''}`;
const isTick = (el) => el.type === 'radio' || el.type === 'checkbox', part = (el) => (isTick(el) ? `${el.name} ${el.value}` : el.name);
const forget = (f) => { settled.add(f); typed.delete(nameOf(f)); };
function keep() {
  for (const f of $$('form[data-do]:not(.login)')) {
    if (settled.has(f)) continue;
    const now = new Map();
    for (const el of f.elements) {
      if (!el.name) continue;
      if (isTick(el)) { if (el.checked !== el.defaultChecked) now.set(part(el), el.checked); }
      else if (el.options ? !el.selectedOptions[0]?.defaultSelected : el.value !== el.defaultValue) now.set(part(el), el.value);
    }
    if (now.size) typed.set(nameOf(f), now); else typed.delete(nameOf(f));
  }
}
function bringBack() {
  for (const f of $$('form[data-do]')) {
    const was = typed.get(nameOf(f)); if (was) for (const el of f.elements) if (was.has(part(el))) el[isTick(el) ? 'checked' : 'value'] = was.get(part(el));
  }
  parts();
}
const parts = () => { const f = $('[data-do="save-ship"]'); if (f) { $('.states', f).hidden = f.area.value !== 'some'; $('[data-at]', f).hidden = !f.pickup.checked; }
  const s = $('[data-do="ship"]'); if (s?.carrier) s.tracking.parentElement.hidden = s.carrier.value === 'I deliver it'; };      // his own delivery has no tracking number

// The page was drawn new: the button or box he was on is found again, or the nearest one to it, so a keyboard goes on from where it was.
const q = (k, v) => `[data-${k}="${CSS.escape(v)}"]`;
function place(el) {
  if (!el || el === root || !root.contains(el)) return null;
  const d = el.dataset, box = el.closest('[data-phone],[data-shade],[data-order],[data-series],[data-list]'), key = box && ['phone', 'shade', 'order', 'series', 'list'].find((k) => box.dataset[k]);
  const own = d.tab ? q('tab', d.tab) : d.act ? q('act', d.act) : d.by ? q('by', d.by) : el.matches('.step input') ? '.step input' : el.id ? `#${CSS.escape(el.id)}` : el.type === 'submit' ? `${q('do', el.form.dataset.do)} [type=submit]`
    : el.name ? `[name="${CSS.escape(el.name)}"][value="${CSS.escape(el.value)}"]` : el.matches('summary') ? 'summary' : el.href ? `a[href="${CSS.escape(el.getAttribute('href'))}"]` : 'h1', at = key ? `${q(key, box.dataset[key])} ` : '';
  return { ways: [`${at}${own}`, at && `${at}button`].filter(Boolean), half: el.matches('.step input') ? el.value : '' };
}
function draw() {
  const n = toShip().length, y = scrollY, on = place(document.activeElement);
  keep();
  document.title = `${n ? `(${n}) ` : ''}SunShield store desk`;
  if (!['orders', 'stock', 'settings'].includes(tab)) tab = 'orders';
  root.innerHTML = `${data.practice ? '<p class="practice">Practice copy. Try anything here: orders, counts and shipping prices are examples.</p>' : ''}
<header class="desk-top"><div class="in"><img src="/assets/logo.webp" width="540" height="152" alt="SunShield Window Film"><a href="/">See the store</a></div></header>
<nav class="tabs" aria-label="Store desk"><button data-tab="orders"${tab === 'orders' ? ' aria-current="page"' : ''}>Orders${n ? ` <b>${n}</b>` : ''}</button><button data-tab="stock"${tab === 'stock' ? ' aria-current="page"' : ''}>Stock${data.waits.length ? ` <b>${data.waits.length}</b>` : ''}</button><button data-tab="settings"${tab === 'settings' ? ' aria-current="page"' : ''}>Settings</button></nav>
<div class="in body">${{ orders, stock, settings }[tab]()}</div>`;
  bringBack();
  if (on) { const el = on.ways.map((w) => $(w)).find((x) => x?.getBoundingClientRect().height); if (el) { el.focus({ preventScroll: true }); if (on.half) el.value = on.half; } if (!el || document.activeElement !== el) land($('h1')); }      // only on what can be seen: Safari also goes to a button inside a closed list
  scrollTo(0, y);
}

// ---------------------------------------------------------------- orders
const itemList = (o) => `<ul class="items">${o.items.map((i) => `<li><b>${i.qty}</b> ${esc(i.name)} <span>${i.vlt}%</span></li>`).join('')}</ul>`;
const address = (o) => [o.shop, o.contact, o.address1, o.address2, `${o.city}, ${o.state} ${o.zip}`].filter(Boolean);
const phone = (p) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
const OURS = 'Delivered by us';
function shippedText(o) {
  const track = trackLink(o.carrier, o.tracking);
  return o.method === 'pickup' ? `Your SunShield order ${o.number} is ready to pick up at ${data.ship.pickupAt}.`
    : o.carrier === OURS ? `Your SunShield order ${o.number} is on its way. We’re bringing it ourselves.\nYour order: ${location.origin}${o.link}`
    : `Your SunShield order ${o.number} shipped${o.carrier ? ` with ${o.carrier}` : ''}.${o.tracking ? ` Tracking: ${o.tracking}` : ''}${track ? `\n${track}` : ''}\nYour order: ${location.origin}${o.link}`;
}
const left = (o) => Boolean(o.shippedAt) && o.method !== 'pickup';      // the film is on its way, not on his shelf
function card(o) {
  const pickup = o.method === 'pickup', gone = o.status === 'refunded', form = openForm === `ship-${o.id}`, back = openForm === `refund-${o.id}`, undo = openForm === `unrefund-${o.id}`;
  return `<article class="card${o.id === slip ? ' printing' : ''}" data-order="${o.id}"><header><h2>${esc(o.shop)}</h2><p>${esc(o.number)}, ${o.status === 'paid' ? `paid ${when(o.paidAt)}` : o.status === 'shipped' ? `${pickup ? 'ready' : 'shipped'} ${when(o.shippedAt)}` : o.status}</p></header>
${o.short && o.status === 'paid' ? '<p class="alert">The money came in after the 30 minutes ran out, and you no longer have all of these rolls. The ones you still had are off your counts already. Call the shop, then send another shade or refund it in Square.</p>' : ''}
${itemList(o)}
<div class="where">${pickup ? `<p><b>Pickup</b><br>${esc(o.contact)}</p>` : `<p>${address(o).map(esc).join('<br>')}</p><button class="small" data-act="copy">Copy the address</button>`}</div>
<p class="who"><a href="tel:${esc(o.phone)}">${esc(phone(o.phone))}</a><a href="sms:${esc(o.phone)}">Text</a><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></p>
${o.note ? `<p class="says"><b>Note:</b> ${esc(o.note)}</p>` : ''}${o.resale ? `<p class="says"><b>Resale number:</b> ${esc(o.resale)}</p>` : ''}
<p class="money">${dollars(o.total)} paid${gone ? ' and refunded' : ''}${o.shipping ? `, ${dollars(o.shipping)} of it shipping` : ''}${o.tax ? `, ${dollars(o.tax)} sales tax` : ''}</p>
${!form && (o.carrier || o.tracking) ? `<p class="says"><b>${esc(o.carrier)}</b> ${esc(o.tracking)}</p>` : ''}
${form ? `<form class="inline" data-do="ship">${pickup ? '' : `<div class="pair sent"><div><label for="carrier">Carrier</label><select id="carrier" name="carrier">${['UPS', 'FedEx', 'USPS', 'Freight', 'I deliver it'].map((c) => `<option${c === (o.carrier === OURS ? 'I deliver it' : o.carrier || localStorage.getItem('desk-carrier') || 'UPS') ? ' selected' : ''}>${c}</option>`).join('')}</select></div><div><label for="tracking">Tracking number</label><input id="tracking" name="tracking" autocomplete="off" autocapitalize="characters" maxlength="60" value="${esc(o.tracking)}"></div></div>`}<div class="acts"><button class="btn sun" type="submit">${pickup ? 'It’s ready to pick up' : o.shippedAt ? 'Save it' : 'It shipped'}</button><button class="btn line" type="button" data-act="close">${o.shippedAt ? 'Close' : 'Not yet'}</button></div></form>` : ''}
${back ? `<form class="inline" data-do="refund"><p>First refund the money in your Square app: Transactions, this payment, Issue refund. Then save it here.</p>${o.short ? '<p>The rolls you still had are off your counts. Add them back on Stock.</p>' : `<label class="tick"><input type="checkbox" name="putBack"${left(o) ? '' : ' checked'}> Put the rolls back on the shelf</label>`}<div class="acts"><button class="btn sun" type="submit">I refunded it</button><button class="btn line" type="button" data-act="close">Close</button></div></form>` : ''}
${undo ? `<form class="inline" data-do="unrefund">${o.short ? '' : `<label class="tick"><input type="checkbox" name="take"${left(o) ? '' : ' checked'}> Take the rolls off the shelf again, if you had put them back</label>`}<div class="acts"><button class="btn sun" type="submit">Bring the order back</button><button class="btn line" type="button" data-act="close">Close</button></div></form>` : ''}
${form || back || undo ? '' : gone ? '<div class="acts"><button class="btn line" data-act="unrefund">Not refunded after all</button></div>' : `<div class="acts">${o.status === 'paid' ? `<button class="btn sun" data-act="ship">${pickup ? 'Ready to pick up' : 'Mark it shipped'}</button><button class="btn line" data-act="print">Packing slip</button>` : `<a class="btn sun" href="${esc(smsLink(o.phone, shippedText(o)))}">Text the shop</a><button class="btn line" data-act="unship">${pickup ? 'Not ready after all' : 'It didn’t ship'}</button>${pickup || o.carrier === OURS ? '' : `<button class="quiet" data-act="ship">${o.tracking ? 'Change the tracking' : 'Add a tracking number'}</button>`}`}<button class="quiet" data-act="refund">Refunded?</button></div>`}
</article>`;
}
const list = (name, title, all) => (all.length ? `<details class="more" data-list="${name}"${shown.has(name) ? ' open' : ''}><summary>${title} (${all.length})</summary>${all.map(card).join('')}</details>` : '');
const paying = (o) => `<li data-order="${o.id}"><p><b>${esc(o.shop)}</b><span>${rolls(o.items.reduce((n, i) => n + i.qty, 0))}, ${dollars(o.total)}</span></p><p><a href="tel:${esc(o.phone)}">${esc(phone(o.phone))}</a><button class="quiet" data-act="release">Let these rolls go</button></p></li>`;
const badKey = '<p class="alert">Square stopped accepting your access token, so shops can’t pay by card right now.';
function orders() {
  const ship = toShip(), wait = data.orders.filter((o) => o.status === 'pending'), done = data.orders.filter((o) => o.status === 'shipped'), gone = data.orders.filter((o) => o.status === 'refunded');
  return `<h1>${ship.length ? `${ship.length} to ship` : 'Nothing to ship'}</h1>
${data.square?.bad ? `${badKey} Open Settings and connect Square again.</p>` : ''}${buzz && buzz !== 'on' ? `<section class="buzz">${BUZZ[buzz]}</section>` : ''}
${ship.length ? ship.map(card).join('') : `<p class="empty">New orders show up here by themselves.${data.square ? ' Square also emails you each time one is paid, unless you turned that off in Square.' : ''}</p>`}
${wait.length ? `<h2>Paying right now</h2><p class="fine">These rolls are held for up to 30 minutes. If the shop doesn’t pay, they go back on the shelf by themselves.</p><ul class="plain">${wait.map(paying).join('')}</ul>` : ''}
${list('shipped', 'Shipped', done)}${list('refunded', 'Refunded', gone)}${data.orders.length >= 150 ? '<p class="fine">Only the last 150 orders are listed here. Older payments are in Square.</p>' : ''}`;
}

// ---------------------------------------------------------------- stock
// what to order next: anything at three rolls or less
function lowList() {
  const low = data.series.flatMap((s) => s.shades.filter((v) => v.on && v.left <= 3).map((v) => ({ name: `${s.name} ${v.vlt}%`, left: v.left }))).sort((a, b) => a.left - b.left);
  return low.length ? `<section class="low"><h2>Running low</h2><p>${low.map((x) => `<span>${esc(x.name)} <b>${x.left ? `${x.left} left` : 'sold out'}</b></span>`).join('')}</p></section>` : '';
}
// paid or being paid for, and still standing on his shelf: these are off the counts already
const inOrders = (id) => data.orders.filter((o) => ['paid', 'pending'].includes(o.status) && !o.short).flatMap((o) => o.items).reduce((n, i) => n + (i.shade === id ? i.qty : 0), 0);
function under(v) {
  const n = inOrders(v.id), sold = data.sold[v.id], says = [n ? `${n} more ${n === 1 ? 'is' : 'are'} in orders you haven’t shipped` : '', sold ? `${sold} sold in 30 days` : ''].filter(Boolean);
  return says.length ? `<small>${says.join('. ')}</small>` : '';
}
function stock() {
  return `<h1>Rolls left to sell</h1><p class="fine">Tap the plus or minus, or type the count. It saves by itself and shops see it right away. Rolls in orders you haven’t shipped are already taken off, so leave those out when you count.</p>
${lowList()}${data.series.map((s) => `<section class="shelf" data-series="${esc(s.id)}"><header><h2>${esc(s.name)}</h2>${openForm === `price-${s.id}` ? '' : `<button class="small" data-act="price">${dollars(s.price)} a roll. Change</button>`}</header>
${openForm === `price-${s.id}` ? `<form class="inline" data-do="price"><label for="price">Price for a roll of ${esc(s.name)}</label><div class="pair"><input id="price" name="price" inputmode="decimal" value="${(s.price / 100).toFixed(s.price % 100 ? 2 : 0)}"><div class="acts"><button class="btn sun" type="submit">Save</button><button class="btn line" type="button" data-act="close">Close</button></div></div></form>` : ''}
<ul>${s.shades.map((v) => `<li data-shade="${esc(v.id)}" class="${v.on ? '' : 'off'}${want.has(v.id) ? ' busy' : ''}"><b>${v.vlt}%</b>${v.on ? `<span class="step"><button type="button" data-by="-1" aria-label="One less ${esc(s.name)} ${v.vlt}%">&minus;</button><input inputmode="numeric" maxlength="4" value="${countOf(v)}" aria-label="Rolls of ${esc(s.name)} ${v.vlt}% left to sell"><button type="button" data-by="1" aria-label="One more ${esc(s.name)} ${v.vlt}%">+</button></span>` : '<span class="hid">Shops can’t see this shade</span>'}<button class="quiet" data-act="toggle">${v.on ? 'Hide' : 'Show'}</button>${under(v)}</li>${waiting(s, v)}`).join('')}</ul>
${openForm === `add-${s.id}` ? `<form class="inline" data-do="add"><div class="pair"><div><label for="vlt">Shade</label><input id="vlt" name="vlt" inputmode="numeric" maxlength="2" placeholder="70"></div><div><label for="left">Rolls you have</label><input id="left" name="left" inputmode="numeric" maxlength="4"></div></div><div class="acts"><button class="btn sun" type="submit">Add it</button><button class="btn line" type="button" data-act="close">Close</button></div></form>` : `<button class="small add" data-act="add">Add a shade</button>`}</section>`).join('')}`;
}
// The counts he changed and the store doesn't have yet. "was" is the number he started from, so a sale in between is never written over.
// A typed number goes out at once, a few taps on plus go out together, and nothing is left behind when he leaves the page or has to sign in again.
const want = new Map(), sending = new Set(), timers = new Map();
const shadeOf = (id) => data?.series.flatMap((s) => s.shades).find((v) => v.id === id), countOf = (v) => want.get(v.id)?.left ?? v.left;
const rowOf = (id) => $(`li${q('shade', id)}`);
function showCount(id) { const li = rowOf(id), v = shadeOf(id), i = li && $('.step input', li); if (i && v) fillCount(i, countOf(v)); li?.classList.toggle('busy', want.has(id)); }
function setCount(id, n, now = false) {
  want.set(id, { left: Math.max(0, Math.min(9999, n)), was: want.get(id)?.was ?? shadeOf(id).left }); showCount(id);
  clearTimeout(timers.get(id)); if (now) send(id); else timers.set(id, setTimeout(send, 650, id));
}
async function send(id) {
  const { left, was } = want.get(id) || {}; clearTimeout(timers.get(id)); if (left === undefined || sending.has(id)) return;      // one at a time: when it is done, the newer number goes
  if (left === was) { want.delete(id); showCount(id); return; }
  sending.add(id); const r = await api('/api/owner/stock', { id, left, was }, { keepalive: true }); sending.delete(id);
  const newer = want.get(id), v = shadeOf(id), real = r.data.left; if (!newer) return;
  if (r.status === 401) { signIn('Sign in again to save that.'); return; }
  if (r.ok) saves++;
  if (v && Number.isInteger(real)) v.left = real;
  if (r.ok && newer.left !== left) { newer.was = real; send(id); return; }
  want.delete(id);
  if (r.ok && data?.waits.some((w) => w.shade === id)) draw(); else showCount(id);      // drawn new, the shops waiting for it can be texted
  if (!r.ok) { say(r.data.error, true); return; }
  const li = rowOf(id); li?.classList.add('saved'); setTimeout(() => li?.classList.remove('saved'), 1200);
}
const sendAll = () => { for (const id of want.keys()) send(id); };

// the shops that asked to hear about a shade
const shape = (p) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
function waiting(s, v) {
  const them = data.waits.filter((w) => w.shade === v.id); if (!them.length) return '';
  const text = `Hi, it's SunShield Window Film. ${s.name} ${v.vlt}% is back on the shelf. Order here: ${location.origin}/${s.id}/`;
  return `<li class="want"><p><b>${them.length === 1 ? 'A shop is' : `${them.length} shops are`} waiting for ${esc(s.name)} ${v.vlt}%.</b> ${v.left ? 'It’s back, so text them.' : 'Text them once you set the new count.'}</p>${them.map((w) => `<div data-shade="${esc(v.id)}" data-phone="${esc(w.phone)}"><span>${esc(shape(w.phone))}</span>${v.left ? `<a class="btn sun" href="${esc(smsLink(w.phone, text))}">Text</a>` : ''}<button class="btn line" type="button" data-act="told">${v.left ? 'Done' : 'Remove'}</button></div>`).join('')}</li>`;
}

// ---------------------------------------------------------------- settings
const money = (c) => (c / 100).toFixed(c % 100 ? 2 : 0);
function settings() {
  const s = data.ship, all = data.allStates, same = (list) => list.length === s.states.length, area = !s.states.length ? 'none' : same(data.lower48) && !s.states.includes('AK') && !s.states.includes('HI') ? 'lower48' : same(all) ? 'all' : 'some';
  return `<h1>Settings</h1>
${buzz ? `<section class="block"><h2>Order alerts</h2>${BUZZ[buzz]}</section>` : ''}
<form class="block" data-do="save-ship"><h2>Shipping</h2>
<div class="pair"><div><label for="shipFirst">First roll</label><input id="shipFirst" name="shipFirst" inputmode="decimal" value="${money(s.shipFirst)}"></div><div><label for="shipExtra">Each roll after</label><input id="shipExtra" name="shipExtra" inputmode="decimal" value="${money(s.shipExtra)}"></div></div>
<label for="freeFrom">Free shipping from this many rolls (0 for never)</label><input id="freeFrom" name="freeFrom" inputmode="numeric" value="${s.freeFrom}">
<fieldset class="area"><legend>Where you ship</legend>${[['lower48', 'The lower 48 states'], ['all', 'All 50 states'], ['some', 'Only some states'], ['none', 'Nowhere, pickup only']].map(([v, t]) => `<label class="tick"><input type="radio" name="area" value="${v}"${area === v ? ' checked' : ''}> ${t}</label>`).join('')}
<div class="states"${area === 'some' ? '' : ' hidden'}>${STATES.map(([c, n]) => `<label class="tick"><input type="checkbox" name="state" value="${c}"${s.states.includes(c) ? ' checked' : ''}> ${n}</label>`).join('')}</div></fieldset>
<label class="tick"><input type="checkbox" name="pickup"${s.pickup ? ' checked' : ''}> Shops can pick up</label>
<div data-at${s.pickup ? '' : ' hidden'}><label for="pickupAt">Pickup address</label><input id="pickupAt" name="pickupAt" maxlength="120" value="${esc(s.pickupAt)}"></div>
<label for="tax">South Carolina sales tax, percent</label><p class="fine">Added only for South Carolina orders from a shop that types no resale number. Leave it at 0 for none, and ask your accountant what you owe.</p><input id="tax" name="tax" inputmode="decimal" value="${s.taxBp / 100}">
<div class="acts"><button class="btn sun" type="submit">Save</button></div></form>
<section class="block"><h2>Card payments</h2>${data.square && !data.square.bad ? `<p>Connected to <b>${esc(data.square.name)}</b> on Square. Orders are paid there, and Square sends the money to your bank.</p><div class="acts"><button class="btn line" data-act="square-off">Disconnect</button></div>`
    : `${data.square ? `${badKey} Connect it again here.</p>` : `<p>Not connected yet. ${data.practice ? 'The store is on its practice page, which takes no card.' : 'Until it is, shops text you their order.'}</p>`}
<ol><li>On a computer, open <a href="https://developer.squareup.com/apps" target="_blank" rel="noopener">developer.squareup.com/apps</a> and sign in with your Square login.</li><li>Make an application and name it SunShield store.</li><li>Open it, choose Credentials, then Production at the top.</li><li>Under Production Access token, choose Show, then copy it.</li><li>Paste it here.</li></ol>
<form data-do="square"><label for="token">Square production access token</label><input id="token" name="token" type="password" autocomplete="off" spellcheck="false"><p class="fine">It’s stored encrypted, and nobody can read it back from this page.</p><div class="acts"><button class="btn sun" type="submit">Connect Square</button></div></form>`}</section>
<form class="block" data-do="password"><h2>Password</h2><input type="text" name="username" autocomplete="username" value="SunShield store desk" hidden><label for="old">The one you have now</label><input id="old" name="old" type="password" autocomplete="current-password"><label for="new">New password, 10 characters or more</label><input id="new" name="new" type="password" autocomplete="new-password" minlength="10"><div class="acts"><button class="btn sun" type="submit">Change it</button></div></form>
${data.orders.some((o) => o.practice) ? '<section class="block"><h2>Practice orders</h2><p>Remove every practice order before the store opens. Your counts stay as they are, so look them over after.</p><div class="acts"><button class="btn line" data-act="clear">Clear practice orders</button></div></section>' : ''}
<div class="acts"><button class="btn line" data-act="logout">Sign out</button></div>`;
}

// ---------------------------------------------------------------- what the buttons do
async function done(r, text, f) {
  if (r.status === 401 && !r.data.error?.includes('password')) { signIn('Sign in again.'); return false; }
  if (!r.ok) { say(r.data.error, true); if (r.status === 409) refresh(); return false; }      // 409: it changed under him, so the page shows how it is now
  if (f) forget(f); openForm = ''; if (text) say(text); await load(true); return true;
}
// a button that can't be taken back asks once more
function sure(b, text) {
  if (b.dataset.sure) return true;
  const was = b.textContent; b.dataset.sure = 1; b.textContent = text; setTimeout(() => { delete b.dataset.sure; b.textContent = was; }, 6000); return false;
}
const forms = {
  async login(f) {
    const r = await act('login', { password: f.password.value });
    if (r.ok) { root.innerHTML = '<p class="note">Loading.</p>'; await load(); lookBuzz(); sendAll(); return; }
    const err = $('.err'); err.textContent = r.data.error; err.hidden = false; f.password.select();
  },
  async ship(f) {
    const id = Number(f.closest('[data-order]').dataset.order), carrier = f.carrier?.value || '', tracking = f.tracking?.value.trim() || '';
    if (carrier) localStorage.setItem('desk-carrier', carrier);
    if (await done(await act('order', { id, do: 'ship', ...(carrier === 'I deliver it' ? { carrier: OURS, tracking: '' } : { carrier, tracking }) }), '', f)) { shown.add('shipped'); draw(); say('Saved. Text the shop from Shipped.'); const text = $(`${q('order', id)} a.btn`); text?.scrollIntoView({ block: 'center' }); text?.focus({ preventScroll: true }); }
  },
  async refund(f) { await done(await act('order', { id: Number(f.closest('[data-order]').dataset.order), do: 'refunded', putBack: Boolean(f.putBack?.checked) }), 'Saved. It’s under Refunded.', f); },
  async unrefund(f) { await done(await act('order', { id: Number(f.closest('[data-order]').dataset.order), do: 'unrefund', take: Boolean(f.take?.checked) }), 'The order is back.', f); },
  async price(f) { await done(await act('price', { series: f.closest('[data-series]').dataset.series, cents: cents(f.price.value) }), 'New price saved.', f); },
  async add(f) { await done(await act('shade', { series: f.closest('[data-series]').dataset.series, vlt: num(f.vlt.value), left: num(f.left.value) }), 'Shade added.', f); },
  async 'save-ship'(f) {
    const area = f.area.value, states = area === 'lower48' ? data.lower48 : area === 'all' ? data.allStates : area === 'none' ? [] : $$('[name=state]:checked', f).map((x) => x.value);
    await done(await act('ship', { shipFirst: cents(f.shipFirst.value), shipExtra: cents(f.shipExtra.value), freeFrom: num(f.freeFrom.value), pickup: f.pickup.checked, pickupAt: f.pickupAt.value, states, taxBp: cents(f.tax.value) }), 'Saved.', f);
  },
  async square(f) { const r = await act('square', { token: f.token.value }); if (await done(r, '', f)) say(`Connected to ${r.data.name}.`); },
  async password(f) { const r = await act('password', { old: f.old.value, new: f.new.value }); if (r.ok) { forget(f); f.reset(); say('Password changed. Other phones are signed out.'); known = false; lookBuzz(); } else say(r.data.error, true); },
};
root.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, b = $('[type=submit]', f); if (b.ariaBusy === 'true') return;
  settled.delete(f); b.ariaBusy = 'true'; try { await forms[f.dataset.do](f); } finally { b.ariaBusy = 'false'; }      // not "disabled": a keyboard would lose its place
});
// this phone comes off the store's list
async function quiet() {
  const sub = await (await worker)?.pushManager.getSubscription(), r = sub && await act('phoneoff', { endpoint: sub.endpoint });
  if (r && !r.ok && r.status !== 401) { say(r.data.error, true); return false; }
  await sub?.unsubscribe(); known = false; return true;
}
const buttons = {
  retry: () => load().then(lookBuzz), close: (b) => { forget(b.closest('form')); openForm = ''; draw(); },
  async buzz() {
    let sub; try { sub = await (await worker).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: data.push }); } catch { await lookBuzz(); if (buzz === 'off') say(`This ${HERE} didn’t turn it on. Try once more.`, true); return; }
    const r = await act('phone', { sub: sub.toJSON(), test: true }); if (!r.ok) { await sub.unsubscribe(); say(r.data.error, true); return; }
    known = true; await lookBuzz(); say(`It’s on. We just sent this ${HERE} a test.`);
  },
  async hush() { if (!await quiet()) return; await lookBuzz(); say(`Off. This ${HERE} stays quiet.`); },
  ship: (b) => open(`ship-${b.closest('[data-order]').dataset.order}`, '#tracking'), refund: (b) => open(`refund-${b.closest('[data-order]').dataset.order}`), unrefund: (b) => open(`unrefund-${b.closest('[data-order]').dataset.order}`),
  async release(b) { if (sure(b, 'Tap again to let them go')) await done(await act('order', { id: Number(b.closest('[data-order]').dataset.order), do: 'release' }), 'Those rolls are back on the shelf.'); },
  price: (b) => open(`price-${b.closest('[data-series]').dataset.series}`, '#price'), add: (b) => open(`add-${b.closest('[data-series]').dataset.series}`, '#vlt'),
  async told(b) { const el = b.closest('[data-phone]'); if (shadeOf(el.dataset.shade)?.left || sure(b, 'Tap again')) await done(await act('told', { shade: el.dataset.shade, phone: el.dataset.phone })); },
  async unship(b) { await done(await act('order', { id: Number(b.closest('[data-order]').dataset.order), do: 'unship' }), 'Back in the list to ship.'); },
  async toggle(b) { const li = b.closest('[data-shade]'); await done(await act('shade', { id: li.dataset.shade, on: li.classList.contains('off') })); },
  async copy(b) {
    const o = data.orders.find((x) => x.id === Number(b.closest('[data-order]').dataset.order));
    try { await navigator.clipboard.writeText(address(o).join('\n')); say('Address copied.'); } catch { say('This phone blocked the copy. Press and hold the address instead.', true); }
  },
  // A phone goes on right after print() and takes its picture of the page later, so there the mark stays until he taps something else.
  print(b) { for (const c of $$('.printing')) c.classList.remove('printing'); const c = b.closest('.card'); slip = Number(c.dataset.order); c.classList.add('printing'); document.body.classList.add('print-one'); print(); if (HERE === 'computer') noSlip(); },
  async clear(b) { if (sure(b, 'Tap again to remove them')) await done(await act('clearpractice'), 'Practice orders are gone. Look over your counts on Stock.'); },
  async 'square-off'(b) { if (sure(b, 'Tap again to disconnect')) await done(await act('square', { off: true }), 'Square is disconnected.'); },
  async logout() {
    if (buzz === 'on' && !await quiet()) return;      // signed out, it hears nothing about orders either
    const r = await act('logout'); if (!r.ok) { say(r.data.error, true); await lookBuzz(); return; }
    data = null; root.replaceChildren(); typed.clear(); want.clear(); signIn();
  },
};
let slip = 0;      // the order whose packing slip is being printed
function noSlip() { slip = 0; document.body.classList.remove('print-one'); for (const c of $$('.printing')) c.classList.remove('printing'); }
function open(name, focus) { openForm = name; draw(); if (focus) { const el = $(focus); el?.focus(); el?.select?.(); } }
root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; openForm = ''; document.querySelector('.toast')?.classList.remove('on'); history.replaceState(null, '', `#${tab}`); noSlip(); draw(); scrollTo(0, 0); refresh(); return; }
  const step = e.target.closest('[data-by]'); if (step) { const v = shadeOf(step.closest('[data-shade]').dataset.shade); if (v) setCount(v.id, countOf(v) + Number(step.dataset.by)); return; }
  const b = e.target.closest('[data-act]'); if (b && b.ariaBusy !== 'true') { b.ariaBusy = 'true'; try { await buttons[b.dataset.act](b); } finally { b.ariaBusy = 'false'; } }
});
root.addEventListener('change', (e) => {
  const i = e.target; parts(); if (!i.matches('.step input')) return;
  const n = typedCount(i); if (n !== null) { setCount(i.closest('[data-shade]').dataset.shade, n, true); return; }
  if (i.value.trim()) say('Type a count from 0 to 9999.', true); i.value = '';      // and the number that was there comes back
});
root.addEventListener('toggle', (e) => { const name = e.target.dataset?.list; if (name) shown[e.target.open ? 'add' : 'delete'](name); }, true);
wireCounts(root);

// New orders show up by themselves, but never under his fingers: not while a form is open or something is being typed.
const free = () => data && !openForm && !want.size && !(root.contains(document.activeElement) && document.activeElement.matches('input,select'));
const refresh = () => { if (free() && !document.hidden) load(true, data.mark); };
setInterval(refresh, 45000);
document.addEventListener('visibilitychange', () => { if (document.hidden) sendAll(); else refresh(); });
addEventListener('pagehide', sendAll);
// he tapped an order alert while this page was open
if (canBuzz) navigator.serviceWorker.addEventListener('message', () => { if (!data) return; if (!free()) { say('A new order came in. It’s on Orders.'); return; } tab = 'orders'; draw(); scrollTo(0, 0); refresh(); });
load().then(lookBuzz);
