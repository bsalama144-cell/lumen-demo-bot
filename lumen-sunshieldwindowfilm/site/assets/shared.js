// Used twice: by the build to write the pages, and by the pages themselves.

// an iPhone shows a pressed button only on a page that listens for touches (Apple's Safari Web Content Guide)
globalThis.document?.addEventListener('touchstart', () => {}, { passive: true });

// on every page: the phone's menu button, the year at the bottom, and no text buttons on a computer that can't text
export function wireMenu() {
  document.documentElement.classList.toggle('no-text', !canText());
  for (const el of document.querySelectorAll('[data-year]')) el.textContent = new Date().getFullYear();
  const burger = document.querySelector('.burger'), menu = document.querySelector('#menu'); if (!burger) return;
  const set = (on) => { menu.classList.toggle('open', on); burger.setAttribute('aria-expanded', String(on)); };
  burger.addEventListener('click', (e) => {
    set(!menu.classList.contains('open'));
    if (!e.detail && menu.classList.contains('open')) menu.querySelector('a').focus();      // opened from a keyboard: the menu comes before its button in the page, so Tab would skip it
  });
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('open')) { set(false); burger.focus(); } });
}

// A field reports its change while the finger is already down on the next button. Redraw that button then and the press is lost: in Safari
// the first tap on Pay, right after the ZIP code, did nothing. So drawing that follows a change waits until the press is over.
let pressed = false; const later = [];
const lift = () => { pressed = false; for (const f of later.splice(0)) f(); };
if (globalThis.document) {
  addEventListener('mousedown', () => { pressed = true; }, true);
  addEventListener('mouseup', () => { setTimeout(lift); }, true);
  addEventListener('click', () => { pressed = false; setTimeout(lift); }, true);
}
export const calm = (f) => { if (pressed) { later.push(f); setTimeout(lift, 700); } else f(); };

// A count field empties under the finger, with its number pale behind, so what is typed is the new count. (Picking out the old number instead
// doesn't hold in Safari: a 5 typed over a 1 made 15.) Left empty, the old number comes back.
const isCount = (i) => Boolean(i?.matches?.('.step input'));
export function wireCounts(root) {
  root.addEventListener('focusin', (e) => { if (isCount(e.target)) { e.target.placeholder = e.target.value; e.target.value = ''; } });
  root.addEventListener('focusout', (e) => { if (isCount(e.target) && !e.target.value) e.target.value = e.target.placeholder; });
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && isCount(e.target)) { e.preventDefault(); e.target.blur(); } });
  // plus, or Check out, pressed with a number still being typed: the number counts first
  document.addEventListener('click', (e) => { if (!isCount(e.target) && isCount(document.activeElement)) document.activeElement.blur(); }, true);
}
export const fillCount = (i, n) => { if (document.activeElement === i && !i.value) i.placeholder = n; else if (i.value !== String(n)) i.value = n; };
export const typedCount = (i) => { const n = i.value.trim(); return /^\d{1,4}$/.test(n) ? Number(n) : null; };

// what a screen reader says when something changed that the finger isn't on
export const tell = (text) => { const el = document.querySelector('[data-tell]'); if (el) el.textContent = el.textContent === text ? `${text}\u00a0` : text; };
export const land = (el) => { if (el) { el.tabIndex = -1; el.focus({ preventScroll: true }); } };      // the button that was pressed is gone: the reader goes on from the answer

export const dollars = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const rolls = (n) => `${n} roll${n === 1 ? '' : 's'}`;
// how bright the sun looks through a film that lets this much light in
export const glow = (vlt) => Math.pow(vlt / 100, 1 / 2.2).toFixed(3);

// ---- the shelf: a rack with one box for every roll in stock
// How many boxes stand side by side. One number for the whole store, so a fuller bay on the page is a fuller bay on the shelf.
export const across = (series) => Math.max(5, Math.min(9, Math.ceil(Math.sqrt(Math.max(...series.flatMap((s) => s.shades.map((v) => v.left)), 1)))));
export const boxes = (vlt, n, from = 0) => Array.from({ length: n }, (_, i) => `<i style="--i:${from + i}" data-v="${vlt}"></i>`).join('');
export const stepper = (name, qty = 0) => `<span class="step"><button type="button" data-by="-1" aria-label="One less ${esc(name)}">&minus;</button><input inputmode="numeric" maxlength="3" value="${qty}" aria-label="Rolls of ${esc(name)}"><button type="button" data-by="1" aria-label="One more ${esc(name)}">+</button></span>`;

