(() => {
  const boxes = [...document.querySelectorAll('.pinmap')];
  if (!boxes.length) return;
  const add = (tag, attrs) => new Promise((ok, no) => {
    const el = Object.assign(document.createElement(tag), attrs);
    el.onload = ok; el.onerror = no;
    document.head.append(el);
  });
  let lib;
  const load = () => (lib = lib || Promise.all([
    add('link', { rel: 'stylesheet', href: '/scripts/leaflet/leaflet.css' }),
    add('script', { src: '/scripts/leaflet/leaflet.js' }),
  ]));
  const draw = async (box) => {
    await load();
    const L = window.L;
    const pins = JSON.parse(box.dataset.pins);
    const touch = matchMedia('(pointer: coarse)').matches;
    const map = L.map(box, { scrollWheelZoom: false, dragging: !touch, touchZoom: true, zoomSnap: 0.25, attributionControl: false, zoomControl: false });
    L.control.attribution({ prefix: false }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 17, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
    const icon = L.divIcon({ className: 'pinmap__pin', iconSize: [28, 38], iconAnchor: [14, 38], popupAnchor: [0, -34], html: '<svg viewBox="0 0 28 38" aria-hidden="true"><path d="M14 37S27 23 27 14A13 13 0 0 0 1 14c0 9 13 23 13 23z"/><circle cx="14" cy="14" r="5"/></svg>' });
    for (const [name, lat, lon, href] of pins) {
      const word = document.createElement(href ? 'a' : 'span');
      word.textContent = name;
      if (href) word.href = href;
      L.marker([lat, lon], { icon, title: name, alt: name }).addTo(map).bindPopup(word);
    }
    const fit = () => map.fitBounds(pins.map((p) => [p[1], p[2]]), { paddingTopLeft: [22, 44], paddingBottomRight: [22, 26] });
    fit();
    const zoom = L.control.zoom().addTo(map);
    const place = () => {
      const at = pins.map((p) => map.latLngToContainerPoint([p[1], p[2]])), { x: w, y: h } = map.getSize();
      const under = { topleft: (p) => p.x < 74 && p.y < 142, topright: (p) => p.x > w - 74 && p.y < 142, bottomleft: (p) => p.x < 74 && p.y > h - 104 };
      zoom.setPosition(Object.keys(under).find((k) => !at.some(under[k])) || 'topleft');
    };
    place();
    new ResizeObserver(() => { map.invalidateSize(); fit(); place(); }).observe(box);
  };
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); draw(e.target); } }), { rootMargin: '400px' });
  boxes.forEach((b) => io.observe(b));
})();
