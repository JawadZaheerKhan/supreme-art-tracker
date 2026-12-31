// ── Imports (booked-but-not-arrived shipments) ───────────────
// Imports sit alongside inventory but represent future stock. When an import
// is "Received" the server creates a stock-in transaction on the matching
// item (auto-creating the item if it doesn't exist yet), so the rest of the
// app (history, summary, balance) starts seeing those packets immediately.
let importsCache = [];

async function loadImports() {
  try {
    importsCache = await api('GET', '/api/imports');
  } catch (e) {
    importsCache = [];
    notify('Error loading imports: ' + e.message);
  }
}

// Page-level state for the Imports view (full page, not modal).
// Two independent single-date filters: expected arrival, and booking date.
// Either can be set on its own; setting both narrows to rows matching both.
const importsPageState = {
  status: 'pending',
  paperType: '',
  expectedDate: '',
  bookedDate: '',
};

// Open the Imports full-page view. Routes through openReportsGroup so the
// reports landing hides and the sidebar/back button work like the other
// report sections (Stocks, Analysis).
function openImportsPage() {
  openReportsGroup('imports-group');
  renderImportsPage();
  loadImports().then(renderImportsTable);
}

// Build the page chrome (header, filters, table container) into #rt-imports
// each time we open. We rebuild rather than reuse so a filter reset is just
// a re-open and the markup always reflects current state.
function renderImportsPage() {
  const state = importsPageState;
  const pane  = document.getElementById('rt-imports');
  if (!pane) return;
  const paperOpts  = paperTypeList().map(p => `<option value="${esc(p)}"${state.paperType===p?' selected':''}>${esc(p)}</option>`).join('');
  pane.innerHTML = `
    <div id="imp-return-bar" style="display:none;"></div>
    <div style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Status</div>
        <select class="filter" id="imp-status" onchange="setImportsFilter('status', this.value)">
          <option value="pending"${state.status==='pending'?' selected':''}>Pending only</option>
          <option value="all"${state.status==='all'?' selected':''}>All</option>
          <option value="received"${state.status==='received'?' selected':''}>Received only</option>
          <option value="cancelled"${state.status==='cancelled'?' selected':''}>Cancelled only</option>
        </select>
      </div>
      <div>
        <div class="dash-flbl">Paper Type</div>
        <select class="filter" id="imp-paper-filter" onchange="setImportsFilter('paperType', this.value)">
          <option value="">All paper types</option>
          ${paperOpts}
        </select>
      </div>
      <div>
        <div class="dash-flbl">Expected Date</div>
        <input class="filter" type="date" id="imp-expected-date" value="${state.expectedDate}" onchange="setImportsDate('expectedDate', this.value)">
      </div>
      <div>
        <div class="dash-flbl">Booking Date</div>
        <input class="filter" type="date" id="imp-booked-date" value="${state.bookedDate}" onchange="setImportsDate('bookedDate', this.value)">
      </div>
      <button class="btn btn-sm" onclick="resetImportsFilters()">Reset filters</button>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm btn-primary ceo-hide" onclick="openImportAdd()">+ New Import</button>
        <button class="btn btn-sm" onclick="exportImports()">Excel</button>
        <button class="btn btn-sm" onclick="printImports()">Print</button>
      </div>
    </div>
    <div id="imports-table" style="font-size:13px;color:var(--text2);">Loading…</div>
  `;
  renderImpReturnBar();
}

function setImportsFilter(key, value) {
  importsPageState[key] = value;
  importsBulkSel.clear();   // changing the visible set invalidates the selection
  renderImportsTable();
}
function setImportsDate(which, value) {
  importsPageState[which] = value;
  importsBulkSel.clear();
  renderImportsTable();
}
function resetImportsFilters() {
  Object.assign(importsPageState, { status: 'pending', paperType: '', expectedDate: '', bookedDate: '' });
  importsBulkSel.clear();
  renderImportsPage();
  renderImportsTable();
}

// Back-compat shim: a few places (openImportAdd Cancel, saveImport,
// receiveImport, the Stock Summary "Open Imports" link) still call
// openImports(). Route them through the new page.
function openImports() { openImportsPage(); }

