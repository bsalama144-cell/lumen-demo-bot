// Used twice: by the build to write the pages, and by the pages themselves.

// the phone's menu button, on every page
export function wireMenu() {
  const burger = document.querySelector('.burger'), menu = document.querySelector('#menu'); if (!burger) return;
  const set = (on) => { menu.classList.toggle('open', on); burger.setAttribute('aria-expanded', String(on)); };
  burger.addEventListener('click', () => set(!menu.classList.contains('open')));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
}

export const dollars = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const rolls = (n) => `${n} roll${n === 1 ? '' : 's'}`;
// how bright the sun looks through a film that lets this much light in
export const glow = (vlt) => Math.pow(vlt / 100, 1 / 2.2).toFixed(3);

// one shade a shop can order
export const shadeCell = (series, v) => `<li class="shade" data-shade="${esc(v.id)}" data-left="${v.left}" style="--f:${glow(v.vlt)}">
<span class="sample"><b>${v.vlt}%</b></span>
<span class="left"><b data-n="${esc(v.id)}">${v.left}</b><i> in stock</i></span>
<span class="step"><button type="button" data-by="-1" aria-label="One less ${esc(series.name)} ${v.vlt}%">&minus;</button><input inputmode="numeric" maxlength="3" value="0" aria-label="Rolls of ${esc(series.name)} ${v.vlt}%"><button type="button" data-by="1" aria-label="One more ${esc(series.name)} ${v.vlt}%">+</button></span>
</li>`;

// one film with all its shades
export const seriesBlock = (series, { lasts = '', link = true } = {}) => `<section class="film-row" data-series="${esc(series.id)}">
<header><h3>${link ? `<a href="/${esc(series.id)}/">${esc(series.name)}</a>` : esc(series.name)}</h3>${lasts ? `<p>${esc(lasts)}</p>` : ''}<p class="each"><b data-price="${esc(series.id)}">${dollars(series.price)}</b> a roll</p></header>
<ul>${series.shades.map((v) => shadeCell(series, v)).join('\n')}</ul>
</section>`;

// the same sum the server does; the server's is the one that counts
export function totals(lines, ship, method = 'ship', state = '', resale = '') {
  const n = lines.reduce((s, l) => s + l.qty, 0), subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const free = !n || method === 'pickup' || (ship.freeFrom > 0 && n >= ship.freeFrom);
  const shipping = free ? 0 : ship.shipFirst + ship.shipExtra * (n - 1);
  const tax = ship.taxBp > 0 && !resale && (method === 'pickup' || state === ship.homeState) ? Math.round((subtotal * ship.taxBp) / 10000) : 0;
  return { rolls: n, subtotal, shipping, tax, total: subtotal + shipping + tax };
}

// ---- the shop's order, kept in this browser
const KEY = 'sunshield-order';
let memory = {};
export function readCart() {
  try { const c = JSON.parse(localStorage.getItem(KEY)); return c && typeof c === 'object' ? c : {}; } catch { return memory; }
}
export function saveCart(cart) {
  memory = Object.fromEntries(Object.entries(cart).filter(([, q]) => q > 0));
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* storage is off: the order lasts as long as the page */ }
  return memory;
}
export const cartLines = (cart, store) => store.series.flatMap((s) => s.shades.filter((v) => cart[v.id] > 0)
  .map((v) => ({ id: v.id, name: s.name, vlt: v.vlt, left: v.left, price: s.price, qty: cart[v.id] })));

export const orderText = (lines) => `Hi, I want to order film:\n${lines.map((l) => `${l.qty} x ${l.name} ${l.vlt}%`).join('\n')}\nMy shop: `;
export const smsLink = (tel, text) => `sms:${tel}${/iphone|ipad|mac/i.test(globalThis.navigator?.userAgent || '') ? '&' : '?'}body=${encodeURIComponent(text)}`;

export async function api(path, body) {
  let res, data = {};
  try {
    res = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await res.json().catch(() => ({}));
  } catch { data = { error: 'No connection. Check your internet and try again.' }; }
  if (!res?.ok && !data.error) data.error = 'The store did not answer. Try again in a minute.';
  return { ok: Boolean(res?.ok), status: res?.status || 0, data };
}

// ---- an order this browser started and has not paid, and the ones it has paid
const OPEN = 'sunshield-open', DONE = 'sunshield-orders';
const get = (k, none) => { try { return JSON.parse(localStorage.getItem(k)) ?? none; } catch { return none; } };
const put = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage is off */ } };
export const setOpen = (k) => put(OPEN, k);
export const hasOpen = () => Boolean(get(OPEN, ''));
export const doneOrders = () => get(DONE, []);
export function finished(k, number) {
  if (get(OPEN, '') === k) { put(OPEN, null); saveCart({}); }
  if (!doneOrders().some((o) => o.k === k)) put(DONE, [{ k, number }, ...doneOrders()].slice(0, 12));
}
// The order still waiting for its money, or null. Anything else (paid, run out, canceled) is tidied away.
export async function openOrder() {
  const k = get(OPEN, ''); if (!k) return null;
  const r = await api(`/api/order?k=${encodeURIComponent(k)}`);
  if (r.ok && r.data.status === 'pending') return { k, ...r.data };
  if (r.ok && ['paid', 'shipped'].includes(r.data.status)) finished(k, r.data.number); else if (r.ok || r.status === 404) put(OPEN, null);
  return null;
}
export async function dropOpen(k) { const r = await api('/api/order/cancel', { k }); if (r.ok) put(OPEN, null); return r; }
export const waiting = (o) => `<div class="warn" data-waiting><b>Your order ${esc(o.number)} is waiting for payment.</b><p>We hold its ${rolls(o.items.reduce((n, i) => n + i.qty, 0))} for ${o.minutesLeft} more minute${o.minutesLeft === 1 ? '' : 's'}.</p><p class="row"><a class="btn dark" href="${esc(o.payUrl)}">Pay ${dollars(o.total)}</a><button class="btn line" type="button" data-change>Change it</button></p></div>`;

export const buyerDetails = () => get('sunshield-shop', {});
export const saveBuyer = (b) => put('sunshield-shop', b);

const NAMES = 'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming';
export const STATES = NAMES.split(',').map((s) => [s.slice(0, 2), s.slice(3)]);

export function trackLink(carrier, tracking) {
  const t = encodeURIComponent(String(tracking).replace(/\s/g, '')), c = String(carrier).toLowerCase(); if (!t) return '';
  if (c.includes('ups') && !c.includes('usps')) return `https://www.ups.com/track?tracknum=${t}`;
  if (c.includes('fedex')) return `https://www.fedex.com/fedextrack/?trknbr=${t}`;
  if (c.includes('usps')) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${t}`;
  return '';
}
