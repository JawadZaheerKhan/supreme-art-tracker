// ── Stock Report ─────────────────────────────────────────────
// Overall stock-movement report across ALL inventory items, with direction
// (in/out/all) + date period (today/week/month/custom) filters and a print
// view. Backend endpoint: GET /api/inventory/transactions
let stockReportState = { direction: 'all', period: 'month', from: '', to: '', paperType: '', rows: [] };

// Returns ISO yyyy-mm-dd strings for the chosen period. Custom passes through
// whatever the user typed in the from/to date inputs.
function stockReportDateRange(period) {
  const now = new Date();
  const iso = localDateISO;
  if (period === 'today') {
    const t = iso(now);
    return { from: t, to: t };
  }
  if (period === 'week') {
    // ISO week — Monday as the first day. Sunday in JS is 0, so shift.
    const day = now.getDay() === 0 ? 6 : now.getDay() - 1;
    const monday = new Date(now); monday.setDate(now.getDate() - day);
    return { from: iso(monday), to: iso(now) };
  }
  if (period === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: iso(first), to: iso(now) };
  }
  if (period === 'custom') {
    return { from: stockReportState.from, to: stockReportState.to };
  }
  return { from: '', to: '' };
}

function openStockReport() {
  stockReportState = { direction: 'all', period: 'month', from: '', to: '', paperType: '', rows: [] };
  const paperOpts = paperTypeList().map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Stock Report</h2>
    <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;margin-bottom:14px;">
      <div>
        <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Direction</div>
        <select class="filter" id="sr-direction" onchange="setStockReportDirection(this.value)">
          <option value="all">All movement</option>
          <option value="in">Stock In only (+)</option>
          <option value="out">Stock Out only (−)</option>
        </select>
      </div>
      <div>
        <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Paper Type</div>
        <select class="filter" id="sr-paper-type" onchange="setStockReportPaperType(this.value)">
          <option value="">All paper types</option>
          ${paperOpts}
        </select>
      </div>
      <div>
        <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Period</div>
        <select class="filter" id="sr-period" onchange="setStockReportPeriod(this.value)">
          <option value="today">Today</option>
          <option value="week">This Week</option>
          <option value="month" selected>This Month</option>
          <option value="custom">Custom range…</option>
        </select>
      </div>
      <div id="sr-custom" style="display:none;align-items:flex-end;gap:8px;">
        <div>
          <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">From</div>
          <input class="filter" type="date" id="sr-from" onchange="setStockReportCustom()">
        </div>
        <div>
          <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">To</div>
          <input class="filter" type="date" id="sr-to" onchange="setStockReportCustom()">
        </div>
      </div>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="printStockReport()">Print</button>
    </div>
    <div id="sr-summary" style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px;"></div>
    <div id="sr-content" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div class="modal-actions"><button class="btn bf-normal" onclick="closeModal()">Close</button></div>
  </div>`);
  loadStockReport();
}

function setStockReportDirection(v) { stockReportState.direction = v; loadStockReport(); }
// Paper-type filter is applied client-side (after fetch) — keeps the API simple
// and the existing in/out direction filter intact. Cheap because we already
// have all the period's rows in memory.
function setStockReportPaperType(v) { stockReportState.paperType = v; renderStockReport(...currentStockReportRange()); }
function currentStockReportRange() {
  const { from, to } = stockReportDateRange(stockReportState.period);
  return [from, to];
}
function setStockReportPeriod(v) {
  stockReportState.period = v;
  document.getElementById('sr-custom').style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') loadStockReport();
}
function setStockReportCustom() {
  stockReportState.from = document.getElementById('sr-from').value;
  stockReportState.to   = document.getElementById('sr-to').value;
  if (stockReportState.from && stockReportState.to) loadStockReport();
}

async function loadStockReport() {
  const { direction, period } = stockReportState;
  const { from, to } = stockReportDateRange(period);
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to)   qs.set('to',   to);
  if (direction !== 'all') qs.set('direction', direction);
  try {
    const txs = await api('GET', `/api/inventory/transactions?${qs.toString()}`);
    stockReportState.rows = txs;
    renderStockReport(from, to);
  } catch (e) {
    document.getElementById('sr-content').innerHTML = 'Error: ' + e.message;
  }
}

function renderStockReport(from, to) {
  // Apply the paper-type filter (client-side) before computing totals so the
  // tiles reflect only what's actually shown.
  const pt = stockReportState.paperType;
  const txs = pt ? stockReportState.rows.filter(t => t.paper_type === pt) : stockReportState.rows;
  let totalIn = 0, totalOut = 0;
  for (const t of txs) {
    if (t.change > 0) totalIn += t.change;
    else              totalOut += -t.change; // store as positive magnitude
  }
  const net = totalIn - totalOut;
  const tile = (label, value, color) =>
    `<div style="background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:10px 14px;min-width:140px;">
       <div style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.05em;">${label}</div>
       <div style="font-size:20px;font-weight:600;color:${color};margin-top:2px;">${value}</div>
     </div>`;
  document.getElementById('sr-summary').innerHTML =
      tile('Total Stock In',  '+' + totalIn.toLocaleString(),                 '#166534')
    + tile('Total Stock Out', '−' + totalOut.toLocaleString(),                '#A32D2D')
    + tile('Net change',      (net>=0?'+':'−') + Math.abs(net).toLocaleString(), net>=0?'#166534':'#A32D2D');

  const rows = txs.map(t => {
    const date = fmtDMYT12(t.created_at);
    const cls  = t.change > 0 ? 'ledger-pos' : 'ledger-neg';
    const sign = t.change > 0 ? '+' : '';
    const item = [t.paper_type, t.item_size, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).map(esc).join(' · ');
    const job  = txJobCellHtml(t);
    // Convert sheets → packets/reams using the item's paper-type convention.
    // Show 2dp when fractional, integer otherwise, so "exactly 50 packets" reads cleanly.
    const ps    = packetSize(t.paper_type || '');
    const unit  = packetUnitLabel(t.paper_type || '').toLowerCase();
    const fmt   = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
    const pkts  = t.change / ps;
    // The item's balance right after this entry (server balance_after).
    const bal   = txBalanceAfter(t);
    const balCell = bal === null
      ? '<span style="color:var(--text3)">—</span>'
      : `${bal.toLocaleString()} sheets<br><span style="color:var(--text2);font-size:11px;">${fmt(bal/ps)} ${unit}</span>`;
    return `<tr>
      <td>${date}</td>
      <td>${item || '<span style="color:var(--text3)">(deleted item)</span>'}</td>
      <td class="${cls}">${sign}${t.change.toLocaleString()} sheets<br><span style="font-weight:500;font-size:11px;">${sign}${fmt(pkts)} ${unit}</span></td>
      <td>${balCell}</td>
      <td>${esc(t.reason||'')}</td>
      <td>${job}</td>
      <td>${esc(txDisplayNotes(t))}</td>
    </tr>`;
  }).join('');
  document.getElementById('sr-content').innerHTML = txs.length
    ? `<div style="font-size:11px;color:var(--text2);margin-bottom:6px;">Period: ${from || '(any)'} to ${to || '(any)'} · ${txs.length} transaction${txs.length===1?'':'s'}</div>
       <table class="ledger-table">
         <tr><th>When</th><th>Item</th><th>Change</th><th>Balance After</th><th>Reason</th><th>Job</th><th>Notes</th></tr>
         ${rows}
       </table>`
    : '<div class="empty">No transactions in this period.</div>';
}

// Build a print-ready HTML block (A4 portrait) and trigger the browser print
// dialog. Reuses the same #print-area / @media print rules as job-card printing.
function printStockReport() {
  const { direction, period, paperType } = stockReportState;
  // Apply the same client-side paper-type filter the on-screen report uses,
  // so the print output matches what's visible.
  const rows = paperType ? stockReportState.rows.filter(t => t.paper_type === paperType) : stockReportState.rows;
  const { from, to } = stockReportDateRange(period);
  const dirLabel = direction === 'in' ? 'Stock In only' : direction === 'out' ? 'Stock Out only' : 'All movement';
  const periodLabel = ({today:'Today', week:'This Week', month:'This Month', all:'All Time', custom:'Custom range'})[period] || period;

  let totalIn = 0, totalOut = 0;
  for (const t of rows) {
    if (t.change > 0) totalIn += t.change; else totalOut += -t.change;
  }
  const net = totalIn - totalOut;

  const tableRows = rows.map(t => {
    const date = fmtDMYT12(t.created_at);
    const sign = t.change > 0 ? '+' : '';
    const item = [t.paper_type, t.item_size, t.item_gsm && (t.item_gsm + 'gsm'), t.item_brand].filter(Boolean).map(esc).join(' · ');
    const job  = t.job_id ? `E-${t.job_id}${t.job_code?' · '+esc(t.job_code):''}${t.pass_from_job ? ` (from E-${t.pass_from_job})` : ''}` : '—';
    const ps   = packetSize(t.paper_type || '');
    const unit = packetUnitLabel(t.paper_type || '').toLowerCase();
    const fmt  = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
    const pkts = t.change / ps;
    const bal  = txBalanceAfter(t);
    const balCell = bal === null
      ? '—'
      : `${bal.toLocaleString()}<br><span style="font-size:8pt;">${fmt(bal/ps)} ${unit}</span>`;
    const tdL = 'style="border:1px solid #000;padding:4px;"';
    const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
    const tdChg = `style="border:1px solid #000;padding:4px;text-align:right;font-weight:bold;color:${t.change>0?'#166534':'#A32D2D'};"`;
    return `<tr>
      <td ${tdL}>${date}</td>
      <td ${tdL}>${item}</td>
      <td ${tdChg}>${sign}${t.change.toLocaleString()}<br><span style="font-size:8pt;font-weight:normal;">${sign}${fmt(pkts)} ${unit}</span></td>
      <td ${tdR}>${balCell}</td>
      <td ${tdL}>${esc(t.reason||'')}</td>
      <td ${tdL}>${job}</td>
      <td ${tdL}>${esc(txDisplayNotes(t))}</td>
    </tr>`;
  }).join('');

  const html = `
    <div style="font-family:Arial,sans-serif;color:#000;">
      <div style="display:flex;align-items:center;gap:12px;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <img src="/logo.png" style="height:48px;" onerror="this.style.display='none'">
        <div>
          <div style="font-size:16pt;font-weight:bold;">Supreme Art.pvt</div>
          <div style="font-size:11pt;">Inventory Stock Report</div>
        </div>
        <div style="margin-left:auto;font-size:9pt;text-align:right;">
          Generated: ${fmtDMYT12(new Date())}
        </div>
      </div>
      <table style="width:100%;font-size:10pt;margin-bottom:10px;border-collapse:collapse;">
        <tr>
          <td style="padding:2px 8px 2px 0;"><b>Direction:</b> ${dirLabel}</td>
          <td style="padding:2px 8px;"><b>Paper Type:</b> ${paperType || 'All'}</td>
          <td style="padding:2px 8px;"><b>Period:</b> ${periodLabel}</td>
          <td style="padding:2px 8px;"><b>From:</b> ${from || '(any)'}</td>
          <td style="padding:2px 8px;"><b>To:</b> ${to || '(any)'}</td>
        </tr>
      </table>
      <table style="width:100%;font-size:10pt;border:1px solid #000;border-collapse:collapse;margin-bottom:10px;">
        <tr style="background:#eee;">
          <td style="border:1px solid #000;padding:4px 8px;"><b>Total Stock In</b><br><span style="color:#166534;font-size:13pt;font-weight:bold;">+${totalIn.toLocaleString()}</span></td>
          <td style="border:1px solid #000;padding:4px 8px;"><b>Total Stock Out</b><br><span style="color:#A32D2D;font-size:13pt;font-weight:bold;">−${totalOut.toLocaleString()}</span></td>
          <td style="border:1px solid #000;padding:4px 8px;"><b>Net Change</b><br><span style="color:${net>=0?'#166534':'#A32D2D'};font-size:13pt;font-weight:bold;">${net>=0?'+':'−'}${Math.abs(net).toLocaleString()}</span></td>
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
          <th style="border:1px solid #000;padding:4px;text-align:left;">Job</th>
          <th style="border:1px solid #000;padding:4px;text-align:left;">Notes</th>
        </tr>
        ${tableRows}
      </table>` : '<div style="font-size:11pt;text-align:center;padding:30px;border:1px dashed #000;">No transactions in this period.</div>'}
    </div>
  `;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  // Wait for the logo image (and any other <img>s) to finish loading before
  // calling window.print() — otherwise the print dialog can open with the
  // image still blank. Hard 1.5s cap so a missing/broken image doesn't hang
  // the print flow forever.
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete
    ? Promise.resolve()
    : new Promise(res => { img.onload = img.onerror = () => res(); }));
  const timeout = new Promise(res => setTimeout(res, 1500));
  Promise.race([Promise.all(waits), timeout]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}

// ── Stock Summary ────────────────────────────────────────────
// Per-paper-type "stock position" report: one row per size/gsm combo, columns
// for opening balance, then IN/OUT/balance buckets across the chosen range
// (monthly OR weekly), then totals (consumption, current stock, weight) and
// projections (stock required next period, total imports).
let stockSummaryState = { paperType: 'bleach board', offcutOnly: false, search: '', period: 'today', from: '', to: '', granularity: 'monthly', items: [], txs: [] };