// Back-compat alias for fmtDMY with dash fallback. Kept so older render
// call sites don't need to change at once.
function fmtImpDate(d) { return fmtDMY(d, true); }

// Does this import match an existing inventory item? Prefer the
// inventory_item_id the server stored at import time (most reliable — set
// once the item's been matched or auto-created), falling back to a
// normalized paper_type + size + gsm + brand match for legacy/unlinked
// rows. Same matching rule Stock Summary's own orphan-imports warning
// uses (see computeSummaryRows) — kept as one shared function so the two
// views can never disagree about which imports are "new to inventory".
function importMatchesInventory(im) {
  if (im.inventory_item_id != null) return inventory.some(it => it.id === im.inventory_item_id);
  const norm = (s) => String(s || '').trim().toLowerCase();
  return inventory.some(it =>
       norm(it.paper_type) === norm(im.paper_type)
    && norm(it.size)  === norm(im.size)
    && norm(it.gsm)   === norm(im.gsm)
    && norm(it.brand) === norm(im.brand)
  );
}

// Apply all active filters (status + paper type + exact-match expected and
// booked dates) and return the visible rows in display order. Centralised so
// the table, Print, and Excel export all see the exact same dataset.
function filterImportsList() {
  const state = importsPageState;
  let list = importsCache.slice();
  if (state.status !== 'all') {
    // Partial rows are still actionable (need a follow-up receive), so the
    // Pending filter tab surfaces them alongside true 'pending' rows.
    list = state.status === 'pending'
      ? list.filter(i => i.status === 'pending' || i.status === 'partial')
      : list.filter(i => i.status === state.status);
  }
  if (state.paperType)        list = list.filter(i => (i.paper_type || '') === state.paperType);
  if (state.expectedDate) {
    list = list.filter(i => i.expected_arrival && String(i.expected_arrival).slice(0, 10) === state.expectedDate);
  }
  if (state.bookedDate) {
    list = list.filter(i => i.booked_date && String(i.booked_date).slice(0, 10) === state.bookedDate);
  }
  // Sort: latest first by default (newest id = most recently booked).
  // When viewing All, still bubble Pending to the top (they're actionable),
  // but within each group order by id desc so the latest entry is on top.
  const isActionable = s => s === 'pending' || s === 'partial';
  list.sort((a, b) => {
    if (state.status === 'all' && isActionable(a.status) !== isActionable(b.status)) {
      return isActionable(a.status) ? -1 : 1;
    }
    // Pick the most-relevant date for the current status, fall back to id.
    const dateA = a.received_at || a.booked_date || a.expected_arrival || '';
    const dateB = b.received_at || b.booked_date || b.expected_arrival || '';
    const da = String(dateA).slice(0, 19);
    const db = String(dateB).slice(0, 19);
    if (da !== db) return db.localeCompare(da);   // newer date first
    return (b.id || 0) - (a.id || 0);             // tiebreak: newer id first
  });
  return list;
}

// ── Bulk selection (Imports) ─────────────────────────────────
// Tick rows on the Imports page to Receive/Cancel/Delete them in one go. The
// set holds import ids; we re-derive selected rows from importsCache each
// render so deleted rows fall out automatically. Reset whenever the filter
// changes — selections shouldn't survive when the visible set changes under
// the user's feet.
const importsBulkSel = new Set();
function clearImportsSelection() { importsBulkSel.clear(); renderImportsTable(); }
function toggleImportRow(id, checked) {
  if (checked) importsBulkSel.add(id); else importsBulkSel.delete(id);
  renderImportsBulkBar();
  const tr = document.querySelector(`tr[data-imp-row="${id}"]`);
  if (tr) tr.classList.toggle('bulk-row-selected', checked);
  const headChk = document.getElementById('imp-bulk-all');
  if (headChk) {
    const visible = filterImportsList();
    const allChecked = visible.length && visible.every(i => importsBulkSel.has(i.id));
    headChk.checked = !!allChecked;
    headChk.indeterminate = !allChecked && visible.some(i => importsBulkSel.has(i.id));
  }
}
function toggleImportAll(checked) {
  const visible = filterImportsList();
  if (checked) visible.forEach(i => importsBulkSel.add(i.id));
  else         visible.forEach(i => importsBulkSel.delete(i.id));
  renderImportsTable();
}

