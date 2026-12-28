// One order, for the shop that placed it. The link is the key: whoever has it can see the order.
import { api, dollars, dropOpen, esc, finished, pallet, rolls, saveCart, trackLink, wireMenu } from './shared.js?v=5b4f0218';

const TEL = '+18037074058', PHONE = '(803) 707-4058';
const root = document.querySelector('[data-order]'), k = new URLSearchParams(location.search).get('k') || '';
const day = (t) => new Date(t * 1000).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
let tries = 0;

const HEAD = {
  pending: (o) => ['Waiting for your payment', `We hold your rolls for ${o.minutesLeft} more minute${o.minutesLeft === 1 ? '' : 's'}.`],
  paid: (o) => ['We have your order', o.method === 'pickup' ? 'It’s paid. We’ll call or text you when it’s ready to pick up.' : 'It’s paid. We’ll pack it next, and the tracking number shows up on this page.'],
  shipped: (o) => [o.method === 'pickup' ? 'Ready to pick up' : 'Your film is on its way', o.shippedAt ? `${o.method === 'pickup' ? 'Ready since' : 'Shipped'} ${day(o.shippedAt)}.` : ''],
  expired: () => ['This order ran out of time', 'It wasn’t paid within 30 minutes, so its rolls went back on the shelf. Nothing was charged.'],
  canceled: () => ['This order was canceled', 'Its rolls went back on the shelf.'],
  refunded: () => ['This order was refunded', 'The money goes back to the card you paid with.'],
};

function draw(o) {
  document.querySelector('[data-practice]').hidden = !o.practice;
  const [title, line] = HEAD[o.status](o), track = trackLink(o.carrier, o.tracking);
  document.title = `${title} | SunShield Window Film`;
  root.innerHTML = `<h1>${title}</h1><p class="lead">${esc(line)}</p>
${o.short ? '<p class="warn">Your payment came in after another shop bought the last of these rolls. We’ll call you to sort it out.</p>' : ''}
${o.status === 'shipped' && (o.carrier || o.tracking) ? `<p class="track"><span>${esc(o.carrier)}</span> <b>${esc(o.tracking)}</b>${track ? ` <a class="btn dark" href="${esc(track)}" target="_blank" rel="noopener">Track it</a>` : ''}</p>` : ''}
${o.status === 'pending' ? `<p class="row"><a class="btn sun" href="${esc(o.payUrl)}">Pay ${dollars(o.total)}</a><button class="btn line" type="button" data-drop>Cancel the order</button></p>` : ''}
<div class="paper"><div class="paper-top"><b>${esc(o.number)}</b><span>${esc(o.shop)}</span></div>
${pallet(o.items)}
<ul class="lines">${o.items.map((i) => `<li><span><b>${i.qty}</b> x ${esc(i.name)} ${i.vlt}%</span><span>${dollars(i.qty * i.price)}</span></li>`).join('')}</ul>
<dl class="sums"><dt>${rolls(o.items.reduce((n, i) => n + i.qty, 0))}</dt><dd>${dollars(o.subtotal)}</dd><dt>${o.method === 'pickup' ? 'Pickup' : 'Shipping'}</dt><dd>${o.shipping ? dollars(o.shipping) : 'Free'}</dd>${o.tax ? `<dt>Sales tax</dt><dd>${dollars(o.tax)}</dd>` : ''}<dt class="all">Total</dt><dd class="all">${dollars(o.total)}</dd></dl>
${o.to.length ? `<p class="to"><b>Ship to</b><br>${esc(o.contact)}<br>${o.to.map(esc).join('<br>')}</p>` : ''}</div>
<p class="row"><button class="btn line" type="button" data-again>Order the same again</button></p>
${['paid', 'shipped'].includes(o.status) ? '<p>Save this page or its link. It’s the only place your tracking number shows up.</p>' : ''}
<p>Questions? Call or text <a href="tel:${TEL}">${PHONE}</a> and tell us ${esc(o.number)}.</p>`;
  root.querySelector('[data-again]').addEventListener('click', () => { saveCart(Object.fromEntries(o.items.map((i) => [i.id, i.qty]))); location.href = '/#order'; });
  root.querySelector('[data-drop]')?.addEventListener('click', async (e) => { e.target.disabled = true; await dropOpen(k); load(); });
}
async function load() {
  const r = await api(`/api/order?k=${encodeURIComponent(k)}`);
  if (!r.ok) { root.innerHTML = `<h1>We can’t find that order</h1><p class="lead">Use the link from your order, or call or text us at <a href="tel:${TEL}">${PHONE}</a>.</p>`; return; }
  if (['paid', 'shipped'].includes(r.data.status)) finished(k, r.data.number);
  draw(r.data);
  // back from the card page: the payment can take a few seconds to reach us
  if (r.data.status === 'pending' && tries++ < 20) setTimeout(() => { if (!document.hidden) load(); }, tries < 6 ? 2500 : 15000);
}
wireMenu(); load();
addEventListener('pageshow', (e) => { if (e.persisted) load(); });