// Parse a free-text size string like "22x28", "22 x 28", or "22×28" into
// {w, h} in inches. Returns null for anything we can't parse (e.g. "Custom",
// "A4", empty). Decimals are allowed: "8.5x11" works.
function parseSizeInches(size) {
  if (!size) return null;
  const m = String(size).match(/(\d+(?:\.\d+)?)\s*[xX×*]\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return { w: parseFloat(m[1]), h: parseFloat(m[2]) };
}

// Weight of ONE pack (packet for cards, ream for papers) in kg.
// Formula from Hamza/Jawad:
//   Cards : (size_in² × gsm) / 15500   (100 sheets/packet)
//   Papers: (size_in² × gsm) / 3100    (500 sheets/ream)
function packWeightKg(paperType, size, gsm) {
  const dim = parseSizeInches(size);
  const g = parseFloat(gsm);
  if (!dim || !Number.isFinite(g)) return null;
  const area = dim.w * dim.h;
  const divisor = isReamPaper(paperType) ? 3100 : 15500;
  return (area * g) / divisor;
}

// Build the list of period buckets covering [from, to]. Monthly = whole calendar
// months. Weekly = 7-day blocks counted from `from` (so "Week 1" is days 1-7,
// "Week 2" is 8-14, etc.) — matches what Hamza asked for.
// Each bucket has { label, start (Date), end (Date, exclusive) }.
function buildSummaryBuckets(from, to, granularity) {
  const buckets = [];
  const fromD = new Date(from + 'T00:00:00');
  const toD   = new Date(to   + 'T23:59:59');
  if (isNaN(fromD) || isNaN(toD) || fromD > toD) return buckets;
  // Every bucket is clamped to the selected range. A 7-day week starting near
  // the end of the range, or the calendar month around a part-month range,
  // otherwise reaches past the dates the user picked and counts transactions
  // from outside them — which made Weekly and Monthly disagree on Total Out.
  const rangeEnd = new Date(to + 'T00:00:00');
  rangeEnd.setDate(rangeEnd.getDate() + 1);
  const clampEnd = d => (d > rangeEnd ? new Date(rangeEnd) : d);
  if (granularity === 'monthly') {
    let cur = new Date(fromD.getFullYear(), fromD.getMonth(), 1);
    const end = new Date(toD.getFullYear(), toD.getMonth(), 1);
    while (cur <= end) {
      const next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      const monthName = cur.toLocaleString('en-US', { month: 'short' });
      buckets.push({
        label: `${monthName} ${cur.getFullYear()}`,
        start: cur < fromD ? new Date(fromD) : new Date(cur),
        end: clampEnd(next),
      });
      cur = next;
    }
  } else { // weekly
    let cur = new Date(fromD);
    let n = 1;
    while (cur <= toD) {
      const next = new Date(cur); next.setDate(cur.getDate() + 7);
      buckets.push({ label: `Week ${n}`, start: new Date(cur), end: clampEnd(next) });
      cur = next; n++;
    }
  }
  return buckets;
}

// ── Inventory Report ─────────────────────────────────────────
// Tabular view of current inventory grouped one of three ways. Different
// from the Inventory tab's card list: this is dense, sortable, exportable,
// and aggregates quantities across whatever you tell it to ignore (e.g.
// "show me 25x36 200gsm Bleach Board across all brands, summed").
// from/to narrow the list to items that had at least one ledger movement
// in the window. Empty means no filter — every item is shown. Balances
// remain the CURRENT on-hand figure regardless of the range; the range
// just tells you "which items were active in this period".
// Inventory Report grouping. Four modes:
//   brand    — one row per brand of each paper/size/gsm/fresh-offcut
//   supplier — one row per supplier   … same shape
//   both     — one row per (brand, supplier) combination — both columns visible
//   ignore   — collapse to paper/size/gsm/fresh-offcut only, NO brand/supplier columns
// (Legacy value 'consolidated' auto-migrates to 'ignore' at read time.)
// offcutMode: 'fresh' = fresh only - the Current Balance Summary has no offcut paper (owner, 2026-11-30); 'offcut' = offcut
// only, used by the Offcut report's Offcut in Stock (withOffcutStockState).
// offcutInStock: the Offcut button - offcut items with stock only (owner, 2026-10-21).
let invReportState = { newOffcut: false, batches: null, batchPick: [], period: 'all', groupBy: 'ignore', paperType: '', search: '', offcutMode: 'fresh', offcutInStock: false, from: '', to: '', stockLevel: '', lowPeriod: 30, consumption: {}, pendingImports: [] };
// This report gets its own period picker instead of the shared
// reportPeriodOptions list. A stock position is only ever "now" or "as at a
// past date": Today / This Week / This Month described a movement window,
// which here just hid every paper that happened not to move in it.
//   all    - the live balance, every item
//   custom - the balance as it stood at the END of the chosen range
const IR_PERIODS = [['all', 'All Time'], ['custom', 'Custom range\u2026']];
const irPeriodOptions = (cur) => IR_PERIODS
  .map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('');

function openInventoryReport() {
  const pane = document.getElementById('rt-inventory-report');
  if (!pane) return;
  if (invReportState.period !== 'custom') {                              // All Time - live balance, no dates
    invReportState.period = 'all';
    invReportState.from = ''; invReportState.to = '';
  }
  pane.innerHTML = `
    <div id="ir-return-bar" style="display:none;"></div>
    <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div style="min-width:220px;">
        <div class="dash-flbl">Search</div>
        <div class="search-wrap">
          <input type="text" id="ir-search" value="${esc(invReportState.search || '')}" placeholder="Paper type, size, gsm, brand…" oninput="setIRSearch(this.value)">
          <span class="search-icon">&#128269;</span>
        </div>
      </div>
      <div>
        <div class="dash-flbl">Paper Type</div>
        <select class="filter" id="ir-paper-type" onchange="setIRPaperType(this.value)">
          <option value=""${!invReportState.paperType?' selected':''}>All paper types</option>
          ${PAPER_TYPES.map(t => `<option value="${esc(t)}"${invReportState.paperType===t?' selected':''}>${esc(t)}</option>`).join('')}
        </select>
      </div>
      <div>
        <div class="dash-flbl">Group by</div>
        <select class="filter" id="ir-group" onchange="setIRGroup(this.value)">
          <option value="brand"${invReportState.groupBy==='brand'?' selected':''}>By brand</option>
          <option value="supplier"${invReportState.groupBy==='supplier'?' selected':''}>By supplier</option>
          <option value="both"${invReportState.groupBy==='both'?' selected':''}>By both</option>
          <option value="ignore"${(invReportState.groupBy==='ignore'||invReportState.groupBy==='consolidated')?' selected':''}>Ignore both</option>
        </select>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportInventoryReport()">Excel</button>
        <button class="btn btn-sm" onclick="printInventoryReport()">Print</button>
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <label class="whole-toggle tg tg-cyan ${invReportState.newOffcut ? 'is-on' : ''}" title="The store's offcut: offcut paper items and paper tagged OFFCUT (Patti has its own report)">
        <input class="jr-mil-toggle-input" type="checkbox" ${invReportState.newOffcut ? 'checked' : ''} onchange="setIRNewOffcut(this.checked); this.parentNode.classList.toggle('is-on', this.checked)"><span class="whole-toggle-text">Offcut items only</span></label>
      <div>
        <div class="dash-flbl">Stock level</div>
        <select class="filter" id="ir-stock-level" onchange="setIRStockLevel(this.value)">
          <option value=""${!invReportState.stockLevel?' selected':''}>All</option>
          <option value="out"${invReportState.stockLevel==='out'?' selected':''}>Out of stock</option>
          <option value="low"${invReportState.stockLevel==='low'?' selected':''}>Low stock</option>
          <option value="lowAll"${invReportState.stockLevel==='lowAll'?' selected':''}>All + consumption</option>
        </select>
      </div>
      <div>
        <div class="dash-flbl">Period</div>
        <select class="filter" id="ir-period" onchange="setIRPeriod(this.value)">${irPeriodOptions(invReportState.period)}</select>
      </div>
      <div id="ir-custom-wrap" style="display:${invReportState.period==='custom'?'flex':'none'};gap:14px;">
        <div>
          <div class="dash-flbl">From</div>
          <input class="filter" type="date" id="ir-from" value="${invReportState.from||''}" onchange="setIRFrom(this.value)">
        </div>
        <div>
          <div class="dash-flbl">To</div>
          <input class="filter" type="date" id="ir-to" value="${invReportState.to||''}" onchange="setIRTo(this.value)">
        </div>
      </div>
      <div id="ir-low-period-wrap" style="display:${invReportState.stockLevel==='low'||invReportState.stockLevel==='lowAll'?'block':'none'};">
        <div class="dash-flbl">Consumption period</div>
        <select class="filter" id="ir-low-period" onchange="setIRLowPeriod(this.value)">
          <option value="7"${invReportState.lowPeriod===7?' selected':''}>Last week</option>
          <option value="30"${invReportState.lowPeriod===30?' selected':''}>Last month</option>
          <option value="90"${invReportState.lowPeriod===90?' selected':''}>Last 3 months</option>
          <option value="180"${invReportState.lowPeriod===180?' selected':''}>Last 6 months</option>
          <option value="365"${invReportState.lowPeriod===365?' selected':''}>Last year</option>
        </select>
      </div>
    </div>
    </div>
    <div id="ir-content"></div>
  `;
  renderSsReturnBars();
  renderInventoryReport();
  refreshIRAsOfBalances().then(renderInventoryReport);    // rewind balances when a past range is selected
  loadIRPendingImports();
  irLoadBatches();
}
// Batches (owner, 2026-11-18): every paper item's batches and what is left in each, for the Batches column.
async function irLoadBatches() {
  try { invReportState.batches = await api('GET', '/api/reports/item-batches'); }
  catch (e) { invReportState.batches = null; return; }
  renderInventoryReport();
}
// A row's batches with stock: [{ n, left (sheets), labels }] - its items' batches added up by number.
function irRowBatches(r) {
  const all = invReportState.batches;
  if (!all || !r || !Array.isArray(r.itemIds)) return [];
  const byN = new Map();
  for (const id of r.itemIds) for (const b of (all[id] || [])) {
    if (!(b.left > 0)) continue;
    const e = byN.get(b.n) || { n: b.n, left: 0, labels: [] };
    e.left += b.left; if (b.label && !e.labels.includes(b.label)) e.labels.push(b.label);
    byN.set(b.n, e);
  }
  return [...byN.values()].sort((a, b) => a.n - b.n);
}
// Shown only with the live balance (All Time) - batches are today's stock.
function irShowBatches() { return !!invReportState.batches && invReportState.period !== 'custom' && !irOffcutView() && !invReportState.offcutInStock; }
function irBatchFilter(rows) {
  const pick = (invReportState.batchPick || []).map(Number);
  if (!pick.length || !irShowBatches()) return rows;
  return rows.filter(r => irRowBatches(r).some(b => pick.includes(b.n)));
}
function irBatchFilterModal() {
  const ns = new Set();
  for (const r of buildInventoryReportRows()) for (const b of irRowBatches(r)) ns.add(b.n);
  const options = [...ns].sort((a, b) => a - b).map(n => ordinalN(n) + ' batch');
  const selected = (invReportState.batchPick || []).map(n => ordinalN(+n) + ' batch');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2 style="margin:0 0 10px;font-size:16px;">Filter: Batches</h2>
    ${options.length ? `
      <input type="text" id="srcf-search" placeholder="Search batch..." oninput="srColFilterSearch(this.value)" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;margin-bottom:8px;font-size:13px;">
      <div style="max-height:50vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px;">
        <label style="display:flex;align-items:center;gap:8px;padding:4px 0 6px;font-weight:700;border-bottom:1px solid var(--border);margin-bottom:4px;">
          <input type="checkbox" id="srcf-all" ${selected.length === options.length ? 'checked' : ''} onchange="srColFilterToggleAll(this.checked)"> (Select All)
        </label>
        <div id="srcf-list">${options.map(o => _srcfRowHtml(o, selected.includes(o))).join('')}</div>
        <div id="srcf-noresults" style="display:none;color:var(--text3);font-style:italic;padding:8px 0;">No matches.</div>
      </div>` : `<div style="color:var(--text3);font-style:italic;padding:12px 0;">No batches with stock.</div>`}
    <div class="modal-actions">
      <button class="btn" onclick="invReportState.batchPick = []; closeModal(); renderInventoryReport();">Clear</button>
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="irBatchFilterApply()">Apply</button>
    </div>
  </div>`);
}
function irBatchFilterApply() {
  const all = [...document.querySelectorAll('.srcf-opt')];
  const checked = all.filter(el => el.checked).map(el => parseInt(el.value, 10)).filter(n => n > 0);
  invReportState.batchPick = checked.length === all.length ? [] : checked;
  closeModal();
  renderInventoryReport();
}
// The row's items (one per brand / supplier) in brand order: [{ id, brand, batches: [with stock] }].
function irRowItems(r) {
  const all = invReportState.batches || {};
  return (r && Array.isArray(r.itemIds) ? r.itemIds : []).map(id => {
    const it = (inventory || []).find(x => x.id === id) || (inventoryAll || []).find(x => x.id === id) || {};
    return { id, brand: it.brand || '', batches: (all[id] || []).filter(b => b.left > 0).sort((a, b) => a.n - b.n) };
  }).sort((a, b) => a.brand.localeCompare(b.brand));
}
// Brand column (owner, 2026-11-18): every brand in the row, one a line.
function irBrandCellHtml(r) {
  const brands = [...new Set(irRowItems(r).map(x => x.brand || '—'))];
  return brands.length ? brands.map(b => `<div style="white-space:nowrap;line-height:1.35;">${esc(b)}</div>`).join('') : '&mdash;';
}
// Each brand has its own batches: one line a brand (named when the row has more than one).
function irBatchCellHtml(r) {
  const items = irRowItems(r).filter(x => x.batches.length);
  if (!items.length) return '<span style="color:var(--text3);">&mdash;</span>';
  const ps = packetSize(r.paperType) || 1;
  const pick = (invReportState.batchPick || []).map(Number);
  const named = irRowItems(r).length > 1;
  return items.map(x => `<div style="white-space:nowrap;line-height:1.35;">${named ? `<span style="color:var(--text2);font-size:11px;">${esc(x.brand || '—')}:</span> ` : ''}${x.batches.map(b => `<span style="${pick.includes(b.n) ? 'background:#dcfce7;border-radius:4px;padding:0 3px;' : ''}" title="${esc(b.label || '')}"><b style="color:${b.n > 1 ? '#166534' : 'var(--text)'};">${ordinalN(b.n)}</b> ${fmtPkts(b.left / ps, { keepZero: true })}</span>`).join(' &middot; ')}</div>`).join('');
}
function irBatchText(r) {
  const ps = packetSize(r.paperType) || 1;
  const items = irRowItems(r).filter(x => x.batches.length), named = irRowItems(r).length > 1;
  return items.map(x => (named ? (x.brand || '—') + ': ' : '') + x.batches.map(b => ordinalN(b.n) + ' ' + (+(b.left / ps).toFixed(2))).join(', ')).join(' | ');
}
// Pending imports so the report can flag "this item has stock on the way"
// in its own Import column. Fetched once per report open, independent of
// the low-stock consumption fetch.
async function loadIRPendingImports() {
  try {
    const imports = await api('GET', '/api/imports?status=pending');
    invReportState.pendingImports = imports || [];
  } catch (e) {
    console.error('IR pending imports fetch failed:', e);
    invReportState.pendingImports = [];
  }
  renderInventoryReport();
}
function setIRGroup(v)           { invReportState.groupBy = v;        renderInventoryReport(); }
function setIRPaperType(v)       { invReportState.paperType = v;      renderInventoryReport(); }
let _irSearchTimer = null;
function setIRSearch(v) {
  invReportState.search = String(v || '').trim();
  clearTimeout(_irSearchTimer);
  _irSearchTimer = setTimeout(renderInventoryReport, 200);
}
const IR_OFFCUT_MODES = [['', 'Fresh + Offcut'], ['fresh', 'Fresh only'], ['offcut', 'Offcut only']];
function irOffcutView() { return invReportState.offcutMode === 'offcut' || !!invReportState.newOffcut; }
function setIRNewOffcut(v) { invReportState.newOffcut = !!v; renderInventoryReport(); }
function irOffcutModeLabel() { return invReportState.newOffcut ? 'Offcut items only' : invReportState.offcutInStock ? 'Offcut in stock' : (IR_OFFCUT_MODES.find(([k]) => k === (invReportState.offcutMode || '')) || IR_OFFCUT_MODES[0])[1]; }
function setIROffcutMode(v)  { invReportState.offcutMode = v || ''; irOffcutInStockOff(); renderInventoryReport(); }
// The Offcut button: offcut only AND in stock. On: the Fresh / Offcut box
// reads "Offcut only" and Stock level "All"; off: back to Fresh + Offcut.
function irOffcutBtnStyle() {
  return (invReportState.offcutInStock ? OFFCUT_BTN_STYLE : OFFCUT_BTN_LIGHT_STYLE) + 'padding:8px 16px;';
}
function toggleIROffcutInStock() {
  const on = !invReportState.offcutInStock;
  invReportState.offcutInStock = on;
  invReportState.offcutMode = on ? 'offcut' : '';
  if (on && invReportState.stockLevel) {
    invReportState.stockLevel = '';
    const sl = document.getElementById('ir-stock-level'); if (sl) sl.value = '';
    const wrap = document.getElementById('ir-low-period-wrap'); if (wrap) wrap.style.display = 'none';
  }
  const om = document.getElementById('ir-offcut-mode'); if (om) om.value = invReportState.offcutMode;
  const btn = document.getElementById('ir-offcut-btn'); if (btn) btn.style.cssText = irOffcutBtnStyle();
  renderInventoryReport();
}
// Changing Fresh / Offcut or Stock level by hand turns the button off.
function irOffcutInStockOff() {
  if (!invReportState.offcutInStock) return;
  invReportState.offcutInStock = false;
  const btn = document.getElementById('ir-offcut-btn'); if (btn) btn.style.cssText = irOffcutBtnStyle();
}
function setIRStockLevel(v) {
  invReportState.stockLevel = v;
  irOffcutInStockOff();
  const wrap = document.getElementById('ir-low-period-wrap');
  if (wrap) wrap.style.display = (v === 'low' || v === 'lowAll') ? 'block' : 'none';
  if (v === 'low' || v === 'lowAll') { fetchIRConsumption(); return; }
  renderInventoryReport();
}
function setIRLowPeriod(v) {
  invReportState.lowPeriod = parseInt(v, 10) || 30;
  fetchIRConsumption();
}
async function fetchIRConsumption() {
  try {
    const rows = await api('GET', `/api/inventory/consumption?days=${invReportState.lowPeriod}`);
    invReportState.consumption = {};
    for (const r of rows) invReportState.consumption[r.item_id] = parseFloat(r.consumed) || 0;
  } catch (e) { console.error('IR consumption fetch failed', e); invReportState.consumption = {}; }
  renderInventoryReport();
}
async function setIRPeriod(v) {
  invReportState.period = v;
  const wrap = document.getElementById('ir-custom-wrap');
  if (wrap) wrap.style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') {                                  // All Time - back to the live balance
    invReportState.from = ''; invReportState.to = '';
    const f = document.getElementById('ir-from'); if (f) f.value = '';
    const t = document.getElementById('ir-to');   if (t) t.value = '';
  }
  await refreshIRAsOfBalances(); renderInventoryReport();
}
async function setIRFrom(v)      { invReportState.from = v || '';     await refreshIRAsOfBalances(); renderInventoryReport(); }
async function setIRTo(v)        { invReportState.to   = v || '';     await refreshIRAsOfBalances(); renderInventoryReport(); }
// A custom range asks for the balance as it stood at the END of that range,
// not today's. current_balance is live, so fetch every ledger row dated
// AFTER the range and rewind each item by its own net change - the same way
// the Stock Summary works out a past period's closing stock. raw=1 because a
// BALANCE has to count corrections and reversals too, not just material
// movement. Left null for All Time (and for a range ending today or later),
// where the live balance is already the answer.
async function refreshIRAsOfBalances() {
  const { period, to } = invReportState;
  invReportState._asOf = null;
  invReportState._laterByItem = null;
  if (period !== 'custom' || !to || to >= localDateISO()) return;
  const after = new Date(to + 'T00:00:00');
  after.setDate(after.getDate() + 1);
  try {
    const txs = await api('GET', '/api/inventory/transactions?raw=1&from=' + localDateISO(after));
    const later = new Map();
    for (const t of (txs || [])) later.set(t.item_id, (later.get(t.item_id) || 0) + (parseFloat(t.change) || 0));
    invReportState._laterByItem = later;
    invReportState._asOf = to;   // set only on success, so the heading never claims a date it didn't apply
  } catch (e) {
    console.error('Inventory Report as-at fetch failed:', e);
  }
}
// Heading / on-screen note for a past range. All Time has nothing to say -
// the balance is simply today's.
function irAsOfText() {
  return invReportState._asOf ? 'Balance as at ' + fmtDMY(invReportState._asOf) : '';
}

// Build report rows from the cached `inventory` list. Groups by the key
// implied by groupBy. is_offcut is always part of the key — fresh and
// offcut of the same dimensions stay separate so users can see them apart.
function buildInventoryReportRows() {
  const { groupBy, paperType, search, offcutMode, _laterByItem, stockLevel, consumption, pendingImports } = invReportState;
  // Every figure below - packets, sheets, weight, out-of-stock, low stock -
  // is derived from this one balance: live, or rewound to the end of a past
  // range (see refreshIRAsOfBalances).
  const balanceOf = (i) => (i.current_balance || 0) - (_laterByItem ? (_laterByItem.get(i.id) || 0) : 0);
  let items = paperType ? inventory.filter(i => i.paper_type === paperType) : inventory.slice();
  // Offcut items only (owner, 2026-12-12): the store's offcut; otherwise normal paper only - Patti and offcut paper
  // items left out. offcutMode 'offcut' is the Patti report's Patti in Stock.
  if (invReportState.newOffcut) items = items.filter(isStoreOffcut);
  else if (offcutMode !== 'offcut') items = items.filter(i => !isOffcutLike(i));   // fresh only (owner, 2026-11-30); OFFCUT-tagged paper is offcut only (2026-12-12)
  else items = items.filter(i => !!i.is_offcut);
  // Free-text search — narrows to a single item (or handful) so the user
  // can pull up and print just one paper's record instead of the whole
  // report. Matches across every column a row could plausibly be found
  // by, not just paper type.
  if (search) {
    // Word-wise, like the Stock Summary search: every typed word must
    // appear somewhere across the item's fields, so "25x36 230" (size +
    // gsm, two different fields) matches. The old whole-string-in-one-
    // field check could never isolate a single gsm of one size.
    items = items.filter(i => {
      return searchMatch([i.paper_type, i.size, i.gsm, i.brand, i.supplier].filter(Boolean).join(' '), search);
    });
  }
  if (stockLevel === 'out') items = items.filter(i => balanceOf(i) <= 0);
  // The Offcut button: offcut paper that has stock - nothing at zero or below.
  if (invReportState.offcutInStock) items = items.filter(i => !!i.is_offcut && balanceOf(i) > 0);
  if (stockLevel === 'low') items = items.filter(i => {
    const consumed = consumption[i.id] || 0;
    return consumed > 0 && balanceOf(i) < consumed;
  });
  const keyOf = (i) => {
    const parts = [i.paper_type, i.size || '', i.gsm || '', i.is_offcut ? 'offcut' : i.offcut_paper ? 'offcut-paper' : 'fresh'];
    // 'both' groups by (brand, supplier) — a Nashra/Century row is
    // separate from a Nashra/Ningbo row so the store keeper sees the
    // full sourcing matrix. 'brand' and 'supplier' only add their own
    // segment; 'ignore' collapses everything within paper+size+gsm.
    if (groupBy === 'brand'    || groupBy === 'both') parts.push(i.brand    || '');
    if (groupBy === 'supplier' || groupBy === 'both') parts.push(i.supplier || '');
    return parts.join('||');
  };
  const groups = new Map();
  for (const i of items) {
    const k = keyOf(i);
    if (!groups.has(k)) groups.set(k, { rep: i, totalSheets: 0, consumedSheets: 0, itemCount: 0, brands: new Set(), suppliers: new Set(), itemIds: [] });
    const g = groups.get(k);
    g.totalSheets += balanceOf(i);
    g.consumedSheets += (consumption[i.id] || 0);
    g.itemCount++;
    g.itemIds.push(i.id);
    if (i.brand)    g.brands.add(i.brand);
    if (i.supplier) g.suppliers.add(i.supplier);
  }
  // Match each group against the pending-imports list so the report can
  // flag "this item has stock on the way" without the user having to
  // cross-check the Imports page separately. Prefer the server-stored
  // inventory_item_id link; fall back to a normalized paper/size/gsm(/brand)
  // match for legacy imports that predate that link.
  const norm = (s) => String(s || '').trim().toLowerCase();
  const claimedImportIds = new Set();
  const matchImportsForGroup = (g) => {
    return (pendingImports || []).filter(im => {
      if (claimedImportIds.has(im.id)) return false;
      let hit;
      if (im.inventory_item_id != null) {
        hit = g.itemIds.includes(im.inventory_item_id);
      } else {
        const brandOk = (groupBy === 'brand' || groupBy === 'both')
          ? [...g.brands].some(b => norm(b) === norm(im.brand))
          : true;
        hit = norm(im.paper_type) === norm(g.rep.paper_type)
           && norm(im.size)  === norm(g.rep.size)
           && norm(im.gsm)   === norm(g.rep.gsm)
           && brandOk;
      }
      if (hit) claimedImportIds.add(im.id);
      return hit;
    });
  };
  const rows = [...groups.values()].map(g => {
    const ps = packetSize(g.rep.paper_type);
    const wPerPack = packWeightKg(g.rep.paper_type, g.rep.size, g.rep.gsm);
    const matchedImports = matchImportsForGroup(g);
    const importPkts = matchedImports.reduce((a, im) => a + (parseFloat(im.packets || 0) || 0), 0);
    // Items count == 1 per group (one logical paper). Multiple brand
    // variants of the same paper/size/gsm/fresh-offcut are not separate
    // items — they're a single item with several brands. The Brands
    // column already surfaces the variant count.
    return {
      paperType:  g.rep.paper_type,
      size:       g.rep.size || '',
      gsm:        g.rep.gsm || '',
      isOffcut:   !!g.rep.is_offcut,
      brand:      g.rep.brand || '',
      supplier:   g.rep.supplier || '',
      brandCount: g.brands.size,
      supplierCount: g.suppliers.size,
      itemCount:  1,                  // always 1 — see comment above
      rawRowCount: g.itemCount,        // kept for export/audit reference
      itemIds:    g.itemIds,            // the Batches column (owner, 2026-11-18)
      packets:    g.totalSheets / ps,
      sheets:     g.totalSheets,
      weightKg:   wPerPack === null ? null : (g.totalSheets / ps) * wPerPack,
      unit:       packetUnitLabel(g.rep.paper_type),
      consumedPkts: g.consumedSheets / ps,
      importPkts,
      importIds: matchedImports.map(im => im.id),   // the pill's click targets
    };
  });
  // Sort: paper type → gsm (numeric) → size (numeric) → fresh-before-offcut → brand/supplier.
  // GSM leads inside each paper type so all 208 gsm rows cluster together
  // (then 230, 250, …), and size becomes the secondary key inside each gsm.
  rows.sort((a, b) => {
    if (a.paperType !== b.paperType) return a.paperType.localeCompare(b.paperType);
    const ag = parseFloat(a.gsm) || 0, bg = parseFloat(b.gsm) || 0;
    if (ag !== bg) return ag - bg;
    const ad = parseSizeInches(a.size) || { w: 0, h: 0 };
    const bd = parseSizeInches(b.size) || { w: 0, h: 0 };
    if (ad.w !== bd.w) return ad.w - bd.w;
    if (ad.h !== bd.h) return ad.h - bd.h;
    if (a.isOffcut !== b.isOffcut) return a.isOffcut ? 1 : -1;
    // Tiebreak by whichever segment(s) the current group mode surfaces.
    if ((groupBy === 'brand' || groupBy === 'both') && a.brand !== b.brand) {
      return (a.brand || '').localeCompare(b.brand || '');
    }
    if ((groupBy === 'supplier' || groupBy === 'both') && a.supplier !== b.supplier) {
      return (a.supplier || '').localeCompare(b.supplier || '');
    }
    return 0;
  });
  return rows;
}

// Offcut button: each GSM's rows written in their own colour - the app's own
// colours (blue, green, maroon, purple, offcut teal, orange, amber, navy, red,
// black), in GSM order so neighbouring GSMs always differ; the same GSM is
// always the same colour (owner, 2026-10-21). Screen and Print use the same.
const IR_GSM_COLORS = ['#1e40af', '#166534', '#A32D2D', '#6d28d9', '#0e7490', '#9a3412', '#a16207', '#1e3a8a', '#dc2626', '#1a1a18'];
function irGsmColors(rows) {
  const gsmColor = new Map();
  const gsms = [...new Set(rows.map(r => String(r.gsm || '')))].sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0) || a.localeCompare(b));
  gsms.forEach((g, k) => gsmColor.set(g, IR_GSM_COLORS[k % IR_GSM_COLORS.length]));
  return gsmColor;
}
function renderInventoryReport(targetId) {
  const rows = irBatchFilter(buildInventoryReportRows());
  invReportState._rows = rows;   // what a row click resolves against (see irOpenItem)
  const { groupBy } = invReportState;
  const el = document.getElementById(targetId || 'ir-content');   // the Offcut report's Offcut in Stock draws it in its own place
  if (!el) return;
  if (!rows.length) {
    el.innerHTML = `<div class="empty" style="padding:40px;text-align:center;color:var(--text2);">No inventory items match this filter.${(invReportState.batchPick || []).length ? ' <button class="btn btn-sm" onclick="invReportState.batchPick = []; renderInventoryReport();">Clear the batch filter</button>' : ''}</div>`;
    return;
  }
  const showBatches = irShowBatches();
  const batchOn = (invReportState.batchPick || []).length > 0;
  // Totals across all rows for the footer. Note: packets sums across paper
  // types — cards (100/pkt) and reams (500/ream) get added together, so the
  // figure is "total packing units" rather than a single physical unit. Fine
  // for a glance; for precise math filter by paper type first.
  const total = rows.reduce((a, r) => ({
    sheets:  a.sheets  + r.sheets,
    weight:  a.weight  + (r.weightKg || 0),
    items:   a.items   + r.itemCount,
    packets: a.packets + (r.packets || 0),
  }), { sheets: 0, weight: 0, items: 0, packets: 0 });
  const showBrand    = groupBy === 'brand'    || groupBy === 'both';
  const showSupplier = groupBy === 'supplier' || groupBy === 'both';
  const showConsumed = invReportState.stockLevel === 'low' || invReportState.stockLevel === 'lowAll';
  const periodLabel  = { 7:'week', 30:'month', 90:'3 months', 180:'6 months', 365:'year' }[invReportState.lowPeriod] || 'period';
  const brandHead    = showBrand    ? '<th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Brand</th>'    : '';
  const supplierHead = showSupplier ? '<th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Supplier</th>' : '';
  const consumedHead = showConsumed ? `<th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Consumed (${esc(periodLabel)})</th>` : '';
  // Offcut only: no Import column - offcuts are never imported (owner, 2026-10-13).
  const showImport = !irOffcutView();
  // Offcut only: every row is an offcut, so no Fresh / Offcut column; columns
  // hug their contents and an empty column after Weight takes the spare width
  // (owner, 2026-10-13).
  const offcutOnly = irOffcutView();
  // The Offcut button (offcut in stock): no Items and no Weight columns (owner, 2026-10-21).
  const noIW = !!invReportState.offcutInStock;
  // ...and each row written in its GSM's colour (irGsmColors), bold.
  const gsmColor = noIW ? irGsmColors(rows) : new Map();
  const importHead   = showImport ? `<th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Import</th>` : '';
  const brandCell    = (r) => showBrand    ? `<td style="padding:6px 8px;">${esc(r.brand)    || '—'}</td>` : '';
  const supplierCell = (r) => showSupplier ? `<td style="padding:6px 8px;">${esc(r.supplier) || '—'}</td>` : '';
  const consumedCell = (r) => showConsumed ? `<td style="padding:6px 8px;text-align:right;color:#A32D2D;font-weight:600;">${fmtPkts(r.consumedPkts)}</td>` : '';
  // On the way — pending imports matched to this item, so the store keeper
  // sees "already ordered" without cross-checking the Imports page. Same
  // lemon-yellow pill as the Record Delivery button, so "incoming stock"
  // reads as one consistent color language across the app.
  const importPill = (n) => `<span style="display:inline-block;background:#fee2e2;border:1px solid #fca5a5;color:#991b1b;font-weight:700;padding:2px 8px;border-radius:10px;">${fmtPkts(n, {keepZero:true})}</span>`;
  const canJumpImports = hasPerm('imports_tab_access', 'view');
  const importCell   = (r, i) => !showImport ? '' : r.importPkts
    ? ((canJumpImports && (r.importIds || []).length)
        ? `<td style="padding:6px 8px;text-align:right;" title="Pending import — not yet received. Click to open it on the Imports page."><span onclick="event.stopPropagation(); irOpenImports(${i})" style="cursor:pointer;">${importPill(r.importPkts)}</span></td>`
        : `<td style="padding:6px 8px;text-align:right;" title="Pending import — not yet received">${importPill(r.importPkts)}</td>`)
    : `<td style="padding:6px 8px;text-align:right;color:var(--text3);">—</td>`;
  const totalSpan = 3 + (showBrand ? 1 : 0) + (showSupplier ? 1 : 0);   // no Fresh / Offcut column (owner, 2026-11-30)
  const canJump = tabAllowed('inventory');
  el.innerHTML = `
    <div style="font-size:12px;color:var(--text2);margin-bottom:6px;">
      ${irAsOfText() ? `<span style="color:#A32D2D;font-weight:700;">${esc(irAsOfText())}</span> &middot; ` : ''}${rows.length} row${rows.length===1?'':'s'} &middot; ${noIW ? '' : `${total.items} item${total.items===1?'':'s'} &middot; `}
      ${total.sheets.toLocaleString()} sheets total${noIW ? '' : ` &middot; ${fmtKg(total.weight)} kg total`}
    </div>
    <div class="report-scroll-wrap">
    <table class="ss-table${offcutOnly ? ' ir-offcut-compact' : ''}" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:var(--bg2);">
          <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Paper Type</th>
          <th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Size</th>
          <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">GSM</th>

          ${brandHead}${supplierHead}
          ${noIW || showBrand ? '' : '<th style="text-align:left;padding:8px;color:var(--text);font-weight:700;">Brand</th>'}
          <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Packets / Reams</th>
          <th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Sheets</th>
          ${showBatches ? `<th style="text-align:left;padding:8px;color:var(--text);font-weight:700;white-space:nowrap;">Batches <button type="button" onclick="event.stopPropagation(); irBatchFilterModal()" title="Filter by batch - e.g. papers with a 2nd or 3rd batch" style="background:none;border:none;cursor:pointer;padding:0 0 0 2px;font-size:${batchOn ? '16px' : '14px'};line-height:1;vertical-align:middle;color:${batchOn ? '#166534' : '#22c55e'};font-weight:${batchOn ? '900' : '700'};">&#9660;</button></th>` : ''}
          ${noIW ? '' : '<th style="text-align:right;padding:8px;color:var(--text);font-weight:700;">Weight (kg)</th>'}
          ${consumedHead}
          ${importHead}
          ${offcutOnly ? '<th class="ir-blank-col" style="padding:8px;"></th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${rows.map((r, i) => {
          const shortfall = showConsumed && r.consumedPkts > 0 && r.packets < r.consumedPkts;
          // Click a row to open that paper in the Inventory tab. Only offered
          // to users who may actually go there — otherwise the row stays a
          // plain hover row rather than a click that bounces them elsewhere.
          const jump = canJump
            ? ` onclick="irOpenItem(${i})" title="Open this paper in Inventory"`
            : '';
          return `
          <tr class="${canJump ? 'cv-summary-row' : 'row-hover-red'}"${jump} style="border-bottom:1px solid var(--border);${noIW ? `color:${gsmColor.get(String(r.gsm || ''))};font-weight:700;` : ''}">
            <td style="padding:6px 8px;">${esc(r.paperType)}</td>
            <td style="padding:6px 8px;">${esc(r.size) || '—'}</td>
            <td style="padding:6px 8px;text-align:right;">${esc(r.gsm) || '—'}</td>
            ${brandCell(r)}${supplierCell(r)}
            ${noIW || showBrand ? '' : `<td style="padding:6px 8px;">${irBrandCellHtml(r)}</td>`}
            <td style="padding:6px 8px;text-align:right;font-weight:600;">${fmtPkts(r.packets, {keepZero:true})}${shortfall ? '<div class="row-why">Less than consumed</div>' : ''}</td>
            <td style="padding:6px 8px;text-align:right;">${r.sheets.toLocaleString()}</td>
            ${showBatches ? `<td style="padding:4px 8px;font-size:12px;">${irBatchCellHtml(r)}</td>` : ''}
            ${noIW ? '' : `<td style="padding:6px 8px;text-align:right;">${fmtKg(r.weightKg)}</td>`}
            ${consumedCell(r)}
            ${importCell(r, i)}
            ${offcutOnly ? '<td class="ir-blank-col"></td>' : ''}
          </tr>`;
        }).join('')}
      </tbody>
      <tfoot>
        <tr style="background:var(--bg2);font-weight:600;">
          <td colspan="${totalSpan}" style="padding:8px;">Total</td>
          ${noIW || showBrand ? '' : '<td></td>'}
          <td style="padding:8px;text-align:right;">${fmtPkts(total.packets, {keepZero:true})}</td>
          <td style="padding:8px;text-align:right;">${total.sheets.toLocaleString()}</td>
          ${showBatches ? '<td></td>' : ''}
          ${noIW ? '' : `<td style="padding:8px;text-align:right;">${fmtKg(total.weight)}</td>`}
          ${showConsumed ? `<td style="padding:8px;text-align:right;color:#A32D2D;">${fmtPkts(rows.reduce((a,r) => a + r.consumedPkts, 0))}</td>` : ''}
          ${showImport ? `<td style="padding:8px;text-align:right;">${importPill(rows.reduce((a,r) => a + r.importPkts, 0))}</td>` : ''}
          ${offcutOnly ? '<td class="ir-blank-col"></td>' : ''}
        </tr>
      </tfoot>
    </table>
    </div>`;
}

async function exportInventoryReport() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const rows = irBatchFilter(buildInventoryReportRows());
  if (!rows.length) { notify('Nothing to export — empty filter result.'); return; }
  const { groupBy } = invReportState;
  const showBatchesX = irShowBatches();
  const showBrand    = groupBy === 'brand'    || groupBy === 'both';
  const showSupplier = groupBy === 'supplier' || groupBy === 'both';
  const showConsumed = invReportState.stockLevel === 'low' || invReportState.stockLevel === 'lowAll';
  // Build header matching the on-screen columns. Both / neither / one —
  // whatever the grouping surfaces on screen goes into the export too.
  const header = ['Paper Type', 'Size', 'GSM'];   // no Fresh / Offcut column (owner, 2026-11-30)
  if (showBrand)    header.push('Brand');
  if (showSupplier) header.push('Supplier');
  // Offcut button on: no Items / Weight (owner, 2026-10-21).
  const noIW = !!invReportState.offcutInStock;
  if (noIW) header.push('Packets / Reams', 'Sheets');
  else { if (!showBrand) header.push('Brand'); header.push('Packets / Reams', 'Sheets', 'Weight (kg)'); }
  if (showConsumed) header.push('Consumed');
  const showImportX = !irOffcutView();
  if (showImportX) header.push('Import (pending)');
  if (showBatchesX) header.push('Batches');
  const aoa = reportExcelAoa(header);
  for (const r of rows) {
    const row = [r.paperType, r.size, r.gsm];
    if (showBrand)    row.push(r.brand    || '');
    if (showSupplier) row.push(r.supplier || '');
    if (noIW) row.push(+(r.packets.toFixed(2)), r.sheets);
    else { if (!showBrand) row.push([...new Set(irRowItems(r).map(x => x.brand || '—'))].join(', ')); row.push(+(r.packets.toFixed(2)), r.sheets,
             r.weightKg === null ? '' : +r.weightKg.toFixed(2)); }
    if (showConsumed) row.push(+(r.consumedPkts.toFixed(2)));
    if (showImportX) row.push(+(r.importPkts.toFixed(2)));
    if (showBatchesX) row.push(irBatchText(r));
    aoa.push(row);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const modeLabel = showBrand && showSupplier ? 'By Brand & Supplier'
                  : showBrand                 ? 'By Brand'
                  : showSupplier              ? 'By Supplier'
                  :                             'Ignoring Brand & Supplier';
  applyReportExcelHeading(ws, header, {
    title: 'CURRENT BALANCE SUMMARY',
    scope: `${modeLabel} · Paper: ${invReportState.paperType || 'All'} · ${irOffcutModeLabel()}${irAsOfText() ? ' · ' + irAsOfText() : ''}`,
    dateText: `Generated: ${fmtDMYT12(new Date())}`,
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
  const stamp = localDateISO();
  const suffix = groupBy === 'ignore' ? 'ignore-brand-supplier'
               : groupBy === 'both'   ? 'by-brand-and-supplier'
               :                        `by-${groupBy}`;
  XLSX.writeFile(wb, `supreme-art-inventory-${suffix}-${stamp}.xlsx`);
  notify('Exported!');
}

// Print the Inventory Report — A4 landscape, same rows as on-screen. Brand
// or Supplier column is shown based on the current grouping mode.
// ── Shared report heading (print + Excel) ─────────────────────
// One branded block for every report, so the Stock Summary and the rest can't
// drift apart: company mark on the left, title / form code / scope centred,
// date on the right. `formCode` is the controlled-document number — reports
// that haven't been given one yet just leave it out and the line is dropped.
// Wrapper for a printed report. The heading is a block-level div, so on its
// own it spans only the page width — while a table with many columns overflows
// past it, leaving the heading visibly short of the table it belongs to.
// Sizing the wrapper to its widest child makes the two line up; min-width
// keeps a narrow table's heading full-width.
const REPORT_PRINT_WRAP = 'font-family:Arial,sans-serif;color:#000;width:max-content;min-width:100%;';
function reportPrintHeading({ title, formCode, scope, dateText, note, tag, tagColor, challanNo }) {
  return `
      <div style="border:1px solid #555;background:#f3eee4;padding:3px 7px;break-inside:avoid;">
        <div style="display:grid;grid-template-columns:150px 1fr 150px;align-items:center;gap:5px;">
          <div style="text-align:center;">
            <img src="/logo-urdu.png" style="height:30px;max-width:95px;object-fit:contain;display:block;margin:0 auto;" onerror="this.style.display='none'">
            <div style="font-size:8pt;font-weight:bold;color:#a32d2d;white-space:nowrap;">SUPREME ART PRIVATE LIMITED</div>
          </div>
          <div style="text-align:center;">
            <div style="font-size:14pt;color:#a32d2d;">${esc(title || '')}</div>
            ${tag ? `<div style="font-size:11pt;font-weight:bold;letter-spacing:1px;color:${tagColor || '#155e75'};">${esc(tag)}</div>` : ''}
            ${formCode ? `<div style="font-size:8pt;margin-top:1px;">${esc(formCode)}</div>` : ''}
            ${scope ? `<div style="font-size:8pt;margin-top:1px;">${esc(scope)}</div>` : ''}
          </div>
          <div style="font-size:8pt;text-align:right;align-self:end;white-space:nowrap;">${challanNo ? `<div style="font-size:12pt;font-weight:bold;color:#a32d2d;">Challan No. ${esc(String(challanNo))}</div>` : ''}${esc(dateText || '')}</div>
        </div>
        ${note ? `<div style="font-size:8pt;text-align:center;">${esc(note)}</div>` : ''}
      </div>`;
}
// Page setup for every report print. The app's base print rule is the job
// card's (A4 portrait, 0 mm page margin, a 210 mm print area): reports that
// relied on it put the first / last rows of every page after the first, and
// the outer columns, in the printer's unprintable edge, and a wide table ran
// off the right of the paper. This applies A4 in the report's orientation
// with real margins, frees the print area, and shrinks a report wider than
// the page to fit. The page rule goes in <head> (Chrome can ignore one
// inside #print-area) and is removed after printing.
const REPORT_PRINT_MARGIN_MM = 6;
function reportPrintPrepare(area, orientation) {
  const landscape = orientation === 'landscape';
  document.querySelectorAll('style[data-report-print]').forEach(s => s.remove());
  const style = document.createElement('style');
  style.setAttribute('data-report-print', '');
  style.textContent = '@media print { @page { size: A4 ' + (landscape ? 'landscape' : 'portrait') + '; margin: ' + REPORT_PRINT_MARGIN_MM + 'mm; } '
    + '#print-area { width: auto !important; max-width: none !important; min-height: 0 !important; padding: 0 !important; margin: 0 !important; } }';
  document.head.appendChild(style);
  reportPrintFit(area, (landscape ? 297 : 210) - 2 * REPORT_PRINT_MARGIN_MM);
  const done = () => { window.removeEventListener('afterprint', done); style.remove(); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { if (style.isConnected) done(); }, 60000);   // browsers that skip afterprint
}
// Measures the report (the print area's first <div>) laid out at the page's
// usable width, off-screen; if it is wider, zooms it down to fit.
function reportPrintFit(area, usableMm) {
  const wrap = area && area.querySelector(':scope > div');
  if (!wrap) return;
  wrap.style.zoom = '';
  const usablePx = Math.floor(usableMm / 25.4 * 96);
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;left:-30000px;top:0;visibility:hidden;width:' + usablePx + 'px;font-family:Arial,sans-serif;';
  probe.innerHTML = wrap.outerHTML;
  document.body.appendChild(probe);
  const w = probe.firstElementChild;
  const widthOf = () => Math.max(Math.ceil(w.getBoundingClientRect().width), ...[...w.querySelectorAll('table')].map(t => Math.ceil(t.getBoundingClientRect().width)));
  let zoom = 1;
  if (w && widthOf() > usablePx) {
    // Borders don't shrink below 1px, so the zoomed report is a little wider
    // than the plain ratio says - re-measure the zoomed copy and correct.
    for (let i = 0; i < 4; i++) {
      const visual = widthOf();
      if (visual <= usablePx) break;
      zoom = Math.floor(zoom * usablePx / visual * 0.995 * 1000) / 1000;
      w.style.zoom = String(zoom);
    }
  }
  probe.remove();
  if (zoom < 1) wrap.style.zoom = String(zoom);
}
// The same block as the first two rows of a worksheet, with the column header
// on row 3. Call it with the sheet and the header array after aoa_to_sheet;
// data must start at REPORT_XL_HEADER_ROWS.
const REPORT_XL_HEADER_ROWS = 3;
function reportExcelAoa(header) { return [['SUPREME ART PRIVATE LIMITED'], [], header]; }
function applyReportExcelHeading(ws, header, { title, formCode, scope, dateText }) {
  const last = header.length - 1;
  if (last < 3) return;                       // too few columns to lay out three blocks
  const leftEnd  = Math.min(Math.max(1, Math.floor(header.length / 4) - 1), last - 2);
  const midCol   = leftEnd + 1;
  let   rightCol = Math.ceil(header.length * 3 / 4);
  if (rightCol <= midCol) rightCol = midCol + 1;
  if (rightCol > last)    rightCol = last;
  ws['!merges'] = ws['!merges'] || [];
  for (let r = 0; r < 2; r++) {
    ws['!merges'].push(
      { s: { r, c: 0 },        e: { r, c: leftEnd } },
      { s: { r, c: midCol },   e: { r, c: rightCol - 1 } },
      { s: { r, c: rightCol }, e: { r, c: last } },
    );
  }
  const put = (r, c, v) => { ws[XLSX.utils.encode_cell({ r, c })] = { t: 's', v }; };
  put(0, midCol, title || '');
  put(1, midCol, [formCode, scope].filter(Boolean).join('\n'));
  put(1, rightCol, dateText || '');
  for (let r = 0; r < 2; r++) for (let c = 0; c < header.length; c++) {
    const addr = XLSX.utils.encode_cell({ r, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: 'F3EEE4' } },
      font: { name: 'Arial', sz: r === 0 ? 11 : 8, bold: r === 0, color: { rgb: r === 0 ? 'A32D2D' : '222222' } },
      alignment: { vertical: 'center', wrapText: r === 1,
        horizontal: c >= midCol && c < rightCol ? 'center' : c >= rightCol ? 'right' : 'left' },
    };
  }
  for (let c = 0; c < header.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 2, c });
    if (!ws[addr]) continue;
    ws[addr].s = { fill: { patternType: 'solid', fgColor: { rgb: 'F3F4F6' } },
      font: { name: 'Arial', sz: 8, bold: true, color: { rgb: '222222' } },
      alignment: { wrapText: true, vertical: 'center' } };
  }
  ws['!rows'] = [{ hpt: 28 }, { hpt: 30 }, { hpt: 30 }];
}
// Column widths measured over the data rows only, skipping the banner.
function applyReportExcelCols(ws, header, aoa) {
  ws['!cols'] = header.map((h, i) => ({
    wch: Math.max(String(h).length, ...aoa.slice(REPORT_XL_HEADER_ROWS).map(r => String(r[i] ?? '').length), 6) + 2,
  }));
}

// Offcut print asks first (owner, 2026-10-24): with the next Challan No.,
// or without - so a number is only used when it is wanted.
async function askOffcutChallanThenPrint() {
  let next = '…';
  try { next = (await api('GET', '/api/offcut-challan/peek')).next; } catch (e) { notify('Could not read the next Challan No.: ' + e.message); }
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:440px;">
    <h2>Print offcut list</h2>
    <div class="modal-actions" style="flex-wrap:wrap;">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn" onclick="closeModal(); printInventoryReport(null)">Print without</button>
      <button class="btn btn-primary" onclick="closeModal(); printOffcutWithChallan()">Print with Challan No. ${esc(String(next))}</button>
    </div>
  </div>`);
}
async function printOffcutWithChallan() {
  const rows = buildInventoryReportRows();
  if (!rows.length) { notify('Nothing to print — empty filter result.'); return; }
  const fmt = n => +(+n || 0).toFixed(2);
  try {
    const r = await api('POST', '/api/offcut-challan', {
      scope: `Paper: ${invReportState.paperType || 'All'}${invReportState.search ? ' · Search: ' + invReportState.search : ''}`,
      sheets: rows.reduce((a, x) => a + (+x.sheets || 0), 0),
      packets: fmt(rows.reduce((a, x) => a + (+x.packets || 0), 0)),
      lines: rows.map(x => ({ paper: x.paperType, size: x.size || '', gsm: x.gsm || '', packets: fmt(x.packets), sheets: +x.sheets || 0 })),
    });
    printInventoryReport(r.number);
  } catch (e) { notify('Could not get a Challan No.: ' + e.message); }
}
function printInventoryReport(challanNo) {
  const rows = irBatchFilter(buildInventoryReportRows());   // the batch filter too (owner, 2026-11-18)
  if (!rows.length) { notify('Nothing to print — empty filter result.'); return; }
  if (challanNo === undefined && invReportState.offcutMode === 'offcut') { askOffcutChallanThenPrint(); return; }
  const { groupBy, paperType } = invReportState;
  const showBrand    = groupBy === 'brand'    || groupBy === 'both';
  const showSupplier = groupBy === 'supplier' || groupBy === 'both';
  const showConsumed = invReportState.stockLevel === 'low' || invReportState.stockLevel === 'lowAll';
  const periodLabel  = { 7:'week', 30:'month', 90:'3 months', 180:'6 months', 365:'year' }[invReportState.lowPeriod] || 'period';
  const modeLabel = showBrand && showSupplier ? 'By Brand & Supplier'
                  : showBrand                 ? 'By Brand'
                  : showSupplier              ? 'By Supplier'
                  :                             'Ignoring Brand & Supplier';
  // Offcut only: no Fresh / Offcut column (OFFCUT is written under the title),
  // columns hug their contents, and an empty column after Weight takes the
  // spare width to write on (owner, 2026-10-13).
  const offcutOnly = irOffcutView();
  const fit = offcutOnly ? 'width:1%;white-space:nowrap;' : '';
  const tdL = `style="border:1px solid #000;padding:4px;${fit}"`;
  const tdR = `style="border:1px solid #000;padding:4px;text-align:right;${fit}"`;
  const blankTd = offcutOnly ? '<td style="border:1px solid #000;padding:4px;"></td>' : '';
  const fmt = n => n === null || n === undefined ? '—' : (Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString());
  // Offcut button: the screen's GSM colours, bold (owner, 2026-10-21).
  const gsmColorP = invReportState.offcutInStock ? irGsmColors(rows) : null;
  const tableRows = rows.map(r => {
    const brandTd    = showBrand    ? `<td ${tdL}>${esc(r.brand    || '—')}</td>` : '';
    const supplierTd = showSupplier ? `<td ${tdL}>${esc(r.supplier || '—')}</td>` : '';
    // Same shortfall flag as on-screen: consumption over the chosen period
    // outpaces what's currently on hand. Printed with the identical red
    // wash + red text so a paper copy carries the same warning.
    const shortfall = showConsumed && r.consumedPkts > 0 && r.packets < r.consumedPkts;
    const rowStyle = gsmColorP ? `color:${gsmColorP.get(String(r.gsm || ''))};font-weight:bold;-webkit-print-color-adjust:exact;print-color-adjust:exact;` : '';
    const consumedTd = showConsumed
      ? `<td style="border:1px solid #000;padding:4px;text-align:right;color:#A32D2D;font-weight:bold;${fit}">${fmt(+r.consumedPkts.toFixed(2))}</td>`
      : '';
    const importTd = irOffcutView() ? '' : r.importPkts
      ? `<td style="border:1px solid #000;padding:4px;text-align:right;"><span style="display:inline-block;background:#fee2e2;border:1px solid #fca5a5;color:#991b1b;font-weight:bold;padding:1px 7px;border-radius:8px;">${fmt(+r.importPkts.toFixed(2))}</span></td>`
      : `<td ${tdR}>—</td>`;
    return `<tr style="${rowStyle}">
      <td ${tdL}>${esc(r.paperType)}</td>
      <td ${tdL}>${esc(r.size || '—')}</td>
      <td ${tdL}>${esc(r.gsm || '—')}</td>
      ${brandTd}${supplierTd}
      ${invReportState.offcutInStock ? '' : `<td ${tdR}>${r.itemCount}</td>`}
      <td ${tdR}>${fmt(+r.packets.toFixed(2))}</td>
      <td ${tdR}>${r.sheets.toLocaleString()}</td>
      ${invReportState.offcutInStock ? '' : `<td ${tdR}>${fmt(r.weightKg)}</td>`}
      ${consumedTd}
      ${importTd}
      ${blankTd}
    </tr>`;
  }).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}${offcutOnly ? 'width:100%;' : ''}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'CURRENT BALANCE SUMMARY',
        tag: offcutOnly ? 'OFFCUT' : '',
        challanNo: challanNo || null,
        scope: `${modeLabel} · Paper: ${paperType || 'All'}${offcutOnly && !invReportState.offcutInStock ? '' : ' · ' + irOffcutModeLabel()}${irAsOfText() ? ' · ' + irAsOfText() : ''}`,
        dateText: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:9pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">
          <th ${tdL}>Paper Type</th>
          <th ${tdL}>Size</th>
          <th ${tdL}>GSM</th>
          ${showBrand    ? `<th ${tdL}>Brand</th>`    : ''}
          ${showSupplier ? `<th ${tdL}>Supplier</th>` : ''}
          ${invReportState.offcutInStock ? '' : `<th ${tdR}>Items</th>`}
          <th ${tdR}>Packets / Reams</th>
          <th ${tdR}>Sheets</th>
          ${invReportState.offcutInStock ? '' : `<th ${tdR}>Weight (kg)</th>`}
          ${showConsumed ? `<th ${tdR}>Consumed (${esc(periodLabel)})</th>` : ''}
          ${irOffcutView() ? '' : `<th ${tdR}>Import</th>`}
          ${offcutOnly ? '<th style="border:1px solid #000;padding:4px;"></th>' : ''}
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

