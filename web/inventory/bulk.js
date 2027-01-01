// ── Bulk Stock In (search-based) ─────────────────────────────
// Each row picks an existing inventory item via a typeable search
// combo (same UX as the job card's paper picker). No per-row
// paper_type / size / gsm / brand columns — the item carries all of
// that. To add a genuinely new paper, use "+ Add Paper" from the
// inventory tab first; bulk-in is intentionally match-only so nobody
// accidentally spawns duplicate items via typos.
let bulkRowSeq = 0;
// Renders a per-row typeable combo. prefix is 'bulk' (stock-in) or
// 'bulkout' (stock-out); idx is the row's monotonic counter. The
// hidden input keeps class="{prefix}-item" so saveBulkStockIn/Out
// keep working with tr.querySelector('.{prefix}-item'). positiveOnly
// hides zero-balance items - no longer used by Stock Out (Bulk): a paper at
// zero that a job is waiting on must still be pickable there (owner,
// 2026-10-15). Out-of-stock rows show greyed ("out").
function bulkComboRowHtml(prefix, idx, positiveOnly) {
  return `<div class="combo" style="min-width:280px;">
    <input type="text" class="${prefix}-search combo-input"
           id="${prefix}-search-${idx}"
           placeholder="Search paper, size, gsm, brand…"
           autocomplete="off"
           onfocus="bulkComboOpen('${prefix}', ${idx}, ${positiveOnly})"
           oninput="bulkComboFilter('${prefix}', ${idx}, ${positiveOnly})"
           onkeydown="bulkComboKey('${prefix}', ${idx}, event)"
           style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;">
    <input type="hidden" class="${prefix}-item" id="${prefix}-item-${idx}">
    <div class="combo-list" id="${prefix}-list-${idx}" style="display:none;"></div>
  </div>`;
}
function bulkComboOpen(prefix, idx, positiveOnly) {
  const list = document.getElementById(`${prefix}-list-${idx}`);
  if (!list) return;
  list.style.display = 'block';
  bulkComboFilter(prefix, idx, positiveOnly);
}
function bulkComboClose(prefix, idx) {
  const list = document.getElementById(`${prefix}-list-${idx}`);
  if (list) list.style.display = 'none';
}
function bulkComboFilter(prefix, idx, positiveOnly) {
  const input = document.getElementById(`${prefix}-search-${idx}`);
  const list  = document.getElementById(`${prefix}-list-${idx}`);
  if (!input || !list) return;
  const q = (input.value || '').toLowerCase().trim();
  const items = (inventory || []).filter(it => {
    if (positiveOnly && (it.current_balance || 0) <= 0) return false;
    if (!q) return true;
    return searchMatch(`${it.paper_type} ${it.size||''} ${it.gsm||''} ${it.brand||''} ${it.supplier||''}`, q);
  });
  if (!items.length) {
    list.innerHTML = '<div class="combo-empty">No matching paper found</div>';
    return;
  }
  // Same grouping as the job-card combo: (paper_type + size + gsm)
  // clusters brand variants together. Singletons render as a single
  // clickable row; multi-brand groups get a non-clickable header and
  // an indented row per brand.
  const keyOf = (it) => [it.paper_type, it.size || '', it.gsm || ''].join('||');
  const order = [];
  const groups = new Map();
  for (const it of items) {
    const k = keyOf(it);
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    groups.get(k).push(it);
  }
  list.innerHTML = order.map(k => {
    const arr = groups.get(k);
    const rep = arr[0];
    if (arr.length === 1) {
      const bal = (rep.current_balance || 0).toLocaleString();
      const cls = (rep.current_balance || 0) <= 0 ? 'combo-item out' : 'combo-item';
      const label = `${rep.paper_type}${rep.size?' · '+rep.size:''}${rep.gsm?' · '+rep.gsm+'gsm':''}${rep.brand?' · '+rep.brand:''}${rep.supplier?' · '+rep.supplier:''}`;
      return `<div class="${cls}" onclick="bulkComboPick('${prefix}', ${idx}, ${rep.id})">
        <span>${esc(label)}</span>
        <span class="combo-bal">${bal} sheets</span>
      </div>`;
    }
    const totalSheets = arr.reduce((a, it) => a + (it.current_balance || 0), 0);
    const headerLabel = [rep.paper_type, rep.size, rep.gsm && (rep.gsm + 'gsm')].filter(Boolean).map(esc).join(' · ');
    const sorted = [...arr].sort((a, b) => (a.brand || '').localeCompare(b.brand || ''));
    const brandRows = sorted.map(it => {
      const bal = (it.current_balance || 0).toLocaleString();
      const cls = (it.current_balance || 0) <= 0 ? 'combo-item combo-brand-row out' : 'combo-item combo-brand-row';
      const brandText = it.brand
        ? `<b style="text-transform:uppercase;letter-spacing:0.03em;">${esc(it.brand)}</b>`
        : '<span style="font-style:italic;color:var(--text2);">no brand</span>';
      const supplierText = it.supplier ? `<span style="color:var(--text2);"> · ${esc(it.supplier)}</span>` : '';
      return `<div class="${cls}" onclick="bulkComboPick('${prefix}', ${idx}, ${it.id})">
        <span style="padding-left:16px;">${brandText}${supplierText}</span>
        <span class="combo-bal">${bal} sheets</span>
      </div>`;
    }).join('');
    // Group header is clickable — picks the whole paper group without
    // committing to a specific brand. bulkComboPick receives the first
    // brand's id as an anchor but bulkComboRelabelIfGroup rewrites the
    // search label to a brand-neutral one ("... · all brands").
    return `
      <div class="combo-group-head" style="cursor:pointer;" onclick="bulkComboPick('${prefix}', ${idx}, ${rep.id}, true)">
        <span>${headerLabel}<span class="combo-group-tag">${arr.length} brands</span></span>
        <span class="combo-bal" style="font-weight:600;">${totalSheets.toLocaleString()} sheets total</span>
      </div>
      ${brandRows}`;
  }).join('');
}
function bulkComboPick(prefix, idx, itemId, groupPick) {
  const it = inventoryAll.find(x => x.id === itemId);
  if (!it) return;
  const search = document.getElementById(`${prefix}-search-${idx}`);
  const hidden = document.getElementById(`${prefix}-item-${idx}`);
  // Group pick: user clicked the multi-brand group header — show a
  // brand-neutral label ("... · all brands / brand1/brand2") since
  // the per-brand splits below let them deduct from any/all brands.
  let label;
  const members = paperGroupMembers(it);
  if (groupPick && members.length > 1) {
    const brands = members.map(m => (m.brand || '').trim()).filter(Boolean);
    const brandStr = brands.length ? brands.join('/') : 'all brands';
    label = `${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''} · ${brandStr}`;
  } else {
    label = `${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''}${it.brand?' · '+it.brand:''}`;
  }
  if (search) search.value = label;
  if (hidden) { hidden.value = String(itemId); hidden.dataset.group = groupPick && members.length > 1 ? '1' : ''; }
  bulkComboClose(prefix, idx);
  // Re-sync packets↔sheets against the picked item's paper type so
  // the numbers match whatever the user has already typed.
  const syncFn = prefix === 'bulk' ? bulkRowSync : bulkOutRowSync;
  if (typeof syncFn === 'function') syncFn(idx, 'packets');
  if (prefix === 'bulk') bulkInRefreshBatch(idx);
  else bulkOutRefreshBatches(idx);
  // Bulk Stock Out: an offcut paper has its own reasons (owner, 2026-11-11).
  if (prefix === 'bulkout') {
    const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
    const sel = tr && tr.querySelector('.bulkout-reason');
    const want = it.is_offcut ? 'offcut' : 'paper';
    if (sel && sel.dataset.list !== want) {
      sel.innerHTML = stockReasonOptionsHtml(STOCK_OUT_REASONS, it); sel.dataset.list = want;
      if (typeof bulkOutReasonChanged === 'function') bulkOutReasonChanged(idx);
    }
  }
  // For bulkout Job Card rows, refresh the multi-select of matching
  // pending jobs so the user sees only jobs waiting on THIS paper group.
  if (prefix === 'bulkout' && typeof bulkOutRefreshJobsForRow === 'function') {
    bulkOutRefreshJobsForRow(idx);
    // Also refresh brand-split inputs — multi-brand groups get per-brand
    // rows so the user can deduct different amounts from each brand.
    if (typeof bulkOutRefreshBrandSplits === 'function') bulkOutRefreshBrandSplits(idx);
  }
}
function bulkComboKey(prefix, idx, e) {
  if (e.key === 'Escape') { bulkComboClose(prefix, idx); return; }
  if (e.key === 'Enter') {
    e.preventDefault();
    const first = document.querySelector(`#${prefix}-list-${idx} .combo-item`);
    if (first) first.click();
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    const first = document.querySelector(`#${prefix}-list-${idx} .combo-item`);
    if (first) first.classList.add('highlight');
  }
}
// Outside-click closer — attached once at startup, closes any open
// bulk / bulkout combo whose containing .combo doesn't include the
// click target. Same pattern as the paper-combo closer up top.
document.addEventListener('mousedown', (e) => {
  document.querySelectorAll('#bulk-rows .combo-list, #bulkout-rows .combo-list').forEach(list => {
    if (list.style.display === 'none') return;
    const combo = list.parentElement;
    if (combo && !combo.contains(e.target)) list.style.display = 'none';
  });
});
function bulkRowHtml(idx) {
  return `
    <tr data-row="${idx}">
      <td>${bulkComboRowHtml('bulk', idx, false)}</td>
      <td class="col-qty"><input type="number" class="bulk-packets" placeholder="0" min="0" step="any" oninput="bulkRowSync(${idx}, 'packets')"></td>
      <td class="col-qty"><input type="number" class="bulk-qty" placeholder="0" min="1" oninput="bulkRowSync(${idx}, 'sheets')"></td>
      <td class="bulk-reason-cell"></td>
      <td class="bulk-batch-cell"></td>
      <td class="col-del"><button type="button" class="bulk-row-del" onclick="bulkRemoveRow(${idx})" title="Remove row">×</button></td>
    </tr>`;
}
// Sync Packets ↔ Sheets within a single bulk row using the selected
// item's paper type (which determines packet size — 100 for cards, 500
// for reams).
function bulkRowSync(idx, source) {
  const tr = document.querySelector(`#bulk-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const sel = tr.querySelector('.bulk-item');
  const itemId = sel && parseInt(sel.value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  const ps = it ? packetSize(it.paper_type) : 100;
  const packetsEl = tr.querySelector('.bulk-packets');
  const sheetsEl  = tr.querySelector('.bulk-qty');
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    sheetsEl.value = isNaN(p) ? '' : Math.round(p * ps);
  } else if (source === 'sheets') {
    const s = parseFloat(sheetsEl.value);
    packetsEl.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  }
}
function openBulkStockIn() {
  bulkRowSeq = 0;
  const rows = [0, 1, 2].map(() => bulkRowHtml(bulkRowSeq++)).join('');
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Stock In · Bulk</h2>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Challan No. (optional)</label><input type="text" id="bulk-ref" placeholder="e.g. CH-2026-042"></div>
      ${stockEntryDateHtml('bulk-date')}
    </div>
    <div class="form-group"><label class="form-label">Shipment Notes</label><input type="text" id="bulk-notes" placeholder="Optional notes applied to every row"></div>
    <table class="bulk-table" id="bulk-table">
      <thead>
        <tr>
          <th>Paper (search)</th>
          <th style="text-align:right;">Packets / Reams</th>
          <th style="text-align:right;">Sheets</th>
          <th>Reason</th>
          <th>Batch</th>
          <th></th>
        </tr>
      </thead>
      <tbody id="bulk-rows">${rows}</tbody>
    </table>
    <div style="margin-top:8px;">
      <button class="btn btn-sm" onclick="bulkAddRow()">+ Add Row</button>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockin" onclick="saveBulkStockIn()">Save All</button>
    </div>
  </div>`);
}
function bulkAddRow() {
  const tbody = document.getElementById('bulk-rows');
  if (!tbody) return;
  tbody.insertAdjacentHTML('beforeend', bulkRowHtml(bulkRowSeq++));
}
function bulkRemoveRow(idx) {
  const tbody = document.getElementById('bulk-rows');
  const row = tbody && tbody.querySelector(`tr[data-row="${idx}"]`);
  if (!row) return;
  if (tbody.children.length <= 1) {
    row.querySelectorAll('input').forEach(i => i.value = '');
    return;
  }
  row.remove();
}
// Same once-at-a-time rule as Stock Out (Bulk).
let _bulkInSaving = false;
async function saveBulkStockIn() {
  if (_bulkInSaving) return;
  _bulkInSaving = true;
  const btns = [...document.querySelectorAll('button[onclick*="saveBulkStockIn"]')];
  btns.forEach(b => { b.disabled = true; b.style.opacity = '0.6'; });
  try { return await saveBulkStockInRun(); }
  finally { _bulkInSaving = false; btns.forEach(b => { b.disabled = false; b.style.opacity = ''; }); }
}
async function saveBulkStockInRun() {
  const tbody = document.getElementById('bulk-rows');
  if (!tbody) return;
  const ref      = document.getElementById('bulk-ref').value.trim();
  const notesIn  = document.getElementById('bulk-notes').value.trim();
  const entryDate = await readStockEntryDate('bulk-date');
  if (entryDate === false) return;
  // Challan No. now goes on its own column, so keep the notes text free
  // of the "Ref: XYZ" prefix — the report displays challan_no separately.
  const sharedNote = notesIn || null;

  const rows = [];
  for (const tr of tbody.querySelectorAll('tr')) {
    const itemId = parseInt(tr.querySelector('.bulk-item').value, 10);
    const qty    = parseInt(tr.querySelector('.bulk-qty').value, 10) || 0;
    if (!itemId && !qty) continue;
    if (!itemId) {
      await alertDialog({ title: 'Paper required', message: 'Pick an existing paper for every row (or remove the row).', kind: 'warn' }); return;
    }
    if (!qty || qty <= 0) {
      await alertDialog({ title: 'Quantity required', message: 'Every row needs a positive Quantity (or remove the row).', kind: 'warn' }); return;
    }
    const bsel = tr.querySelector('.bulk-batch');
    const rsel = tr.querySelector('.bulk-reason');
    const reason = (rsel && rsel.value) || (invIsOffcutItem(itemId) ? 'patti' : 'delivery');
    rows.push({ itemId, qty, reason, batch: reason === 'delivery' && bsel && bsel.value ? parseInt(bsel.value, 10) : null });
  }
  if (!rows.length) { await alertDialog({ title: 'Add at least one row with a quantity.', kind: 'warn' }); return; }

  showSaving(true);
  let saved = 0, errored = 0;
  for (const r of rows) {
    try {
      await api('POST', `/api/inventory/${r.itemId}/transactions`, {
        change: r.qty, reason: r.reason, notes: sharedNote, challan_no: ref || null, entry_date: entryDate, batch: r.batch,
      });
      saved++;
    } catch (e) {
      console.error('Row failed:', r, e);
      errored++;
    }
  }
  await loadInventory();
  // If the Reports → Stock In pane is currently visible, reload it so the
  // newly created transactions show up in the list without a manual refresh.
  const stockInPane = document.getElementById('rt-stock-in');
  if (stockInPane && stockInPane.style.display !== 'none' && mode === 'reports') {
    loadStockMovement('in');
  }
  closeModal();
  showSaving(false);
  if (errored === 0) notify(`Stock in saved · ${saved} row${saved===1?'':'s'}`);
  else notify(`${saved} saved · ${errored} failed (see console)`);
}