// the rolls of an order, stacked on a pallet
export const pallet = (lines, most = 21) => { const all = lines.flatMap((l) => Array(l.qty).fill(l.vlt)); return `<div class="pallet" aria-hidden="true">${all.length > most ? `<b>and ${all.length - most} more</b>` : ''}<span class="pile">${all.slice(0, most).map((x) => boxes(x, 1)).join('')}</span></div>`; };

// one shade a shop can order: its bay, the film with the sun behind it, the count and the buttons
export const shadeCell = (series, v) => `<li class="shade" data-shade="${esc(v.id)}" data-left="${v.left}" style="--f:${glow(v.vlt)}">
<button class="bay" type="button" data-take aria-label="Take a roll of ${esc(series.name)} ${v.vlt}%"><span class="pile" aria-hidden="true"></span><span class="out">Sold out</span></button>
<span class="sample"><b>${v.vlt}%</b></span>
<span class="left"><b data-n="${esc(v.id)}">${v.left}</b><i> in stock</i></span>
${stepper(`${series.name} ${v.vlt}%`)}
<button class="notify" type="button" data-wait>Tell me when it’s back</button>
</li>`;

// one film with all its shades: one level of the rack. The empty panel under it holds what a tap opens.
export const seriesBlock = (series, { lasts = '', link = true } = {}) => `<section class="film-row" data-series="${esc(series.id)}">
<header><h3>${link ? `<a href="/${esc(series.id)}/">${esc(series.name)}</a>` : esc(series.name)}</h3><p class="each"><b data-price="${esc(series.id)}">${dollars(series.price)}</b> a roll</p>${lasts ? `<p>${esc(lasts)}</p>` : ''}</header>
<ul>${series.shades.map((v) => shadeCell(series, v)).join('\n')}</ul>
<p class="bare">None on the shelf right now. Call or text us about it.</p>
${link ? `<a class="about" href="/${esc(series.id)}/">About ${esc(series.name)}</a>` : ''}
<div class="more" data-more></div>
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

// An order somebody can open on their own phone: the installer picks the rolls, the owner pays. "again" is a shop's own order it wants once more.
const inLink = (cart) => Object.entries(cart).filter(([, q]) => q > 0).map(([id, q]) => `${id}.${q}`).join(',');
export const sendLink = (cart, again = '') => `${location.origin}/?o=${inLink(cart)}${again ? `&again=${again}` : ''}#order`;
// a browser that keeps nothing (storage is off) takes the order along in the link
const keeps = () => { try { localStorage.setItem('sunshield-on', '1'); return true; } catch { return false; } };
export const payLink = (cart) => (keeps() ? '/checkout/' : `/checkout/?o=${inLink(cart)}`);
export const shelfLink = (cart) => (keeps() ? '/#order' : `/?o=${inLink(cart)}#order`);
export const readSent = (text) => Object.fromEntries(String(text || '').split(',').map((p) => /^([a-z0-9-]{1,40})\.(\d{1,3})$/.exec(p)).filter((m) => m && Number(m[2]) > 0).map((m) => [m[1], Number(m[2])]));
export async function sendOrder(cart, button) {
  const url = sendLink(cart), says = (t) => { button.textContent = t; };
  if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: 'SunShield film order', url }); } catch { /* they closed it */ } return; }
  try { await navigator.clipboard.writeText(url); says('Link copied. Paste it in a text or an email.'); } catch { prompt('Copy this link:', url); }
}

