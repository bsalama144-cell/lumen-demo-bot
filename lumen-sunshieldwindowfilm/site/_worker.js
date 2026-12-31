// SunShield store: the one function behind the site. It answers /api/* and puts live counts and prices into the pages
// named in _routes.json. Every other address is a plain file. No packages, no monthly fee.
//
// What the Pages project holds (never in this repo):
//   DB              the D1 database (schema.sql)
//   ROOM            a room of the store's own with the same tables (room.js); where it is bound, it is used instead of DB
//   STORE_SECRET    long random text: signs the owner's login and encrypts the Square keys
//   OWNER_PASSWORD  the first password for /owner/ (he changes it there)
//   PRACTICE        "1" on the practice copy: with no Square connected, checkout ends on a page that takes no card
//
// Money is in cents, times are seconds since 1970.

const HOLD_MINUTES = 30, MOST_OPEN = 4, MOST_UNPAID = 10;      // how long rolls are held, and how many orders one visitor may have open and may leave unpaid in a day
const SQUARE_VERSION = '2026-12-16';
const SQUARE = { production: 'https://connect.squareup.com', sandbox: 'https://connect.squareupsandbox.com' };
const LOWER_48 = ('AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK '
  + 'OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' ');
const ALL_STATES = [...LOWER_48, 'AK', 'HI'];
const HOME_STATE = 'SC';
const DEFAULT_STORE = { shipFirst: 0, shipExtra: 0, freeFrom: 0, pickup: false, pickupAt: '', states: LOWER_48, taxBp: 0 };

const now = () => Math.floor(Date.now() / 1000);
const number = (id) => `SS-${1000 + id}`;
const dollars = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------- answers

class Refuse extends Error {
  constructor(status, message, more = {}) { super(message); this.status = status; this.more = more; }
}
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });

// ---------------------------------------------------------------- signing and sealing

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
function same(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let d = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ (y[i % (y.length || 1)] ?? 0);
  return d === 0;
}
async function sealKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`seal:${env.STORE_SECRET}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env), enc.encode(text)))}`;
}
async function unseal(env, sealed) {
  const [iv, body] = sealed.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await sealKey(env), unb64(body)));
}
const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(18))).replace(/\+/g, '-').replace(/\//g, '_');
// One phone or one shop has a whole block of IPv6 addresses to itself, so the block counts as one visitor.
function block(ip, parts = 4) {
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('::'), start = a.split(':'), end = b ? b.split(':') : [];
  return [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end].slice(0, parts).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}
// The first 8 letters stand for the wider block, the 65,000 blocks one line can own, and the last 8 for the visitor's own. Every limit is three times as high for the wider one.
async function whoIs(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local', half = async (parts) => (await hmac(env.STORE_SECRET, `who:${block(ip, parts)}`)).slice(0, 8);
  return await half(3) + await half(4);
}

// ---------------------------------------------------------------- his phone buzzes when an order comes in
// Web Push, which every browser has: the store signs the message (RFC 8292) and locks it for that one phone (RFC 8291), and Apple's or
// Google's own service carries it there. Nothing to pay and no app to install.

const url64 = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unurl64 = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/'));
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const ECDH = { name: 'ECDH', namedCurve: 'P-256' }, ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let at = 0;
  for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength; }
  return out;
}
async function hkdf(salt, from, info, bytes) {
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', from, 'HKDF', false, ['deriveBits']), bytes * 8);
}
// The store's own signing key: it makes the pair the first time, and keeps the private half sealed.
async function pushKeys(env) {
  for (;;) {
    const had = await env.DB.prepare("SELECT value FROM settings WHERE key = 'push'").first('value');
    if (had) { const k = JSON.parse(had); return { pub: k.pub, sign: async () => crypto.subtle.importKey('jwk', JSON.parse(await unseal(env, k.key)), ECDSA, false, ['sign']) }; }
    const pair = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
    const value = JSON.stringify({ pub: url64(await crypto.subtle.exportKey('raw', pair.publicKey)), key: await seal(env, JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey))) });
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('push', ?) ON CONFLICT (key) DO NOTHING").bind(value).run();
  }
}
const passes = new Map();      // the signed pass for each push service, used for half a day (Apple asks not to make one for every message)
async function passFor(env, keys, service) {
  const id = `${keys.pub} ${service}`, had = passes.get(id); if (had?.until > now() + 3600) return had.jwt;
  const until = now() + 43200, part = (o) => url64(enc.encode(JSON.stringify(o)));
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: service, exp: until, sub: env.origin })}`;
  const jwt = `${text}.${url64(await crypto.subtle.sign(ECDSA, await keys.sign(), enc.encode(text)))}`;
  passes.set(id, { jwt, until });
  return jwt;
}
async function lockFor(phone, text) {
  const theirs = unurl64(phone.p256dh), pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']), ours = await crypto.subtle.exportKey('raw', pair.publicKey);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, ECDH, false, []) }, pair.privateKey, 256);
  const from = await hkdf(unurl64(phone.auth), shared, join(enc.encode('WebPush: info\0'), theirs, ours), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, from, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, from, enc.encode('Content-Encoding: nonce\0'), 12);
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))));
}
// Sends one message to these phones. A phone that turned alerts off answers 404 or 410 and comes off the list.
async function buzz(env, phones, message) {
  if (!phones.length) return 0;
  const keys = await pushKeys(env), text = JSON.stringify(message);
  const sent = await Promise.all(phones.map(async (p) => {
    try {
      const service = new URL(p.endpoint).origin, r = await fetch(p.endpoint, {
        method: 'POST', body: await lockFor(p, text), signal: AbortSignal.timeout(8000),
        headers: { Authorization: `vapid t=${await passFor(env, keys, service)}, k=${keys.pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
      });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM phones WHERE endpoint = ?').bind(p.endpoint).run();
      else if (!r.ok) console.log(`alert to ${service}: ${r.status} ${(await r.text()).slice(0, 200)}`);
      return r.ok;
    } catch (e) { console.log(`alert: ${e.message}`); return false; }
  }));
  return sent.filter(Boolean).length;
}
// These run after the answer has gone out, so a slow or broken alert never holds up or loses an order.
const allPhones = async (env) => (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM phones').all()).results;
async function orderAlert(env, id) {
  try {
    const phones = await allPhones(env); if (!phones.length) return;
    const o = await getOrder(env, 'id', id), n = (await getItems(env, id)).reduce((sum, i) => sum + i.qty, 0);
    await buzz(env, phones, { title: `${o.practice ? 'Practice order' : 'New order'}, ${dollars(o.total_cents)}`, body: `${n} roll${n === 1 ? '' : 's'} for ${o.shop}, ${o.method === 'pickup' ? 'pickup' : `${o.city}, ${o.state}`}`, tag: number(o.id) });
  } catch (e) { console.log(`alert for order ${id}: ${e.message}`); }
}

// ---------------------------------------------------------------- what is in the store

async function readStore(env) {
  const [series, shades, settings] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, price_cents FROM series ORDER BY sort, id'),
    env.DB.prepare('SELECT id, series_id, vlt, stock, active FROM shades ORDER BY vlt'),
    env.DB.prepare('SELECT key, value FROM settings'),
  ]);
  const kv = Object.fromEntries(settings.results.map((r) => [r.key, r.value]));
  return {
    series: series.results, shades: shades.results,
    ship: { ...DEFAULT_STORE, ...(kv.store ? JSON.parse(kv.store) : {}) },
    square: kv.square ? JSON.parse(kv.square) : null, squareBad: Boolean(kv.square && kv.square_bad),
    password: kv.password || '',
  };
}
const isPractice = (env, store) => env.PRACTICE === '1' && !store.square;
const canPay = (env, store) => (store.square ? !store.squareBad : env.PRACTICE === '1');

