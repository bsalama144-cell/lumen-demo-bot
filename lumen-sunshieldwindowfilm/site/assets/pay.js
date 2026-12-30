// The practice copy's stand-in for Square's card page. It has no card fields on purpose and only works while practice is on.
import { api, dollars, dropOpen, esc, rolls, wireMenu } from './shared.js?v=b879ad5b';

wireMenu();
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });      // a page Safari kept: it may be paid by now
const root = document.querySelector('[data-pay]'), k = new URLSearchParams(location.search).get('k') || '', order = `/order/?k=${encodeURIComponent(k)}`;
const r = await api(`/api/order?k=${encodeURIComponent(k)}`), o = r.data;
document.querySelector('[data-practice]').hidden = !o.practice;
if (r.status === 404) root.innerHTML = `<h1>We can’t find that order</h1><p class="row"><a class="btn sun" href="/#order">See what’s in stock</a></p>`;
else if (!r.ok) root.innerHTML = `<h1>This page didn’t load</h1><p class="lead">${esc(o.error)}</p><p class="row"><a class="btn sun" href="${esc(location.href)}">Try again</a></p>`;
else if (o.status !== 'pending' || !o.practice) location.replace(order);
else {
  root.innerHTML = `<h1>Practice payment</h1><p class="lead">On the real store this is Square’s card page, with ${dollars(o.total)} on it for ${rolls(o.items.reduce((n, i) => n + i.qty, 0))}. This one takes no card.</p>
<p class="row"><button class="btn sun" type="button" data-yes>Pretend to pay ${dollars(o.total)}</button><button class="btn line" type="button" data-no>Go back without paying</button></p>
<p class="err" role="alert" hidden></p><p class="note">Order ${esc(o.number)}. The rolls are held for ${o.minutesLeft} more minute${o.minutesLeft === 1 ? '' : 's'}.</p>`;
  const err = root.querySelector('.err'), say = (t) => { err.textContent = t; err.hidden = false; };
  root.querySelector('[data-yes]').addEventListener('click', async (e) => {
    e.target.disabled = true; const p = await api('/api/practice/pay', { k });
    if (p.ok) location.href = order; else { say(p.data.error); e.target.disabled = false; }
  });
  root.querySelector('[data-no]').addEventListener('click', async (e) => { e.target.disabled = true; await dropOpen(k); location.href = '/checkout/'; });
}
