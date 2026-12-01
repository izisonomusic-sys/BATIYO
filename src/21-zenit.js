/* =========================================================================
   BATIYO — ZENIT browser analytics bridge
   Le SDK suit les visites et les actions métier non sensibles.
   Les indicateurs globaux de la plateforme sont synchronisés côté serveur
   par Supabase Edge Function zenit-sync, jamais depuis ce navigateur.
   ========================================================================= */
(function (B) {
  'use strict';

  function client() {
    return window.zenit || window.ZENIT || null;
  }

  function identify(user) {
    var api = client();
    if (!api || typeof api.identify !== 'function') return;
    if (!user || !user.id) {
      api.identify(null);
      return;
    }
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      window.crypto.subtle.digest('SHA-256', new TextEncoder().encode('BATIYO:ZENIT:' + String(user.id)))
        .then(function (buffer) {
          var bytes = new Uint8Array(buffer);
          var hex = Array.prototype.map.call(bytes, function (b) {
            return b.toString(16).padStart(2, '0');
          }).join('');
          var current = client();
          if (current && typeof current.identify === 'function') {
            current.identify('u_' + hex.slice(0, 32));
          }
        })
        .catch(function () { /* l'identifiant anonyme du SDK reste disponible */ });
    }
  }

  var entityNames = {
    businesses: 'business',
    clients: 'client',
    projects: 'project',
    quotes: 'quote',
    invoices: 'invoice',
    payments: 'payment',
    expenses: 'expense',
    catalog_items: 'product',
    suppliers: 'supplier',
    purchases: 'purchase',
    documents: 'document'
  };

  function trackChange(change) {
    var api = client();
    if (!api || typeof api.track !== 'function' || !change || !entityNames[change.table]) return;
    var entity = entityNames[change.table];
    var action = String(change.action || 'update').toLowerCase();
    api.track('batiyo_' + entity + '_' + action, {
      entity: entity,
      action: action,
      count: Number(change.count) > 0 ? Number(change.count) : 1
    });
  }

  if (B.bus && typeof B.bus.on === 'function') {
    B.bus.on('session:login', function (user) { identify(user); });
    B.bus.on('session:logout', function () { identify(null); });
    B.bus.on('data:changed', trackChange);
    B.bus.on('invoice:payment', function () {
      var api = client();
      if (api && typeof api.track === 'function') {
        api.track('payment_succeeded', { source: 'batiyo_invoice_payment' });
      }
    });
  }

  function routeKey() {
    var hash = window.location.hash || '#/';
    if (hash.indexOf('#/') !== 0) return '/';
    return hash.slice(1).split('?')[0] || '/';
  }

  var currentRoute = routeKey();
  window.addEventListener('hashchange', function () {
    var nextRoute = routeKey();
    if (nextRoute === currentRoute) return;
    currentRoute = nextRoute;
    var api = client();
    if (api && typeof api.page === 'function') api.page();
  });

  function restoreIdentity() {
    var user = B.session && typeof B.session.user === 'function' ? B.session.user() : null;
    if (user) identify(user);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', restoreIdentity, { once: true });
  } else {
    restoreIdentity();
  }
})(globalThis.BATIYO = globalThis.BATIYO || {});