// what every visitor may see
function publicStore(env, store) {
  const { shipFirst, shipExtra, freeFrom, pickup, pickupAt, states, taxBp } = store.ship;
  return {
    practice: isPractice(env, store), canPay: canPay(env, store), holdMinutes: HOLD_MINUTES,
    ship: { shipFirst, shipExtra, freeFrom, pickup, pickupAt, states, taxBp, homeState: HOME_STATE },
    series: store.series.map((s) => ({
      id: s.id, name: s.name, price: s.price_cents,
      shades: store.shades.filter((v) => v.series_id === s.id && v.active).map((v) => ({ id: v.id, vlt: v.vlt, left: v.stock })),
    })),
  };
}

function totals(lines, ship, method, state, resale) {
  const rolls = lines.reduce((n, l) => n + l.qty, 0);
  const subtotal = lines.reduce((n, l) => n + l.qty * l.price, 0);
  const free = method === 'pickup' || (ship.freeFrom > 0 && rolls >= ship.freeFrom);
  const shipping = free ? 0 : ship.shipFirst + ship.shipExtra * (rolls - 1);
  const taxed = ship.taxBp > 0 && !resale && (method === 'pickup' || state === HOME_STATE);
  const tax = taxed ? Math.round((subtotal * ship.taxBp) / 10000) : 0;
  return { rolls, subtotal, shipping, tax, total: subtotal + shipping + tax };
}

// ---------------------------------------------------------------- orders

const getOrder = (env, where, value) => env.DB.prepare(`SELECT * FROM orders WHERE ${where} = ?`).bind(value).first();
const getItems = async (env, id) =>
  (await env.DB.prepare('SELECT shade_id, name, vlt, qty, price_cents FROM order_items WHERE order_id = ? ORDER BY name, vlt').bind(id).all()).results;

// Puts the rolls of an order back on the shelf and closes it, both or neither, and only once.
async function putBack(env, id, from, to) {
  const r = await env.DB.batch([
    env.DB.prepare(`UPDATE shades SET stock = stock + (SELECT qty FROM order_items WHERE order_id = ?1 AND shade_id = shades.id)
      WHERE id IN (SELECT shade_id FROM order_items WHERE order_id = ?1) AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = ?2)`).bind(id, from),
    env.DB.prepare('UPDATE orders SET status = ?3 WHERE id = ?1 AND status = ?2').bind(id, from, to),
  ]);
  return r[1].meta.changes === 1;
}

async function markPaid(env, order, paymentId = '') {
  const t = now();
  const r = await env.DB.prepare("UPDATE orders SET status = 'paid', paid_at = ?2, square_payment_id = ?3 WHERE id = ?1 AND status = 'pending'")
    .bind(order.id, t, paymentId).run();
  if (r.meta.changes === 1) { env.after(orderAlert(env, order.id)); return; }
  // The money came in after the hold ended and the rolls went back: take them again, or flag the order when they are gone.
  const late = await getOrder(env, 'id', order.id);
  if (!late || !['expired', 'canceled'].includes(late.status)) return;
  const take = (short) => env.DB.batch([
    env.DB.prepare(`UPDATE shades SET stock = ${short ? 'MAX(0, stock - (SELECT qty FROM order_items WHERE order_id = ?1 AND shade_id = shades.id))'
      : 'stock - (SELECT qty FROM order_items WHERE order_id = ?1 AND shade_id = shades.id)'}
      WHERE id IN (SELECT shade_id FROM order_items WHERE order_id = ?1)
      AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status IN ('expired', 'canceled'))`).bind(order.id),
    env.DB.prepare(`UPDATE orders SET status = 'paid', paid_at = ?2, square_payment_id = ?3, short = ?4
      WHERE id = ?1 AND status IN ('expired', 'canceled')`).bind(order.id, t, paymentId, short),
  ]);
  try { await take(0); } catch { await take(1); }
  env.after(orderAlert(env, order.id));
}

// ---------------------------------------------------------------- Square

