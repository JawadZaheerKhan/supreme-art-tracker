// ── Bulk Imports actions ─────────────────────────────────────
// Receive Selected — opens a single dialog with a per-row qty input (default
// = booked qty). On confirm we POST each /receive sequentially so the server
// can fail fast if anything's off, and the user gets a clean total at the end.
// Capture the per-row qty inputs from the bulk-receive dialog, then close it.
// The dialog DOM is wiped by dlgClose, so we stash values on window first.
function bulkRecvConfirm(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const el = document.getElementById('recv-qty-' + i);
    out.push(el ? el.value : '');
  }
  window._bulkRecvQtys = out;
  const dEl = document.getElementById('recv-bulk-date');
  window._bulkRecvDate = dEl ? String(dEl.value || '').trim() : '';
  dlgClose(true);
}

async function bulkReceiveImports() {
  const ids = [...importsBulkSel];
  const rows = ids.map(id => importsCache.find(i => i.id === id)).filter(i => i && (i.status === 'pending' || i.status === 'partial'));
  if (!rows.length) { notify('No pending rows selected.'); return; }
  // Build per-row qty body — table inside the branded dialog. Default qty is
  // whatever's still outstanding (booked − already received), so a partial
  // row defaults to the remainder rather than the full booked amount.
  const bodyHtml = `
    <table class="recv-qty-table">
      <thead><tr><th>Paper · Size · GSM · Brand</th><th style="text-align:right;">Booked</th><th>Receive</th></tr></thead>
      <tbody>
        ${rows.map((r, idx) => {
          const lbl = [r.paper_type, r.size, r.gsm && (r.gsm + 'gsm'), r.brand].filter(Boolean).map(esc).join(' · ');
          const unit = packetUnitLabel(r.paper_type).toLowerCase();
          const already = parseFloat(r.received_packets) || 0;
          const remaining = Math.max(0, (+r.packets) - already);
          const bookedLabel = already > 0
            ? `${(+r.packets).toLocaleString()} ${unit} <span style="color:var(--text2);">(${already.toLocaleString()} recv'd)</span>`
            : `${(+r.packets).toLocaleString()} ${unit}`;
          return `<tr>
            <td>${lbl}</td>
            <td style="text-align:right;">${bookedLabel}</td>
            <td class="col-qty"><input type="number" step="0.01" min="0" id="recv-qty-${idx}" value="${remaining}"></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    <div style="margin-top:10px;text-align:left;">${stockEntryDateHtml('recv-bulk-date')}</div>
  `;
  const buttons = `
    <button class="btn" onclick="dlgClose(false)">Cancel</button>
    <button class="btn bf-stockin" onclick="bulkRecvConfirm(${rows.length})">Receive All</button>`;
  const html = _dialogTpl({
    kind: 'confirm',
    icon: '&#10003;',
    iconBg: '#dcfce7',
    iconColor: '#166534',
    title: `Receive ${rows.length} import${rows.length===1?'':'s'}?`,
    message: '',
    body: bodyHtml,
    buttons,
  });
  const confirmed = await _showDialog(html, 'confirm', '#recv-qty-0');
  if (!confirmed) return;
  const finalQtys = (window._bulkRecvQtys || []).slice();
  window._bulkRecvQtys = null;
  const pickedDate = window._bulkRecvDate || '';
  window._bulkRecvDate = null;
  const todayIso = localDateISO();
  if (pickedDate && pickedDate > todayIso) {
    await alertDialog({ title: 'Entry date is in the future', message: 'Nothing was received. Pick today or an earlier day.', kind: 'warn' });
    return;
  }
  const bulkEntryDate = (pickedDate && pickedDate !== todayIso) ? pickedDate : null;
  let ok = 0, failed = 0;
  showSaving(true);
  for (let i = 0; i < rows.length; i++) {
    const qty = parseFloat(finalQtys[i]);
    if (!Number.isFinite(qty) || qty <= 0) continue; // skip
    try {
      await api('POST', `/api/imports/${rows[i].id}/receive`, { packets: qty, entry_date: bulkEntryDate });
      ok++;
    } catch (e) { failed++; console.error('Receive failed for', rows[i].id, e); }
  }
  showSaving(false);
  importsBulkSel.clear();
  await loadInventory();
  await loadImports();
  renderImportsTable();
  notify(`Received ${ok}${failed?` · ${failed} failed`:''}`);
}

async function bulkCancelImports() {
  const ids = [...importsBulkSel];
  const rows = ids.map(id => importsCache.find(i => i.id === id)).filter(i => i && (i.status === 'pending' || i.status === 'partial'));
  if (!rows.length) { notify('No pending rows selected.'); return; }
  const nPartial = rows.filter(r => r.status === 'partial').length;
  const ok = await confirmDialog({
    title: `Cancel ${rows.length} import${rows.length===1?'':'s'}?`,
    message: 'Pending ones move to the Cancelled tab. No stock is touched (they hadn\'t arrived yet).'
      + (nPartial ? `\n\n${nPartial} partly received: closed instead - what arrived stays in stock, the rest is not coming (shows as Received).` : ''),
    danger: true,
    confirmText: 'Cancel them',
    cancelText: 'Keep',
  });
  if (!ok) return;
  let good = 0, failed = 0;
  showSaving(true);
  for (const r of rows) {
    try { await api('POST', `/api/imports/${r.id}/cancel`); good++; }
    catch (e) { failed++; console.error('Cancel failed for', r.id, e); }
  }
  showSaving(false);
  importsBulkSel.clear();
  await loadImports();
  renderImportsTable();
  notify(`Cancelled ${good}${failed?` · ${failed} failed`:''}`);
}

async function bulkDeleteImports() {
  if (!(isSuperAdmin() || hasPerm('rpt_btn_delete_history'))) { notify('Delete from History is not on for your role.'); return; }
  const ids = [...importsBulkSel];
  const rows = ids.map(id => importsCache.find(i => i.id === id)).filter(i => i && i.status !== 'received');
  if (!rows.length) { notify('Nothing deletable selected (received rows must be reversed first).'); return; }
  const ok = await confirmDialog({
    title: `Move ${rows.length} import row${rows.length===1?'':'s'} to Archive?`,
    message: 'They\'ll stay in the Archive, where an admin can restore them. (Received rows are skipped — reverse them from the inventory ledger instead.)',
    danger: true,
    confirmText: 'Move to Archive',
  });
  if (!ok) return;
  let good = 0, failed = 0;
  showSaving(true);
  for (const r of rows) {
    try { await api('DELETE', `/api/imports/${r.id}`); good++; }
    catch (e) { failed++; console.error('Delete failed for', r.id, e); }
  }
  showSaving(false);
  importsBulkSel.clear();
  await loadImports();
  renderImportsTable();
  notify(`Deleted ${good}${failed?` · ${failed} failed`:''}`);
}

function setDateRange(v) {
  filterDateRange = v;
  const custom = document.getElementById('date-custom');
  custom.style.display = v === 'custom' ? 'inline-flex' : 'none';
  if (v !== 'custom') { filterDateFrom = ''; filterDateTo = ''; }
  renderJobs();
}
function setDateCustom() {
  filterDateFrom = document.getElementById('date-from').value;
  filterDateTo = document.getElementById('date-to').value;
  renderJobs();
}

