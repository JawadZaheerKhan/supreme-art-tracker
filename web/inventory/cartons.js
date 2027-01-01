// ── Carton Shippers tab (owner, 2026-10-14) ───────────────────
// Carton shipper stock, kept apart from paper: types (own name, size, ply),
// Stock In from a supplier, Issue (to an E-Job, a manual job or other) and a
// log of every in / out with Reverse. Server: /api/cartons*. Each button
// follows its own Access Register row (Carton Shippers tab).
let cartonTypes = [];
let cartonDeletedTypes = [];       // deleted types: gone everywhere except their Stock In / Out rows
let cartonTx = [];
let cartonView = 'stock';          // 'stock' | 'in' | 'out' | 'summary'
let cartonSearch = '';
let cartonShowHidden = false;
const cartonLogBlank = () => ({ type: '', reason: '', from: '', to: '', q: '' });
let cartonLogF = { in: cartonLogBlank(), out: cartonLogBlank() };   // Stock In / Stock Out tabs, each its own filters
let cartonSumF = { type: '', q: '', period: 'month', from: '', to: '', granularity: 'monthly' };
let cartonPeople = null;           // operator names, for the "Issued to" suggestions
let cartonLoaded = false;

function enterCartonShippers() {
  renderCartons();
  loadCartons();
  loadCartonPeople();
}
async function loadCartons() {
  try {
    const d = await api('GET', '/api/cartons');
    const all = Array.isArray(d.types) ? d.types : [];
    cartonTypes = all.filter(t => !t.deleted_at);
    cartonDeletedTypes = all.filter(t => t.deleted_at);
    cartonTx = Array.isArray(d.transactions) ? d.transactions : [];
    cartonLoaded = true;
  } catch (e) { notify('Error loading carton shippers: ' + e.message); }
  if (mode === 'carton-shippers') renderCartons();
  storeFrameReload();
}
async function loadCartonPeople() {
  if (cartonPeople) return;
  try {
    const rows = await api('GET', '/api/operators/all-persons');
    cartonPeople = [...new Set((rows || []).map(r => String((r && r.name) || '').trim()).filter(Boolean))];
  } catch { cartonPeople = []; }
}
function canCartonTypes()   { return isSuperAdmin() || hasPerm('carton_btn_types'); }
function canCartonStockIn() { return isSuperAdmin() || hasPerm('carton_btn_stock_in'); }
function canCartonIssue()   { return isSuperAdmin() || hasPerm('carton_btn_issue'); }
function canReverseCartonTx(t) {
  if (!t || t.kind === 'correction' || t.reverses_tx_id || t.reversed_by) return false;
  if (t.source === 'station') return false;   // the Station's count controls it - change it there
  if (cartonDeletedTypes.some(d => d.id === t.type_id)) return false;   // a deleted type's entries can only be deleted
  if (isSuperAdmin()) return true;
  const lvl = permLevel('carton_btn_reverse');
  if (lvl === 'yes') return true;
  return lvl === '30-day' && Date.now() - new Date(t.recorded_at || t.created_at).getTime() <= 30 * 86400000;
}
const cartonNum = n => (Number(n) || 0).toLocaleString();
function cartonTypeById(id) { return cartonTypes.find(t => String(t.id) === String(id)) || cartonDeletedTypes.find(t => String(t.id) === String(id)); }
// Delete (black, Super Admin only - owner 2026-10-17).
const CARTON_DELETE_STYLE = 'background:var(--bf-delete);border-color:var(--bf-delete-border);color:var(--bf-delete-text);';   // button family: Delete
function cartonTypeText(t) { return t ? [t.name, t.size, t.ply].filter(Boolean).join(' · ') : '—'; }
function cartonIsLow(t) { return !!t && ((Number(t.current_balance) || 0) < 0 || (t.reorder_level != null && (Number(t.current_balance) || 0) <= Number(t.reorder_level))); }
function cartonIsBelowZero(t) { return !!t && (Number(t.current_balance) || 0) < 0; }
// What an Out row was for, in words.
function cartonForText(t) {
  if (t.kind === 'correction') return `Reversal of entry #${t.reverses_tx_id}`;
  if (t.kind === 'in') return '';
  if (t.reason === 'e-job') return `E-${t.job_id || '?'}${t.job_name ? ' · ' + t.job_name : ''}${t.source === 'station' ? (t.change > 0 ? ' · Station (returned)' : ' · Station') : ''}`;
  if (t.reason === 'manual-job') return `Manual job ${t.manual_job || ''}`.trim();
  return `Other: ${t.other_reason || ''}`;
}

function renderCartons() {
  const root = document.getElementById('carton-shippers-root');
  if (!root) return;
  root.innerHTML = `
    <div class="toolbar carton-toolbar">
      <div class="tabs">
        <button class="tab ${cartonView === 'stock' ? 'active' : ''}" onclick="setCartonView('stock')">Stock</button>
        <button class="tab ${cartonView === 'in' ? 'active' : ''}" onclick="setCartonView('in')">Stock In</button>
        <button class="tab ${cartonView === 'out' ? 'active' : ''}" onclick="setCartonView('out')">Stock Out</button>
        <button class="tab ${cartonView === 'summary' ? 'active' : ''}" onclick="setCartonView('summary')">Summary</button>
      </div>
      <div class="carton-top-actions" style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">
        ${seeBtn('carton_btn_types') ? `<button class="btn" onclick="openCartonTypeModal()">+ Carton Type</button>` : ''}
        ${seeBtn('carton_btn_stock_in') ? `<button class="btn bf-stockin" onclick="openCartonBulkIn()">Stock In (Bulk)</button>` : ''}
        ${seeBtn('carton_btn_issue') ? `<button class="btn bf-stockout" onclick="openCartonBulkOut()">Stock Out (Bulk)</button>` : ''}
      </div>
    </div>
    ${cartonView === 'stock' ? cartonStockViewHtml() : cartonView === 'summary' ? cartonSummaryViewHtml() : cartonLogViewHtml(cartonView)}`;
  if (cartonView === 'stock') renderCartonStockList();
  else if (cartonView === 'summary') renderCartonSummary();
  else renderCartonLogList(cartonView);
}
function setCartonView(v) { cartonView = ['in', 'out', 'summary'].includes(v) ? v : 'stock'; renderCartons(); }

