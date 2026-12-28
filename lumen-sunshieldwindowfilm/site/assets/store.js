// The pages a shop looks at: the menu, the film over the sun, and the order sheet.
import { api, cartLines, doneOrders, dollars, dropOpen, esc, glow, hasOpen, openOrder, orderText, readCart, rolls, saveCart, seriesBlock, smsLink, totals, waiting, wireMenu } from './shared.js?v=cfa277e6';

const TEL = '+18037074058';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
let store = JSON.parse($('#store')?.textContent || 'null'), cart = readCart();
let open = null, asking = hasOpen();      // an order started here that waits for its payment

wireMenu();

// ---- look through it
$('[data-look]')?.addEventListener('change', (e) => {
  $('[data-stage]').style.setProperty('--f', glow(Number(e.target.value)));
  $('[data-reads]').textContent = `${e.target.value}%`;
});

// ---- the order sheet
const sheet = $('[data-films]'), only = sheet?.dataset.films || '';
const shown = () => (only ? store.series.filter((s) => s.id === only) : store.series);
const shade = (id) => store.series.flatMap((s) => s.shades).find((v) => v.id === id);

// Draws the shades again only when the list itself changed (he added or hid one); counts and prices are set in place.
function draw() {
  if (!sheet) return;
  const want = shown().flatMap((s) => s.shades.map((v) => v.id)).join(), have = $$('[data-shade]:not([hidden])', sheet).map((el) => el.dataset.shade).join();
  if (want !== have) {
    for (const s of shown()) {
      const row = $(`[data-series="${CSS.escape(s.id)}"]`, sheet), fresh = document.createRange().createContextualFragment(seriesBlock(s));
      if (row) $('ul', row).replaceWith($('ul', fresh)); else sheet.append(fresh);
    }
  }
  for (const s of store.series) for (const el of $$(`[data-price="${CSS.escape(s.id)}"]`)) el.textContent = dollars(s.price);
  for (const el of $$('[data-shade]', sheet)) paint(el);
}
function paint(el) {
  const v = shade(el.dataset.shade); if (!v) return;
  const qty = cart[v.id] || 0, input = $('input', el);
  el.dataset.left = v.left; $('[data-n]', el).textContent = v.left;
  el.classList.toggle('low', v.left > 0 && v.left <= 3); el.classList.toggle('on', qty > 0); el.classList.toggle('full', qty >= v.left);
  if (document.activeElement !== input || Number(input.value) !== qty) input.value = qty;
}
async function set(id, to) {
  await letGo();
  const v = shade(id); if (!v) return;
  cart = saveCart({ ...cart, [id]: Math.max(0, Math.min(v.left, Math.floor(to(cart[id] || 0)) || 0)) });
  const el = $(`[data-shade="${CSS.escape(id)}"]`); if (el) paint(el);
  tally();
}
sheet?.addEventListener('click', (e) => { const b = e.target.closest('[data-by]'); if (b) set(b.closest('[data-shade]').dataset.shade, (n) => n + Number(b.dataset.by)); });
sheet?.addEventListener('change', (e) => { const i = e.target; if (i.matches('.step input')) set(i.closest('[data-shade]').dataset.shade, () => Number(i.value.replace(/\D/g, ''))); });
sheet?.addEventListener('focusin', (e) => { if (e.target.matches('.step input')) e.target.select(); });
sheet?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.step input')) e.target.blur(); });

// ---- an order waiting for its payment: changing it lets go of it first, so its rolls are back on the shelf to pick from
async function letGo() {
  if (!open) return;
  const { k } = open; open = null; await dropOpen(k); cart = readCart(); await refresh();
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-change]')) letGo(); });

// ---- what the shop has so far: the slip beside the sheet, the header, the phone's bottom bar
const bar = $('[data-bar]'), barStart = bar?.innerHTML, slip = $('[data-slip]'), badge = $('[data-cart]');
function tally() {
  const lines = cartLines(cart, store), t = totals(lines, store.ship), text = smsLink(TEL, orderText(lines));
  $('.counter [data-waiting]')?.remove();
  if (open && sheet) sheet.insertAdjacentHTML('afterbegin', waiting(open));
  if (badge) { badge.hidden = !t.rolls; badge.textContent = t.rolls; }
  const go = store.canPay ? ['/checkout/', 'Check out'] : [text, 'Text us this order'];
  if (slip) {
    const past = doneOrders().slice(0, 4).map((o) => `<a href="/order/?k=${encodeURIComponent(o.k)}">${esc(o.number)}</a>`).join(', ');
    slip.innerHTML = `${!lines.length ? '<p class="none">Nothing yet. Tap + on a shade.</p>'
      : `<ul class="lines">${lines.map((l) => `<li><span><b>${l.qty}</b> x ${esc(l.name)} ${l.vlt}%</span><span>${dollars(l.qty * l.price)}</span></li>`).join('')}</ul>
<dl class="sums"><dt>${rolls(t.rolls)}</dt><dd>${dollars(t.subtotal)}</dd><dt>Shipping</dt><dd>${t.shipping ? dollars(t.shipping) : 'Free'}</dd><dt class="all">Total</dt><dd class="all">${dollars(t.total)}</dd></dl>
${open ? '' : `<a class="btn sun" href="${esc(go[0])}">${go[1]}</a>${store.canPay ? `<small>We hold your rolls for ${store.holdMinutes} minutes while you pay.</small>` : ''}`}`}${past ? `<small>Orders from this device: ${past}</small>` : ''}`;
  }
  if (bar) {
    const [href, word] = open ? [open.payUrl, `Pay ${dollars(open.total)}`] : go;
    bar.classList.toggle('has', t.rolls > 0);
    bar.innerHTML = t.rolls ? `<a class="bar-a" href="/checkout/"><span>${rolls(t.rolls)}<br>${dollars(t.subtotal)}</span></a><a class="bar-b" href="${esc(href)}">${word}</a>` : barStart;
  }
}

// More rolls in the order than on the shelf: somebody else got them. Not while our own unpaid order is what holds them.
function trim() {
  if (open || asking) return;
  const cut = Object.keys(cart).filter((id) => cart[id] > (shade(id)?.left ?? 0));
  if (cut.length) cart = saveCart({ ...cart, ...Object.fromEntries(cut.map((id) => [id, shade(id)?.left ?? 0])) });
}
function show() {
  for (const el of $$('[data-practice]')) el.hidden = !store.practice;
  trim(); draw(); tally();
}
let asked = Date.now();
async function refresh() {
  asked = Date.now();
  if (hasOpen()) { open = await openOrder(); cart = readCart(); }
  asking = false;
  const r = await api('/api/stock'); if (r.ok && r.data.series) store = r.data;
  show();
}
if (store) {
  show();
  if (!store.canPay || asking) refresh();       // a page without today's numbers, or an order still waiting
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - asked > 20000) refresh(); });
  addEventListener('pageshow', (e) => { if (e.persisted) { cart = readCart(); refresh(); } });
}
