// One order, for the shop that placed it. The link is the key: whoever has it can see the order.
import { api, dollars, dropOpen, esc, finished, land, pallet, rolls, sendLink, tell, trackLink, wireMenu } from './shared.js?v=7c96f78a';

const TEL = '+18037074058', PHONE = '(803) 707-4058';
const root = document.querySelector('[data-order]'), k = new URLSearchParams(location.search).get('k') || '';
const day = (t) => new Date(t * 1000).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

const HEAD = {
  pending: (o) => ['Waiting for your payment', `We hold your rolls for ${o.minutesLeft} more minute${o.minutesLeft === 1 ? '' : 's'}.`],
  paid: (o) => ['We have your order', o.short ? 'It’s paid. We’ll call you about the rolls that sold out.' : o.method === 'pickup' ? 'It’s paid. We’ll call or text you when it’s ready to pick up.' : 'It’s paid. We’ll pack it next, and the tracking number shows up on this page.'],
  shipped: (o) => [o.method === 'pickup' ? 'Ready to pick up' : 'Your film is on its way', o.shippedAt ? `${o.method === 'pickup' ? 'Ready since' : 'Shipped'} ${day(o.shippedAt)}.` : ''],
  expired: () => ['This order ran out of time', 'It wasn’t paid within 30 minutes, so its rolls went back on the shelf. Nothing was charged.'],
  canceled: () => ['This order was canceled', 'Its rolls went back on the shelf.'],
  refunded: () => ['This order was refunded', 'The money goes back to the card you paid with.'],
};
const SAVE = { ship: 'Save this page or its link. Your tracking number shows up here.', pickup: 'Save this page or its link. It says when your rolls are ready.' };

let o = null, tries = 0, timer = 0, asked = 0;
function draw() {
  document.querySelector('[data-practice]').hidden = !o.practice;
  const [title, line] = HEAD[o.status](o), track = trackLink(o.carrier, o.tracking), on = root.contains(document.activeElement) ? document.activeElement.dataset.on : '';
  document.title = `${title} | SunShield Window Film`;
  root.innerHTML = `<h1>${title}</h1><p class="lead">${esc(line)}</p>
${o.short ? '<p class="warn">Your payment came in after another shop bought the last of these rolls. We’ll call you to sort it out.</p>' : ''}
${o.status === 'shipped' && (o.carrier || o.tracking) ? `<p class="track"><span>${esc(o.carrier)}</span> <b>${esc(o.tracking)}</b>${track ? ` <a class="btn dark" data-on="track" href="${esc(track)}" target="_blank" rel="noopener">Track it</a>` : ''}</p>` : ''}
${o.status === 'pending' ? `<p class="row"><a class="btn sun" data-on="pay" href="${esc(o.payUrl)}">Pay ${dollars(o.total)}</a><button class="btn line" type="button" data-on="drop">Cancel the order</button></p><p class="err" role="alert" hidden></p>` : ''}
<div class="paper"><div class="paper-top"><b>${esc(o.number)}</b><span>${esc(o.shop)}</span></div>
${pallet(o.items)}
<ul class="lines">${o.items.map((i) => `<li><span><b>${i.qty}</b> x ${esc(i.name)} ${i.vlt}%</span><span>${dollars(i.qty * i.price)}</span></li>`).join('')}</ul>
<dl class="sums"><dt>${rolls(o.items.reduce((n, i) => n + i.qty, 0))}</dt><dd>${dollars(o.subtotal)}</dd><dt>${o.method === 'pickup' ? 'Pickup' : 'Shipping'}</dt><dd>${o.shipping ? dollars(o.shipping) : 'Free'}</dd>${o.tax ? `<dt>Sales tax</dt><dd>${dollars(o.tax)}</dd>` : ''}<dt class="all">Total</dt><dd class="all">${dollars(o.total)}</dd></dl>
${o.to.length ? `<p class="to"><b>Ship to</b><br>${esc(o.contact)}<br>${o.to.map(esc).join('<br>')}</p>` : ''}${o.pickupAt ? `<p class="to"><b>Pick up at</b><br>${esc(o.pickupAt)}</p>` : ''}</div>
<p class="row"><button class="btn line" type="button" data-on="again">Order the same again</button></p>
${o.status === 'paid' ? `<p>${SAVE[o.method]}</p>` : ''}
<p>Questions? Call or text <a href="tel:${TEL}">${PHONE}</a> and tell us ${esc(o.number)}.</p>`;
  const back = on && root.querySelector(`[data-on="${on}"]`); if (back) back.focus({ preventScroll: true }); else if (on) land(root.querySelector('h1'));
}
root.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-on]'); if (!b || b.disabled) return;
  if (b.dataset.on === 'again') location.href = sendLink(Object.fromEntries(o.items.map((i) => [i.id, i.qty])), o.number);
  if (b.dataset.on === 'retry') { b.disabled = true; await load(); b.disabled = false; }
  if (b.dataset.on === 'drop') {
    b.disabled = true; const r = await dropOpen(k); if (r.ok) { await load(); land(root.querySelector('h1')); return; }
    b.disabled = false; const err = root.querySelector('.err'); err.textContent = r.data.error; err.hidden = false;
  }
});

// Asks again by itself while there is something to wait for: the payment can take a few seconds to reach us after the card page.
const later = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (!document.hidden) load(); }, ms); };
async function load() {
  clearTimeout(timer); asked = Date.now();
  const r = await api(`/api/order?k=${encodeURIComponent(k)}`);
  if (r.status === 404) { root.innerHTML = `<h1>We can’t find that order</h1><p class="lead">Use the link from your order, or call or text us at <a href="tel:${TEL}">${PHONE}</a>.</p>`; return; }
  if (!r.ok) {      // no signal: what is on the page stays there
    if (!o && !root.querySelector('[data-on=retry]')) root.innerHTML = `<h1>We can’t open your order right now</h1><p class="lead">${esc(r.data.error)}</p><p class="row"><button class="btn dark" type="button" data-on="retry">Try again</button></p><p>Or call or text us at <a href="tel:${TEL}">${PHONE}</a>.</p>`;
    later(8000); return;
  }
  const was = o; o = r.data;
  if (['paid', 'shipped'].includes(o.status)) finished(k, o.number);
  if (JSON.stringify(was) !== JSON.stringify(o)) draw();
  if (was && was.status !== o.status) tell(HEAD[o.status](o).join('. '));
  if (o.status === 'pending') { tries++; later(tries < 7 ? 2500 : tries < 20 ? 15000 : 60000); }
}
wireMenu(); load();
// back from another app, or from the card page
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - asked > 2000) { tries = 0; load(); } });
addEventListener('pageshow', (e) => { if (e.persisted) { tries = 0; load(); } });