// An order typed the way shops text one: "5 standard 20, 2 carbon 35". Gives back the rolls it understood and the words it didn't.
// Anything that can be read two ways goes with the words it didn't: a shop that is asked again is better off than one with the wrong rolls.
const WORDS = { 'half a dozen': 6, 'half dozen': 6, 'a couple': 2, couple: 2, 'twenty five': 25, 'thirty five': 35, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const CHAT = new Set(['hey', 'hello', 'please', 'thanks', 'thank', 'thx', 'you', 'can', 'get', 'need', 'want', 'would', 'like', 'could', 'have', 'send', 'order', 'film', 'the', 'for', 'some', 'tint', 'inch', 'black', 'shade', 'shop', 'blake', 'sir', 'man', 'bro', 'good', 'morning', 'afternoon', 'evening', 'today', 'asap', 'roll', 'rolls']);
const short = (word, name) => { let i = 0; for (const c of name) if (c === word[i]) i++; return word[0] === name[0] && i === word.length; };   // std, prem, crbn
export function readTyped(text, store) {
  let t = ` ${String(text).toLowerCase().replace(/[-_/]+/g, ' ')} `, all = 0;
  for (const [w, n] of Object.entries(WORDS)) t = t.replace(new RegExp(`\\b${w}\\b(?=[ ,.])`, 'g'), String(n));
  t = t.replace(/(?:\b(\d+) )?\bdozen\b/g, (_, n) => String(12 * (n || 1)));
  t = t.replace(/\b(\d+) *(?:rolls?|box(?:es)?)? *(?:of +)?each\b|\beach +(\d+)\b(?! *%)/, (_, a, b) => { all = Number(a || b); return ' '; });      // "2 each" goes for every shade without a count of its own
  const film = (w) => { if (CHAT.has(w)) return null; const hit = store.series.filter((s) => short(w, s.name.toLowerCase())); return hit.length === 1 ? hit[0] : null; };
  // the text as pieces: one for each comma or "and", and a new one where a second film starts without either
  const parts = [{ nums: [], words: [], raw: '' }];
  for (const m of t.matchAll(/(x\s*)?(\d+)\s*(%|percent|x(?!\s*\d|[a-z])|rolls?|boxes|box)?|[a-z]{3,}|[,;\n&]/g)) {
    let p = parts.at(-1); const w = m[0];
    if (/^([,;\n&]|and|plus)$/.test(w)) { parts.push({ nums: [], words: [], raw: '' }); continue; }
    if (m[2]) { p.raw += ` ${w.trim()}`; p.nums.push({ n: Number(m[2]), pct: /%|percent/.test(m[3] || ''), qty: Boolean(m[1]) || /x|roll|box/.test(m[3] || ''), tied: Boolean(m[1]), after: Boolean(p.film) }); continue; }
    const s = film(w);
    if (s && p.film) {      // "5 standard 20 2 carbon 35": the 2 is the carbon's, because the standard has its 5 already
      const last = p.nums.at(-1), two = p.nums.filter((x) => x.after).length > 1 && !last.pct && !last.tied, its = two && !p.nums[0].after;
      parts.push(p = { nums: its ? [{ ...p.nums.pop(), after: false }] : [], words: [], raw: its ? String(last.n) : '', next: two && !its });
    }
    if (!CHAT.has(w)) p.raw += ` ${w}`;
    if (s) p.film = s; else if (!CHAT.has(w)) p.words.push(w);
  }
  // "standard 20 2 carbon 35": whose is the 2? Only a carbon with a count behind it too ("carbon 35 1") says that the count comes last here
  for (let i = parts.length - 1; i > 0; i--) if (parts[i].next && (parts[i].nums.length < 2 || parts[i].odd)) parts[i].odd = parts[i - 1].odd = true;
  const got = {}, lost = [], add = (v, n) => { got[v.id] = (got[v.id] || 0) + n; }; let film0 = null;
  for (const p of parts) {
    const s = p.film || (p.words.length ? null : film0); if (s) film0 = s;
    if (!p.raw.trim()) continue;
    const at = (x) => s?.shades.find((v) => v.vlt === x.n), has = (x) => !x.qty && Boolean(at(x)), nums = [...p.nums];
    // "carbon 5 20" is two shades or twenty rolls
    const list = nums.length > 1 && nums.every(has) && new Set(nums.map((x) => x.n)).size === nums.length && new Set(nums.map((x) => x.after)).size === 1 && nums.filter((x) => x.pct).length !== 1;
    if (list && all) { for (const x of nums) add(at(x), all); continue; }
    const vlt = nums.find((x) => x.pct) || nums.find((x) => x.after && has(x)) || nums.findLast(has);
    const rest = nums.filter((x) => x !== vlt), qty = rest.find((x) => x.qty) || rest[0], v = vlt && at(vlt), n = qty ? qty.n : all || 1;
    const bare = p.film && nums.length === 1 && !vlt?.pct && !nums[0].after && !all;      // "5 ceramic" is five rolls, and it doesn't say of what
    if (!v || !n || list || bare || p.odd || rest.length > 1 || qty?.pct || (p.words.length && !qty && !all)) { lost.push(p.raw.trim()); continue; }
    add(v, n);
  }
  return { got, lost };
}

// what is on the shelf that comes closest to a shade that isn't: the next shade of the same film, and the same shade of another
export function closest(store, id) {
  const s = store.series.find((x) => x.shades.some((v) => v.id === id)), me = s?.shades.find((v) => v.id === id); if (!me) return [];
  const near = s.shades.filter((v) => v.left > 0).sort((a, b) => Math.abs(a.vlt - me.vlt) - Math.abs(b.vlt - me.vlt))[0];
  const at = store.series.indexOf(s), other = store.series.map((o, i) => ({ o, i, v: o.shades.find((v) => v.vlt === me.vlt && v.left > 0) })).filter((x) => x.i !== at && x.v).sort((a, b) => Math.abs(a.i - at) - Math.abs(b.i - at))[0];
  return [near && { id: near.id, name: `${s.name} ${near.vlt}%`, left: near.left }, other && { id: other.v.id, name: `${other.o.name} ${other.v.vlt}%`, left: other.v.left }].filter(Boolean);
}

// the shades this browser asked to hear about
export const waitsFor = () => get('sunshield-waits', []);
export const saveWaits = (ids) => put('sunshield-waits', [...new Set(ids)].slice(-40));

export const orderText = (lines) => `Hi, I want to order film:\n${lines.map((l) => `${l.qty} x ${l.name} ${l.vlt}%`).join('\n')}\nMy shop: `;
// phones and Macs open a text from a link. On any other computer nothing happens, so the text buttons are left out there
export const canText = () => /iphone|ipad|ipod|android|mac/i.test(globalThis.navigator?.userAgent || '');
export const smsLink = (tel, text) => `sms:${tel}${/iphone|ipad|mac/i.test(globalThis.navigator?.userAgent || '') ? '&' : '?'}body=${encodeURIComponent(text)}`;

export async function api(path, body, more = {}) {
  let res, data = null;
  try {
    res = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...more });
    data = await res.json().catch(() => null);
  } catch { return { ok: false, status: 0, data: { error: 'No connection. Check your internet and try again.' } }; }
  if (!data || typeof data !== 'object' || !(res.ok || data.error)) return { ok: false, status: 0, data: { error: 'The store did not answer. Try again in a minute.' } };      // status 0: nobody knows if it went through
  return { ok: res.ok, status: res.status, data };
}