function openStockSummary() {
  // Default to last 5 months ending today, monthly granularity, first paper
  // type actually in use (not the old hardcoded PAPERS[0] — that list was
  // missing sticker/local paper/off-white, see invDistinct below). Only
  // initialize date defaults on first open (from === '') — preserving
  // filters across tab switches keeps the user's context.
  if (!stockSummaryState.paperType) stockSummaryState.paperType = invDistinct('paper_type')[0] || '';
  // All Time is gone — over a few years it built a table hundreds of period
  // columns wide, which no page could print. Anything still holding it (a tab
  // left open from before) falls back to Today.
  if (!stockSummaryState.period || stockSummaryState.period === 'all') stockSummaryState.period = 'today';
  // The picked period is re-applied on every open, so "Today" is always today.
  // Custom keeps its own dates.
  if (stockSummaryState.period !== 'custom') {
    const r = periodToDateRange(stockSummaryState.period);
    stockSummaryState.from = r.from || stockSummaryState.from || localDateISO();
    stockSummaryState.to   = r.to   || stockSummaryState.to   || localDateISO();
  }
  const pane = document.getElementById('rt-summary');
  if (!pane) return;
  // Paper types actually in inventory (same source the Inventory tab's own
  // filter uses) instead of the old static PAPERS list, which was missing
  // sticker / local paper / off-white — items of those types silently never
  // had a way to be selected here. "All paper types" (value '') is new too.
  const paperOpts = invDistinct('paper_type').map(p => `<option value="${esc(p)}"${p===stockSummaryState.paperType?' selected':''}>${esc(p)}</option>`).join('');
  const periodOpts = [['today','Today'],['week','This Week'],['month','This Month'],['custom','Custom range…']]
    .map(([v, l]) => `<option value="${v}"${stockSummaryState.period===v?' selected':''}>${l}</option>`).join('');
  pane.innerHTML = `
    <div style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">&nbsp;</div>
        <label class="whole-toggle tg tg-cyan ${stockSummaryState.offcutOnly?'is-on':''}">
          <input class="jr-mil-toggle-input" type="checkbox" ${stockSummaryState.offcutOnly?'checked':''} onchange="setSummaryOffcutOnly(this.checked)"><span class="whole-toggle-text">Offcut items only</span></label>
      </div>
      <div style="min-width:220px;">
        <div class="dash-flbl">Search</div>
        <div class="search-wrap">
          <input type="text" id="ss-search" value="${esc(stockSummaryState.search || '')}" placeholder="Paper type, size, gsm, brand…" oninput="setSummarySearch(this.value)">
          <span class="search-icon">&#128269;</span>
        </div>
      </div>
      <div>
        <div class="dash-flbl">Paper Type</div>
        <select class="filter" id="ss-paper-type" onchange="setSummaryPaperType(this.value)">
          <option value=""${stockSummaryState.paperType?'':' selected'}>All paper types</option>
          ${paperOpts}
        </select>
      </div>
      <div>
        <div class="dash-flbl">Period</div>
        <select class="filter" id="ss-period" onchange="setSummaryPeriod(this.value)">${periodOpts}</select>
      </div>
      <div id="ss-custom-wrap" style="display:${stockSummaryState.period==='custom'?'flex':'none'};gap:14px;">
        <div>
          <div class="dash-flbl">From</div>
          <input class="filter" type="date" id="ss-from" value="${stockSummaryState.from}" onchange="setSummaryFrom(this.value)">
        </div>
        <div>
          <div class="dash-flbl">To</div>
          <input class="filter" type="date" id="ss-to" value="${stockSummaryState.to}" onchange="setSummaryTo(this.value)">
        </div>
      </div>
      <div>
        <div class="dash-flbl">Group by</div>
        <select class="filter" id="ss-granularity" onchange="setSummaryGranularity(this.value)">
          <option value="monthly"${stockSummaryState.granularity==='monthly'?' selected':''}>Monthly</option>
          <option value="weekly"${stockSummaryState.granularity==='weekly'?' selected':''}>Weekly</option>
        </select>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportStockSummary()">Excel</button>
        <button class="btn btn-sm" onclick="printStockSummary()">Print</button>
      </div>
    </div>
    <div id="ss-content" style="font-size:12px;color:var(--text);overflow-x:auto;">Loading…</div>
  `;
  loadStockSummary();
}

