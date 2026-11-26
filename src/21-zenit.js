/* =========================================================================
   BATIYO — ZENIT analytics bridge
   Envoie uniquement les événements de navigation et l'identifiant de compte
   pseudonymisé. Aucune donnée métier (clients, devis, factures, dépenses) n'est transmise.
   ========================================================================= */
(function (B) {
  'use strict';

  function client() {
    return window.zenit || window.ZENIT || null;
  }

  function identify(user) {
    var api = client();
    if (!api || typeof api.identify !== 'function') return;
    api.identify(user && user.id ? String(user.id) : null);
  }

  if (B.bus && typeof B.bus.on === 'function') {
    B.bus.on('session:login', identify);
    B.bus.on('session:logout', function () { identify(null); });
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
