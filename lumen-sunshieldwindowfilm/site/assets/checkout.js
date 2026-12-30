// Check out: the shop's details on the left, its order on the right, then the card page.
import { STATES, api, buyerDetails, calm, canText, cartLines, dollars, dropOpen, esc, forNow, hasOpen, openKey, openOrder, orderText, pallet, readCart, readSent, rolls, saveBuyer, saveCart, sendOrder, setOpen, shelfLink, smsLink, totals, waiting, wireMenu } from './shared.js?v=b879ad5b';

const TEL = '+18037074058', PHONE = '(803) 707-4058';
const root = document.querySelector('[data-checkout]'), $ = (s, el = root) => el.querySelector(s);
let store, cart = {}, busy = false, message = '', stuck = '', agreed = null;      // agreed: the total the store named when a price had changed
const mine = () => { const c = readCart(); return Object.keys(c).length ? c : readSent(new URLSearchParams(location.search).get('o')); };

const field = (name, label, { type = 'text', auto = '', mode = '', hint = '', max = 80, value = '', need = true } = {}) => `<div class="f" data-f="${name}"><label for="${name}">${label}${need ? '' : ' <i>(optional)</i>'}</label>${hint ? `<p class="hint" id="${name}-hint">${hint}</p>` : ''}
<input id="${name}" name="${name}" type="${type}"${auto ? ` autocomplete="${auto}"` : ''}${mode ? ` inputmode="${mode}"` : ''} maxlength="${max}" value="${esc(value)}"${need ? ' required' : ''} aria-describedby="${name}-hint ${name}-err"><p class="err" id="${name}-err" hidden></p></div>`;