function setSummaryPaperType(v) { stockSummaryState.paperType = v; loadStockSummary(); }
function setSummaryOffcutOnly(v) { stockSummaryState.offcutOnly = !!v; loadStockSummary(); }
function setSummaryFrom(v)      { stockSummaryState.from = v; loadStockSummary(); }
function setSummaryTo(v)        { stockSummaryState.to   = v; loadStockSummary(); }
function setSummaryGranularity(v){stockSummaryState.granularity = v; renderStockSummary(); }
function setSummaryPeriod(v) {
  stockSummaryState.period = v;
  const wrap = document.getElementById('ss-custom-wrap');
  if (wrap) wrap.style.display = v === 'custom' ? 'flex' : 'none';
  if (v === 'custom') return; // keep whatever From/To are already set until the user picks new ones
  const { from, to } = periodToDateRange(v, stockSummaryState.from, stockSummaryState.to);
  stockSummaryState.from = from; stockSummaryState.to = to;
  const fromEl = document.getElementById('ss-from'); if (fromEl) fromEl.value = from;
  const toEl   = document.getElementById('ss-to');   if (toEl)   toEl.value   = to;
  loadStockSummary();
}
let _ssSearchTimer = null;
function setSummarySearch(v) {
  stockSummaryState.search = String(v || '').trim();
  clearTimeout(_ssSearchTimer);
  _ssSearchTimer = setTimeout(renderStockSummary, 200);
}