async function squareCall(sq, method, path, body) {
  const res = await fetch(`${SQUARE[sq.env]}${path}`, {
    method, signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${sq.token}`, 'Square-Version': SQUARE_VERSION, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`Square ${res.status}: ${data.errors?.[0]?.detail || data.errors?.[0]?.code || 'no detail'}`);
    e.status = res.status; throw e;
  }
  return data;
}
async function openSquare(env, store) {
  if (!store.square) return null;
  return { ...store.square, token: await unseal(env, store.square.token), signature: await unseal(env, store.square.signature) };
}

async function squareLink(sq, order, items, origin) {
  const usd = (amount) => ({ amount, currency: 'USD' });
  const [first, ...rest] = order.contact.split(' ');
  const body = {
    idempotency_key: order.token,
    order: {
      location_id: sq.location, reference_id: number(order.id),
      line_items: items.map((i) => ({
        name: `${i.name} ${i.vlt}% window film, 60 in x 100 ft, cut 40 in / 20 in`, quantity: String(i.qty), base_price_money: usd(i.price_cents),
      })),
    },
    // No bank transfers: they take days to come in, and Square offers them unless told not to. No coupons: the store wouldn't know of the lower price.
    checkout_options: {
      redirect_url: `${origin}/order/?k=${order.token}`, allow_tipping: false, ask_for_shipping_address: false, enable_coupon: false, enable_loyalty: false,
      accepted_payment_methods: { apple_pay: true, google_pay: true, afterpay_clearpay: false, bank_account: false },
    },
    pre_populated_data: { buyer_email: order.email, buyer_phone_number: order.phone },
    payment_note: `${number(order.id)} ${order.shop}, ${order.method === 'pickup' ? 'pick up' : `ship to ${order.address1} ${order.address2} ${order.city} ${order.state} ${order.zip}`}`.replace(/\s+/g, ' ').slice(0, 480),
  };
  if (order.tax_cents) {
    body.order.taxes = [{ uid: 'sales-tax', name: 'Sales tax', type: 'ADDITIVE', scope: 'ORDER', percentage: String(order.tax_bp / 100) }];
  }
  if (order.shipping_cents) body.checkout_options.shipping_fee = { name: 'Shipping', charge: usd(order.shipping_cents) };
  if (order.method === 'ship') {
    body.pre_populated_data.buyer_address = {
      address_line_1: order.address1, address_line_2: order.address2 || undefined, locality: order.city,
      administrative_district_level_1: order.state, postal_code: order.zip, country: 'US', first_name: first, last_name: rest.join(' ') || undefined,
    };
  }
  // Square checks the phone, the email and the address it gets to fill in. When it turns one down, the shop types them on Square's page instead.
  const send = (more) => squareCall(sq, 'POST', '/v2/online-checkout/payment-links', { ...body, ...more });
  const r = await send().catch((e) => { if (e.status !== 400) throw e; console.log(`${number(order.id)} again without the details: ${e.message}`); return send({ idempotency_key: `${order.token}-2`, pre_populated_data: undefined }); });
  return { id: r.payment_link.id, orderId: r.payment_link.order_id, url: r.payment_link.url, total: r.related_resources?.orders?.[0]?.total_money?.amount };
}

// Asks Square whether an order's money is in. Square opens the order and adds a tender once the buyer has paid.
async function squarePaid(sq, order) {
  const { order: o } = await squareCall(sq, 'GET', `/v2/orders/${encodeURIComponent(order.square_order_id)}`).catch((e) => { if (e.status !== 404) throw e; return {}; });
  const tender = o?.tenders?.[0];
  return tender && (o.net_amount_due_money?.amount ?? 0) <= 0 ? { paid: true, paymentId: tender.payment_id || tender.id || '' } : { paid: false };
}

// Ends an unpaid order: paid after all, it is marked paid; otherwise its card page is closed first, then the rolls go back.
async function closeUnpaid(env, sq, order, to) {
  if (order.square_link_id) {
    if (!sq) throw new Error('Square is not connected, so nobody can say if this was paid');
    const s = await squarePaid(sq, order);
    if (s.paid) { await markPaid(env, order, s.paymentId); return false; }
    try { await squareCall(sq, 'DELETE', `/v2/online-checkout/payment-links/${encodeURIComponent(order.square_link_id)}`); }
    catch (e) { if (e.status !== 404) throw e; }
  }
  return putBack(env, order.id, 'pending', to);
}

// The shop or Blake lets go of an order nobody paid. With a key Square turned down its card page can't be closed, so only the rolls go back: if the shop
// pays on it anyway, Square still says so, and the order comes back as paid.
async function letGo(env, store, order) {
  const sq = order.square_link_id && !store.squareBad ? await openSquare(env, store) : null;
  if (sq) try { return await closeUnpaid(env, sq, order, 'canceled'); } catch (e) { if (e.status !== 401) throw e; await keyDied(env, sq); }
  return putBack(env, order.id, 'pending', 'canceled');
}

// There is no timer on this plan, so holds that ran out are closed whenever somebody looks at the stock.
async function closeOldHolds(env, store) {
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE status = 'pending' AND expires_at < ? ORDER BY expires_at LIMIT 4").bind(now()).all();
  if (!results.length) return false;
  const sq = await openSquare(env, store).catch(() => null);
  let moved = false;
  for (const o of results) {
    try { await closeUnpaid(env, sq, o, 'expired'); moved = true; } catch (e) {
      // Square isn't answering: this hold goes to the back of the line for 5 minutes, and nobody waits for the others
      console.log(`hold ${number(o.id)} stays open: ${e.message}`); if (e.status === 401) await keyDied(env, sq);
      await env.DB.prepare("UPDATE orders SET expires_at = ? WHERE id = ? AND status = 'pending'").bind(now() + 300, o.id).run(); break;
    }
  }
  return moved;
}
// Square turned his key down. Asked once more to be sure, card payment goes off (shops text their order instead) and his phone buzzes, once.
async function keyDied(env, sq) {
  try { await squareCall(sq, 'GET', '/v2/locations'); return; } catch (e) { if (e.status !== 401) return; }
  const r = await env.DB.prepare(`INSERT INTO settings (key, value) SELECT 'square_bad', ?1 FROM settings WHERE key = 'square' AND json_extract(value, '$.webhook') = ?2
    ON CONFLICT (key) DO NOTHING`).bind(String(now()), sq.webhook).run();      // only while it is still the key he has on the store
  if (r.meta.changes === 1) env.after((async () => { await buzz(env, await allPhones(env), { title: 'Shops can\'t pay by card right now', body: 'Square stopped accepting your access token. Open Store desk, Settings, and connect Square again.', tag: 'square' }); })().catch(() => {}));
}
async function freshStore(env) {
  const store = await readStore(env);
  return (await closeOldHolds(env, store)) ? readStore(env) : store;
}

// ---------------------------------------------------------------- checkout

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function readPhone(text) {
  const digits = String(text ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (digits.length !== 10) throw new Refuse(400, 'Type a 10 digit phone number.', { field: 'phone' });
  return `+1${digits}`;
}

function readBuyer(b, ship) {
  const need = (v, field, message) => { if (!v) throw new Refuse(400, message, { field }); return v; };
  const o = {
    shop: need(clean(b.shop, 80), 'shop', 'Type your shop\'s name.'),
    contact: need(clean(b.contact, 60), 'contact', 'Type your name.'),
    email: clean(b.email, 120), resale: clean(b.resale, 40), note: clean(b.note, 240),
    method: b.method === 'pickup' ? 'pickup' : 'ship', address1: '', address2: '', city: '', state: '', zip: '',
  };
  o.phone = readPhone(b.phone);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(o.email)) throw new Refuse(400, 'Type an email address. Square sends your receipt there.', { field: 'email' });
  if (o.method === 'pickup') {
    if (!ship.pickup) throw new Refuse(400, 'Pickup is off right now. Choose shipping.', { field: 'method' });
    return o;
  }
  o.address1 = need(clean(b.address1, 80), 'address1', 'Type the street address.');
  o.address2 = clean(b.address2, 60);
  o.city = need(clean(b.city, 60), 'city', 'Type the city.');
  o.state = clean(b.state, 2).toUpperCase();
  if (!ALL_STATES.includes(o.state)) throw new Refuse(400, 'Choose the state.', { field: 'state' });
  if (!ship.states.includes(o.state)) throw new Refuse(400, `We don't ship to ${o.state} yet. Call or text us about it.`, { field: 'state' });
  o.zip = clean(b.zip, 10);
  if (!/^\d{5}(-\d{4})?$/.test(o.zip)) throw new Refuse(400, 'Type a 5 digit ZIP code.', { field: 'zip' });
  return o;
}

function readLines(items, store) {
  if (!Array.isArray(items) || !items.length || items.length > 60) throw new Refuse(400, 'Your order is empty.');
  const want = new Map();
  for (const i of items) {
    const qty = Number(i?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 500) throw new Refuse(400, 'Check the number of rolls.');
    want.set(String(i.id), (want.get(String(i.id)) || 0) + qty);
  }
  const lines = [], short = [];
  for (const [id, qty] of want) {
    const shade = store.shades.find((v) => v.id === id && v.active);
    const series = shade && store.series.find((s) => s.id === shade.series_id);
    if (!series) { short.push({ id, left: 0 }); continue; }
    if (qty > shade.stock) short.push({ id, left: shade.stock });
    lines.push({ id, qty, name: series.name, vlt: shade.vlt, price: series.price_cents });
  }
  if (short.length) throw new Refuse(409, 'Someone got there first. We changed your order to what is left on the shelf.', { short });
  return lines;
}

async function checkout(request, env) {
  const body = await request.json().catch(() => ({}));
  const store = await freshStore(env);
  const practice = isPractice(env, store);
  if (!canPay(env, store)) throw new Refuse(503, 'Card payment is off right now. Text us your order instead.', { textOrder: true });
  const attempt = clean(body.attempt, 60);
  if (attempt.length < 16) throw new Refuse(400, 'Reload this page and try again.');

  // the same button pressed twice gets the same order back, and so does a phone that lost its signal before the answer came
  const origin = new URL(request.url).origin, back = async (o) => {
    if (o.status !== 'pending') throw new Refuse(409, 'That order is already closed. Reload this page and try again.');
    return json({ url: o.pay_url || await cardPage(env, store, o, origin), k: o.token });
  };
  const again = await getOrder(env, 'attempt', attempt);
  if (again) return back(again);

  const buyer = readBuyer(body.buyer ?? {}, store.ship);
  const lines = readLines(body.items, store);
  const sum = totals(lines, store.ship, buyer.method, buyer.state, buyer.resale);
  // the page said one total and it isn't the total any more: he changed a price, the shipping or the tax
  if (Number.isInteger(body.total) && body.total !== sum.total) throw new Refuse(409, `The price just changed. Your total is ${dollars(sum.total)} now.`, { changed: true, total: sum.total });
  const who = await whoIs(request, env), line = who.slice(0, 8), t = now();
  // Every order takes its rolls off the shelf for half an hour, so nobody gets to do that all day without paying. One that never got its card page held nothing up.
  const unpaid = await env.DB.prepare(`SELECT TOTAL(who = ?1) AS mine, COUNT(*) AS line FROM orders
    WHERE status IN ('expired', 'canceled') AND expires_at > ?3 AND pay_url <> '' AND substr(who, 1, 8) = ?2`).bind(who, line, t - 86400).first();
  if ((unpaid.mine >= MOST_UNPAID || unpaid.line >= MOST_UNPAID * 3) && !practice) throw new Refuse(429, 'You started a lot of orders today without paying for them. Call or text us and we\'ll sort it out.', { textOrder: true });

  const token = randomToken();
  const cols = { token, attempt, practice: practice ? 1 : 0, ...buyer, subtotal_cents: sum.subtotal, shipping_cents: sum.shipping,
    tax_cents: sum.tax, total_cents: sum.total, created_at: t, expires_at: t + HOLD_MINUTES * 60, who };
  const names = Object.keys(cols);
  try {
    // the open orders are counted in the same step that saves this one, so twenty sent at the same moment are still four
    const r = await env.DB.batch([
      env.DB.prepare(`INSERT INTO orders (${names.join(', ')}) SELECT ${names.map(() => '?').join(', ')}
        WHERE (SELECT COUNT(*) FROM orders WHERE status = 'pending' AND who = ?) < ${MOST_OPEN} AND (SELECT COUNT(*) FROM orders WHERE status = 'pending' AND substr(who, 1, 8) = ?) < ${MOST_OPEN * 3}`)
        .bind(...Object.values(cols), who, line),
      ...lines.map((l) => env.DB.prepare(`INSERT INTO order_items (order_id, shade_id, name, vlt, qty, price_cents)
        SELECT id, ?, ?, ?, ?, ? FROM orders WHERE token = ?`).bind(l.id, l.name, l.vlt, l.qty, l.price, token)),
      ...lines.map((l) => env.DB.prepare('UPDATE shades SET stock = stock - ? WHERE id = ? AND EXISTS (SELECT 1 FROM orders WHERE token = ?)').bind(l.qty, l.id, token)),
    ]);
    if (!r.every((x) => x.success)) throw new Error('the order was not saved');
    if (r[0].meta.changes !== 1) throw new Refuse(429, `You have too many unpaid orders open. Finish or cancel one first, or wait ${HOLD_MINUTES} minutes.`);
  } catch (e) {
    if (/UNIQUE constraint failed: orders\.attempt/i.test(e.message)) return back(await getOrder(env, 'attempt', attempt));   // two presses at the very same moment
    if (!/CHECK constraint failed/i.test(e.message)) throw e;
    readLines(body.items, await readStore(env));   // names what is left and refuses
    throw new Refuse(409, 'The count just changed. Try again.');
  }
  return back(await getOrder(env, 'token', token));
}

// Opens the page where this order is paid. Asked twice for the same order, Square gives the same page back.
async function cardPage(env, store, order, origin) {
  let url = `/pay/?k=${order.token}`;
  if (!order.practice) {
    const sq = await openSquare(env, store);
    try {
      const link = await squareLink(sq, { ...order, tax_bp: store.ship.taxBp }, await getItems(env, order.id), origin);
      url = link.url;
      // Square adds up the tax itself: when it rounds a cent the other way, its total is the one the card is charged
      const total = Number.isInteger(link.total) ? link.total : order.total_cents;
      await env.DB.prepare('UPDATE orders SET square_link_id = ?, square_order_id = ?, total_cents = ?, tax_cents = ? WHERE id = ?')
        .bind(link.id, link.orderId, total, order.tax_cents + total - order.total_cents, order.id).run();
    } catch (e) {
      console.log(`no card page for ${number(order.id)}: ${e.message}`);
      const got = (await getOrder(env, 'id', order.id))?.pay_url; if (got) return got;      // the same order, sent again meanwhile, has its page
      await putBack(env, order.id, 'pending', 'canceled'); if (e.status === 401) await keyDied(env, sq);
      throw new Refuse(502, 'The card page did not open. Nothing was charged. Try again, or text us your order.', { textOrder: true });
    }
  }
  await env.DB.prepare('UPDATE orders SET pay_url = ? WHERE id = ?').bind(url, order.id).run();
  return url;
}

// A shop asks to hear when a sold out shade is back. Blake texts them from his own page, and that takes the number off the list.
async function askBack(request, env) {
  const b = await request.json().catch(() => ({})), store = await freshStore(env), v = store.shades.find((x) => x.id === b.shade && x.active);
  if (!v) throw new Refuse(404, 'That shade is gone. Reload the page.');
  if (v.stock > 0) throw new Refuse(409, `It just came back: ${v.stock} in stock.`, { left: v.stock });
  const phone = readPhone(b.phone), who = await whoIs(request, env), t = now();
  // counted in the step that saves it, like the open orders above
  const [, there] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO waits (shade_id, phone, practice, created_at, who) SELECT ?1, ?2, ?3, ?4, ?5
      WHERE (SELECT COUNT(*) FROM waits WHERE who = ?5 AND created_at > ?6) < 10 AND (SELECT COUNT(*) FROM waits WHERE substr(who, 1, 8) = ?7 AND created_at > ?6) < 30
      AND (SELECT COUNT(*) FROM waits) < 3000 ON CONFLICT (shade_id, phone) DO NOTHING`).bind(v.id, phone, isPractice(env, store) ? 1 : 0, t, who, t - 86400, who.slice(0, 8)),
    env.DB.prepare('SELECT 1 AS n FROM waits WHERE shade_id = ? AND phone = ?').bind(v.id, phone),
  ]);
  if (!there.results.length) throw new Refuse(429, 'The list is full right now. Call or text us instead.');
  return json({ ok: true });
}

// what the buyer's own order page shows
async function orderFor(request, env) {
  const k = new URL(request.url).searchParams.get('k') || '';
  let o = k.length >= 20 ? await getOrder(env, 'token', k) : null;
  if (!o) throw new Refuse(404, 'We can\'t find that order. Use the link from your order, or call us.');
  if (o.status === 'pending') {
    const store = await readStore(env);
    if (o.square_order_id && store.square) {
      const sq = await openSquare(env, store);
      const s = await squarePaid(sq, o).catch(() => ({ paid: false }));
      if (s.paid) await markPaid(env, o, s.paymentId);
    }
    await closeOldHolds(env, store);
    o = await getOrder(env, 'token', k);
  }
  const pickupAt = o.method === 'pickup' ? (await readStore(env)).ship.pickupAt : '';
  return json({
    number: number(o.id), status: o.status, practice: Boolean(o.practice), short: Boolean(o.short), method: o.method, shop: o.shop, contact: o.contact,
    pickupAt, to: o.method === 'ship' ? [o.address1, o.address2, `${o.city}, ${o.state} ${o.zip}`].filter(Boolean) : [],
    items: (await getItems(env, o.id)).map((i) => ({ id: i.shade_id, name: i.name, vlt: i.vlt, qty: i.qty, price: i.price_cents })),
    subtotal: o.subtotal_cents, shipping: o.shipping_cents, tax: o.tax_cents, total: o.total_cents,
    payUrl: o.status === 'pending' ? o.pay_url : '', minutesLeft: o.status === 'pending' ? Math.max(1, Math.ceil((o.expires_at - now()) / 60)) : 0,
    paidAt: o.paid_at, shippedAt: o.shipped_at, carrier: o.carrier, tracking: o.tracking,
  });
}

async function buyerCancels(request, env) {
  const { k, attempt } = await request.json().catch(() => ({}));      // attempt: the number a page sent its order under, when the answer with the order's own key got lost
  const o = attempt ? await getOrder(env, 'attempt', clean(attempt, 60)) : await getOrder(env, 'token', String(k || ''));
  if (!o) throw new Refuse(404, 'We can\'t find that order.');
  if (o.status === 'pending') {
    const store = await readStore(env);
    try { if (o.square_link_id && !store.square) throw new Error('Square is not connected'); await letGo(env, store, o); }
    catch (e) { console.log(`cancel ${number(o.id)}: ${e.message}`); throw new Refuse(502, 'We couldn\'t cancel it just now. Try again in a minute, or call us.'); }
  }
  return json({ ok: true, status: (await getOrder(env, 'id', o.id)).status });
}

async function practicePay(request, env) {
  if (!isPractice(env, await readStore(env))) throw new Refuse(404, 'Practice payments are off.');
  const { k } = await request.json().catch(() => ({}));
  const o = await getOrder(env, 'token', String(k || ''));
  if (!o || !o.practice) throw new Refuse(404, 'We can\'t find that order.');
  if (o.status !== 'pending') throw new Refuse(409, 'That order is already closed.');
  if (o.expires_at < now()) { await putBack(env, o.id, 'pending', 'expired'); throw new Refuse(409, 'The hold on these rolls ran out. Start the order again.'); }
  await markPaid(env, o, 'practice');
  return json({ ok: true });
}

async function squareWebhook(request, env) {
  const raw = await request.text();
  const sq = await openSquare(env, await readStore(env));
  if (!sq) throw new Refuse(404, 'Square is not connected.');
  if (!same(await hmac(sq.signature, sq.hook + raw), request.headers.get('x-square-hmacsha256-signature') || '')) throw new Refuse(403, 'Bad signature.');
  const payment = JSON.parse(raw)?.data?.object?.payment;
  if (payment?.status === 'COMPLETED' && payment.order_id) {
    const o = await getOrder(env, 'square_order_id', payment.order_id);
    if (o && (payment.total_money?.amount ?? 0) >= o.total_cents) await markPaid(env, o, payment.id);
  }
  return json({ ok: true });
}

// ---------------------------------------------------------------- the owner's side

const hashPassword = (env, p) => hmac(env.STORE_SECRET, `password:${p}`);
const currentPassword = async (env, store) => store.password || hashPassword(env, env.OWNER_PASSWORD || randomToken());
const SESSION_DAYS = 30;
async function sessionCookie(env, store) {
  const until = now() + SESSION_DAYS * 86400;
  const sig = await hmac(env.STORE_SECRET, `session:${until}:${await currentPassword(env, store)}`);
  return `owner=${until}.${encodeURIComponent(sig)}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
}
async function mustBeOwner(request, env, store) {
  const [until, sig] = (/(?:^|;\s*)owner=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1] || '').split('.');
  const good = until && sig && Number(until) > now()
    && same(sig, encodeURIComponent(await hmac(env.STORE_SECRET, `session:${until}:${await currentPassword(env, store)}`)));
  if (!good) throw new Refuse(401, 'Sign in again.');
}

async function login(request, env) {
  const { password } = await request.json().catch(() => ({}));
  const store = await readStore(env), who = (await whoIs(request, env)).slice(0, 8);      // the wider block
  // the try is written down before the password is looked at, in one step, so a hundred sent at the same moment are still six
  const r = await env.DB.prepare(`INSERT INTO attempts (who, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM attempts WHERE who = ?1 AND at > ?3) < 6
    AND (SELECT COUNT(*) FROM attempts WHERE at > ?3) < 300`).bind(who, now(), now() - 15 * 60).run();
  if (r.meta.changes !== 1) throw new Refuse(429, 'Too many tries. Wait 15 minutes, then try again.');
  if (!same(await hashPassword(env, String(password ?? '')), await currentPassword(env, store))) {
    await env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(now() - 86400).run();
    throw new Refuse(401, 'That password is not right.', { field: 'password' });
  }
  await env.DB.prepare('DELETE FROM attempts WHERE who = ?').bind(who).run();
  return json({ ok: true }, 200, { 'Set-Cookie': await sessionCookie(env, store) });
}

// His page asks every 45 seconds. The mark is a few numbers that change with every order, count and waiting shop, and a turn that goes up with
// everything he saves, so his phone hears what he changed on the computer. The same as last time, and nothing else is read. A page left open all day would otherwise use up the reads the free database gives in a day.
const readMark = async (env) => Object.values(await env.DB.prepare(`SELECT (SELECT COUNT(*) || '.' || TOTAL(id) FROM orders WHERE status = 'paid') AS a,
  (SELECT COUNT(*) || '.' || TOTAL(id) FROM orders WHERE status = 'pending') AS b, (SELECT COUNT(*) || '.' || TOTAL(created_at) FROM waits) AS c,
  (SELECT TOTAL(stock) FROM shades) AS d, (SELECT value FROM settings WHERE key = 'turn') AS e`).first()).join(' ');
async function ownerState(env, seen) {
  const { squareBad } = await freshStore(env), mark = `${await readMark(env)} ${squareBad}`;
  if (seen && seen === mark) return json({ same: true });
  const store = await readStore(env);      // after the mark: a sale between the two shows up the next time his page asks, instead of never
  // two short lists instead of one long one, so the database doesn't go through every order there ever was ("+" keeps it off the status index)
  const [live, past] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM orders WHERE status IN ('paid', 'pending') ORDER BY status = 'pending', id DESC LIMIT 150"),
    env.DB.prepare("SELECT * FROM orders WHERE +status IN ('shipped', 'refunded') ORDER BY id DESC LIMIT 150"),
  ]);
  const orders = [...live.results, ...past.results].slice(0, 150);
  // the order numbers go in as one value: the database takes at most 100 of them in a query
  const items = (await env.DB.prepare('SELECT order_id, shade_id, name, vlt, qty, price_cents FROM order_items WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY name, vlt')
    .bind(JSON.stringify(orders.map((o) => o.id))).all()).results;
  const [waits, sold] = await env.DB.batch([
    env.DB.prepare('SELECT shade_id, phone, created_at FROM waits ORDER BY created_at LIMIT 500'),
    env.DB.prepare(`SELECT i.shade_id, SUM(i.qty) AS n FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status IN ('paid', 'shipped') AND o.paid_at > ? GROUP BY i.shade_id`).bind(now() - 30 * 86400),
  ]);
  return json({
    mark, waits: waits.results.map((w) => ({ shade: w.shade_id, phone: w.phone, at: w.created_at })), sold: Object.fromEntries(sold.results.map((r) => [r.shade_id, r.n])),
    push: (await pushKeys(env)).pub, practice: isPractice(env, store), square: store.square ? { name: store.square.name, env: store.square.env, bad: store.squareBad } : null,
    ship: store.ship, allStates: ALL_STATES, lower48: LOWER_48,
    series: store.series.map((s) => ({ id: s.id, name: s.name, price: s.price_cents,
      shades: store.shades.filter((v) => v.series_id === s.id).map((v) => ({ id: v.id, vlt: v.vlt, left: v.stock, on: Boolean(v.active) })) })),
    orders: orders.map((o) => ({
      id: o.id, number: number(o.id), status: o.status, practice: Boolean(o.practice), short: Boolean(o.short), shop: o.shop, contact: o.contact,
      phone: o.phone, email: o.email, method: o.method, address1: o.address1, address2: o.address2, city: o.city, state: o.state, zip: o.zip,
      resale: o.resale, note: o.note, subtotal: o.subtotal_cents, shipping: o.shipping_cents, tax: o.tax_cents, total: o.total_cents,
      createdAt: o.created_at, paidAt: o.paid_at, shippedAt: o.shipped_at, carrier: o.carrier, tracking: o.tracking, link: `/order/?k=${o.token}`,
      items: items.filter((i) => i.order_id === o.id).map((i) => ({ shade: i.shade_id, name: i.name, vlt: i.vlt, qty: i.qty, price: i.price_cents })),
    })),
  });
}

