// Blake's side of the store: orders to ship, what is on the shelf, and the settings. Made for his phone first.
import { STATES, api, dollars, esc, rolls, smsLink, trackLink } from './shared.js?v=5b4f0218';

const root = document.querySelector('[data-desk]'), $ = (s, el = root) => el.querySelector(s), $$ = (s, el = root) => [...el.querySelectorAll(s)];
let data = null, tab = location.hash.slice(1) || 'orders', openForm = '', toastTimer;
const act = (name, body = {}) => api(`/api/owner/${name}`, body);
const cents = (v) => Math.round(Number(String(v).replace(/[^0-9.]/g, '')) * 100);
const when = (t) => new Date(t * 1000).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function say(text, bad = false) {
  let t = document.querySelector('.toast'); if (!t) { t = document.createElement('p'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = text; t.classList.toggle('bad', bad); t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), bad ? 6000 : 2600);
}

// ---------------------------------------------------------------- sign in
function signIn(text = '') {
  document.title = 'SunShield store desk';
  root.innerHTML = `<form class="login" data-do="login"><img src="/assets/logo.webp" width="540" height="152" alt="SunShield Window Film"><h1>Store desk</h1>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><p class="err" role="alert"${text ? '' : ' hidden'}>${esc(text)}</p>
<button class="btn sun" type="submit">Sign in</button><p class="fine"><a href="/">Back to the store</a></p></form>`;
}
async function load(quiet = false) {
  const r = await act('state');
  if (r.status === 401) { data = null; signIn(); return; }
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
  buzz = sub ? 'on' : !reg ? (iPhone && !canBuzz ? 'home' : '') : Notification.permission === 'denied' ? 'blocked' : 'off';
  if (sub && !known) known = (await act('phone', { sub: sub.toJSON() })).ok;      // the store drops every phone when the password changes
  if (data && !openForm && !waits.size) draw();
}
const BUZZ = {
  on: `<p><b>This ${HERE} ${HERE === 'phone' ? 'buzzes' : 'shows an alert'} when an order comes in,</b> even when this page is closed.</p><div class="acts"><button class="btn line" data-act="hush">Turn it off</button></div>`,
  off: `<p><b>Want this ${HERE} to ${BUZZES} when an order comes in?</b> It works even when this page is closed.</p><div class="acts"><button class="btn dark" data-act="buzz">Turn it on</button></div>`,
  home: '<p><b>Want your iPhone to buzz when an order comes in?</b> Open the Share menu, tap <b>Add to Home Screen</b>, then open Store desk from there and sign in.</p>',
  blocked: `<p><b>Order alerts are blocked on this ${HERE}.</b> Allow notifications for Store desk in ${HERE === 'phone' ? 'the phone’s' : 'the browser’s'} settings, then come back here.</p>`,
};

// ---------------------------------------------------------------- the page
const toShip = () => data.orders.filter((o) => o.status === 'paid');
function draw() {
  const n = toShip().length, y = scrollY;
  document.title = `${n ? `(${n}) ` : ''}SunShield store desk`;
  if (!['orders', 'stock', 'settings'].includes(tab)) tab = 'orders';
  root.innerHTML = `${data.practice ? '<p class="practice">Practice copy. Try anything here: orders, counts and prices are examples.</p>' : ''}
<header class="desk-top"><div class="in"><img src="/assets/logo.webp" width="540" height="152" alt="SunShield Window Film"><a href="/">See the store</a></div></header>
<nav class="tabs" aria-label="Store desk"><button data-tab="orders"${tab === 'orders' ? ' aria-current="page"' : ''}>Orders${n ? ` <b>${n}</b>` : ''}</button><button data-tab="stock"${tab === 'stock' ? ' aria-current="page"' : ''}>Stock${data.waits.length ? ` <b>${data.waits.length}</b>` : ''}</button><button data-tab="settings"${tab === 'settings' ? ' aria-current="page"' : ''}>Settings</button></nav>
<div class="in body">${{ orders, stock, settings }[tab]()}</div>`;
  scrollTo(0, y);
}