async function loadStockSummary() {
  const el = document.getElementById('ss-content');
  if (el) el.textContent = 'Loading…';
  try {
    // Pull ALL transactions for this paper type (no date filter), then
    // compute opening balance and bucket sums client-side. Cheap for typical
    // inventory sizes and avoids a custom aggregation endpoint. Also pull
    // pending imports so the Required-After-Import column has data.
    const [allTxs, imports] = await Promise.all([
      // raw=1: true ledger incl. corrections + reversals so the running
      // balance is accurate. In/out bucket sums below still filter these
      // out (movement-only) — see isMovementTx.
      api('GET', '/api/inventory/transactions?raw=1'),
      api('GET', '/api/imports?status=pending'),
    ]);
    // Fresh stock is the default; the Offcut toggle switches to offcut
    // inventory rows of the selected paper type. Ledger rows are matched
    // to item IDs below, so both modes keep their own movements.
    const pt = stockSummaryState.paperType;
    const offcutOnly = stockSummaryState.offcutOnly;
    stockSummaryState.txs     = allTxs.filter(t => !pt || t.paper_type === pt);
    const movedIds = new Set(stockSummaryState.txs.map(t => t.item_id));
    stockSummaryState.items   = inventoryAll.filter(i => (!i.deleted_at || movedIds.has(i.id)) && !i.pass_through_only && (!pt || i.paper_type === pt) && (offcutOnly ? isStoreOffcut(i) : !isOffcutLike(i)));   // paper tagged OFFCUT is offcut only (owner, 2026-12-12)
    stockSummaryState.imports = offcutOnly ? [] : imports.filter(i => !pt || i.paper_type === pt);
    renderStockSummary();
  } catch (e) {
    if (el) el.innerHTML = 'Error: ' + esc(e.message);
  }
}