const whole = (v, min, max, message) => {
  // a box left empty or typed so it can't be read is not a zero: that would switch off the tax, or make shipping free
  const n = v === null || v === '' ? NaN : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Refuse(400, message);
  return n;
};
const saveSetting = (env, key, value) =>
  env.DB.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2').bind(key, value).run();

// Square stops sending payment messages here. Not worth failing over: one that comes in anyway is turned away.
const stopHook = (sq, id) => squareCall(sq, 'DELETE', `/v2/webhooks/subscriptions/${encodeURIComponent(id)}`).catch((e) => console.log(`old payment messages stay on: ${e.message}`));

const owner = {
  // he sets a count: "was" is the number he was looking at, so a sale in between is never written over
  async stock(b, env) {
    const left = whole(b.left, 0, 9999, 'Type a count from 0 to 9999.'), was = whole(b.was, 0, 9999, 'Reload the page.');
    const r = await env.DB.prepare('UPDATE shades SET stock = ? WHERE id = ? AND stock = ?').bind(left, String(b.id), was).run();
    const real = await env.DB.prepare('SELECT stock FROM shades WHERE id = ?').bind(String(b.id)).first('stock');
    if (real === null) throw new Refuse(404, 'That shade is gone. Reload the page.');
    if (r.meta.changes !== 1) throw new Refuse(409, `The count changed while you were typing. It is ${real} now.`, { left: real });
    return { left: real };
  },
  // he has texted a shop that its shade is back, or takes it off the list
  async told(b, env) { await env.DB.prepare('DELETE FROM waits WHERE shade_id = ? AND phone = ?').bind(String(b.shade), String(b.phone)).run(); return {}; },
  async shade(b, env, store) {
    if (b.id) {
      const r = await env.DB.prepare('UPDATE shades SET active = ? WHERE id = ?').bind(b.on ? 1 : 0, String(b.id)).run();
      if (r.meta.changes !== 1) throw new Refuse(404, 'That shade is gone. Reload the page.');
      return {};
    }
    const series = store.series.find((s) => s.id === b.series);
    if (!series) throw new Refuse(400, 'Choose a series.');
    const vlt = whole(b.vlt, 1, 95, 'Type the shade as a number, like 20.'), left = whole(b.left, 0, 9999, 'Type a count from 0 to 9999.');
    if (store.shades.some((v) => v.series_id === series.id && v.vlt === vlt)) throw new Refuse(409, `${series.name} ${vlt}% is already on the list.`);
    await env.DB.prepare('INSERT INTO shades (id, series_id, vlt, stock) VALUES (?, ?, ?, ?)').bind(`${series.id}-${vlt}`, series.id, vlt, left).run();
    return {};
  },
  async price(b, env) {
    const cents = whole(b.cents, 100, 1000000, 'Type a price from $1 to $10,000.');
    const r = await env.DB.prepare('UPDATE series SET price_cents = ? WHERE id = ?').bind(cents, String(b.series)).run();
    if (r.meta.changes !== 1) throw new Refuse(404, 'That series is gone. Reload the page.');
    return {};
  },
  async order(b, env, store) {
    const o = await getOrder(env, 'id', whole(b.id, 1, 1e9, 'Reload the page.'));
    if (!o) throw new Refuse(404, 'That order is gone. Reload the page.');
    if (b.do === 'ship') {
      const r = await env.DB.prepare("UPDATE orders SET status = 'shipped', shipped_at = ?, carrier = ?, tracking = ? WHERE id = ? AND status IN ('paid', 'shipped')")
        .bind(o.shipped_at || now(), clean(b.carrier, 30), clean(b.tracking, 60), o.id).run();
      if (r.meta.changes !== 1) throw new Refuse(409, 'Only a paid order can be marked shipped.');
    } else if (b.do === 'unship') {
      await env.DB.prepare("UPDATE orders SET status = 'paid', shipped_at = NULL, carrier = '', tracking = '' WHERE id = ? AND status = 'shipped'").bind(o.id).run();
    } else if (b.do === 'refunded') {
      // he gives the money back in Square; here the order closes and, if he says so, the rolls go back on the shelf
      const done = ['paid', 'shipped'].includes(o.status) && (b.putBack && !o.short
        ? await putBack(env, o.id, o.status, 'refunded')
        : (await env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE id = ? AND status = ?").bind(o.id, o.status).run()).meta.changes === 1);
      if (!done) throw new Refuse(409, 'Only a paid order can be marked refunded.');
    } else if (b.do === 'unrefund') {
      // he saved a refund on the wrong order: it goes back where it was, and its rolls come off the counts again if he says so
      const steps = [env.DB.prepare("UPDATE orders SET status = CASE WHEN shipped_at IS NULL THEN 'paid' ELSE 'shipped' END WHERE id = ? AND status = 'refunded'").bind(o.id)];
      if (b.take && !o.short) steps.unshift(env.DB.prepare(`UPDATE shades SET stock = stock - (SELECT qty FROM order_items WHERE order_id = ?1 AND shade_id = shades.id)
        WHERE id IN (SELECT shade_id FROM order_items WHERE order_id = ?1) AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = 'refunded')`).bind(o.id));
      let r; try { r = await env.DB.batch(steps); } catch { throw new Refuse(409, 'Not all of these rolls are on the shelf anymore. Take the tick off to bring the order back without them.'); }
      if (r.at(-1).meta.changes !== 1) throw new Refuse(409, 'That order isn\'t refunded. Reload the page.');
    } else if (b.do === 'release') {
      // A shop started to pay and he wants the rolls back before the half hour is up. Its card page is closed first, so it can't be paid after.
      if (o.status === 'pending' && o.square_link_id && !store.square) throw new Refuse(409, 'Connect Square first. This shop\'s card page is still open, and it could be paid.');
      let free; try { free = o.status === 'pending' && await letGo(env, store, o); }
      catch (e) { console.log(`release ${number(o.id)}: ${e.message}`); throw new Refuse(502, 'Square isn\'t answering, so we can\'t tell if this shop just paid. Try again in a minute.'); }
      if (!free) throw new Refuse(409, 'That order isn\'t waiting anymore. It may have just been paid.');
    } else throw new Refuse(400, 'Reload the page.');
    return {};
  },
  async ship(b, env) {
    const s = {
      shipFirst: whole(b.shipFirst, 0, 100000, 'Type the shipping price for one roll.'),
      shipExtra: whole(b.shipExtra, 0, 100000, 'Type the shipping price for each roll after the first.'),
      freeFrom: whole(b.freeFrom, 0, 500, 'Type the number of rolls that ship free, or 0 for never.'),
      pickup: Boolean(b.pickup), pickupAt: clean(b.pickupAt, 120),
      states: ALL_STATES.filter((x) => Array.isArray(b.states) && b.states.includes(x)),
      taxBp: whole(b.taxBp, 0, 1500, 'Type the sales tax as a percent, like 7 or 8.5.'),
    };
    if (!s.states.length && !s.pickup) throw new Refuse(400, 'Choose at least one state to ship to, or turn pickup on.');
    if (s.pickup && !s.pickupAt) throw new Refuse(400, 'Type the pickup address.');
    await saveSetting(env, 'store', JSON.stringify(s));
    return {};
  },
  // This phone wants to hear about new orders. "test" sends it one right away, so he sees that it works.
  async phone(b, env) {
    const endpoint = String(b.sub?.endpoint ?? ''), p256dh = String(b.sub?.keys?.p256dh ?? ''), auth = String(b.sub?.keys?.auth ?? ''), url = URL.canParse(endpoint) ? new URL(endpoint) : null;
    if (url?.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname) || endpoint.length > 1000 || !/^[\w-]{87}=?$/.test(p256dh) || !/^[\w-]{22}(==)?$/.test(auth)) throw new Refuse(400, 'This browser can\'t get alerts from the store.');
    await env.DB.prepare('INSERT INTO phones (endpoint, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (endpoint) DO UPDATE SET p256dh = ?2, auth = ?3').bind(endpoint, p256dh, auth, now()).run();
    if (b.test && !await buzz(env, [{ endpoint, p256dh, auth }], { title: 'Order alerts are on', body: 'This is how a new order shows up on this phone.', tag: 'test' })) throw new Refuse(502, 'The test alert didn\'t go out. Turn it off and on again.');
    return {};
  },
  async phoneoff(b, env) { await env.DB.prepare('DELETE FROM phones WHERE endpoint = ?').bind(String(b.endpoint ?? '')).run(); return {}; },
  async password(b, env, store) {
    if (!same(await hashPassword(env, String(b.old ?? '')), await currentPassword(env, store))) throw new Refuse(401, 'The password you have now is not right.');
    if (String(b.new ?? '').length < 10) throw new Refuse(400, 'Use at least 10 characters.');
    const hash = await hashPassword(env, String(b.new));
    await saveSetting(env, 'password', hash);
    await env.DB.prepare('DELETE FROM phones').run();      // the other phones are signed out, so they stop buzzing too
    return { cookie: await sessionCookie(env, { ...store, password: hash }) };
  },
  // He pastes his Square access token. It is checked, his location is read, Square is told where to report payments,
  // and both keys are stored encrypted.
  async square(b, env, store, request) {
    if (b.off) {
      // A card page left open could still be paid with nobody listening, so each one is closed first. With a dead key that can't be done: those orders
      // wait, and settle themselves once Square is connected again.
      const sq = store.square ? await openSquare(env, store) : null;
      for (const o of (await env.DB.prepare("SELECT * FROM orders WHERE status = 'pending' AND square_link_id <> '' LIMIT 20").all()).results) {
        try { await closeUnpaid(env, sq, o, 'canceled'); }
        catch (e) { if (sq && e.status !== 401) throw new Refuse(502, 'A shop is paying right now and Square isn\'t answering. Try again in a few minutes.'); break; }
      }
      if (sq) await stopHook(sq, sq.webhook);
      await env.DB.prepare("DELETE FROM settings WHERE key IN ('square', 'square_bad')").run();
      return {};
    }
    if (await env.DB.prepare("SELECT 1 AS n FROM orders WHERE practice = 1 AND status NOT IN ('expired', 'canceled') LIMIT 1").first('n')) throw new Refuse(409, 'Clear the practice orders first. The button is further down this page.');
    const token = String(b.token ?? '').trim();
    if (token.length < 20 || /\s/.test(token)) throw new Refuse(400, 'Paste the whole access token from Square.');
    const at = { env: b.sandbox ? 'sandbox' : 'production', token };
    let places;
    try { places = (await squareCall(at, 'GET', '/v2/locations')).locations ?? []; }
    catch (e) { throw new Refuse(400, e.status === 401 ? 'Square did not accept that token. Copy the Production access token again.' : `Square did not answer: ${e.message}`); }
    const place = places.find((l) => l.status === 'ACTIVE' && l.capabilities?.includes('CREDIT_CARD_PROCESSING'));
    if (!place) throw new Refuse(400, 'This Square account can\'t take cards yet. Finish its setup in Square, then come back.');
    const hook = `${new URL(request.url).origin}/api/square`;
    let subscription;
    try {
      ({ subscription } = await squareCall(at, 'POST', '/v2/webhooks/subscriptions', {
        idempotency_key: randomToken(),
        subscription: { name: 'SunShield store', event_types: ['payment.created', 'payment.updated'], notification_url: hook, api_version: SQUARE_VERSION },
      }));
    } catch (e) { throw new Refuse(400, `Square took the token but won't tell the store about payments: ${e.message}`); }
    const was = store.square?.webhook;
    await saveSetting(env, 'square', JSON.stringify({ env: at.env, location: place.id, name: place.business_name || place.name || 'Square', hook,
      webhook: subscription.id, token: await seal(env, token), signature: await seal(env, subscription.signature_key) }));
    const dead = "SELECT id FROM orders WHERE practice = 1 AND status IN ('expired', 'canceled')";      // practice orders nobody finished: his page doesn't list them, so there is no button for them
    await env.DB.batch([env.DB.prepare("DELETE FROM settings WHERE key = 'square_bad'"), env.DB.prepare('DELETE FROM waits WHERE practice = 1'),
      env.DB.prepare(`DELETE FROM order_items WHERE order_id IN (${dead})`), env.DB.prepare(`DELETE FROM orders WHERE id IN (${dead})`)]);
    if (was) await stopHook(at, was);
    return { name: place.business_name || place.name || 'Square' };
  },
  // Before the store opens: practice orders go. The rolls they took do not come back, because by then his real counts can be in: a count that ends
  // up too high sells film he doesn't have.
  async clearpractice(b, env) {
    const r = await env.DB.batch([
      env.DB.prepare('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE practice = 1)'),
      env.DB.prepare('DELETE FROM orders WHERE practice = 1'),
      env.DB.prepare('DELETE FROM waits WHERE practice = 1'),
    ]);
    return { cleared: r[1].meta.changes };
  },
};

async function ownerApi(name, request, env) {
  if (name === 'login') return login(request, env);
  if (name === 'logout') return json({ ok: true }, 200, { 'Set-Cookie': 'owner=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });
  const store = await readStore(env);
  await mustBeOwner(request, env, store);
  const body = await request.json().catch(() => ({}));
  if (name === 'state') return ownerState(env, body.mark);
  if (!Object.hasOwn(owner, name)) throw new Refuse(404, 'Not found.');
  const { cookie, ...out } = await owner[name](body, env, store, request);
  if (!['phone', 'phoneoff'].includes(name)) await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('turn', '1') ON CONFLICT (key) DO UPDATE SET value = CAST(value + 1 AS TEXT)").run();
  return json({ ok: true, ...out }, 200, cookie ? { 'Set-Cookie': cookie } : {});
}

// ---------------------------------------------------------------- pages with live numbers in them

function shipLine(s) {
  if (!s.states.length) return 'Pickup only right now, and pickup is free.';
  if ((!s.shipFirst && !s.shipExtra) || s.freeFrom === 1) return 'Shipping is free.';
  const per = s.shipFirst === s.shipExtra ? `Shipping is ${dollars(s.shipFirst)} a roll` : `Shipping is ${dollars(s.shipFirst)} for the first roll and ${dollars(s.shipExtra)} for each one after`;
  return `${per}${s.freeFrom ? `, and free from ${s.freeFrom} rolls` : ''}.`;
}

// the same table the page draws again when a price changes while it is open
const shipTable = (s) => (s.states.length ? [1, 2, 5, 10] : []).map((qty) => { const c = totals([{ qty, price: 0 }], s, 'ship').shipping; return `<div><dt>${qty} roll${qty === 1 ? '' : 's'}</dt><dd>${c ? dollars(c) : 'Free'}</dd></div>`; }).join('');

function shipStates(s) {
  const left = ALL_STATES.filter((x) => !s.states.includes(x)).join();
  if (!s.states.length) return 'Pickup only right now.';
  if (!left) return 'We ship to all 50 states.';
  if (left === 'AK,HI') return 'We ship to the lower 48 states.';
  return s.states.length === 1 ? `We ship inside ${s.states[0]}.` : `We ship to ${s.states.slice(0, -1).join(', ')} and ${s.states.at(-1)}.`;
}
// what Google reads about one film
function productData(s, origin) {
  const url = `${origin}/${s.id}/`;
  return { '@context': 'https://schema.org', '@type': 'Product', name: `SunShield ${s.name} window film`, brand: { '@type': 'Brand', name: 'SunShield' }, image: `${origin}/assets/${s.id}-1600.webp`, url,
    offers: { '@type': 'Offer', url, price: (s.price / 100).toFixed(2), priceCurrency: 'USD', availability: `https://schema.org/${s.shades.some((v) => v.left > 0) ? 'InStock' : 'OutOfStock'}` } };
}

async function page(request, env) {
  const headers = new Headers(request.headers);
  headers.delete('If-None-Match'); headers.delete('If-Modified-Since');
  const res = await env.ASSETS.fetch(new Request(request, { headers }));
  if (!res.ok || !(res.headers.get('Content-Type') || '').includes('text/html')) return res;
  const out = new Response(res.body, res);
  out.headers.delete('ETag'); out.headers.set('Cache-Control', 'no-cache');
  if (env.PRACTICE === '1') out.headers.set('X-Robots-Tag', 'noindex');
  let store;
  // the built page has no counts in it and says so (data-down), so a page that never gets its numbers doesn't show made up ones
  try {
    store = await readStore(env);
    // a page never waits for Square: rolls whose half hour is up are let go after it is sent
    const closing = closeOldHolds(env, store); if (store.square) env.after(closing.catch(() => {})); else if (await closing) store = await readStore(env);
  } catch (e) { console.log(`page without live numbers: ${e.message}`); return out; }
  const pub = publicStore(env, store), left = new Map(), price = new Map(pub.series.map((s) => [s.id, s.price]));
  for (const s of pub.series) for (const v of s.shades) left.set(v.id, v.left);
  return new HTMLRewriter()
    .on('body', { element(el) { el.removeAttribute('data-down'); } })
    .on('[data-shade]', { element(el) {
      const n = left.get(el.getAttribute('data-shade'));
      if (n === undefined) el.setAttribute('hidden', ''); else el.setAttribute('data-left', String(n));
    } })
    .on('[data-n]', { element(el) { const n = left.get(el.getAttribute('data-n')); if (n !== undefined) el.setInnerContent(String(n)); } })
    .on('[data-price]', { element(el) { const p = price.get(el.getAttribute('data-price')); if (p) el.setInnerContent(dollars(p)); } })
    .on('[data-foot]', { element(el) { const p = price.get(el.getAttribute('data-foot')); if (p) el.setInnerContent(dollars(Math.round(p / 100))); } })
    .on('[data-car]', { element(el) { const p = price.get(el.getAttribute('data-car')); if (p) el.setInnerContent(dollars(Math.round((p * Number(el.getAttribute('data-ft'))) / 100))); } })
    .on('[data-shipline]', { element(el) { el.setInnerContent(shipLine(pub.ship)); } })
    .on('[data-shiptable]', { element(el) { el.setInnerContent(shipTable(pub.ship), { html: true }); } })
    .on('[data-shipstates]', { element(el) { el.setInnerContent(shipStates(pub.ship)); } })
    .on('[data-pickup]', { element(el) { if (pub.ship.pickup) el.removeAttribute('hidden'); else el.remove(); } })
    .on('[data-pickupat]', { element(el) { el.setInnerContent(pub.ship.pickupAt); } })
    .on('[data-practice]', { element(el) { if (pub.practice) el.removeAttribute('hidden'); else el.remove(); } })   // examples never show on the real store
    .on('script[data-product]', { element(el) {
      const s = pub.series.find((x) => x.id === el.getAttribute('data-product'));
      if (s) el.setInnerContent(JSON.stringify(productData(s, new URL(request.url).origin)).replace(/</g, '\\u003c'), { html: true });
    } })
    .on('script#store', { element(el) { el.setInnerContent(JSON.stringify(pub).replace(/</g, '\\u003c'), { html: true }); } })
    .transform(out);
}

// ---------------------------------------------------------------- the front door

const GET = { '/api/stock': async (r, env) => json(publicStore(env, await freshStore(env))), '/api/order': orderFor };
const POST = { '/api/checkout': checkout, '/api/wait': askBack, '/api/order/cancel': buyerCancels, '/api/practice/pay': practicePay, '/api/square': squareWebhook };

// The room answers like D1, so nothing above knows which of the two it asks.
const room = (space) => {
  const at = space.get(space.idFromName('store'), { locationHint: 'enam' }), send = (list) => at.ask(list.map((s) => [s.text, s.values]));
  const statement = (text, values = []) => ({ text, values, bind: (...v) => statement(text, v),
    all: async () => (await send([{ text, values }]))[0],
    run: async () => (await send([{ text, values }]))[0],
    first: async (col) => { const row = (await send([{ text, values }]))[0].results[0] ?? null; return row && col ? row[col] : row; } });
  return { prepare: (text) => statement(text), batch: send };
};

export default {
  async fetch(request, bound, ctx) {
    const url = new URL(request.url), env = { ...bound, DB: bound.ROOM ? room(bound.ROOM) : bound.DB, origin: url.origin, after: (job) => ctx.waitUntil(job) }, path = url.pathname.replace(/\/+$/, '') || '/';
    if (!path.startsWith('/api')) return page(request, env);
    try {
      if (request.method === 'GET' && Object.hasOwn(GET, path)) return await GET[path](request, env);
      if (request.method === 'POST') {
        // a form on somebody else's site can't act for a signed in owner or a buyer
        const from = request.headers.get('Origin');
        if (path !== '/api/square' && from && !(URL.canParse(from) && new URL(from).host === url.host)) throw new Refuse(403, 'Open this from the store\'s own page.');
        if (Object.hasOwn(POST, path)) { const job = POST[path](request, env); env.after(job.then(() => {}, () => {})); return await job; }      // finished even when the phone drops off halfway
        if (path.startsWith('/api/owner/')) return await ownerApi(path.slice(11), request, env);
      }
      throw new Refuse(404, 'Not found.');
    } catch (e) {
      if (e instanceof Refuse) return json({ error: e.message, ...e.more }, e.status);
      console.log(`${request.method} ${path}: ${e.stack || e.message}`);
      return json({ error: path.startsWith('/api/owner/') ? 'That didn\'t go through. Try again in a minute.' : `Something went wrong on our side.${path === '/api/checkout' ? ' Nothing was charged.' : ''} Try again in a minute, or call us.` }, 500);
    }
  },
};
