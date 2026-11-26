/* =========================================================================
   BATIYO — ZENIT analytics bridge
   Envoie des événements de navigation et des indicateurs agrégés.
   Aucune donnée personnelle, aucun nom, téléphone, e-mail ou contenu de document.
   ========================================================================= */
(function (B) {
  'use strict';

  var snapshotTimer = null;
  var snapshotInFlight = false;
  var lastSnapshotSignature = '';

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
    /* L'identifiant de compte est haché avant de quitter le navigateur. */
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      window.crypto.subtle.digest('SHA-256', new TextEncoder().encode('BATIYO:ZENIT:' + String(user.id)))
        .then(function (buffer) {
          var bytes = new Uint8Array(buffer);
          var hex = Array.prototype.map.call(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
          var current = client();
          if (current && typeof current.identify === 'function') current.identify('u_' + hex.slice(0, 32));
        })
        .catch(function () { /* l'identifiant anonyme SDK reste disponible */ });
    }
  }

  var entityNames = {
    clients: 'client',
    projects: 'project',
    quotes: 'quote',
    invoices: 'invoice',
    expenses: 'expense',
    catalog_items: 'catalog_item',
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

    var row = change.row || {};
    if (change.table === 'quotes' && action === 'update' && row.status === 'accepte') {
      api.track('quote_accepted', {
        amount: Number(row.total) || 0,
        currency: 'XOF'
      });
    }
    if (change.table === 'invoices' && action === 'insert') {
      api.track('invoice_created', {
        amount: Number(row.total) || 0,
        currency: 'XOF'
      });
    }
    if (change.table === 'expenses' && action === 'insert') {
      api.track('expense_recorded', {
        amount: Number(row.amount) || 0,
        currency: 'XOF'
      });
    }

    if (snapshotTimer) window.clearTimeout(snapshotTimer);
    snapshotTimer = window.setTimeout(sendSnapshot, 1200);
  }

  function activeRows(repo, table, businessId) {
    if (!repo || typeof repo.query !== 'function') return [];
    return repo.query(table).filter(function (row) {
      return !row.business_id || row.business_id === businessId;
    });
  }

  function sum(rows, field) {
    return rows.reduce(function (total, row) {
      var value = Number(row && row[field]);
      return total + (Number.isFinite(value) ? value : 0);
    }, 0);
  }

  function sendSnapshot() {
    var api = client();
    var repo = B.DataRepository && B.DataRepository.local;
    var business = B.session && B.session.business ? B.session.business() : null;
    if (!api || typeof api.track !== 'function' || !repo || !business || !business.id || snapshotInFlight) return;

    snapshotInFlight = true;
    try {
      var clients = activeRows(repo, 'clients', business.id);
      var projects = activeRows(repo, 'projects', business.id);
      var quotes = activeRows(repo, 'quotes', business.id);
      var invoices = activeRows(repo, 'invoices', business.id);
      var expenses = activeRows(repo, 'expenses', business.id);
      var catalog = activeRows(repo, 'catalog_items', business.id);
      var suppliers = activeRows(repo, 'suppliers', business.id);
      var purchases = activeRows(repo, 'purchases', business.id);
      var documents = activeRows(repo, 'documents', business.id);

      var metrics = {
        source_app: 'BATIYO',
        period: 'all_time',
        currency: 'XOF',
        clients_count: clients.length,
        projects_count: projects.length,
        quotes_count: quotes.length,
        invoices_count: invoices.length,
        expenses_count: expenses.length,
        catalog_items_count: catalog.length,
        suppliers_count: suppliers.length,
        purchases_count: purchases.length,
        documents_count: documents.length,
        quotes_total: Math.round(sum(quotes, 'total')),
        invoices_total: Math.round(sum(invoices, 'total')),
        revenue_paid_total: Math.round(sum(invoices, 'paid_amount')),
        expenses_total: Math.round(sum(expenses, 'amount'))
      };
      var signature = JSON.stringify(metrics);
      if (signature !== lastSnapshotSignature) {
        var stored = '';
        try { stored = window.localStorage.getItem('zenit_batiyo_snapshot_v1') || ''; } catch (e) {}
        if (stored !== signature) {
          api.track('app_snapshot', metrics);
          try { window.localStorage.setItem('zenit_batiyo_snapshot_v1', signature); } catch (e) {}
        }
        lastSnapshotSignature = signature;
      }
    } catch (e) {
      if (window.console) console.warn('[BATIYO] Snapshot ZENIT indisponible :', e && e.message ? e.message : e);
    } finally {
      snapshotInFlight = false;
    }
  }

  function hydrateAndSnapshot() {
    if (!B.DataRepository || typeof B.DataRepository.hydrate !== 'function') {
      sendSnapshot();
      return;
    }
    B.DataRepository.hydrate().then(function (result) {
      if (result && (result.ok || result.partial)) sendSnapshot();
    }).catch(function (error) {
      if (window.console) console.warn('[BATIYO] Synchronisation ZENIT différée :', error && error.message ? error.message : error);
    });
  }

  if (B.bus && typeof B.bus.on === 'function') {
    B.bus.on('session:login', function (user) {
      identify(user);
      hydrateAndSnapshot();
    });
    B.bus.on('session:logout', function () {
      identify(null);
      lastSnapshotSignature = '';
      try { window.localStorage.removeItem('zenit_batiyo_snapshot_v1'); } catch (e) {}
    });
    B.bus.on('data:changed', trackChange);
    B.bus.on('invoice:payment', function (invoice) {
      var api = client();
      var payments = invoice && Array.isArray(invoice.payments) ? invoice.payments : [];
      var payment = payments.length ? payments[payments.length - 1] : null;
      var amount = Number(payment && payment.amount) || 0;
      if (api && amount > 0) {
        api.track('payment_succeeded', {
          amount: amount,
          currency: 'XOF',
          source: 'batiyo_invoice_payment'
        });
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
    if (user) {
      identify(user);
      hydrateAndSnapshot();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', restoreIdentity, { once: true });
  } else {
    restoreIdentity();
  }
})(globalThis.BATIYO = globalThis.BATIYO || {});