// Compute the per-item rows shown in the summary table. Returns an array of
// row objects, one per inventory item belonging to the selected paper type.
// Each row has: item, opening, periods (array of {in, out, balance}), totalOut,
// stockNow, weightKg, requiredNext, importPkts, importKg.
function computeSummaryRows() {
  const { from, to, granularity, txs, imports } = stockSummaryState;
  // Free-text search — narrows the items down to one (or a few) so the user
  // can pull up and print just a single size/gsm/brand's record. Matched
  // against ALL of an item's fields joined into one string, word-by-word
  // (every typed word must appear somewhere), not "the whole search string
  // must appear in one single field" — that older check meant something
  // like "22x28 230" (size + gsm, spanning two different fields) could never
  // match anything even though the item genuinely exists, since neither the
  // size field alone nor the gsm field alone contains that whole phrase.
  const summarySearch = String(stockSummaryState.search || '').trim();
  const items = summarySearch
    ? stockSummaryState.items.filter(i => {
        return searchMatch([i.paper_type, i.size, i.gsm, i.brand, i.supplier].filter(Boolean).join(' '), summarySearch);
      })
    : stockSummaryState.items;
  const buckets = buildSummaryBuckets(from, to, granularity);
  const fromD = new Date(from + 'T00:00:00');
  // Track which imports got attributed to an inventory row, so we can flag
  // any orphans (e.g. an import booked with blank/mismatched size/gsm/brand
  // that doesn't link to any item). Surfaced under the table as a warning.
  const claimedImportIds = new Set();
  // txs now comes from raw=1 (true ledger). BALANCE must reflect every
  // change (incl. corrections + reversals). The in/out COLUMNS should show
  // real material movement only, so we skip correction/edit rows and both
  // sides of a reversal pair when summing in/out — but still let them move
  // the running balance. reversedIds = originals that a reversal row undid.
  const reversedIds = new Set();
  txs.forEach(t => { if (t.reverses_tx_id) reversedIds.add(t.reverses_tx_id); });
  // The server marks it (is_return): a job's paper sent back, Returned, and an Adjustment typed since the switch-over -
  // older adjustments stay in IN, as in the Stock In report.
  const isReturnTx = (t) => t.is_return !== undefined ? !!t.is_return : (t.reason === 'job-return' || t.reason === 'offcut-in' || (t.change > 0 && t.reason === 'return'));
  const isMovementTx = (t) => {
    if (t.reason === 'correction' || t.reason === 'job-edit-revert' || t.reason === 'job-edit-apply') return false;
    if (t.reverses_tx_id) return false;      // this row IS a reversal
    if (t.pass_credit || t.pass_from_job) return false;   // offcut passed from job to job - never in the store (2026-12-14)
    if (reversedIds.has(t.id)) return false; // this row WAS reversed
    return true;
  };
  // The stock column is the balance at the END of the chosen period, not
  // always today's. When the period has already ended (e.g. 1–31 Aug viewed
  // in September) the live current_balance would include everything that
  // happened after 31 Aug, so undo every change dated after the period's
  // last day. A period that includes today has nothing after it to undo, so
  // it stays exactly the live balance, as before.
  const asOfPast = !!to && to < localDateISO();
  const dayAfterTo = new Date(to + 'T00:00:00');
  dayAfterTo.setDate(dayAfterTo.getDate() + 1);
  const rows  = items.map(it => {
    // Packet/ream size and weight are properties of the ITEM's own paper
    // type, not the (possibly empty, "All paper types") filter — matters
    // once "All" mixes packet-type and ream-type papers in one table.
    const ps = packetSize(it.paper_type);
    const itemTxs = txs.filter(t => t.item_id === it.id);
    // Opening balance (in sheets) = sum of EVERY change (movement +
    // corrections + reversals) recorded BEFORE the from date — the true
    // balance at period start. Previously this excluded corrections
    // (the endpoint filtered them out), which overstated the opening
    // when a correction had cancelled an earlier opening/adjustment.
    let openingSheets = 0;
    for (const t of itemTxs) if (new Date(t.created_at) < fromD) openingSheets += t.change;
    // Per-bucket in/out (in sheets) + running balance.
    let runningSheets = openingSheets;
    // Returns column (owner, 2026-12-11): what the Returns report lists - a job's paper sent back, and an Add Stock
    // Returned / Adjustment - so IN matches the Stock In report and Opening + IN + Returned - OUT = Bal.
    const periods = buckets.map(b => {
      let inSh = 0, retSh = 0, outSh = 0, balDelta = 0;
      for (const t of itemTxs) {
        const d = new Date(t.created_at);
        if (d >= b.start && d < b.end) {
          balDelta += t.change;              // balance reflects everything
          if (isMovementTx(t)) {             // in/out columns are movement-only
            if (t.change > 0) { if (isReturnTx(t)) retSh += t.change; else inSh += t.change; } else outSh += -t.change;
          }
        }
      }
      runningSheets += balDelta;
      return { in: inSh, ret: retSh, out: outSh, balance: runningSheets };
    });
    // Total Consumption — sum of OUT across buckets.
    const totalOutSheets = periods.reduce((a, p) => a + p.out, 0);
    let laterSheets = 0;
    if (asOfPast) for (const t of itemTxs) if (new Date(t.created_at) >= dayAfterTo) laterSheets += t.change;
    const stockNowSheets = (it.current_balance || 0) - laterSheets;
    const wPerPack = packWeightKg(it.paper_type, it.size, it.gsm);
    // Pending imports for this item. Prefer the inventory_item_id the
    // server stored at import time (most reliable), and fall back to a
    // normalized paper_type + size + gsm + brand match for legacy or
    // unlinked rows. Normalization handles whitespace and case mismatches
    // that previously caused imports to silently drop out of the column.
    const norm = (s) => String(s || '').trim().toLowerCase();
    const matchedImports = (imports || []).filter(im => {
      if (im.inventory_item_id != null) return im.inventory_item_id === it.id;
      // Fallback — require paper_type to match so a 25x30/300 import for
      // Bleach Board doesn't accidentally count under Art Card.
      return norm(im.paper_type) === norm(it.paper_type)
          && norm(im.size)  === norm(it.size)
          && norm(im.gsm)   === norm(it.gsm)
          && norm(im.brand) === norm(it.brand);
    });
    matchedImports.forEach(im => claimedImportIds.add(im.id));
    const pendingPkts = matchedImports.reduce((a, im) => a + parseFloat(im.packets || 0), 0);
    const stockNowPkts     = stockNowSheets / ps;
    // After Import = what we'll have once all pending imports arrive.
    // Simple sum: current on-hand + pending.
    const afterImportPkts  = stockNowPkts + pendingPkts;
    // Required Next = balance after consumption.
    //   positive  → still need to order this much MORE to cover Total Out
    //               (rendered red as a shortfall)
    //   negative  → surplus; After Import covers Total Out with extra stock
    //               left over (rendered green as +N)
    //   zero      → exactly covered
    // Sign convention: requiredNextPkts > 0 means short, < 0 means surplus.
    // Formula stays the same — we just drop the Math.max() floor so the
    // sign is preserved for display.
    const requiredNextPkts = (totalOutSheets / ps) - afterImportPkts;
    // Gap between the running balance (built from real IN/OUT only) and
    // Stock Now (the actual current_balance). When non-zero it usually means
    // a balance correction was applied — corrections are excluded from the
    // IN/OUT/Bal math by design so material flow stays clean, but the gap
    // is real. We surface it as a small red dot next to Stock Now so the
    // user knows that number reflects a correction (or post-period activity).
    const lastBucketBalSheets = periods.length ? periods[periods.length - 1].balance : openingSheets;
    // Past-date view: the "correction happened today" dot is about the live
    // balance, so it has no meaning next to a historical figure.
    const balDiffPkts = asOfPast ? 0 : (stockNowSheets - lastBucketBalSheets) / ps;
    return {
      item: it,
      unit: packetUnitLabel(it.paper_type),
      openingPkts: openingSheets / ps,
      periods: periods.map(p => ({ in: p.in / ps, ret: p.ret / ps, out: p.out / ps, balance: p.balance / ps })),
      totalOutPkts:   totalOutSheets / ps,
      stockNowPkts,
      balDiffPkts,
      // Recent-correction flag: only show the red dot for items where the
      // adjustment happened within the last 24h. Beyond that the dot stops
      // being noisy reminder and stale rows revert to clean.
      hasRecentCorr: asOfPast ? false : hasRecentCorrection(it),
      weightKg:       wPerPack === null ? null : stockNowPkts * wPerPack,
      pendingImportPkts: pendingPkts,
      importIds: matchedImports.map(im => im.id),   // the yellow pill's click targets
      afterImportPkts,
      // Import weight = kg-per-pack × the After Import packet count, so the
      // Import (kg) column reflects the same total the After Import column shows.
      importKg:       wPerPack === null ? null : afterImportPkts * wPerPack,
      requiredNextPkts,
      requiredKg:     wPerPack === null ? null : requiredNextPkts * wPerPack,
    };
  });
  // Group brand-agnostic: multiple inventory items that share the same
  // paper_type + size + gsm (e.g. one row per brand: Century / Ningbo / etc.)
  // collapse into a single summary row whose numbers are the sum across
  // brands. is_offcut is kept separate — an offcut and a fresh sheet at the
  // same dimensions are still two different rows.
  const groupedRows = aggregateSummaryRowsByGsmSize(rows);
  // Sort: Paper Type (only matters in "All paper types" view — a no-op
  // otherwise, since every row already shares one type), then GSM ascending
  // (numeric), then size — width then height, numeric-aware so "9x12" comes
  // before "10x15" rather than after.
  groupedRows.sort((a, b) => {
    const at = String(a.item.paper_type||''), bt = String(b.item.paper_type||'');
    if (at !== bt) return at.localeCompare(bt);
    const ag = parseFloat(a.item.gsm) || 0, bg = parseFloat(b.item.gsm) || 0;
    if (ag !== bg) return ag - bg;
    const ad = parseSizeInches(a.item.size) || { w: 0, h: 0 };
    const bd = parseSizeInches(b.item.size) || { w: 0, h: 0 };
    if (ad.w !== bd.w) return ad.w - bd.w;
    if (ad.h !== bd.h) return ad.h - bd.h;
    return String(a.item.size||'').localeCompare(String(b.item.size||''));
  });
  // Imports that didn't get attributed to any item — usually because the
  // user left size/gsm/brand blank or typed them slightly differently from
  // what's on the inventory item. We list these under the table so the user
  // can edit the import (or add the matching inventory item).
  const orphanImports = (imports || []).filter(im => !claimedImportIds.has(im.id));
  return { rows: groupedRows, buckets, orphanImports, asOfPast };
}

// Header for the stock column: "Stock Now" while the period includes today,
// "Stock on 31/08/2026" once the period has ended, so nobody mistakes a
// month-end balance for today's.
function summaryStockLabel(asOfPast) {
  return asOfPast ? `Stock on ${fmtDMY(stockSummaryState.to)}` : 'Stock Now';
}
// Pending imports are only known as "still pending today", not as of a past
// date — say so whenever the balance is historical.
function summaryAsOfNote(asOfPast) {
  if (!asOfPast) return '';
  return stockSummaryState.offcutOnly
    ? `Stock is as of ${fmtDMY(stockSummaryState.to)}`
    : `Stock is as of ${fmtDMY(stockSummaryState.to)} · Pending Import shows orders still pending today`;
}

