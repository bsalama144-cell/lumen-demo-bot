/* ==========================================================================
   HUNCHOS HALAL SPOT - APPLICATION
   Renders the full site from window.HUNCHOS (data.js) and wires every
   interaction: theme, nav, menu explorer, order flow, lightbox, forms.
   ========================================================================== */
(function () {
  'use strict';

  var D = window.HUNCHOS;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Resolve embedded brand images (data URIs live in data.js to keep index.html lean).
  $$('img[data-img="logo"]').forEach(function (i) { i.src = D.brand.logo; });
  $$('img[data-img="header"]').forEach(function (i) { i.src = D.brand.header; });
  $$('img[data-img="hero"]').forEach(function (i) { i.src = D.brand.hero; });

  // Kitchen video loops: stop downloads on reduced motion or data saver; posters and stills remain.
  if (REDUCED || (navigator.connection && navigator.connection.saveData)) {
    $$('video').forEach(function (v) { v.removeAttribute('autoplay'); v.pause(); v.remove(); });
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------ *
   * 2. TOASTS
   * ------------------------------------------------------------------ */
  var toastStack = $('#toast-stack');
  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML =
      '<svg class="w-4 h-4 shrink-0" style="color:var(--hu-orange)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>' +
      '<span>' + esc(msg) + '</span>';
    toastStack.appendChild(el);
    setTimeout(function () {
      el.classList.add('is-out');
      setTimeout(function () { el.remove(); }, 280);
    }, 2600);
  }

  /* ------------------------------------------------------------------ *
   * 3. LIVE OPEN / CLOSED STATUS
   * ------------------------------------------------------------------ */
  function locStatus(loc, now) {
    var parts = loc.hours.open.split(':').map(Number);
    var openM = parts[0] * 60 + parts[1];
    var cp = loc.hours.close.split(':').map(Number);
    var closeM = cp[0] * 60 + cp[1];
    var m = now.getHours() * 60 + now.getMinutes();
    if (closeM <= openM) closeM += 1440; // crosses midnight
    var mm = m < openM ? m + 1440 : m;
    var open = mm >= openM && mm < closeM;
    var mins = open ? closeM - mm : (openM - mm + 1440) % 1440;
    return { open: open, mins: mins };
  }
  function fmtMins(mins) {
    var h = Math.floor(mins / 60), m = mins % 60;
    if (h && m) return h + 'h ' + m + 'm';
    if (h) return h + 'h';
    return m + 'm';
  }
  function renderStatus() {
    var now = new Date();
    var lines = D.locations.map(function (l) {
      var s = locStatus(l, now);
      return { loc: l, st: s };
    });
    var anyOpen = lines.some(function (x) { return x.st.open; });

    // Hero chip
    var heroChip = $('#hero-status');
    var txt = anyOpen
      ? 'Open now · closes ' + (lines.find(function (x) { return x.st.open; }).loc.hours.close === '02:30' ? '2:30 AM' : '1:00 AM')
      : 'Opens 10:00 AM';
    heroChip.className = 'chip chip-on-ink ' + (anyOpen ? 'chip-live' : 'chip-closed');
    $('[data-status-text]', heroChip).textContent = txt;

    // Late Shift band chip
    $$('[data-status-text-late]').forEach(function (el) { el.textContent = txt; });

    // Repeating status lines (order bar, CTA)
    var line = lines.map(function (x) {
      return x.loc.name + ' ' + (x.st.open
        ? 'open · closes in ' + fmtMins(x.st.mins)
        : 'closed · opens in ' + fmtMins(x.st.mins));
    }).join('  ·  ');
    $$('[data-status-line]').forEach(function (el) { el.textContent = line; });

    // Location cards
    $$('[data-loc-status]').forEach(function (el) {
      var id = el.getAttribute('data-loc-status');
      var found = lines.find(function (x) { return x.loc.id === id; });
      if (!found) return;
      el.className = 'chip ' + (found.st.open ? 'chip-live' : 'chip-closed');
      el.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-current"></span>' +
        (found.st.open ? 'Open · closes in ' + fmtMins(found.st.mins) : 'Closed · opens in ' + fmtMins(found.st.mins));
    });
  }
  renderStatus();
  setInterval(renderStatus, 60000);

  /* ------------------------------------------------------------------ *
   * 4. NAV - stuck state, scrollspy, drawer
   * ------------------------------------------------------------------ */
  var nav = $('#nav');
  function onScrollNav() { nav.classList.toggle('is-stuck', window.scrollY > 8); }
  window.addEventListener('scroll', onScrollNav, { passive: true });
  onScrollNav();

  var spySections = ['signature', 'menu', 'sauces', 'locations', 'buy', 'feed'];
  var spy = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      $$('[data-nav]').forEach(function (a) {
        a.classList.toggle('is-active', a.getAttribute('href') === '#' + en.target.id);
      });
    });
  }, { rootMargin: '-40% 0px -55% 0px' });
  spySections.forEach(function (id) {
    var el = document.getElementById(id);
    if (el) spy.observe(el);
  });

  var drawer = $('#drawer');
  var burger = $('#burger');
  function setDrawer(open) {
    drawer.classList.toggle('is-open', open);
    burger.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('no-scroll', open);
  }
  burger.addEventListener('click', function () { setDrawer(!drawer.classList.contains('is-open')); });
  $('#drawer-close').addEventListener('click', function () { setDrawer(false); });
  $$('[data-drawer-link]').forEach(function (a) {
    a.addEventListener('click', function () { setDrawer(false); });
  });

  /* ------------------------------------------------------------------ *
   * 5. MARQUEE
   * ------------------------------------------------------------------ */
  var marqueeItems = [
    '100% Certified Halal', 'Smashed Fresh', 'Fried to Order', 'House Sauces',
    'Astoria · Queens', 'Uniondale · Long Island', 'Open Til 2:30 AM', 'Order Direct & Skip the Fees'
  ];
  var star = '<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" style="opacity:.55"><path d="M12 2l3 6.6 7.2.8-5.4 4.8 1.6 7-6.4-3.7-6.4 3.7 1.6-7L2 9.4l7.2-.8z"/></svg>';
  var trackHTML = marqueeItems.map(function (t) {
    return '<span class="marquee__item">' + esc(t) + ' ' + star + '</span>';
  }).join('');
  $('#marquee-a').innerHTML = trackHTML;
  $('#marquee-b').innerHTML = trackHTML;
  $('#marquee-b').setAttribute('aria-hidden', 'true');

  /* ------------------------------------------------------------------ *
   * 6. SIGNATURE GRID
   * ------------------------------------------------------------------ */
  var sigGrid = $('#signature-grid');
  sigGrid.innerHTML = D.signature.map(function (it, i) {
    return '' +
      '<article class="sig-card reveal" style="transition-delay:' + (i % 4) * 60 + 'ms">' +
        '<img src="' + esc(it.datauri || it.local) + '" alt="' + esc(it.name) + '" width="700" height="875" loading="lazy" data-fade>' +
        '<div class="sig-scrim" aria-hidden="true"></div>' +
        '<span class="chip chip-brand sig-tag">' + esc(it.tag) + '</span>' +
        '<div class="sig-meta">' +
          '<h3 class="display sig-name">' + esc(it.name) + '</h3>' +
          '<div class="flex items-center justify-between gap-2 mt-2">' +
            '<span class="price sig-price">' + esc(it.price) + '</span>' +
            '<button class="btn btn-primary btn-sm" data-order-open="delivery" data-order-item="' + esc(it.name) + '">Order</button>' +
          '</div>' +
        '</div>' +
      '</article>';
  }).join('');

  /* ------------------------------------------------------------------ *
   * 7. DEALS
   * ------------------------------------------------------------------ */
  $('#deals-grid').innerHTML = D.deals.map(function (d, i) {
    return '' +
      '<div class="rounded-2xl p-5 relative overflow-hidden reveal" style="background:rgba(255,247,236,.05);border:1px solid rgba(255,247,236,.12);transition-delay:' + i * 60 + 'ms">' +
        '<span class="chip !bg-[var(--hu-orange)] !border-[var(--hu-orange)] !text-[#14100A] mb-3">' + esc(d.code) + '</span>' +
        '<p class="display text-[1.6rem] leading-none">' + esc(d.title) + '</p>' +
        '<p class="text-[.8125rem] font-bold mt-1">' + esc(d.sub) + '</p>' +
        '<p class="text-[.75rem] mt-2.5" style="color:rgba(255,247,236,.7)">' + esc(d.fine) + '</p>' +
      '</div>';
  }).join('');

  /* ------------------------------------------------------------------ *
   * 8. MENU EXPLORER
   * ------------------------------------------------------------------ */
  var catbar = $('#catbar');
  var menuGrid = $('#menu-grid');
  var menuCount = $('#menu-count');
  var menuEmpty = $('#menu-empty');
  var searchInput = $('#menu-search');
  var activeCat = D.menu[0].category; // land on the headline category, not all 148 items
  var query = '';

  var CATS = ['All'].concat(D.menu.map(function (c) { return c.category; }));

  function itemCard(it, cat) {
    var img = it.local
      ? '<div class="media ratio-32 media-zoom rounded-t-[14px]"><img src="' + esc(it.datauri || it.local) + '" alt="' + esc(it.name) + '" width="700" height="467" loading="lazy" data-fade></div>'
      : '';
    var badge = it.badge
      ? '<span class="chip chip-brand !text-[.625rem] !py-1 !px-2">' + esc(it.badge) + '</span>'
      : '';
    var rating = it.rating
      ? '<span class="text-[.6875rem] font-bold" style="color:var(--hu-green)">' + it.rating.pct + '% liked (' + it.rating.count + ')</span>'
      : '';
    return '' +
      '<article class="card card-hover overflow-hidden" data-item-card>' +
        img +
        '<div class="p-4">' +
          '<div class="flex items-start justify-between gap-3">' +
            '<h3 class="font-extrabold text-[.9375rem] leading-snug">' + esc(it.name) + '</h3>' +
            '<span class="price txt-brand shrink-0">' + esc(it.price || '') + '</span>' +
          '</div>' +
          (it.desc ? '<p class="text-[.78125rem] mt-1.5 clamp-2" style="color:var(--fg-muted)">' + esc(it.desc) + '</p>' : '') +
          '<div class="flex items-center justify-between gap-2 mt-3.5">' +
            '<div class="flex items-center gap-2">' + badge + rating + '</div>' +
            '<button class="btn btn-outline btn-sm" data-order-open="delivery" data-order-item="' + esc(it.name) + '">Order</button>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function renderCats() {
    catbar.innerHTML = CATS.map(function (c) {
      return '<button class="cat-btn' + (c === activeCat ? ' is-active' : '') + '" role="tab" aria-selected="' + (c === activeCat) + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
  }

  function renderMenu() {
    var q = query.trim().toLowerCase();
    var html = '';
    var total = 0;
    D.menu.forEach(function (c) {
      // a search always sweeps the whole menu, not just the active tab
      if (!q && activeCat !== 'All' && c.category !== activeCat) return;
      var items = c.items.filter(function (it) {
        if (!q) return true;
        return (it.name + ' ' + (it.desc || '') + ' ' + c.category).toLowerCase().indexOf(q) !== -1;
      });
      if (!items.length) return;
      total += items.length;
      // the header row only earns its place when several categories share the grid
      if (q || activeCat === 'All') {
        html += '<div class="col-span-full mt-6 first:mt-0" id="cat-' + esc(c.category.replace(/[^a-z0-9]+/gi, '-').toLowerCase()) + '">' +
          '<h3 class="display text-[1.35rem] mb-1">' + esc(c.category) + '</h3>' +
          '<p class="eyebrow mb-4">' + items.length + ' item' + (items.length === 1 ? '' : 's') + '</p>' +
        '</div>';
      }
      html += items.map(function (it) { return itemCard(it, c.category); }).join('');
    });
    menuGrid.innerHTML = html;
    menuEmpty.classList.toggle('hidden', total > 0);
    menuCount.textContent = total
      ? total + ' item' + (total === 1 ? '' : 's') + (q ? ' matching "' + query + '"' : (activeCat !== 'All' ? ' in ' + activeCat : ' across the menu'))
      : '';
    bindImageFade(menuGrid);
  }

  catbar.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-cat]');
    if (!btn) return;
    activeCat = btn.getAttribute('data-cat');
    // A category pick replaces any active search; the two filters don't stack.
    if (query) { query = ''; searchInput.value = ''; }
    renderCats();
    renderMenu();
    var active = $('.cat-btn.is-active', catbar);
    if (active) active.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
  });

  var searchTimer = null;
  searchInput.addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      query = searchInput.value;
      renderMenu();
    }, 140);
  });
  $('#menu-reset').addEventListener('click', function () {
    searchInput.value = '';
    query = '';
    activeCat = 'All';
    renderCats();
    renderMenu();
    searchInput.focus();
  });

  renderCats();
  renderMenu();

  /* ------------------------------------------------------------------ *
   * 9. THE STANDARD
   * ------------------------------------------------------------------ */
  $('#standard-list').innerHTML = D.standard.map(function (s, i) {
    return '' +
      '<div class="py-6 first:pt-0 reveal" style="transition-delay:' + i * 70 + 'ms">' +
        '<div class="flex items-baseline gap-4">' +
          '<span class="display text-[2.2rem] leading-none txt-outline shrink-0">' + esc(s.n) + '</span>' +
          '<div>' +
            '<h3 class="display text-[1.35rem] leading-tight mb-2">' + esc(s.t) + '</h3>' +
            '<p class="text-[.875rem] text-pretty" style="color:var(--fg-muted)">' + esc(s.d) + '</p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }).join('');

  /* ------------------------------------------------------------------ *
   * 10. SAUCES
   * ------------------------------------------------------------------ */
  function heatDots(n) {
    var out = '';
    for (var i = 0; i < 3; i++) {
      out += '<span class="w-1.5 h-1.5 rounded-full" style="background:' + (i < n ? 'var(--hu-ember)' : 'rgba(255,247,236,.18)') + '"></span>';
    }
    return '<span class="flex gap-1 items-center" title="Heat level ' + n + ' of 3">' + out + '</span>';
  }
  $('#sauce-grid').innerHTML = D.sauces.map(function (s, i) {
    return '' +
      '<div class="rounded-2xl p-5 flex flex-col gap-3 reveal" style="background:rgba(255,247,236,.05);border:1px solid rgba(255,247,236,.12);transition-delay:' + i * 55 + 'ms">' +
        '<div class="w-11 h-11 rounded-full shrink-0" style="background:' + s.hex + ';box-shadow:0 6px 18px ' + s.hex + '66, inset 0 -4px 8px rgba(0,0,0,.22)"></div>' +
        '<div>' +
          '<h3 class="font-extrabold text-[.9375rem]">' + esc(s.name) + '</h3>' +
          '<p class="text-[.75rem] mt-1.5" style="color:rgba(255,247,236,.72)">' + esc(s.desc) + '</p>' +
        '</div>' +
        '<div class="mt-auto flex items-center justify-between">' +
          heatDots(s.heat) +
          '<span class="text-[.6875rem] font-bold" style="color:rgba(255,247,236,.66)">12 oz · $9.99</span>' +
        '</div>' +
      '</div>';
  }).join('');

  /* ------------------------------------------------------------------ *
   * 11. LOCATIONS
   * ------------------------------------------------------------------ */
  function platformIcon(key) {
    var icons = {
      toast: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="6" width="16" height="13" rx="2.5"/><path d="M8 6V4.5A2.5 2.5 0 0 1 10.5 2h3A2.5 2.5 0 0 1 16 4.5V6M8 11h8M8 15h5"/></svg>',
      orderonline: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
      grubhub: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
      seamless: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12c2.5-4.5 5.5-4.5 8 0s5.5 4.5 8 0"/><path d="M4 18c2.5-4.5 5.5-4.5 8 0s5.5 4.5 8 0"/></svg>',
      ubereats: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4v7a4 4 0 0 0 8 0V4"/><path d="M9 4v16"/><path d="M17 4c-1.7 0-3 1.6-3 4s1.3 4 3 4 3-1.6 3-4-1.3-4-3-4zM17 12v8"/></svg>',
      phone: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 10a16 16 0 0 0 6 6l1.3-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.6 2z"/></svg>',
      storefront: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v10h16V10"/><path d="M2 10l2-6h16l2 6"/><path d="M2 10h20"/><path d="M9 21v-6h6v6"/></svg>'
    };
    return icons[key] || icons.grubhub;
  }

  $('#loc-grid').innerHTML = D.locations.map(function (l, i) {
    var plats = l.platforms.map(function (p) {
      return '' +
        '<a href="' + esc(p.url) + '" target="_blank" rel="noopener" class="opt !py-3">' +
          '<span class="shrink-0" style="color:var(--accent)">' + platformIcon(p.key) + '</span>' +
          '<span class="min-w-0">' +
            '<span class="block text-[.875rem] font-extrabold truncate">' + esc(p.name) + (p.best ? ' <span class="chip chip-brand !text-[.5625rem] !py-0.5 !px-1.5 ml-1 align-middle">Best Value</span>' : '') + '</span>' +
            '<span class="block text-[.71875rem] truncate" style="color:var(--fg-muted)">' + esc(p.sub) + '</span>' +
          '</span>' +
          '<svg class="w-4 h-4 ml-auto shrink-0" style="color:var(--fg-faint)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>' +
        '</a>';
    }).join('');
    return '' +
      '<article class="card overflow-hidden reveal" style="transition-delay:' + i * 80 + 'ms">' +
        '<div class="media ratio-169">' +
          '<iframe title="Map: Hunchos Halal Spot ' + esc(l.name) + '" src="https://www.google.com/maps?q=' + encodeURIComponent(l.mapEmbedQ) + '&output=embed" width="100%" height="100%" style="border:0;position:absolute;inset:0" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>' +
        '</div>' +
        '<div class="p-5 md:p-6">' +
          '<div class="flex flex-wrap items-center gap-2 mb-3">' +
            '<h3 class="display text-[1.5rem] leading-none">' + esc(l.name) + '</h3>' +
            (l.flagship ? '<span class="chip chip-brand">Flagship</span>' : '') +
            '<span class="chip" data-loc-status="' + esc(l.id) + '">…</span>' +
          '</div>' +
          '<div class="flex flex-col gap-1.5 text-[.8125rem] mb-4" style="color:var(--fg-muted)">' +
            '<p class="flex items-center gap-2"><svg class="w-4 h-4 shrink-0" style="color:var(--accent)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-5.1-7-11a7 7 0 1 1 14 0c0 5.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>' + esc(l.address) + ', ' + esc(l.city) + '</p>' +
            '<p class="flex items-center gap-2"><svg class="w-4 h-4 shrink-0" style="color:var(--accent)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>' + esc(l.hours.label) + ' · ' + esc(l.hours.note) + '</p>' +
            '<p class="flex items-center gap-2"><svg class="w-4 h-4 shrink-0" style="color:var(--accent)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 10a16 16 0 0 0 6 6l1.3-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.6 2z"/></svg><a href="tel:' + esc(l.tel) + '" class="hover:underline font-bold" style="color:var(--fg)">' + esc(l.phone) + '</a></p>' +
            '<p class="flex items-center gap-2"><svg class="w-4 h-4 shrink-0" style="color:var(--accent)" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l3 6.6 7.2.8-5.4 4.8 1.6 7-6.4-3.7-6.4 3.7 1.6-7L2 9.4l7.2-.8z"/></svg><span class="font-bold" style="color:var(--fg)">' + l.rating + '</span> · ' + l.reviews + ' ratings on ' + esc(l.ratingSrc) + '</p>' +
          '</div>' +
          '<p class="eyebrow mb-2.5">Order from this kitchen</p>' +
          '<div class="flex flex-col gap-2">' + plats + '</div>' +
          '<a href="' + esc(l.maps) + '" target="_blank" rel="noopener" class="btn btn-ghost btn-sm mt-3 !px-0">Get directions →</a>' +
        '</div>' +
      '</article>';
  }).join('');
  renderStatus();

  /* ------------------------------------------------------------------ *
   * 12. WHERE TO BUY
   * ------------------------------------------------------------------ */
  var buyChannels = [
    { name: 'Order Direct · Astoria', sub: 'Toast · lowest fees, supports the shop most', url: D.locations[0].platforms[0].url, icon: 'toast', tag: 'Best Value', modes: 'Pickup + Delivery' },
    { name: 'Order Direct · Uniondale', sub: 'order.online · lowest fees, supports the shop most', url: D.locations[1].platforms[0].url, icon: 'orderonline', tag: 'Best Value', modes: 'Pickup + Delivery' },
    { name: 'Grubhub', sub: 'Both locations · live deals up to $10 off', url: D.locations[0].platforms[1].url, icon: 'grubhub', modes: 'Pickup + Delivery' },
    { name: 'Seamless', sub: 'Astoria · contact-free delivery', url: D.locations[0].platforms[2].url, icon: 'seamless', modes: 'Pickup + Delivery' },
    { name: 'Uber Eats', sub: 'Both locations · live order tracking', url: D.locations[0].platforms[3].url, icon: 'ubereats', modes: 'Pickup + Delivery' },
    { name: 'Call & Order', sub: 'Astoria (718) 210-0402 · Uniondale (516) 699-3009', url: 'tel:+17182100402', icon: 'phone', modes: 'Pickup', internal: true },
    { name: 'Walk In', sub: '24-06 34th Ave, Astoria · 959 Nassau Rd, Uniondale', url: '#locations', icon: 'storefront', modes: 'Counter service', internal: true }
  ];
  $('#buy-grid').innerHTML = buyChannels.map(function (c, i) {
    return '' +
      '<a href="' + esc(c.url) + '"' + (c.internal ? '' : ' target="_blank" rel="noopener"') + ' class="card card-hover p-5 flex flex-col gap-3 reveal" style="transition-delay:' + i * 50 + 'ms">' +
        '<div class="flex items-center justify-between">' +
          '<span class="w-11 h-11 rounded-full grid place-items-center" style="background:color-mix(in srgb, var(--hu-orange) 14%, transparent);color:var(--accent)">' + platformIcon(c.icon) + '</span>' +
          (c.tag ? '<span class="chip chip-brand">' + esc(c.tag) + '</span>' : '') +
        '</div>' +
        '<div>' +
          '<h3 class="font-extrabold text-[.9375rem]">' + esc(c.name) + '</h3>' +
          '<p class="text-[.75rem] mt-1" style="color:var(--fg-muted)">' + esc(c.sub) + '</p>' +
        '</div>' +
        '<div class="mt-auto flex items-center justify-between">' +
          '<span class="chip">' + esc(c.modes) + '</span>' +
          '<svg class="w-4 h-4" style="color:var(--fg-faint)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>' +
        '</div>' +
      '</a>';
  }).join('');

  /* ------------------------------------------------------------------ *
   * 13. PRESS
   * ------------------------------------------------------------------ */
  $('#press-row').innerHTML = D.press.map(function (p, i) {
    return '' +
      '<a href="' + esc(p.url) + '" target="_blank" rel="noopener" class="card card-hover p-5 min-w-[260px] max-w-[300px] snap-start shrink-0 reveal" style="transition-delay:' + i * 50 + 'ms">' +
        '<svg class="w-6 h-6 mb-3" style="color:var(--accent)" viewBox="0 0 24 24" fill="currentColor"><path d="M10 8v6a4 4 0 0 1-4 4H5v-2h1a2 2 0 0 0 2-2H4V8h6zm10 0v6a4 4 0 0 1-4 4h-1v-2h1a2 2 0 0 0 2-2h-4V8h6z"/></svg>' +
        '<p class="text-[.875rem] font-bold leading-snug clamp-3">&ldquo;' + esc(p.quote) + '&rdquo;</p>' +
        '<p class="eyebrow mt-3">' + esc(p.src) + '</p>' +
      '</a>';
  }).join('');

  /* ------------------------------------------------------------------ *
   * 14. FEED / GALLERY + LIGHTBOX
   * ------------------------------------------------------------------ */
  var feedGrid = $('#feed-grid');
  // curate: the 12 highest-view posts, so the wall leads with the strongest clips
  var FEED = D.gallery.slice().sort(function (a, b) { return (b.views || b.likes || 0) - (a.views || a.likes || 0); }).slice(0, 12);
  feedGrid.innerHTML = FEED.map(function (g, i) {
    return '' +
      '<button class="media ratio-1 media-zoom rounded-xl overflow-hidden card reveal" data-lb-open="' + i + '" style="transition-delay:' + (i % 4) * 45 + 'ms" aria-label="View photo: ' + esc(g.cap) + '">' +
        '<img src="' + esc(g.datauri || g.file) + '" alt="' + esc(g.cap) + '" width="900" height="900" loading="lazy" data-fade>' +
        '<span class="absolute bottom-2 right-2 chip !bg-black/55 !border-transparent !text-white backdrop-blur-sm">' +
          (g.views ? '<svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>' + fmtCount(g.views) : '<svg class="w-3 h-3" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.7-9A5.4 5.4 0 0 1 12 6.2 5.4 5.4 0 0 1 21.7 12c-2.2 4.4-9.7 9-9.7 9z"/></svg>' + fmtCount(g.likes || 0)) +
        '</span>' +
      '</button>';
  }).join('');

  function fmtCount(n) {
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  var lightbox = $('#lightbox');
  var lbImg = $('#lb-img'), lbCap = $('#lb-cap'), lbLink = $('#lb-link'), lbIndex = $('#lb-index');
  var lbPos = 0, lbLastFocus = null;

  function lbShow(i) {
    lbPos = (i + FEED.length) % FEED.length;
    var g = FEED[lbPos];
    lbImg.src = g.datauri || g.file;
    lbImg.alt = g.cap;
    lbCap.textContent = g.cap;
    lbLink.href = g.link || D.brand.ig;
    lbIndex.textContent = (lbPos + 1) + ' / ' + FEED.length;
  }
  function lbOpen(i) {
    lbLastFocus = document.activeElement;
    lbShow(i);
    lightbox.hidden = false;
    requestAnimationFrame(function () { lightbox.classList.add('is-open'); });
    document.body.classList.add('no-scroll');
  }
  function lbClose() {
    lightbox.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    setTimeout(function () {
      lightbox.hidden = true;
      if (lbLastFocus) lbLastFocus.focus();
    }, 260);
  }
  feedGrid.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-lb-open]');
    if (btn) lbOpen(parseInt(btn.getAttribute('data-lb-open'), 10));
  });
  $$('[data-lb-close]').forEach(function (b) { b.addEventListener('click', lbClose); });
  $$('[data-lb-prev]').forEach(function (b) { b.addEventListener('click', function () { lbShow(lbPos - 1); }); });
  $$('[data-lb-next]').forEach(function (b) { b.addEventListener('click', function () { lbShow(lbPos + 1); }); });
  lightbox.addEventListener('click', function (e) { if (e.target === lightbox) lbClose(); });

  /* ------------------------------------------------------------------ *
   * 15. FAQ
   * ------------------------------------------------------------------ */
  $('#faq-list').innerHTML = D.faq.map(function (f, i) {
    return '' +
      '<div class="acc-item card mb-2.5 overflow-hidden reveal" style="transition-delay:' + i * 40 + 'ms">' +
        '<button class="w-full flex items-center justify-between gap-4 p-5 text-left" data-acc aria-expanded="false">' +
          '<span class="font-extrabold text-[.9375rem]">' + esc(f.q) + '</span>' +
          '<svg class="acc-icon w-5 h-5 shrink-0" style="color:var(--accent)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' +
        '</button>' +
        '<div class="acc-panel"><div><p class="px-5 pb-5 text-[.875rem] text-pretty" style="color:var(--fg-muted)">' + esc(f.a) + '</p></div></div>' +
      '</div>';
  }).join('');
  $('#faq-list').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-acc]');
    if (!btn) return;
    var item = btn.closest('.acc-item');
    var open = item.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(open));
  });


  /* ------------------------------------------------------------------ *
   * 17. ORDER FLOW MODAL
   * ------------------------------------------------------------------ */
  var modal = $('#order-modal');
  var orderBody = $('#order-body');
  var orderTitle = $('#order-title');
  var orderSub = $('#order-sub');
  var orderBack = $('#order-back');
  var orderState = { step: 1, mode: null, loc: null, item: null, note: null, prefer: null };
  var modalLastFocus = null;

  function setStepDots() {
    $$('[data-step-dot]').forEach(function (d) {
      d.classList.toggle('is-done', parseInt(d.getAttribute('data-step-dot'), 10) <= orderState.step);
    });
  }

  function stepMode() {
    orderTitle.textContent = orderState.item ? 'Order: ' + orderState.item : 'Start Your Order';
    orderSub.textContent = 'How do you want it?';
    orderBack.hidden = true;
    orderBody.innerHTML = '' +
      (orderState.item ? '<div class="rounded-xl p-3.5 mb-4 flex items-center gap-3" style="background:color-mix(in srgb, var(--hu-orange) 10%, transparent);border:1px solid color-mix(in srgb, var(--hu-orange) 35%, transparent)">' +
        '<svg class="w-5 h-5 shrink-0" style="color:var(--accent)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>' +
        '<div class="min-w-0"><p class="text-[.8125rem] font-extrabold truncate">' + esc(orderState.item) + '</p><p class="text-[.6875rem]" style="color:var(--fg-muted)">Find it on the menu at checkout</p></div>' +
      '</div>' : '') +
      '<div class="flex flex-col gap-2.5">' +
        '<button class="opt" data-mode="delivery">' +
          '<span class="w-11 h-11 rounded-full grid place-items-center shrink-0" style="background:color-mix(in srgb, var(--hu-orange) 14%, transparent);color:var(--accent)">' +
            '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 17h2.5a2 2 0 0 0 2-2v-3l-2.5-3.5H14"/><path d="M3 6h11v11H3z"/><circle cx="6.5" cy="18.5" r="1.8"/><circle cx="16.5" cy="18.5" r="1.8"/></svg>' +
          '</span>' +
          '<span><span class="block text-[.9375rem] font-extrabold">Delivery</span><span class="block text-[.75rem]" style="color:var(--fg-muted)">Brought to your door, both kitchens deliver until close</span></span>' +
          '<svg class="w-4 h-4 ml-auto shrink-0" style="color:var(--fg-faint)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6l6 6-6 6"/></svg>' +
        '</button>' +
        '<button class="opt" data-mode="pickup">' +
          '<span class="w-11 h-11 rounded-full grid place-items-center shrink-0" style="background:color-mix(in srgb, var(--hu-orange) 14%, transparent);color:var(--accent)">' +
            '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>' +
          '</span>' +
          '<span><span class="block text-[.9375rem] font-extrabold">Pickup</span><span class="block text-[.75rem]" style="color:var(--fg-muted)">Skip the line, ready when you arrive</span></span>' +
          '<svg class="w-4 h-4 ml-auto shrink-0" style="color:var(--fg-faint)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6l6 6-6 6"/></svg>' +
        '</button>' +
      '</div>';
  }

  function stepLocation() {
    orderTitle.textContent = orderState.mode === 'delivery' ? 'Delivery' : 'Pickup';
    orderSub.textContent = 'Which kitchen?';
    orderBack.hidden = false;
    orderBody.innerHTML = '<div class="flex flex-col gap-2.5">' + D.locations.map(function (l) {
      var s = locStatus(l, new Date());
      return '' +
        '<button class="opt" data-loc="' + esc(l.id) + '">' +
          '<span class="w-11 h-11 rounded-full grid place-items-center shrink-0" style="background:color-mix(in srgb, var(--hu-orange) 14%, transparent);color:var(--accent)">' +
            '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-5.1-7-11a7 7 0 1 1 14 0c0 5.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>' +
          '</span>' +
          '<span class="min-w-0">' +
            '<span class="block text-[.9375rem] font-extrabold">' + esc(l.name) + (l.flagship ? ' <span class="chip chip-brand !text-[.5625rem] !py-0.5 !px-1.5 ml-1 align-middle">Flagship</span>' : '') + '</span>' +
            '<span class="block text-[.75rem] truncate" style="color:var(--fg-muted)">' + esc(l.address) + ', ' + esc(l.city) + '</span>' +
            '<span class="inline-flex items-center gap-1.5 mt-1 text-[.6875rem] font-bold" style="color:' + (s.open ? 'var(--hu-green)' : 'var(--hu-ember)') + '">' +
              '<span class="w-1.5 h-1.5 rounded-full bg-current"></span>' + (s.open ? 'Open now · ' + esc(l.hours.label) : 'Opens 10:00 AM') +
            '</span>' +
          '</span>' +
          '<svg class="w-4 h-4 ml-auto shrink-0" style="color:var(--fg-faint)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6l6 6-6 6"/></svg>' +
        '</button>';
    }).join('') + '</div>';
  }

  function stepPlatform() {
    var loc = D.locations.find(function (l) { return l.id === orderState.loc; });
    orderTitle.textContent = loc.name;
    orderSub.textContent = 'Pick your checkout. Direct is cheapest';
    orderBack.hidden = false;
    var plats = loc.platforms.filter(function (p) { return p.modes.indexOf(orderState.mode) !== -1; });
    // direct checkout always leads: it is the cheapest for the customer and the best margin for the shop
    plats = plats.slice().sort(function (a, b) { return (b.best ? 1 : 0) - (a.best ? 1 : 0); });
    orderBody.innerHTML = '' +
      '<div class="rounded-xl p-3.5 mb-4 text-[.75rem] flex items-start gap-2.5" style="background:var(--bg-sunken);border:1px solid var(--line);color:var(--fg-muted)">' +
        '<svg class="w-4 h-4 shrink-0 mt-0.5" style="color:var(--accent)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>' +
        '<span>You\'ll leave this site and finish checkout on the platform you pick. Menu prices and live deals are set there.</span>' +
      '</div>' +
      '<div class="flex flex-col gap-2.5">' + plats.map(function (p) {
        return '' +
          '<a href="' + esc(p.url) + '" target="_blank" rel="noopener" class="opt' + (p.best ? ' opt-primary' : '') + '" data-platform-link>' +
            '<span class="w-11 h-11 rounded-full grid place-items-center shrink-0" style="background:color-mix(in srgb, var(--hu-orange) 14%, transparent);color:var(--accent)">' + platformIcon(p.key) + '</span>' +
            '<span class="min-w-0">' +
              '<span class="block text-[.9375rem] font-extrabold">' + esc(p.name) + (p.best ? ' <span class="chip chip-brand !text-[.5625rem] !py-0.5 !px-1.5 ml-1 align-middle">Best Value</span>' : '') + '</span>' +
              '<span class="block text-[.75rem] truncate" style="color:var(--fg-muted)">' + esc(p.sub) + '</span>' +
            '</span>' +
            '<svg class="w-4 h-4 ml-auto shrink-0" style="color:var(--fg-faint)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>' +
          '</a>';
      }).join('') + '</div>';
  }

  function renderOrderStep() {
    setStepDots();
    if (orderState.step === 1) stepMode();
    else if (orderState.step === 2) stepLocation();
    else stepPlatform();
  }

  function openOrder(opts) {
    opts = opts || {};
    orderState = {
      step: opts.mode ? 2 : 1,
      mode: opts.mode || null,
      loc: null,
      item: opts.item || null,
      note: opts.note || null,
      prefer: opts.prefer || null
    };
    modalLastFocus = document.activeElement;
    renderOrderStep();
    modal.hidden = false;
    requestAnimationFrame(function () { modal.classList.add('is-open'); });
    document.body.classList.add('no-scroll');
    setTimeout(function () {
      var first = $('.opt, .btn', orderBody);
      if (first) first.focus();
    }, 320);
  }
  function closeOrder() {
    modal.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    setTimeout(function () {
      modal.hidden = true;
      if (modalLastFocus) modalLastFocus.focus();
    }, 300);
  }

  document.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-order-open]');
    if (opener) {
      openOrder({
        mode: opener.getAttribute('data-order-open'),
        item: opener.getAttribute('data-order-item'),
        note: opener.getAttribute('data-order-note'),
        prefer: opener.getAttribute('data-order-prefer')
      });
      return;
    }
    var jumper = e.target.closest('[data-jump]');
    if (jumper) {
      var cat = jumper.getAttribute('data-cat');
      if (cat) {
        activeCat = cat;
        renderCats();
        renderMenu();
      }
      var target = $(jumper.getAttribute('data-jump'));
      if (target) target.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' });
    }
  });

  orderBody.addEventListener('click', function (e) {
    var modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) {
      orderState.mode = modeBtn.getAttribute('data-mode');
      orderState.step = 2;
      renderOrderStep();
      return;
    }
    var locBtn = e.target.closest('[data-loc]');
    if (locBtn) {
      orderState.loc = locBtn.getAttribute('data-loc');
      orderState.step = 3;
      renderOrderStep();
      return;
    }
    var plat = e.target.closest('[data-platform-link]');
    if (plat) {
      toast('Sending you to checkout: ' + (orderState.item || 'Hunchos ' + orderState.mode));
      setTimeout(closeOrder, 350);
    }
  });

  orderBack.addEventListener('click', function () {
    if (orderState.step === 3) { orderState.step = 2; orderState.loc = null; }
    else if (orderState.step === 2) { orderState.step = 1; orderState.mode = null; }
    renderOrderStep();
  });
  $$('[data-close-modal]').forEach(function (b) { b.addEventListener('click', closeOrder); });

  /* ------------------------------------------------------------------ *
   * 18. GLOBAL KEYS
   * ------------------------------------------------------------------ */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (!modal.hidden) closeOrder();
      if (!lightbox.hidden) lbClose();
      if (drawer.classList.contains('is-open')) setDrawer(false);
    }
    if (!lightbox.hidden) {
      if (e.key === 'ArrowLeft') lbShow(lbPos - 1);
      if (e.key === 'ArrowRight') lbShow(lbPos + 1);
    }
  });

  /* ------------------------------------------------------------------ *
   * 20. STICKY ORDER BAR
   * ------------------------------------------------------------------ */
  var orderbar = $('#orderbar');
  function syncOrderBar() {
    var past = window.scrollY > Math.max(300, window.innerHeight * 0.55);
    orderbar.classList.toggle('is-visible', past);
  }
  window.addEventListener('scroll', syncOrderBar, { passive: true });
  syncOrderBar();

  /* ------------------------------------------------------------------ *
   * 21. IMAGE FADE + SCROLL REVEAL
   * ------------------------------------------------------------------ */
  function bindImageFade(root) {
    $$('img[data-fade]', root || document).forEach(function (img) {
      var frame = img.closest('.media');
      function done() {
        if (frame) frame.classList.add('is-loaded');
        img.style.opacity = '1';
      }
      img.style.opacity = '0';
      img.style.transition = 'opacity .5s ease';
      if (img.complete && img.naturalWidth) done();
      else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
  }
  bindImageFade(document);

  var revealObs = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) {
        en.target.classList.add('is-in');
        revealObs.unobserve(en.target);
      }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
  $$('.reveal').forEach(function (el) { revealObs.observe(el); });

  /* ------------------------------------------------------------------ *
   * 22. MISC
   * ------------------------------------------------------------------ */
  $('#year').textContent = String(new Date().getFullYear());
})();
