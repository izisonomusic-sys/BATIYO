/* =========================================================================
   BATIYO — 06. NOYAU : BUS D'ÉVÉNEMENTS, SESSION, AUTHENTIFICATION
   Prépare l'authentification réelle (#87) et la session persistante.
   ========================================================================= */
(function (B) {
  'use strict';

  /* ------------------------------ Bus d'événements ------------------------ */
  const listeners = {};
  B.bus = {
    on: function (evt, fn) {
      (listeners[evt] = listeners[evt] || []).push(fn);
      return function () { B.bus.off(evt, fn); };
    },
    off: function (evt, fn) {
      listeners[evt] = (listeners[evt] || []).filter(function (f) { return f !== fn; });
    },
    emit: function (evt, payload) {
      (listeners[evt] || []).forEach(function (fn) {
        try { fn(payload); } catch (e) { /* un écouteur ne doit jamais casser l'app */ }
      });
    }
  };

  /* --------------------------------- Session ------------------------------ */
  const repo = function () { return B.DataRepository.local; };

  B.session = {
    user: function () {
      const s = repo().session.get();
      if (!s || !s.user_id) return null;
      return repo().find('users', s.user_id) || null;
    },
    isLoggedIn: function () { return !!B.session.user(); },
    loggedAt: function () { const s = repo().session.get(); return s && s.logged_in_at; },
    login: function (user, remember) {
      if (!user) return null;
      const previous = repo().session.get();
      const sameUser = !!(previous && previous.user_id === user.id);
      repo().session.set({
        user_id: user.id,
        business_id: user.business_id,
        logged_in_at: sameUser && previous.logged_in_at ? previous.logged_in_at : new Date().toISOString(),
        remember: remember !== false
      });
      /* Une réhydratation du même compte ne doit pas faire recharger l'écran. */
      if (!sameUser) B.bus.emit('session:login', user);
      return user;
    },
    logout: function () { repo().session.clear(); B.bus.emit('session:logout'); },
    profile: function () {
      const u = B.session.user();
      if (!u) return null;
      return repo().query('profiles').find(function (p) { return p.user_id === u.id || p.id === u.id; }) || null;
    },
    business: function () {
      const u = B.session.user();
      if (!u) return null;
      return repo().find('businesses', u.business_id) || null;
    },
    businessId: function () { const b = B.session.business(); return b ? b.id : null; },
    professionId: function () {
      const u = B.session.user();
      const p = B.session.profile();
      return (p && p.profession_id) || (u && u.profession_id) || null;
    },
    profession: function () { return B.getProfession(B.session.professionId()) || B.PROFESSIONS[0]; },
    setProfession: function (id) {
      const p = B.session.profile();
      const u = B.session.user();
      if (!p && !u) return null;
      if (u) repo().update('users', u.id, { profession_id: id });
      if (p) repo().update('profiles', p.user_id || p.id, { profession_id: id });
      B.bus.emit('profession:changed', { profession_id: id });
      return id;
    },
    settings: function () {
      const bid = B.session.businessId();
      if (!bid) return B.defaultSettings();
      let s = repo().query('settings').find(function (x) { return x.business_id === bid; });
      if (!s) s = repo().insert('settings', Object.assign({ business_id: bid }, B.defaultSettings()));
      return s;
    },
    updateSettings: function (patch) {
      const s = B.session.settings();
      if (s.id) return repo().update('settings', s.id, patch);
      return null;
    },
    nextNumber: function (type, dateIso) {
      const d = repo().load();
      const year = String(dateIso || B.today()).slice(0, 4);
      const map = { quote: 'DEV', invoice: 'FAC', project: 'CH', expense: 'DEP' };
      const kind = map[type] || String(type).toUpperCase().slice(0, 3);
      const bid = B.session.businessId ? B.session.businessId() : null;
      d.meta.counters = d.meta.counters || {};
      d.meta.counters_by_business = d.meta.counters_by_business || {};
      if (bid) {
        if (!d.meta.counters_by_business[bid]) d.meta.counters_by_business[bid] = B.session.scanCounters(d, bid);
        const c = d.meta.counters_by_business[bid];
        c[kind] = (c[kind] || 0) + 1;
        repo().importDB(d);
        return kind + '-' + year + '-' + String(c[kind]).padStart(4, '0');
      }
      d.meta.counters[kind] = (d.meta.counters[kind] || 0) + 1;
      repo().importDB(d);
      return kind + '-' + year + '-' + String(d.meta.counters[kind]).padStart(4, '0');
    },
    scanCounters: function (db, businessId) {
      const d = db || repo().load();
      const tables = { DEV: 'quotes', FAC: 'invoices', CH: 'projects', DEP: 'expenses' };
      const out = { DEV: 0, FAC: 0, CH: 0, DEP: 0 };
      Object.keys(tables).forEach(function (kind) {
        (d[tables[kind]] || []).forEach(function (row) {
          if (businessId && row.business_id && row.business_id !== businessId) return;
          const m = String(row.number || '').match(/-(\d{4})$/);
          if (m) out[kind] = Math.max(out[kind], Number(m[1]));
        });
      });
      return out;
    },
    counters: function () {
      const d = repo().load();
      const bid = B.session.businessId ? B.session.businessId() : null;
      return (bid && d.meta.counters_by_business && d.meta.counters_by_business[bid]) || d.meta.counters || { DEV: 0, FAC: 0, CH: 0, DEP: 0 };
    }
  };

  /* ---------------------------- authService (#90) ------------------------- */
  B.authService = {
    register: async function (form) {
      const errors = {};
      const firstName = String(form.first_name || '').trim();
      const lastName = String(form.last_name || '').trim();
      const phone = String(form.phone || '').replace(/[\s().-]/g, '').replace(/^00/, '+');
      const fullName = [firstName, lastName].filter(Boolean).join(' ');
      if (firstName.length < 2) errors.first_name = 'Indiquez votre prénom.';
      if (lastName.length < 2) errors.last_name = 'Indiquez votre nom.';
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) errors.phone = 'Saisissez le numéro au format international, par exemple +22890123456.';
      if (!form.password || form.password.length < 6) errors.password = 'Le mot de passe doit contenir au moins 6 caractères.';
      if (!form.business_name || form.business_name.trim().length < 2) errors.business_name = 'Indiquez le nom de votre entreprise.';
      if (!form.profession_id) errors.profession_id = 'Choisissez votre métier.';
      if (Object.keys(errors).length) return { ok: false, errors: errors };
      if (!B.DataRepository.remote || !B.DataRepository.remote.ready) return { ok: false, error: 'Supabase n’est pas configuré.' };
      try {
        const res = await B.DataRepository.remote.signUp({
          phone: phone,
          password: form.password,
          options: { data: {
            name: fullName,
            full_name: fullName,
            first_name: firstName,
            last_name: lastName,
            business_name: form.business_name.trim(),
            profession_id: form.profession_id,
            phone: phone,
            address: null
          } }
        });
        if (res.error) return { ok: false, error: res.error.message };
        if (!res.data.session || !res.data.user) {
          return { ok: false, error: 'La confirmation du téléphone est encore activée dans Supabase. Pour créer le compte sans SMS, désactivez « Confirm phone » dans Authentication → Providers → Phone.' };
        }
        const identity = await B.DataRepository.bootstrapSession();
        const user = identity && identity.user ? identity.user : B.session.user();
        if (!user) return { ok: false, error: (identity && identity.error) || 'Compte créé, mais le profil de l’entreprise n’a pas pu être chargé. Réessayez de vous connecter.' };
        B.DataRepository.hydrate().then(function (result) {
          if (result && result.user && B.router) B.router.refresh();
        }).catch(function (e) { B.bus.emit('sync:error', e); });
        return { ok: true, user: user, session: res.data.session };
      } catch (e) {
        return { ok: false, error: e.message || 'Impossible de créer le compte.' };
      }
    },
    loginWithGoogle: async function () {
      if (!B.DataRepository.remote || !B.DataRepository.remote.ready) return { ok: false, error: 'Supabase n’est pas configuré.' };
      try {
        const redirectTo = window.location.origin + window.location.pathname + '?auth=google';
        const res = await B.DataRepository.remote.signInWithOAuth('google', { redirectTo: redirectTo });
        if (res.error) return { ok: false, error: res.error.message };
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e.message || 'Connexion Google impossible.' };
      }
    },
    login: async function (phone, password) {
      const normalizedPhone = String(phone || '').replace(/[\s().-]/g, '').replace(/^00/, '+');
      if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) return { ok: false, error: 'Saisissez votre numéro au format international, par exemple +22890123456.' };
      if (!B.DataRepository.remote || !B.DataRepository.remote.ready) return { ok: false, error: 'Supabase n’est pas configuré.' };
      try {
        const res = await B.DataRepository.remote.signIn(normalizedPhone, password);
        if (res.error) return { ok: false, error: res.error.message };
        const identity = await B.DataRepository.bootstrapSession();
        const user = identity && identity.user ? identity.user : B.session.user();
        if (!user) return { ok: false, error: (identity && identity.error) || 'Connexion réussie mais profil introuvable.' };
        /* Le tableau de bord ne doit pas attendre les 23 lectures métier.
           Les données détaillées se chargent après l'ouverture de session. */
        B.DataRepository.hydrate().then(function (result) {
          if (result && result.user && B.router) B.router.refresh();
        }).catch(function (e) { B.bus.emit('sync:error', e); });
        return { ok: true, user: user };
      } catch (e) {
        return { ok: false, error: e.message || 'Connexion impossible.' };
      }
    },
    logout: async function () {
      try { if (B.DataRepository.remote && B.DataRepository.remote.ready) await B.DataRepository.remote.signOut(); } catch (e) { /* local session is still cleared */ }
      B.session.logout();
    },
    resetPassword: async function () {
      return { ok: false, error: 'La récupération par téléphone sans SMS n’est pas activée. Contactez le support BATIYO pour réinitialiser votre accès.' };
    },
    completeOnboarding: async function (patch) {
      const u = B.session.user();
      if (!u) return null;
      const business = B.session.business();
      if (business) repo().update('businesses', business.id, {
        name: patch.business_name || business.name,
        address: patch.address !== undefined ? patch.address : business.address,
        phone: patch.phone !== undefined ? patch.phone : business.phone,
        email: patch.email !== undefined ? patch.email : business.email,
        manager_name: patch.name || business.manager_name
      });
      const p = B.session.profile();
      if (p) repo().update('profiles', p.id || p.user_id, {
        full_name: patch.name || p.full_name,
        phone: patch.phone || p.phone,
        address: patch.address !== undefined ? patch.address : p.address,
        profession_id: patch.profession_id || p.profession_id,
        onboarding_done: true
      });
      if (patch.logo && business && B.profileService && typeof B.profileService.setLogo === 'function') {
        try { await B.profileService.setLogo(patch.logo); } catch (e) { /* logo remains local until retry */ }
      }
      const localBusiness = B.session.business();
      if (localBusiness) repo().update('businesses', localBusiness.id, { logo: patch.logo || localBusiness.logo || null });
      B.bus.emit('onboarding:done');
      B.DataRepository.scheduleSync();
      return true;
    }
  };

  /* -------------------- Quotas documents / abonnement ------------------- */
  B.entitlementService = {
    /* Limites gratuites : 10 clients et 10 chantiers par entreprise. */
    requireEntityCreation: async function (type) {
      const config = {
        client: { table: 'clients', label: 'clients' },
        project: { table: 'projects', label: 'chantiers' }
      };
      const item = config[type];
      if (!item) return false;
      const businessId = B.session.businessId();
      function countLocal() {
        return (B.DataRepository.local.table(item.table) || []).filter(function (row) {
          return !row.deleted_at && (!row.business_id || row.business_id === businessId);
        }).length;
      }
      function cachedPro() {
        const meta = B.DataRepository.local.load().meta || {};
        const cached = meta.offline_entitlement;
        return !!(cached && cached.business_id === businessId && cached.valid_until && Date.parse(cached.valid_until) >= Date.now());
      }
      function deny() {
        const message = 'La formule gratuite permet d’enregistrer 10 ' + item.label + ' maximum. Passez à BATIYO Pro pour en ajouter davantage.';
        if (typeof window !== 'undefined' && window.alert) window.alert(message);
        if (B.router) B.router.go('/pricing');
        return false;
      }
      if (B.DataRepository.remote && B.DataRepository.remote.ready) {
        try {
          if (B.DataRepository.syncNow) await B.DataRepository.syncNow();
          const res = await B.DataRepository.remote.rpc('get_document_quota');
          if (res.error) throw res.error;
          const quota = res.data || {};
          if (quota.subscription_active) {
            if (quota.grace_until) {
              const db = B.DataRepository.local.load();
              db.meta = db.meta || {};
              db.meta.offline_entitlement = {
                business_id: businessId, plan: quota.plan || 'pro',
                valid_until: quota.grace_until, checked_at: new Date().toISOString()
              };
              B.DataRepository.local.importDB(db);
            }
            return true;
          }
          return countLocal() < 10 ? true : deny();
        } catch (e) {
          /* Si le réseau est indisponible, appliquer le quota local connu. */
        }
      }
      if (cachedPro()) return true;
      return countLocal() < 10 ? true : deny();
    },
    checkDocumentExport: async function (type, documentId) {
      function offlineFreeCheck() {
        const businessId = B.session.businessId();
        const meta = B.DataRepository.local.load().meta || {};
        const cached = meta.offline_entitlement;
        if (cached && cached.business_id === businessId && cached.valid_until && Date.parse(cached.valid_until) >= Date.now()) {
          return { allowed: true, reason: 'offline_cached_subscription', subscription_active: true, plan: cached.plan || 'pro', grace_until: cached.valid_until };
        }
        return { allowed: false, reason: 'offline', message: 'La vérification de vos exports gratuits nécessite une connexion. Reconnectez-vous pour télécharger ou partager ce document.' };
      }
      if (!B.DataRepository.remote || !B.DataRepository.remote.ready) return offlineFreeCheck();
      try {
        if (B.DataRepository.syncNow) await B.DataRepository.syncNow();
        const res = await B.DataRepository.remote.rpc('can_export_document', { p_document_type: type, p_document_id: documentId });
        if (res.error) throw res.error;
        const result = res.data || { allowed: false, reason: 'unknown' };
        if (result.subscription_active && result.grace_until) {
          const db = B.DataRepository.local.load();
          db.meta = db.meta || {};
          db.meta.offline_entitlement = {
            business_id: B.session.businessId(),
            plan: result.plan || 'pro',
            valid_until: result.grace_until,
            checked_at: new Date().toISOString()
          };
          B.DataRepository.local.importDB(db);
        }
        return result;
      } catch (e) {
        return offlineFreeCheck();
      }
    },
    recordDocumentExport: async function (type, documentId, channel) {
      if (!B.DataRepository.remote || !B.DataRepository.remote.ready) return { ok: false, error: 'Une connexion Internet est nécessaire pour confirmer cet export.' };
      try {
        const res = await B.DataRepository.remote.rpc('record_document_export', {
          p_document_type: type, p_document_id: documentId, p_channel: channel
        });
        if (res.error) throw res.error;
        const result = res.data || {};
        if (result.ok) B.bus.emit('quota:exported', { type: type, document_id: documentId, used: result.used, remaining: result.remaining });
        return result;
      } catch (e) { return { ok: false, error: e.message || 'Impossible de confirmer cet export.' }; }
    },
    requireDocumentExport: async function (type, doc) {
      const result = await B.entitlementService.checkDocumentExport(type, doc && doc.id);
      if (result.allowed) return true;
      const message = result.message || 'Votre essai gratuit de 10 ' + (type === 'quote' ? 'devis' : 'factures') + ' est terminé. Choisissez un abonnement pour télécharger ou partager ce document.';
      if (typeof window !== 'undefined' && window.alert) window.alert(message);
      if (B.router) B.router.go('/pricing');
      return false;
    }
  };

  /* ------------------------- profileService (#90) ------------------------- */
  B.profileService = {
    get: function () { return B.session.profile(); },
    business: function () { return B.session.business(); },
    updatePersonal: function (patch) {
      const u = B.session.user();
      if (u) repo().update('users', u.id, { name: patch.name || u.name, avatar: patch.avatar !== undefined ? patch.avatar : u.avatar });
      const p = B.session.profile();
      if (p) repo().update('profiles', p.id || p.user_id, { full_name: patch.name || p.full_name, phone: patch.phone || p.phone, email: patch.email || p.email, address: patch.address !== undefined ? patch.address : p.address });
      B.bus.emit('profile:updated');
      return true;
    },
    updateBusiness: function (patch) {
      const b = B.session.business();
      repo().update('businesses', b.id, patch);
      B.bus.emit('profile:updated');
      return true;
    },
    setLogo: async function (dataUrl) {
      const b = B.session.business();
      if (!b) return false;
      if (B.DataRepository.uploadDataUrl && B.DataRepository.remote && B.DataRepository.remote.ready) {
        try {
          const uploaded = await B.DataRepository.uploadDataUrl('logos', b.id + '/logo', dataUrl, 'image');
          repo().update('businesses', b.id, { logo: uploaded.publicUrl || dataUrl, logo_url: uploaded.publicUrl || dataUrl });
        } catch (e) {
          repo().update('businesses', b.id, { logo: dataUrl });
        }
      } else {
        repo().update('businesses', b.id, { logo: dataUrl });
      }
      B.bus.emit('profile:updated');
      return true;
    },
    setProfession: function (id) { return B.session.setProfession(id); }
  };
})(globalThis.BATIYO = globalThis.BATIYO || {});