// Collapse per-item rows into one row per (paper_type, gsm, size, is_offcut)
// group. All numeric columns are summed; brands are joined with " / " for
// the display. The Weight / Import (kg) / Required (kg) columns are
// recomputed from the aggregated packet counts (same formula as the
// per-item rows) since items in a group share paper_type+size+gsm and
// therefore share weight-per-pack. paper_type is part of the key (not just
// carried along) so that, in "All paper types" view, two unrelated items
// that happen to share a gsm+size (e.g. bleach board 230gsm 22x28 and some
// other type at the same dimensions) never get summed into one misleading
// row — they only ever merge when they're actually the same paper.
function aggregateSummaryRowsByGsmSize(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.item.paper_type || ''}|${r.item.gsm || ''}|${r.item.size || ''}|${r.item.is_offcut ? '1' : '0'}`;
    if (!groups.has(key)) {
      groups.set(key, {
        item: {
          gsm: r.item.gsm,
          size: r.item.size,
          paper_type: r.item.paper_type,
          is_offcut: r.item.is_offcut,
          cut_from_size: r.item.cut_from_size,
          brand: '',          // filled at the end from the brands set
        },
        unit: r.unit,
        _brands: [],
        openingPkts: 0,
        totalOutPkts: 0,
        stockNowPkts: 0,
        balDiffPkts: 0,
        hasRecentCorr: false,
        corrItemId: null,
        pendingImportPkts: 0,
        importIds: [],
        afterImportPkts: 0,
        requiredNextPkts: 0,
        // Periods: zero-init with the same shape as the input rows so we can
        // accumulate element-wise below.
        periods: r.periods.map(() => ({ in: 0, out: 0, balance: 0 })),
      });
    }
    const g = groups.get(key);
    g.openingPkts        += r.openingPkts;
    g.totalOutPkts       += r.totalOutPkts;
    g.stockNowPkts       += r.stockNowPkts;
    g.balDiffPkts        += r.balDiffPkts;
    // OR across brand variants — if any brand of this paper+gsm+size had
    // a recent correction, the merged row gets the dot.
    g.hasRecentCorr      = g.hasRecentCorr || r.hasRecentCorr;
    // The dot's click needs one concrete item: the (first) member that had
    // the correction. Its History modal covers the whole brand group anyway.
    if (r.hasRecentCorr && !g.corrItemId) g.corrItemId = r.item.id;
    g.pendingImportPkts  += r.pendingImportPkts;
    g.importIds          = g.importIds.concat(r.importIds || []);
    g.afterImportPkts    += r.afterImportPkts;
    g.requiredNextPkts   += r.requiredNextPkts;
    // Periods sum element-wise. Running balance per bucket is additive
    // because each item's balance is already opening + cumulative in/out.
    r.periods.forEach((p, i) => {
      g.periods[i].in      += p.in;
      g.periods[i].ret     = (g.periods[i].ret || 0) + (p.ret || 0);
      g.periods[i].out     += p.out;
      g.periods[i].balance += p.balance;
    });
    if (r.item.brand && !g._brands.includes(r.item.brand)) g._brands.push(r.item.brand);
  }
  // Finalize: brand string + kg fields recomputed from packet totals.
  const out = [];
  for (const g of groups.values()) {
    g.item.brand = g._brands.join(' / ');
    delete g._brands;
    const wPerPack = packWeightKg(g.item.paper_type, g.item.size, g.item.gsm);
    g.weightKg   = wPerPack === null ? null : g.stockNowPkts     * wPerPack;
    g.importKg   = wPerPack === null ? null : g.afterImportPkts  * wPerPack;
    g.requiredKg = wPerPack === null ? null : g.requiredNextPkts * wPerPack;
    out.push(g);
  }
  return out;
}

// Format a packet count: integer when whole, 2dp otherwise. Empty string for 0
// so the table doesn't get noisy with zeros everywhere.
function fmtPkts(n, opts = {}) {
  if (!n) return opts.keepZero ? '0' : '';
  const r = Number.isInteger(n) ? n : +n.toFixed(2);
  return r.toLocaleString();
}
function fmtKg(n) {
  if (n === null || n === undefined) return '—';
  if (!n) return '0';
  return (+n.toFixed(2)).toLocaleString();
}

// True when this inventory item had a balance correction in the last 24h.
// Drives the small red dot on the inventory card's History button AND
// gates the Stock Summary correction dot — so the indicator is a fresh
// "heads up, someone just adjusted this" signal that fades after a day,
// not a permanent stain on the row.
function hasRecentCorrection(it) {
  if (!it || !it.latest_correction_at) return false;
  // Calendar-day: dot shows only if the correction happened today.
  const t = new Date(it.latest_correction_at);
  const n = new Date();
  return t.getFullYear() === n.getFullYear() &&
         t.getMonth()    === n.getMonth() &&
         t.getDate()     === n.getDate();
}

// Small red dot. Used in two places:
//   1. Stock Summary's Stock Now cell — when balDiffPkts != 0 AND any
//      brand variant grouped into the row had a correction in the last 24h.
//   2. Inventory card's History button — when this item had a correction
//      in the last 24h.
// Visible to everyone (admin, ceo, stock, user) — it's purely informational.
function correctionDot(diffPkts, tipOverride, itemId) {
  let tip;
  if (tipOverride) {
    tip = tipOverride;
  } else {
    if (!diffPkts || Math.abs(diffPkts) < 0.01) return '';
    const sign = diffPkts > 0 ? '+' : '−';
    const abs  = Math.abs(diffPkts);
    const num  = Number.isInteger(abs) ? abs : +abs.toFixed(2);
    tip = `Reflects a balance correction: ${sign}${num.toLocaleString()} vs the running balance (corrections are excluded from IN/OUT by design).`;
  }
  // With an itemId it is a click that opens the item's History landed on
  // the correction entry — drawn as a small red ARROW so it reads as
  // "takes you somewhere", while the plain informational variant stays
  // the old little dot.
  if (itemId) {
    tip += ' Click to see the edit in History.';
    return `<span title="${esc(tip)}" onclick="event.stopPropagation(); openInvHistoryAtCorrection(${itemId})" style="color:#dc2626;font-weight:900;font-size:26px;line-height:1;margin-left:6px;vertical-align:middle;cursor:pointer;">&#9656;</span>`;
  }
  return `<span title="${esc(tip)}" style="display:inline-block;width:8px;height:8px;background:#dc2626;border-radius:50%;margin-left:6px;vertical-align:middle;cursor:help;"></span>`;
}

// Signed variants for the Required Next / Required (kg) columns where a
// surplus needs to be visible (not floored at 0). Positive = shortfall
// (rendered red by the caller), negative = surplus (rendered green by
// the caller). The "+" is added for surplus values so the sign reads
// unambiguously e.g. "+12 surplus" vs "8 short".
function fmtSignedPkts(n) {
  if (!n) return '0';
  const r = Number.isInteger(n) ? n : +n.toFixed(2);
  if (r < 0) return `+${Math.abs(r).toLocaleString()}`;
  return r.toLocaleString();
}
function fmtSignedKg(n) {
  if (n === null || n === undefined) return '—';
  if (!n) return '0';
  const r = +n.toFixed(2);
  if (r < 0) return `+${Math.abs(r).toLocaleString()}`;
  return r.toLocaleString();
}

function renderStockSummary() {
  const { paperType } = stockSummaryState;
  const isAll = !paperType;
  const { rows, buckets, orphanImports, asOfPast } = computeSummaryRows();
  const el = document.getElementById('ss-content');
  if (!el) return;
  stockSummaryState._rows = rows;         // what a cell click resolves against
  stockSummaryState._buckets = buckets;
  if (!rows.length) {
    const scope = isAll ? 'items' : `"${esc(paperType)}" items`;
    el.innerHTML = stockSummaryState.search
      ? `<div class="empty">No ${scope} match "${esc(stockSummaryState.search)}".</div>`
      : `<div class="empty">No inventory ${isAll ? 'items' : `items of type "${esc(paperType)}"`}.</div>`;
    return;
  }
  // Header — two rows so each period column has IN / OUT / Balance under one period label.
  const periodHeaders = buckets.map(b =>
    `<th colspan="4" style="text-align:center;background:var(--bg2);">${esc(b.label)}</th>`).join('');
  const periodSubHeaders = buckets.map(() =>
    `<th>IN</th><th title="Returned - a job's paper sent back, and Add Stock Returned / Adjustment (the Returns report)">RET</th><th>OUT</th><th>Bal</th>`).join('');
  const canRet = hasPerm('rpt_returns', 'view');
  // Paper Type / Unit columns only appear in "All paper types" view — in the
  // normal single-type view they'd just repeat the same value on every row
  // (the summary line above the table already says which type this is).
  const typeCell = (r) => isAll ? `<td>${esc(r.item.paper_type || '—')}</td>` : '';
  const unitCell = (r) => isAll ? `<td>${esc(r.unit)}</td>` : '';
  const typeTh = isAll ? '<th rowspan="2">Paper Type</th>' : '';
  const unitTh = isAll ? '<th rowspan="2">Unit</th>' : '';
  // Each figure clicks through to the report it came from (see ssJumpMovement /
  // ssJumpBalance) - only for users who may open that report.
  const canIn  = hasPerm('rpt_stock_in', 'view');
  const canOut = hasPerm('rpt_stock_out', 'view');
  const canBal = hasPerm('rpt_current_balance', 'view');
  const canImp = hasPerm('imports_tab_access', 'view');
  const jumpTd = (allowed, call, tip) => allowed ? ` onclick="${call}" title="${tip}" ` : ' ';
  const tbody = rows.map((r, ri) => {
    const periodCells = r.periods.map((p, bi) =>
      `<td${jumpTd(canIn, `ssJumpMovement('in', ${ri}, ${bi})`, 'Open this period&#39;s stock-in in the Stock In report')}style="text-align:right;color:#166534;font-weight:600;${canIn ? 'cursor:pointer;' : ''}">${fmtPkts(p.in)}</td>
       <td${jumpTd(canRet, `ssOpenReturns(${bi})`, 'Open the Returns report for this period')}style="text-align:right;color:#374151;font-weight:600;${canRet ? 'cursor:pointer;' : ''}">${fmtPkts(p.ret || 0)}</td>
       <td${jumpTd(canOut, `ssJumpMovement('out', ${ri}, ${bi})`, 'Open this period&#39;s issuance in the Stock Out report')}style="text-align:right;color:#A32D2D;font-weight:600;${canOut ? 'cursor:pointer;' : ''}">${fmtPkts(p.out)}</td>
       <td${jumpTd(canBal, `ssJumpBalance(${ri}, ${bi})`, 'Open the Current Balance Summary as at this period&#39;s end')}style="text-align:right;font-weight:600;${canBal ? 'cursor:pointer;' : ''}">${fmtPkts(p.balance, {keepZero:true})}</td>`).join('');
    return `<tr class="row-hover-red">
      ${typeCell(r)}
      <td>${esc(r.item.gsm || '—')}</td>
      <td>${esc(r.item.size || '—')}</td>
      <td class="brand-upper">${esc(r.item.brand || '—')}</td>
      ${unitCell(r)}
      <td style="text-align:right;">${fmtPkts(r.openingPkts, {keepZero:true})}</td>
      ${periodCells}
      <td${jumpTd(canOut, `ssJumpMovement('out', ${ri}, -1)`, 'Open the whole window&#39;s issuance in the Stock Out report')}style="text-align:right;font-weight:600;color:#A32D2D;${canOut ? 'cursor:pointer;' : ''}">${fmtPkts(r.totalOutPkts)}</td>
      <td${jumpTd(canBal, `ssJumpBalance(${ri}, -1)`, 'Open the Current Balance Summary for this window')}style="text-align:right;font-weight:600;${canBal ? 'cursor:pointer;' : ''}">${fmtPkts(r.stockNowPkts, {keepZero:true})}${r.hasRecentCorr ? correctionDot(r.balDiffPkts, null, r.corrItemId) : ''}</td>
      <td style="text-align:right;">${fmtKg(r.weightKg)}</td>
      <td style="text-align:right;">${r.pendingImportPkts ? `<span${canImp && (r.importIds || []).length ? ` onclick="event.stopPropagation(); ssOpenImports(${ri})" title="Click to open this order on the Imports page"` : ''} style="display:inline-block;background:#fee2e2;border:1px solid #fca5a5;color:#991b1b;font-weight:700;padding:2px 8px;border-radius:10px;${canImp && (r.importIds || []).length ? 'cursor:pointer;' : ''}">${fmtPkts(r.pendingImportPkts)}</span>` : ''}</td>
      <td style="text-align:right;font-weight:600;">${fmtPkts(r.afterImportPkts, {keepZero:true})}</td>
      <td style="text-align:right;">${fmtKg(r.importKg)}</td>
      <td style="text-align:right;font-weight:600;color:${r.requiredNextPkts>0?'#A32D2D':r.requiredNextPkts<0?'#166534':'inherit'};">${fmtSignedPkts(r.requiredNextPkts)}</td>
      <td style="text-align:right;color:${r.requiredNextPkts>0?'#A32D2D':r.requiredNextPkts<0?'#166534':'inherit'};">${fmtSignedKg(r.requiredKg)}</td>
    </tr>`;
  }).join('');
  const scopeLabel = (isAll ? 'All paper types' : esc(paperType)) + (stockSummaryState.offcutOnly ? ' · Offcut items only' : '');
  const unitLabel = isAll ? 'units vary by row' : `units: ${esc(packetUnitLabel(paperType).toLowerCase())}`;
  // Safeguard (owner, 2026-10-29): each paper's balance must equal the sum of
  // ALL its movements (archived ones too - the Summary counts them). A paper
  // that doesn't add up is listed in red, so a gap like the July / August
  // deletes (record erased, balance kept) can never sit there unnoticed.
  const ledgerSum = new Map();
  for (const t of stockSummaryState.txs || []) ledgerSum.set(t.item_id, (ledgerSum.get(t.item_id) || 0) + (Number(t.change) || 0));
  const mismatches = (stockSummaryState.items || []).filter(it => !it.deleted_at)
    .map(it => ({ it, bal: Number(it.current_balance) || 0, sum: ledgerSum.get(it.id) || 0 }))
    .filter(m => Math.abs(m.bal - m.sum) > 0.5);
  const mismatchHtml = mismatches.length ? `
    <div style="margin:0 0 12px;padding:10px 12px;background:#fef2f2;border:1px solid #dc2626;border-radius:6px;font-size:12px;">
      <div style="font-weight:700;color:#991b1b;margin-bottom:4px;">&#9888; ${mismatches.length} paper${mismatches.length === 1 ? ' does' : 's do'} not add up - the balance and the stock movements disagree</div>
      <div style="color:#7f1d1d;margin-bottom:8px;">This report adds up the movements; History starts from the balance. Until this is sorted out, the two will show different numbers for these papers.</div>
      <table style="width:100%;font-size:12px;border-collapse:collapse;">
        <tr style="background:var(--bg2);"><th style="text-align:left;padding:4px 8px;">Paper</th><th style="text-align:left;padding:4px 8px;">Size / GSM</th><th style="text-align:left;padding:4px 8px;">Brand</th><th style="text-align:right;padding:4px 8px;">Balance</th><th style="text-align:right;padding:4px 8px;">Movements add up to</th><th style="text-align:right;padding:4px 8px;">Difference</th></tr>
        ${mismatches.map(m => { const ps = packetSize(m.it.paper_type); return `<tr>
          <td style="padding:4px 8px;">${esc(m.it.paper_type || '—')}${m.it.is_offcut ? ' (offcut)' : ''}</td>
          <td style="padding:4px 8px;">${esc(m.it.size || '—')} / ${esc(m.it.gsm || '—')}</td>
          <td style="padding:4px 8px;">${esc(m.it.brand || '—')}</td>
          <td style="padding:4px 8px;text-align:right;">${fmtPkts(m.bal / ps, { keepZero: true })}</td>
          <td style="padding:4px 8px;text-align:right;">${fmtPkts(m.sum / ps, { keepZero: true })}</td>
          <td style="padding:4px 8px;text-align:right;font-weight:700;color:#991b1b;">${m.bal - m.sum > 0 ? '+' : ''}${fmtPkts((m.bal - m.sum) / ps)}</td>
        </tr>`; }).join('')}
      </table>
    </div>` : `
    <div style="margin:0 0 12px;padding:8px 12px;background:#f0fdf4;border:1px solid #16a34a;border-radius:6px;font-size:12px;color:#166534;font-weight:600;">&#10003; Stock check: 0 papers off - every paper's balance matches its stock movements</div>`;   // always shown (owner, 2026-10-29)
  el.innerHTML = mismatchHtml + `
    <div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${scopeLabel} · ${esc(fmtDMY(stockSummaryState.from))} to ${esc(fmtDMY(stockSummaryState.to))} · ${rows.length} item${rows.length===1?'':'s'} · ${unitLabel}${asOfPast ? ' · <b>' + esc(summaryAsOfNote(asOfPast)) + '</b>' : ''}</div>
    <div class="report-scroll-wrap">
    <table class="ledger-table" style="font-size:12px;min-width:max-content;">
      <thead>
        <tr>
          ${typeTh}
          <th rowspan="2">GSM</th>
          <th rowspan="2">Size (in)</th>
          <th rowspan="2">Brand(s)</th>
          ${unitTh}
          <th rowspan="2">Opening</th>
          ${periodHeaders}
          <th rowspan="2">Total Out</th>
          <th rowspan="2">${esc(summaryStockLabel(asOfPast))}</th>
          <th rowspan="2">Weight (kg)</th>
          <th rowspan="2">Pending Import</th>
          <th rowspan="2">After Import</th>
          <th rowspan="2">Import (kg)</th>
          <th rowspan="2">Status</th>
          <th rowspan="2">Status (kg)</th>
        </tr>
        <tr>${periodSubHeaders}</tr>
      </thead>
      <tbody>${tbody}</tbody>
    </table>
    </div>
    ${orphanImports && orphanImports.length ? `
      <div style="margin-top:14px;padding:10px 12px;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;font-size:12px;">
        <div style="font-weight:600;color:#92400e;margin-bottom:6px;">&#9888; ${orphanImports.length} pending import${orphanImports.length===1?'':'s'} not attributed to any inventory row</div>
        <div style="color:#78350f;margin-bottom:8px;">These imports don't match any item above (usually because Size, GSM, or Brand was left blank or typed slightly differently from the inventory item). Edit the import or add a matching inventory item.</div>
        <table style="width:100%;font-size:12px;border-collapse:collapse;">
          <tr style="background:var(--bg2);"><th style="text-align:left;padding:4px 8px;">Paper</th><th style="text-align:left;padding:4px 8px;">Size</th><th style="text-align:left;padding:4px 8px;">GSM</th><th style="text-align:left;padding:4px 8px;">Brand</th><th style="text-align:right;padding:4px 8px;">Quantity</th><th style="text-align:left;padding:4px 8px;">Supplier</th><th style="padding:4px 8px;"></th></tr>
          ${orphanImports.map(im => `<tr>
            <td style="padding:4px 8px;">${esc(im.paper_type||'—')}</td>
            <td style="padding:4px 8px;">${esc(im.size||'(blank)')}</td>
            <td style="padding:4px 8px;">${esc(im.gsm||'(blank)')}</td>
            <td style="padding:4px 8px;">${esc(im.brand||'(blank)')}</td>
            <td style="padding:4px 8px;text-align:right;">${fmtPkts(parseFloat(im.packets||0))}</td>
            <td style="padding:4px 8px;">${esc(im.supplier||'—')}</td>
            <td style="padding:4px 8px;"><button class="btn btn-sm" onclick="openImportsPage()">Open Imports</button></td>
          </tr>`).join('')}
        </table>
      </div>
    ` : ''}`;
}

