// ── Company Settings (finance feature) ────────────────────
// NTN and Destination per company — triggered from the Jobs toolbar
// button, not a Reports card. Auto-fills on every job card for that
// company (companyInfoLine, matched by job.client).
function openCompanySettings() {
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <h2>Company Settings</h2>
    <div id="company-settings-list">Loading&hellip;</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Close</button>
      ${hasPerm('rpt_sale_report_company', 'yes') ? '<button class="btn btn-primary" onclick="openCompanySettingRowModal()">+ Add Company</button>' : ''}
    </div>
  </div>`);
  loadCompanySettings().then(renderCompanySettingsList);
}
function renderCompanySettingsList() {
  const el = document.getElementById('company-settings-list');
  if (!el) return; // modal already closed
  const rows = [...companySettings].sort((a, b) => String(a.company).localeCompare(String(b.company)));
  el.innerHTML = rows.length
    ? `<table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#f3f4f6;">
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);">Company</th>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);">NTN</th>
          <th style="text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);">Destination</th>
          <th style="padding:6px 8px;border-bottom:1px solid var(--border);"></th>
        </tr></thead>
        <tbody>${rows.map(c => `<tr>
          <td style="padding:6px 8px;">${esc(c.company)}</td>
          <td style="padding:6px 8px;">${esc(c.ntn || '')}</td>
          <td style="padding:6px 8px;">${esc(c.destination || '')}</td>
          <td style="padding:6px 8px;text-align:center;white-space:nowrap;">${hasPerm('rpt_sale_report_company', 'yes') ? `
            <button class="btn btn-sm" onclick="openCompanySettingRowModal(${c.id})">Edit</button>
            <button class="btn btn-sm btn-danger" onclick="deleteCompanySetting(${c.id})">Delete</button>` : ''}
          </td>
        </tr>`).join('')}</tbody>
      </table>`
    : `<div style="text-align:center;color:var(--text3);font-style:italic;padding:16px;">No companies set up yet.</div>`;
}
function openCompanySettingRowModal(id) {
  const row = id ? companySettings.find(c => c.id === id) : null;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>${row ? 'Edit' : 'Add'} Company Settings</h2>
    <div class="form-group"><label class="form-label">Company Name *</label>
      <select id="cs-modal-company-select" onchange="document.getElementById('cs-modal-company').value=this.value" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;margin-bottom:6px;">
        <option value="">&mdash; Pick from existing companies, or type below &mdash;</option>
        ${clientCompanyOptions('')}
      </select>
      <input type="text" id="cs-modal-company" value="${row ? esc(row.company) : ''}" placeholder="e.g. Fenbro">
    </div>
    <div class="form-group"><label class="form-label">NTN</label><input type="text" id="cs-modal-ntn" value="${row ? esc(row.ntn || '') : ''}" placeholder="e.g. 1234567-8"></div>
    <div class="form-group"><label class="form-label">Destination</label><input type="text" id="cs-modal-destination" value="${row ? esc(row.destination || '') : ''}" placeholder="e.g. Karachi"></div>
    <div class="modal-actions">
      <button class="btn" onclick="openCompanySettings()">Cancel</button>
      <button class="btn btn-primary" onclick="saveCompanySetting(${id || 'null'})">${row ? 'Save' : 'Add'}</button>
    </div>
  </div>`);
}
async function saveCompanySetting(id) {
  const company = ((document.getElementById('cs-modal-company')||{}).value || '').trim();
  const ntn = ((document.getElementById('cs-modal-ntn')||{}).value || '').trim();
  const destination = ((document.getElementById('cs-modal-destination')||{}).value || '').trim();
  if (!company) { await alertDialog({ title: 'Enter a company name', kind: 'warn' }); return; }
  showSaving(true);
  try {
    if (id) await api('PUT', `/api/company-settings/${id}`, { company, ntn, destination });
    else    await api('POST', '/api/company-settings', { company, ntn, destination });
    await loadCompanySettings();
    render();
    if (document.getElementById('sr-content')) renderSaleReport();
    notify('Company Settings saved');
    openCompanySettings();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteCompanySetting(id) {
  const row = companySettings.find(c => c.id === id);
  const ok = await confirmDialog({
    title: `Delete settings for "${row ? row.company : 'this company'}"?`,
    message: "NTN and Destination will stop showing on that company's job cards.",
    danger: true, confirmText: 'Delete',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/company-settings/${id}`);
    await loadCompanySettings();
    render();
    if (document.getElementById('sr-content')) renderSaleReport();
    notify('Company Settings deleted');
    openCompanySettings();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Internal tiles get the same box, smaller (owner, 2026-10-01): pass
// { small: true } with clientPreview false.
function clientDeliveriesBreakdown(j, clientPreview, opts) {
  const small = !!(opts && opts.small);
  if (!clientPreview && !small) return '';
  const list = Array.isArray(j && j.deliveries) ? j.deliveries : [];
  if (!list.length) return '';
  const booked = parseFloat(String((j && j.qty) || '').replace(/[^0-9.\-]/g, '')) || 0;
  const shipped = totalDeliveredCartons(j);
  const remaining = booked ? Math.max(0, booked - shipped) : 0;
  // Newest first, capped to the latest 3 by default — with many shipments
  // over time (mill-quantity buffer stock etc.) the client shouldn't have
  // to scroll a growing wall of history. Nothing is deleted, just
  // collapsed behind a "Show all" toggle.
  const sorted = [...list].map((d, i) => ({ d, i })).sort((a, b) => {
    const ta = a.d && a.d.date ? new Date(a.d.date).getTime() : 0;
    const tb = b.d && b.d.date ? new Date(b.d.date).getTime() : 0;
    return tb - ta;
  });
  const VISIBLE = 3;
  const renderRow = ({ d }) => {
    const ct = d.cartons ? Number(String(d.cartons).replace(/[^0-9.\-]/g, '')).toLocaleString() + ' cartons' : '';
    const dt = d.date ? esc(fmtDMY(d.date) || d.date) : '';
    const refBits = [d.po_no && ('PO ' + esc(d.po_no)), d.batch_no && ('Batch ' + esc(d.batch_no))].filter(Boolean).join(' · ');
    // Linked-delivery tag — client thinks in PO/Batch numbers, not internal
    // E-job ids. Read PO/Batch from the partner's delivery entry (entered per
    // shipment in the modal) rather than the job-level ref/bno default.
    let linkedLine = '';
    if (d.linked_job_id) {
      const partner = resolveJobForClient(d.linked_job_id);
      // Find partner's delivery entry that links back to this job on the same date
      let pd = null;
      if (partner && Array.isArray(partner.deliveries)) {
        pd = partner.deliveries.find(x => x && String(x.linked_job_id) === String(j.id) && x.date === d.date);
      }
      // PO/Batch: delivery-entry values first, fall back to job-level ref/bno
      const partnerPo  = (pd && pd.po_no)   ? esc(pd.po_no)   : (partner && partner.ref ? esc(partner.ref)  : '');
      const partnerBno = (pd && pd.batch_no) ? esc(pd.batch_no): (partner && partner.bno ? esc(partner.bno)  : '');
      const partnerCartons = pd ? (parseFloat(String(pd.cartons || '').replace(/[^0-9.]/g, '')) || 0) : 0;
      const thisCartons    = parseFloat(String(d.cartons || '').replace(/[^0-9.]/g, '')) || 0;
      const totalCartons   = thisCartons + partnerCartons;
      const partnerRef = [partnerPo && ('PO ' + partnerPo), partnerBno && ('Batch ' + partnerBno)].filter(Boolean).join(' \xb7 ');
      linkedLine = `<div style="color:#7c3aed;font-size:11px;font-weight:600;margin-top:1px;">Combined shipment${partnerRef ? ' with ' + partnerRef : ''}${totalCartons ? ' — ' + totalCartons.toLocaleString() + ' cartons total' : ''}</div>`;
    }
    return `<div style="padding:2px 0;">
      <div style="display:flex;justify-content:space-between;gap:8px;">
        <span style="color:var(--text2);">${dt}${refBits ? ' <span style="color:var(--text3);">· ' + refBits + '</span>' : ''}</span>
        <span style="font-weight:600;">${ct}</span>
      </div>
      ${linkedLine}
    </div>`;
  };
  const visibleRows = sorted.slice(0, VISIBLE).map(renderRow).join('');
  const hiddenRows = sorted.slice(VISIBLE).map(renderRow).join('');
  const moreId = `${small ? 'tile' : 'client'}-ship-more-${j.id}`;
  const rows = hiddenRows
    ? `${visibleRows}
       <div id="${moreId}" style="display:none;">${hiddenRows}</div>
       <div style="text-align:center;margin-top:4px;">
         <button type="button" onclick="event.stopPropagation();const m=document.getElementById('${moreId}');const b=this;const open=m.style.display!=='none';m.style.display=open?'none':'block';b.textContent=open?'Show all shipments (${sorted.length})':'Show fewer';" style="background:none;border:none;color:#9a3412;font-size:11px;font-weight:700;text-decoration:underline;cursor:pointer;padding:2px;">Show all shipments (${sorted.length})</button>
       </div>`
    : visibleRows;
  const footer = booked
    ? `<div style="display:flex;justify-content:space-between;gap:8px;padding-top:4px;margin-top:4px;border-top:1px solid #e5e7eb;font-weight:700;">
        <span>Total shipped</span>
        <span>${shipped.toLocaleString()} / ${booked.toLocaleString()} cartons${remaining ? ' &nbsp; (' + remaining.toLocaleString() + ' left)' : ''}</span>
      </div>`
    : `<div style="display:flex;justify-content:space-between;gap:8px;padding-top:4px;margin-top:4px;border-top:1px solid #e5e7eb;font-weight:700;">
        <span>Total shipped</span><span>${shipped.toLocaleString()} cartons</span>
      </div>`;
  return `<div class="tile-shipments" style="margin-top:6px;padding:${small ? '5px 8px' : '8px 10px'};background:#dcfce7;border:1px solid #22c55e;border-radius:8px;font-size:${small ? '11px' : '12px'};line-height:1.3;">
    <div style="font-size:${small ? '9px' : '10px'};text-transform:uppercase;letter-spacing:0.4px;color:#9a3412;font-weight:700;margin-bottom:${small ? '2px' : '4px'};">Shipments</div>
    ${rows}
    ${footer}
  </div>`;
}

// Fills the Challan No. field with the actual upcoming DC number as soon
// as a shade card's job card opens, so the PM sees it before delivering
// instead of just a "will be auto-filled" hint. Read-only peek — doesn't
// claim the number; the real, atomic assignment still happens server-
// side in POST /deliveries when this field is submitted blank OR (as it
// normally will be here) already carrying the very number that gets
// assigned. Only writes in if the field exists (delivery form showing)
// and is still empty (never overwrite something the PM already typed).
async function prefillNextShadeCardDc() {
  const el = document.getElementById('shade-dc') || document.getElementById('deliv-notes');
  if (!el || el.value.trim()) return;
  try {
    const { next } = await api('GET', '/api/shade-card-dc/peek');
    if (!el.isConnected || el.value.trim()) return;
    el.value = `DC-${String(next).padStart(2, '0')}`;
  } catch (e) { /* silent — field just stays blank, server still auto-assigns on submit */ }
}

async function recordDelivery(jobId) {
  const cartons = ((document.getElementById('deliv-cartons')||{}).value || '').trim();
  const date    = ((document.getElementById('deliv-date')||{}).value || '').trim();
  const notes   = ((document.getElementById('deliv-notes')||{}).value || '').trim();
  const poNo    = ((document.getElementById('deliv-po')||{}).value    || '').trim();
  const batchNo = ((document.getElementById('deliv-batch')||{}).value || '').trim();
  const fbrNo   = ((document.getElementById('deliv-fbr')||{}).value   || '').trim();
  const msiNo   = ((document.getElementById('deliv-msi')||{}).value   || '').trim();
  const cpEl    = document.getElementById('deliv-cartons-packets');
  const cpStr   = ((cpEl||{}).value || '').trim();
  const lpEl    = document.getElementById('deliv-loose-packets');
  const lpStr   = ((lpEl||{}).value || '').trim();
  const cartonsN = parseFloat(cartons);
  if (!Number.isFinite(cartonsN) || cartonsN <= 0) { await alertDialog({ title: 'Enter delivery cartons', kind: 'warn' }); return; }
  if (!date) { await alertDialog({ title: 'Pick a delivery date', kind: 'warn' }); return; }
  // Which shipper cartons went (owner, 2026-11-30): "1200x4" and the loose "750x1".
  for (const t of [cpStr, lpStr]) if (t && !shipperTextOk(t)) { await alertDialog({ title: 'Carton Shipper: write it like 1200x4', message: `"${t}" can't be read. Qty in each carton x cartons - two kinds: 1200x4 + 1000x2.`, kind: 'warn' }); return; }
  // Rate / Sale Tax inputs only exist for holders of job_btn_pricing (see
  // deliveriesSectionFinance); for everyone else these ride along undefined.
  const rateEl = document.getElementById('deliv-rate');
  const taxEl  = document.getElementById('deliv-tax');
  let rate, taxPct;
  if (rateEl || taxEl) {
    const rateStr = ((rateEl||{}).value || '').trim();
    const taxStr  = ((taxEl||{}).value  || '').trim();
    rate = rateStr === '' ? null : parseFloat(rateStr);
    if (rate !== null && (!Number.isFinite(rate) || rate < 0)) { await alertDialog({ title: 'Rate must be a non-negative number', kind: 'warn' }); return; }
    taxPct = parseFloat(taxStr);
    if (!Number.isFinite(taxPct) || taxPct < 0) { await alertDialog({ title: 'Sale Tax % must be a non-negative number', kind: 'warn' }); return; }
  }
  showSaving(true);
  try {
    // Server keeps delqty in sync as the running sum of cartons. PO No.
    // and Batch No. ride per-entry so the Jobs Report can join every
    // shipment's PO / batch across a job that was split.
    const body = { cartons, date, notes, po_no: poNo, batch_no: batchNo, fbr_no: fbrNo, msi_no: msiNo };
    if (rateEl || taxEl) { body.rate = rate; body.tax_pct = taxPct; }
    // Carton Shipper is saved ON this shipment (owner, 2026-10-08) - it used
    // to be one job figure, so each new shipment overwrote the earlier ones.
    if (cpEl) {
      body.shipper_lines = cpStr; body.loose_lines = lpStr;
      body.cartons_packets = (cpStr || lpStr) ? shipperTextCount(cpStr) + shipperTextCount(lpStr) : null;
    }
    const updated = await api('POST', `/api/jobs/${jobId}/deliveries`, body);
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    const place = captureJobEditPlace();
    closeModal(); render(); notify('Delivery recorded' + deliveryPendingNote(jobs.find(x => x.id === jobId)));
    setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Inline-edit one already-recorded delivery's field — PO No., Batch No.,
// E-FBR No., MSI No., Invoice No., or Cartons — auto-saves on change, no
// separate save step. Used by the job card's Deliveries ledger table and
// the Sale Report table. A cartons edit recomputes delqty/stage on the
// server (see the PATCH route), so the whole job can change shape, not
// just this one field. Re-renders the job card in place so the edited
// value + any dependent view (e.g. Sale Report row) stays in sync without
// a full reload.
// Save the job's Cartons/Packets override (blank clears it, falling back
// to the Pasting station's own figure). Job-level, so it moves every
// shipment row for this job at once — same shape as a Rate edit.
async function saveCartonsPackets(jobId, valueStr) {
  const raw = String(valueStr == null ? '' : valueStr).trim();
  if (raw !== '') {
    const n = parseFloat(raw.replace(/[^0-9.\-]/g, ''));
    if (!Number.isFinite(n) || n < 0) { notify('Carton Shipper must be a positive number'); render(); return; }
  }
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${jobId}/cartons-packets`, { cartons_packets: raw === '' ? null : raw });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    notify('Saved');
    if (document.querySelector('.job-edit-modal')) {
      const place = captureJobEditPlace();
      render();
      setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
    }
    if (document.getElementById('sr-content')) renderSaleReport();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Saving one field of a recorded delivery rebuilds the whole job card -
// cartons drive the running total, the stage and every money figure, so the
// card genuinely has to be redrawn. But a rebuilt card starts scrolled to the
// top with nothing focused, so tabbing out of a field threw the user back to
// the top of a long card and they had to scroll down and find their place
// again. Capture where they were, put it back after the rebuild.
function captureJobEditPlace() {
  const modal = document.querySelector('.job-edit-modal');
  if (!modal) return null;
  const overlay = document.getElementById('overlay');
  const a = document.activeElement;
  return {
    top: modal.scrollTop,                       // .modal is the scroller (max-height:90vh)
    overlayTop: overlay ? overlay.scrollTop : 0, // .overlay scrolls too in the Adjust layout
    key: (a && a.dataset && a.dataset.dk) || null,
    sel: (a && typeof a.selectionStart === 'number') ? [a.selectionStart, a.selectionEnd] : null,
  };
}
function restoreJobEditPlace(p) {
  if (!p) return;
  const modal = document.querySelector('.job-edit-modal');
  if (!modal) return;
  modal.scrollTop = p.top;
  const overlay = document.getElementById('overlay');
  if (overlay) overlay.scrollTop = p.overlayTop;
  if (!p.key) return;
  // Same field, in the rebuilt card. data-dk is "<delivery index>:<field>".
  const el = modal.querySelector('[data-dk="' + p.key + '"]');
  if (!el) return;
  // preventScroll: focusing must not undo the scroll position just restored.
  try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  if (p.sel && typeof el.setSelectionRange === 'function') {
    try { el.setSelectionRange(p.sel[0], p.sel[1]); } catch (e) { /* number inputs refuse */ }
  }
}

// Sale Report Packets box -> the shipment's Unit Carton Qty (rounded to a
// whole carton). Blank clears the typed UC, back to the calculation.
async function saveShipmentPackets(jobId, index, valueStr, perUc) {
  const t = String(valueStr).replace(/,/g, '').trim();
  if (t === '') return saveDeliveryEntryField(jobId, index, 'uc_qty', '');
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || !(perUc > 0)) { await alertDialog({ title: 'Enter a valid number', message: 'Or leave it blank for the calculated figure.', kind: 'warn' }); renderSaleReport(); return; }
  return saveDeliveryEntryField(jobId, index, 'uc_qty', String(Math.round(n / perUc)));
}

async function saveDeliveryEntryField(jobId, index, field, valueStr) {
  if (field === 'cartons') {
    const n = parseFloat(String(valueStr).replace(/[^0-9.\-]/g, ''));
    if (!Number.isFinite(n) || n <= 0) { notify('Cartons must be a positive number'); render(); return; }
  }
  if ((field === 'shipper_lines' || field === 'loose_lines') && String(valueStr).trim() && !shipperTextOk(valueStr)) {
    await alertDialog({ title: 'Carton Shipper: write it like 1200x4', message: `"${valueStr}" can't be read. Qty in each carton x cartons - two kinds: 1200x4 + 1000x2.`, kind: 'warn' });
    if (document.querySelector('.job-edit-modal')) { const place = captureJobEditPlace(); render(); setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50); }
    return;
  }
  if (field === 'uc_qty' || field === 'wastage_qty' || field === 'cartons_packets') {
    const t = String(valueStr).replace(/,/g, '').trim();
    const n = t === '' ? null : Number(t);
    if (n !== null && (!Number.isFinite(n) || n < 0)) { await alertDialog({ title: 'Enter a valid number', message: 'Or leave it blank for the calculated figure.', kind: 'warn' }); renderSaleReport(); return; }
  }
  if (field === 'rate' || field === 'tax_pct') {
    const t = String(valueStr).trim();
    const n = t === '' ? null : Number(t);
    if ((n !== null && (!Number.isFinite(n) || n < 0)) || (field === 'tax_pct' && n === null)) { await alertDialog({ title: 'Enter a valid number', kind: 'warn' }); return; }
  }
  const histKey = (field === 'rate' || field === 'tax_pct') && document.getElementById('products-grid') && __productGroupsCache.length
    ? (() => { const jb = jobs.find(x => x.id === jobId); return jb ? resolveProductKey(String(jb.name || '').trim()).key : null; })()
    : null;
  showSaving(true);
  try {
    const updated = await apiWithReason('PATCH', `/api/jobs/${jobId}/deliveries/${index}`, { field, value: valueStr });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    notify('Saved');
    if (document.querySelector('.job-edit-modal')) {
      const place = captureJobEditPlace();
      render();
      setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
    }
    if (histKey) {
      renderProductsTab();
      const idx = __productGroupsCache.findIndex(g => g.key === histKey);
      if (idx >= 0) openProductHistoryModal(idx); else closeModal();
    }
    if (document.getElementById('sr-content')) renderSaleReport();
  } catch (e) {
    notify(e.cancelled ? e.message : 'Error: ' + e.message);
    // put the typed value back to what is saved
    if (e.cancelled && document.getElementById('sr-content')) renderSaleReport();
  }
  showSaving(false);
}

// The Record Delivery form saves itself. Whoever fills it in never presses
// anything: every field writes straight to the job's delivery_draft, so the
// half-filled form survives closing the card, and the person who actually
// records the shipment opens it already filled in.
//
// Deliberately does NOT re-render the card. A draft changes no total, no stage
// and no money figure, so there is nothing on the card to redraw - and a
// rebuild here would throw the typist back to the top of the card between
// every field, which is exactly the thing that had to be fixed for the
// recorded-delivery rows.
const DELIVERY_DRAFT_INPUTS = [
  ['deliv-cartons',         'cartons'],
  ['deliv-cartons-packets', 'cartons_packets'],
  ['deliv-loose-packets',   'loose_packets'],
  ['deliv-date',            'date'],
  ['deliv-po',              'po_no'],
  ['deliv-batch',           'batch_no'],
  ['deliv-fbr',             'efbr_no'],
  ['deliv-msi',             'msi_no'],
  ['deliv-notes',           'invoice_no'],
  ['deliv-rate',            'rate'],
  ['deliv-tax',             'tax_pct'],
];
// PM: Save beside Record Delivery (owner, 2026-11-25) - the delivery details typed are saved (nothing is recorded)
// and the job gets PM ✓. The PM check comes only from the PM: this, or the tick on the job.
async function savePmDeliveryDetails(jobId) {
  // The invoicing boxes are on the form only for whoever may fill them (the finance layout).
  const fields = [['deliv-cartons', 'cartons'], ['deliv-cartons-packets', 'cartons_packets'], ['deliv-loose-packets', 'loose_packets'], ['deliv-date', 'date'], ['deliv-po', 'po_no'], ['deliv-batch', 'batch_no'], ['deliv-notes', 'invoice_no'],
    ['deliv-fbr', 'efbr_no'], ['deliv-msi', 'msi_no'], ['deliv-rate', 'rate'], ['deliv-tax', 'tax_pct']];
  showSaving(true);
  try {
    for (const [elId, field] of fields) {
      const el = document.getElementById(elId);
      if (!el || el.readOnly) continue;
      const updated = await api('PATCH', `/api/jobs/${jobId}/delivery-draft`, { field, value: el.value });
      const ix = jobs.findIndex(x => x.id === jobId);
      if (ix >= 0 && updated) jobs[ix] = updated;
    }
    const upd = await api('POST', `/api/jobs/${jobId}/pm-check`, { checked: true });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0 && upd) jobs[ix] = { ...jobs[ix], ...upd };
    flashDeliveryDraftSaved('saved');
    notify(`Saved · E-${jobId} is in Billing`);
    renderStats(); renderJobs();
  } catch (e) { notify('Not saved: ' + e.message); flashDeliveryDraftSaved('failed: ' + e.message); }
  showSaving(false);
}
async function saveDeliveryDraft(jobId, field, value) {
  try {
    const updated = await api('PATCH', `/api/jobs/${jobId}/delivery-draft`, { field, value });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;   // kept in memory; the card is NOT redrawn
    flashDeliveryDraftSaved('saved');
  } catch (e) {
    flashDeliveryDraftSaved('failed: ' + e.message);
  }
}
// A quiet line under the form rather than a toast: this fires on every field,
// and ten toasts while filling one shipment would be noise.
let _deliveryDraftFlash = null;
function flashDeliveryDraftSaved(state) {
  const el = document.getElementById('deliv-draft-state');
  if (!el) return;
  const failed = state !== 'saved';
  el.textContent = failed ? 'Not saved \u2014 ' + state : 'Saved';
  el.style.color = failed ? '#A32D2D' : '#166534';
  el.style.opacity = '1';
  clearTimeout(_deliveryDraftFlash);
  // A failure stays up; a success fades, having served its purpose.
  if (!failed) _deliveryDraftFlash = setTimeout(() => { el.style.opacity = '0'; }, 2000);
}

// Station Manager equivalent of recordDelivery() — same form (see
// deliveriesSection's managerMode branch), but posts through the
// PIN-verified manager-deliver endpoint instead of the normal one, since
// the shared Station terminal's session isn't necessarily logged in
// with delivery_write. Shade-card only, enforced again server-side.
async function recordDeliveryManager(jobId) {
  if (!stationOperator) return;
  const cartons = ((document.getElementById('deliv-cartons')||{}).value || '').trim();
  const date    = ((document.getElementById('deliv-date')||{}).value || '').trim();
  const notes   = ((document.getElementById('deliv-notes')||{}).value || '').trim();
  const poNo    = ((document.getElementById('deliv-po')||{}).value    || '').trim();
  const batchNo = ((document.getElementById('deliv-batch')||{}).value || '').trim();
  const cartonsN = parseFloat(cartons);
  if (!Number.isFinite(cartonsN) || cartonsN <= 0) { await alertDialog({ title: 'Enter delivery cartons', kind: 'warn' }); return; }
  if (!date) { await alertDialog({ title: 'Pick a delivery date', kind: 'warn' }); return; }
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${jobId}/manager-deliver`, { pin: stationOperator.pin, cartons, date, notes, po_no: poNo, batch_no: batchNo });
    jobs = jobs.map(x => x.id === jobId ? { ...x, ...updated } : x);
    closeModal();
    stationRender();
    notify('Delivery recorded' + deliveryPendingNote(jobs.find(x => x.id === jobId)));
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

async function removeDelivery(jobId, index) {
  const ok = await confirmDialog({
    title: 'Remove this delivery entry?',
    message: 'This corrects the running total. If the job was marked Delivered and this drop brings it below the booked qty, it will move back to Ready to Deliver.',
    danger: true,
    confirmText: 'Remove',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await apiWithReason('DELETE', `/api/jobs/${jobId}/deliveries/${index}`);
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    const place = captureJobEditPlace();
    closeModal(); render(); notify('Delivery entry removed');
    setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
  } catch (e) { notify(e.cancelled ? e.message : 'Error: ' + e.message); }
  showSaving(false);
}