// ── Bulk Stock Out ───────────────────────────────────────────
// Same shape as Bulk Stock In but every row MUST match an existing
// inventory item (paper_type + size + gsm + brand) — you can't stock out
// something the app doesn't know exists. Extras vs Stock In: per-row
// Reason dropdown and an optional Job Card No. that auto-links + flips
// pending jobs, matching the single-item flow.
let bulkOutRowSeq = 0;
function bulkOutRowHtml(idx) {
  return `
    <tr data-row="${idx}">
      <td>${bulkComboRowHtml('bulkout', idx, false)}</td>
      <td>
        <select class="bulkout-reason" onchange="bulkOutReasonChanged(${idx})">${stockReasonOptionsHtml(STOCK_OUT_REASONS, null)}</select>
      </td>
      <td>
        <div class="bulkout-jobchips" data-row="${idx}" style="display:flex;flex-wrap:wrap;gap:4px;min-width:170px;max-width:300px;">
          <span style="color:var(--text3);font-size:11px;">(pick a paper first)</span>
        </div>
        <input type="text" class="bulkout-jobcard" placeholder="E-85 or ABC-123" style="display:none;width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;">
      </td>
      <td class="col-qty">
        <input type="number" class="bulkout-packets" placeholder="0" min="0" step="any" oninput="bulkOutRowSync(${idx}, 'packets')">
        <div class="bulkout-brand-splits" data-row="${idx}" style="display:none;margin-top:6px;font-size:11px;"></div>
        <div class="bulkout-batch-cell" style="margin-top:6px;"></div>
      </td>
      <td class="col-qty"><input type="number" class="bulkout-qty" placeholder="0" min="1" oninput="bulkOutRowSync(${idx}, 'sheets')"></td>
      <td class="col-del"><button type="button" class="bulk-row-del" onclick="bulkOutRemoveRow(${idx})" title="Remove row">×</button></td>
    </tr>
    <tr class="bulkout-warn-row" data-warn-for="${idx}" style="display:none;">
      <td class="bulkout-warn-cell" colspan="6">
        <div class="bulkout-warn-banner bulkout-warn-banner--over">
          <span class="split-footer-icon">&#9888;</span>
          <span class="bulkout-warn-msg">Over the jobs' need — extra issuance is not allowed.</span>
          <span class="split-footer-tally bulkout-warn-tally"></span>
        </div>
      </td>
    </tr>`;
}
// Per-row over-issue live check for bulk stock-out. Fires whenever the
// row's qty, brand splits, chip selection, or reason changes. Shows the
// same-red warning banner as the split popup when the row is a job-card
// reason with chips selected AND the typed sheets exceed the sum of
// selected chip needs. Silent in all other states.
function bulkOutRecomputeWarning(idx) {
  bulkOutBatchesFollow(idx);
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  const warnTr = document.querySelector(`#bulkout-rows tr[data-warn-for="${idx}"]`);
  if (!tr || !warnTr) return;
  const reasonEl = tr.querySelector('.bulkout-reason');
  const reason = reasonEl ? reasonEl.value : '';
  const chips = tr.querySelectorAll('.jobchip.is-sel');
  const sheetsEl = tr.querySelector('.bulkout-qty');
  const sheets = parseInt(sheetsEl && sheetsEl.value, 10) || 0;
  if (reason !== 'job-card' || !chips.length || sheets <= 0) {
    warnTr.style.display = 'none';
    return;
  }
  let needSheets = 0;
  chips.forEach(c => { needSheets += parseInt(c.dataset.need, 10) || 0; });
  const diff = sheets - needSheets;
  const banner = warnTr.querySelector('.bulkout-warn-banner');
  const msgEl = warnTr.querySelector('.bulkout-warn-msg');
  const tallyEl = warnTr.querySelector('.bulkout-warn-tally');
  if (!banner || diff === 0) {
    // Exact-match issuance — nothing to warn about.
    warnTr.style.display = 'none';
    return;
  }
  const itemId = parseInt(tr.querySelector('.bulkout-item').value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  const ps = it ? packetSize(it.paper_type) : 100;
  const unit = it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
  const fmt = n => { const v = n / ps; return Number.isInteger(v) ? v.toLocaleString() : (+v.toFixed(2)).toLocaleString(); };
  banner.classList.toggle('bulkout-warn-banner--over',    diff > 0);
  banner.classList.toggle('bulkout-warn-banner--partial', diff < 0);
  if (diff > 0) {
    if (msgEl)   msgEl.textContent   = `Over by ${fmt(diff)} ${unit} — extra issuance is not allowed. Reduce it to the jobs' need.`;
    if (tallyEl) tallyEl.textContent = `Jobs need ${fmt(needSheets)} · issuing ${fmt(sheets)} ${unit}`;
  } else {
    // diff < 0: under-issued → partial issuance, remaining stays on the
    // pending queue. Same amber palette as the single-issue popup's
    // partial state so operators recognise it.
    if (msgEl)   msgEl.textContent   = `Issued: ${fmt(sheets)} / ${fmt(needSheets)} ${unit} · ${fmt(-diff)} ${unit} still pending`;
    if (tallyEl) tallyEl.textContent = `Short by ${fmt(-diff)} ${unit}`;
  }
  warnTr.style.display = '';
}
// Render per-brand split inputs when the picked paper's group has >1
// brand. User distributes packets across brands; the main packets +
// sheets fields become the SUM of brand inputs (read-only in this mode).
function bulkOutRefreshBrandSplits(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const wrap = tr.querySelector('.bulkout-brand-splits');
  const pktInput = tr.querySelector('.bulkout-packets');
  const shtInput = tr.querySelector('.bulkout-qty');
  const itemId = parseInt(tr.querySelector('.bulkout-item').value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  if (!it) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  const members = paperGroupMembers(it);
  if (members.length <= 1) {
    // Single-brand paper — hide the split UI, keep the plain inputs.
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    pktInput.readOnly = false;
    shtInput.readOnly = false;
    return;
  }
  const ps = packetSize(it.paper_type);
  // Sort by balance desc so the highest-stock brand is first (matches
  // the split popup's ordering).
  const sorted = [...members].sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0));
  wrap.innerHTML = sorted.map(m => {
    const balSheets = m.current_balance || 0;
    const balPkts   = balSheets ? +(balSheets / ps).toFixed(2) : 0;
    const brand     = m.brand || 'no brand';
    return `<div style="display:flex;align-items:center;gap:6px;margin-top:3px;">
      <span style="flex:1;text-transform:uppercase;letter-spacing:0.02em;font-weight:600;color:var(--text2);">${esc(brand)}</span>
      <span style="color:${balSheets > 0 ? '#166534' : 'var(--text3)'};font-size:11px;font-weight:700;">avail ${balPkts}</span>
      <input type="number" class="bulkout-brand-qty" data-item-id="${m.id}" data-avail-sheets="${balSheets}"
             min="0" step="any" placeholder="0"
             style="width:70px;padding:3px 6px;border:1px solid var(--border);border-radius:4px;text-align:right;"
             oninput="bulkOutBatchHandOff(this); bulkOutBrandSplitChanged(${idx})">
    </div>`;
  }).join('');
  wrap.style.display = 'block';
  // In multi-brand mode, the row-total packets/sheets are SUMMED from
  // per-brand inputs — read-only so the user can't desync them.
  pktInput.readOnly = true;
  shtInput.readOnly = true;
  bulkOutBrandSplitChanged(idx);
}
function bulkOutBrandSplitChanged(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const itemId = parseInt(tr.querySelector('.bulkout-item').value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  const ps = it ? packetSize(it.paper_type) : 100;
  let totalPkts = 0;
  tr.querySelectorAll('.bulkout-brand-qty').forEach(el => {
    const v = parseFloat(el.value);
    if (Number.isFinite(v) && v > 0) totalPkts += v;
  });
  tr.querySelector('.bulkout-packets').value = totalPkts ? +totalPkts.toFixed(2) : '';
  tr.querySelector('.bulkout-qty').value = totalPkts ? Math.round(totalPkts * ps) : '';
  bulkOutRecomputeWarning(idx);
}
// Called when the row's Reason dropdown changes. Job-card reason shows
// the multi-select of matching pending jobs; every other reason (manual
// job card, sold, damaged, offcut, adjustment) shows the free-text
// input so the user can type an ad-hoc reference or leave it blank.
function bulkOutReasonChanged(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const reason = tr.querySelector('.bulkout-reason').value;
  const chips  = tr.querySelector('.bulkout-jobchips');
  const jobTxt = tr.querySelector('.bulkout-jobcard');
  if (reason === 'job-card') {
    chips.style.display = 'flex';
    jobTxt.style.display = 'none';
    bulkOutRefreshJobsForRow(idx);
  } else {
    chips.style.display = 'none';
    jobTxt.style.display = '';
    chips.querySelectorAll('.jobchip.is-sel').forEach(c => c.classList.remove('is-sel'));
  }
  bulkOutRecomputeWarning(idx);
}
// Render one clickable chip per pending job in the picked paper's group.
// Chip text is just the E-<id>; the need (in sheets) is on data-need so
// bulkOutJobsChanged can sum only the selected chips. Selection state
// lives on the .is-sel class, toggled by bulkOutToggleChip.
// Pending jobs (chips) that draw from a given paper GROUP, for the stock-out
// job pickers. A job qualifies via TWO independent sources:
//   • primary  — the job's own inventory_item_id is in this group AND the
//                job is still pending/partial on its primary side.
//   • secondary — the job's 2nd paper (particulars.secondary_paper) is in
//                this group AND its fresh secondary need is still owed.
// Previously only primary was matched, so a job whose ONLY outstanding
// request was its 2nd paper (e.g. "5 PACKETS NEEDED · 2ND PAPER") showed
// "No pending jobs for this paper group" and could never be issued from
// the stock-out screens. Each returned chip carries the source so the
// save path can POST source:'secondary' to /issue-stock for those.
function pendingJobChipsForGroup(key) {
  const out = [];
  (jobs || []).forEach(j => {
    if (!j) return;
    // Primary side — pending or partially-issued on its OWN paper. Note
    // we deliberately DON'T use isPendingIssuance() here: that returns
    // true merely because a job's secondary is pending, which would
    // wrongly offer to re-issue an already-fully-issued primary.
    if (j.inventory_item_id) {
      const pIt = inventoryAll.find(x => x.id === j.inventory_item_id);
      if (pIt && paperGroupKey(pIt) === key) {
        // CTP jobs awaiting stock are issuable here too — same rule as the
        // Pending Stock queue (issuing keeps them at CTP; see server).
        // A low issuance ignored on the Jobs tab is not waiting for paper (owner, 2026-11-26).
        const primaryPending = (j.issuance_status === 'pending') || ctpAwaitingStock(j) || (isPartialIssuance(j) && !lowIssueIgnored(j));
        if (primaryPending) {
          out.push({ job: j, jobId: j.id, source: 'primary', needSheets: jobDeductionSheetsClient(j), label: `E-${j.id}` });
        }
        // Extra-packet requests belong to already-issued jobs, so they do
        // not satisfy primaryPending above. Surface each pending request as
        // its own chip and route Save through the top-up approval endpoint.
        const ps = packetSize(pIt.paper_type);
        packetTopupsPending(j).filter(t => !t.paper).forEach(t => {
          const qty = parseFloat(t.qty);
          if (!Number.isFinite(qty) || qty <= 0) return;
          out.push({
            job: j,
            jobId: j.id,
            source: 'topup',
            topupId: String(t.id),
            needSheets: Math.round(qty * ps),
            label: `E-${j.id} · TOP-UP +${qty}`,
          });
        });
      }
    }
    // Extra paper sides — the 2nd and the 3rd paper, each still owed.
    for (const [pk, source, ord] of [['secondary_paper', 'secondary', '2nd'], ['third_paper', 'third', '3rd']]) {
      const sec = j.particulars && j.particulars[pk];
      if (sec && sec.inventory_item_id) {
        const sIt = inventoryAll.find(x => x.id === sec.inventory_item_id);
        if (sIt && paperGroupKey(sIt) === key) {
          const rem = secondaryPendingSheets(j, pk);
          if (rem > 0) {
            out.push({ job: j, jobId: j.id, source, needSheets: rem, label: `E-${j.id} (${ord})` });
          }
          packetTopupsPending(j).filter(t => t.paper === pk).forEach(t => {
            const qty = parseFloat(t.qty);
            if (!Number.isFinite(qty) || qty <= 0) return;
            out.push({ job: j, jobId: j.id, source: 'topup', topupId: String(t.id), needSheets: Math.round(qty * packetSize(sIt.paper_type)), label: `E-${j.id} (${ord}) · TOP-UP +${qty}` });
          });
        }
      }
    }
  });
  return out;
}
function bulkOutRefreshJobsForRow(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const chips = tr.querySelector('.bulkout-jobchips');
  if (!chips) return;
  const reason = tr.querySelector('.bulkout-reason').value;
  if (reason !== 'job-card') return;
  const itemId = parseInt(tr.querySelector('.bulkout-item').value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  if (!it) {
    chips.innerHTML = `<span style="color:var(--text3);font-size:11px;">(pick a paper first)</span>`;
    return;
  }
  const key = paperGroupKey(it);
  const candidates = pendingJobChipsForGroup(key);
  if (!candidates.length) {
    chips.innerHTML = `<span style="color:var(--text3);font-size:11px;">No pending jobs for this paper group</span>`;
    return;
  }
  chips.innerHTML = candidates.map(c => {
    return `<button type="button" class="jobchip" data-jobid="${c.jobId}" data-need="${c.needSheets}" data-source="${c.source}" data-topupid="${esc(c.topupId || '')}"
             onclick="bulkOutToggleChip(this, ${idx})"
             title="Toggle ${esc(c.label)} for this row${c.source === 'secondary' ? ' (2nd paper)' : c.source === 'third' ? ' (3rd paper)' : ''}"
             style="padding:5px 10px;border:1.5px solid var(--border);border-radius:999px;background:#fff;color:var(--text);font-size:12px;font-weight:600;cursor:pointer;">${esc(c.label)}</button>`;
  }).join('');
}
function bulkOutToggleChip(chip, idx) {
  if (!chip) return;
  const sel = !chip.classList.contains('is-sel');
  chip.classList.toggle('is-sel', sel);
  // Solid brand-green when selected — matches the s-done stage pill.
  if (sel) {
    chip.style.background = '#166534';
    chip.style.color = '#fff';
    chip.style.borderColor = '#166534';
  } else {
    chip.style.background = '#fff';
    chip.style.color = 'var(--text)';
    chip.style.borderColor = 'var(--border)';
  }
  bulkOutJobsChanged(idx);
}
// Client-side mirror of jobDeductionSheets on the server. Reads packet
// count from particulars and multiplies by the paper's packet size.
// For partially-issued jobs, returns the REMAINING need (partial_pending_
// sheets) instead of the full original — bulk stock-out chips need the
// outstanding amount, not the total.
function jobDeductionSheetsClient(j) {
  // A partial-issued job owes whatever partialPendingSheets works out - which
  // is the marker capped by the live requirement (see there).
  const partial = partialPendingSheets(j);
  if (partial > 0) return partial;
  return jobFreshNeedSheets(j);
}
// The job's main-paper requirement as it stands right now, ignoring anything
// already issued: packets x packet size, less offcut pre-consumed on CTP
// forward, less whatever the 2nd paper covers.
// Another brand of the same paper keeps what was already issued (owner, 2026-11-02):
// the store picks the brand when it issues.
function samePaperForIssue(a, b) {
  if (a === b) return true;
  const x = inventoryAll.find(i => i.id === a), y = inventoryAll.find(i => i.id === b);
  return !!(x && y && paperGroupKey(x) === paperGroupKey(y));
}
function jobFreshNeedSheets(j) {
  const invIt = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  if (!invIt) return 0;
  const ps = packetSize(invIt.paper_type);
  const pkts = parseFloat((j.particulars || {}).quantity_of_packets);
  if (!Number.isFinite(pkts) || pkts <= 0) return 0;
  const totalSheets = Math.round(pkts * ps);
  // Subtract offcut sheets pre-consumed on CTP forward — those are
  // already deducted from inventory, the store keeper doesn't need to
  // re-issue them.
  const rec = (j.particulars || {}).offcut_pre_consumed;
  const preConsumed = rec && Number.isFinite(+rec.total_sheets)
    ? Math.max(0, Math.round(+rec.total_sheets)) : 0;
  // Subtract fresh 2nd-paper sheets — those go to the secondary tile /
  // its own issue-stock request, not the primary paper's queue.
  // (The 3rd paper's share comes off the same way.)
  const secSheets = ['secondary_paper', 'third_paper'].reduce((sum, key) => {
    const sec = (j.particulars || {})[key];
    if (!sec || !sec.inventory_item_id) return sum;
    const secPackets = parseFloat(sec.packets);
    if (!Number.isFinite(secPackets) || secPackets <= 0) return sum;
    // Offcut and fresh alike: both are issued from the 2nd paper's own
    // request, so both come off the primary's. The one exception is a legacy
    // job whose 2nd paper was silently auto-consumed on CTP forward - that
    // one is already inside offcut_pre_consumed above, and subtracting it
    // here as well would ask for 40 packets fewer than the job needs.
    if (secondaryInPreConsumed(j, key)) return sum;
    return sum + Math.round(secPackets * ps);
  }, 0);
  return Math.max(0, totalSheets - preConsumed - secSheets);
}
// When jobs multi-select changes, sum their needs into the packets +
// sheets inputs so the store keeper sees the total and can override.
// A brand box the app filled: shows packets (2 decimals) and keeps the exact
// sheets, used on save while the box still shows what was filled.
function fillExact(el, sheets, ps) {
  el.value = sheets > 0 ? +(sheets / ps).toFixed(2) : '';
  el.dataset.fillSheets = sheets > 0 ? String(sheets) : '';
  el.dataset.fillShown = String(el.value);
}
// Sheets for a typed / filled packets box: the exact filled sheets when the
// box is unchanged, else packets x packet size.
function boxSheets(el, ps) {
  const pk = parseFloat(el.value);
  if (el.dataset.fillSheets && String(el.value) === el.dataset.fillShown) return parseInt(el.dataset.fillSheets, 10) || 0;
  return Number.isFinite(pk) ? Math.round(pk * ps) : 0;
}
function bulkOutJobsChanged(idx) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const itemId = parseInt(tr.querySelector('.bulkout-item').value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  const ps = it ? packetSize(it.paper_type) : 100;
  let totalSheets = 0;
  tr.querySelectorAll('.jobchip.is-sel').forEach(c => {
    totalSheets += parseInt(c.dataset.need, 10) || 0;
  });
  const brandInputs = tr.querySelectorAll('.bulkout-brand-qty');
  if (brandInputs.length) {
    // Multi-brand: auto-distribute total across brands, filling each
    // brand up to its available cap in stock-desc order (that order
    // matches how bulkOutRefreshBrandSplits renders them). User can
    // rebalance manually afterwards.
    // The brand picked in the search goes first (owner, 2026-10-16: picking
    // PENDO filled NINGBO); a whole-group pick keeps most-stock first.
    const hiddenItem = tr.querySelector('.bulkout-item');
    const pickedBrand = hiddenItem && hiddenItem.dataset.group !== '1' ? itemId : null;
    const order = [...brandInputs].sort((a, b) => (parseInt(b.dataset.itemId, 10) === pickedBrand) - (parseInt(a.dataset.itemId, 10) === pickedBrand));
    let remaining = totalSheets;
    const shares = new Map();
    order.forEach(el => {
      const avail = parseInt(el.dataset.availSheets, 10) || 0;
      const share = Math.max(0, Math.min(remaining, avail));
      shares.set(el, share);
      remaining -= share;
    });
    // Not enough in stock (owner, 2026-10-15): the rest still goes in - on
    // the first brand (the picked one) - so the row shows what the jobs need.
    // Remove All then stops with "not enough stock" and nothing is issued.
    if (remaining > 0 && order.length) shares.set(order[0], shares.get(order[0]) + remaining);
    // The exact sheets ride along (fillExact) so a save doesn't re-round the
    // 2-decimal packets: 333 sheets of a ream paper show 0.67, and 0.67 x 500
    // = 335 would ask more than the brand holds (2026-10-16).
    order.forEach(el => { const sh = shares.get(el) || 0; fillExact(el, sh, ps); });
    bulkOutBrandSplitChanged(idx);
  } else {
    tr.querySelector('.bulkout-qty').value = totalSheets || '';
    tr.querySelector('.bulkout-packets').value = totalSheets ? +(totalSheets / ps).toFixed(2) : '';
  }
  bulkOutRecomputeWarning(idx);
}
function bulkOutRowSync(idx, source) {
  const tr = document.querySelector(`#bulkout-rows tr[data-row="${idx}"]`);
  if (!tr) return;
  const sel = tr.querySelector('.bulkout-item');
  const itemId = sel && parseInt(sel.value, 10);
  const it = itemId ? inventoryAll.find(x => x.id === itemId) : null;
  const ps = it ? packetSize(it.paper_type) : 100;
  const packetsEl = tr.querySelector('.bulkout-packets');
  const sheetsEl  = tr.querySelector('.bulkout-qty');
  tr.querySelectorAll('.bulkout-batch[data-batch-ticks]').forEach(b => { delete b.dataset.hand; });
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    sheetsEl.value = isNaN(p) ? '' : Math.round(p * ps);
  } else if (source === 'sheets') {
    const s = parseFloat(sheetsEl.value);
    packetsEl.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  }
  bulkOutRecomputeWarning(idx);
}
function openBulkStockOut() {
  bulkOutRowSeq = 0;
  const rows = [0, 1, 2].map(() => bulkOutRowHtml(bulkOutRowSeq++)).join('');
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2 style="color:#991B1B;">Stock Out · Bulk</h2>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Challan No. (optional)</label><input type="text" id="bulkout-ref" placeholder="e.g. CH-2026-042"></div>
      ${stockEntryDateHtml('bulkout-date')}
    </div>
    <div class="form-group"><label class="form-label">Notes (applied to every row)</label><input type="text" id="bulkout-notes" placeholder="Optional shared notes"></div>
    <table class="bulk-table" id="bulkout-table">
      <thead>
        <tr>
          <th>Paper (search)</th>
          <th>Reason</th>
          <th>Job Card No.</th>
          <th style="text-align:right;">Packets / Reams</th>
          <th style="text-align:right;">Sheets</th>
          <th></th>
        </tr>
      </thead>
      <tbody id="bulkout-rows">${rows}</tbody>
    </table>
    <div style="margin-top:8px;">
      <button class="btn btn-sm" onclick="bulkOutAddRow()">+ Add Row</button>
    </div>
    <div class="bulk-summary">Reason <b>Job Card (pending)</b> — pick paper, tick one or more pending-stock jobs waiting on that paper group; packets auto-fill from the sum of their needs (editable — partial issuance still works). Reason <b>Manual Job Card</b> — type any offline job card number (not linked to an app job). Other reasons (Sold / Damaged / Offcut / Adjustment) are plain ledger entries.</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockout" onclick="saveBulkStockOut()">Remove All</button>
    </div>
  </div>`);
}
function bulkOutAddRow() {
  const tbody = document.getElementById('bulkout-rows');
  if (!tbody) return;
  tbody.insertAdjacentHTML('beforeend', bulkOutRowHtml(bulkOutRowSeq++));
}
function bulkOutRemoveRow(idx) {
  const tbody = document.getElementById('bulkout-rows');
  const row = tbody && tbody.querySelector(`tr[data-row="${idx}"]`);
  const warnRow = tbody && tbody.querySelector(`tr[data-warn-for="${idx}"]`);
  if (!row) return;
  // Count only the actual data rows (not the paired warning rows) when
  // deciding whether to remove or clear-in-place.
  const mainRowCount = tbody.querySelectorAll('tr[data-row]').length;
  if (mainRowCount > 1) {
    row.remove();
    if (warnRow) warnRow.remove();
    return;
  }
  // Only row left — clear everything in place so validation sees a blank
  // row on the next submit. Chip selection, brand-split panel, and any
  // readOnly flags all get reset — otherwise stale state on the "cleared"
  // row could keep triggering the same warning after the user thought
  // they had removed the offending entry.
  row.querySelectorAll('input').forEach(i => i.value = '');
  row.querySelectorAll('select').forEach(s => { s.selectedIndex = 0; });
  row.querySelectorAll('.jobchip.is-sel').forEach(c => {
    c.classList.remove('is-sel');
    c.style.background = '#fff';
    c.style.color = 'var(--text)';
    c.style.borderColor = 'var(--border)';
  });
  const chips = row.querySelector('.bulkout-jobchips');
  if (chips) chips.innerHTML = `<span style="color:var(--text3);font-size:11px;">(pick a paper first)</span>`;
  const splits = row.querySelector('.bulkout-brand-splits');
  if (splits) { splits.style.display = 'none'; splits.innerHTML = ''; }
  const bc = row.querySelector('.bulkout-batch-cell'); if (bc) bc.innerHTML = '';
  const pkt = row.querySelector('.bulkout-packets'); if (pkt) pkt.readOnly = false;
  const sht = row.querySelector('.bulkout-qty');     if (sht) sht.readOnly = false;
  if (warnRow) warnRow.style.display = 'none';
}
// Saving runs once at a time: a second click (or Enter) while the first save
// is still working is ignored - it used to save every row again (challan
// 1176, 2026-10-13). The Save button greys out meanwhile.
let _bulkOutSaving = false;
async function saveBulkStockOut() {
  if (_bulkOutSaving) return;
  _bulkOutSaving = true;
  const btns = [...document.querySelectorAll('button[onclick*="saveBulkStockOut"]')];
  btns.forEach(b => { b.disabled = true; b.style.opacity = '0.6'; });
  try { return await saveBulkStockOutRun(); }
  finally { _bulkOutSaving = false; btns.forEach(b => { b.disabled = false; b.style.opacity = ''; }); }
}
async function saveBulkStockOutRun() {
  const tbody = document.getElementById('bulkout-rows');
  if (!tbody) return;
  const ref     = document.getElementById('bulkout-ref').value.trim();
  const notesIn = document.getElementById('bulkout-notes').value.trim();
  const entryDate = await readStockEntryDate('bulkout-date');
  if (entryDate === false) return;
  // Challan No. lives on its own column now, so don't prepend it into notes.
  const sharedNote = notesIn || null;

  const plan = [];
  // Only data rows — skip the paired .bulkout-warn-row sibling rows,
  // which have no .bulkout-item and would throw on the selectors below.
  const trList = [...tbody.querySelectorAll('tr[data-row]')];
  for (let ri = 0; ri < trList.length; ri++) {
    const tr = trList[ri];
    const rowLabel = `Row ${ri + 1}`;
    const itemId  = parseInt(tr.querySelector('.bulkout-item').value, 10);
    const reason  = tr.querySelector('.bulkout-reason').value;
    const jobCard = tr.querySelector('.bulkout-jobcard').value.trim();
    const qty     = parseInt(tr.querySelector('.bulkout-qty').value, 10) || 0;
    // For 'job-card' rows, jobs come from the selected chips. Each chip
    // carries data-jobid + data-need (sheets).
    const selectedJobs = (reason === 'job-card')
      ? [...tr.querySelectorAll('.jobchip.is-sel')].map(c => ({
          jobId: parseInt(c.dataset.jobid, 10),
          needSheets: parseInt(c.dataset.need, 10) || 0,
          source: c.dataset.source || 'primary',
          topupId: c.dataset.topupid || null,
        })).filter(j => Number.isFinite(j.jobId))
      : [];
    // Per-brand splits (if the paper group has >1 brand). Each brand
    // input carries item_id + packets → sheets. When no brand inputs
    // are rendered (single-brand group), splits stays empty and the
    // row deducts from the picked item as before.
    const itemForRow = inventoryAll.find(it => it.id === itemId);
    const psRow = itemForRow ? packetSize(itemForRow.paper_type) : 100;
    const brandSplits = [...tr.querySelectorAll('.bulkout-brand-qty')]
      .map(el => ({
        item_id: parseInt(el.dataset.itemId, 10),
        pkts: parseFloat(el.value),
        sheets: boxSheets(el, psRow),   // exact sheets when the app filled it
      }))
      .filter(s => Number.isFinite(s.item_id) && Number.isFinite(s.pkts) && s.pkts > 0)
      .map(s => ({ item_id: s.item_id, sheets: s.sheets, batch: bulkOutBatchOf(tr, s.item_id) }));
    if (!itemId && !qty && !jobCard && !selectedJobs.length) continue;
    if (!itemId) {
      await alertDialog({ title: `${rowLabel}: paper required`, message: 'Pick an existing paper for every row (or remove the row).', kind: 'warn' }); return;
    }
    if (reason === 'job-card' && !selectedJobs.length) {
      await alertDialog({ title: `${rowLabel}: pick at least one pending job`, message: 'For a Job Card row, tick one or more matching pending-stock jobs (or switch the reason to Manual Job Card).', kind: 'warn' }); return;
    }
    if (!qty || qty <= 0) {
      await alertDialog({ title: `${rowLabel}: quantity required`, message: 'Every row needs a positive Quantity (or remove the row).', kind: 'warn' }); return;
    }
    const match = inventoryAll.find(it => it.id === itemId);
    // Per-brand cap check when brandSplits is in use (multi-brand
    // group); otherwise fall back to the picked item's own balance.
    if (brandSplits.length) {
      for (const s of brandSplits) {
        const item = inventoryAll.find(it => it.id === s.item_id);
        const have = item ? (item.current_balance || 0) : 0;
        if (s.sheets > have) {
          const label = item ? `${item.paper_type}${item.size?' · '+item.size:''}${item.gsm?' · '+item.gsm+'gsm':''}${item.brand?' · '+item.brand:''}` : `item ${s.item_id}`;
          await alertDialog({ title: `${rowLabel}: not enough stock`, message: `${label}\nOn hand: ${have.toLocaleString()} sheets · Requested: ${s.sheets.toLocaleString()} sheets`, kind: 'warn' }); return;
        }
      }
    } else {
      const have = match ? (match.current_balance || 0) : 0;
      if (qty > have) {
        const label = match ? `${match.paper_type}${match.size?' · '+match.size:''}${match.gsm?' · '+match.gsm+'gsm':''}${match.brand?' · '+match.brand:''}` : `item ${itemId}`;
        await alertDialog({ title: `${rowLabel}: not enough stock`, message: `${label}\nOn hand: ${have.toLocaleString()} sheets · Requested: ${qty.toLocaleString()} sheets`, kind: 'warn' }); return;
      }
    }
    const batch = brandSplits.length ? null : bulkOutBatchOf(tr, itemId);
    const batchShort = brandSplits.length
      ? brandSplits.map(x => invBatchShort(x.item_id, x.batch, x.sheets)).filter(Boolean).join('\n')
      : invBatchShort(itemId, batch, qty);
    if (batchShort) { await alertDialog({ title: `${rowLabel}: not enough in that batch`, message: batchShort, kind: 'warn' }); return; }
    plan.push({ match, reason, jobCard, qty, selectedJobs, brandSplits, batch });
  }
  if (!plan.length) { await alertDialog({ title: 'Add at least one row with a quantity.', kind: 'warn' }); return; }
  // Manual Job Card / Adjustment rows naming an app job in Pending Stock.
  const mjcWarns = plan.filter(p => p.reason !== 'job-card' && p.jobCard)
    .map(p => manualJobCardWarning(p.jobCard, p.match && p.match.id)).filter(Boolean);
  if (mjcWarns.length && !(await confirmDialog({ title: 'This will not issue the job', message: mjcWarns.join('\n\n────────\n\n'), confirmText: 'Save as Manual Job Card anyway' }))) return;

  // Pre-flight over-issuance check — mirrors the jobShare math in the
  // submit loop below (LAST selected job on each row absorbs whatever's
  // left after every prior job takes its exact need). If any job ends up
  // with more sheets than it needs, warn the store keeper up front —
  // the server will route the excess to an offcut inventory bucket on
  // submit, and this dialog is the only visible confirmation of that.
  const overageWarnings = [];
  for (const p of plan) {
    if (p.reason !== 'job-card' || !p.selectedJobs.length) continue;
    const rowTotalSheets = p.brandSplits.length
      ? p.brandSplits.reduce((a, s) => a + s.sheets, 0)
      : p.qty;
    let remainingRow = rowTotalSheets;
    const ps = p.match ? packetSize(p.match.paper_type) : 100;
    const unit = p.match ? packetUnitLabel(p.match.paper_type).toLowerCase() : 'packets';
    for (let ji = 0; ji < p.selectedJobs.length; ji++) {
      const j = p.selectedJobs[ji];
      if (remainingRow <= 0) break;
      const isLastJob = (ji === p.selectedJobs.length - 1);
      const jobShare = isLastJob ? remainingRow : Math.min(remainingRow, j.needSheets);
      if (jobShare > j.needSheets) {
        const overSheets = jobShare - j.needSheets;
        const overPacks = overSheets / ps;
        const label = Number.isInteger(overPacks) ? overPacks.toString() : (+overPacks.toFixed(2)).toString();
        overageWarnings.push(`E-${j.jobId}: +${label} ${unit}`);
      }
      remainingRow -= jobShare;
    }
  }
  // A job can never be issued more than it needs (the server refuses it) -
  // stop here with the jobs that are over, instead of offering "issue with
  // overage" (owner, 2026-10-13).
  if (overageWarnings.length) {
    await alertDialog({
      title: 'More than the jobs need',
      message: `Extra issuance is not allowed. Reduce the quantity to what these jobs need:\n\n${overageWarnings.join('\n')}`,
      kind: 'warn',
    });
    return;
  }

  showSaving(true);
  let saved = 0, errored = 0, flipped = 0, partials = 0, topupsApproved = 0;
  const _bpool = new Map();   // the typed batch amounts, shared out job by job
  for (const p of plan) {
    try {
      if (p.reason === 'job-card' && p.selectedJobs.length) {
        // Per-job share of the row's total sheets = job's need / row
        // total. Within a job, we split the same brand ratio the row
        // is using so the store keeper's brand distribution flows
        // through evenly. Any rounding stub goes on the last brand.
        const rowTotalSheets = p.brandSplits.length
          ? p.brandSplits.reduce((a, s) => a + s.sheets, 0)
          : p.qty;
        let remainingRow = rowTotalSheets;
        for (let ji = 0; ji < p.selectedJobs.length; ji++) {
          const j = p.selectedJobs[ji];
          if (remainingRow <= 0) break;
          const isLastJob = (ji === p.selectedJobs.length - 1);
          const jobShare = isLastJob ? remainingRow : Math.min(remainingRow, j.needSheets);
          if (jobShare <= 0) continue;
          let jobSplits;
          if (p.brandSplits.length) {
            // Distribute jobShare across brands using the row's ratio.
            const ratio = jobShare / rowTotalSheets;
            jobSplits = p.brandSplits.map((s, i) => ({
              item_id: s.item_id,
              batch: s.batch,
              sheets: (i === p.brandSplits.length - 1)
                ? (jobShare - p.brandSplits.slice(0, i).reduce((a, x) => a + Math.round(x.sheets * ratio), 0))
                : Math.round(s.sheets * ratio),
            })).filter(s => s.sheets > 0);
          } else {
            jobSplits = [{ item_id: p.match.id, sheets: jobShare, batch: p.batch }];
          }
          jobSplits = jobSplits.map(x => ({ ...x, batch: invBatchCarve(_bpool, x.item_id, x.batch, x.sheets) }));
          const result = j.source === 'topup'
            ? await api('POST', `/api/jobs/${j.jobId}/packets-topup/${encodeURIComponent(j.topupId)}/approve`, { splits: jobSplits, challan_no: ref || null, entry_date: entryDate })
            : await api('POST', `/api/jobs/${j.jobId}/issue-stock`, { splits: jobSplits, challan_no: ref || null, entry_date: entryDate, source: j.source || 'primary' });
          remainingRow -= jobShare;
          if (result) {
            if (j.source === 'topup') topupsApproved++;
            else if (result.issuance_status === 'issued' && !(result.particulars && result.particulars.partial_pending_sheets)) flipped++;
            else if (result.particulars && result.particulars.partial_pending_sheets) partials++;
          }
        }
        saved++;
      } else {
        // Manual / non-job flows — regular ledger row per brand when
        // brand splits are set, else a single row on the picked item.
        // job_card is sent through (not just for reason='manual-job-card')
        // because the Job Card No. field is shown for every reason in this
        // branch — Adjustment included — and used to be silently dropped
        // here (hardcoded job_card: null) even though the store keeper had
        // typed one in. The server resolves it to a real job when the
        // reference matches one, and otherwise tags notes with "Job Card:
        // X" itself, same as the single-item Remove Stock flow.
        const txSet = p.brandSplits.length
          ? p.brandSplits.map(s => ({ item_id: s.item_id, sheets: s.sheets, batch: s.batch }))
          : [{ item_id: p.match.id, sheets: p.qty, batch: p.batch }];
        for (const s of txSet) {
          await api('POST', `/api/inventory/${s.item_id}/transactions`, {
            change: -s.sheets,
            reason: p.reason,
            notes: sharedNote,
            job_card: p.jobCard || null,
            challan_no: ref || null,
            entry_date: entryDate,
            batch: s.batch,
          });
        }
        saved++;
      }
    } catch (e) {
      console.error('Bulk stock-out row failed:', p, e);
      errored++;
    }
  }
  await loadInventory();
  if (flipped || partials || plan.some(p => p.reason === 'job-card')) await loadJobs();
  const stockOutPane = document.getElementById('rt-stock-out');
  if (stockOutPane && stockOutPane.style.display !== 'none' && mode === 'reports') {
    loadStockMovement('out');
  }
  closeModal();
  render();
  showSaving(false);
  const tailBits = [];
  if (flipped)  tailBits.push(`${flipped} job(s) fully issued`);
  if (partials) tailBits.push(`${partials} partial job(s) still pending top-up`);
  if (topupsApproved) tailBits.push(`${topupsApproved} extra-packet request(s) approved`);
  const tail = tailBits.length ? ' · ' + tailBits.join(' · ') : '';
  if (errored === 0) notify(`Stock out saved · ${saved} row${saved===1?'':'s'}${tail}`);
  else notify(`${saved} saved · ${errored} failed (see console)`);
}

// job-consumed transactions get an auto-generated "Job E-x: ... issued by
// ..." note stamped by the server for every stock issuance — never
// anything a human actually typed. Showing it in a "Notes" column reads
// as if someone wrote a comment, so this blanks it there; Notes then only
// ever shows genuine free text (manual-job-card references, sold/damaged/
// sample remarks, etc). Every transaction ledger view uses this.
function txDisplayNotes(t) {
  // A note typed later on Stock In / Stock Out (user_notes, '' = cleared on
  // purpose) wins over the system note.
  if (t && t.user_notes !== null && t.user_notes !== undefined) return t.user_notes;
  return (t && t.reason === 'job-consumed') ? '' : ((t && t.notes) || '');
}
// Notes as the Stock In / Out reports show them: a typed note, else a split
// issuance's brand breakdown, else the system note.
function txNotesShown(t) {
  if (t && t.user_notes !== null && t.user_notes !== undefined) return t.user_notes;
  return (t && t.split_note) || txDisplayNotes(t);
}

// Job column for a ledger row. A real linked job shows "Job E-<id>" as
// before; a Manual Job Card / Adjustment row that carries an off-system
// reference (server tags it "Job Card: X" in notes when it can't resolve
// job_card to a real job — see extractManualJobCardNo) used to leave this
// column blank ("—") with the reference visible only in Notes, even though
// the Job column exists for exactly this. Surface it here too, styled
// distinctly since it's a typed reference, not a clickable job link.
// A report cell's editable text: grows with its text and wraps onto a
// 2nd line at maxW instead of widening its column (owner, 2026-10-16).
// Enter saves, as the one-line inputs did.
function wrapEditHtml(value, placeholder, onchange, title, minW, maxW, align) {
  return `<textarea rows="1" class="sm-ref-input sm-wrap-input" placeholder="${esc(placeholder)}" onclick="event.stopPropagation()" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}" onchange="event.stopPropagation(); this.value=this.value.replace(/\\s*\\n\\s*/g,' '); ${onchange}"${title ? ` title="${esc(title)}"` : ''} style="width:100%;min-width:${minW}px;max-width:${maxW}px;${align ? `text-align:${align};` : ''}">${esc(value)}</textarea>`;
}