function draw(open) {
  const lines = cartLines(cart, store), b = buyerDetails(), ship = store.ship, both = ship.pickup && ship.states.length;
  document.querySelector('[data-practice]').hidden = !store.practice;
  if (!lines.length && !open) {
    root.innerHTML = `<h1>Check out</h1><p class="lead">${message || 'Your order is empty.'}</p><p class="row"><a class="btn sun" href="/#order">See what’s in stock</a></p>`;
    return;
  }
  if (open) {
    root.innerHTML = `<h1>Check out</h1>${waiting(open, stuck)}`;
    $('[data-change]').addEventListener('click', async (e) => { e.target.disabled = true; const r = await dropOpen(openKey() || open.k); stuck = r.ok ? '' : r.data.error; start(); });
    return;
  }
  root.innerHTML = `<h1>Check out</h1>${message ? `<p class="warn" role="alert">${message}</p>` : ''}
<div class="counter"><form novalidate>
<fieldset><legend>Your shop</legend>${field('shop', 'Shop name', { auto: 'organization', value: b.shop })}${field('contact', 'Your name', { auto: 'name', max: 60, value: b.contact })}
<div class="two">${field('phone', 'Phone', { type: 'tel', auto: 'tel', mode: 'tel', max: 20, value: b.phone })}${field('email', store.canPay ? 'Email for the receipt' : 'Email', { type: 'email', auto: 'email', mode: 'email', max: 120, value: b.email })}</div></fieldset>
<fieldset><legend>${ship.states.length ? 'Where it goes' : 'Pickup'}</legend>
${both ? `<div class="pick" role="radiogroup" aria-label="Ship or pick up"><label><input type="radio" name="method" value="ship"${b.method === 'pickup' ? '' : ' checked'}><span>Ship it</span></label><label><input type="radio" name="method" value="pickup"${b.method === 'pickup' ? ' checked' : ''}><span>I’ll pick it up</span></label></div>` : ''}
<div data-address>${field('address1', 'Street address', { auto: 'address-line1', value: b.address1 })}${field('address2', 'Suite or unit', { auto: 'address-line2', max: 60, value: b.address2, need: false })}
<div class="three">${field('city', 'City', { auto: 'address-level2', max: 60, value: b.city })}
<div class="f" data-f="state"><label for="state">State</label><select id="state" name="state" autocomplete="address-level1" aria-describedby="state-err"><option value="">Choose</option>${STATES.filter(([c]) => ship.states.includes(c)).map(([c, n]) => `<option value="${c}"${b.state === c ? ' selected' : ''}>${n}</option>`).join('')}</select><p class="err" id="state-err" hidden></p></div>
${field('zip', 'ZIP code', { auto: 'postal-code', mode: 'numeric', max: 10, value: b.zip })}</div></div>
<p data-pickup hidden>Pick up at <b>${esc(ship.pickupAt)}</b>. We’ll call or text you when it’s ready.</p></fieldset>
<fieldset><legend>Anything else</legend>${field('resale', 'Resale or tax ID number', { max: 40, value: b.resale, need: false })}${field('note', 'Note for us', { max: 240, value: forNow('note'), need: false })}</fieldset>
<p class="err top-err" role="alert" hidden></p>
<button class="btn sun pay" type="submit"></button>
<small>${store.practice ? 'Practice copy: the next page takes no card.' : store.canPay ? 'You pay on Square’s page. We never see your card number.' : canText() ? `Card payment isn’t on yet. This opens a text to ${PHONE} with your order in it.` : `Card payment isn’t on yet. This writes your order out, to text to ${PHONE}.`}</small>
</form>
<aside class="slip show" aria-label="Your order"><h2>Your order</h2><div data-sum></div></aside></div>`;
  const form = $('form');
  form.addEventListener('submit', send);
  $('[data-sum]').addEventListener('click', (e) => { const b = e.target.closest('[data-send]'); if (b) sendOrder(cart, b); });
  form.addEventListener('change', () => { agreed = null; calm(sum); });
  form.addEventListener('input', (e) => { const f = e.target.closest('[data-f]'); if (f) wrong(f.dataset.f, ''); if (e.target.name === 'note') forNow('note', e.target.value); else if (e.target.name) saveBuyer({ ...buyerDetails(), [e.target.name]: e.target.value }); });      // kept as it is typed, for a look back at the shelf
  sum();
}
const method = () => (store.ship.states.length ? $('[name=method]:checked')?.value || 'ship' : 'pickup');
function sum() {
  const lines = cartLines(cart, store), m = method(), t = totals(lines, store.ship, m, $('#state')?.value, $('#resale')?.value.trim());
  $('[data-address]').hidden = m === 'pickup'; $('[data-pickup]').hidden = m !== 'pickup';
  $('[data-sum]').innerHTML = `${pallet(lines)}<ul class="lines">${lines.map((l) => `<li><span><b>${l.qty}</b> x ${esc(l.name)} ${l.vlt}%</span><span>${dollars(l.qty * l.price)}</span></li>`).join('')}</ul>
<dl class="sums"><dt>${rolls(t.rolls)}</dt><dd>${dollars(t.subtotal)}</dd><dt>${m === 'pickup' ? 'Pickup' : 'Shipping'}</dt><dd>${t.shipping ? dollars(t.shipping) : 'Free'}</dd>${t.tax ? `<dt>Sales tax</dt><dd>${dollars(t.tax)}</dd>` : ''}<dt class="all">Total</dt><dd class="all">${dollars(t.total)}</dd></dl><p class="edit"><a href="${esc(shelfLink(cart))}">Change the order</a><button class="send" type="button" data-send>Send this order to someone</button></p>`;
  if (!busy) $('.pay').textContent = store.canPay ? `Pay ${dollars(t.total)}` : canText() ? 'Text us this order' : 'Write out my order';
}
function wrong(name, text) {
  const f = $(`[data-f="${CSS.escape(name)}"]`); if (!f) return false;
  const err = $('.err', f), input = $('input,select', f);
  err.textContent = text; err.hidden = !text; f.classList.toggle('bad', Boolean(text)); input.setAttribute('aria-invalid', String(Boolean(text)));
  return input;
}
const CHECKS = {
  shop: (v) => !v && 'Type your shop’s name.', contact: (v) => !v && 'Type your name.',
  phone: (v) => v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10 && 'Type a 10 digit phone number.',
  email: (v) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && 'Type an email address.',
  address1: (v) => !v && 'Type the street address.', city: (v) => !v && 'Type the city.', state: (v) => !v && 'Choose the state.',
  zip: (v) => !/^\d{5}(-\d{4})?$/.test(v) && 'Type a 5 digit ZIP code.',
};
const byText = (text) => (canText() ? `<a href="${esc(smsLink(TEL, text))}">Text us this order</a>` : `Text this to <a href="tel:${TEL}">${PHONE}</a> from your phone, or call and read it out.<span class="words">${esc(text)}</span>`);
async function send(e) {
  e.preventDefault(); if (busy) return;
  const buyer = { ...Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, String(v).trim()])), method: method() };
  let first = null;
  for (const [name, check] of Object.entries(CHECKS)) {
    const skip = buyer.method === 'pickup' && ['address1', 'city', 'state', 'zip'].includes(name), input = wrong(name, (!skip && check(buyer[name] || '')) || '');
    if (input && !first && input.getAttribute('aria-invalid') === 'true') first = input;
  }
  if (first) { first.focus(); return; }
  const lines = cartLines(cart, store), top = $('.top-err'), button = $('.pay');
  const { note, ...keep } = buyer; saveBuyer(keep);
  const text = `${orderText(lines)}${buyer.shop}\n${buyer.contact}, ${buyer.phone}\n${buyer.method === 'pickup' ? 'Pickup' : `Ship to ${[buyer.address1, buyer.address2, buyer.city, buyer.state, buyer.zip].filter(Boolean).join(', ')}`}${note ? `\n${note}` : ''}`;
  if (!store.canPay) { if (canText()) location.href = smsLink(TEL, text); else { top.innerHTML = byText(text); top.hidden = false; } return; }
  busy = true; button.disabled = true; button.textContent = 'One moment'; top.hidden = true;
  // Sent once and never answered (no signal), the same order goes out under the same number, also after a reload: the store answers with the one it has.
  const what = { items: lines.map((l) => ({ id: l.id, qty: l.qty })), buyer }, same = JSON.stringify(what);
  let sent = {}; try { sent = JSON.parse(forNow('sent') || '{}'); } catch { /* not ours */ }
  if (sent.attempt && sent.same !== same) {      // sent before with something else in it: the store may be holding those rolls for it, so it lets go of them first
    const was = await api('/api/order/cancel', { attempt: sent.attempt });
    if (!was.ok && was.status !== 404) { busy = false; button.disabled = false; sum(); top.textContent = was.data.error; top.hidden = false; return; }
  }
  const attempt = sent.same === same ? sent.attempt : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');      // randomUUID is missing on a page opened without the s in https
  forNow('sent', JSON.stringify({ same, attempt }));
  const r = await api('/api/checkout', { attempt, ...what, total: agreed ?? totals(lines, store.ship, buyer.method, buyer.state, buyer.resale).total });
  if (r.status) forNow('sent', '');
  if (r.ok) { setOpen(r.data.k); location.href = r.data.url; return; }
  busy = false; button.disabled = false; sum();
  if (r.data.short || r.data.changed) {
    for (const s of r.data.short || []) cart = { ...cart, [s.id]: s.left };
    cart = saveCart(cart); message = esc(r.data.error); agreed = r.data.total ?? null;
    const fresh = await api('/api/stock'); if (fresh.ok) store = fresh.data;
    draw(); message = ''; scrollTo(0, 0); return;
  }
  const input = r.data.field && wrong(r.data.field, r.data.error); if (input) { input.focus(); return; }
  top.innerHTML = `${esc(r.data.error)}${r.data.textOrder ? ` ${byText(text)}` : ''}`; top.hidden = false;
}

