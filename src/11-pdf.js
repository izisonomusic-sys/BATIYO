/* =========================================================================
   BATIYO — 11. DOCUMENTS PDF
   Modèle professionnel (A4), aperçu avant téléchargement, impression / PDF.
   Le document reflète exactement la version enregistrée (#184) : aucun calcul
   n'est refait ici, on affiche les montants du document.
   ========================================================================= */
(function (B) {
  'use strict';

  const BRAND = '#0F766E';
  const BRAND_DARK = '#115E59';
  const INK = '#0F172A';
  const MUTED = '#64748B';
  const LINE = '#E2E8F0';
  const BG = '#F8FAFC';

  function esc(s) { return B.escape(s); }
  function money(n) { return B.money(n); }

  /* -------------------------------- Styles -------------------------------- */
  function styles() {
    return `
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #EEF2F6; font-family: Inter, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: ${INK}; }
    .sheet { width: 210mm; min-height: 297mm; margin: 12px auto; background: #fff; padding: 16mm 14mm 20mm; position: relative; box-shadow: 0 6px 24px rgba(15,23,42,.12); }
    @page { size: A4; margin: 0; }
    .quote-sheet { padding: 12mm 13mm 13mm; }
    .quote-sheet .top { align-items: stretch; gap: 18px; }
    .quote-sheet .brand { flex: 1; gap: 11px; align-items: center; min-width: 0; }
    .quote-sheet .logo { width: 44px; height: 44px; flex: 0 0 44px; border-radius: 10px; font-size: 17px; }
    .quote-sheet .biz-name { font-size: 17px; line-height: 1.2; letter-spacing: -.35px; }
    .quote-sheet .biz-line { margin-top: 4px; font-size: 9.5px; line-height: 1.35; }
    .quote-sheet .doc-head { min-width: 155px; padding: 10px 12px; border: 1px solid #D7E8E6; border-radius: 10px; background: #F3F8F7; text-align: left; }
    .quote-sheet .doc-title { font-size: 19px; line-height: 1.1; letter-spacing: .8px; }
    .quote-sheet .doc-number { font-size: 11px; margin-top: 4px; color: #115E59; }
    .quote-sheet .doc-meta { font-size: 9px; line-height: 1.4; margin-top: 5px; }
    .quote-sheet .doc-head .badge { margin-top: 5px; }
    .quote-sheet .rule { margin: 9px 0 12px; height: 3px; }
    .quote-sheet .parties { gap: 10px; }
    .quote-sheet .card { padding: 8px 10px; }
    .quote-sheet .foot { display: none; }
    .quote-sheet .mention { display: none; }
    @media print { .quote-sheet { padding: 12mm 13mm 12mm; } }
    .quote-sheet .card { padding: 9px 11px; border-radius: 8px; }
    .quote-sheet .card .strong { font-size: 12.5px; }
    .quote-sheet .card .muted { font-size: 10px; }
    .quote-sheet table { margin-top: 14px; }
    .quote-sheet thead th { padding: 7px 8px; font-size: 9px; }
    .quote-sheet tbody td { padding: 7px 8px; font-size: 10.5px; }
    .quote-sheet tbody td .sub { font-size: 9px; }
    .quote-sheet .totals { margin-top: 12px; }
    .quote-sheet .totals td { padding: 6px 8px; font-size: 11px; }
    .quote-sheet .totals tr.strong td { font-size: 13px; padding: 8px; }
    .quote-sheet .blocks { gap: 10px; margin-top: 14px; }
    .quote-sheet .block { padding: 9px 11px; border-radius: 8px; }
    .quote-sheet .block h3 { font-size: 9px; }
    .quote-sheet .block p { font-size: 10px; line-height: 1.45; }
    .quote-sheet .mention { margin-top: 7px; font-size: 8.5px; line-height: 1.35; }
    .quote-sheet .sign { margin-top: 12px; gap: 10px; }
    .quote-sheet .sign .zone { min-height: 48px; padding: 7px 10px 15px; font-size: 9px; border-radius: 8px; }
    .quote-sheet .foot { left: 13mm; right: 13mm; bottom: 8mm; padding-top: 6px; font-size: 8.5px; }
    .quote-sheet .sign { margin-top: 9px; gap: 9px; }
    .quote-sheet .sign .zone { min-height: 0; height: 38px; padding: 6px 9px 7px; font-size: 8.5px; line-height: 1.25; }
    .top { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
    .brand { display: flex; gap: 12px; align-items: flex-start; }
    .logo { width: 62px; height: 62px; border-radius: 14px; background: ${BRAND}; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 24px; letter-spacing: .5px; overflow: hidden; }
    .logo img { width: 100%; height: 100%; object-fit: cover; }
    .biz-name { font-size: 19px; font-weight: 800; letter-spacing: -.2px; }
    .biz-line { font-size: 11.5px; color: ${MUTED}; line-height: 1.5; }
    .doc-head { text-align: right; min-width: 190px; }
    .doc-title { font-size: 25px; font-weight: 800; color: ${BRAND}; letter-spacing: .5px; text-transform: uppercase; }
    .doc-number { font-size: 14px; font-weight: 700; margin-top: 2px; }
    .doc-meta { font-size: 11.5px; color: ${MUTED}; line-height: 1.6; margin-top: 6px; }
    .rule { height: 3px; background: linear-gradient(90deg, ${BRAND} 0%, ${BRAND} 45%, #F59E0B 45%, #F59E0B 60%, ${LINE} 60%); margin: 14px 0 18px; border-radius: 2px; }
    .parties { display: flex; gap: 14px; }
    .quote-document-title { text-align:center; font-size:30px; font-weight:850; letter-spacing:1.5px; color:${BRAND}; margin:0 0 4px; }
    .quote-document-meta { text-align:center; color:${MUTED}; font-size:10.5px; margin-bottom:14px; }
    .quote-parties { display:flex; gap:12px; align-items:stretch; }
    .quote-party { flex:1; min-width:0; border:1px solid ${LINE}; border-radius:10px; padding:12px 14px; background:${BG}; font-size:10.5px; color:${MUTED}; line-height:1.55; overflow-wrap:anywhere; }
    .quote-party h3,.quote-object h3 { margin:0 0 6px; font-size:10px; letter-spacing:.7px; color:${BRAND_DARK}; }
    .quote-party .party-name { color:#0F172A; font-size:13px; font-weight:750; margin-bottom:4px; }
    .quote-object { margin-top:11px; padding:10px 13px; border:1px solid ${LINE}; border-radius:9px; background:#fff; font-size:11.5px; line-height:1.5; }
    .quote-object div { font-weight:650; color:#0F172A; white-space:pre-wrap; }
    .card { flex: 1; border: 1px solid ${LINE}; border-radius: 10px; padding: 12px 14px; background: ${BG}; }
    .card h3 { margin: 0 0 6px; font-size: 10.5px; text-transform: uppercase; letter-spacing: .8px; color: ${BRAND_DARK}; font-weight: 700; }
    .card .strong { font-size: 14px; font-weight: 700; }
    .card .muted { font-size: 11.5px; color: ${MUTED}; line-height: 1.55; }
    table { width: 100%; border-collapse: collapse; margin-top: 18px; }
    thead th { background: ${BRAND}; color: #fff; font-size: 10.5px; text-transform: uppercase; letter-spacing: .6px; padding: 9px 10px; text-align: left; }
    thead th.num, td.num { text-align: right; white-space: nowrap; }
    tbody td { padding: 9px 10px; font-size: 12px; border-bottom: 1px solid ${LINE}; vertical-align: top; }
    tbody tr:nth-child(even) { background: #FAFBFC; }
    tbody td .sub { font-size: 10.5px; color: ${MUTED}; }
    .desc { font-weight: 600; }
    .totals { margin-top: 16px; display: flex; justify-content: flex-end; }
    .totals table { width: 62%; margin: 0; border-collapse: collapse; }
    .totals td { padding: 7px 10px; font-size: 12.5px; border: none; }
    .totals tr.strong td { background: ${BRAND}; color: #fff; font-weight: 800; font-size: 15px; padding: 11px 10px; }
    .totals tr.sub td { color: ${MUTED}; font-size: 11.5px; }
    .blocks { display: flex; gap: 14px; margin-top: 20px; }
    .block { flex: 1; border: 1px solid ${LINE}; border-radius: 10px; padding: 12px 14px; }
    .block h3 { margin: 0 0 6px; font-size: 10.5px; text-transform: uppercase; letter-spacing: .7px; color: ${BRAND_DARK}; }
    .block p { margin: 0; font-size: 11.5px; color: ${MUTED}; line-height: 1.6; white-space: pre-wrap; }
    .sign { margin-top: 22px; display: flex; gap: 14px; }
    .sign .zone { flex: 1; border: 1px dashed #CBD5E1; border-radius: 10px; padding: 10px 14px 34px; font-size: 11px; color: ${MUTED}; }
    .foot { position: absolute; left: 14mm; right: 14mm; bottom: 10mm; border-top: 1px solid ${LINE}; padding-top: 8px; font-size: 10px; color: ${MUTED}; display: flex; justify-content: space-between; gap: 10px; }
    .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 700; letter-spacing: .3px; }
    .badge.paid { background: #DCFCE7; color: #166534; }
    .badge.due { background: #FEF3C7; color: #92400E; }
    .badge.draft { background: #E2E8F0; color: #334155; }
    .mention { margin-top: 12px; font-size: 10px; color: ${MUTED}; font-style: italic; }
    @media print {
      html, body { background: #fff; }
      .sheet { width: auto; min-height: auto; margin: 0; box-shadow: none; padding: 12mm 12mm 16mm; }
      .no-print { display: none !important; }
      thead { display: table-header-group; }
      tr, .card, .block { page-break-inside: avoid; }
    }`;
  }

  /* ------------------------------ Constructeurs --------------------------- */
  function headerHTML(doc, business, opts) {
    const logo = business.logo
      ? '<div class="logo"><img src="' + esc(business.logo) + '" alt="Logo"></div>'
      : '<div class="logo">' + esc(B.initials(business.name)) + '</div>';
    const docTitle = opts.title;
    const statusBadge = opts.badge || '';
    return `
      <div class="top">
        <div class="brand">
          ${logo}
          <div>
            <div class="biz-name">${esc(business.name || 'Mon entreprise')}</div>
            <div class="biz-line">
              ${business.address ? esc(business.address) + '<br>' : ''}
              ${business.phone ? 'Tél. ' + esc(business.phone) + '<br>' : ''}
              ${business.email ? esc(business.email) : ''}
            </div>
          </div>
        </div>
        <div class="doc-head">
          <div class="doc-title">${esc(docTitle)}</div>
          <div class="doc-number">${esc(doc.number || '')}</div>
          <div class="doc-meta">
            Date : ${esc(B.dateLong(doc.date))}<br>
            ${opts.extraMeta || ''}
            ${statusBadge}
          </div>
        </div>
      </div>
      <div class="rule"></div>`;
  }

  function partiesHTML(doc, client, opts) {
    return `
      <div class="parties">
        <div class="card">
          <h3>Client</h3>
          <div class="strong">${esc(client ? client.name : 'Client à préciser')}</div>
          <div class="muted">
            ${client && client.address ? esc(client.address) + '<br>' : ''}
            ${client && client.phone ? 'Tél. ' + esc(client.phone) + '<br>' : ''}
            ${client && client.email ? esc(client.email) : ''}
          </div>
        </div>
        <div class="card">
          <h3>${esc(opts.contextTitle || 'Objet')}</h3>
          <div class="strong">${esc(opts.contextTitleValue || doc.notes || '—')}</div>
          <div class="muted">${esc(opts.contextSub || '')}</div>
        </div>
      </div>`;
  }

  function isLaborLine(line) {
    return /^main[\s\u2010-\u2015-]*d['’](?:oe|œ)uvre\b/i.test(String(line && line.description || '').trim());
  }

  function linesHTML(doc, opts) {
    const options = opts || {};
    const rows = (doc.lines || []).map(function (l) {
      const laborLine = options.hideLaborQuantity && isLaborLine(l);
      return `<tr>
        <td><span class="desc">${esc(l.description)}</span>${l.note ? '<div class="sub">' + esc(l.note) + '</div>' : ''}</td>
        <td class="num">${laborLine ? '—' : B.num(l.quantity) + '<div class="sub">' + esc(B.unitLabel(l.unit)) + '</div>'}</td>
        <td class="num">${money(l.unit_price)}</td>
        <td class="num">${money(l.total)}</td>
      </tr>`;
    }).join('');
    return `
      <table>
        <thead>
          <tr><th>Désignation</th><th class="num">Quantité</th><th class="num">Prix unitaire</th><th class="num">Total</th></tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="4">Aucun élément.</td></tr>'}</tbody>
      </table>`;
  }

  function totalsHTML(doc, opts) {
    const rows = [];
    rows.push('<tr><td>Sous-total</td><td class="num">' + money(doc.subtotal) + '</td></tr>');
    if (doc.discount && doc.discount.value) {
      const d = doc.discount;
      rows.push('<tr class="sub"><td>Remise' + (d.mode === 'percent' ? ' (' + d.value + ' %)' : '') + '</td><td class="num">− ' + money(B.calc.calculateDiscount(doc.subtotal, d)) + '</td></tr>');
    }
    if (doc.tax) rows.push('<tr class="sub"><td>' + esc(doc.tax_label || 'Taxe') + '</td><td class="num">' + money(doc.tax) + '</td></tr>');
    rows.push('<tr class="strong"><td>Total</td><td class="num">' + money(doc.total) + '</td></tr>');
    if (doc.deposit) rows.push('<tr><td>Acompte</td><td class="num">' + money(doc.deposit) + '</td></tr>');
    if (doc.deposit) rows.push('<tr class="sub"><td>Reste à payer</td><td class="num">' + money(doc.balance != null ? doc.balance : doc.total - doc.deposit) + '</td></tr>');
    if (opts.showPaid && doc.paid_amount != null) {
      rows.push('<tr><td>Montant payé</td><td class="num">' + money(doc.paid_amount) + '</td></tr>');
      rows.push('<tr class="sub"><td>Reste à payer</td><td class="num">' + money(Math.max(0, doc.total - doc.paid_amount)) + '</td></tr>');
    }
    return '<div class="totals"><table>' + rows.join('') + '</table></div>';
  }

  /* --------------------------- Devis (#38, #212) -------------------------- */
  function quoteHTML(quote, opts) {
    const o = opts || {};
    const business = quote.business_snapshot || B.session.business();
    const client = quote.client_snapshot || B.clientService.get(quote.client_id);
    const project = quote.project_id ? B.projectService.get(quote.project_id) : null;
    const st = B.status(B.QUOTE_STATUSES, quote.status);
    const badge = '<span class="badge ' + (quote.status === 'accepte' || quote.status === 'converti' ? 'paid' : quote.status === 'brouillon' ? 'draft' : 'due') + '">' + esc(st.label) + '</span>';
    const validUntil = quote.valid_until ? 'Valable jusqu’au : ' + B.dateShort(quote.valid_until) + '<br>' : '';
    const content = `
      <div class="sheet quote-sheet">
        <div class="quote-document-title">DEVIS</div>
        <div class="quote-document-meta">${esc(quote.number || '')} · ${esc(B.dateLong(quote.date))} · ${validUntil}${badge}</div>
        <div class="quote-parties">
          <div class="quote-party"><h3>ENTREPRISE</h3><div class="party-name">${esc(business.name || 'Mon entreprise')}</div><div>${business.phone ? 'Tél. ' + esc(business.phone) + '<br>' : ''}${business.address ? esc(business.address) + '<br>' : ''}${business.email ? esc(business.email) : ''}</div></div>
          <div class="quote-party"><h3>CLIENT</h3><div class="party-name">${esc(client ? client.name : 'Client à préciser')}</div><div>${client && client.phone ? 'Tél. ' + esc(client.phone) + '<br>' : ''}${client && client.address ? esc(client.address) + '<br>' : ''}${client && client.email ? esc(client.email) : ''}</div></div>
        </div>
        <div class="quote-object"><h3>OBJET DU DEVIS</h3><div>${esc(quote.object || (project ? project.name : 'Prestation'))}</div></div>
        ${linesHTML(quote, { hideLaborQuantity: true })}
        ${totalsHTML(quote, { showPaid: false })}
        <div class="blocks">
          ${quote.notes ? '<div class="block"><h3>Notes</h3><p>' + esc(quote.notes) + '</p></div>' : ''}
          ${quote.conditions ? '<div class="block"><h3>Conditions</h3><p>' + esc(quote.conditions) + '</p></div>' : ''}
        </div>
        <div class="sign">
          <div class="zone">Signature de l’entreprise</div>
          <div class="zone">Bon pour accord — signature du client</div>
        </div>
      </div>`;
    return page(('Devis ' + (quote.number || '') + ' — ' + (business.name || '')).trim(), content, o);
  }

  /* -------------------------- Facture (#45, #212) ------------------------- */
  function invoiceHTML(invoice, opts) {
    const o = opts || {};
    const business = B.session.business();
    const client = B.clientService.get(invoice.client_id);
    const project = invoice.project_id ? B.projectService.get(invoice.project_id) : null;
    const summary = B.calc.invoiceSummary(invoice);
    const st = B.status(B.INVOICE_STATUSES, summary.status);
    const badge = '<span class="badge ' + (summary.status === 'payee' ? 'paid' : summary.status === 'brouillon' ? 'draft' : 'due') + '">' + esc(st.label) + '</span>';
    const content = `
      <div class="sheet">
        ${headerHTML(invoice, business, {
          title: 'Facture', badge: badge,
          extraMeta: 'Échéance : ' + B.dateShort(invoice.due_date) + '<br>'
        })}
        ${partiesHTML(invoice, client, {
          contextTitle: 'Chantier / objet',
          contextTitleValue: project ? project.name : (invoice.notes ? B.truncate(invoice.notes, 80) : 'Prestation'),
          contextSub: project ? (project.address || '') : ''
        })}
        ${linesHTML(invoice)}
        ${totalsHTML(invoice, { showPaid: true })}
        <div class="blocks">
          ${invoice.notes ? '<div class="block"><h3>Notes</h3><p>' + esc(invoice.notes) + '</p></div>' : ''}
          ${invoice.conditions ? '<div class="block"><h3>Conditions de paiement</h3><p>' + esc(invoice.conditions) + '</p></div>' : ''}
        </div>
        ${(invoice.payments && invoice.payments.length) ? '<div class="block" style="margin-top:14px"><h3>Paiements enregistrés</h3><p>' + invoice.payments.map(function (p) {
          return B.dateLong(p.date) + ' — ' + money(p.amount) + (p.method ? ' (' + esc(p.method) + ')' : '') + (p.note ? ' · ' + esc(p.note) : '');
        }).join('\n') + '</p></div>' : ''}
        <div class="mention">Document ${esc(invoice.number)} · version ${invoice.version || 1} · généré le ${B.dateLong(B.today())}${invoice.reference ? ' · référence ' + esc(invoice.reference) : ''}.</div>
        <div class="mention">Le montant payé est un suivi manuel enregistré dans BATIYO. Aucun paiement n’est effectué par l’application.</div>
        <div class="sign">
          <div class="zone">Signature de l’entreprise<br>${esc(business.manager_name || business.name || '')}</div>
          <div class="zone">Cachet / signature du client</div>
        </div>
        <div class="foot">
          <div>${esc(business.name || '')} ${business.phone ? '· ' + esc(business.phone) : ''}</div>
          <div>${esc(business.name || 'BATIYO')} — ${esc(invoice.number)}</div>
        </div>
      </div>`;
    return page(('Facture ' + (invoice.number || '') + ' — ' + (business.name || '')).trim(), content, o);
  }

  /* ----------------------------- Page complète ---------------------------- */
  function page(title, content, opts) {
    const o = opts || {};
    const actions = o.actions === false ? '' : `
      <div class="no-print" style="position:fixed;left:0;right:0;bottom:0;padding:10px 14px;background:#0F172A;display:flex;gap:10px;justify-content:center;align-items:center;font-size:13px;color:#E2E8F0">
        <span style="opacity:.7">Aperçu du document</span>
        <button onclick="window.print()" style="background:#0F766E;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-weight:600;font-size:13px;cursor:pointer">Imprimer / Enregistrer en PDF</button>
        <span style="opacity:.6">Astuce : choisissez « Enregistrer au format PDF » dans la fenêtre d’impression.</span>
      </div>`;
    return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — BATIYO</title>
<style>${styles()}</style>
</head><body>${content}${actions}</body></html>`;
  }

  /* --------------------- Ouverture / impression / export ------------------ */
  async function openPreview(html, opts) {
    const o = opts || {};
    /* Ouvrir la fenêtre pendant le geste utilisateur : après un await, les
       navigateurs mobiles bloquent souvent les fenêtres comme popups. */
    let win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }
    if (o.documentType && o.documentId && B.entitlementService) {
      const allowed = await B.entitlementService.requireDocumentExport(o.documentType, { id: o.documentId });
      if (!allowed) {
        if (win && !win.closed) win.close();
        return { ok: false, reason: 'subscription_required' };
      }
    }
    /* Aperçu autonome : le bouton Imprimer / Enregistrer en PDF fonctionne
       sans connexion, puisque le HTML et les données sont déjà sur l'appareil. */
    if (win && win.document) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      return { ok: true, mode: 'window' };
    }
    /* Repli hors ligne si les popups sont bloquées : garder un fichier lisible
       localement, que l'utilisateur peut ouvrir puis imprimer en PDF. */
    const ok = B.download((o.filename || 'batiyo-document') + '.html', html, 'text/html;charset=utf-8');
    return { ok: ok, mode: 'download_html' };
  }

  /* Partage : message + lien WhatsApp (#41, #214) — aucune API WhatsApp */
  function shareMessage(entity, doc) {
    const business = B.session.business();
    const client = B.clientService.get(doc.client_id);
    const label = entity === 'quote' ? 'devis' : 'facture';
    const amount = B.money(doc.total);
    let msg = 'Bonjour' + (client ? ' ' + client.name : '') + ', ';
    msg += 'veuillez trouver ci-joint votre ' + label + ' BATIYO ' + (doc.number || '') + ' d’un montant de ' + amount + '. ';
    msg += 'Merci pour votre confiance.';
    if (business && business.name) msg += '\n\n' + business.name + (business.phone ? ' — ' + business.phone : '');
    return msg;
  }

  B.pdf = {
    quoteHTML: quoteHTML,
    invoiceHTML: invoiceHTML,
    page: page,
    openPreview: openPreview,
    shareMessage: shareMessage,
    previewQuote: function (quote, opts) { return openPreview(quoteHTML(quote, opts), { filename: (quote.number || 'devis'), documentType: 'quote', documentId: quote.id }); },
    previewInvoice: function (invoice, opts) { return openPreview(invoiceHTML(invoice, opts), { filename: (invoice.number || 'facture'), documentType: 'invoice', documentId: invoice.id }); },
    /* Export CSV préparé (#137) */
    csv: function (filename, rows, headers) {
      const lines = [headers.join(';')].concat(rows.map(function (r) {
        return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';');
      }));
      return B.download(filename, '\ufeff' + lines.join('\n'), 'text/csv;charset=utf-8');
    }
  };
})(globalThis.BATIYO = globalThis.BATIYO || {});