function txJobCellHtml(t) {
  // Offcut issued from the Offcut queue straight to this job (owner, 2026-12-14): the job it came from, in blue.
  const from = t && t.pass_from_job ? `<div style="color:#1d4ed8;font-weight:700;font-size:11px;white-space:nowrap;" title="Offcut from Job E-${t.pass_from_job}, issued to this job from the Offcut queue - it never went into the store">from E-${t.pass_from_job}</div>` : '';
  if (t && t.job_id) return `<span style="white-space:nowrap;">Job E-${t.job_id}</span>${from}`;
  const ref = extractManualJobCardNo(t && t.notes);
  return ref === '(no reference)' ? '<span style="color:var(--text3)">—</span>'
    : `<span style="color:var(--text2);" title="Off-system job card reference — not a linked job">${esc(ref)}</span>`;
}

// A one-time schema-upgrade migration backfilled deliveries[] on legacy
// jobs from their old flat delqty field, stamping this exact audit note
// into .notes since there was no real challan on record — never a real
// challan number. Every view that reads a delivery's .notes as "Challan
// No." (job card Deliveries table, Jobs Report, Client Summary + its
// Excel export) uses this so that note never masquerades as one.
function deliveryChallanText(d) {
  const n = (d && d.notes) || '';
  return n === 'Backfilled from legacy delqty on schema upgrade' ? '' : n;
}