// ---------------------------------------------------------------- orders
const itemList = (o) => `<ul class="items">${o.items.map((i) => `<li><b>${i.qty}</b> ${esc(i.name)} <span>${i.vlt}%</span></li>`).join('')}</ul>`;
const address = (o) => [o.shop, o.contact, o.address1, o.address2, `${o.city}, ${o.state} ${o.zip}`].filter(Boolean);
const phone = (p) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
function shippedText(o) {
  const track = trackLink(o.carrier, o.tracking);
  return o.method === 'pickup' ? `Your SunShield order ${o.number} is ready to pick up at ${data.ship.pickupAt}.`
    : `Your SunShield order ${o.number} shipped${o.carrier ? ` with ${o.carrier}` : ''}.${o.tracking ? ` Tracking: ${o.tracking}` : ''}${track ? `\n${track}` : ''}\nYour order: ${location.origin}${o.link}`;
}
function card(o) {
  const pickup = o.method === 'pickup', form = openForm === `ship-${o.id}`, back = openForm === `refund-${o.id}`;
  return `<article class="card" data-order="${o.id}"><header><h3>${esc(o.shop)}</h3><p>${esc(o.number)}, ${o.status === 'paid' ? `paid ${when(o.paidAt)}` : o.status === 'shipped' ? `${pickup ? 'ready' : 'shipped'} ${when(o.shippedAt)}` : o.status}</p></header>
${o.short ? '<p class="alert">The money came in after the 30 minutes ran out, and you no longer have all of these rolls. Call the shop, then send another shade or refund it in Square.</p>' : ''}
${itemList(o)}
<div class="where">${pickup ? `<p><b>Pickup</b><br>${esc(o.contact)}</p>` : `<p>${address(o).map(esc).join('<br>')}</p><button class="small" data-act="copy">Copy the address</button>`}</div>
<p class="who"><a href="tel:${esc(o.phone)}">${esc(phone(o.phone))}</a><a href="sms:${esc(o.phone)}">Text</a><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></p>
${o.note ? `<p class="says"><b>Note:</b> ${esc(o.note)}</p>` : ''}${o.resale ? `<p class="says"><b>Resale number:</b> ${esc(o.resale)}</p>` : ''}
<p class="money">${dollars(o.total)} paid${o.shipping ? `, ${dollars(o.shipping)} of it shipping` : ''}${o.tax ? `, ${dollars(o.tax)} sales tax` : ''}</p>
${o.status === 'shipped' && (o.carrier || o.tracking) ? `<p class="says"><b>${esc(o.carrier)}</b> ${esc(o.tracking)}</p>` : ''}
${form ? `<form class="inline" data-do="ship">${pickup ? '' : `<div class="pair"><div><label for="carrier">Carrier</label><select id="carrier" name="carrier">${['UPS', 'FedEx', 'USPS', 'Freight', 'I deliver it'].map((c) => `<option${c === (localStorage.getItem('desk-carrier') || 'UPS') ? ' selected' : ''}>${c}</option>`).join('')}</select></div><div><label for="tracking">Tracking number</label><input id="tracking" name="tracking" autocomplete="off" autocapitalize="characters" maxlength="60"></div></div>`}<div class="acts"><button class="btn sun" type="submit">${pickup ? 'It’s ready to pick up' : 'It shipped'}</button><button class="btn line" type="button" data-act="close">Not yet</button></div></form>` : ''}
${back ? `<form class="inline" data-do="refund"><p>First refund the money in your Square app: Transactions, this payment, Issue refund. Then save it here.</p>${o.short ? '' : '<label class="tick"><input type="checkbox" name="putBack" checked> Put the rolls back on the shelf</label>'}<div class="acts"><button class="btn sun" type="submit">I refunded it</button><button class="btn line" type="button" data-act="close">Close</button></div></form>` : ''}
${form || back ? '' : `<div class="acts">${o.status === 'paid' ? `<button class="btn sun" data-act="ship">${pickup ? 'Ready to pick up' : 'Mark it shipped'}</button><button class="btn line" data-act="print">Packing slip</button>` : `<a class="btn sun" href="${esc(smsLink(o.phone, shippedText(o)))}">Text the shop</a><button class="btn line" data-act="unship">${pickup ? 'Not ready after all' : 'It didn’t ship'}</button>`}<button class="quiet" data-act="refund">Refunded?</button></div>`}
</article>`;
}
function orders() {
  const ship = toShip(), wait = data.orders.filter((o) => o.status === 'pending'), done = data.orders.filter((o) => o.status === 'shipped'), gone = data.orders.filter((o) => o.status === 'refunded');
  return `<h1>${ship.length ? `${ship.length} to ship` : 'Nothing to ship'}</h1>
${buzz && buzz !== 'on' ? `<section class="buzz">${BUZZ[buzz]}</section>` : ''}
${ship.length ? ship.map(card).join('') : `<p class="empty">New orders show up here by themselves.${data.square ? ' Square also emails you each time one is paid.' : ''}</p>`}
${wait.length ? `<h2>Paying right now</h2><p class="fine">These rolls are held for up to 30 minutes. If the shop doesn’t pay, they go back on the shelf by themselves.</p><ul class="plain">${wait.map((o) => `<li><b>${esc(o.shop)}</b><span>${rolls(o.items.reduce((n, i) => n + i.qty, 0))}, ${dollars(o.total)}</span></li>`).join('')}</ul>` : ''}
${done.length ? `<details class="more"${openForm === 'done' ? ' open' : ''}><summary>Shipped (${done.length})</summary>${done.map(card).join('')}</details>` : ''}
${gone.length ? `<details class="more"><summary>Refunded (${gone.length})</summary><ul class="plain">${gone.map((o) => `<li><b>${esc(o.number)} ${esc(o.shop)}</b><span>${dollars(o.total)}</span></li>`).join('')}</ul></details>` : ''}`;
}