// Render (or hide) the sticky action bar above the Imports table.
function renderImportsBulkBar() {
  const bar = document.getElementById('imp-bulk-bar');
  if (!bar) return;
  const selected = [...importsBulkSel];
  if (!selected.length) { bar.style.display = 'none'; return; }
  // Inspect the selection: on the Pending tab we enable Receive/Cancel; on
  // other tabs only Delete makes sense (and only for non-received rows).
  const selectedItems = selected.map(id => importsCache.find(i => i.id === id)).filter(Boolean);
  // "Pending" here covers both true pending rows and partially-received
  // ones — both still need a Receive action.
  const allPending = selectedItems.length && selectedItems.every(i => i.status === 'pending' || i.status === 'partial');
  const noneReceived = selectedItems.every(i => i.status !== 'received');
  // Sum the booked quantity behind the selection, split into packets vs
  // reams the same way each row's Qty cell reads.
  let totalPkts = 0, totalReams = 0;
  for (const i of selectedItems) {
    const val = +i.packets || 0;
    if (isReamPaper(i.paper_type || '')) totalReams += val; else totalPkts += val;
  }
  const fmtQ = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const qtyParts = [];
  if (totalPkts)  qtyParts.push(`${fmtQ(totalPkts)} pkts`);
  if (totalReams) qtyParts.push(`${fmtQ(totalReams)} reams`);
  const qtyLabel = qtyParts.length ? ` · ${qtyParts.join(' + ')}` : '';
  bar.style.display = 'flex';
  bar.innerHTML = `
    <span class="bulk-count">${selected.length} selected${qtyLabel}</span>
    <button class="btn btn-sm btn-clear" onclick="clearImportsSelection()">Clear</button>
    <span class="bulk-spacer"></span>
    ${allPending ? `<button class="btn btn-sm btn-bulk-receive ceo-hide" onclick="bulkReceiveImports()">Receive Selected</button>` : ''}
    ${allPending ? `<button class="btn btn-sm btn-bulk-cancel  ceo-hide" onclick="bulkCancelImports()">Cancel Selected</button>` : ''}
    ${(seeBtn('rpt_btn_delete_history') && noneReceived) ? `<button class="btn btn-sm btn-bulk-delete bf-delete" onclick="bulkDeleteImports()">Delete from History</button>` : ''}
  `;
}