async function start() {
  const [open, r] = await Promise.all([openOrder(), api('/api/stock')]);
  if (!r.ok || (!open && hasOpen())) {      // without an answer about the order that is waiting, its own rolls would look sold
    root.innerHTML = `<h1>Check out</h1><p class="lead">${esc(r.data.error || 'The store did not answer. Try again in a minute.')}</p><p class="row"><button class="btn dark" type="button">Try again</button></p><p>Or call or text us at <a href="tel:${TEL}">${PHONE}</a>.</p>`;
    $('button').addEventListener('click', (e) => { e.target.disabled = true; start(); }); return;
  }
  store = r.data; cart = mine();
  if (!open) {
    const left = (id) => store.series.flatMap((s) => s.shades).find((v) => v.id === id)?.left ?? 0, cut = Object.keys(cart).filter((id) => cart[id] > left(id));
    if (cut.length && !forNow('sent')) {      // sent and never answered: those may be its own rolls, and pressing Pay again finds that order
      for (const id of cut) cart = { ...cart, [id]: left(id) };
      cart = saveCart(cart); message = 'Some rolls sold while you were away. We changed your order to what is left on the shelf.';
    }
  }
  draw(open);
}
wireMenu(); start();
addEventListener('pageshow', (e) => { if (e.persisted) { busy = false; start(); } });