// ---- an order this browser started and has not paid, and the ones it has paid
const OPEN = 'sunshield-open', DONE = 'sunshield-orders';
const kept = {};      // storage is off: it lasts as long as the page
const get = (k, none) => { try { return JSON.parse(localStorage.getItem(k)) ?? none; } catch { return kept[k] ?? none; } };
const put = (k, v) => { kept[k] = v; try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage is off */ } };
export const setOpen = (k) => put(OPEN, k);
export const openKey = () => get(OPEN, ''), hasOpen = () => Boolean(openKey());
export const doneOrders = () => get(DONE, []);
export function finished(k, number) {
  if (get(OPEN, '') === k) { put(OPEN, null); saveCart({}); forNow('note', ''); }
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
// Paid in the meantime: it stays, so the next look finds that out and tidies it away as paid.
export async function dropOpen(k) { const r = await api('/api/order/cancel', { k }); if (r.ok && !['paid', 'shipped'].includes(r.data.status)) put(OPEN, null); return r; }
export const waiting = (o, wrong = '') => `<div class="warn" data-waiting><b>Your order ${esc(o.number)} is waiting for payment.</b><p>We hold its ${rolls(o.items.reduce((n, i) => n + i.qty, 0))} for ${o.minutesLeft} more minute${o.minutesLeft === 1 ? '' : 's'}.</p><p class="row"><a class="btn dark" href="${esc(o.payUrl)}">Pay ${dollars(o.total)}</a><button class="btn line" type="button" data-change>Change it</button></p>${wrong ? `<p class="err" role="alert">${esc(wrong)}</p>` : ''}</div>`;

// kept only until this tab closes: the note to Blake, and an order that was sent without an answer
export function forNow(name, value) {
  const key = `sunshield-${name}`; if (value !== undefined) kept[key] = value;
  try {
    if (value === undefined) return sessionStorage.getItem(key) || '';
    if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key);
  } catch { /* storage is off */ }
  return kept[key] || '';
}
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