// ---- Stock view ----
function cartonStockViewHtml() {
  return `
    <div class="toolbar">
      <div class="search-wrap">
        <input type="text" id="carton-search-input" placeholder="Search name, size, ply..." value="${esc(cartonSearch)}" oninput="cartonSearch = this.value; renderCartonStockList();">
        <span class="search-icon">&#128269;</span>
      </div>
      <label class="whole-toggle tg tg-red ${cartonShowHidden ? 'is-on' : ''}"><input class="jr-mil-toggle-input" type="checkbox" ${cartonShowHidden ? 'checked' : ''} onchange="this.parentNode.classList.toggle('is-on', this.checked); cartonShowHidden = this.checked; renderCartonStockList();"><span class="whole-toggle-text">Show hidden types</span></label>
    </div>
    <div id="carton-stock-list"></div>`;
}
function renderCartonStockList() {
  const el = document.getElementById('carton-stock-list');
  if (!el) return;
  if (!cartonLoaded) { el.innerHTML = `<div class="empty">Loading…</div>`; return; }
  const rows = cartonTypes
    .filter(t => cartonShowHidden || !t.hidden)
    .filter(t => !cartonSearch.trim() || searchMatch([t.name, t.size, t.ply].filter(Boolean).join(' '), cartonSearch));
  if (!cartonTypes.length) {
    el.innerHTML = `<div class="empty" style="padding:32px;text-align:center;">No carton types yet.${canCartonTypes() ? ' Click <b>+ Carton Type</b> to add the first one.' : ''}</div>`;
    return;
  }
  if (!rows.length) { el.innerHTML = `<div class="empty">No carton types match.</div>`; return; }
  // The Station never stops on short stock - it can take a type below zero.
  const below = cartonTypes.filter(t => !t.hidden && cartonIsBelowZero(t));
  el.innerHTML = `
    ${below.length ? `<div class="carton-below-banner">&#9888; <b>Below zero:</b> ${below.map(t => `${esc(cartonTypeText(t))} (<b>${cartonNum(t.current_balance)}</b>)`).join(', ')} — the Station used more cartons than were in stock. Stock In the cartons to correct it.</div>` : ''}
    <div class="carton-tablewrap">
      <table class="carton-table carton-stock-table">
        <thead><tr>
          <th>Carton Type</th><th>Size (L × W × H)</th><th>Ply</th>
          <th class="num">On Hand</th><th class="num">Reorder At</th><th></th>
        </tr></thead>
        <tbody>${rows.map(t => {
          const lowRow = !t.hidden && cartonIsLow(t);
          return `<tr class="${lowRow ? 'carton-low' : ''}${t.hidden ? ' carton-hidden' : ''}">
            <td class="cs-name"><b>${esc(t.name)}</b>${t.hidden ? ' <span class="carton-tag">HIDDEN</span>' : ''}${cartonIsBelowZero(t) ? ' <span class="carton-tag carton-tag-neg">BELOW ZERO</span>' : lowRow ? ' <span class="carton-tag carton-tag-low">LOW</span>' : ''}</td>
            <td class="cs-size" style="white-space:nowrap;">${esc(t.size || '—')}</td>
            <td class="cs-ply" style="white-space:nowrap;">${esc(t.ply || '—')}</td>
            <td class="num cs-onhand"${cartonIsBelowZero(t) ? ' style="color:#991b1b;"' : ''}><b>${cartonNum(t.current_balance)}</b></td>
            <td class="num cs-reorder">${t.reorder_level != null ? cartonNum(t.reorder_level) : '—'}</td>
            <td class="carton-actions">
              ${seeBtn('carton_btn_stock_in') && !t.hidden ? `<button class="btn btn-sm bf-stockin" title="Stock In" onclick="openCartonStockIn(${t.id})">+ In</button>` : ''}
              ${seeBtn('carton_btn_issue') && !t.hidden ? `<button class="btn btn-sm bf-stockout" title="Issue" onclick="openCartonIssue(${t.id})">&minus; Issue</button>` : ''}
              <button class="btn btn-sm" title="Every Stock In / Stock Out of this type, with the balance after each" onclick="openCartonHistory(${t.id})">History</button>
              ${seeBtn('carton_btn_types') ? `<button class="btn btn-sm" title="Edit or hide this type" onclick="openCartonTypeModal(${t.id})">Edit</button>` : ''}
              ${isSuperAdmin() ? `<button class="btn btn-sm" style="${CARTON_DELETE_STYLE}" data-acc="super_admin" title="Delete this carton type - its Stock In / Stock Out entries stay" onclick="deleteCartonType(${t.id})">Delete</button>` : ''}
            </td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
}

// ---- Stock In / Stock Out tabs ----
// Each tab lists its own entries; a reversal sits in the tab of the entry it
// undid (shown as a minus quantity), so each tab adds up on its own.
function cartonBaseTx(t) {
  return t.kind === 'correction' ? (cartonTx.find(x => x.id === t.reverses_tx_id) || null) : t;
}
function cartonTxTab(t) {
  const base = cartonBaseTx(t);
  return base ? base.kind : (t.change > 0 ? 'out' : 'in');   // undoing an issue puts cartons back
}
// Quantity as the tab counts it: + for the entry, - for its reversal.
function cartonTabQty(t, kind) { return kind === 'in' ? t.change : -t.change; }
function cartonLogViewHtml(kind) {
  const f = cartonLogF[kind];
  const typeOpts = [...cartonTypes, ...cartonDeletedTypes].map(t => `<option value="${t.id}" ${String(t.id) === f.type ? 'selected' : ''}>${esc(cartonTypeText(t))}${t.deleted_at ? ' (deleted)' : t.hidden ? ' (hidden)' : ''}</option>`).join('');
  const o = (v, l) => `<option value="${v}" ${f.reason === v ? 'selected' : ''}>${l}</option>`;
  return `
    <div class="toolbar" style="flex-wrap:wrap;">
      <div class="search-wrap">
        <input type="text" id="carton-log-search" placeholder="${kind === 'in' ? 'Search supplier, challan, notes...' : 'Search issued to, job, challan, notes...'}" value="${esc(f.q)}" oninput="setCartonLogF('${kind}', 'q', this.value)">
        <span class="search-icon">&#128269;</span>
      </div>
      <select class="filter" onchange="setCartonLogF('${kind}', 'type', this.value)"><option value="">All carton types</option>${typeOpts}</select>
      ${kind === 'out' ? `<select class="filter" onchange="setCartonLogF('out', 'reason', this.value)">${o('', 'Every reason') + o('e-job', 'E-Job') + o('manual-job', 'Manual Job') + o('other', 'Other')}</select>` : ''}
      <label style="font-size:12px;color:var(--text2);display:flex;align-items:center;gap:4px;">From <input type="date" value="${esc(f.from)}" onchange="setCartonLogF('${kind}', 'from', this.value)"></label>
      <label style="font-size:12px;color:var(--text2);display:flex;align-items:center;gap:4px;">To <input type="date" value="${esc(f.to)}" onchange="setCartonLogF('${kind}', 'to', this.value)"></label>
      <button class="btn btn-sm" onclick="clearCartonLogFilters('${kind}')">Clear</button>
      <div style="margin-left:auto;display:flex;gap:6px;">
        <button class="btn btn-sm" onclick="printCartonLog('${kind}')">Print</button>
        <button class="btn btn-sm" onclick="exportCartonLog('${kind}')">Excel</button>
      </div>
    </div>
    <div id="carton-log-list"></div>`;
}
function setCartonLogF(kind, key, v) { cartonLogF[kind][key] = v; renderCartonLogList(kind); }
function clearCartonLogFilters(kind) { cartonLogF[kind] = cartonLogBlank(); renderCartons(); }
function cartonLogRows(kind) {
  const f = cartonLogF[kind];
  return cartonTx.filter(t => {
    if (cartonTxTab(t) !== kind) return false;
    if (f.type && String(t.type_id) !== f.type) return false;
    if (f.reason && (cartonBaseTx(t) || {}).reason !== f.reason) return false;
    const day = localDateISO(new Date(t.created_at));
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (f.q.trim()) {
      const ty = cartonTypeById(t.type_id);
      const hay = [cartonTypeText(ty), t.supplier, t.issued_to, t.challan_no, t.notes, cartonForText(t), t.job_code, txByName(t), '#' + t.id].filter(Boolean).join(' ');
      if (!searchMatch(hay, f.q)) return false;
    }
    return true;
  }).sort((a, b) => (new Date(b.created_at) - new Date(a.created_at)) || (b.id - a.id));   // a backdated entry sits on its own day
}
function renderCartonLogList(kind) {
  const el = document.getElementById('carton-log-list');
  if (!el) return;
  if (!cartonLoaded) { el.innerHTML = `<div class="empty">Loading…</div>`; return; }
  const rows = cartonLogRows(kind);
  const isIn = kind === 'in';
  if (!rows.length) { el.innerHTML = `<div class="empty" style="padding:32px;text-align:center;">No ${isIn ? 'stock in' : 'stock out'} entries${cartonTx.length ? ' match these filters' : ' yet'}.</div>`; return; }
  const total = rows.reduce((a, t) => a + cartonTabQty(t, kind), 0);
  const color = isIn ? '#166534' : '#B91C1C';
  el.innerHTML = `
    <div style="font-size:12px;color:var(--text2);margin:0 0 6px;">${rows.length.toLocaleString()} entr${rows.length === 1 ? 'y' : 'ies'} · Total ${isIn ? 'In' : 'Out'} <b style="color:${color};">${cartonNum(total)}</b></div>
    <div class="carton-tablewrap">
      <table class="carton-table">
        <thead><tr>
          <th>When</th><th>Carton Type</th><th class="num">Quantity</th>
          ${isIn ? '<th>Supplier</th>' : '<th>Issued To</th><th>For</th>'}<th>Challan</th><th>Notes</th><th>Entered By</th><th></th>
        </tr></thead>
        <tbody>${rows.map(t => {
          const ty = cartonTypeById(t.type_id);
          const rev = !!t.reversed_by;
          const corr = t.kind === 'correction';
          const q = cartonTabQty(t, kind);
          return `<tr class="${rev ? 'carton-reversed' : ''}${corr ? ' carton-correction' : ''}">
            <td style="white-space:nowrap;">${esc(fmtDMYT12(t.created_at))}${lateEntryTagHtml(t)}</td>
            <td>${esc(cartonTypeText(ty))}${ty && ty.deleted_at ? ' <span class="carton-tag" title="This carton type was deleted - its entries stay">DELETED TYPE</span>' : ''}</td>
            <td class="num" style="color:${corr ? '#9a3412' : color};font-weight:700;">${q < 0 ? '&minus;' : ''}${cartonNum(Math.abs(q))}</td>
            ${isIn
              ? `<td>${esc(corr ? `Reversal of entry #${t.reverses_tx_id}` : t.supplier || '—')}</td>`
              : `<td>${esc(corr ? '—' : t.issued_to || '—')}</td><td>${esc(cartonForText(t) || '—')}</td>`}
            <td>${esc(t.challan_no || '—')}</td>
            <td style="max-width:220px;">${esc(corr ? '' : t.notes || '')}</td>
            <td style="white-space:nowrap;"><span title="${esc(txByTitle(t))}">${esc(withPersonCode(t.actor_name) || userLabel(t.user_email) || '—')}</span></td>
            <td style="white-space:nowrap;">${rev ? `<span class="carton-tag">REVERSED</span>` : canReverseCartonTx(t) ? `<button class="btn btn-sm btn-danger" onclick="reverseCartonTx(${t.id})">Reverse</button>` : ''}${isSuperAdmin() ? ` <button class="btn btn-sm" style="${CARTON_DELETE_STYLE}" title="Delete this entry - its quantity comes off the stock" onclick="deleteCartonTx(${t.id})">Delete</button>` : ''}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
}

// ---- Summary (same layout as Reports → Stock Summary) ----
// Per carton type: Opening at the start of the period, then IN / OUT / Bal
// for each month or week, Total Out, the stock at the end, Reorder At and
// Status (how many short of Reorder At, or + over it). IN / OUT count real
// movements only; a reversed entry and its reversal still move the balance.
function cartonSummaryViewHtml() {
  const f = cartonSumF;
  if (f.period !== 'custom') {
    const r = periodToDateRange(f.period);
    f.from = r.from || f.from || localDateISO();
    f.to = r.to || f.to || localDateISO();
  }
  const typeOpts = cartonTypes.map(t => `<option value="${t.id}" ${String(t.id) === f.type ? 'selected' : ''}>${esc(cartonTypeText(t))}${t.hidden ? ' (hidden)' : ''}</option>`).join('');
  const periodOpts = [['today', 'Today'], ['week', 'This Week'], ['month', 'This Month'], ['custom', 'Custom range…']]
    .map(([v, l]) => `<option value="${v}"${f.period === v ? ' selected' : ''}>${l}</option>`).join('');
  return `
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:14px;margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Carton Type</div>
        <select class="filter" onchange="setCartonSum('type', this.value)"><option value="">All carton types</option>${typeOpts}</select>
      </div>
      <div style="min-width:220px;">
        <div class="dash-flbl">Search</div>
        <div class="search-wrap">
          <input type="text" id="carton-sum-search" value="${esc(f.q)}" placeholder="Name, size, ply…" oninput="setCartonSum('q', this.value)">
          <span class="search-icon">&#128269;</span>
        </div>
      </div>
      <div>
        <div class="dash-flbl">Period</div>
        <select class="filter" onchange="setCartonSum('period', this.value)">${periodOpts}</select>
      </div>
      <div style="display:${f.period === 'custom' ? 'flex' : 'none'};gap:14px;">
        <div><div class="dash-flbl">From</div><input class="filter" type="date" value="${esc(f.from)}" onchange="setCartonSum('from', this.value)"></div>
        <div><div class="dash-flbl">To</div><input class="filter" type="date" value="${esc(f.to)}" onchange="setCartonSum('to', this.value)"></div>
      </div>
      <div>
        <div class="dash-flbl">Group by</div>
        <select class="filter" onchange="setCartonSum('granularity', this.value)">
          <option value="monthly"${f.granularity === 'monthly' ? ' selected' : ''}>Monthly</option>
          <option value="weekly"${f.granularity === 'weekly' ? ' selected' : ''}>Weekly</option>
        </select>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportCartonSummary()">Export to Excel</button>
        <button class="btn btn-sm" onclick="printCartonSummary()">Print Summary</button>
      </div>
    </div>
    <div id="carton-sum-content" style="font-size:12px;overflow-x:auto;"></div>`;
}
function setCartonSum(key, v) {
  cartonSumF[key] = v;
  if (key === 'q') { renderCartonSummary(); return; }
  if (key === 'period' || key === 'from' || key === 'to') {
    // A picked From / To turns the period into a custom range; re-draw so
    // the From / To boxes show or hide.
    if (key !== 'period') cartonSumF.period = 'custom';
    renderCartons();
    return;
  }
  renderCartonSummary();
}
function cartonSummaryStockLabel(asOfPast) { return asOfPast ? `Stock on ${fmtDMY(cartonSumF.to)}` : 'Stock Now'; }
function computeCartonSummary() {
  const { from, to, granularity, type, q } = cartonSumF;
  const buckets = buildSummaryBuckets(from, to, granularity);
  const fromD = new Date(from + 'T00:00:00');
  const endD = new Date(to + 'T00:00:00'); endD.setDate(endD.getDate() + 1);
  const reversedIds = new Set(cartonTx.filter(t => t.reverses_tx_id).map(t => t.reverses_tx_id));
  const isMove = t => t.kind !== 'correction' && !reversedIds.has(t.id);
  const moved = new Set(cartonTx.map(t => t.type_id));
  const types = cartonTypes
    .filter(t => !t.hidden || moved.has(t.id))
    .filter(t => !type || String(t.id) === type)
    .filter(t => !String(q || '').trim() || searchMatch([t.name, t.size, t.ply].filter(Boolean).join(' '), q));
  const rows = types.map(ty => {
    const txs = cartonTx.filter(t => t.type_id === ty.id).map(t => ({ ...t, at: new Date(t.created_at) }));
    const opening = txs.filter(t => t.at < fromD).reduce((a, t) => a + t.change, 0);
    let running = opening;
    const periods = buckets.map(b => {
      const inB = txs.filter(t => t.at >= b.start && t.at < b.end);
      // By kind: a Station return (an "out" row adding cartons back) lowers OUT.
      const inn = inB.filter(t => isMove(t) && t.kind === 'in').reduce((a, t) => a + t.change, 0);
      const out = inB.filter(t => isMove(t) && t.kind === 'out').reduce((a, t) => a - t.change, 0);
      running += inB.reduce((a, t) => a + t.change, 0);
      return { in: inn, out, balance: running };
    });
    const stockEnd = txs.filter(t => t.at < endD).reduce((a, t) => a + t.change, 0);
    const reorder = ty.reorder_level != null ? Number(ty.reorder_level) : null;
    return {
      type: ty, opening, periods, stockEnd, reorder,
      totalOut: periods.reduce((a, p) => a + p.out, 0),
      status: reorder == null ? null : reorder - stockEnd,   // + short of Reorder At, - over it
    };
  });
  return { rows, buckets, asOfPast: !!to && to < localDateISO() };
}
function cartonStatusText(n) { return n == null ? '—' : n > 0 ? cartonNum(n) : n < 0 ? '+' + cartonNum(-n) : '0'; }
function cartonStatusColor(n) { return n > 0 ? '#A32D2D' : n < 0 ? '#166534' : 'inherit'; }
function renderCartonSummary() {
  const el = document.getElementById('carton-sum-content');
  if (!el) return;
  if (!cartonLoaded) { el.innerHTML = `<div class="empty">Loading…</div>`; return; }
  const { rows, buckets, asOfPast } = computeCartonSummary();
  if (!rows.length) { el.innerHTML = `<div class="empty">No carton types${cartonSumF.q.trim() || cartonSumF.type ? ' match' : ' yet'}.</div>`; return; }
  const n = v => v ? cartonNum(v) : '';
  el.innerHTML = `
    <div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${esc(cartonSummaryScope())} · ${esc(fmtDMY(cartonSumF.from))} to ${esc(fmtDMY(cartonSumF.to))} · ${rows.length} type${rows.length === 1 ? '' : 's'} · units: cartons</div>
    <div class="report-scroll-wrap">
    <table class="ledger-table" style="font-size:12px;min-width:max-content;">
      <thead>
        <tr>
          <th rowspan="2">Carton Type</th><th rowspan="2">Size</th><th rowspan="2">Ply</th><th rowspan="2">Opening</th>
          ${buckets.map(b => `<th colspan="3" style="text-align:center;background:var(--bg2);">${esc(b.label)}</th>`).join('')}
          <th rowspan="2">Total Out</th><th rowspan="2">${esc(cartonSummaryStockLabel(asOfPast))}</th><th rowspan="2">Reorder At</th><th rowspan="2">Status</th>
        </tr>
        <tr>${buckets.map(() => '<th>IN</th><th>OUT</th><th>Bal</th>').join('')}</tr>
      </thead>
      <tbody>${rows.map(r => `<tr class="row-hover-red">
        <td><b>${esc(r.type.name)}</b>${r.type.hidden ? ' <span class="carton-tag">HIDDEN</span>' : ''}</td>
        <td style="white-space:nowrap;">${esc(r.type.size || '—')}</td>
        <td style="white-space:nowrap;">${esc(r.type.ply || '—')}</td>
        <td style="text-align:right;">${cartonNum(r.opening)}</td>
        ${r.periods.map(p => `<td style="text-align:right;color:#166534;font-weight:600;">${n(p.in)}</td><td style="text-align:right;color:#A32D2D;font-weight:600;">${n(p.out)}</td><td style="text-align:right;font-weight:600;">${cartonNum(p.balance)}</td>`).join('')}
        <td style="text-align:right;font-weight:600;color:#A32D2D;">${n(r.totalOut)}</td>
        <td style="text-align:right;font-weight:600;">${cartonNum(r.stockEnd)}</td>
        <td style="text-align:right;">${r.reorder != null ? cartonNum(r.reorder) : '—'}</td>
        <td style="text-align:right;font-weight:600;color:${cartonStatusColor(r.status)};">${cartonStatusText(r.status)}</td>
      </tr>`).join('')}</tbody>
    </table>
    </div>`;
}
function cartonSummaryScope() {
  const ty = cartonSumF.type ? cartonTypeById(cartonSumF.type) : null;
  return [ty ? cartonTypeText(ty) : 'All carton types', cartonSumF.q.trim() ? `Search: ${cartonSumF.q.trim()}` : ''].filter(Boolean).join(' · ');
}
function cartonSummaryAoa() {
  const { rows, buckets, asOfPast } = computeCartonSummary();
  const header = ['Carton Type', 'Size', 'Ply', 'Opening'];
  for (const b of buckets) header.push(`${b.label} IN`, `${b.label} OUT`, `${b.label} Bal`);
  header.push('Total Out', cartonSummaryStockLabel(asOfPast), 'Reorder At', 'Status');
  const body = rows.map(r => [
    r.type.name, r.type.size || '', r.type.ply || '', r.opening,
    ...r.periods.flatMap(p => [p.in, p.out, p.balance]),
    r.totalOut, r.stockEnd, r.reorder == null ? '' : r.reorder, r.status == null ? '' : r.status,   // same as Stock Summary: + short, - over
  ]);
  return { header, body, rows, buckets, asOfPast };
}
async function exportCartonSummary() {
  const { header, body } = cartonSummaryAoa();
  if (!body.length) { notify('Nothing to export.'); return; }
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const aoa = reportExcelAoa(header);
  body.forEach(r => aoa.push(r));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, { title: 'CARTON SHIPPERS STOCK SUMMARY REPORT', scope: cartonSummaryScope(), dateText: `Date: ${fmtDMY(cartonSumF.from)} to ${fmtDMY(cartonSumF.to)}` });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Carton Summary');
  XLSX.writeFile(wb, `supreme-art-carton-summary-${cartonSumF.from}-to-${cartonSumF.to}.xlsx`);
  notify('Exported!');
}
function printCartonSummary() {
  const { rows, buckets, asOfPast } = computeCartonSummary();
  if (!rows.length) { notify('Nothing to print.'); return; }
  const th = 'style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;"';
  const tdL = 'style="border:1px solid #000;padding:1px 3px;"';
  const tdR = (c, b) => `style="border:1px solid #000;padding:1px 3px;text-align:right;${c ? 'color:' + c + ';' : ''}${b ? 'font-weight:bold;' : ''}"`;
  const n = v => v ? cartonNum(v) : '';
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } #print-area tbody td { white-space:nowrap; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:6px;">${reportPrintHeading({
        title: 'CARTON SHIPPERS STOCK SUMMARY REPORT',
        scope: `${cartonSummaryScope()} · ${rows.length} type${rows.length === 1 ? '' : 's'} · units: cartons`,
        dateText: `Date: ${fmtDMY(cartonSumF.from)} to ${fmtDMY(cartonSumF.to)}`,
        note: `${asOfPast ? `Stock shown as on ${fmtDMY(cartonSumF.to)} · ` : ''}Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:8pt;line-height:1.15;border:1px solid #000;border-collapse:collapse;">
        <thead style="display:table-header-group;"><tr>
          <th rowspan="2" ${th}>Carton Type</th><th rowspan="2" ${th}>Size</th><th rowspan="2" ${th}>Ply</th><th rowspan="2" ${th}>Opening</th>
          ${buckets.map(b => `<th colspan="3" ${th}>${esc(b.label)}</th>`).join('')}
          <th rowspan="2" ${th}>Total<br>Out</th><th rowspan="2" ${th}>${asOfPast ? `Stock on<br>${esc(fmtDMY(cartonSumF.to))}` : 'Stock<br>Now'}</th><th rowspan="2" ${th}>Reorder<br>At</th><th rowspan="2" ${th}>Status</th>
        </tr>
        <tr>${buckets.map(() => `<th ${th}>IN</th><th ${th}>OUT</th><th ${th}>Bal</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td ${tdL}>${esc(r.type.name)}</td><td ${tdL}>${esc(r.type.size || '—')}</td><td ${tdL}>${esc(r.type.ply || '—')}</td>
          <td ${tdR()}>${cartonNum(r.opening)}</td>
          ${r.periods.map(p => `<td ${tdR('#166534', true)}>${n(p.in)}</td><td ${tdR('#A32D2D', true)}>${n(p.out)}</td><td ${tdR()}>${cartonNum(p.balance)}</td>`).join('')}
          <td ${tdR('#A32D2D', true)}>${n(r.totalOut)}</td><td ${tdR('', true)}>${cartonNum(r.stockEnd)}</td>
          <td ${tdR()}>${r.reorder != null ? cartonNum(r.reorder) : '—'}</td><td ${tdR(cartonStatusColor(r.status), true)}>${cartonStatusText(r.status)}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  cartonPrintHtml(html);
}
function cartonPrintHtml(html) {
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
async function reverseCartonTx(id) {
  const t = cartonTx.find(x => x.id === id);
  if (!t) return;
  const ty = cartonTypeById(t.type_id);
  const ok = await confirmDialog({
    title: `Reverse this ${t.kind === 'in' ? 'Stock In' : 'Issue'}?`,
    message: `${t.change > 0 ? '+' : '−'}${cartonNum(Math.abs(t.change))} × ${cartonTypeText(ty)} on ${fmtDMY(t.created_at)}${t.kind === 'out' ? ` to ${t.issued_to || '—'} (${cartonForText(t)})` : t.supplier ? ` from ${t.supplier}` : ''}.\n\nThe cartons go ${t.change > 0 ? 'out of' : 'back into'} stock. Both lines stay in the log.`,
    danger: true, confirmText: 'Reverse',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('POST', `/api/cartons/transactions/${id}/reverse`);
    notify('Entry reversed');
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Could not reverse', message: e.message, kind: 'warn' }); }
  showSaving(false);
}

// Delete a carton type (Super Admin). Its Stock In / Stock Out entries stay.
async function deleteCartonType(id) {
  const t = cartonTypeById(id);
  if (!t) return;
  const n = cartonTx.filter(x => x.type_id === t.id).length;
  const ok = await confirmDialog({
    title: `Delete ${cartonTypeText(t)}?`,
    message: `It leaves the Stock list, the Summary, the Stock In / Issue pickers and the Station's carton types (${cartonNum(t.current_balance)} on hand now).\n\nIts ${n.toLocaleString()} Stock In / Stock Out entr${n === 1 ? 'y stays' : 'ies stay'} in those tabs - delete them there one by one if you want them gone.`,
    danger: true, confirmText: 'Delete type',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/cartons/types/${id}`);
    notify('Carton type deleted - its entries are kept');
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Could not delete', message: e.message, kind: 'warn' }); }
  showSaving(false);
}
// Delete one Stock In / Stock Out entry (Super Admin): the row goes and its
// quantity comes back off the stock. A reversal of it goes with it.
async function deleteCartonTx(id) {
  const t = cartonTx.find(x => x.id === id);
  if (!t) return;
  const ty = cartonTypeById(t.type_id);
  const rev = cartonTx.find(x => x.reverses_tx_id === t.id);
  const undo = t.change + (rev ? rev.change : 0);
  const now = ty ? Number(ty.current_balance) || 0 : null;
  const what = t.kind === 'correction' ? 'reversal' : t.kind === 'in' ? 'Stock In' : 'Stock Out';
  const notes = [
    rev ? `Its reversal (entry #${rev.id}) is deleted with it.` : '',
    t.kind === 'correction' ? `Entry #${t.reverses_tx_id}, which this reversal undid, counts again.` : '',
    t.source === 'station' ? `This was taken by the Station for E-${t.job_id}. If that job's Carton Shipper count is saved at the Station again, the Station takes the cartons again.` : '',
    now !== null && undo ? `Stock of ${cartonTypeText(ty)}: ${cartonNum(now)} → ${cartonNum(now - undo)}${now - undo < 0 ? ' (below zero)' : ''}.` : '',
  ].filter(Boolean).join('\n\n');
  const ok = await confirmDialog({
    title: `Delete this ${what}?`,
    message: `#${t.id} · ${t.change > 0 ? '+' : '−'}${cartonNum(Math.abs(t.change))} × ${cartonTypeText(ty)} on ${fmtDMY(t.created_at)}${t.kind === 'out' ? ` to ${t.issued_to || '—'} (${cartonForText(t)})` : t.supplier ? ` from ${t.supplier}` : ''}.\n\nIt is removed from the log for good.${notes ? '\n\n' + notes : ''}`,
    danger: true, confirmText: 'Delete entry',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/cartons/transactions/${id}`);
    notify('Entry deleted');
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Could not delete', message: e.message, kind: 'warn' }); }
  showSaving(false);
}

// History of one carton type (owner, 2026-10-19): every Stock In / Stock Out
// / reversal of it, newest first, with the balance after each - the running
// total of the entries in date order (a backdated entry counts on its day).
function cartonHistoryRows(typeId) {
  const asc = cartonTx.filter(t => String(t.type_id) === String(typeId))
    .sort((a, b) => (new Date(a.created_at) - new Date(b.created_at)) || (a.id - b.id));
  let bal = 0;
  return asc.map(t => ({ t, after: (bal += Number(t.change) || 0) })).reverse();
}
function openCartonHistory(typeId) {
  const ty = cartonTypeById(typeId);
  if (!ty) return;
  const rows = cartonHistoryRows(typeId);
  // Totals as the Summary counts them: a reversed entry and its reversal are left out.
  const tIn = rows.filter(r => r.t.kind === 'in' && !r.t.reversed_by).reduce((a, r) => a + r.t.change, 0);
  const tOut = rows.filter(r => r.t.kind === 'out' && !r.t.reversed_by).reduce((a, r) => a - r.t.change, 0);
  const label = t => t.kind === 'correction' ? '<span style="color:#9a3412;font-weight:700;">REVERSAL</span>'
    : t.kind === 'in' ? '<span style="color:#166534;font-weight:700;">IN</span>'
    : `<span style="color:#B91C1C;font-weight:700;">OUT</span>${t.source === 'station' ? ' <span class="carton-tag">STATION</span>' : ''}`;
  const body = rows.map(({ t, after }) => `<tr${t.reversed_by ? ' class="carton-reversed"' : ''}>
      <td style="white-space:nowrap;">${esc(fmtDMY(t.created_at))}<div style="font-size:10px;color:var(--text3);">${esc(fmtTime12(t.created_at))}</div>${lateEntryTagHtml(t)}</td>
      <td style="white-space:nowrap;">${label(t)}${t.reversed_by ? ' <span class="carton-tag">REVERSED</span>' : ''}</td>
      <td class="num" style="font-weight:700;color:${t.change > 0 ? '#166534' : '#B91C1C'};">${t.change > 0 ? '+' : '&minus;'}${cartonNum(Math.abs(t.change))}</td>
      <td class="num"${after < 0 ? ' style="color:#991b1b;"' : ''}><b>${cartonNum(after)}</b></td>
      <td>${esc(t.kind === 'in' ? (t.supplier || '—') : t.kind === 'out' ? (t.issued_to || '—') : '—')}</td>
      <td>${esc(t.kind === 'in' ? '' : cartonForText(t) || '—')}</td>
      <td>${esc(t.challan_no || '—')}</td>
      <td style="max-width:200px;">${esc(t.kind === 'correction' ? '' : t.notes || '')}</td>
      <td style="white-space:nowrap;"><span title="${esc(txByTitle(t))}">${esc(withPersonCode(t.actor_name) || userLabel(t.user_email) || '—')}</span></td>
    </tr>`).join('');
  const last = rows.length ? rows[0].after : 0;
  const off = rows.length && last !== (Number(ty.current_balance) || 0);
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>History · ${esc(cartonTypeText(ty))}${ty.deleted_at ? ' <span class="carton-tag">DELETED TYPE</span>' : ty.hidden ? ' <span class="carton-tag">HIDDEN</span>' : ''}</h2>
    <div style="font-size:12px;color:var(--text2);margin:-7px 0 12px;">On hand now <b style="color:${(Number(ty.current_balance) || 0) < 0 ? '#991b1b' : 'var(--text)'};">${cartonNum(ty.current_balance)}</b> · ${rows.length.toLocaleString()} entr${rows.length === 1 ? 'y' : 'ies'} · Total In <b style="color:#166534;">${cartonNum(tIn)}</b> · Total Out <b style="color:#B91C1C;">${cartonNum(tOut)}</b>${off ? ` · <span title="The entries add up to ${cartonNum(last)}">entries add up to ${cartonNum(last)}</span>` : ''}</div>
    ${rows.length ? `<div class="carton-tablewrap" style="max-height:60vh;overflow:auto;">
      <table class="carton-table">
        <thead><tr><th>When</th><th>Entry</th><th class="num">Qty</th><th class="num">Balance</th><th>Supplier / Issued To</th><th>For</th><th>Challan</th><th>Notes</th><th>By</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>` : `<div class="empty" style="padding:24px;text-align:center;">No Stock In / Stock Out for this carton type yet.</div>`}
    <div class="modal-actions"><button class="btn bf-normal" onclick="closeModal()">Close</button></div>
  </div>`);
}

// ---- Type modal ----
function openCartonTypeModal(id) {
  const t = id ? cartonTypeById(id) : null;
  const plyOpts = ['', '3-ply', '5-ply', '7-ply'];
  if (t && t.ply && !plyOpts.includes(t.ply)) plyOpts.push(t.ply);
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>${t ? 'Edit Carton Type' : 'New Carton Type'}</h2>
    <div class="form-group"><label class="form-label">Name *</label><input type="text" id="ct-name" value="${esc(t ? t.name : '')}" placeholder="Your name for it, e.g. Small 5-ply"></div>
    <div class="form-group"><label class="form-label">Size (L × W × H)</label><input type="text" id="ct-size" value="${esc(t ? t.size || '' : '')}" placeholder="18 x 12 x 10"></div>
    <!-- Ply is not asked any more (owner, 2026-11-24); a type's old ply is kept as it was. -->
    <input type="hidden" id="ct-ply" value="${esc(t ? t.ply || '' : '')}">
    <div class="form-group"><label class="form-label">Reorder At <span style="font-weight:400;color:var(--text2);">(optional — the row turns red at or below this)</span></label><input type="number" id="ct-reorder" min="1" step="1" value="${t && t.reorder_level != null ? t.reorder_level : ''}"></div>
    ${t ? `<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin:4px 0 8px;"><input type="checkbox" id="ct-hidden" ${t.hidden ? 'checked' : ''}> Hide this type (kept with its log; can't be picked for Stock In / Issue)</label>` : ''}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveCartonType(${t ? t.id : 'null'})">Save</button>
    </div>
  </div>`);
  setTimeout(() => document.getElementById('ct-name')?.focus(), 50);
}
async function saveCartonType(id) {
  const val = k => (document.getElementById(k)?.value || '').trim();
  const body = { name: val('ct-name'), size: val('ct-size'), ply: val('ct-ply'), reorder_level: val('ct-reorder') };
  if (!body.name) { await alertDialog({ title: 'Give the carton type a name', kind: 'warn' }); return; }
  if (id) body.hidden = !!document.getElementById('ct-hidden')?.checked;
  showSaving(true);
  try {
    await api(id ? 'PUT' : 'POST', id ? `/api/cartons/types/${id}` : '/api/cartons/types', body);
    closeModal();
    notify(id ? 'Carton type saved' : 'Carton type added');
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Could not save', message: e.message, kind: 'warn' }); }
  showSaving(false);
}

// ---- Stock In / Issue ----
function cartonTypeSelectHtml(id, selectedId, withBalance) {
  const live = cartonTypes.filter(t => !t.hidden);
  return `<select id="${id}" class="form-select"><option value="">Pick a carton type…</option>${live.map(t =>
    `<option value="${t.id}" ${String(t.id) === String(selectedId || '') ? 'selected' : ''}>${esc(cartonTypeText(t))}${withBalance ? ` — ${cartonNum(t.current_balance)} on hand` : ''}</option>`).join('')}</select>`;
}
function cartonDatalist(id, values) {
  return `<datalist id="${id}">${[...new Set(values.filter(Boolean).map(v => String(v).trim()))].sort((a, b) => a.localeCompare(b)).map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
}
async function cartonNeedTypes() {
  if (cartonTypes.some(t => !t.hidden)) return true;
  await alertDialog({ title: 'No carton types yet', message: canCartonTypes() ? 'Add a carton type first (+ Carton Type).' : 'Ask for a carton type to be added first.', kind: 'warn' });
  return false;
}
async function openCartonStockIn(typeId) {
  if (!(await cartonNeedTypes())) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Carton Stock In</h2>
    <div class="form-group"><label class="form-label">Carton Type *</label>${cartonTypeSelectHtml('ci-type', typeId, true)}</div>
    <div class="form-group"><label class="form-label">Quantity (cartons) *</label><input type="number" id="ci-qty" min="1" step="1" inputmode="numeric"></div>
    <div class="form-group"><label class="form-label">Supplier *</label><input type="text" id="ci-supplier" list="ci-supplier-list" autocomplete="off">${cartonDatalist('ci-supplier-list', cartonTx.map(t => t.supplier))}</div>
    <div class="form-group"><label class="form-label">Challan No.</label><input type="text" id="ci-challan"></div>
    ${stockEntryDateHtml('ci-date')}
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="ci-notes"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockin" onclick="saveCartonStockIn()">Save Stock In</button>
    </div>
  </div>`);
  setTimeout(() => document.getElementById(typeId ? 'ci-qty' : 'ci-type')?.focus(), 50);
}
async function saveCartonStockIn() {
  const val = k => (document.getElementById(k)?.value || '').trim();
  const qty = Number(val('ci-qty'));
  if (!val('ci-type')) { await alertDialog({ title: 'Pick the carton type', kind: 'warn' }); return; }
  if (!Number.isInteger(qty) || qty <= 0) { await alertDialog({ title: 'Enter a whole number of cartons above zero', kind: 'warn' }); return; }
  if (!val('ci-supplier')) { await alertDialog({ title: 'Enter the supplier', kind: 'warn' }); return; }
  const entryDate = await readStockEntryDate('ci-date');
  if (entryDate === false) return;
  showSaving(true);
  try {
    await api('POST', '/api/cartons/stock-in', { type_id: +val('ci-type'), qty, supplier: val('ci-supplier'), challan_no: val('ci-challan'), entry_date: entryDate, notes: val('ci-notes') });
    closeModal();
    notify(`+${cartonNum(qty)} cartons in`);
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Could not save', message: e.message, kind: 'warn' }); }
  showSaving(false);
}
async function openCartonIssue(typeId) {
  if (!(await cartonNeedTypes())) return;
  const people = (cartonPeople || []).concat(cartonTx.map(t => t.issued_to));
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Issue Carton Shippers</h2>
    <div class="form-group"><label class="form-label">Carton Type *</label>${cartonTypeSelectHtml('co-type', typeId, true)}</div>
    <div class="form-group"><label class="form-label">Quantity (cartons) *</label><input type="number" id="co-qty" min="1" step="1" inputmode="numeric"></div>
    <div class="form-group"><label class="form-label">Issued To *</label><input type="text" id="co-to" list="co-to-list" autocomplete="off" placeholder="Who took them">${cartonDatalist('co-to-list', people)}</div>
    <div class="form-group"><label class="form-label">For *</label>
      <div class="carton-reason" id="co-reason">
        <label><input type="radio" name="co-reason" value="e-job" onchange="cartonReasonChanged()" checked> E-Job</label>
        <label><input type="radio" name="co-reason" value="manual-job" onchange="cartonReasonChanged()"> Manual Job</label>
        <label><input type="radio" name="co-reason" value="other" onchange="cartonReasonChanged()"> Other</label>
      </div>
      <div id="co-reason-field" style="margin-top:8px;"></div>
    </div>
    ${stockEntryDateHtml('co-date')}
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="co-notes"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockout" onclick="saveCartonIssue()">Issue</button>
    </div>
  </div>`);
  cartonReasonChanged();
  setTimeout(() => document.getElementById(typeId ? 'co-qty' : 'co-type')?.focus(), 50);
}
function cartonReasonValue() { return document.querySelector('input[name="co-reason"]:checked')?.value || 'e-job'; }
function cartonReasonChanged() {
  const el = document.getElementById('co-reason-field');
  if (!el) return;
  const r = cartonReasonValue();
  if (r === 'e-job') {
    el.innerHTML = cartonJobComboHtml('co');
  } else if (r === 'manual-job') {
    el.innerHTML = `<input type="text" id="co-manual" placeholder="Manual job card no. / name">`;
  } else {
    el.innerHTML = `<input type="text" id="co-other" placeholder="What are they for?">`;
  }
}
function cartonJobLabel(j) { return `E-${j.id}${j.jobcode ? ' · ' + j.jobcode : ''} — ${j.name || ''}${j.client ? ' (' + j.client + ')' : ''}`; }
// E-Job search box (Issue form and each Stock Out (Bulk) row): type a job
// number, name or company and click the job. Typing again un-picks it.
function cartonJobComboHtml(key) {
  return `<div class="carton-job-combo" id="cjc-${key}">
    <input type="text" class="cjc-search" autocomplete="off" placeholder="Job no., name or company…" oninput="cartonJobComboSearch('${key}', true)" onfocus="cartonJobComboSearch('${key}', false)">
    <input type="hidden" class="cjc-id" value="">
    <div class="carton-job-list cjc-list"></div>
  </div>`;
}
function cartonJobComboSearch(key, typed) {
  const box = document.getElementById('cjc-' + key);
  if (!box) return;
  const input = box.querySelector('.cjc-search'), list = box.querySelector('.cjc-list'), idEl = box.querySelector('.cjc-id');
  if (!typed && idEl.value) return;          // focusing a picked job keeps it
  idEl.value = '';
  input.classList.remove('cjc-picked');
  const s = input.value.trim();
  if (!s) { list.innerHTML = ''; return; }
  const hits = (jobs || []).filter(j => !j.deleted_at && searchMatch(['e-' + j.id, j.id, j.jobcode, j.name, j.client, j.ref].filter(v => v != null).join(' '), s))
    .sort((a, b) => b.id - a.id).slice(0, 8);
  list.innerHTML = hits.length
    ? hits.map(j => `<button type="button" class="carton-job-hit" onmousedown="event.preventDefault()" onclick="cartonJobComboPick('${key}', ${j.id})">${esc(cartonJobLabel(j))}</button>`).join('')
    : `<div class="carton-job-none">No job matches.</div>`;
}
function cartonJobComboPick(key, id) {
  const box = document.getElementById('cjc-' + key);
  const j = (jobs || []).find(x => x.id === id);
  if (!box || !j) return;
  const input = box.querySelector('.cjc-search');
  input.value = cartonJobLabel(j);
  input.classList.add('cjc-picked');
  box.querySelector('.cjc-id').value = String(id);
  box.querySelector('.cjc-list').innerHTML = '';
}
function cartonJobComboValue(key) {
  const box = document.getElementById('cjc-' + key);
  const v = box ? parseInt(box.querySelector('.cjc-id').value, 10) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
}
// A click anywhere else closes an open job list.
document.addEventListener('mousedown', (e) => {
  document.querySelectorAll('.carton-job-combo .cjc-list').forEach(list => {
    if (list.innerHTML && !list.parentElement.contains(e.target)) list.innerHTML = '';
  });
});
async function saveCartonIssue() {
  const val = k => (document.getElementById(k)?.value || '').trim();
  const qty = Number(val('co-qty'));
  const type = cartonTypeById(val('co-type'));
  if (!type) { await alertDialog({ title: 'Pick the carton type', kind: 'warn' }); return; }
  if (!Number.isInteger(qty) || qty <= 0) { await alertDialog({ title: 'Enter a whole number of cartons above zero', kind: 'warn' }); return; }
  if (qty > (Number(type.current_balance) || 0)) {
    await alertDialog({ title: 'Not enough on hand', message: `Only ${cartonNum(type.current_balance)} × ${cartonTypeText(type)} on hand.`, kind: 'warn' });
    return;
  }
  if (!val('co-to')) { await alertDialog({ title: 'Enter who the cartons are issued to', kind: 'warn' }); return; }
  const reason = cartonReasonValue();
  const body = { type_id: type.id, qty, issued_to: val('co-to'), reason, notes: val('co-notes') };
  if (reason === 'e-job') {
    const jobId = cartonJobComboValue('co');
    if (!jobId) { await alertDialog({ title: 'Pick the job', message: 'Search the job by number or name and click it.', kind: 'warn' }); return; }
    body.job_id = jobId;
  } else if (reason === 'manual-job') {
    if (!val('co-manual')) { await alertDialog({ title: 'Enter the manual job number / name', kind: 'warn' }); return; }
    body.manual_job = val('co-manual');
  } else {
    if (!val('co-other')) { await alertDialog({ title: 'Write what the cartons are for', kind: 'warn' }); return; }
    body.other_reason = val('co-other');
  }
  const entryDate = await readStockEntryDate('co-date');
  if (entryDate === false) return;
  body.entry_date = entryDate;
  showSaving(true);
  try {
    await api('POST', '/api/cartons/issue', body);
    closeModal();
    notify(`${cartonNum(qty)} cartons issued`);
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Could not issue', message: e.message, kind: 'warn' }); }
  showSaving(false);
}

// ---- Stock In (Bulk) / Stock Out (Bulk) ----
// Same layout as Inventory's bulk forms: shared details on top, one line per
// carton type below. Blank lines are skipped; nothing is saved unless every
// filled line is right (the server checks again, and the stock per type).
let cartonBulkSeq = 0;
let _cartonBulkSaving = false;
function cartonBulkInRowHtml(i) {
  return `
    <tr data-row="${i}">
      <td>${cartonTypeSelectHtml('cbi-type-' + i, '', true)}</td>
      <td class="col-qty"><input type="number" id="cbi-qty-${i}" min="1" step="1" inputmode="numeric" placeholder="Qty"></td>
      <td class="col-del"><button type="button" class="bulk-row-del" onclick="cartonBulkRemoveRow('cbi', ${i})" title="Remove row">×</button></td>
    </tr>`;
}
function cartonBulkOutRowHtml(i) {
  return `
    <tr data-row="${i}">
      <td>${cartonTypeSelectHtml('cbo-type-' + i, '', true)}</td>
      <td class="col-qty"><input type="number" id="cbo-qty-${i}" min="1" step="1" inputmode="numeric" placeholder="Qty"></td>
      <td><input type="text" id="cbo-to-${i}" list="cbo-people" autocomplete="off" placeholder="Who took them"></td>
      <td><select id="cbo-reason-${i}" class="form-select" onchange="cartonBulkOutReason(${i})"><option value="e-job">E-Job</option><option value="manual-job">Manual Job</option><option value="other">Other</option></select></td>
      <td id="cbo-for-${i}" class="cbo-for">${cartonJobComboHtml('cbo' + i)}</td>
      <td class="col-del"><button type="button" class="bulk-row-del" onclick="cartonBulkRemoveRow('cbo', ${i})" title="Remove row">×</button></td>
    </tr>`;
}
function cartonBulkOutReason(i) {
  const cell = document.getElementById('cbo-for-' + i);
  if (!cell) return;
  const r = document.getElementById('cbo-reason-' + i)?.value || 'e-job';
  cell.innerHTML = r === 'e-job' ? cartonJobComboHtml('cbo' + i)
    : `<input type="text" id="cbo-text-${i}" placeholder="${r === 'manual-job' ? 'Manual job card no. / name' : 'What are they for?'}">`;
}
function cartonBulkAddRow(p) {
  const tb = document.getElementById(p + '-rows');
  if (tb) tb.insertAdjacentHTML('beforeend', p === 'cbi' ? cartonBulkInRowHtml(cartonBulkSeq++) : cartonBulkOutRowHtml(cartonBulkSeq++));
}
function cartonBulkRemoveRow(p, i) {
  const tb = document.getElementById(p + '-rows');
  const row = tb && tb.querySelector(`tr[data-row="${i}"]`);
  if (!row) return;
  if (tb.querySelectorAll('tr[data-row]').length > 1) { row.remove(); return; }
  row.querySelectorAll('input').forEach(x => { x.value = ''; });
  row.querySelectorAll('select').forEach(x => { x.selectedIndex = 0; });
  if (p === 'cbo') cartonBulkOutReason(i);
}
async function openCartonBulkIn() {
  if (!(await cartonNeedTypes())) return;
  cartonBulkSeq = 0;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Carton Stock In · Bulk</h2>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Supplier *</label><input type="text" id="cbi-supplier" list="cbi-supplier-list" autocomplete="off">${cartonDatalist('cbi-supplier-list', cartonTx.map(t => t.supplier))}</div>
      <div class="form-group"><label class="form-label">Challan No. (optional)</label><input type="text" id="cbi-challan"></div>
    </div>
    <div class="form-row">
      ${stockEntryDateHtml('cbi-date')}
      <div class="form-group"><label class="form-label">Notes (applied to every row)</label><input type="text" id="cbi-notes"></div>
    </div>
    <table class="bulk-table carton-bulk">
      <thead><tr><th>Carton Type</th><th style="text-align:right;">Quantity (cartons)</th><th></th></tr></thead>
      <tbody id="cbi-rows">${[0, 1, 2].map(() => cartonBulkInRowHtml(cartonBulkSeq++)).join('')}</tbody>
    </table>
    <div style="margin-top:8px;"><button class="btn btn-sm" onclick="cartonBulkAddRow('cbi')">+ Add Row</button></div>
    <div class="bulk-summary">One line per carton type in this delivery. Blank lines are skipped. A type that isn't listed yet: add it with <b>+ Carton Type</b> first.</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockin" onclick="saveCartonBulkIn()">Save All</button>
    </div>
  </div>`);
}
async function openCartonBulkOut() {
  if (!(await cartonNeedTypes())) return;
  cartonBulkSeq = 0;
  const people = (cartonPeople || []).concat(cartonTx.map(t => t.issued_to));
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2 style="color:#991B1B;">Carton Stock Out · Bulk</h2>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Challan No. (optional)</label><input type="text" id="cbo-challan"></div>
      ${stockEntryDateHtml('cbo-date')}
    </div>
    <div class="form-group"><label class="form-label">Notes (applied to every row)</label><input type="text" id="cbo-notes"></div>
    ${cartonDatalist('cbo-people', people)}
    <table class="bulk-table carton-bulk">
      <thead><tr><th>Carton Type</th><th style="text-align:right;">Quantity</th><th>Issued To</th><th>For</th><th>Job / Details</th><th></th></tr></thead>
      <tbody id="cbo-rows">${[0, 1, 2].map(() => cartonBulkOutRowHtml(cartonBulkSeq++)).join('')}</tbody>
    </table>
    <div style="margin-top:8px;"><button class="btn btn-sm" onclick="cartonBulkAddRow('cbo')">+ Add Row</button></div>
    <div class="bulk-summary">For <b>E-Job</b> — search the job by number or name and click it. <b>Manual Job</b> — type the job card no. <b>Other</b> — write what they are for. Blank lines are skipped; nothing is saved if any type doesn't have enough on hand.</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockout" onclick="saveCartonBulkOut()">Remove All</button>
    </div>
  </div>`);
}
// The filled lines of a bulk form, in screen order ({ n, i, tr }); blank ones skipped.
function cartonBulkLines(p) {
  const out = [];
  [...document.querySelectorAll(`#${p}-rows tr[data-row]`)].forEach((tr, pos) => {
    const filled = [...tr.querySelectorAll('input:not([type="hidden"])')].some(x => String(x.value || '').trim())
      || !!(tr.querySelector(`#${p}-type-${tr.dataset.row}`) || {}).value;
    if (filled) out.push({ n: pos + 1, i: tr.dataset.row, tr });
  });
  return out;
}
async function cartonBulkSave(path, body, done) {
  if (_cartonBulkSaving) return;
  _cartonBulkSaving = true;
  showSaving(true);
  try {
    const r = await api('POST', path, body);
    closeModal();
    notify(done(r));
    await loadCartons();
  } catch (e) { await alertDialog({ title: 'Nothing saved', message: e.message, kind: 'warn' }); }
  finally { _cartonBulkSaving = false; showSaving(false); }
}
async function saveCartonBulkIn() {
  const val = id => (document.getElementById(id)?.value || '').trim();
  const warn = (title, message) => alertDialog({ title, message, kind: 'warn' });
  if (!val('cbi-supplier')) { await warn('Enter the supplier'); return; }
  const lines = cartonBulkLines('cbi');
  if (!lines.length) { await warn('Add at least one carton type and quantity'); return; }
  const rows = [];
  for (const { n, i } of lines) {
    const type = val('cbi-type-' + i), qty = Number(val('cbi-qty-' + i));
    if (!type) { await warn(`Row ${n}: pick the carton type`); return; }
    if (!Number.isInteger(qty) || qty <= 0) { await warn(`Row ${n}: enter a whole number of cartons above zero`); return; }
    rows.push({ type_id: +type, qty });
  }
  const entryDate = await readStockEntryDate('cbi-date');
  if (entryDate === false) return;
  await cartonBulkSave('/api/cartons/bulk-in',
    { supplier: val('cbi-supplier'), challan_no: val('cbi-challan'), entry_date: entryDate, notes: val('cbi-notes'), rows },
    r => `+${cartonNum(r.total)} cartons in (${rows.length} line${rows.length === 1 ? '' : 's'})`);
}
async function saveCartonBulkOut() {
  const val = id => (document.getElementById(id)?.value || '').trim();
  const warn = (title, message) => alertDialog({ title, message, kind: 'warn' });
  const lines = cartonBulkLines('cbo');
  if (!lines.length) { await warn('Add at least one carton type and quantity'); return; }
  const rows = [];
  const need = new Map();
  for (const { n, i } of lines) {
    const type = cartonTypeById(val('cbo-type-' + i)), qty = Number(val('cbo-qty-' + i));
    if (!type) { await warn(`Row ${n}: pick the carton type`); return; }
    if (!Number.isInteger(qty) || qty <= 0) { await warn(`Row ${n}: enter a whole number of cartons above zero`); return; }
    if (!val('cbo-to-' + i)) { await warn(`Row ${n}: enter who the cartons are issued to`); return; }
    const reason = val('cbo-reason-' + i) || 'e-job';
    const row = { type_id: type.id, qty, issued_to: val('cbo-to-' + i), reason };
    if (reason === 'e-job') {
      row.job_id = cartonJobComboValue('cbo' + i);
      if (!row.job_id) { await warn(`Row ${n}: pick the job`, 'Search the job by number or name and click it.'); return; }
    } else if (!val('cbo-text-' + i)) {
      await warn(`Row ${n}: ${reason === 'manual-job' ? 'enter the manual job number / name' : 'write what the cartons are for'}`); return;
    } else if (reason === 'manual-job') row.manual_job = val('cbo-text-' + i);
    else row.other_reason = val('cbo-text-' + i);
    need.set(type.id, (need.get(type.id) || 0) + qty);
    rows.push(row);
  }
  for (const [id, n] of need) {
    const t = cartonTypeById(id);
    if (n > (Number(t.current_balance) || 0)) {
      await warn('Not enough on hand', `Only ${cartonNum(t.current_balance)} × ${cartonTypeText(t)} on hand — these rows need ${cartonNum(n)}.`);
      return;
    }
  }
  const entryDate = await readStockEntryDate('cbo-date');
  if (entryDate === false) return;
  await cartonBulkSave('/api/cartons/bulk-out',
    { challan_no: val('cbo-challan'), entry_date: entryDate, notes: val('cbo-notes'), rows },
    r => `${cartonNum(r.total)} cartons issued (${rows.length} line${rows.length === 1 ? '' : 's'})`);
}

// ---- Print / Excel of the Stock In / Stock Out tabs (what the filters show) ----
function cartonLogScopeText(kind) {
  const f = cartonLogF[kind];
  const ty = f.type ? cartonTypeById(f.type) : null;
  return [
    ty ? cartonTypeText(ty) : 'All carton types',
    { 'e-job': 'E-Job', 'manual-job': 'Manual Job', other: 'Other' }[f.reason] || '',
    f.q.trim() ? `Search: ${f.q.trim()}` : '',
  ].filter(Boolean).join(' · ');
}
// Same heading layout as the other reports: "Date: from to to" on the right.
function cartonLogDateText(kind) {
  const f = cartonLogF[kind];
  return `Date: ${f.from ? fmtDMY(f.from) : '(any)'} to ${f.to ? fmtDMY(f.to) : '(any)'}`;
}
function cartonLogHeader(kind) {
  return kind === 'in'
    ? ['When', 'Carton Type', 'Size', 'Ply', 'Quantity', 'Supplier', 'Challan', 'Notes', 'Entered By']
    : ['When', 'Carton Type', 'Size', 'Ply', 'Quantity', 'Issued To', 'For', 'Challan', 'Notes', 'Entered By'];
}
function cartonLogExportRow(t, kind) {
  const ty = cartonTypeById(t.type_id);
  const corr = t.kind === 'correction';
  const notes = [corr ? '' : t.notes, t.reversed_by ? 'REVERSED' : ''].filter(Boolean).join(' · ');
  const head = [fmtDMYT12(t.created_at), ty ? ty.name : '', ty ? ty.size || '' : '', ty ? ty.ply || '' : '', cartonTabQty(t, kind)];
  return kind === 'in'
    ? [...head, corr ? `Reversal of entry #${t.reverses_tx_id}` : t.supplier || '', t.challan_no || '', notes, txByName(t)]
    : [...head, corr ? '' : t.issued_to || '', cartonForText(t), t.challan_no || '', notes, txByName(t)];
}
const cartonLogTitle = kind => kind === 'in' ? 'CARTON SHIPPERS STOCK IN REPORT' : 'CARTON SHIPPERS STOCK OUT REPORT';
async function exportCartonLog(kind) {
  const rows = cartonLogRows(kind);
  if (!rows.length) { notify('Nothing to export.'); return; }
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const header = cartonLogHeader(kind);
  const aoa = reportExcelAoa(header);
  rows.forEach(t => aoa.push(cartonLogExportRow(t, kind)));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, { title: cartonLogTitle(kind), scope: cartonLogScopeText(kind), dateText: cartonLogDateText(kind) });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, kind === 'in' ? 'Carton Stock In' : 'Carton Stock Out');
  XLSX.writeFile(wb, `supreme-art-carton-stock-${kind}-${localDateISO()}.xlsx`);
  notify('Exported!');
}
function printCartonLog(kind) {
  const rows = cartonLogRows(kind);
  if (!rows.length) { notify('Nothing to print.'); return; }
  const header = cartonLogHeader(kind);
  const td = 'style="border:1px solid #000;padding:3px 5px;"';
  const tdR = 'style="border:1px solid #000;padding:3px 5px;text-align:right;"';
  const total = rows.reduce((a, t) => a + cartonTabQty(t, kind), 0);
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: cartonLogTitle(kind),
        scope: `${cartonLogScopeText(kind)} · ${rows.length.toLocaleString()} entr${rows.length === 1 ? 'y' : 'ies'} · ${total.toLocaleString()} cartons`,
        dateText: cartonLogDateText(kind),
        note: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">${header.map((h, i) => `<th ${i === 4 ? tdR : td}>${esc(h)}</th>`).join('')}</tr>
        ${rows.map(t => `<tr${t.reversed_by ? ' style="color:#777;"' : ''}>${cartonLogExportRow(t, kind).map((v, i) => `<td ${i === 4 ? tdR : td}>${esc(typeof v === 'number' ? v.toLocaleString() : v)}</td>`).join('')}</tr>`).join('')}
        <tr style="background:#f7f1ea;font-weight:bold;"><td ${td} colspan="4">Total</td><td ${tdR}>${esc(total.toLocaleString())}</td><td ${td} colspan="${header.length - 5}"></td></tr>
      </table>
    </div>`;
  cartonPrintHtml(html);
}