// Opens an item's History modal already scrolled to + flashed on one
// specific transaction — used when a report row (Stock In/Out) is clicked
// so the user lands on the exact entry they came from, not just the top
// of that item's whole ledger.
// Reverse gating — admin can reverse anytime; store keeper and production
// manager can reverse within 30 days of the entry. CEO never sees it
// (read-only). Works for both stock-in and stock-OUT (job consumption, job
// edits, offcut returns, adjustments). Hidden if the row IS a reversal or
// HAS been reversed. The server enforces the same allow-list of reasons,
// so an unsupported row just won't expose the button client-side. Shared
// by the History modal and the Stock In / Stock Out report rows.
const REVERSIBLE_TX_REASONS = new Set([
  'delivery', 'adjustment', 'opening',
  'job-consumed', 'job-edit-apply', 'job-edit-revert', 'job-offcut',
  'job-issuance-reversed',
  // Manual stock-out reasons. 'sample' kept reversible for old rows
  // even though it's no longer a selectable reason going forward.
  'sold', 'damaged', 'sample', 'offcut', 'job-card', 'manual-job-card',
  'proofing', 'return', 'left-over', 'patti',   // the new reason lists (owner, 2026-11-11; Patti 2026-12-12)
  'offcut-in', 'job-return',           // accepted from the Offcut / Returns queue (owner, 2026-12-11)
]);
// ── Entry Date on every stock form ──
// Defaults to today. Pick an earlier day to record a missed entry ON the
// day it really happened - the server files the ledger row there (reports,
// balances, Stock Summary all follow) and keeps the real typing time as
// recorded_at for the audit trail.
function stockEntryDateHtml(id) {
  const today = localDateISO();
  return `<div class="form-group"><label class="form-label">Entry Date <span style="font-weight:400;color:var(--text2);">(change it for a missed entry)</span></label><input type="date" id="${id}" value="${today}" max="${today}"></div>`;
}
// null = today (an ordinary entry), 'YYYY-MM-DD' = an earlier day,
// false = refused (future date) after telling the user.
async function readStockEntryDate(id) {
  const el = document.getElementById(id);
  const v = el ? String(el.value || '').trim() : '';
  const today = localDateISO();
  if (!v || v === today) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    await alertDialog({ title: 'Entry date is not a valid date', message: 'Pick the day from the calendar, or leave it on today.', kind: 'warn' });
    return false;
  }
  if (v > today) {
    await alertDialog({ title: 'Entry date is in the future', message: 'Pick today or an earlier day.', kind: 'warn' });
    return false;
  }
  return v;
}
// Small amber tag on a late entry, so a backdated row never passes for one
// typed on the day.
function lateEntryTagHtml(t) {
  if (!t || !t.recorded_at) return '';
  const tip = `Late entry — filed on ${fmtDMY(t.created_at)}, actually entered ${fmtDMY(t.recorded_at)} ${fmtTime12(t.recorded_at)}${txByName(t) ? ' by ' + txByName(t) : ''}`;
  return `<div title="${esc(tip)}" style="display:inline-block;margin-top:2px;background:#fef3c7;color:#92400e;font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:999px;white-space:nowrap;">LATE &middot; entered ${esc(fmtDMY(t.recorded_at))}</div>`;
}
function canReverseTx(t) {
  if (!t || t.reverses_tx_id || t.has_been_reversed) return false;
  // Rolling 30-day window — reversible while the tx is at most a month old.
  // Admin can reverse ANY reason at any time — no reason allow-list, no
  // time window. Everyone else is bound by both AND must actually pass the
  // server's own gate on this route (requireInventoryWriter =
  // canWriteInventory(), admin/store_manager only) — canWrite() also
  // includes production_manager, who was shown this button and then
  // rejected server-side before the window/reason check even ran.
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  const withinWindow = (Date.now() - new Date(t.recorded_at || t.created_at).getTime()) <= THIRTY_DAYS_MS;
  return isSuperAdmin() || permLevel('inv_btn_reverse') === 'yes'
    || (permLevel('inv_btn_reverse') === '30-day' && withinWindow && REVERSIBLE_TX_REASONS.has(t.reason));
}

