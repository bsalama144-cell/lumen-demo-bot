/* Monthly plans (added 2026-11-13). The Car / Truck / SUV switch sets each card's price and its Stripe link. The page is
   written with the Truck prices and Truck links, so without this script every card still shows and works for a truck. */
(function () {
  'use strict';
  var root = document.getElementById('plans');
  if (!root) return;
  var NAMES = { car: 'Car', truck: 'Truck', suv: 'SUV' };
  var buttons = [].slice.call(root.querySelectorAll('[data-vehicle]'));
  var cards = [].slice.call(root.querySelectorAll('.plan'));
  var status = root.querySelector('.js-plans-status');

  function choose(vehicle) {
    buttons.forEach(function (b) {
      var on = b.getAttribute('data-vehicle') === vehicle;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.classList.toggle('btn--accent', on);
      b.classList.toggle('btn--ghost', !on);
    });
    var said = [];
    cards.forEach(function (card) {
      var plan = card.getAttribute('data-plan');
      var price = card.getAttribute('data-' + vehicle);
      card.querySelector('.js-price').textContent = price;
      card.querySelector('.js-plan-link').setAttribute('href', card.getAttribute('data-' + vehicle + '-link'));
      card.querySelector('.js-plan-for').textContent = ', ' + plan + ' plan, ' + NAMES[vehicle];
      said.push(plan + ' ' + price + ' a month');
    });
    // one polite message for screen readers, so the three new prices are read together with their plan names
    if (status) status.textContent = NAMES[vehicle] + ' prices: ' + said.join(', ') + '.';
  }

  buttons.forEach(function (b) {
    b.addEventListener('click', function () { choose(b.getAttribute('data-vehicle')); });
  });

  // a link straight to #plans (the QR code, a texted link) shows the whole section at once, as app.js does for a jump
  // inside the page; otherwise cards that open just under the fold stay hidden until the visitor scrolls
  if (location.hash === '#plans') root.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('is-in'); });
})();