// Print version — landscape A4, same numbers but with company header.
// A Stock Summary RET figure: the Returns report for that period.
function ssOpenReturns(bi) {
  const b = (stockSummaryState._buckets || [])[bi];
  const st = stockMovementStates.ret;
  if (b) { st.period = 'custom'; st.from = localDateISO(b.start); st.to = localDateISO(new Date(b.end.getTime() - 1)); }
  setReportsTab('stock-ret');
}
function printStockSummary() {
  const { paperType, from, to, granularity } = stockSummaryState;
  const isAll = !paperType;
  const { rows, buckets, asOfPast } = computeSummaryRows();
  const periodHeaders = buckets.map(b =>
    `<th colspan="4" style="border:1px solid #000;padding:1px 3px;text-align:center;background:#f7f1ea;">${esc(b.label)}</th>`).join('');
  const periodSubHeaders = buckets.map(() =>
    `<th style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">IN</th>
     <th style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">RET</th>
     <th style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">OUT</th>
     <th style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Bal</th>`).join('');
  const tdL = 'style="border:1px solid #000;padding:1px 3px;"';
  const tdR = 'style="border:1px solid #000;padding:1px 3px;text-align:right;"';
  const typeTd = (r) => isAll ? `<td ${tdL}>${esc(r.item.paper_type || '—')}</td>` : '';
  const unitTd = (r) => isAll ? `<td ${tdL}>${esc(r.unit)}</td>` : '';
  const typeTh = isAll ? '<th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Paper Type</th>' : '';
  const unitTh = isAll ? '<th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Unit</th>' : '';
  const body = rows.map(r => {
    const periodCells = r.periods.map(p =>
      `<td style="border:1px solid #000;padding:1px 3px;text-align:right;color:#166534;"><b>${fmtPkts(p.in)}</b></td><td ${tdR}>${fmtPkts(p.ret || 0)}</td><td style="border:1px solid #000;padding:1px 3px;text-align:right;color:#A32D2D;"><b>${fmtPkts(p.out)}</b></td><td ${tdR}>${fmtPkts(p.balance, {keepZero:true})}</td>`).join('');
    return `<tr>
      ${typeTd(r)}
      <td ${tdL}>${esc(r.item.gsm || '—')}</td>
      <td ${tdL}>${esc(r.item.size || '—')}</td>
      <td style="border:1px solid #000;padding:1px 3px;text-transform:uppercase;letter-spacing:0.03em;">${esc(r.item.brand || '—')}</td>
      ${unitTd(r)}
      <td ${tdR}>${fmtPkts(r.openingPkts, {keepZero:true})}</td>
      ${periodCells}
      <td style="border:1px solid #000;padding:1px 3px;text-align:right;color:#A32D2D;"><b>${fmtPkts(r.totalOutPkts)}</b></td>
      <td ${tdR}><b>${fmtPkts(r.stockNowPkts, {keepZero:true})}</b></td>
      <td ${tdR}>${fmtKg(r.weightKg)}</td>
      <td style="border:1px solid #000;padding:1px 3px;text-align:right;">${r.pendingImportPkts ? `<span style="display:inline-block;background:#fee2e2;border:1px solid #fca5a5;color:#991b1b;font-weight:bold;padding:1px 7px;border-radius:8px;">${fmtPkts(r.pendingImportPkts)}</span>` : ''}</td>
      <td ${tdR}><b>${fmtPkts(r.afterImportPkts, {keepZero:true})}</b></td>
      <td ${tdR}>${fmtKg(r.importKg)}</td>
      <td style="border:1px solid #000;padding:1px 3px;text-align:right;color:${r.requiredNextPkts>0?'#A32D2D':r.requiredNextPkts<0?'#166534':'inherit'};"><b>${fmtSignedPkts(r.requiredNextPkts)}</b></td>
      <td style="border:1px solid #000;padding:1px 3px;text-align:right;color:${r.requiredNextPkts>0?'#A32D2D':r.requiredNextPkts<0?'#166534':'inherit'};">${fmtSignedKg(r.requiredKg)}</td>
    </tr>`;
  }).join('');
  const heading = reportPrintHeading({
    title: 'STOCK SUMMARY REPORT',
    formCode: 'STR/QR/008/C',
    scope: (isAll ? 'All Paper Types' : paperType) + (stockSummaryState.offcutOnly ? ' · Offcut items only' : ''),
    dateText: `Date: ${fmtDMY(from)} to ${fmtDMY(to)}`,
    note: asOfPast ? summaryAsOfNote(asOfPast) : '',
  });
  const html = `
    <style>@media print { .ss-print-num { display:inline-block; transform:scaleY(1.45); transform-origin:center center; white-space:nowrap; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } #print-area { width:auto !important; max-width:none !important; padding:0 !important; margin:0 !important; box-sizing:border-box; } #print-area > div { width:100%; } #print-area tbody td { white-space:nowrap; } }</style>
    <div style="font-family:Arial,sans-serif;color:#000;">
      ${rows.length ? `
      <table style="width:100%;font-size:8pt;line-height:1.15;border:1px solid #000;border-collapse:collapse;">
        <caption style="caption-side:top;text-align:left;padding:0;">${heading}</caption>
        <thead style="display:table-header-group;"><tr>
          ${typeTh}
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">GSM</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Size<br>(in)</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Brand(s)</th>
          ${unitTh}
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Opening</th>
          ${periodHeaders}
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Total<br>Out</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">${asOfPast ? `Stock on<br>${esc(fmtDMY(stockSummaryState.to))}` : 'Stock<br>Now'}</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Weight<br>(kg)</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Pending<br>Import</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">After<br>Import</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Import<br>(kg)</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Status</th>
          <th rowspan="2" style="border:1px solid #000;padding:1px 3px;background:#f7f1ea;">Status<br>(kg)</th>
        </tr>
        <tr>${periodSubHeaders}</tr></thead>
        <tbody>${body}</tbody>
      </table>` : `${heading}<div style="font-size:11pt;text-align:center;padding:30px;border:1px dashed #000;">No items match this filter.</div>`}
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  // Scale the numbers visually without changing the table's measured cell
  // widths or row heights. Keep the pending-import badge at its own size.
  area.querySelectorAll('table tbody td').forEach(td => {
    if (td.style.textAlign !== 'right') return;
    td.style.textAlign = 'center';
    if (td.querySelector('span[style*="background:#fef3c7"]')) return;
    const number = document.createElement('span');
    number.className = 'ss-print-num';
    while (td.firstChild) number.appendChild(td.firstChild);
    td.appendChild(number);
  });
  reportPrintFit(area, 297 - 2 * REPORT_PRINT_MARGIN_MM);
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  // A page rule inside #print-area can be ignored by Chrome. Add it to
  // <head> for this print only, after the app's global portrait rule.
  const pageStyle = document.createElement('style');
  pageStyle.textContent = `@media print { @page { size: A4 landscape; margin: ${REPORT_PRINT_MARGIN_MM}mm; } }`;
  document.head.appendChild(pageStyle);
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    pageStyle.remove();
    area.innerHTML = '';
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    // Fallback for browsers that do not fire afterprint after canceling.
    setTimeout(() => { if (pageStyle.isConnected) cleanup(); }, 30000);
  });
}

// Export Stock Summary to .xlsx. Same grouped rows the on-screen table uses
// (brand-agnostic — multiple brands collapse into one row). One sheet, one
// row per (gsm, size, is_offcut) group, plus per-period IN/OUT/Bal columns.
async function exportStockSummary() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const { paperType, from, to, granularity } = stockSummaryState;
  const isAll = !paperType;
  const { rows, buckets, asOfPast } = computeSummaryRows();
  if (!rows.length) { notify('Nothing to export — no items in this view.'); return; }
  // Single-type view keeps the unit baked into each header label (e.g.
  // "Opening (Packets)") same as always; "All paper types" mixes packet-
  // and ream-based papers, so units move to their own per-row column
  // instead and the headers drop the now-ambiguous suffix.
  const unit = isAll ? '' : packetUnitLabel(paperType);
  const qty = (label) => isAll ? label : `${label} (${unit})`;
  const header = [...(isAll ? ['Paper Type'] : []), 'GSM', 'Size', 'Brand(s)', ...(isAll ? ['Unit'] : []), qty('Opening')];
  for (const b of buckets) {
    header.push(`${b.label} IN`, `${b.label} Returned`, `${b.label} OUT`, `${b.label} Bal`);
  }
  header.push(qty('Total Out'), qty(summaryStockLabel(asOfPast)), 'Weight (kg)',
              qty('Pending Import'), qty('After Import'), 'Import (kg)',
              qty('Status'), 'Status (kg)');
  const scope = (isAll ? 'All Paper Types' : paperType) + (stockSummaryState.offcutOnly ? ' · Offcut items only' : '');
  const aoa = reportExcelAoa(header);
  const round2 = (n) => n === null || n === undefined ? '' : +n.toFixed(2);
  for (const r of rows) {
    const row = [...(isAll ? [r.item.paper_type || ''] : []), r.item.gsm || '', r.item.size || '', r.item.brand || '', ...(isAll ? [r.unit] : []), round2(r.openingPkts)];
    for (const p of r.periods) row.push(round2(p.in), round2(p.ret || 0), round2(p.out), round2(p.balance));
    row.push(round2(r.totalOutPkts), round2(r.stockNowPkts), round2(r.weightKg),
             round2(r.pendingImportPkts), round2(r.afterImportPkts), round2(r.importKg),
             round2(r.requiredNextPkts), round2(r.requiredKg));
    aoa.push(row);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, {
    title: 'STOCK SUMMARY REPORT', formCode: 'STR/QR/008/C', scope,
    dateText: `Date: ${fmtDMY(from)} to ${fmtDMY(to)}`,
  });
  const pendingCol=header.findIndex(h=>h.startsWith('Pending Import'));
  const statusCol=header.findIndex(h=>h.startsWith('Status'));
  for (let r=REPORT_XL_HEADER_ROWS;r<aoa.length;r++) for (let c=0;c<header.length;c++) {
    const cell=ws[XLSX.utils.encode_cell({r,c})];
    if (!cell) continue;
    const n=Number(cell.v);
    const isIn=/ IN$/.test(header[c]);
    const isOut=/ OUT$/.test(header[c])||/^Total Out/.test(header[c]);
    const status=c>=statusCol&&Number.isFinite(n);
    const color=isIn||(status&&n<0)?'166534':isOut||(status&&n>0)?'A32D2D':'222222';
    cell.s={font:{name:'Arial',sz:9,bold:isIn||isOut||status,color:{rgb:color}},
      alignment:{vertical:'center',horizontal:cell.t==='n'?'right':'left'}};
    if(c===pendingCol&&n>0) cell.s.fill={patternType:'solid',fgColor:{rgb:'FEF3C7'}};
  }
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stock Summary');
  const stamp = localDateISO();
  const typeTag = (isAll ? 'all' : paperType.replace(/\s+/g, '-').toLowerCase()) + (stockSummaryState.offcutOnly ? '-offcut' : '');
  XLSX.writeFile(wb, `supreme-art-summary-${typeTag}-${stamp}.xlsx`);
  notify('Exported!');
}