// The red correction dot's click: open the item's History and land on the
// newest correction row, flashed - the same flash a Stock In/Out row click
// gives - so the user reads WHAT was edited (amount, by whom, when, notes).
async function openInvHistoryAtCorrection(itemId) {
  await openInvHistory(itemId);
  const el = [...document.querySelectorAll('#ledger-content tr[data-tx-ids]')]
    .find(row => (row.dataset.reason || '') === 'correction');
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('cv-tile-jump-flash');
  void el.offsetWidth;
  el.classList.add('cv-tile-jump-flash');
  setTimeout(() => el.classList.remove('cv-tile-jump-flash'), 1600);
}

async function openInvHistoryAt(itemId, txId) {
  if (!itemId) return;
  await openInvHistory(itemId);
  const el = [...document.querySelectorAll('#ledger-content tr[data-tx-ids]')]
    .find(row => (row.dataset.txIds || '').split(',').includes(String(txId)));
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('cv-tile-jump-flash');
  void el.offsetWidth; // restart the animation if it was just flashed
  el.classList.add('cv-tile-jump-flash');
  setTimeout(() => el.classList.remove('cv-tile-jump-flash'), 1600);
}

async function openInvHistory(id) {
  const it = inventoryAll.find(x => x.id === id); if (!it) return;
  const groupItems = paperGroupMembers(it);
  const brands = groupItems.map(x => x.brand).filter(Boolean);
  const label = `${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''}`;
  // Inventory is stored as raw sheets, but the user thinks in packets/reams.
  // Display the change as packets (big) with the raw sheet count as a small
  // sub-line so it stays auditable.
  const ps   = packetSize(it.paper_type);
  const unit = packetUnitLabel(it.paper_type).toLowerCase();
  // Format packets with up to 2 decimals only when needed (12.5, 500, 0.5).
  const fmtPackets = (sheets) => {
    const p = sheets / ps;
    const rounded = Math.round(p * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  };
  openModal(`<div class="modal modal-wide" style="max-width:1180px !important;" onclick="event.stopPropagation()">
    <h2>History · ${esc(label)}</h2>
    <div style="font-size:12px;color:var(--text2);margin:-7px 0 12px;">Combined history for ${brands.length ? esc(brands.join(', ')) : 'all brands'}</div>
    <div id="ledger-content" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div style="font-size:12px;color:var(--text2);margin:14px 0 6px;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Audit Log</div>
    <div id="inv-audit-content" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div class="modal-actions"><button class="btn bf-normal" onclick="closeModal()">Close</button></div>
  </div>`);
  await renderInvHistory(id);
  loadInvAuditContent(id);
}

// Render (or re-render after a reversal) the history table for one item.
// Split out so reverseStockTx() can refresh in place without reopening.
async function renderInvHistory(id) {
  const it = inventoryAll.find(x => x.id === id);
  const ps   = packetSize(it ? it.paper_type : '');
  const unit = packetUnitLabel(it ? it.paper_type : '').toLowerCase();
  const fmtPackets = (sheets) => {
    const p = sheets / ps;
    const rounded = Math.round(p * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  };
  try {
    const payload = await api('GET', `/api/inventory/${id}/transactions?group=1`);
    const rawTxs = Array.isArray(payload) ? payload : (payload.transactions || []);
    _invHistRows = rawTxs;   // the Sticker buttons below find their row here
    // One job can be issued from several brands in a single Save. Those
    // ledger rows are written milliseconds apart; combine adjacent parts
    // into one visible event while retaining every underlying TX id.
    // One row for a reversed entry (owner, 2026-12-11): the reversal row is not shown on its own - the entry it undid
    // shows struck through with "Reversed on <date> by <who>". The pair nets to nothing, so both are left out of the
    // running balance and every row's Before / After reads as if the entry never happened. A reversal whose entry is
    // not in this History (rare) still shows as its own row.
    const listedIds = new Set(rawTxs.map(t => t.id));
    const revOf = new Map();   // original tx id -> its reversal row
    for (const t of rawTxs) if (t.reverses_tx_id && listedIds.has(t.reverses_tx_id)) revOf.set(t.reverses_tx_id, t);
    const txs = [];
    // Offcut passed from job to job through the Offcut queue (owner, 2026-12-14): its "in" row is not shown - nothing
    // came into the store - and its stock-out row (Job E-x, "from E-y" in blue) moves no Before / After.
    // Each "in" row with its stock-out (same item, the same sheets, written right after it). Only a pair that still
    // nets to nothing is folded - one whose stock-out alone was reversed left the offcut in stock, so it shows.
    const passCredit = new Set(), passConsume = new Set();
    for (const c of rawTxs.filter(t => t.pass_credit)) {
      const out = rawTxs.filter(t => t.pass_from_job && t.item_id === c.item_id && t.id > c.id && Number(t.change) === -Number(c.change))
        .sort((a, b) => a.id - b.id)[0];
      if (out && !passConsume.has(out.id) && revOf.has(out.id) === revOf.has(c.id)) { passCredit.add(c.id); passConsume.add(out.id); }
    }
    for (const t of rawTxs) {
      if (passCredit.has(t.id)) continue;
      if (t.reverses_tx_id && passCredit.has(t.reverses_tx_id)) continue;
      if (t.reverses_tx_id && revOf.get(t.reverses_tx_id) === t) continue;   // shown on the row it undid
      const prev = txs[txs.length - 1];
      const sameSplitIssue = prev && t.reason === 'job-consumed' && prev.reason === 'job-consumed'
        && t.job_id && String(t.job_id) === String(prev.job_id)
        && !t.reverses_tx_id && !prev.reverses_tx_id
        && (t.challan_no || '') === (prev.challan_no || '')
        && (t.user_email || '') === (prev.user_email || '')
        && (t.actor_name || '') === (prev.actor_name || '')
        && Math.abs(new Date(prev.created_at) - new Date(t.created_at)) <= 5000;
      if (sameSplitIssue) {
        prev.change += t.change;
        prev._tx_ids.push(t.id);
        prev._parts.push(t);
        prev.has_been_reversed = prev.has_been_reversed || t.has_been_reversed;
      } else {
        txs.push({ ...t, _tx_ids: [t.id], _parts: [t] });
      }
    }
    const TWENTY_FOUR_HRS = 24 * 60 * 60 * 1000;
    // Server returns transactions newest-first. To show "balance after this
    // transaction" we walk newest → oldest, starting from the live
    // current_balance: the newest row's "after" is current_balance, then we
    // subtract each row's change to get the balance the next-older row left
    // behind. Works correctly with reversals because t.change is the actual
    // signed delta (reversals are separate rows with opposite signs).
    // Several brands share this History (owner, 2026-10-23): say which
    // brand each entry was, split issues list every brand they took from.
    const showBrand = !Array.isArray(payload) && Array.isArray(payload.brands) && payload.brands.length > 1;
    let runningAfter = Array.isArray(payload)
      ? paperGroupMembers(it).reduce((sum, x) => sum + (+x.current_balance || 0), 0)
      : (+payload.current_balance || 0);
    // Walk each brand on its own when the server sends them: a DELETED brand
    // keeps its entries here, so its stock counts until it was deleted and
    // not after. Leaving it out everywhere put every older row 40 reams
    // below zero on off-white 20x30 (owner, 2026-10-23).
    const members = (!Array.isArray(payload) && Array.isArray(payload.members)) ? payload.members : null;
    const memberRun = members ? new Map(members.map(m => [m.id, +m.current_balance || 0])) : null;
    const groupAfter = (when) => members.reduce((sum, m) =>
      sum + ((m.deleted_at && new Date(when).getTime() >= new Date(m.deleted_at).getTime()) ? 0 : (memberRun.get(m.id) || 0)), 0);
    // What a part really moved: nothing once it was reversed (its reversal is left out of the walk too).
    const effOf = p => (revOf.has(p.id) || passConsume.has(p.id)) ? 0 : p.change;
    const rows = txs.map(t => {
      const effChange = t._parts.reduce((a, p) => a + effOf(p), 0);
      const revRows = t._parts.map(p => revOf.get(p.id)).filter(Boolean);
      const balanceAfterSheets = members ? groupAfter(t.created_at) : runningAfter;
      // This entry's own brand(s), before and after it - read before the walk
      // below moves past this row.
      const brandBal = [];
      if (members) for (const p of t._parts) {
        const b = brandBal.find(x => x.itemId === p.item_id);
        if (b) { b.change += effOf(p); continue; }
        brandBal.push({ itemId: p.item_id, brand: p.item_brand || 'no brand', after: memberRun.get(p.item_id) || 0, change: effOf(p) });
      }
      runningAfter -= effChange;     // becomes "after" of the next older row
      if (members) for (const p of t._parts) memberRun.set(p.item_id, (memberRun.get(p.item_id) || 0) - effOf(p));
      // Before = every brand's total just before this entry, by the same rule
      // (an entry on a brand that was already deleted moves no total).
      const balanceBeforeSheets = members ? groupAfter(t.created_at) : balanceAfterSheets - effChange;
      // Before / After cells (owner, 2026-10-23): the brand(s) of this entry on
      // top - green for stock in, red for stock out - and every brand's total
      // beneath in black. One brand only: just the one number.
      const brandColour = t.change > 0 ? '#166534' : '#A32D2D';
      const balTd = (total, brandOf) => {
        const lines = (showBrand && brandBal.length)
          ? brandBal.map(b => `<div style="font-size:11px;font-weight:600;color:${brandColour};">${t._parts.length > 1 ? esc(b.brand) + ' ' : ''}${fmtPackets(brandOf(b))} ${unit}</div>`).join('')
            + `<div style="font-weight:700;color:var(--text);"><span style="font-size:10px;font-weight:600;color:var(--text2);">total</span> ${fmtPackets(total)} ${unit}</div>`
          : `<div style="font-weight:600;">${fmtPackets(total)} ${unit}</div>`;
        return `<td>${lines}</td>`;
      };
      const beforeTd = balTd(balanceBeforeSheets, b => b.after - b.change);
      const afterTd  = balTd(balanceAfterSheets, b => b.after);
      // Date over time, two small lines — half the width of one long line.
      const date = `<span style="white-space:nowrap;">${fmtDMY(t.created_at)}</span><div style="font-size:10px;color:var(--text3);white-space:nowrap;">${fmtTime12(t.created_at)}</div>${lateEntryTagHtml(t)}`;
      const isReversal      = !!t.reverses_tx_id;
      const hasBeenReversed = !!t.has_been_reversed;
      // Color: positive=green, negative=red, reversal row=orange tint
      const cls  = isReversal ? 'ledger-reversal' : (t.change > 0 ? 'ledger-pos' : 'ledger-neg');
      const sign = t.change > 0 ? '+' : '';
      // A reversal shows the job / challan of the entry it undid (owner, 2026-10-13).
      const job  = txJobCellHtml((t.reverses_tx_id && !t.job_id && t.rev_job_id)
        ? { ...t, job_id: t.rev_job_id, job_name: t.rev_job_name, job_code: t.rev_job_code } : t);
      const packets = fmtPackets(t.change);

      // Reason cell — show a "REVERSAL" badge when this row undoes another.
      const historySplitBadge = t._parts.length > 1
        ? ` <span style="display:inline-block;background:#ede9fe;color:#5b21b6;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;letter-spacing:0.03em;margin-left:4px;">SPLIT · ${t._parts.length}</span>`
        : '';
      const reasonHtml = isReversal
        ? `<span style="display:inline-block;background:#d1fae5;color:#065f46;font-weight:700;font-size:10px;padding:2px 7px;border-radius:10px;text-transform:uppercase;letter-spacing:0.04em;">&#8634; Reversal</span><div style="font-size:10px;color:var(--text2);margin-top:2px;">of TX #${t.reverses_tx_id}</div>`
        : `<span style="white-space:nowrap;">${esc(t.reason || '')}</span>` + historySplitBadge;
      const archivedTag = t.deleted_at && t.deleted_scope === 'history'
        ? ` <span title="Deleted from Stock In/Out - in the Archive. Balance unchanged." style="display:inline-block;background:#e5e7eb;color:#374151;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;margin-left:4px;">ARCHIVED</span>`
        : '';

      // Gating shared with the Stock In/Out report — see canReverseTx above.
      const canReverse = canReverseTx(t);
      const reverseTooltip = t.change > 0
        ? `Undo this stock-in entry. Creates a -${packets} ${unit} correction.`
        : `Refund this stock-OUT entry. Creates a +${packets.replace(/^-/, '')} ${unit} correction${t.reason === 'job-consumed' && t.job_id ? `, and Job E-${t.job_id} owes these sheets again (back in Pending Stock).` : '.'}`;
      const reverseBtn = canReverse
        ? `<button class="btn btn-sm bf-delete" style="font-weight:600;padding:3px 8px;font-size:11px;white-space:nowrap;" onclick="reverseStockTxGroup([${t._tx_ids.join(',')}], ${id})" title="${esc(reverseTooltip)}">Reverse</button>`
        : (hasBeenReversed
            ? (revRows.length
              ? revRows.slice(0, 1).map(r => `<div title="${esc(r.notes || '')}" style="font-size:10.5px;line-height:1.3;color:#9a3412;white-space:nowrap;"><span style="display:inline-block;background:#ffedd5;color:#9a3412;font-weight:800;font-size:10px;padding:1px 7px;border-radius:9px;letter-spacing:0.04em;">&#8634; REVERSED</span><div style="margin-top:2px;">${fmtDMY(r.created_at)} ${esc(fmtTime12(r.created_at))}</div><div style="color:var(--text2);">by ${esc(r.actor_name || userLabel(r.user_email) || '—')}</div></div>`).join('')
              : `<span style="font-size:10px;color:#065f46;font-weight:700;">REVERSED</span>`)
            : '');

      // Emails are the widest thing in the table — show the part before
      // the @ and keep the full address on hover. A Station entry shows the
      // operator's name instead (they all share one login).
      const by = t.actor_name ? `<span title="${esc(txByTitle(t))}">${esc(withPersonCode(t.actor_name))}</span>` : t.user_email ? `<span title="${esc(t.user_email)}">${esc(userLabel(t.user_email))}</span>` : '—';
      // Faded look for the original row that has been undone, so the eye
      // immediately reads "this didn't actually count".
      const rowStyle = hasBeenReversed
        ? 'opacity:0.7;'
        : '';
      const challanNo = t.challan_no || (t.reverses_tx_id ? t.rev_challan_no : '');
      const challan = challanNo ? esc(challanNo) : '<span style="color:var(--text3)">—</span>';
      const splitSources = t._parts.length > 1
        ? [...t._parts].sort((a, b) => a.id - b.id).map(p => `${p.item_brand || 'no brand'} ${fmtPackets(Math.abs(p.change))}`).join(' + ')
        : '';
      // A typed note as typed; the system's own note in packets (owner, 2026-11-26).
      const notes = (t.user_notes !== null && t.user_notes !== undefined) ? t.user_notes : (splitSources || histPacketsText(txDisplayNotes(t), (it && it.paper_type) || ''));
      return `<tr data-tx-ids="${t._tx_ids.join(',')}" data-reason="${esc(t.reason || '')}" class="row-hover-red" style="${rowStyle}">
        <td class="lh-when">${date}</td>
        ${showBrand ? `<td class="lh-wrap" style="font-weight:600;">${[...new Set(t._parts.map(p => p.item_brand || 'no brand'))].map(esc).join(' + ')}</td>` : ''}
        ${beforeTd}
        <td class="${cls}" style="font-weight:600;${hasBeenReversed?'text-decoration:line-through;':''}">${sign}${packets} ${unit}</td>
        <td>${t._parts.map(x => txBatchHtml({ ...x, paper_type: x.paper_type || (it && it.paper_type) })).join('')}</td>
        ${afterTd}
        <td class="lh-reason">${reasonHtml}${archivedTag}</td>
        <td class="lh-wrap">${challan}</td>
        <td class="lh-wrap">${job}</td>
        <td><div class="lh-by">${by}</div></td>
        <td class="lh-notes">${esc(notes)}</td>
        <td><div style="display:flex;flex-direction:column;gap:4px;align-items:stretch;">${t._parts.length === 1 ? invStickerBtnHtml({ ...t, item_id: t.item_id || id }) : ''}${reverseBtn}${editPaperBtnHtml(t, t._tx_ids, id)}</div></td>
      </tr>`;
    }).join('');
    // Modal may have been torn down by a full re-render while we awaited
    // the fetch (e.g. reversing a job-consumed row triggers loadJobs()) —
    // silently skip the repaint instead of crashing on a null container.
    const box = document.getElementById('ledger-content');
    if (!box) return;
    box.innerHTML = txs.length
      ? `<table class="ledger-table ledger-compact ledger-hist">
           <tr><th>When</th>${showBrand ? '<th>Brand</th>' : ''}<th title="Balance before this entry${showBrand ? ' - top: this brand, below: total of all brands' : ''}">Before</th><th>Change</th><th>Batch</th><th title="Balance after this entry${showBrand ? ' - top: this brand, below: total of all brands' : ''}">After</th><th>Reason</th><th>Challan</th><th>Job</th><th>By</th><th class="lh-notes">Notes</th><th></th></tr>
           ${rows}
         </table>`
      : '<div class="empty">No transactions yet.</div>';
  } catch(e) {
    const box = document.getElementById('ledger-content');
    if (box) box.innerHTML = 'Error: ' + e.message;
  }
}

// Renders GET /api/audit rows as a compact "who did what" feed grouped by
// day — one line per event (time · action tag · short bold summary · by
// person) instead of a plain table, so an admin can scan a job/item/user's
// history at a glance. Shared by Job History, Inventory History, and
// per-User Activity so all three read the same way.
// opts.jobId (a job's History): stock-issue entries name the paper and open
// that issuance in the Stock Out report (jhOpenIssuance).