function renderImportsTable() {
  const el = document.getElementById('imports-table');
  if (!el) return;
  const list = filterImportsList();
  // Drop any selected ids that are no longer visible (filter changed, row
  // received/cancelled by another action). Keeps the action bar honest.
  for (const id of [...importsBulkSel]) {
    if (!list.find(i => i.id === id)) importsBulkSel.delete(id);
  }
  if (!list.length) {
    el.innerHTML = `<div id="imp-bulk-bar" class="bulk-actions" style="display:none;"></div>
      <div class="empty">No imports match these filters. Try resetting them, or click <b>+ New Import</b> to book one.</div>`;
    return;
  }
  const rows = list.map(i => {
    const status = i.status === 'pending'
      ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Pending</span>'
      : i.status === 'partial'
      ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Partial</span>'
      : i.status === 'received'
      ? '<span style="background:#dcfce7;color:#166534;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Received</span>'
      : '<span style="background:#f3f4f6;color:#374151;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Cancelled</span>';
    const actions = (i.status === 'pending' || i.status === 'partial')
      ? `<button class="btn btn-sm bf-stockin ceo-hide" onclick="event.stopPropagation(); receiveImport(${i.id})">Receive</button>
         <button class="btn btn-sm ceo-hide" onclick="event.stopPropagation(); editImport(${i.id})">Edit</button>
         <button class="btn btn-sm ceo-hide" onclick="event.stopPropagation(); cancelImport(${i.id})">Cancel</button>`
      : '';
    const unit = packetUnitLabel(i.paper_type).toLowerCase();
    const weight = (i.weight_kg === null || i.weight_kg === undefined || i.weight_kg === '')
      ? '—'
      : (+i.weight_kg).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' kg';
    // Partial rows show what's arrived so far vs the booked total, with the
    // still-outstanding amount called out so it's obvious a follow-up
    // delivery is expected.
    const received = parseFloat(i.received_packets) || 0;
    const qtyCell = (i.status === 'partial' && received > 0)
      ? `${received.toLocaleString()} / ${(+i.packets).toLocaleString()} ${unit} <span style="color:#1e40af;font-weight:600;">(${(+i.packets - received).toLocaleString()} remaining)</span>`
      : `${(+i.packets).toLocaleString()} ${unit}`;
    const isSel = importsBulkSel.has(i.id);
    // New-to-inventory: this import doesn't match any existing item (see
    // importMatchesInventory) — it's for a paper the store hasn't stocked
    // before, so it's worth a visual flag same as Stock Summary's orphan-
    // imports warning already gives it, but right here in the row itself.
    const isNew = !importMatchesInventory(i);
    const rowStyle = 'border-bottom:1px solid var(--border);';
    return `<tr data-imp-row="${i.id}" class="row-hover-red ${isSel?'bulk-row-selected':''}" style="${rowStyle}${isNew ? '' : 'cursor:pointer;'}"${isNew ? ' title="New to inventory — no existing item matches this paper type/size/gsm/brand yet"' : ` onclick="importOpenItem(${i.id})" title="Open this paper in Inventory"`}>
      <td class="bulk-td"><input type="checkbox" class="bulk-check" ${isSel?'checked':''} onclick="event.stopPropagation(); toggleImportRow(${i.id}, this.checked)"></td>
      <td style="padding:8px 10px;">${status}</td>
      <td style="padding:8px 10px;font-weight:500;">${esc(i.paper_type || '—')}${isNew ? '<div class="row-why">New to inventory</div>' : ''}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${esc(i.size || '—')}</td>
      <td style="padding:8px 10px;text-align:right;">${esc(i.gsm || '—')}</td>
      <td style="padding:8px 10px;">${esc(i.brand || '—')}</td>
      <td style="padding:8px 10px;text-align:right;white-space:nowrap;font-weight:600;">${qtyCell}</td>
      <td style="padding:8px 10px;text-align:right;white-space:nowrap;">${weight}</td>
      <td style="padding:8px 10px;">${esc(i.supplier || '—')}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${esc(fmtDMYT12(i.created_at))}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${esc(fmtImpDate(i.booked_date))}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${esc(fmtImpDate(i.expected_arrival))}</td>
      <td style="padding:8px 10px;">${esc(i.notes || '')}</td>
      <td style="padding:8px 10px;">${actions}</td>
    </tr>`;
  }).join('');
  // Shared header style — kept inline so it also applies inside printed/
  // popped windows that don't load our stylesheet.
  const thL = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  // Header checkbox state: checked only when every visible row is selected.
  const allVisSel = list.length && list.every(i => importsBulkSel.has(i.id));
  const someVisSel = !allVisSel && list.some(i => importsBulkSel.has(i.id));
  el.innerHTML = `<div id="imp-bulk-bar" class="bulk-actions" style="display:none;"></div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:max-content;">
    <thead>
      <tr style="background:var(--bg2);">
        <th class="bulk-th"><input type="checkbox" id="imp-bulk-all" class="bulk-check" ${allVisSel?'checked':''} onclick="toggleImportAll(this.checked)" title="Select all visible"></th>
        <th ${thL}>Status</th>
        <th ${thL}>Paper Type</th>
        <th ${thL}>Size</th>
        <th ${thR}>GSM</th>
        <th ${thL}>Brand</th>
        <th ${thR}>Quantity</th>
        <th ${thR}>Weight</th>
        <th ${thL}>Supplier</th>
        <th ${thL}>Added</th>
        <th ${thL}>Booked</th>
        <th ${thL}>Expected</th>
        <th ${thL}>Notes</th>
        <th></th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table></div>`;
  const headChk = document.getElementById('imp-bulk-all');
  if (headChk) headChk.indeterminate = someVisSel;
  renderImportsBulkBar();
}