// ---------------------------------------------------------------- stock
// what to order next: anything at three rolls or less
function lowList() {
  const low = data.series.flatMap((s) => s.shades.filter((v) => v.on && v.left <= 3).map((v) => ({ name: `${s.name} ${v.vlt}%`, left: v.left }))).sort((a, b) => a.left - b.left);
  return low.length ? `<section class="low"><h2>Running low</h2><p>${low.map((x) => `<span>${esc(x.name)} <b>${x.left ? `${x.left} left` : 'sold out'}</b></span>`).join('')}</p></section>` : '';
}
function stock() {
  return `<h1>What’s on the shelf</h1><p class="fine">Tap the plus or minus, or type the count. It saves by itself and shops see it right away.</p>
${lowList()}${data.series.map((s) => `<section class="shelf" data-series="${esc(s.id)}"><header><h2>${esc(s.name)}</h2>${openForm === `price-${s.id}` ? '' : `<button class="small" data-act="price">${dollars(s.price)} a roll. Change</button>`}</header>
${openForm === `price-${s.id}` ? `<form class="inline" data-do="price"><label for="price">Price for a roll of ${esc(s.name)}</label><div class="pair"><input id="price" name="price" inputmode="decimal" value="${(s.price / 100).toFixed(s.price % 100 ? 2 : 0)}"><div class="acts"><button class="btn sun" type="submit">Save</button><button class="btn line" type="button" data-act="close">Close</button></div></div></form>` : ''}
<ul>${s.shades.map((v) => `<li data-shade="${esc(v.id)}" data-was="${v.left}"${v.on ? '' : ' class="off"'}><b>${v.vlt}%</b>${v.on ? `<span class="step"><button type="button" data-by="-1" aria-label="One less ${esc(s.name)} ${v.vlt}%">&minus;</button><input inputmode="numeric" maxlength="4" value="${v.left}" aria-label="Rolls of ${esc(s.name)} ${v.vlt}% on the shelf"><button type="button" data-by="1" aria-label="One more ${esc(s.name)} ${v.vlt}%">+</button></span>` : '<span class="hid">Shops can’t see this shade</span>'}<button class="quiet" data-act="toggle">${v.on ? 'Hide' : 'Show'}</button>${data.sold[v.id] ? `<small>${data.sold[v.id]} sold in 30 days</small>` : ''}</li>${waiting(s, v)}`).join('')}</ul>
${openForm === `add-${s.id}` ? `<form class="inline" data-do="add"><div class="pair"><div><label for="vlt">Shade</label><input id="vlt" name="vlt" inputmode="numeric" maxlength="2" placeholder="70"></div><div><label for="left">Rolls you have</label><input id="left" name="left" inputmode="numeric" maxlength="4"></div></div><div class="acts"><button class="btn sun" type="submit">Add it</button><button class="btn line" type="button" data-act="close">Close</button></div></form>` : `<button class="small add" data-act="add">Add a shade</button>`}</section>`).join('')}`;
}
const waits = new Map();
function setCount(li, n) {
  const input = $('input', li), left = Math.max(0, Math.min(9999, n || 0)), id = li.dataset.shade;
  input.value = left; li.classList.add('busy'); clearTimeout(waits.get(id));
  waits.set(id, setTimeout(async () => {
    waits.delete(id); const was = Number(li.dataset.was); if (left === was) { li.classList.remove('busy'); return; }
    const r = await act('stock', { id, left, was }), v = data.series.flatMap((s) => s.shades).find((x) => x.id === id);
    if (r.status === 401) { signIn('Sign in again to save that.'); return; }
    li.classList.remove('busy');
    if (Number.isInteger(r.data.left)) { li.dataset.was = r.data.left; input.value = r.data.left; if (v) v.left = r.data.left; } else input.value = was;
    if (r.ok && data.waits.some((w) => w.shade === id)) { draw(); li = $(`li[data-shade="${CSS.escape(id)}"]`); }     // the shops waiting for it can be texted now
    if (r.ok) { li.classList.add('saved'); setTimeout(() => li.classList.remove('saved'), 1200); } else say(r.data.error, true);
  }, 650));
}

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
<section class="block"><h2>Card payments</h2>${data.square ? `<p>Connected to <b>${esc(data.square.name)}</b> on Square. Orders are paid there, and Square sends the money to your bank.</p><div class="acts"><button class="btn line" data-act="square-off">Disconnect</button></div>`
    : `<p>Not connected yet. ${data.practice ? 'The store is on its practice page, which takes no card.' : 'Until it is, shops text you their order.'}</p>
<ol><li>On a computer, open <a href="https://developer.squareup.com/apps" target="_blank" rel="noopener">developer.squareup.com/apps</a> and sign in with your Square login.</li><li>Make an application and name it SunShield store.</li><li>Open it, choose Credentials, then Production at the top.</li><li>Under Production Access token, choose Show, then copy it.</li><li>Paste it here.</li></ol>
<form data-do="square"><label for="token">Square production access token</label><input id="token" name="token" type="password" autocomplete="off" spellcheck="false"><p class="fine">It’s stored encrypted, and nobody can read it back from this page.</p><div class="acts"><button class="btn sun" type="submit">Connect Square</button></div></form>`}</section>
<form class="block" data-do="password"><h2>Password</h2><input type="text" name="username" autocomplete="username" value="SunShield store desk" hidden><label for="old">The one you have now</label><input id="old" name="old" type="password" autocomplete="current-password"><label for="new">New password, 10 characters or more</label><input id="new" name="new" type="password" autocomplete="new-password" minlength="10"><div class="acts"><button class="btn sun" type="submit">Change it</button></div></form>
${data.orders.some((o) => o.practice) ? '<section class="block"><h2>Practice orders</h2><p>Remove every practice order and put its rolls back. Do this before the store opens.</p><div class="acts"><button class="btn line" data-act="clear">Clear practice orders</button></div></section>' : ''}
<div class="acts"><button class="btn line" data-act="logout">Sign out</button></div>`;
}

// ---------------------------------------------------------------- what the buttons do
async function done(r, text) {
  if (r.status === 401 && !r.data.error?.includes('password')) { signIn('Sign in again.'); return false; }
  if (!r.ok) { say(r.data.error, true); return false; }
  openForm = ''; if (text) say(text); await load(true); return true;
}
const forms = {
  async login(f) {
    const r = await act('login', { password: f.password.value });
    if (r.ok) { root.innerHTML = '<p class="note">Loading.</p>'; await load(); lookBuzz(); return; }
    const err = $('.err'); err.textContent = r.data.error; err.hidden = false; f.password.select();
  },
  async ship(f) {
    const id = Number(f.closest('[data-order]').dataset.order), carrier = f.carrier?.value || '', tracking = f.tracking?.value.trim() || '';
    if (carrier) localStorage.setItem('desk-carrier', carrier);
    if (await done(await act('order', { id, do: 'ship', carrier: carrier === 'I deliver it' ? 'Delivered by us' : carrier, tracking }))) { openForm = 'done'; draw(); say('Saved. Text the shop from Shipped.'); $(`[data-order="${id}"]`)?.scrollIntoView({ block: 'center' }); }
  },
  async refund(f) { await done(await act('order', { id: Number(f.closest('[data-order]').dataset.order), do: 'refunded', putBack: Boolean(f.putBack?.checked) }), 'Saved.'); },
  async price(f) { await done(await act('price', { series: f.closest('[data-series]').dataset.series, cents: cents(f.price.value) }), 'New price saved.'); },
  async add(f) { await done(await act('shade', { series: f.closest('[data-series]').dataset.series, vlt: Number(f.vlt.value.replace('%', '')), left: Number(f.left.value || 0) }), 'Shade added.'); },
  async 'save-ship'(f) {
    const area = f.area.value, states = area === 'lower48' ? data.lower48 : area === 'all' ? data.allStates : area === 'none' ? [] : $$('[name=state]:checked', f).map((x) => x.value);
    await done(await act('ship', { shipFirst: cents(f.shipFirst.value), shipExtra: cents(f.shipExtra.value), freeFrom: Number(f.freeFrom.value || 0), pickup: f.pickup.checked, pickupAt: f.pickupAt.value, states, taxBp: Math.round(Number(f.tax.value || 0) * 100) }), 'Saved.');
  },
  async square(f) { const r = await act('square', { token: f.token.value }); if (await done(r)) say(`Connected to ${r.data.name}.`); },
  async password(f) { const r = await act('password', { old: f.old.value, new: f.new.value }); if (r.ok) { f.reset(); say('Password changed. Other phones are signed out.'); known = false; lookBuzz(); } else say(r.data.error, true); },
};
root.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target, b = $('[type=submit]', f); if (b.disabled) return;
  b.disabled = true; try { await forms[f.dataset.do](f); } finally { b.disabled = false; }
});
const buttons = {
  retry: () => load(), close: () => { openForm = ''; draw(); },
  async buzz() {
    let sub; try { sub = await (await worker).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: data.push }); } catch { await lookBuzz(); if (buzz === 'off') say(`This ${HERE} didn’t turn it on. Try once more.`, true); return; }
    const r = await act('phone', { sub: sub.toJSON(), test: true }); if (!r.ok) { await sub.unsubscribe(); say(r.data.error, true); return; }
    known = true; await lookBuzz(); say(`It’s on. We just sent this ${HERE} a test.`);
  },
  async hush() {
    const sub = await (await worker)?.pushManager.getSubscription(); if (sub) { await act('phoneoff', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    known = false; await lookBuzz(); say(`Off. This ${HERE} stays quiet.`);
  },
  ship: (b) => open(`ship-${b.closest('[data-order]').dataset.order}`, '#tracking'), refund: (b) => open(`refund-${b.closest('[data-order]').dataset.order}`),
  price: (b) => open(`price-${b.closest('[data-series]').dataset.series}`, '#price'), add: (b) => open(`add-${b.closest('[data-series]').dataset.series}`, '#vlt'),
  async told(b) { const el = b.closest('[data-phone]'); await done(await act('told', { shade: el.dataset.shade, phone: el.dataset.phone })); },
  async unship(b) { await done(await act('order', { id: Number(b.closest('[data-order]').dataset.order), do: 'unship' }), 'Back in the list to ship.'); },
  async toggle(b) { const li = b.closest('[data-shade]'); await done(await act('shade', { id: li.dataset.shade, on: li.classList.contains('off') })); },
  async copy(b) {
    const o = data.orders.find((x) => x.id === Number(b.closest('[data-order]').dataset.order));
    try { await navigator.clipboard.writeText(address(o).join('\n')); say('Address copied.'); } catch { say('This phone blocked the copy. Press and hold the address instead.', true); }
  },
  print(b) { const c = b.closest('.card'); c.classList.add('printing'); document.body.classList.add('print-one'); print(); c.classList.remove('printing'); document.body.classList.remove('print-one'); },
  async clear() { await done(await act('clearpractice'), 'Practice orders are gone.'); },
  async 'square-off'(b) { if (b.dataset.sure) await done(await act('square', { off: true }), 'Square is disconnected.'); else { b.dataset.sure = 1; b.textContent = 'Tap again to disconnect'; } },
  async logout() { await act('logout'); data = null; signIn(); },
};
function open(name, focus) { openForm = name; draw(); if (focus) { const el = $(focus); el?.focus(); el?.select?.(); } }
root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; openForm = ''; document.querySelector('.toast')?.classList.remove('on'); history.replaceState(null, '', `#${tab}`); draw(); scrollTo(0, 0); return; }
  const step = e.target.closest('[data-by]'); if (step) { const li = step.closest('[data-shade]'); setCount(li, Number($('input', li).value) + Number(step.dataset.by)); return; }
  const b = e.target.closest('[data-act]'); if (b && !b.disabled) { b.disabled = true; try { await buttons[b.dataset.act](b); } finally { b.disabled = false; } }
});
root.addEventListener('change', (e) => {
  const li = e.target.closest('[data-shade]'); if (li && e.target.matches('.step input')) { setCount(li, Number(e.target.value.replace(/\D/g, ''))); return; }
  if (e.target.name === 'area') $('.states').hidden = e.target.value !== 'some';
  if (e.target.name === 'pickup') $('[data-at]').hidden = !e.target.checked;
});
root.addEventListener('focusin', (e) => { if (e.target.matches('.step input')) e.target.select(); });

// New orders show up by themselves, but never under his fingers: not while a form is open or a count is being typed.
const idle = () => data && !document.hidden && !openForm && tab === 'orders' && !waits.size;
setInterval(() => { if (idle()) load(true); }, 45000);
document.addEventListener('visibilitychange', () => { if (idle()) load(true); });
load().then(lookBuzz);
