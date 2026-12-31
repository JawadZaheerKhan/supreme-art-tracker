// ── Stock In / Stock Out panes ───────────────────────────────
// Inline versions of the old Stock Report modal, one per direction. Filters:
// paper type + period (today/week/month/custom). Each direction owns its own
// state so flipping between tabs doesn't lose your filters.
// viewMode: 'list' (one row per transaction) or 'total' (one row per item,
// aggregated) — the Totals view used to be its own sidebar tab; it's now a
// filter toggle inside Stock In / Stock Out so the two share one set of
// paper-type/size/gsm/period/challan filters instead of two independent ones.
const stockMovementStates = {
  in:  { period: 'all', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', jobCard: '', rows: [], viewMode: 'list', colPick: {} },
  out: { period: 'all', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', jobCard: '', rows: [], viewMode: 'list', colPick: {} },
  // Returns (owner, 2026-12-11): the same report and filters as Stock In / Out - a job's paper sent back, and Add Stock
  // Returned / Adjustment (the server's returns=1).
  ret: { period: 'all', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', jobCard: '', rows: [], viewMode: 'list', colPick: {} },
};
function smIsIn(d) { return d !== 'out'; }   // Stock In and Returns both add stock
const SM_LABEL = { in: 'Stock In', out: 'Stock Out', ret: 'Returns' };
const SM_TITLE = { in: 'STOCK IN REPORT', out: 'STOCK OUT REPORT', ret: 'RETURNS REPORT' };
const SM_TOTAL = { in: 'In', out: 'Out', ret: 'Returned' };

// Per-direction bulk selection. Independent sets so flipping tabs keeps the
// other tab's selection intact (rare but harmless). Reset on filter changes.
const stockMovementSel = { in: new Set(), out: new Set(), ret: new Set() };
function clearStockMovementSel(dir) { stockMovementSel[dir].clear(); renderStockMovement(dir, periodToDateRange(stockMovementStates[dir].period, stockMovementStates[dir].from, stockMovementStates[dir].to).from, periodToDateRange(stockMovementStates[dir].period, stockMovementStates[dir].from, stockMovementStates[dir].to).to); }
function toggleStockMovementRow(dir, txId, checked) {
  if (checked) stockMovementSel[dir].add(txId); else stockMovementSel[dir].delete(txId);
  renderStockMovementBulkBar(dir);
  const tr = document.querySelector(`tr[data-sm-row="${dir}-${txId}"]`);
  if (tr) tr.classList.toggle('bulk-row-selected', checked);
  const headChk = document.getElementById(`sm-${dir}-bulk-all`);
  if (headChk) {
    const visible = currentVisibleStockMovement(dir);
    const allChecked = visible.length && visible.every(t => stockMovementSel[dir].has(t.id));
    headChk.checked = !!allChecked;
    headChk.indeterminate = !allChecked && visible.some(t => stockMovementSel[dir].has(t.id));
  }
}
// Split-issuance group checkbox: ticks/unticks every underlying tx id
// at once so bulk-actions (like Reverse) still target the actual ledger
// rows behind the collapsed display line.
function toggleStockMovementGroup(dir, ids, checked) {
  for (const id of ids) {
    if (checked) stockMovementSel[dir].add(id); else stockMovementSel[dir].delete(id);
  }
  renderStockMovementBulkBar(dir);
  const anchorId = ids[0];
  const tr = document.querySelector(`tr[data-sm-row="${dir}-${anchorId}"]`);
  if (tr) tr.classList.toggle('bulk-row-selected', checked);
  const headChk = document.getElementById(`sm-${dir}-bulk-all`);
  if (headChk) {
    const visible = currentVisibleStockMovement(dir);
    const allChecked = visible.length && visible.every(t => stockMovementSel[dir].has(t.id));
    headChk.checked = !!allChecked;
    headChk.indeterminate = !allChecked && visible.some(t => stockMovementSel[dir].has(t.id));
  }
}
function toggleStockMovementAll(dir, checked) {
  const visible = currentVisibleStockMovement(dir);
  if (checked) visible.forEach(t => stockMovementSel[dir].add(t.id));
  else         visible.forEach(t => stockMovementSel[dir].delete(t.id));
  const { from, to } = periodToDateRange(stockMovementStates[dir].period, stockMovementStates[dir].from, stockMovementStates[dir].to);
  renderStockMovement(dir, from, to);
}
// Apply the in-pane filters to derive the "visible" subset (matches what
// renderStockMovement actually draws).
function currentVisibleStockMovement(dir) {
  const state = stockMovementStates[dir];
  return (state.rows || []).filter(t =>
       (!state.paperType || t.paper_type === state.paperType)
    && (!state.size      || (t.item_size || '') === state.size)
    && (!state.gsm       || String(t.item_gsm || '') === String(state.gsm))
  );
}

function renderStockMovementBulkBar(dir) {
  const bar = document.getElementById(`sm-${dir}-bulk-bar`);
  if (!bar) return;
  const sel = [...stockMovementSel[dir]];
  if (!sel.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  // Sum the actual paper quantity behind the selected rows — sheets, split
  // into packets vs reams the same way the page header totals do — so the
  // bar reads as a real subtotal, not just a row count.
  const rows = stockMovementStates[dir].rows || [];
  let totalSheets = 0, totalPkts = 0, totalReams = 0;
  for (const id of sel) {
    const t = rows.find(r => r.id === id);
    if (!t) continue;
    totalSheets += Math.abs(t.change);
    const ps = packetSize(t.paper_type || '');
    const units = Math.abs(t.change) / ps;
    if (isReamPaper(t.paper_type || '')) totalReams += units; else totalPkts += units;
  }
  const fmtQ = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const qtyParts = [];
  if (totalPkts)  qtyParts.push(`${fmtQ(totalPkts)} pkts`);
  if (totalReams) qtyParts.push(`${fmtQ(totalReams)} reams`);
  const qtyLabel = qtyParts.length ? ` · ${qtyParts.join(' + ')} (${totalSheets.toLocaleString()} sheets)` : '';
  // Admin-only "Delete from History" — pure archival cleanup for old rows.
  // Does NOT change the current balance (use per-row Reverse on the inventory
  // History modal if you actually want to undo a row's effect on stock).
  bar.innerHTML = `
    <span class="bulk-count">${sel.length} selected${qtyLabel}</span>
    <button class="btn btn-sm btn-clear" onclick="clearStockMovementSel('${dir}')">Clear</button>
    <span class="bulk-spacer"></span>
    ${seeBtn('rpt_btn_delete_history')
      ? `<button class="btn btn-sm btn-bulk-delete bf-delete" onclick="bulkDeleteStockMovement('${dir}')">Delete from History</button>`
      : ''}
  `;
}

// Admin-only hard delete of selected transaction rows. Confirms with an
// explicit warning that balances stay untouched — the user has to remember
// that this is archival cleanup, not a fix.
async function bulkDeleteStockMovement(dir) {
  if (!(isSuperAdmin() || hasPerm('rpt_btn_delete_history'))) { notify('Delete from History is not on for your role.'); return; }
  const sel = [...stockMovementSel[dir]];
  const rows = sel.map(id => (stockMovementStates[dir].rows || []).find(t => t.id === id)).filter(Boolean);
  if (!rows.length) { notify('Nothing selected.'); return; }
  const ok = await confirmDialog({
    title: `Delete ${rows.length} row${rows.length===1?'':'s'} from history?`,
    message: 'They move to the Archive (Archive → Stock Entries), where an admin can restore them, and leave Stock In/Out. Current balances stay the same and the paper’s History still lists them — to undo a row’s effect on stock, use Reverse in the History instead.',
    danger: true,
    confirmText: 'Move to Archive',
  });
  if (!ok) return;
  let good = 0, failed = 0;
  showSaving(true);
  for (const t of rows) {
    try { await api('DELETE', `/api/inventory/transactions/${t.id}`); good++; }
    catch (e) { failed++; console.error('Delete failed for tx', t.id, e); }
  }
  showSaving(false);
  stockMovementSel[dir].clear();
  await loadStockMovement(dir);
  notify(`Moved ${good} to Archive${failed?` · ${failed} failed`:''}`);
}

// Generic period-to-date-range helper, decoupled from any global state. Used
// by both the inline panes (here) and the older Stock Summary code if it ever
// wants to share.
// The one period picker every report uses: Today / This Week / This Month / All Time / Custom range.
// 'all' means no date limit (empty from/to); reports that need real dates for it work them out themselves.
const REPORT_PERIODS = [['today', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['all', 'All Time'], ['custom', 'Custom range\u2026']];
function reportPeriodOptions(cur) {
  return REPORT_PERIODS.map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('');
}
function periodToDateRange(period, customFrom, customTo) {
  const now = new Date();
  const iso = localDateISO;
  if (period === 'today') { const t = iso(now); return { from: t, to: t }; }
  if (period === 'week') {
    const day = now.getDay() === 0 ? 6 : now.getDay() - 1;
    const monday = new Date(now); monday.setDate(now.getDate() - day);
    return { from: iso(monday), to: iso(now) };
  }
  if (period === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: iso(first), to: iso(now) };
  }
  if (period === 'custom') return { from: customFrom || '', to: customTo || '' };
  return { from: '', to: '' };
}

function openStockMovementPane(direction) {
  const state = stockMovementStates[direction];
  const pane  = document.getElementById('rt-stock-' + direction);
  const paperOpts = paperTypeList().map(p => `<option value="${esc(p)}"${state.paperType===p?' selected':''}>${esc(p)}</option>`).join('');
  const periodOpts = [['today','Today'],['week','This Week'],['month','This Month'],['all','All Time'],['custom','Custom range…']]
    .map(([v, l]) => `<option value="${v}"${state.period===v?' selected':''}>${l}</option>`).join('');
  pane.innerHTML = `
    <div id="sm-${direction}-return" style="display:none;"></div>
    <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div id="sm-${direction}-summary" style="display:${state.viewMode==='total'?'none':'flex'};flex-wrap:wrap;gap:10px;"></div>
      <div id="st-${direction}-summary" style="display:${state.viewMode==='total'?'flex':'none'};flex-wrap:wrap;gap:10px;"></div>
      <div>
        <div class="dash-flbl">View</div>
        <div id="sm-${direction}-view-toggle" style="display:flex;border:1px solid var(--border);border-radius:6px;overflow:hidden;">
          <button type="button" class="btn btn-sm${state.viewMode!=='total'?' btn-primary':''}" data-mode="list" style="border:none;border-radius:0;" onclick="setMovementViewMode('${direction}','list')">List</button>
          <button type="button" class="btn btn-sm${state.viewMode==='total'?' btn-primary':''}" data-mode="total" style="border:none;border-radius:0;border-left:1px solid var(--border);" onclick="setMovementViewMode('${direction}','total')" title="One row per item, totalled over the selected filters/period">Totals</button>
        </div>
      </div>
      <div id="sm-${direction}-jobcard-wrap" style="display:${state.viewMode==='total'?'none':'block'};">
        <div class="dash-flbl">Job Card No.</div>
        <input class="filter" type="text" id="sm-${direction}-jobcard" value="${esc(state.jobCard || '')}"
               placeholder="E-254 or manual no."
               title="Matches an E-job (e.g. E-254 or 254) or a Manual Job Card reference"
               oninput="setMovementJobCard('${direction}', this.value)"
               style="min-width:150px;">
      </div>
      <div>
        <div class="dash-flbl">Challan No.</div>
        <input class="filter" type="text" id="sm-${direction}-challan" value="${esc(state.challan || '')}"
               placeholder="Any challan"
               oninput="setMovementChallan('${direction}', this.value)"
               style="min-width:140px;">
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportCurrentMovement('${direction}')">Excel</button>
        <button class="btn btn-sm" onclick="printCurrentMovement('${direction}')">Print</button>
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Paper Type</div>
        <select class="filter" id="sm-${direction}-paper-type" onchange="setMovementPaperType('${direction}', this.value)">
          <option value="">All paper types</option>
          ${paperOpts}
        </select>
      </div>
      <div>
        <div class="dash-flbl">Size</div>
        <select class="filter" id="sm-${direction}-size" onchange="setMovementSize('${direction}', this.value)"><option value="">All sizes</option></select>
      </div>
      <div>
        <div class="dash-flbl">GSM</div>
        <select class="filter" id="sm-${direction}-gsm" onchange="setMovementGsm('${direction}', this.value)"><option value="">All GSM</option></select>
      </div>
      <div>
        <div class="dash-flbl">Period</div>
        <select class="filter" id="sm-${direction}-period" onchange="setMovementPeriod('${direction}', this.value)">${periodOpts}</select>
      </div>
      <div id="sm-${direction}-custom" style="display:${state.period==='custom'?'flex':'none'};gap:8px;align-items:flex-end;">
        <div><div class="dash-flbl">From</div><input class="filter" type="date" id="sm-${direction}-from" value="${state.from}" onchange="setMovementCustom('${direction}')"></div>
        <div><div class="dash-flbl">To</div><input class="filter" type="date" id="sm-${direction}-to" value="${state.to}" onchange="setMovementCustom('${direction}')"></div>
      </div>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="resetMovementFilters('${direction}')">Reset filters</button>
    </div>
    </div>
    <div id="sm-${direction}-list-wrap" style="display:${state.viewMode==='total'?'none':'block'};">
      <div id="sm-${direction}-content" style="font-size:13px;color:var(--text);">Loading…</div>
    </div>
    <div id="sm-${direction}-total-wrap" style="display:${state.viewMode==='total'?'block':'none'};">
      <div id="st-${direction}-content" style="font-size:13px;color:var(--text);">Loading…</div>
    </div>
  `;
  renderSsReturnBars();
  loadStockMovement(direction);
  if (state.viewMode === 'total') syncStockTotalFromMovement(direction);
}

// Totals view is a filter toggle on the same pane now, not its own tab —
// switches which wrap is visible and (re)builds the totals side from the
// SAME filters/rows as the list side, so the two never show different
// numbers for what looks like one report with a view switch.
function setMovementViewMode(dir, mode) {
  const state = stockMovementStates[dir];
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  const listWrap  = document.getElementById(`sm-${dir}-list-wrap`);
  const totalWrap = document.getElementById(`sm-${dir}-total-wrap`);
  const jobcardWrap = document.getElementById(`sm-${dir}-jobcard-wrap`);
  if (listWrap)    listWrap.style.display    = mode === 'list'  ? 'block' : 'none';
  if (totalWrap)   totalWrap.style.display   = mode === 'total' ? 'block' : 'none';
  if (jobcardWrap) jobcardWrap.style.display = mode === 'total' ? 'none'  : 'block';
  const smSum = document.getElementById(`sm-${dir}-summary`), stSum = document.getElementById(`st-${dir}-summary`);
  if (smSum) smSum.style.display = mode === 'list'  ? 'flex' : 'none';
  if (stSum) stSum.style.display = mode === 'total' ? 'flex' : 'none';
  const toggle = document.getElementById(`sm-${dir}-view-toggle`);
  if (toggle) toggle.querySelectorAll('button').forEach(b => b.classList.toggle('btn-primary', b.dataset.mode === mode));
  if (mode === 'total') syncStockTotalFromMovement(dir);
}

// Mirrors Stock In/Out's own paper-type/size/gsm/period/challan filters
// into stockTotalStates (kept as its own object purely so
// computeStockTotalRows/renderStockTotal/export/print didn't need a
// rewrite) and reuses the already-fetched rows — no second network call.
function syncStockTotalFromMovement(dir) {
  const src = stockMovementStates[dir];
  const dst = stockTotalStates[dir];
  dst.period = src.period; dst.from = src.from; dst.to = src.to;
  dst.paperType = src.paperType; dst.size = src.size; dst.gsm = src.gsm;
  dst.challan = src.challan;
  // only the rows the green column filters leave (a split issuance goes by its combined row)
  const pk = src.colPick || {};
  if (Object.values(pk).some(v => v && v.length)) {
    const keep = new Set();
    smBaseRows(dir).filter(t => invColPass(pk, INV_COL_DEFS, t)).forEach(t => (Array.isArray(t.group_ids) && t.group_ids.length ? t.group_ids : [t.id]).forEach(id => keep.add(id)));
    dst.rows = src.rows.filter(t => keep.has(t.id));
  } else dst.rows = src.rows;
  renderStockTotal(dir);
}

function exportCurrentMovement(dir) {
  return stockMovementStates[dir].viewMode === 'total' ? exportStockTotal(dir) : exportStockMovement(dir);
}
function printCurrentMovement(dir) {
  return stockMovementStates[dir].viewMode === 'total' ? printStockTotal(dir) : printStockMovement(dir);
}

function setMovementPaperType(dir, v) {
  // Changing the paper type invalidates the prior size/gsm picks — they'd
  // likely point at a different paper's combos. Reset and re-render so the
  // Size/GSM dropdowns repopulate from the new subset.
  const state = stockMovementStates[dir];
  state.paperType = v; state.size = ''; state.gsm = '';
  stockMovementSel[dir].clear();
  renderStockMovement(dir, periodToDateRange(state.period, state.from, state.to).from, periodToDateRange(state.period, state.from, state.to).to);
  if (state.viewMode === 'total') syncStockTotalFromMovement(dir);
}
function setMovementSize(dir, v) {
  stockMovementStates[dir].size = v;
  stockMovementSel[dir].clear();
  const state = stockMovementStates[dir];
  renderStockMovement(dir, periodToDateRange(state.period, state.from, state.to).from, periodToDateRange(state.period, state.from, state.to).to);
  if (state.viewMode === 'total') syncStockTotalFromMovement(dir);
}
function setMovementGsm(dir, v) {
  stockMovementStates[dir].gsm = v;
  stockMovementSel[dir].clear();
  const state = stockMovementStates[dir];
  renderStockMovement(dir, periodToDateRange(state.period, state.from, state.to).from, periodToDateRange(state.period, state.from, state.to).to);
  if (state.viewMode === 'total') syncStockTotalFromMovement(dir);
}
// Challan filter is server-side (URL param), so a change re-fetches
// the report. Debounced lightly to avoid a fetch per keystroke.
let _smChallanTimer = { in: null, out: null };
function setMovementChallan(dir, v) {
  stockMovementStates[dir].challan = String(v || '').trim();
  stockMovementSel[dir].clear();
  clearTimeout(_smChallanTimer[dir]);
  _smChallanTimer[dir] = setTimeout(() => loadStockMovement(dir), 250);
}
// Job Card No. filter matches client-side against rows already fetched for
// the period — no server round-trip needed, unlike Challan (which the
// server itself filters on). Matches EITHER an E-job (typed as "254" or
// "E-254") or a Manual Job Card reference (extracted from notes, same
// pattern Manual Consumption's own search uses).
let _smJobCardTimer = { in: null, out: null };
function setMovementJobCard(dir, v) {
  stockMovementStates[dir].jobCard = String(v || '').trim();
  stockMovementSel[dir].clear();
  clearTimeout(_smJobCardTimer[dir]);
  const state = stockMovementStates[dir];
  _smJobCardTimer[dir] = setTimeout(() => renderStockMovement(dir, periodToDateRange(state.period, state.from, state.to).from, periodToDateRange(state.period, state.from, state.to).to), 200);
}
function txMatchesJobCardSearch(t, qLower) {
  if (!qLower) return true;
  if (t.job_id != null && (`e-${t.job_id}`.includes(qLower) || String(t.job_id).includes(qLower))) return true;
  const mcNo = extractManualJobCardNo(t.notes);
  if (mcNo && mcNo !== '(no reference)' && searchMatch(mcNo, qLower)) return true;
  return false;
}
// The Stock In / Out rows after the toolbar filters (paper type / size / gsm / job card), split issuances collapsed -
// before the green column filters.
function smBaseRows(dir) {
  const state = stockMovementStates[dir];
  const jobCardL = (state.jobCard || '').toLowerCase();
  return collapseSplitIssuances(state.rows.filter(t =>
       (!state.paperType || t.paper_type === state.paperType)
    && (!state.size      || (t.item_size || '') === state.size)
    && (!state.gsm       || String(t.item_gsm || '') === String(state.gsm))
    && txMatchesJobCardSearch(t, jobCardL)));
}
// ── Green column filters (owner, 2026-11-19): Stock In / Out - Item, Batch, Reason; Offcut - Reason.
// Tick the values to keep; the list inside has its own search box. Excel rule: a column's list shows the
// values the OTHER filters leave.
function smItemText(t) { return [t.paper_type, t.item_size, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).join(' · ') || '(deleted item)'; }
function smBatchValues(t) {
  if (t && Array.isArray(t.split_parts) && t.split_parts.length > 1) return [...new Set(t.split_parts.flatMap(x => smBatchValues(x)))];
  if (t && t.item_id && invIsOffcutItem(t.item_id)) return ['(no batch)'];
  let alloc = t && t.batch_alloc;
  if (typeof alloc === 'string') { try { alloc = JSON.parse(alloc); } catch (e) { alloc = null; } }
  if (Array.isArray(alloc) && alloc.length) return [...new Set(alloc.map(a => String(a.label || invBatchNo(a.n, BATCH_ERA_START))))];
  if (t && t.batch) return [String(invBatchShown(t))];
  return ['(no batch)'];
}
const INV_COL_DEFS = {
  item:   { label: 'Item',   vals: t => [smItemText(t)] },
  batch:  { label: 'Batch',  vals: t => smBatchValues(t) },
  reason: { label: 'Reason', vals: t => [String(t.reason || '').trim() || '(none)'] },
};
const OC_COL_DEFS = {
  reason: { label: 'Reason', vals: t => [offcutRowReason(t) || '(none)'] },
};
function invColPass(picks, defs, t, skip) {
  for (const [k, def] of Object.entries(defs)) {
    if (k === skip) continue;
    const pk = picks && picks[k];
    if (pk && pk.length && !def.vals(t).some(v => pk.includes(v))) return false;
  }
  return true;
}
// kind: 'sm-in' / 'sm-out' / 'oc'
function invColState(kind) {
  if (kind === 'pr') return plateRegColState[plateRegSub === 'use' ? 'use' : 'in'];   // the plate Register (owner, 2026-11-24)
  return kind === 'oc' ? offcutConsumptionState : stockMovementStates[kind.slice(3)];
}
function invColHeadHtml(kind, field, label) {
  const pk = (invColState(kind).colPick || {})[field] || [];
  const on = pk.length > 0;
  return `${esc(label)} <button type="button" onclick="event.stopPropagation(); invColFilterModal('${kind}', '${field}')" title="Filter ${esc(label)}${on ? ' - ' + pk.length + ' ticked' : ''}" style="background:none;border:none;cursor:pointer;padding:0 0 0 2px;font-size:${on ? '16px' : '14px'};line-height:1;vertical-align:middle;color:${on ? '#166534' : '#22c55e'};font-weight:${on ? '900' : '700'};">&#9660;</button>`;
}
let _invColCtx = null;
function invColFilterModal(kind, field) {
  const defs = kind === 'oc' ? OC_COL_DEFS : kind === 'pr' ? PR_COL_DEFS : INV_COL_DEFS;
  const def = defs[field]; if (!def) return;
  const st = invColState(kind);
  if (!st.colPick) st.colPick = {};
  const rows = kind === 'oc' ? offcutBaseRows() : kind === 'pr' ? plateRegBaseRows() : smBaseRows(kind.slice(3));
  const set = new Set();
  rows.filter(t => invColPass(st.colPick, defs, t, field)).forEach(t => def.vals(t).forEach(v => set.add(v)));
  const values = [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  _invColCtx = { kind, field, values, shown: [], picked: new Set((st.colPick[field] || []).filter(v => set.has(v))) };
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:440px;">
    <h2 style="margin:0 0 10px;font-size:16px;">Filter: ${esc(def.label)}</h2>
    <input type="text" id="invcf-q" autocomplete="off" placeholder="Search ${esc(def.label.toLowerCase())}..." oninput="invColFilterList()" onkeydown="if (event.key === 'Enter') invColFilterApply()" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font-size:14px;">
    <div style="display:flex;gap:6px;margin-top:8px;">
      <button type="button" class="btn btn-sm" onclick="invColFilterAll(true)">Tick all shown</button>
      <button type="button" class="btn btn-sm" onclick="invColFilterAll(false)">Untick all</button>
    </div>
    <div id="invcf-list" style="max-height:48vh;overflow-y:auto;margin-top:8px;border:1px solid var(--border);border-radius:8px;padding:4px;"></div>
    <div class="modal-actions">
      <button class="btn" onclick="invColFilterApply(true)">Clear</button>
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" id="invcf-apply" onclick="invColFilterApply()">Apply</button>
    </div>
  </div>`);
  invColFilterList();
  const el = document.getElementById('invcf-q'); if (el) el.focus();
}
function invColFilterList() {
  const ctx = _invColCtx; const list = document.getElementById('invcf-list');
  if (!ctx || !list) return;
  const q = String((document.getElementById('invcf-q') || {}).value || '').trim().toLowerCase();
  ctx.shown = q ? ctx.values.filter(v => searchMatch(v, q)) : ctx.values.slice();
  list.innerHTML = ctx.shown.length ? ctx.shown.map((v, i) => {
    const on = ctx.picked.has(v);
    return `<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:5px;cursor:pointer;font-size:13px;${on ? 'background:#bbf7d0;' : ''}"><input type="checkbox" ${on ? 'checked' : ''} onchange="invColFilterTick(${i}, this.checked)"> <span>${esc(v)}</span></label>`;
  }).join('') : `<div style="padding:8px;color:var(--text2);font-size:12.5px;">${q ? 'Nothing matches.' : 'Nothing in this column.'}</div>`;
  const ap = document.getElementById('invcf-apply');
  if (ap) ap.textContent = ctx.picked.size ? `Apply (${ctx.picked.size} ticked)` : 'Apply';
}
function invColFilterTick(i, on) {
  const ctx = _invColCtx; if (!ctx || ctx.shown[i] === undefined) return;
  if (on) ctx.picked.add(ctx.shown[i]); else ctx.picked.delete(ctx.shown[i]);
  invColFilterList();
}
function invColFilterAll(on) {
  const ctx = _invColCtx; if (!ctx) return;
  if (on) ctx.shown.forEach(v => ctx.picked.add(v)); else ctx.picked.clear();
  invColFilterList();
}
function invColFilterApply(clear) {
  const ctx = _invColCtx; if (!ctx) return;
  const st = invColState(ctx.kind);
  if (!st.colPick) st.colPick = {};
  st.colPick[ctx.field] = clear ? [] : [...ctx.picked];
  closeModal();
  if (ctx.kind === 'oc') { renderOffcutConsumption(); return; }
  if (ctx.kind === 'pr') { renderPlateRegister(); return; }
  const dir = ctx.kind.slice(3);
  stockMovementSel[dir].clear();
  const r = periodToDateRange(st.period, st.from, st.to);
  renderStockMovement(dir, r.from, r.to);
  if (st.viewMode === 'total') syncStockTotalFromMovement(dir);
}
function resetMovementFilters(dir) {
  const state = stockMovementStates[dir];
  state.paperType = ''; state.size = ''; state.gsm = ''; state.colPick = {};
  stockMovementSel[dir].clear();
  const pt = document.getElementById(`sm-${dir}-paper-type`); if (pt) pt.value = '';
  renderStockMovement(dir, periodToDateRange(state.period, state.from, state.to).from, periodToDateRange(state.period, state.from, state.to).to);
  if (state.viewMode === 'total') syncStockTotalFromMovement(dir);
}
function setMovementPeriod(dir, v) {
  stockMovementStates[dir].period = v;
  const custom = document.getElementById(`sm-${dir}-custom`);
  if (custom) custom.style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') loadStockMovement(dir);
}
function setMovementCustom(dir) {
  const state = stockMovementStates[dir];
  state.from = document.getElementById(`sm-${dir}-from`).value;
  state.to   = document.getElementById(`sm-${dir}-to`).value;
  if (state.from && state.to) loadStockMovement(dir);
}

// Open the Bulk Stock In modal from the Reports → Stock In pane. After the
// modal saves, saveBulkStockIn() will refresh inventory and we re-render the
// movement pane so the new transactions appear immediately.
function openBulkStockInFromPane() {
  openBulkStockIn();
}

// Repopulate the Size + GSM dropdowns based on the rows currently loaded,
// optionally narrowed by the active paper-type filter. Preserves the user's
// existing selection if the value is still valid in the new set.
function refreshMovementFilterOptions(direction) {
  const state = stockMovementStates[direction];
  // Narrow to the active paper type so the user only sees relevant sizes/gsms.
  const subset = state.paperType ? state.rows.filter(t => t.paper_type === state.paperType) : state.rows;
  const sizes = [...new Set(subset.map(t => t.item_size).filter(Boolean))].sort();
  const gsms  = [...new Set(subset.map(t => t.item_gsm ).filter(Boolean))].sort((a,b) => (+a) - (+b));
  const sizeEl = document.getElementById(`sm-${direction}-size`);
  const gsmEl  = document.getElementById(`sm-${direction}-gsm`);
  if (sizeEl) {
    if (state.size && !sizes.includes(state.size)) state.size = '';
    sizeEl.innerHTML = '<option value="">All sizes</option>' +
      sizes.map(s => `<option value="${esc(s)}"${state.size===s?' selected':''}>${esc(s)}</option>`).join('');
  }
  if (gsmEl) {
    if (state.gsm && !gsms.map(String).includes(String(state.gsm))) state.gsm = '';
    gsmEl.innerHTML = '<option value="">All GSM</option>' +
      gsms.map(g => `<option value="${esc(g)}"${String(state.gsm)===String(g)?' selected':''}>${esc(g)}</option>`).join('');
  }
}

async function loadStockMovement(direction) {
  const state = stockMovementStates[direction];
  const { from, to } = periodToDateRange(state.period, state.from, state.to);
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to)   qs.set('to',   to);
  qs.set('direction', direction === 'out' ? 'out' : 'in');
  if (direction === 'ret') qs.set('returns', '1');
  if (state.challan) qs.set('challan', state.challan);
  // Offcut paper never shows here (owner, 2026-10-05): the server leaves
  // offcut items out by default, and this report no longer asks for the
  // Manual Job Card carve-out. Offcut stock-outs live in Offcut Consumption
  // (and, for Manual Job Cards, in Manual Consumption too, marked OFFCUT).
  try {
    // Stock Out also needs which jobs took offcut paper (any date), for the
    // "+ offcut" note. A failure there never blocks the report itself.
    const offcutP = direction === 'out'
      ? api('GET', '/api/inventory/transactions?direction=out&include_offcut_auto=1&offcut_only=1').catch(() => [])
      : Promise.resolve([]);
    const [txs, offcutTxs] = await Promise.all([api('GET', `/api/inventory/transactions?${qs.toString()}`), offcutP]);
    state.rows = txs;
    if (direction === 'out') state.offcutByJob = smOffcutIndex(offcutTxs);
    renderStockMovement(direction, from, to);
    if (state.viewMode === 'total') syncStockTotalFromMovement(direction);
  } catch (e) {
    document.getElementById(`sm-${direction}-content`).innerHTML = 'Error: ' + esc(e.message);
  }
}

// Collapse job-consumed rows that came from a single split-issuance click
// into one synthetic row per (job_id + paper group + minute-level time).
// Non-issuance rows pass through unchanged. Synthesized rows carry:
//   - id           : first underlying id (used for anchor + row key)
//   - group_ids    : every underlying id, so the bulk checkbox can
//                    select/deselect the whole split at once
//   - item_brand   : brands joined with "/" ("century/ningbo")
//   - change       : summed
//   - item_id      : null (multiple items) — balance cell knows to blank
//   - notes        : first underlying notes (they're identical apart
//                    from brand + qty)
function collapseSplitIssuances(rows) {
  const OUT = [];
  const buckets = new Map();   // key -> array of tx rows
  for (const t of rows) {
    // Only issued-out rows are candidates for grouping; every other
    // reason (stock-in, offcut return, top-up, correction) prints as-is.
    if (t.reason !== 'job-consumed' || !t.job_id) { OUT.push(t); continue; }
    // Bucket by job + paper group + minute of created_at so two brands
    // pulled by the same Issue Stock click collapse, but a top-up done
    // 3 hours later stays its own row.
    const stamp = t.created_at ? new Date(t.created_at).toISOString().slice(0, 16) : '';
    const key = [
      t.job_id,
      t.paper_type || '',
      t.item_size  || '',
      String(t.item_gsm || ''),
      stamp,
    ].join('||');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }
  for (const arr of buckets.values()) {
    if (arr.length === 1) { OUT.push(arr[0]); continue; }
    const brands = arr.map(x => (x.item_brand || '').trim()).filter(Boolean);
    const uniqBrands = [...new Set(brands.map(b => b.toLowerCase()))]
      .map(low => brands.find(b => b.toLowerCase() === low));
    const summedChange = arr.reduce((a, x) => a + (x.change || 0), 0);
    const first = arr[0];
    const splitNote = [...arr]
      .sort((a, b) => a.id - b.id)
      .map(x => {
        const ps = packetSize(x.paper_type || '');
        const amount = Math.abs(x.change || 0) / ps;
        const amountText = Number.isInteger(amount) ? String(amount) : String(+amount.toFixed(2));
        return `${x.item_brand || 'no brand'} ${amountText}`;
      })
      .join(' + ');
    OUT.push({
      ...first,
      id: first.id,
      group_ids: arr.map(x => x.id),
      change: summedChange,
      item_brand: uniqBrands.join('/'),
      item_id: null,           // multiple items — no single balance
      // ...so each brand's own balance after this issuance instead.
      split_balances: [...arr].sort((a, b) => a.id - b.id)
        .map(x => ({ brand: x.item_brand || 'no brand', after: x.balance_after })),
      // Every brand's total after the LAST part of the split.
      group_balance_after: [...arr].sort((a, b) => (new Date(b.created_at) - new Date(a.created_at)) || (b.id - a.id))[0].group_balance_after,
      history_item_id: first.item_id, // any member opens the shared group history
      split_parts: [...arr].sort((a, b) => a.id - b.id),   // each brand's own Batch cell
      notes: first.notes,
      split_note: splitNote,
    });
  }
  // Preserve original ordering by created_at descending (matches the
  // state.rows ordering the server delivers).
  OUT.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return OUT;
}

function renderStockMovement(direction, from, to) {
  const state = stockMovementStates[direction];
  // Populate Size + GSM dropdowns from the data, scoped to the currently
  // selected paper type (so dropdowns only show options that exist in this
  // subset — no dead "5,000gsm" options).
  refreshMovementFilterOptions(direction);
  // Apply all filters (paper type / size / gsm / job card) client-side before totals.
  // Split-issuance grouping: a single Issue Stock click may deduct from
  // 2+ brands at once (same job, same paper group, within-a-second of
  // each other). Collapse those rows into one synthetic row for display
  // — brand becomes "century/ningbo", change is summed. Underlying ids
  // are preserved in group_ids so the bulk checkbox still round-trips.
  // Then the green column filters (Item / Batch / Reason).
  const txs = smBaseRows(direction).filter(t => invColPass(state.colPick, INV_COL_DEFS, t));
  // Direction is fixed so there's only one total to show. Net change column
  // would just duplicate that — skip it.
  let total = 0;
  let totalKg = 0;     // sum of |change|_in_packs × kg_per_pack, when weight is computable
  // Track totals in both unit families: cards are counted as packets (100/pkt),
  // ream papers as reams (500/ream). Sheets total stays as the audit sub-line.
  let totalCards = 0;   // packets across card-type transactions
  let totalReams = 0;   // reams   across paper-type transactions
  for (const t of txs) {
    total += smIsIn(direction) ? t.change : -t.change;
    const ps   = packetSize(t.paper_type || '');
    const units = Math.abs(t.change) / ps;
    if (isReamPaper(t.paper_type || '')) totalReams += units; else totalCards += units;
    const w  = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    if (w !== null) totalKg += w * units;
  }
  const color = smIsIn(direction) ? '#166534' : '#A32D2D';
  const fmt   = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  // Headline reads as a mixed-unit total: "X packets + Y reams". Sheets and
  // kg go to the sub-line so the audit-friendly count stays one glance away.
  const pktReamHead = (totalCards && totalReams)
    ? `${fmt(totalCards)} pkts + ${fmt(totalReams)} reams`
    : totalReams ? `${fmt(totalReams)} reams`
    : `${fmt(totalCards)} pkts`;
  const tile = (label, value, c, sub) =>
    `<div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:5px 12px;min-width:130px;">
       <div style="font-size:9.5px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;">${label}</div>
       <div style="font-size:16px;font-weight:600;color:${c};margin-top:1px;line-height:1.15;">${value}</div>
       ${sub?`<div style="font-size:10.5px;color:var(--text2);margin-top:1px;">${sub}</div>`:''}
     </div>`;
  document.getElementById(`sm-${direction}-summary`).innerHTML =
      tile(`Total ${SM_LABEL[direction]}`, pktReamHead, color, `${total.toLocaleString()} sheets · ${fmt(totalKg)} kg`)
    + tile('Transactions', txs.length.toLocaleString(), 'var(--text)', `${from || '(any)'} → ${to || '(any)'}`);

  // Challan No. / Notes stay editable after the entry for whoever holds this
  // direction's button (owner, 2026-10-05) - see saveTxRef.
  const canEditRef = hasPerm(direction !== 'out' ? 'inv_btn_stock_in' : 'inv_btn_stock_out');
  const rows = txs.map(t => {
    const isGroup = Array.isArray(t.group_ids) && t.group_ids.length > 1;
    // Date over time - same text, half the width.
    const date = fmtDMYT12(t.created_at).replace(' ', '<br>');
    const cls  = t.change > 0 ? 'ledger-pos' : 'ledger-neg';
    const item = [t.paper_type, t.item_size, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).map(esc).join(' · ');
    const job  = txJobCellHtml(t);
    const ps    = packetSize(t.paper_type || '');
    const unit  = packetUnitLabel(t.paper_type || '').toLowerCase();
    const pkts  = t.change / ps;
    // Balance AFTER this entry (server balance_after) - not today's balance,
    // which used to show on every row (owner, 2026-10-23). A split issuance
    // pulled from 2+ brands, so it lists each brand's own balance after.
    const bal   = isGroup ? null : txBalanceAfter(t);
    const balCell = balanceAfterCellHtml(t, ps, unit);
    const txWperPack  = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    const txKg        = txWperPack !== null ? txWperPack * Math.abs(pkts) : null;
    const balKg       = (txWperPack !== null && bal !== null) ? txWperPack * (bal / ps) : null;
    const weightCell  = txKg === null
      ? '<span style="color:var(--text3)">—</span>'
      : `<span class="${cls}" style="font-weight:600;">${fmt(txKg)} kg</span>${!isGroup && balKg !== null ? `<br><span style="color:var(--text2);font-size:11px;">${fmt(balKg)} kg after</span>` : ''}`;
    // Bulk-selection: a grouped row's checkbox ticks/unticks every
    // underlying tx id at once so bulk actions still target the right
    // ledger rows. Selection state is "checked" only when EVERY id in
    // the group is selected.
    const ids = isGroup ? t.group_ids : [t.id];
    const isSel = ids.every(id => stockMovementSel[direction].has(id));
    const clickHandler = isGroup
      ? `toggleStockMovementGroup('${direction}', [${t.group_ids.join(',')}], this.checked)`
      : `toggleStockMovementRow('${direction}', ${t.id}, this.checked)`;
    const groupBadge = isGroup
      ? ` <span style="display:inline-block;background:#ede9fe;color:#5b21b6;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;letter-spacing:0.03em;margin-left:4px;">SPLIT · ${t.group_ids.length}</span>`
      : '';
    // Every row now jumps to History. Split issuance can use any source
    // item because all brands in the paper group share one history modal;
    // openInvHistoryAt finds and flashes the merged row by underlying TX id.
    const historyItemId = isGroup ? t.history_item_id : t.item_id;
    const rowClick = historyItemId ? ` onclick="openInvHistoryAt(${historyItemId}, ${t.id})" title="Open this issuance in History"` : '';
    // Same Reverse the History modal has, right on the report row. The
    // endpoint already hides reversal rows and reversed originals, so
    // every visible row is a candidate; canReverseTx applies the same
    // permission / 30-day / reason rule as the modal.
    const revCall = isGroup
      ? `reverseStockTxGroup([${t.group_ids.join(',')}], ${historyItemId || 'null'})`
      : `reverseStockTx(${t.id}, ${t.item_id || 'null'})`;
    const reverseCell = canReverseTx(t)
      ? `<button class="btn btn-sm bf-delete" style="font-weight:600;padding:3px 8px;font-size:11px;white-space:nowrap;" onclick="event.stopPropagation(); ${revCall}" title="${t.change > 0 ? 'Undo this stock-in entry' : 'Refund this stock-out entry'} — adds a correction that cancels it out">Reverse</button>`
      : '';
    return `<tr data-sm-row="${direction}-${t.id}" class="row-hover-red ${historyItemId ? 'cv-summary-row' : ''} ${isSel?'bulk-row-selected':''}" style="border-bottom:1px solid var(--border);"${rowClick}>
      <td class="bulk-td"><input type="checkbox" class="bulk-check" ${isSel?'checked':''} onclick="event.stopPropagation(); ${clickHandler}"></td>
      <td style="padding:8px 10px;white-space:nowrap;">${canEditRef
        ? `<input type="date" value="${localDateISO(new Date(t.created_at))}" max="${localDateISO()}" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveTxRef('${direction}', [${ids.join(',')}], 'date', this.value)" title="Date - change it and it is saved; the change is logged in this paper's History" class="sm-ref-input" style="width:118px;"><div style="font-size:11px;color:var(--text2);margin-top:2px;">${esc(fmtTime12(t.created_at))}</div>`
        : date}${lateEntryTagHtml(t)}</td>
      <td style="padding:8px 10px;min-width:120px;">${item || '<span style="color:var(--text3)">(deleted item)</span>'}${groupBadge}</td>
      <td style="padding:8px 10px;font-weight:600;white-space:nowrap;" class="${cls}">${fmt(Math.abs(pkts))} ${unit}<br><span style="font-weight:500;font-size:11px;">${Math.abs(t.change).toLocaleString()} sheets</span></td>
      <td style="padding:8px 10px;">${isGroup && t.split_parts ? t.split_parts.map(x => `<div style="font-size:10px;color:var(--text2);text-transform:uppercase;">${esc(x.item_brand || 'no brand')}</div>${txBatchHtml(x)}`).join('') : txBatchHtml(t)}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${balCell}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${weightCell}</td>
      <td style="padding:8px 10px;max-width:95px;">${direction === 'ret' && t.reason !== 'offcut-in' ? esc(RETURN_TYPE_LABELS[t.reason] || t.reason || '') : t.reason === 'offcut-in' ? `${oqTag({ kind: 'offcut' })}${t.job_id ? `<div style="font-size:11px;color:var(--text2);margin-top:2px;">from E-${t.job_id}</div>` : ''}` : esc(t.reason||'')}${txIsQueueOffcutOut(t) ? `<div style="margin-top:3px;">${oqTag({ kind: 'offcut' })}</div>` : ''}</td>
      ${direction !== 'in' ? `<td style="padding:8px 10px;"><div style="min-width:60px;max-width:110px;">${job}</div></td>` : ''}
      <td style="padding:8px 10px;">${canEditRef
        ? wrapEditHtml(t.challan_no || '', '—', `saveTxRef('${direction}', [${ids.join(',')}], 'challan_no', this.value)`, "Challan No. — edit and press Enter; the change is logged in this paper's History", 55, 90)
        : (t.challan_no ? esc(t.challan_no) : '<span style="color:var(--text3)">—</span>')}</td>
      <td style="padding:8px 10px;">${canEditRef
        ? wrapEditHtml(txNotesShown(t), '—', `saveTxRef('${direction}', [${ids.join(',')}], 'notes', this.value)`, "Notes — edit and press Enter; the change is logged in this paper's History", 90, 170)
        : `<div style="max-width:170px;">${esc(txNotesShown(t))}</div>`}${smOffcutNoteHtml(direction, t)}</td>
      <td style="padding:8px 10px;white-space:nowrap;"><div style="display:flex;flex-direction:column;gap:4px;align-items:stretch;">${direction === 'in' && !isGroup ? invStickerBtnHtml(t) : ''}${reverseCell}${direction === 'out' ? editPaperBtnHtml(t, ids, historyItemId) : ''}</div></td>
    </tr>`;
  }).join('');
  const th = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  // Drop any selected ids that fell out of the visible subset.
  for (const id of [...stockMovementSel[direction]]) {
    if (!txs.find(t => t.id === id)) stockMovementSel[direction].delete(id);
  }
  const allVisSel  = txs.length && txs.every(t => stockMovementSel[direction].has(t.id));
  const someVisSel = !allVisSel && txs.some(t => stockMovementSel[direction].has(t.id));
  document.getElementById(`sm-${direction}-content`).innerHTML = txs.length
    ? `<div id="sm-${direction}-bulk-bar" class="bulk-actions" style="display:none;"></div>
       <div class="report-scroll-wrap report-scroll-wrap--fit">
       <table class="ss-table sm-compact" style="width:auto;border-collapse:collapse;font-size:13px;">
         <thead>
           <tr style="background:var(--bg2);">
             <th class="bulk-th"><input type="checkbox" id="sm-${direction}-bulk-all" class="bulk-check" ${allVisSel?'checked':''} onclick="toggleStockMovementAll('${direction}', this.checked)" title="Select all visible"></th>
             <th ${th}>When</th><th ${th}>${invColHeadHtml('sm-' + direction, 'item', 'Item')}</th><th ${th}>Change</th><th ${th}>${invColHeadHtml('sm-' + direction, 'batch', 'Batch')}</th><th ${th} title="Right after this entry - top: this brand, below: total of every brand of this paper">Balance After</th><th ${th}>Weight</th><th ${th}>${invColHeadHtml('sm-' + direction, 'reason', 'Reason')}</th>${direction !== 'in' ? `<th ${th}>Job</th>` : ''}<th ${th}>Challan No.</th><th ${th}>Notes</th><th ${th}></th>
           </tr>
         </thead>
         <tbody>${rows}</tbody>
       </table>
       </div>`
    : (Object.values(state.colPick || {}).some(v => v && v.length)
      ? `<div class="empty">No rows match the green column filters. <button class="btn btn-sm" onclick="stockMovementStates['${direction}'].colPick = {}; renderStockMovement('${direction}', '${from || ''}', '${to || ''}')">Clear column filters</button></div>`
      : `<div class="empty">No ${SM_LABEL[direction].toLowerCase()} entries in this period.</div>`);
  const headChk = document.getElementById(`sm-${direction}-bulk-all`);
  if (headChk) headChk.indeterminate = someVisSel;
  renderStockMovementBulkBar(direction);
}

// ── Totals view (Stock In / Stock Out) ───────────────────────
// Same underlying ledger as the List view, aggregated to one row per
// paper item (Paper Type / Size / GSM / Brand(s)) instead of one row per
// transaction — the "how much of X moved in this window" view. Used to be
// its own sidebar tab with its own filters/fetch; now it's a view-mode
// toggle on Stock In / Stock Out (see setMovementViewMode /
// syncStockTotalFromMovement), sharing that pane's filters and rows. Kept
// as its own state object purely so this aggregation code didn't need a
// rewrite — syncStockTotalFromMovement is the only place that touches it.
const stockTotalStates = {
  in:  { period: 'month', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', rows: [] },
  out: { period: 'month', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', rows: [] },
  ret: { period: 'month', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', rows: [] },
};

// Aggregate the loaded + filtered rows into one row per (paper type, size,
// gsm, fresh/offcut) — sums the transaction count, moved quantity, and the
// matching inventory items' current balance. Shared by render/export/print
// so all three read the exact same numbers.
function computeStockTotalRows(direction) {
  const state = stockTotalStates[direction];
  const { from, to } = periodToDateRange(state.period, state.from, state.to);
  const rawTxs = state.rows.filter(t =>
       (!state.paperType || t.paper_type === state.paperType)
    && (!state.size      || (t.item_size || '') === state.size)
    && (!state.gsm       || String(t.item_gsm || '') === String(state.gsm))
  );
  let total = 0, totalKg = 0, totalCards = 0, totalReams = 0;
  const groups = new Map();
  for (const t of rawTxs) {
    total += smIsIn(direction) ? t.change : -t.change;
    const ps = packetSize(t.paper_type || '');
    const units = Math.abs(t.change) / ps;
    if (isReamPaper(t.paper_type || '')) totalReams += units; else totalCards += units;
    const w = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    if (w !== null) totalKg += w * units;

    const invItem = t.item_id ? inventoryAll.find(i => i.id === t.item_id) : null;
    const isOffcut = !!(invItem && invItem.is_offcut);
    const key = [t.paper_type || '', t.item_size || '', String(t.item_gsm || ''), isOffcut ? '1' : '0'].join('||');
    if (!groups.has(key)) {
      groups.set(key, {
        paperType: t.paper_type || '', size: t.item_size || '', gsm: t.item_gsm || '',
        brands: new Set(), itemIds: new Set(), totalSheets: 0, txCount: 0,
      });
    }
    const g = groups.get(key);
    if (t.item_brand) g.brands.add(t.item_brand);
    if (t.item_id) g.itemIds.add(t.item_id);
    g.totalSheets += Math.abs(t.change);
    g.txCount++;
  }
  const itemRows = [...groups.values()].map(g => {
    const ps   = packetSize(g.paperType);
    const unit = packetUnitLabel(g.paperType).toLowerCase();
    const balSheets = [...g.itemIds].reduce((a, id) => {
      const it = inventoryAll.find(i => i.id === id);
      return a + (it ? (it.current_balance || 0) : 0);
    }, 0);
    return {
      paperType: g.paperType, size: g.size, gsm: g.gsm, brand: [...g.brands].join(' / '),
      unit, txCount: g.txCount,
      totalSheets: g.totalSheets, totalPkts: g.totalSheets / ps,
      balSheets, balPkts: balSheets / ps,
    };
  }).sort((a, b) => {
    if (a.paperType !== b.paperType) return String(a.paperType).localeCompare(String(b.paperType));
    const ag = parseFloat(a.gsm) || 0, bg = parseFloat(b.gsm) || 0;
    if (ag !== bg) return ag - bg;
    return String(a.size || '').localeCompare(String(b.size || ''));
  });
  return { itemRows, rawTxs, from, to, total, totalKg, totalCards, totalReams };
}

function renderStockTotal(direction) {
  // Size/GSM dropdown repopulation is handled by the shared Stock In/Out
  // filter bar's own renderStockMovement → refreshMovementFilterOptions
  // (same underlying rows) — this view no longer owns separate dropdowns.
  const { itemRows, rawTxs, from, to, total, totalKg, totalCards, totalReams } = computeStockTotalRows(direction);
  const color = smIsIn(direction) ? '#166534' : '#A32D2D';
  const fmt   = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const pktReamHead = (totalCards && totalReams)
    ? `${fmt(totalCards)} pkts + ${fmt(totalReams)} reams`
    : totalReams ? `${fmt(totalReams)} reams`
    : `${fmt(totalCards)} pkts`;
  const tile = (label, value, c, sub) =>
    `<div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:5px 12px;min-width:130px;">
       <div style="font-size:9.5px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;">${label}</div>
       <div style="font-size:16px;font-weight:600;color:${c};margin-top:1px;line-height:1.15;">${value}</div>
       ${sub?`<div style="font-size:10.5px;color:var(--text2);margin-top:1px;">${sub}</div>`:''}
     </div>`;
  const summaryEl = document.getElementById(`st-${direction}-summary`);
  if (summaryEl) summaryEl.innerHTML =
      tile(`Total ${SM_LABEL[direction]}`, pktReamHead, color, `${total.toLocaleString()} sheets · ${fmt(totalKg)} kg`)
    + tile('Transactions', rawTxs.length.toLocaleString(), 'var(--text)', `${from || '(any)'} → ${to || '(any)'}`);

  const grandTotalPkts   = itemRows.reduce((a, r) => a + r.totalPkts, 0);
  const grandTotalSheets = itemRows.reduce((a, r) => a + r.totalSheets, 0);
  const contentEl = document.getElementById(`st-${direction}-content`);
  if (!contentEl) return;
  contentEl.innerHTML = !itemRows.length
    ? `<div class="empty">No ${SM_LABEL[direction].toLowerCase()} entries in this period.</div>`
    : `<div class="report-scroll-wrap">
      <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:var(--bg2);">
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Paper Type</th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Size</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">GSM</th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Brand(s)</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Transactions</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Total ${SM_TOTAL[direction]}</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Current Balance</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows.map(r => `
          <tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
            <td style="padding:6px 8px;">${esc(r.paperType || '—')}</td>
            <td style="padding:6px 8px;">${esc(r.size || '—')}</td>
            <td style="padding:6px 8px;text-align:right;">${esc(r.gsm || '—')}</td>
            <td style="padding:6px 8px;">${esc(r.brand || '—')}</td>
            <td style="padding:6px 8px;text-align:right;color:var(--text2);">${r.txCount}</td>
            <td style="padding:6px 8px;text-align:right;font-weight:700;color:${color};">${fmtPkts(r.totalPkts, {keepZero:true})} ${r.unit}</td>
            <td style="padding:6px 8px;text-align:right;font-weight:600;">${fmtPkts(r.balPkts, {keepZero:true})} ${r.unit}<br><span style="color:var(--text2);font-size:11px;">${r.balSheets.toLocaleString()} sheets</span></td>
          </tr>`).join('')}
        </tbody>
        <tfoot>
          <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
            <td colspan="4" style="padding:8px;">Total</td>
            <td style="padding:8px;text-align:right;">${itemRows.reduce((a,r)=>a+r.txCount,0)}</td>
            <td style="padding:8px;text-align:right;color:${color};">${fmtPkts(grandTotalPkts, {keepZero:true})}<br><span style="font-weight:500;font-size:11px;color:var(--text2);">${grandTotalSheets.toLocaleString()} sheets</span></td>
            <td></td>
          </tr>
        </tfoot>
      </table>
      </div>`;
}

async function exportStockTotal(direction) {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const { itemRows } = computeStockTotalRows(direction);
  if (!itemRows.length) { notify('Nothing to export — empty filter result.'); return; }
  const header = ['Paper Type', 'Size', 'GSM', 'Brand(s)', 'Transactions', `Total ${SM_TOTAL[direction]} (packets/reams)`, `Total ${SM_TOTAL[direction]} (sheets)`, 'Current Balance (packets/reams)', 'Current Balance (sheets)'];
  const aoa = reportExcelAoa(header);
  for (const r of itemRows) {
    aoa.push([r.paperType, r.size, r.gsm, r.brand, r.txCount,
      +r.totalPkts.toFixed(2), r.totalSheets,
      +r.balPkts.toFixed(2), r.balSheets]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const { from, to, total, totalKg } = computeStockTotalRows(direction);
  applyReportExcelHeading(ws, header, {
    title: SM_TITLE[direction],
    scope: `Totals · ${stockTotalStates[direction].paperType || 'All paper types'} · ${total.toLocaleString()} sheets · ${(+totalKg.toFixed(2)).toLocaleString()} kg`,
    dateText: `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`,
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Total ' + SM_LABEL[direction]);
  const stamp = localDateISO();
  XLSX.writeFile(wb, `supreme-art-total-${direction}-${stamp}.xlsx`);
  notify('Exported!');
}

function printStockTotal(direction) {
  const { itemRows, from, to, total, totalKg } = computeStockTotalRows(direction);
  const state = stockTotalStates[direction];
  const periodLabel = ({today:'Today', week:'This Week', month:'This Month', all:'All Time', custom:'Custom range'})[state.period] || state.period;
  const color = smIsIn(direction) ? '#166534' : '#A32D2D';
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
  const bodyRows = itemRows.map(r => `<tr>
      <td ${tdL}>${esc(r.paperType || '—')}</td>
      <td ${tdL}>${esc(r.size || '—')}</td>
      <td ${tdR}>${esc(r.gsm || '—')}</td>
      <td ${tdL}>${esc(r.brand || '—')}</td>
      <td ${tdR}>${r.txCount}</td>
      <td style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;color:${color};">${fmtPkts(r.totalPkts,{keepZero:true})} ${r.unit}</td>
      <td ${tdR}>${fmtPkts(r.balPkts,{keepZero:true})} ${r.unit}</td>
    </tr>`).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: SM_TITLE[direction],
        scope: `Totals · ${state.paperType || 'All paper types'} · ${total.toLocaleString()} sheets · ${(+totalKg.toFixed(2)).toLocaleString()} kg`,
        dateText: `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`,
        note: `${periodLabel} · Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      ${itemRows.length ? `
      <table style="width:100%;font-size:9pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">
          <th style="border:1px solid #000;padding:4px;">Paper Type</th>
          <th style="border:1px solid #000;padding:4px;">Size</th>
          <th style="border:1px solid #000;padding:4px;">GSM</th>
          <th style="border:1px solid #000;padding:4px;">Brand(s)</th>
          <th style="border:1px solid #000;padding:4px;">Transactions</th>
          <th style="border:1px solid #000;padding:4px;">Total ${SM_TOTAL[direction]}</th>
          <th style="border:1px solid #000;padding:4px;">Current Balance</th>
        </tr>
        ${bodyRows}
      </table>` : '<div style="font-size:11pt;text-align:center;padding:30px;border:1px dashed #000;">No transactions in this period.</div>'}
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'portrait');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}

// Same cut factor jobPacketsSync() already uses for the job form's own
// Sheets → Packets auto-fill ("1/2" → 2 pieces per raw sheet).
function jobCutPieces(job) {
  const cutStr = (job.particulars && job.particulars.sheet_cut) || '1/1';
  return parseInt(String(cutStr).split('/')[1], 10) || 1;
}

// ── Manual Consumption ───────────────────────────────────────
// "Manual Job Card" is a Stock Out reason for paper issued against an
// offline job reference that isn't a real job in the app (typed free-text
// in Bulk/Single Stock Out — and other reasons like Adjustment can carry
// one too). The server tags the ledger row's notes with "Job Card:
// {value}" whenever the typed reference doesn't resolve to a real job,
// so it survives even though there's no job_id to join against. This
// report surfaces exactly those rows, grouped by (job card no. + paper
// item), so the store keeper can see how many packets went to off-system
// jobs without hunting through
// the full Stock Out ledger.
const manualConsumptionState = { period: 'all', from: '', to: '', paperType: '', size: '', gsm: '', search: '', rows: [], selected: new Set() };

function extractManualJobCardNo(notes) {
  const m = String(notes || '').match(/Job Card:\s*([^·]+)/i);
  return m ? m[1].trim() : '(no reference)';
}

function openManualConsumptionPane() {
  const state = manualConsumptionState;
  const pane  = document.getElementById('rt-manual-consumption');
  if (!pane) return;
  // Its own Reports row (owner, 2026-10-26). Reached any other way without it: the "not available" note, no data loaded.
  if (!rptAllowed('rpt_manual_job_card_consumption')) {
    pane.innerHTML = `<div style="padding:32px;text-align:center;color:var(--text2);background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);"><div style="font-size:16px;font-weight:600;color:var(--text);margin-bottom:6px;">Not available for your role</div><div style="font-size:13px;">The Manual Job Card Consumption report is not on for your role in the Access Register.</div></div>`;
    return;
  }
  const paperOpts = paperTypeList().map(p => `<option value="${esc(p)}"${state.paperType===p?' selected':''}>${esc(p)}</option>`).join('');
  const periodOpts = [['today','Today'],['week','This Week'],['month','This Month'],['all','All Time'],['custom','Custom range…']]
    .map(([v, l]) => `<option value="${v}"${state.period===v?' selected':''}>${l}</option>`).join('');
  pane.innerHTML = `
    <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div id="mc-summary" style="display:flex;flex-wrap:wrap;gap:10px;"></div>
      <div>
        <div class="dash-flbl">Manual Job Card No.</div>
        <input class="filter" type="text" id="mc-search" value="${esc(state.search || '')}" placeholder="e.g. 11729" oninput="setMcSearch(this.value)" style="min-width:160px;">
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportManualConsumption()">Excel</button>
        <button class="btn btn-sm" onclick="printManualConsumption()">Print</button>
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Paper Type</div>
        <select class="filter" id="mc-paper-type" onchange="setMcPaperType(this.value)">
          <option value="">All paper types</option>
          ${paperOpts}
        </select>
      </div>
      <div>
        <div class="dash-flbl">Size</div>
        <select class="filter" id="mc-size" onchange="setMcSize(this.value)"><option value="">All sizes</option></select>
      </div>
      <div>
        <div class="dash-flbl">GSM</div>
        <select class="filter" id="mc-gsm" onchange="setMcGsm(this.value)"><option value="">All GSM</option></select>
      </div>
      <div>
        <div class="dash-flbl">Period</div>
        <select class="filter" id="mc-period" onchange="setMcPeriod(this.value)">${periodOpts}</select>
      </div>
      <div id="mc-custom" style="display:${state.period==='custom'?'flex':'none'};gap:8px;align-items:flex-end;">
        <div><div class="dash-flbl">From</div><input class="filter" type="date" id="mc-from" value="${state.from}" onchange="setMcCustom()"></div>
        <div><div class="dash-flbl">To</div><input class="filter" type="date" id="mc-to" value="${state.to}" onchange="setMcCustom()"></div>
      </div>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="resetMcFilters()">Reset filters</button>
    </div>
    </div>
    <div id="mc-bulk-bar" class="bulk-actions" style="display:none;"></div>
    <div id="mc-content" style="font-size:13px;color:var(--text);">Loading…</div>
  `;
  loadManualConsumption();
}

function setMcPaperType(v) {
  const state = manualConsumptionState;
  state.paperType = v; state.size = ''; state.gsm = '';
  renderManualConsumption();
}
function setMcSize(v) { manualConsumptionState.size = v; renderManualConsumption(); }
function setMcGsm(v)  { manualConsumptionState.gsm  = v; renderManualConsumption(); }
let _mcSearchTimer = null;
function setMcSearch(v) {
  manualConsumptionState.search = String(v || '').trim();
  clearTimeout(_mcSearchTimer);
  _mcSearchTimer = setTimeout(renderManualConsumption, 200);
}
function resetMcFilters() {
  const state = manualConsumptionState;
  state.paperType = ''; state.size = ''; state.gsm = ''; state.search = '';
  const pt = document.getElementById('mc-paper-type'); if (pt) pt.value = '';
  const se = document.getElementById('mc-search'); if (se) se.value = '';
  renderManualConsumption();
}
function setMcPeriod(v) {
  manualConsumptionState.period = v;
  const custom = document.getElementById('mc-custom');
  if (custom) custom.style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') loadManualConsumption();
}
function setMcCustom() {
  const state = manualConsumptionState;
  state.from = document.getElementById('mc-from').value;
  state.to   = document.getElementById('mc-to').value;
  if (state.from && state.to) loadManualConsumption();
}

// Size + GSM dropdowns are scoped to manual-job-card rows only (not the
// full Stock Out ledger), narrowed by the active paper-type filter.
function refreshMcFilterOptions() {
  const state = manualConsumptionState;
  const manualRows = (state.rows || []).filter(t => t.reason === 'manual-job-card');
  const subset = state.paperType ? manualRows.filter(t => t.paper_type === state.paperType) : manualRows;
  const sizes = [...new Set(subset.map(t => t.item_size).filter(Boolean))].sort();
  const gsms  = [...new Set(subset.map(t => t.item_gsm ).filter(Boolean))].sort((a,b) => (+a) - (+b));
  const sizeEl = document.getElementById('mc-size');
  const gsmEl  = document.getElementById('mc-gsm');
  if (sizeEl) {
    if (state.size && !sizes.includes(state.size)) state.size = '';
    sizeEl.innerHTML = '<option value="">All sizes</option>' +
      sizes.map(s => `<option value="${esc(s)}"${state.size===s?' selected':''}>${esc(s)}</option>`).join('');
  }
  if (gsmEl) {
    if (state.gsm && !gsms.map(String).includes(String(state.gsm))) state.gsm = '';
    gsmEl.innerHTML = '<option value="">All GSM</option>' +
      gsms.map(g => `<option value="${esc(g)}"${String(state.gsm)===String(g)?' selected':''}>${esc(g)}</option>`).join('');
  }
}

async function loadManualConsumption() {
  const state = manualConsumptionState;
  const { from, to } = periodToDateRange(state.period, state.from, state.to);
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to)   qs.set('to',   to);
  qs.set('direction', 'out');
  // Manual Consumption wants offcut items' manual-job-card rows. Stock In/Out
  // asks for the same carve-out, so this flag says nothing about archiving —
  // hiding the rows this report has archived is exclude_archived's job, and
  // only this report sends it.
  qs.set('include_offcut_manual', '1');
  qs.set('exclude_archived', '1');
  try {
    const txs = await api('GET', `/api/inventory/transactions?${qs.toString()}`);
    state.rows = txs;
    const liveIds = new Set(txs.map(t => t.id));
    for (const id of [...state.selected]) if (!liveIds.has(id)) state.selected.delete(id);
    renderManualConsumption();
  } catch (e) {
    const el = document.getElementById('mc-content');
    if (el) el.innerHTML = 'Error: ' + esc(e.message);
  }
}

// Groups filtered manual-job-card rows by (job card no. + paper type +
// size + gsm) — brands merged, packet size varies per paper type so
// different papers can't be summed into one physical unit anyway.
// The sign on a Manual Consumption row taken from offcut paper.
const MC_OFFCUT_BADGE = ' <span title="Taken from offcut paper - also in the Offcut report" style="display:inline-block;background:#cffafe;color:#155e75;border:1px solid #67e8f9;font-size:9.5px;font-weight:800;letter-spacing:0.04em;padding:0 6px;border-radius:999px;vertical-align:middle;">OFFCUT</span>';
function computeManualConsumptionRows() {
  const state = manualConsumptionState;
  const { from, to } = periodToDateRange(state.period, state.from, state.to);
  const manualTxs = (state.rows || []).filter(t => t.reason === 'manual-job-card');
  const searchL = state.search.toLowerCase();
  const filtered = manualTxs.filter(t =>
       (!state.paperType || t.paper_type === state.paperType)
    && (!state.size      || (t.item_size || '') === state.size)
    && (!state.gsm       || String(t.item_gsm || '') === String(state.gsm))
    && (!searchL          || searchMatch(extractManualJobCardNo(t.notes), searchL))
  );
  let total = 0, totalKg = 0;
  const groups = new Map();
  for (const t of filtered) {
    const jobCardNo = extractManualJobCardNo(t.notes);
    const amt = Math.abs(t.change);
    total += amt;
    const w  = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    const ps = packetSize(t.paper_type || '');
    if (w !== null) totalKg += w * (amt / ps);
    // Offcut paper is its own row (marked OFFCUT) - never merged with fresh.
    const isOffcut = !!t.item_is_offcut;
    const key = [jobCardNo, t.paper_type || '', t.item_size || '', String(t.item_gsm || ''), isOffcut ? 'offcut' : ''].join('||');
    if (!groups.has(key)) {
      groups.set(key, {
        jobCardNo, paperType: t.paper_type || '', size: t.item_size || '', gsm: t.item_gsm || '', isOffcut,
        brands: new Set(), totalSheets: 0, txCount: 0, txIds: [], latestMs: null, latestRaw: null, enteredBy: new Set(),
      });
    }
    const g = groups.get(key);
    if (t.id) g.txIds.push(t.id);   // once — a second unconditional push used to duplicate every id
    if (t.item_brand) g.brands.add(t.item_brand);
    g.totalSheets += amt;
    g.txCount++;
    if (txByName(t)) g.enteredBy.add(txByName(t));
    const ms = t.created_at ? new Date(t.created_at).getTime() : null;
    // The latest tx doubles as the row's click target in the item History.
    if (ms != null && (g.latestMs == null || ms > g.latestMs)) { g.latestMs = ms; g.latestRaw = t.created_at; g.latestTxId = t.id; g.latestItemId = t.item_id; }
  }
  const rows = [...groups.values()].map(g => {
    const ps   = packetSize(g.paperType);
    const unit = packetUnitLabel(g.paperType).toLowerCase();
    return {
      jobCardNo: g.jobCardNo, paperType: g.paperType, size: g.size, gsm: g.gsm, isOffcut: g.isOffcut,
      brand: [...g.brands].join(' / '), unit, txCount: g.txCount,
      txIds: g.txIds,
      totalSheets: g.totalSheets, totalPkts: g.totalSheets / ps,
      latestAt: g.latestRaw, enteredBy: [...g.enteredBy].join(', '),
      latestTxId: g.latestTxId || null, latestItemId: g.latestItemId || null,
    };
  }).sort((a, b) => {
    const aTime = a.latestAt ? new Date(a.latestAt).getTime() : -Infinity;
    const bTime = b.latestAt ? new Date(b.latestAt).getTime() : -Infinity;
    if (aTime !== bTime) return bTime - aTime; // newest activity first
    if (a.jobCardNo !== b.jobCardNo) return String(b.jobCardNo).localeCompare(String(a.jobCardNo), undefined, { numeric: true });
    return String(a.paperType).localeCompare(String(b.paperType));
  });
  const distinctJobCards = new Set(filtered.map(t => extractManualJobCardNo(t.notes))).size;
  return { rows, filtered, from, to, total, totalKg, distinctJobCards };
}

function renderManualConsumption() {
  refreshMcFilterOptions();
  const { rows, filtered, from, to, total, totalKg, distinctJobCards } = computeManualConsumptionRows();
  const color = '#A32D2D';
  const fmt = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const tile = (label, value, c, sub) =>
    `<div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:5px 12px;min-width:130px;">
       <div style="font-size:9.5px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;">${label}</div>
       <div style="font-size:16px;font-weight:600;color:${c};margin-top:1px;line-height:1.15;">${value}</div>
       ${sub?`<div style="font-size:10.5px;color:var(--text2);margin-top:1px;">${sub}</div>`:''}
     </div>`;
  const summaryEl = document.getElementById('mc-summary');
  if (summaryEl) summaryEl.innerHTML =
      tile('Total Manual Job Card Consumption', fmt(total) + ' sheets', color, `${fmt(totalKg)} kg`)
    + tile('Manual Job Cards', distinctJobCards.toLocaleString(), 'var(--text)', `${from || '(any)'} → ${to || '(any)'}`)
    + tile('Transactions', filtered.length.toLocaleString(), 'var(--text)');

  const grandTotalPkts   = rows.reduce((a, r) => a + r.totalPkts, 0);
  const grandTotalSheets = rows.reduce((a, r) => a + r.totalSheets, 0);
  const contentEl = document.getElementById('mc-content');
  if (!contentEl) return;
  const visibleIds = rows.flatMap(r => r.txIds || []);
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => manualConsumptionState.selected.has(id));
  const someSelected = visibleIds.some(id => manualConsumptionState.selected.has(id));
  renderManualConsumptionBulkBar(rows);
  contentEl.innerHTML = !rows.length
    ? `<div class="empty">No manual job card consumption in this period.</div>`
    : `<div class="report-scroll-wrap">
      <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:var(--bg2);">
            <th style="width:34px;padding:8px;text-align:center;"><input type="checkbox" ${allSelected?'checked':''} ${someSelected&&!allSelected?'data-indeterminate="1"':''} onchange="toggleAllManualConsumption(this.checked)"></th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Manual Job Card No.</th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Paper Type</th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Size</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">GSM</th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Brand(s)</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Transactions</th>
            <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Consumed</th>
            <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Latest Entry</th>
            <th style="width:70px;padding:8px;"></th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => {
            const rowClick = (r.latestItemId && r.latestTxId)
              ? ` onclick="openInvHistoryAt(${r.latestItemId}, ${r.latestTxId})" title="Open this consumption in the item's History"`
              : '';
            return `
          <tr class="row-hover-red${rowClick ? ' cv-summary-row' : ''}" style="border-bottom:1px solid var(--border);"${rowClick}>
            <td style="padding:6px 8px;text-align:center;"><input type="checkbox" ${(r.txIds||[]).every(id=>manualConsumptionState.selected.has(id))?'checked':''} onclick="event.stopPropagation()" onchange="toggleManualConsumptionRow([${(r.txIds||[]).join(',')}], this.checked)"></td>
            <td style="padding:6px 8px;font-weight:700;">${esc(r.jobCardNo)}</td>
            <td style="padding:6px 8px;">${esc(r.paperType || '—')}${r.isOffcut ? MC_OFFCUT_BADGE : ''}</td>
            <td style="padding:6px 8px;">${esc(r.size || '—')}</td>
            <td style="padding:6px 8px;text-align:right;">${esc(r.gsm || '—')}</td>
            <td style="padding:6px 8px;">${esc(r.brand || '—')}</td>
            <td style="padding:6px 8px;text-align:right;color:var(--text2);">${r.txCount}</td>
            <td style="padding:6px 8px;text-align:right;font-weight:700;color:${color};">${fmtPkts(r.totalPkts, {keepZero:true})} ${r.unit}</td>
            <td style="padding:6px 8px;white-space:nowrap;">${r.latestAt ? esc(fmtDMYT12(r.latestAt)) : '—'}</td>
            <td style="padding:6px 8px;text-align:right;"><button class="btn btn-sm btn-danger" onclick="event.stopPropagation(); deleteManualConsumptionRows([${(r.txIds||[]).join(',')}])">Delete</button></td>
          </tr>`;
          }).join('')}
        </tbody>
        <tfoot>
          <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
            <td></td><td colspan="5" style="padding:8px;">Total</td>
            <td style="padding:8px;text-align:right;">${rows.reduce((a,r)=>a+r.txCount,0)}</td>
            <td style="padding:8px;text-align:right;color:${color};">${fmtPkts(grandTotalPkts, {keepZero:true})}<br><span style="font-weight:500;font-size:11px;color:var(--text2);">${grandTotalSheets.toLocaleString()} sheets</span></td>
            <td></td><td></td>
          </tr>
        </tfoot>
      </table>
      </div>`;
  const headCheck = contentEl.querySelector('thead input[data-indeterminate="1"]');
  if (headCheck) headCheck.indeterminate = true;
}

// Sum the consumed quantity behind the selected rows — a row counts only
// once its every underlying tx id is selected, same rule the row's own
// checkbox state follows. Split by pack unit (packets vs reams) so a
// mixed selection reads clearly instead of a misleading combined total.
// Shared by the full render and the selection-only sync below so both
// paths agree on the same label.
function manualConsumptionSelectedQtyLabel(rows) {
  const fmt = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  let selPkts = 0, selReams = 0, selSheets = 0;
  for (const r of rows) {
    if (!(r.txIds||[]).length || !(r.txIds||[]).every(id => manualConsumptionState.selected.has(id))) continue;
    selSheets += r.totalSheets;
    if (isReamPaper(r.paperType || '')) selReams += r.totalPkts; else selPkts += r.totalPkts;
  }
  const qtyParts = [];
  if (selPkts)  qtyParts.push(`${fmt(selPkts)} pkts`);
  if (selReams) qtyParts.push(`${fmt(selReams)} reams`);
  return qtyParts.length ? ` · ${qtyParts.join(' + ')} (${selSheets.toLocaleString()} sheets)` : '';
}
// Sticky bar above the table (same spot Board IN/OUT and Imports use),
// not pinned to the page header — count + quantity, Clear, and the
// actual bulk delete action.
function renderManualConsumptionBulkBar(rows) {
  const bar = document.getElementById('mc-bulk-bar');
  if (!bar) return;
  const n = manualConsumptionState.selected.size;
  if (!n) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  bar.innerHTML = `
    <span class="bulk-count">${n} selected${manualConsumptionSelectedQtyLabel(rows)}</span>
    <button class="btn btn-sm btn-clear" onclick="clearManualConsumptionSelection()">Clear</button>
    <span class="bulk-spacer"></span>
    <button class="btn btn-sm btn-bulk-delete bf-delete" onclick="deleteSelectedManualConsumption()">Delete Selected</button>
  `;
}
function clearManualConsumptionSelection() {
  manualConsumptionState.selected.clear();
  document.querySelectorAll('#mc-content tbody input[type="checkbox"]').forEach(cb => { cb.checked = false; });
  syncManualConsumptionSelectionUI();
}
// Selection-only changes update just the affected checkboxes + the bulk
// bar — never a full renderManualConsumption() re-render. Replacing
// #mc-content's innerHTML while a just-clicked checkbox still had focus
// destroyed that element mid-click, and the browser jumped scroll to
// compensate for the lost focus target. Keeping the existing DOM in
// place avoids that entirely.
function syncManualConsumptionSelectionUI() {
  const { rows } = computeManualConsumptionRows();
  const visibleIds = rows.flatMap(r => r.txIds || []);
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => manualConsumptionState.selected.has(id));
  const someSelected = visibleIds.some(id => manualConsumptionState.selected.has(id));
  const headCheck = document.querySelector('#mc-content thead input[type="checkbox"]');
  if (headCheck) { headCheck.checked = allSelected; headCheck.indeterminate = someSelected && !allSelected; }
  renderManualConsumptionBulkBar(rows);
}
function toggleManualConsumptionRow(ids, checked) {
  for (const id of ids || []) checked ? manualConsumptionState.selected.add(id) : manualConsumptionState.selected.delete(id);
  syncManualConsumptionSelectionUI();
}
function toggleAllManualConsumption(checked) {
  const { rows } = computeManualConsumptionRows();
  rows.flatMap(r => r.txIds || []).forEach(id => checked ? manualConsumptionState.selected.add(id) : manualConsumptionState.selected.delete(id));
  document.querySelectorAll('#mc-content tbody input[type="checkbox"]').forEach(cb => { cb.checked = checked; });
  syncManualConsumptionSelectionUI();
}
async function deleteManualConsumptionRows(ids, skipConfirm = false) {
  const cleanIds = [...new Set((ids || []).filter(Number.isFinite))];
  if (!cleanIds.length) return;
  if (!skipConfirm) {
    const ok = await confirmDialog({
      title: `Move this Manual Job Card Consumption row to Archive?`,
      message: `${cleanIds.length} transaction record${cleanIds.length===1?'':'s'} will be removed from Manual Job Card Consumption and kept in the Archive (restorable). It'll keep showing in Stock In/Out and Total Stock In/Out — this only affects the Manual Job Card Consumption report. The current physical stock balance will not change.`,
      confirmText: 'Move to Archive', danger: true,
    });
    if (!ok) return;
  }
  showSaving(true);
  let deleted = 0, failed = 0;
  for (const id of cleanIds) {
    try { await api('DELETE', `/api/inventory/transactions/${id}?scope=manual`); deleted++; manualConsumptionState.selected.delete(id); }
    catch (e) { failed++; console.error('Manual Consumption delete failed', id, e); }
  }
  showSaving(false);
  await loadManualConsumption();
  notify(`Moved ${deleted} transaction${deleted===1?'':'s'} to Archive${failed?` · ${failed} failed`:''}`);
}
async function deleteSelectedManualConsumption() {
  const ids = [...manualConsumptionState.selected];
  if (!ids.length) return;
  const ok = await confirmDialog({
    title: `Move ${ids.length} selected transaction${ids.length===1?'':'s'} to Archive?`,
    message: "They will be removed from Manual Job Card Consumption and kept in the Archive (restorable). They'll keep showing in Stock In/Out and Total Stock In/Out — this only affects the Manual Job Card Consumption report. Current physical stock balances will not change.",
    confirmText: 'Move to Archive', danger: true,
  });
  if (!ok) return;
  await deleteManualConsumptionRows(ids, true);
}

async function exportManualConsumption() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const { rows, from, to, total, totalKg } = computeManualConsumptionRows();
  if (!rows.length) { notify('Nothing to export — empty filter result.'); return; }
  const header = ['Manual Job Card No.', 'Paper Type', 'Size', 'GSM', 'Brand(s)', 'Transactions', 'Consumed (packets/reams)', 'Consumed (sheets)', 'Latest Entry', 'Entered By'];
  const aoa = reportExcelAoa(header);
  for (const r of rows) {
    aoa.push([r.jobCardNo, r.paperType + (r.isOffcut ? ' (offcut)' : ''), r.size, r.gsm, r.brand, r.txCount,
      +r.totalPkts.toFixed(2), r.totalSheets, r.latestAt ? fmtDMYT12(r.latestAt) : '', r.enteredBy]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, {
    title: 'MANUAL JOB CARD CONSUMPTION REPORT',
    scope: `Total: ${total.toLocaleString()} sheets · ${(+totalKg.toFixed(2)).toLocaleString()} kg`,
    dateText: `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`,
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Manual Job Card Consumption');
  const stamp = localDateISO();
  XLSX.writeFile(wb, `supreme-art-manual-consumption-${stamp}.xlsx`);
  notify('Exported!');
}

function printManualConsumption() {
  const { rows, from, to, total, totalKg } = computeManualConsumptionRows();
  const state = manualConsumptionState;
  const periodLabel = ({today:'Today', week:'This Week', month:'This Month', all:'All Time', custom:'Custom range'})[state.period] || state.period;
  const color = '#A32D2D';
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
  const bodyRows = rows.map(r => `<tr>
      <td ${tdL}>${esc(r.jobCardNo)}</td>
      <td ${tdL}>${esc(r.paperType || '—')}${r.isOffcut ? ' <b>(OFFCUT)</b>' : ''}</td>
      <td ${tdL}>${esc(r.size || '—')}</td>
      <td ${tdR}>${esc(r.gsm || '—')}</td>
      <td ${tdL}>${esc(r.brand || '—')}</td>
      <td ${tdR}>${r.txCount}</td>
      <td style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;color:${color};">${fmtPkts(r.totalPkts,{keepZero:true})} ${r.unit}</td>
      <td ${tdL}>${r.latestAt ? esc(fmtDMYT12(r.latestAt)) : '—'}</td>
    </tr>`).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'MANUAL JOB CARD CONSUMPTION REPORT',
        scope: `${periodLabel} · Total: ${total.toLocaleString()} sheets · ${(+totalKg.toFixed(2)).toLocaleString()} kg`,
        dateText: `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`,
        note: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      ${rows.length ? `
      <table style="width:100%;font-size:9pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">
          <th style="border:1px solid #000;padding:4px;">Manual Job Card No.</th>
          <th style="border:1px solid #000;padding:4px;">Paper Type</th>
          <th style="border:1px solid #000;padding:4px;">Size</th>
          <th style="border:1px solid #000;padding:4px;">GSM</th>
          <th style="border:1px solid #000;padding:4px;">Brand(s)</th>
          <th style="border:1px solid #000;padding:4px;">Transactions</th>
          <th style="border:1px solid #000;padding:4px;">Consumed</th>
          <th style="border:1px solid #000;padding:4px;">Latest Entry</th>
        </tr>
        ${bodyRows}
      </table>` : '<div style="font-size:11pt;text-align:center;padding:30px;border:1px dashed #000;">No manual job card consumption in this period.</div>'}
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'portrait');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}

// ── Offcut Consumption ───────────────────────────────────────
// Automatic offcut issues to tracked E-jobs. Kept separate from Manual
// Consumption (offline job cards) and from normal fresh-stock movement.
const offcutConsumptionState = { dir: 'out', period: 'all', from: '', to: '', paperType: '', jobCard: '', paperQ: '', colPick: {}, rows: [], selected: new Set() };
// Stock Out / Stock In toggle (owner, 2026-11-20).
function setOffcutDir(d) {
  const st = offcutConsumptionState;
  if (st.dir === d) return;
  st.dir = d; st.rows = []; st.selected.clear(); st.colPick = {};
  document.querySelectorAll('#oc-dir button').forEach(b => b.classList.toggle('is-on', b.dataset.dir === d));
  const el = document.getElementById('oc-content'); if (el) el.innerHTML = 'Loading…';
  loadOffcutConsumption();
}

// What the Returns report writes in its Reason column (see stockMovementStates.ret).
const RETURN_TYPE_LABELS = { 'job-return': 'From a job', 'offcut-in': 'Offcut', return: 'Returned', adjustment: 'Adjustment' };

function openOffcutConsumptionPane() {
  const state = offcutConsumptionState;
  const pane = document.getElementById('rt-offcut-consumption');
  if (!pane) return;
  const periodOpts = [['today','Today'],['week','This Week'],['month','This Month'],['all','All Time'],['custom','Custom range…']]
    .map(([v,l]) => `<option value="${v}"${state.period===v?' selected':''}>${l}</option>`).join('');
  const paperOpts = paperTypeList().map(p => `<option value="${esc(p)}"${state.paperType===p?' selected':''}>${esc(p)}</option>`).join('');
  pane.innerHTML = `
    <div id="oc-return-bar" style="display:none;"></div>
    <div id="oc-dir" class="oc-dir">
      <button type="button" data-dir="out" class="${state.dir !== 'in' && state.dir !== 'stock' ? 'is-on' : ''} bf-stockout" onclick="setOffcutDir('out')">Stock Out</button>
      <button type="button" data-dir="in" class="${state.dir === 'in' ? 'is-on' : ''}" onclick="setOffcutDir('in')">Stock In</button>
      <button type="button" data-dir="stock" class="${state.dir === 'stock' ? 'is-on' : ''}" onclick="setOffcutDir('stock')" title="The Patti in stock now">Patti in Stock</button>
    </div>
    <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div id="oc-summary" style="display:flex;gap:10px;flex-wrap:wrap;"></div>
      <div>
        <div class="dash-flbl">Job Card No.</div>
        <input class="filter" type="text" id="oc-jobcard" value="${esc(state.jobCard || '')}" placeholder="E-254 or manual no." title="Matches an E-job (e.g. E-254 or 254) or a Manual Job Card reference" oninput="setOffcutConsumptionJobCard(this.value)" style="min-width:150px;">
      </div>
      <div>
        <div class="dash-flbl">Paper</div>
        <input class="filter" type="search" id="oc-paper-q" value="${esc(state.paperQ || '')}" placeholder="e.g. art 23x36 80 nivea" title="Search the paper - type, size, GSM or brand; every word must match" oninput="setOffcutPaperSearch(this.value)" style="min-width:200px;">
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportOffcutConsumption()">Excel</button>
        <button class="btn btn-sm" onclick="printOffcutConsumption()">Print</button>
      </div>
    </div>
    <div style="display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap;">
      <div><div class="dash-flbl">Paper Type</div><select class="filter" onchange="offcutConsumptionState.paperType=this.value;renderOffcutConsumption()"><option value="">All paper types</option>${paperOpts}</select></div>
      <div><div class="dash-flbl">Period</div><select class="filter" onchange="setOffcutConsumptionPeriod(this.value)">${periodOpts}</select></div>
      <div id="oc-custom" style="display:${state.period==='custom'?'flex':'none'};gap:8px;align-items:flex-end;">
        <div><div class="dash-flbl">From</div><input class="filter" type="date" id="oc-from" value="${state.from}" onchange="setOffcutConsumptionCustom()"></div>
        <div><div class="dash-flbl">To</div><input class="filter" type="date" id="oc-to" value="${state.to}" onchange="setOffcutConsumptionCustom()"></div>
      </div>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="resetOcFilters()">Reset filters</button>
    </div>
    </div>
    <div id="oc-bulk-bar" class="bulk-actions" style="display:none;"></div>
    <div id="oc-content">Loading…</div>`;
  loadOffcutConsumption();
}
function resetOcFilters() {
  const st = offcutConsumptionState;
  st.paperType = ''; st.jobCard = ''; st.paperQ = ''; st.colPick = {};
  openOffcutConsumptionPane();   // rebuilds the dropdowns blank
}
function setOffcutConsumptionPeriod(v) {
  offcutConsumptionState.period = v;
  const el = document.getElementById('oc-custom'); if (el) el.style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') loadOffcutConsumption();
}
function setOffcutConsumptionCustom() {
  offcutConsumptionState.from = document.getElementById('oc-from')?.value || '';
  offcutConsumptionState.to = document.getElementById('oc-to')?.value || '';
  if (offcutConsumptionState.from && offcutConsumptionState.to) loadOffcutConsumption();
}
// Client-side filter against rows already fetched for the period — same
// matcher Stock In/Out's own Job Card No. search uses (E-job by number,
// or a Manual Job Card reference extracted from notes).
let _ocJobCardTimer = null;
function setOffcutConsumptionJobCard(v) {
  offcutConsumptionState.jobCard = String(v || '').trim();
  clearTimeout(_ocJobCardTimer);
  _ocJobCardTimer = setTimeout(renderOffcutConsumption, 200);
}
async function loadOffcutConsumption() {
  const s = offcutConsumptionState;
  const {from,to} = periodToDateRange(s.period, s.from, s.to);
  const dirIn = s.dir === 'in';
  if (s.dir === 'stock') { renderOffcutConsumption(); return; }   // Offcut in Stock: the live balance, nothing to fetch
  const qs = new URLSearchParams(dirIn ? { direction: 'in', include_offcut_in: '1' } : { direction: 'out', include_offcut_auto: '1' });
  if (from) qs.set('from', from); if (to) qs.set('to', to);
  try {
    let rows = await api('GET', `/api/inventory/transactions?${qs.toString()}`);
    // Offcut accepted from the queue ('offcut-in') is in the Returns report, not Stock In - fetch it from there.
    if (dirIn) {
      const rq = new URLSearchParams({ direction: 'in', returns: '1' });
      if (from) rq.set('from', from); if (to) rq.set('to', to);
      const seen = new Set(rows.map(t => t.id));
      rows = rows.concat((await api('GET', `/api/inventory/transactions?${rq.toString()}`)).filter(t => t.reason === 'offcut-in' && !seen.has(t.id)));
    }
    // 'job-consumed' is a normal store-keeper issuance against an offcut
    // item; 'job-auto-offcut' is the silent CTP-forward auto-consumption
    // (see autoConsumeOffcut server-side) — both are real offcut
    // consumption for a job and belong here. The request already passes
    // include_offcut_auto=1 to ask the server for the auto rows at all;
    // this filter was then throwing them straight back out again, so
    // every auto-consumed job (the more common path) never showed up.
    // Every stock-out from an offcut item - job issues AND the other
    // reasons (Sold / Damaged / Adjustment / Manual Job Card), which were
    // silently left out before. The Reason column tells them apart.
    // Offcut is a tag now (owner, 2026-12-11): offcut accepted from the Offcut queue ('offcut-in') and
    // offcut issued from it to a job sit on the plain paper - they belong here too.
    // Patti report (owner, 2026-12-12): Patti items, and the old offcut items that came off a job (tagged OFFCUT, so
    // nothing drops out of every report). Offcut from the Offcut queue is in the Returns report and Stock Out instead.
    s.rows = rows.filter(t => t.item_is_offcut && (dirIn ? (+t.change || 0) > 0 : (+t.change || 0) < 0));
    const liveIds = new Set(s.rows.map(t => t.id));
    for (const id of [...s.selected]) if (!liveIds.has(id)) s.selected.delete(id);
    renderOffcutConsumption();
  } catch (e) { const el=document.getElementById('oc-content'); if(el) el.textContent='Error: '+e.message; }
}
// What the Offcut report writes in its Job / Reason columns.
const OFFCUT_OUT_REASON_LABELS = {
  'job-consumed': 'Job issue', 'job-auto-offcut': 'Auto (CTP)', 'manual-job-card': 'Manual Job Card',
  'job-edit-apply': 'Job edit', sold: 'Sold', damaged: 'Damaged', adjustment: 'Manual adjustment', proofing: 'Proofing',
  // Stock In side
  'opening-balance': 'Opening balance', opening: 'Opening balance', delivery: 'Delivery', 'left-over': 'Left-over', patti: 'Patti', 'job-offcut': 'From a job',
  'offcut-transfer-in': 'Patti from a paper', 'job-auto-offcut-refund': 'Auto refund (CTP)', return: 'Return', 'manual-add': 'Added',
};
function offcutRowJobText(t) {
  if (t && t.job_id) return 'E-' + t.job_id;
  if (t && /Job Card:/i.test(String(t.notes || ''))) return extractManualJobCardNo(t.notes);
  return '—';
}
function offcutRowReason(t) {
  return OFFCUT_OUT_REASON_LABELS[t && t.reason] || (t && t.reason) || '';
}
// Paper search (owner, 2026-11-19): every word typed must be in the paper's type / size / gsm / brand.
function offcutPaperMatch(t, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [t.paper_type, t.item_size, t.item_gsm, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
}
function offcutBaseRows() {
  const st = offcutConsumptionState;
  const jobCardL = (st.jobCard || '').toLowerCase();
  return (st.rows || [])
    .filter(t => !st.paperType || t.paper_type === st.paperType)
    .filter(t => txMatchesJobCardSearch(t, jobCardL))
    .filter(t => offcutPaperMatch(t, st.paperQ))
    .sort((a,b) => new Date(b.created_at)-new Date(a.created_at));
}
function offcutConsumptionRows() {
  return offcutBaseRows().filter(t => invColPass(offcutConsumptionState.colPick, OC_COL_DEFS, t));
}
let _ocPaperTimer = null;
function setOffcutPaperSearch(v) {
  offcutConsumptionState.paperQ = String(v || '');
  clearTimeout(_ocPaperTimer);
  _ocPaperTimer = setTimeout(renderOffcutConsumption, 200);
}
// Same Reverse as Stock Out; greyed at View. Not on the old 'job-auto-offcut' rows:
// moving such a job back to CTP refunds them by itself, so it would refund twice.
function offcutRowReverseBtn(t) {
  if (t.reason === 'job-auto-offcut' || t.reason === 'job-auto-offcut-refund') return '';
  if (t.reason === 'offcut-transfer-in' && t.paired_tx_id) return '';
  if (+t.change > 0) {
    if (!canReverseTx(t) && permLevel('inv_btn_reverse') !== 'view') return '';
    return `<button class="btn btn-sm bf-delete" data-acc="inv_btn_reverse" style="font-weight:600;padding:3px 8px;font-size:11px;white-space:nowrap;" onclick="event.stopPropagation(); reverseStockTx(${t.id}, ${t.item_id || 'null'})" title="Undo this stock-in entry — adds a correction that cancels it out">Reverse</button>`;
  }
  if (!canReverseTx(t) && permLevel('inv_btn_reverse') !== 'view') return '';
  return `<button class="btn btn-sm bf-delete" data-acc="inv_btn_reverse" style="font-weight:600;padding:3px 8px;font-size:11px;white-space:nowrap;" onclick="event.stopPropagation(); reverseStockTx(${t.id}, ${t.item_id || 'null'})" title="Refund this stock-out entry — adds a correction that cancels it out">Reverse</button>`;
}
// Date of an Offcut report row - change it and it is saved (same as the Stock In / Stock Out reports).
async function saveOcTxDate(ids, value) {
  if (!value) { renderOffcutConsumption(); return; }
  try {
    const r = await api('POST', '/api/inventory/tx-ref', { ids, field: 'date', value });
    if (!(r && r.unchanged)) notify('Date saved');
  } catch (e) { notify('Error: ' + e.message); }
  loadOffcutConsumption();
}
// Offcut in Stock (owner, 2026-11-30 - the Offcut button of the Current Balance Summary, moved here so Stock Out,
// Stock In and what is in stock are in one place): the offcut paper with stock, as that button showed it - drawn
// with the Current Balance Summary's own table, its filters left as they were. The Paper search and Paper Type apply.
function withOffcutStockState(fn) {
  const s = invReportState, keep = {};
  const set = { newOffcut: false, offcutMode: 'offcut', offcutInStock: true, stockLevel: '', search: offcutConsumptionState.paperQ || '', paperType: offcutConsumptionState.paperType || '', _laterByItem: null, batchPick: [], groupBy: 'ignore' };
  for (const k of Object.keys(set)) { keep[k] = s[k]; s[k] = set[k]; }
  try { return fn(); } finally { for (const k of Object.keys(keep)) s[k] = keep[k]; }
}
function renderOffcutStockBalance() {
  const sum = document.getElementById('oc-summary'); if (sum) sum.innerHTML = '';
  const bulk = document.getElementById('oc-bulk-bar'); if (bulk) bulk.style.display = 'none';
  withOffcutStockState(() => renderInventoryReport('oc-content'));
}
function renderOffcutConsumption() {
  if (offcutConsumptionState.dir === 'stock') { renderOffcutStockBalance(); return; }
  const rows = offcutConsumptionRows();
  const isIn = offcutConsumptionState.dir === 'in';
  const canDate = isSuperAdmin() || hasPerm(isIn ? 'inv_btn_stock_in' : 'inv_btn_stock_out');
  const canDelete = !isIn && seeBtn('rpt_btn_delete_consumption');   // its own row (owner, 2026-10-27)
  const hasActions = canDelete || rows.some(t => offcutRowReverseBtn(t) || canEditPaperTx(t));
  const totalSheets = rows.reduce((a,t)=>a+Math.abs(+t.change||0),0);
  const totalUnits = rows.reduce((a,t)=>a+(Math.abs(+t.change||0)/packetSize(t.paper_type||'')),0);
  const fmt = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const color = isIn ? '#166534' : '#A32D2D';
  const sum = document.getElementById('oc-summary');
  if (sum) sum.innerHTML = `<div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:5px 12px;min-width:130px;"><div style="font-size:9.5px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;">Total Offcut ${isIn ? 'Stock In' : 'Stock Out'}</div><div style="font-size:16px;font-weight:600;color:${color};line-height:1.15;">${fmt(totalUnits)} packets / reams</div><div style="font-size:10.5px;color:var(--text2);">${totalSheets.toLocaleString()} sheets</div></div><div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:5px 12px;min-width:110px;"><div style="font-size:9.5px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;">Transactions</div><div style="font-size:16px;font-weight:600;line-height:1.15;">${rows.length}</div></div>`;
  const el = document.getElementById('oc-content'); if (!el) return;
  const visibleIds = rows.map(t => t.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => offcutConsumptionState.selected.has(id));
  const someSelected = visibleIds.some(id => offcutConsumptionState.selected.has(id));
  renderOffcutConsumptionBulkBar(rows, canDelete);
  if (!rows.length) {
    const colOn = Object.values(offcutConsumptionState.colPick || {}).some(v => v && v.length);
    el.innerHTML = colOn ? '<div class="empty">No rows match the Reason filter. <button class="btn btn-sm" onclick="offcutConsumptionState.colPick = {}; renderOffcutConsumption()">Clear it</button></div>'
      : (offcutConsumptionState.paperQ.trim() ? '<div class="empty">No paper matches the search.</div>' : `<div class="empty">No Patti ${isIn ? 'stock in' : 'issuance'} in this period.</div>`);
    return;
  }
  // Fits the screen (owner, 2026-11-20): one Paper column (type size gsm, brand under it), notes cut to 2 lines (all
  // of it on hover), buttons stacked, tight padding - every column only as wide as it needs, Notes takes what is left.
  const dash = '<span style="color:var(--text3)">—</span>';
  el.innerHTML = `<div class="report-scroll-wrap">
    <table class="ss-table oc-tbl">
      <thead><tr>
        ${canDelete ? `<th class="oc-fit" style="text-align:center;"><input type="checkbox" ${allSelected?'checked':''} ${someSelected&&!allSelected?'data-indeterminate="1"':''} onchange="toggleAllOffcutConsumption(this.checked)"></th>` : ''}
        <th class="oc-fit">When</th><th class="oc-fit">Job</th><th class="oc-fit">${invColHeadHtml('oc', 'reason', 'Reason')}</th><th class="${isIn ? 'oc-paper' : 'oc-grow'}">Paper</th>
        <th class="oc-fit" style="text-align:right;">${isIn ? 'Added' : 'Issued'}</th>
        ${isIn ? `<th class="oc-fit">Challan</th><th class="oc-notes">Notes</th>` : ''}
        <th class="oc-fit">By</th>
        ${hasActions ? '<th class="oc-fit"></th>' : ''}
      </tr></thead>
      <tbody>${rows.map(t => {
        const ps = packetSize(t.paper_type || '');
        const unit = packetUnitLabel(t.paper_type || '').toLowerCase();
        const rowClick = t.item_id ? ` onclick="openInvHistoryAt(${t.item_id}, ${t.id})" title="Open this entry in the item's History"` : '';
        const paper = ([t.paper_type, t.item_size, t.item_gsm ? t.item_gsm + 'gsm' : ''].filter(Boolean).join(' ') || '—') + (isPattiItem(t) ? '' : ' (OFFCUT)');
        const notes = isIn ? String(txNotesShown(t) || '') : '';
        // Stock In: a real job only - an "offcut from a paper" row carries the stock-out's note ("Job Card: For off Cut
        // Issue"), which is a note, not a job; it stays in Notes.
        const jobTxt = isIn ? (t.job_id ? 'E-' + t.job_id : '—') : String(offcutRowJobText(t) || '—');
        // The part before the @ (full address on hover), as the History window does; a Station entry: its operator.
        const byShort = withPersonCode(t.actor_name) || (t.user_email ? userLabel(t.user_email) : (txByName(t) || '—'));
        const acts = hasActions ? [offcutRowReverseBtn(t), editPaperBtnHtml(t, [t.id], t.item_id), canDelete ? `<button class="btn btn-sm btn-danger" onclick="event.stopPropagation(); deleteOffcutConsumptionRows([${t.id}])">Delete</button>` : ''].filter(Boolean).join('') : '';
        return `<tr data-oc-row="${t.id}" class="row-hover-red${t.item_id ? ' cv-summary-row' : ''}"${rowClick}>
          ${canDelete ? `<td class="oc-fit" style="text-align:center;"><input type="checkbox" ${offcutConsumptionState.selected.has(t.id)?'checked':''} onclick="event.stopPropagation()" onchange="toggleOffcutConsumptionRow(${t.id}, this.checked)"></td>` : ''}
          <td class="oc-fit">${canDate
            ? `<input type="date" value="${localDateISO(new Date(t.created_at))}" max="${localDateISO()}" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveOcTxDate([${t.id}], this.value)" title="Date - change it and it is saved; the change is logged in this paper's History" class="sm-ref-input oc-date"><div class="oc-sub">${esc(fmtTime12(t.created_at))}</div>`
            : `${esc(fmtDMY(t.created_at))}<div class="oc-sub">${esc(fmtTime12(t.created_at))}</div>`}${lateEntryTagHtml(t)}</td>
          <td class="oc-fit" style="font-weight:700;">${jobTxt === '—' ? dash : `<div class="oc-ell" style="max-width:90px;" title="${esc(jobTxt)}">${esc(jobTxt)}</div>`}</td>
          <td class="oc-fit" style="${t.job_id || isIn ? '' : 'color:#9a3412;font-weight:600;'}"><div class="oc-ell" style="max-width:130px;" title="${esc(offcutRowReason(t))}">${esc(offcutRowReason(t))}</div></td>
          <td class="oc-paper${isIn ? '' : ' oc-grow'}"><div class="oc-ell"${isIn ? ' style="max-width:210px;"' : ''} title="${esc(paper + (t.item_brand ? ' · ' + t.item_brand : ''))}">${esc(paper)}</div>${t.item_brand ? `<div class="oc-sub">${esc(t.item_brand)}</div>` : ''}</td>
          <td class="oc-fit" style="text-align:right;font-weight:700;color:${color};">${fmt(Math.abs(t.change)/ps)} ${unit}<div class="oc-sub" style="font-weight:500;">${Math.abs(t.change).toLocaleString()} sh</div></td>
          ${isIn ? `<td class="oc-fit">${t.challan_no ? esc(t.challan_no) : dash}</td><td class="oc-notes">${notes ? `<div class="oc-clamp" title="${esc(notes)}">${esc(notes)}</div>` : dash}</td>` : ''}
          <td class="oc-fit"><div class="oc-ell" style="max-width:110px;" title="${esc(t.actor_name ? txByTitle(t) : (t.user_email || ''))}">${esc(byShort)}</div></td>
          ${hasActions ? `<td class="oc-fit"><div class="oc-acts">${acts}</div></td>` : ''}
        </tr>`;
      }).join('')}</tbody>
    </table>
  </div>`;
  const headCheck = el.querySelector('thead input[data-indeterminate="1"]');
  if (headCheck) headCheck.indeterminate = true;
}
// Sticky bar above the table (same spot Board IN/OUT and Imports use),
// not pinned to the page header — count + quantity, Clear, and the
// actual bulk delete action. Only admins get checkboxes at all (see
// canDelete in renderOffcutConsumption), so the bar stays hidden for
// everyone else too.
function renderOffcutConsumptionBulkBar(rows, canDelete) {
  const bar = document.getElementById('oc-bulk-bar');
  if (!bar) return;
  const n = offcutConsumptionState.selected.size;
  if (!canDelete || !n) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  const fmt = n2 => Number.isInteger(n2) ? n2.toLocaleString() : (+n2.toFixed(2)).toLocaleString();
  let selPkts = 0, selReams = 0, selSheets = 0;
  for (const t of rows) {
    if (!offcutConsumptionState.selected.has(t.id)) continue;
    const chg = Math.abs(+t.change || 0);
    selSheets += chg;
    const units = chg / packetSize(t.paper_type || '');
    if (isReamPaper(t.paper_type || '')) selReams += units; else selPkts += units;
  }
  const qtyParts = [];
  if (selPkts)  qtyParts.push(`${fmt(selPkts)} pkts`);
  if (selReams) qtyParts.push(`${fmt(selReams)} reams`);
  const qtyLabel = qtyParts.length ? ` · ${qtyParts.join(' + ')} (${selSheets.toLocaleString()} sheets)` : '';
  bar.innerHTML = `
    <span class="bulk-count">${n} selected${qtyLabel}</span>
    <button class="btn btn-sm btn-clear" onclick="clearOffcutConsumptionSelection()">Clear</button>
    <span class="bulk-spacer"></span>
    <button class="btn btn-sm btn-bulk-delete bf-delete" onclick="deleteSelectedOffcutConsumption()">Delete Selected</button>
  `;
}
function clearOffcutConsumptionSelection() {
  offcutConsumptionState.selected.clear();
  renderOffcutConsumption();
}
function toggleOffcutConsumptionRow(id, checked) {
  checked ? offcutConsumptionState.selected.add(id) : offcutConsumptionState.selected.delete(id);
  renderOffcutConsumption();
}
function toggleAllOffcutConsumption(checked) {
  offcutConsumptionRows().forEach(t => checked ? offcutConsumptionState.selected.add(t.id) : offcutConsumptionState.selected.delete(t.id));
  renderOffcutConsumption();
}
async function deleteOffcutConsumptionRows(ids, skipConfirm = false) {
  if (!(isSuperAdmin() || hasPerm('rpt_btn_delete_consumption'))) { notify('Deleting consumption rows is not on for your role.'); return; }
  const cleanIds = [...new Set((ids || []).filter(Number.isFinite))];
  if (!cleanIds.length) return;
  if (!skipConfirm) {
    const ok = await confirmDialog({
      title: 'Delete this Patti row?',
      message: 'It moves to the Archive (Archive → Stock Entries), where an admin can restore it, and leaves this report. The stock balance does not change.',
      confirmText: 'Delete', danger: true,
    });
    if (!ok) return;
  }
  showSaving(true);
  let deleted=0, failed=0;
  for (const id of cleanIds) {
    try { await api('DELETE', `/api/inventory/transactions/${id}`); deleted++; offcutConsumptionState.selected.delete(id); }
    catch(e) { failed++; console.error('Offcut Consumption delete failed', id, e); }
  }
  showSaving(false);
  await loadOffcutConsumption();
  notify(`Deleted ${deleted} transaction${deleted===1?'':'s'}${failed?` · ${failed} failed`:''}`);
}
async function deleteSelectedOffcutConsumption() {
  const ids = [...offcutConsumptionState.selected];
  if (!ids.length) return;
  const ok = await confirmDialog({
    title: `Delete ${ids.length} selected transaction${ids.length===1?'':'s'}?`,
    message: 'They will be removed from the Patti report and inventory history. Current physical stock balances will not change.',
    confirmText: 'Delete Selected', danger: true,
  });
  if (!ok) return;
  await deleteOffcutConsumptionRows(ids, true);
}
async function exportOffcutConsumption() {
  try { await ensureXlsx(); } catch(e) { notify(e.message); return; }
  if (offcutConsumptionState.dir === 'stock') {   // Offcut in Stock: the Current Balance Summary's Excel, as its Offcut button made it
    const s = invReportState, keep = {};
    const set = { newOffcut: false, offcutMode: 'offcut', offcutInStock: true, stockLevel: '', search: offcutConsumptionState.paperQ || '', paperType: offcutConsumptionState.paperType || '', _laterByItem: null, batchPick: [], groupBy: 'ignore' };
    for (const k of Object.keys(set)) { keep[k] = s[k]; s[k] = set[k]; }
    try { await exportInventoryReport(); } finally { for (const k of Object.keys(keep)) s[k] = keep[k]; }
    return;
  }
  const rows=offcutConsumptionRows(); if(!rows.length){notify('Nothing to export.');return;}
  const isIn = offcutConsumptionState.dir === 'in';
  const header=['When','E-Job No.','Reason','Paper Type','Size','GSM','Brand',isIn?'Added Sheets':'Issued Sheets',isIn?'Added Packets/Reams':'Issued Packets/Reams',isIn?'Entered By':'Issued By'];
  const aoa=reportExcelAoa(header);
  rows.forEach(t=>aoa.push([fmtDMYT12(t.created_at),offcutRowJobText(t),offcutRowReason(t),t.paper_type||'',t.item_size||'',t.item_gsm||'',t.item_brand||'',Math.abs(t.change),+(Math.abs(t.change)/packetSize(t.paper_type||'')).toFixed(2),txByName(t)]));
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, {
    title: isIn ? 'PATTI REPORT - STOCK IN' : 'PATTI REPORT - STOCK OUT',
    scope: offcutConsumptionScope(),
    dateText: offcutConsumptionDateText(),
  });
  applyReportExcelCols(ws, header, aoa);
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,isIn?'Patti Stock In':'Patti Stock Out');XLSX.writeFile(wb,`supreme-art-patti-${isIn?'stock-in':'stock-out'}-${localDateISO()}.xlsx`);
  notify('Exported!');
}
// Scope / date lines shared by this report's print and Excel headings.
function offcutConsumptionScope() {
  const s = offcutConsumptionState;
  return [s.paperType || 'All paper types', s.jobCard ? `Job ${s.jobCard}` : ''].filter(Boolean).join(' · ');
}
function offcutConsumptionDateText() {
  const s = offcutConsumptionState;
  const { from, to } = periodToDateRange(s.period, s.from, s.to);
  return `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`;
}
function printOffcutConsumption() {
  if (offcutConsumptionState.dir === 'stock') { withOffcutStockState(() => printInventoryReport()); return; }
  const isIn = offcutConsumptionState.dir === 'in';
  const rows=offcutConsumptionRows(); const td='style="border:1px solid #000;padding:4px;"';
  const body=rows.map(t=>`<tr><td ${td}>${esc(fmtDMYT12(t.created_at))}</td><td ${td}>${esc(offcutRowJobText(t))}</td><td ${td}>${esc(offcutRowReason(t))}</td><td ${td}>${esc(t.paper_type||'')}</td><td ${td}>${esc(t.item_size||'')}</td><td ${td}>${esc(t.item_gsm||'')}</td><td ${td}>${esc(t.item_brand||'')}</td><td ${td}>${Math.abs(t.change).toLocaleString()} sheets</td></tr>`).join('');
  const area=document.getElementById('print-area');area.innerHTML=`
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
    <div style="margin-bottom:8px;">${reportPrintHeading({
      title: isIn ? 'PATTI REPORT - STOCK IN' : 'PATTI REPORT - STOCK OUT',
      scope: offcutConsumptionScope(),
      dateText: offcutConsumptionDateText(),
      note: `Generated: ${fmtDMYT12(new Date())}`,
    })}</div>
    ${rows.length?`<table style="width:100%;border-collapse:collapse;font-size:9pt;"><tr style="background:#f7f1ea;"><th ${td}>When</th><th ${td}>E-Job No.</th><th ${td}>Reason</th><th ${td}>Paper Type</th><th ${td}>Size</th><th ${td}>GSM</th><th ${td}>Brand</th><th ${td}>${isIn?'Added':'Issued'}</th></tr>${body}</table>`:`<div style="text-align:center;padding:30px;border:1px dashed #000;">No offcut ${isIn?'stock in':'issuance'} in this period.</div>`}</div>`;reportPrintPrepare(area, 'portrait');window.print();setTimeout(()=>area.innerHTML='',500);
}

// Rows for Print/Export: if the user has checked specific rows via the bulk
// checkboxes, that's an explicit "only these" choice — it wins outright over
// whatever the Paper Type / Size / GSM filters currently say (checked rows
// only ever come from what's already visible under the current filter, so
// there's nothing to reconcile). Otherwise falls back to the same filter
// chain renderStockMovement() uses, so Print/Export always mirror the screen.
// Balance right after a ledger row, in sheets (server balance_after); null
// when the item is gone or the server did not send it.
function txBalanceAfter(t) {
  return (t && t.balance_after !== null && t.balance_after !== undefined && t.balance_after !== '') ? +t.balance_after : null;
}
// Every brand's total right after a ledger row (server group_balance_after).
function txGroupAfter(t) {
  return (t && t.group_balance_after !== null && t.group_balance_after !== undefined && t.group_balance_after !== '') ? +t.group_balance_after : null;
}
// The brand line(s) of a Stock In/Out row: [{ brand, after }] in sheets.
function balanceAfterBrands(t) {
  const isGroup = Array.isArray(t.group_ids) && t.group_ids.length > 1;
  if (isGroup) return (Array.isArray(t.split_balances) ? t.split_balances : []).filter(x => txBalanceAfter({ balance_after: x.after }) !== null).map(x => ({ brand: x.brand, after: +x.after }));
  const bal = txBalanceAfter(t);
  return bal === null ? [] : [{ brand: t.item_brand || 'no brand', after: bal }];
}
// Stock In/Out "Balance After" (owner, 2026-10-23): this brand's balance
// after the entry on top - green for stock in, red for stock out - and the
// total of every brand of that paper beneath in black. A paper with one
// brand shows just its balance, as before.
function balanceAfterCellHtml(t, ps, unit) {
  const fmt = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const isGroup = Array.isArray(t.group_ids) && t.group_ids.length > 1;
  const brands = balanceAfterBrands(t);
  const total = txGroupAfter(t);
  if (!isGroup && (total === null || !(+t.group_items > 1))) {
    return brands.length
      ? `${fmt(brands[0].after / ps)} ${unit}<br><span style="color:var(--text2);font-size:11px;">${brands[0].after.toLocaleString()} sheets</span>`
      : '<span style="color:var(--text3)">—</span>';
  }
  if (!brands.length && total === null) return '<span style="color:var(--text3)">split</span>';
  const colour = t.change > 0 ? '#166534' : '#A32D2D';
  return brands.map(b => `<div style="font-weight:600;color:${colour};">${isGroup ? esc(b.brand) + ' ' : ''}${fmt(b.after / ps)} ${unit}</div>`).join('')
    + (total === null ? '' : `<div style="font-weight:700;color:var(--text);"><span style="font-size:10px;font-weight:600;color:var(--text2);">total</span> ${fmt(total / ps)} ${unit}</div><div style="color:var(--text2);font-size:11px;">${total.toLocaleString()} sheets</div>`);
}
function splitBalancesText(t, ps) {
  const parts = Array.isArray(t.split_balances) ? t.split_balances.filter(x => txBalanceAfter({ balance_after: x.after }) !== null) : [];
  return parts.length ? parts.map(x => `${x.brand} ${Math.round(+x.after / ps * 100) / 100}`).join(' / ') : 'split';
}
function stockMovementPrintRows(direction) {
  const state = stockMovementStates[direction];
  const sel = stockMovementSel[direction];
  if (sel && sel.size) return collapseSplitIssuances(state.rows.filter(t => sel.has(t.id)));
  return smBaseRows(direction).filter(t => invColPass(state.colPick, INV_COL_DEFS, t));
}

// Print using the same A4 portrait layout as the old Stock Report — direction
// is implied by which pane invoked it.
function printStockMovement(direction) {
  const state = stockMovementStates[direction];
  const { from, to } = periodToDateRange(state.period, state.from, state.to);
  const rows = stockMovementPrintRows(direction);
  const dirLabel = direction === 'ret' ? 'Returns (paper sent back, Returned / Adjustment)' : direction === 'in' ? 'Stock In (additions only)' : 'Stock Out (deductions only)';
  const periodLabel = ({today:'Today', week:'This Week', month:'This Month', all:'All Time', custom:'Custom range'})[state.period] || state.period;
  let total = 0;
  for (const t of rows) total += smIsIn(direction) ? t.change : -t.change;
  const color = smIsIn(direction) ? '#166534' : '#A32D2D';

  const tableRows = rows.map(t => {
    const date = fmtDMYT12(t.created_at);
    const item = [t.paper_type, t.item_size, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).map(esc).join(' · ');
    const job  = t.job_id ? `E-${t.job_id}${t.job_code?' · '+esc(t.job_code):''}${t.pass_from_job ? ` (from E-${t.pass_from_job})` : ''}` : '—';
    const ps   = packetSize(t.paper_type || '');
    const unit = packetUnitLabel(t.paper_type || '').toLowerCase();
    const fmt  = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
    const pkts = Math.abs(t.change / ps);
    const isGroup = Array.isArray(t.group_ids) && t.group_ids.length > 1;
    const bal  = isGroup ? null : txBalanceAfter(t);
    const tot  = txGroupAfter(t);
    const balCell = (isGroup ? esc(splitBalancesText(t, ps)) + ' ' + unit
      : bal === null ? '—' : `${fmt(bal/ps)} ${unit}<br><span style="font-size:8pt;">${bal.toLocaleString()} sheets</span>`)
      + ((tot !== null && (isGroup || +t.group_items > 1)) ? `<br><b>total ${fmt(tot/ps)} ${unit}</b>` : '');
    const tdL = 'style="border:1px solid #000;padding:4px;"';
    const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
    const tdChg = `style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;color:${t.change>0?'#166534':'#A32D2D'};"`;
    return `<tr>
      <td ${tdL}>${date}</td>
      <td ${tdL}>${item}</td>
      <td ${tdChg}>${fmt(pkts)} ${unit}<br><span style="font-size:8pt;font-weight:normal;">${Math.abs(t.change).toLocaleString()} sheets</span></td>
      <td ${tdR}>${balCell}</td>
      <td ${tdL}>${esc(t.reason||'')}</td>
      ${direction !== 'in' ? `<td ${tdL}>${job}</td>` : ''}
      <td ${tdL}>${esc(txNotesShown(t))}${smOffcutText(direction, t) ? `<br><i>${esc(smOffcutText(direction, t))}</i>` : ''}</td>
    </tr>`;
  }).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: SM_TITLE[direction],
        scope: stockMovementScope(direction),
        dateText: `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`,
        note: `${dirLabel} · ${periodLabel} · Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:10pt;border:1px solid #000;border-collapse:collapse;margin-bottom:10px;">
        <tr style="background:#f7f1ea;">
          <td style="border:1px solid #000;padding:4px 8px;"><b>Total</b><br><span style="color:${color};font-size:13pt;font-weight:bold;">${total.toLocaleString()}</span> sheets</td>
          <td style="border:1px solid #000;padding:4px 8px;"><b>Transactions</b><br><span style="font-size:13pt;font-weight:bold;">${rows.length}</span></td>
        </tr>
      </table>
      ${rows.length ? `
      <table style="width:100%;font-size:9pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#eee;">
          <th style="border:1px solid #000;padding:4px;text-align:left;">When</th>
          <th style="border:1px solid #000;padding:4px;text-align:left;">Item</th>
          <th style="border:1px solid #000;padding:4px;text-align:right;">Change<br><span style="font-weight:normal;font-size:8pt;">(sheets / pkts·reams)</span></th>
          <th style="border:1px solid #000;padding:4px;text-align:right;">Balance After</th>
          <th style="border:1px solid #000;padding:4px;text-align:left;">Reason</th>
          ${direction !== 'in' ? '<th style="border:1px solid #000;padding:4px;text-align:left;">Job</th>' : ''}
          <th style="border:1px solid #000;padding:4px;text-align:left;">Notes</th>
        </tr>
        ${tableRows}
      </table>` : '<div style="font-size:11pt;text-align:center;padding:30px;border:1px dashed #000;">No transactions in this period.</div>'}
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'portrait');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}
// Scope line shared by this report's print and Excel headings. Checked rows
// win over the filters, same rule stockMovementPrintRows follows.
function stockMovementScope(direction) {
  const state = stockMovementStates[direction];
  const picked = stockMovementSel[direction].size;
  return picked ? `${picked} selected row${picked === 1 ? '' : 's'}` : (state.paperType || 'All paper types');
}

// Export the Stock In / Stock Out pane (whichever direction is open) to an
// .xlsx file. Checked rows (if any) win outright, same as Print — otherwise
// the same filter rules as the on-screen table (paper type / size / gsm /
// date range) so the file mirrors what's visible. One sheet per direction;
// the filename includes the direction and a date stamp.
async function exportStockMovement(direction) {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const state = stockMovementStates[direction];
  const txs = stockMovementPrintRows(direction);
  if (!txs.length) { notify('Nothing to export — empty filter result.'); return; }
  // Every column the report shows on screen (Balance After, Weight and
  // Challan No. were missing), worked out the same way as the screen rows.
  const header = ['When', 'Item', 'Change (Packets/Reams)', 'Change (Sheets)', 'Balance After (Packets/Reams)', 'Balance After (Sheets)',
    'Total After, All Brands (Packets/Reams)', 'Total After, All Brands (Sheets)', 'Weight (kg)', 'Weight After (kg)', 'Reason', 'Job', 'Challan No.', 'Entered by', 'Notes'];
  // Stock In has no Job column (owner, 2026-10-16).
  const showJob = direction !== 'in';
  const jobCol = header.indexOf('Job');
  if (!showJob) header.splice(jobCol, 1);
  const aoa = reportExcelAoa(header);
  const r2 = (n) => Math.round(n * 100) / 100;
  for (const t of txs) {
    const isGroup = Array.isArray(t.group_ids) && t.group_ids.length > 1;
    const item = [t.paper_type, t.item_size, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).join(' · ');
    const job  = t.job_id ? `E-${t.job_id}${t.job_code ? ' · ' + t.job_code : ''}${t.pass_from_job ? ` (from E-${t.pass_from_job})` : ''}` : '';
    const ps   = packetSize(t.paper_type || '');
    const pkts = t.change / ps;
    // Balance after this entry; a split issuance lists each brand's.
    const bal  = isGroup ? null : txBalanceAfter(t);
    const wPer = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    const row = [
      fmtDMYT12(t.created_at),
      item,
      r2(Math.abs(pkts)),
      Math.abs(t.change),
      isGroup ? splitBalancesText(t, ps) : bal === null ? '' : r2(bal / ps),
      isGroup ? '' : bal === null ? '' : bal,
      txGroupAfter(t) === null ? '' : r2(txGroupAfter(t) / ps),
      txGroupAfter(t) === null ? '' : txGroupAfter(t),
      wPer !== null ? r2(wPer * Math.abs(pkts)) : '',
      (!isGroup && wPer !== null && bal !== null) ? r2(wPer * (bal / ps)) : '',
      t.reason || '',
      job,
      t.challan_no || '',
      txByName(t),
      [txNotesShown(t), smOffcutText(direction, t)].filter(Boolean).join(' | '),
    ];
    if (!showJob) row.splice(jobCol, 1);
    aoa.push(row);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const { from, to } = periodToDateRange(state.period, state.from, state.to);
  applyReportExcelHeading(ws, header, {
    title: SM_TITLE[direction],
    scope: stockMovementScope(direction),
    dateText: `Date: ${fmtDMY(from) || '(any)'} to ${fmtDMY(to) || '(any)'}`,
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  const sheetName = SM_LABEL[direction];
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const stamp = localDateISO();
  const filterTag = state.paperType ? `-${state.paperType.replace(/\s+/g,'-').toLowerCase()}` : '';
  XLSX.writeFile(wb, `supreme-art-stock-${direction}${filterTag}-${stamp}.xlsx`);
  notify('Exported!');
}