// Return the imports rows currently visible so Print and Export reuse the
// exact same dataset the user sees on screen.
function visibleImportsForExport() {
  return { list: filterImportsList(), filterLabel: importsPageState.status };
}

// Export the Imports table (whatever status filter is active) to .xlsx.
async function exportImports() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const { list, filterLabel } = visibleImportsForExport();
  if (!list.length) { notify('Nothing to export — no imports in this view.'); return; }
  const header = ['Status', 'Paper Type', 'Size', 'GSM', 'Brand', 'Packets/Reams', 'Weight (kg)', 'Supplier', 'Added', 'Booked', 'Expected', 'Received At', 'Notes', 'New to Inventory'];
  const aoa = reportExcelAoa(header);
  for (const i of list) {
    aoa.push([
      i.status || '',
      i.paper_type || '',
      i.size || '',
      i.gsm || '',
      i.brand || '',
      +(parseFloat(i.packets || 0).toFixed(2)),
      i.weight_kg === null || i.weight_kg === undefined ? '' : +(parseFloat(i.weight_kg).toFixed(2)),
      i.supplier || '',
      i.created_at ? fmtDMYT12(i.created_at) : '',
      i.booked_date || '',
      i.expected_arrival || '',
      i.received_at ? fmtDMYT12(i.received_at) : '',
      i.notes || '',
      importMatchesInventory(i) ? '' : 'Yes',
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, {
    title: 'IMPORTS REPORT',
    scope: `${filterLabel} · ${list.length} shipment${list.length === 1 ? '' : 's'}`,
    dateText: `Generated: ${fmtDMYT12(new Date())}`,
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Imports');
  const stamp = localDateISO();
  XLSX.writeFile(wb, `supreme-art-imports-${filterLabel}-${stamp}.xlsx`);
  notify('Exported!');
}

// Print the Imports table — A4 landscape, mirroring the on-screen rows.
function printImports() {
  const { list, filterLabel } = visibleImportsForExport();
  if (!list.length) { notify('Nothing to print — no imports in this view.'); return; }
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
  const fmt = n => n === null || n === undefined || n === '' ? '—' : (Number.isInteger(+n) ? (+n).toLocaleString() : (+n).toFixed(2));
  const tableRows = list.map(i => {
    return `<tr>
    <td ${tdL}>${esc((i.status || '').toUpperCase())}</td>
    <td ${tdL}>${esc(i.paper_type || '—')}${importMatchesInventory(i) ? '' : '<div style="color:#dc2626;font-weight:bold;font-size:7.5pt;">New to inventory</div>'}</td>
    <td ${tdL}>${esc(i.size || '—')}</td>
    <td ${tdL}>${esc(i.gsm || '—')}</td>
    <td ${tdL}>${esc(i.brand || '—')}</td>
    <td ${tdR}>${fmt(i.packets)}</td>
    <td ${tdR}>${fmt(i.weight_kg)}</td>
    <td ${tdL}>${esc(i.supplier || '—')}</td>
    <td ${tdL}>${esc(fmtDMY(i.created_at, true))}</td>
    <td ${tdL}>${esc(fmtDMY(i.booked_date, true))}</td>
    <td ${tdL}>${esc(fmtDMY(i.expected_arrival, true))}</td>
    <td ${tdL}>${esc(i.notes || '')}</td>
  </tr>`;
  }).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'IMPORTS REPORT',
        scope: `${filterLabel.charAt(0).toUpperCase()+filterLabel.slice(1)} · ${list.length} import${list.length===1?'':'s'}`,
        dateText: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:9pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">
          <th ${tdL}>Status</th>
          <th ${tdL}>Paper Type</th>
          <th ${tdL}>Size</th>
          <th ${tdL}>GSM</th>
          <th ${tdL}>Brand</th>
          <th ${tdR}>Packets/Reams</th>
          <th ${tdR}>Weight (kg)</th>
          <th ${tdL}>Supplier</th>
          <th ${tdL}>Added</th>
          <th ${tdL}>Booked</th>
          <th ${tdL}>Expected</th>
          <th ${tdL}>Notes</th>
        </tr>
        ${tableRows}
      </table>
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'landscape');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}

