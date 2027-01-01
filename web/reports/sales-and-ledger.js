// ── Sale Report (finance feature) ─────────────────────────
// One row per delivered job with full invoicing detail — the Jobs Report's
// columns (PO/Batch/quantities/paper/machine/coatings) plus E-FBR No.,
// Rate, Sale Tax %, and Company/Destination/NTN. Deliberately independent
// of buildJobsReportRows()/jobsReportState — same per-job computations,
// but no Linked-Jobs / MIL-group row merging (each job keeps its own Rate
// and company info, which a merged row can't cleanly represent) and no
// bulk-select/created-mode toggle. Gated by rpt_sale_report, same as
// Company Settings and the Product Rate tab — this is the one report that
// shows pricing.
const saleReportState = loadPersistedFilters('sale-report', { client: '', dateRange: '', dfrom: '', dto: '', q: '', tab: 'all', sortBy: 'id', sortDir: 'desc', challanSearch: '', milOnly: false, colFilters: { sheetSize: [], paperType: [], ups: [], plates: [], coatings: [], rate: [] } });
// Column filters always start empty, whatever an older saved state holds —
// they're session-scoped by design (see srResetColFilters), so a reload is
// as much a fresh start as walking out of the report and back in.
saleReportState.colFilters = { sheetSize: [], paperType: [], ups: [], plates: [], coatings: [], rate: [], sheetL: [], sheetW: [], sheetGsm: [], packets: [], client: [], ntn: [], destination: [] };
saleReportState.colSearch = {};   // per-column text searches (Delivery Date, Invoice No., ...)
// One search box (owner, 2026-12-27). challanSearch is only the Party Ledger's jump to one invoice; an older saved PO / invoice search must not filter unseen.
saleReportState.challanSearch = ''; delete saleReportState.poSearch;
delete saleReportState.colFiltersSetAt; // from the earlier TTL approach, replaced by the reset-on-exit above
// Column filters are deliberately NOT persisted and do not survive leaving
// the report — Hamza wants a clean slate every time he walks back in, so a
// filter he set an hour ago can't silently hide rows he's looking for. The
// toolbar filters above (search, date, company…) still persist as before;
// only these per-column pickers reset. Called from exitReportsGroup() and
// from setMode() when leaving the Reports tab.
function srResetColFilters() {
  // Column filters now stay until the page is refreshed (see loadPersistedFilters).
}

// ── Active filters, visible and clearable (Sale + Jobs Report) ──
// The column-header filters live in the table's header row - so when they
// match nothing the table (and its header) disappears and there was no way
// back. Every active filter is listed as a chip with its own ×, above the
// table and in the empty state, plus a Reset that clears them all.
function reportActiveFilters(kind) {
  const isSale = kind === 'sale';
  const st = isSale ? saleReportState : jobsReportState;
  const out = [];
  const short = (vals) => vals.length > 3 ? vals.slice(0, 3).join(', ') + ' +' + (vals.length - 3) + ' more' : vals.join(', ');
  if (String(st.q || '').trim())             out.push({ key: 'q', label: 'Search: ' + st.q });
  if (String(st.challanSearch || '').trim()) out.push({ key: 'challanSearch', label: 'Invoice No.: ' + st.challanSearch });
  if (isSale ? !!st.dateRange : (st.period && st.period !== 'all')) {
    out.push({ key: 'date', label: 'Period: ' + (isSale
      ? dateRangeLabel(st.dateRange, st.dfrom, st.dto)
      : (fmtDMY(st.dfrom) || '(any)') + ' to ' + (fmtDMY(st.dto) || '(any)')) });
  }
  if (st.client)    out.push({ key: 'client', label: 'Company: ' + st.client });
  if (st.milOnly)   out.push({ key: 'milOnly', label: 'MIL Products only' });
  if (isSale && st.billOnly) out.push({ key: 'billOnly', label: 'Bill: missing details' });
  if (!isSale && st.milGroup) out.push({ key: 'milGroup', label: 'MIL product: ' + st.milGroup });
  if (st.shadeOnly) out.push({ key: 'shadeOnly', label: 'Shade Cards only' });
  const dropLabels   = isSale ? SALE_REPORT_COL_LABELS : Object.fromEntries(Object.entries(JR_COL_DROPDOWN_FIELDS).map(([k, d]) => [k, d.label]));
  const searchLabels = isSale ? SALE_COL_SEARCH_FIELDS : JR_COL_SEARCH_FIELDS;
  for (const [f, vals] of Object.entries(st.colFilters || {})) {
    if (Array.isArray(vals) && vals.length) out.push({ key: 'cf:' + f, label: (dropLabels[f] || f) + ': ' + short(vals) });
  }
  for (const [f, v] of Object.entries(st.colSearch || {})) {
    if (Array.isArray(v)) { if (v.length) out.push({ key: 'cs:' + f, label: ((searchLabels[f] || {}).label || f) + ': ' + short(v) }); }
    else if (String(v || '').trim()) out.push({ key: 'cs:' + f, label: ((searchLabels[f] || {}).label || f) + ' contains "' + v + '"' });
  }
  return out;
}
function reportFilterChipsHtml(kind) {
  const list = reportActiveFilters(kind);
  if (!list.length) return '';
  const chips = list.map(f => `<span style="display:inline-flex;align-items:center;gap:4px;background:#dcfce7;color:#166534;border:1px solid #86efac;border-radius:999px;padding:2px 4px 2px 10px;font-size:12px;font-weight:600;">${esc(f.label)}<button type="button" onclick="clearReportFilter('${kind}', '${f.key}')" title="Remove this filter" style="background:none;border:none;cursor:pointer;color:#166534;font-size:15px;line-height:1;padding:0 4px;font-weight:800;">&times;</button></span>`).join('');
  return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;">
    <span style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;font-weight:700;">Filters on:</span>
    ${chips}
    <button type="button" class="btn btn-sm" onclick="resetReportFilters('${kind}')" title="Clear every filter and search">Reset all</button>
  </div>`;
}
// The empty result: say so, show what is filtering, offer the way back.
function reportEmptyHtml(kind, msg) {
  const any = reportActiveFilters(kind).length > 0;
  return `<div class="empty">${esc(msg)}
    ${any ? `<div style="margin-top:14px;display:flex;justify-content:center;">${reportFilterChipsHtml(kind)}</div>
    <div style="margin-top:4px;"><button type="button" class="btn btn-primary btn-sm" onclick="resetReportFilters('${kind}')">Reset all filters</button></div>` : ''}
  </div>`;
}
// Clearing re-opens the report so the toolbar's boxes and dropdowns show
// the new state too.
function clearReportFilter(kind, key) {
  const isSale = kind === 'sale';
  const st = isSale ? saleReportState : jobsReportState;
  if (key.startsWith('cf:'))      { if (st.colFilters) st.colFilters[key.slice(3)] = []; }
  else if (key.startsWith('cs:')) { if (st.colSearch) delete st.colSearch[key.slice(3)]; }
  else if (key === 'date') {
    if (isSale) { st.dateRange = ''; st.dfrom = ''; st.dto = ''; }
    else        { st.period = 'all'; st.dfrom = ''; st.dto = ''; }
  }
  else if (key === 'milOnly' || key === 'shadeOnly' || key === 'billOnly') st[key] = false;
  else st[key] = '';
  if (isSale) openSaleReport(); else openJobsReport();
}
function resetReportFilters(kind) {
  const isSale = kind === 'sale';
  const st = isSale ? saleReportState : jobsReportState;
  Object.assign(st, { q: '', challanSearch: '', client: '', milOnly: false, dfrom: '', dto: '', colSearch: {} });
  if (isSale) { st.dateRange = ''; st.billOnly = false; } else { st.period = 'all'; st.shadeOnly = false; st.milGroup = ''; st.view = 'job'; }   // Jobs: back to its default, All Time
  for (const k of Object.keys(st.colFilters || {})) st.colFilters[k] = [];
  if (isSale) openSaleReport(); else openJobsReport();
}

// ── Party Ledger ─────────────────────────────────────────────────
// Each company's account, the way the accounts system prints it: invoices
// (Debit) come live from the Sale Report - every invoice no. with its amount
// incl. tax, linked jobs on one invoice as one line, plus Waste of Board
// sales - and finance types what comes in (Credit): bank receipts, cheques,
// cash, tax deducted (JV), credit notes (and debit notes, which add).
// One opening balance per company lets the ledger start where the accounts
// system already is. Running balance only - receipts are not allocated to
// particular invoices.
const partyLedgerState = { company: '', period: 'month', from: '', to: '', data: null, loading: false, companies: [] };
const PARTY_KIND_LABELS = { bank: 'Bank Receipt', cheque: 'Cheque', cash: 'Cash', jv: 'Tax deducted (JV)', credit_note: 'Credit Note', debit_note: 'Debit Note' };
const PARTY_DEBIT_KINDS = new Set(['debit_note']);
function partyKey(c) { return String(c || '').trim().toLowerCase(); }
function plMoney(n) { return (+n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
function plBalance(b) {
  const v = Math.round((+b || 0) * 100) / 100;
  return v === 0 ? '0' : plMoney(Math.abs(v)) + (v > 0 ? ' Dr' : ' Cr');
}
// Waste of Board dates are typed by hand: accept 2026-09-25 and 25/09/2026.
function partyParseDate(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}
async function loadPartyLedgerData() {
  partyLedgerState.loading = true;
  try {
    const tasks = [api('GET', '/api/party-ledger')];
    if (!__wasteBoardLoaded) { __wasteBoardLoaded = true; tasks.push(loadWasteBoardSales()); }
    const [d] = await Promise.all(tasks);
    partyLedgerState.data = d || { receipts: [], openings: [] };
  } catch (e) {
    partyLedgerState.data = { receipts: [], openings: [], error: e.message };
  }
  partyLedgerState.loading = false;
}
// Every Sale Report row, with none of the Sale Report's own filters.
function partyLedgerSaleRowsAll() {
  const saved = JSON.parse(JSON.stringify(saleReportState));
  Object.assign(saleReportState, { client: '', dateRange: '', dfrom: '', dto: '', q: '', challanSearch: '', milOnly: false, billOnly: false, colSearch: {} });
  saleReportState.colFilters = Object.fromEntries(Object.keys(saved.colFilters || {}).map(k => [k, []]));
  try { return buildSaleReportRows('all'); }
  finally {
    for (const k of Object.keys(saleReportState)) if (!(k in saved)) delete saleReportState[k];
    Object.assign(saleReportState, saved);
  }
}
// Invoice lines: one per (company, invoice no.). A delivery with no invoice
// no. yet is still money owed, so it gets its own line with a "—" V-No.
function partyLedgerInvoices() {
  const groups = new Map();
  const put = (key, init) => { if (!groups.has(key)) groups.set(key, { jobIds: new Set(), names: new Set(), debit: 0, missingRate: false, ...init }); return groups.get(key); };
  for (const r of partyLedgerSaleRowsAll()) {
    const company = String(r.client || '').trim();
    if (!company) continue;
    const invText = String(r.challan || '').trim();
    const invKey = invoiceMatchKey(invText);
    const date = r.deliveredAtRaw ? localDateISO(new Date(r.deliveredAtRaw)) : '';
    const g = put(invKey ? 'i|' + partyKey(company) + '|' + invKey : 'd|' + r.id + '|' + r.deliveryIndex,
      { source: 'sale', company, invoice: invText, noInvoice: !invKey, date });
    if (date && (!g.date || date < g.date)) g.date = date;
    (r._merged || [r.id]).forEach(id => g.jobIds.add(id));
    if (r.name) g.names.add(r.name);
    if (r.amountIncTax === null || r.amountIncTax === undefined) g.missingRate = true;
    else g.debit += +r.amountIncTax || 0;
  }
  for (const w of (wasteBoardRows || [])) {
    const company = String(w.company || '').trim();
    const amt = parseFloat(String(w.amount_inc_tax || '').replace(/,/g, ''));
    if (!company || !(amt > 0)) continue;
    const invText = String(w.invoice_no || '').trim();
    const invKey = invoiceMatchKey(invText);
    const date = partyParseDate(w.entry_date);
    const g = put(invKey ? 'i|' + partyKey(company) + '|' + invKey : 'w|' + w.id,
      { source: 'waste', company, invoice: invText, noInvoice: !invKey, date });
    if (date && (!g.date || date < g.date)) g.date = date;
    g.names.add(String(w.job_name || '').trim() || 'Waste of Board');
    g.debit += amt;
  }
  return [...groups.values()].map(g => ({ ...g, jobIds: [...g.jobIds].sort((a, b) => a - b), names: [...g.names] }));
}
function partyLedgerCompanyList(invoices) {
  const d = partyLedgerState.data || {};
  const m = new Map();
  const add = (c) => { const t = String(c || '').trim(); if (t && !m.has(partyKey(t))) m.set(partyKey(t), t); };
  (typeof companySettings !== 'undefined' ? companySettings : []).forEach(c => add(c.company));
  invoices.forEach(l => add(l.company));
  (d.receipts || []).forEach(r => add(r.company));
  (d.openings || []).forEach(o => add(o.company));
  return [...m.values()].sort((a, b) => a.localeCompare(b));
}
// One company's ledger for [from, to] (either may be blank = open-ended).
// With an opening balance "as of" A, entries dated before A are already
// inside that figure and are left out; the opening line then carries it
// forward through anything between A and the period start.
function partyLedgerFor(company, invoices, from, to) {
  const d = partyLedgerState.data || {};
  const k = partyKey(company);
  const opening = (d.openings || []).find(o => partyKey(o.company) === k) || null;
  const asOf = opening ? String(opening.as_of || '') : '';
  const entries = [];
  const undated = [];
  for (const l of invoices) {
    if (partyKey(l.company) !== k) continue;
    if (!l.date) { undated.push(l); continue; }
    entries.push({ type: 'inv', date: l.date, vno: l.noInvoice ? '—' : 'INV-' + l.invoice, debit: l.debit, credit: 0, line: l });
  }
  for (const r of (d.receipts || [])) {
    if (partyKey(r.company) !== k) continue;
    const amt = +r.amount || 0;
    const tax = +r.tax_deducted || 0;
    const isDr = PARTY_DEBIT_KINDS.has(r.kind);
    const base = { type: 'rcpt', date: String(r.entry_date || ''), vno: r.voucher_no || '—', receipt: r };
    // A receipt voucher posts TWO lines, like the accounts system: the net
    // receipt into the bank, and the tax the party deducted at source.
    if (amt > 0 || !tax) entries.push({ ...base, debit: isDr ? amt : 0, credit: isDr ? 0 : amt });
    if (tax > 0) entries.push({ ...base, taxPart: true, debit: 0, credit: tax });
  }
  const inOpening = asOf ? entries.filter(e => e.date < asOf).length : 0;
  const counted = entries.filter(e => !asOf || e.date >= asOf);
  counted.sort((a, b) => a.date.localeCompare(b.date)
    || (a.type !== b.type ? (a.type === 'inv' ? -1 : 1)
        : a.type === 'inv' ? String(a.vno).localeCompare(String(b.vno), undefined, { numeric: true })
        : (a.receipt.id - b.receipt.id) || ((a.taxPart ? 1 : 0) - (b.taxPart ? 1 : 0))));
  const net = (e) => (e.debit || 0) - (e.credit || 0);
  let bal = (opening ? (+opening.amount || 0) : 0) + counted.filter(e => from && e.date < from).reduce((a, e) => a + net(e), 0);
  const openingBal = bal;
  const openingDate = (from && (!asOf || from > asOf)) ? from : (asOf || from || '');
  let totalDr = 0, totalCr = 0;
  const lines = counted.filter(e => (!from || e.date >= from) && (!to || e.date <= to)).map(e => {
    bal += net(e); totalDr += e.debit || 0; totalCr += e.credit || 0;
    return { ...e, balance: bal };
  });
  const missingRate = lines.filter(e => e.type === 'inv' && e.line.missingRate);
  return { company, opening, openingBal, openingDate, lines, closing: bal, totalDr, totalCr, inOpening, undated, missingRate };
}
function plCanEnter() { return hasPerm('rpt_party_ledger_entry', 'yes'); }
function openPartyLedger() {
  const pane = document.getElementById('rt-party-ledger');
  if (!pane) return;
  pane.innerHTML = `<div style="font-size:13px;color:var(--text2);padding:18px 0;">Loading the ledger…</div>`;
  partyLedgerState._loadP = loadPartyLedgerData().then(renderPartyLedger);
}
function setPlCompanyIdx(i) { partyLedgerState.company = i < 0 ? '' : (partyLedgerState.companies[i] || ''); renderPartyLedger(); }
function setPlPeriod(v) { partyLedgerState.period = v; renderPartyLedger(); }
function setPlCustom() {
  partyLedgerState.from = (document.getElementById('pl-from') || {}).value || '';
  partyLedgerState.to   = (document.getElementById('pl-to')   || {}).value || '';
  renderPartyLedger();
}
function renderPartyLedger() {
  const pane = document.getElementById('rt-party-ledger');
  if (!pane) return;
  const s = partyLedgerState;
  const d = s.data || {};
  const invoices = partyLedgerInvoices();
  s.companies = partyLedgerCompanyList(invoices);
  if (s.company && !s.companies.some(c => partyKey(c) === partyKey(s.company))) s.companies.push(s.company);
  const { from, to } = periodToDateRange(s.period, s.from, s.to);
  const canEnter = plCanEnter();
  const selIdx = s.companies.findIndex(c => partyKey(c) === partyKey(s.company));
  const toolbar = `
    <div style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Company</div>
        <select class="filter" onchange="setPlCompanyIdx(parseInt(this.value, 10))" style="min-width:240px;">
          <option value="-1"${selIdx < 0 ? ' selected' : ''}>All companies (summary)</option>
          ${s.companies.map((c, i) => `<option value="${i}"${i === selIdx ? ' selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div>
        <div class="dash-flbl">Period</div>
        <select class="filter" onchange="setPlPeriod(this.value)">${reportPeriodOptions(s.period)}</select>
      </div>
      <div style="display:${s.period === 'custom' ? 'flex' : 'none'};gap:14px;">
        <div><div class="dash-flbl">From</div><input class="filter" type="date" id="pl-from" value="${esc(s.from)}" onchange="setPlCustom()"></div>
        <div><div class="dash-flbl">To</div><input class="filter" type="date" id="pl-to" value="${esc(s.to)}" onchange="setPlCustom()"></div>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">
        ${canEnter ? `<button class="btn btn-sm btn-primary" onclick="openPartyReceiptModal(0)">+ Receipt Voucher</button>` : ''}
        ${canEnter && s.company ? `<button class="btn btn-sm" onclick="openPartyOpeningModal()">Opening Balance</button>` : ''}
        <button class="btn btn-sm" onclick="exportPartyLedger()">Excel</button>
        <button class="btn btn-sm" onclick="printPartyLedger()">Print</button>
      </div>
    </div>`;
  if (d.error) { pane.innerHTML = toolbar + `<div class="empty">Could not load the ledger: ${esc(d.error)}</div>`; return; }
  pane.innerHTML = toolbar + (s.company ? partyLedgerCompanyHtml(s.company, invoices, from, to) : partyLedgerSummaryHtml(invoices, from, to));
}
function partyLedgerSummaryRows(invoices, from, to) {
  return partyLedgerState.companies.map((c, i) => ({ idx: i, ...partyLedgerFor(c, invoices, from, to) }))
    .filter(r => r.lines.length || Math.abs(r.closing) > 0.004 || r.opening);
}
function partyLedgerSummaryHtml(invoices, from, to) {
  const rows = partyLedgerSummaryRows(invoices, from, to);
  if (!rows.length) return `<div class="empty">No invoices, receipts or opening balances yet.</div>`;
  const t = rows.reduce((a, r) => ({ o: a.o + r.openingBal, dr: a.dr + r.totalDr, cr: a.cr + r.totalCr, c: a.c + r.closing }), { o: 0, dr: 0, cr: 0, c: 0 });
  const th = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = th.replace('text-align:left', 'text-align:right');
  const td = 'style="padding:8px 10px;text-align:right;white-space:nowrap;"';
  return `<div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${rows.length} compan${rows.length === 1 ? 'y' : 'ies'}</div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th ${th}>Company</th><th ${thR}>Opening</th><th ${thR}>Invoiced (Dr)</th><th ${thR}>Received (Cr)</th><th ${thR}>Closing Balance</th></tr></thead>
      <tbody>${rows.map(r => `<tr class="row-hover-red cv-summary-row" style="border-bottom:1px solid var(--border);cursor:pointer;" onclick="setPlCompanyIdx(${r.idx})">
        <td style="padding:8px 10px;font-weight:600;">${esc(r.company)}${r.missingRate.length ? ` <span title="Invoices without a rate - their amounts are missing" style="background:#fee2e2;color:#991b1b;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;">${r.missingRate.length} no rate</span>` : ''}</td>
        <td ${td}>${plBalance(r.openingBal)}</td>
        <td ${td}>${plMoney(r.totalDr)}</td>
        <td ${td}>${plMoney(r.totalCr)}</td>
        <td ${td}><b>${plBalance(r.closing)}</b></td>
      </tr>`).join('')}</tbody>
      <tfoot><tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
        <td style="padding:8px 10px;">Total</td><td ${td}>${plBalance(t.o)}</td><td ${td}>${plMoney(t.dr)}</td><td ${td}>${plMoney(t.cr)}</td><td ${td}>${plBalance(t.c)}</td>
      </tr></tfoot>
    </table></div>`;
}
function plParticularsHtml(e) {
  if (e.type === 'rcpt') {
    const r = e.receipt;
    // A receipt voucher's lines (bank and tax) carry only what was typed in
    // the voucher's Particular box (owner, 2026-09-26).
    if (plIsVoucher(r)) return esc(r.reference || '');
    const inv = r.invoice_nos ? ` &middot; against invoice no = ${esc(r.invoice_nos)}` : '';
    if (e.taxPart) return `Tax deducted at source${inv}`;
    const head = esc(PARTY_KIND_LABELS[r.kind] || r.kind);
    return `${head}${r.reference ? ' &middot; ' + esc(r.reference) : ''}${inv}${r.notes ? `<div style="font-size:11px;color:var(--text2);">${esc(r.notes)}</div>` : ''}`;
  }
  const l = e.line;
  const jobs = l.jobIds.map(id => `<span class="plv-link" onclick="event.stopPropagation(); openEdit(${id})" title="Open the job card E-${id}">E-${id}</span>`).join(' ');
  const head = l.noInvoice ? 'delivery (no invoice no. yet)' : `invoice no = <span style="text-decoration:underline;text-underline-offset:2px;">${esc(l.invoice)}</span>`;
  const sub = [jobs, esc(l.names.join(' / '))].filter(Boolean).join(' &middot; ');
  return `${head}${l.source === 'waste' ? ' <span style="font-size:10px;color:var(--text2);">(Waste of Board)</span>' : ''}${l.missingRate ? ' <span title="A delivery on this invoice has no rate, so its amount is missing" style="background:#fee2e2;color:#991b1b;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;">no rate</span>' : ''}${sub ? `<div style="font-size:11px;color:var(--text2);">${sub}</div>` : ''}`;
}
function partyLedgerCompanyHtml(company, invoices, from, to) {
  const L = partyLedgerFor(company, invoices, from, to);
  const canEnter = plCanEnter();
  const th = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = th.replace('text-align:left', 'text-align:right');
  const tdR = 'style="padding:7px 10px;text-align:right;white-space:nowrap;"';
  const notes = [];
  if (L.opening) notes.push(`Opening balance <b>${plBalance(+L.opening.amount)}</b> as of ${esc(fmtDMY(L.opening.as_of))}${L.inOpening ? ` &middot; ${L.inOpening} earlier entr${L.inOpening === 1 ? 'y is' : 'ies are'} already inside it` : ''}.`);
  else notes.push(`No opening balance set${canEnter ? ' — use <b>Opening Balance</b> to start from the accounts system\'s figure' : ''}.`);
  if (L.missingRate.length) notes.push(`<span style="color:#991b1b;">${L.missingRate.length} invoice${L.missingRate.length === 1 ? ' has' : 's have'} a delivery with no rate — set it in the Sale Report or the balance is short.</span>`);
  if (L.undated.length) notes.push(`<span style="color:#991b1b;">${L.undated.length} Waste of Board sale${L.undated.length === 1 ? '' : 's'} with no readable date left out.</span>`);
  // Invoice rows open that invoice in the Sale Report; the E-numbers inside
  // them open the job card. Rows are looked up by index, not by quoting
  // invoice text into the onclick.
  partyLedgerState.lineRefs = [];
  const body = L.lines.map(e => {
    const lineIdx = e.type === 'inv' ? partyLedgerState.lineRefs.push(e.line) - 1 : -1;
    const click = e.type === 'rcpt'
      ? ((canEnter || plIsVoucher(e.receipt)) ? ` onclick="openPartyReceiptModal(${e.receipt.id})" title="${canEnter ? 'Open this voucher to view or edit it' : 'Open this voucher'}" style="cursor:pointer;border-bottom:1px solid var(--border);"` : ` style="border-bottom:1px solid var(--border);"`)
      : ` onclick="plOpenInvoiceInSaleReport(${lineIdx})" title="${e.line.noInvoice ? 'Show this delivery in the Sale Report' : 'Show invoice ' + esc(e.line.invoice) + ' in the Sale Report'}" style="cursor:pointer;border-bottom:1px solid var(--border);"`;
    return `<tr class="row-hover-red${click.includes('onclick') ? ' cv-summary-row' : ''}"${click}>
      <td style="padding:7px 10px;white-space:nowrap;font-weight:600;">${esc(e.vno)}${e.type === 'rcpt' && !e.taxPart && plIsVoucher(e.receipt) ? ` <button type="button" class="btn btn-sm" style="padding:1px 6px;font-size:11px;" onclick="event.stopPropagation(); printPartyVoucher(${e.receipt.id})" title="Print the receipt voucher">Print</button>` : ''}</td>
      <td style="padding:7px 10px;white-space:nowrap;">${esc(fmtDMY(e.date))}</td>
      <td style="padding:7px 10px;">${plParticularsHtml(e)}</td>
      <td ${tdR}>${e.debit ? plMoney(e.debit) : (e.type === 'inv' && e.line.missingRate ? '<span style="color:#991b1b;">?</span>' : '&mdash;')}</td>
      <td ${tdR}>${e.credit ? plMoney(e.credit) : '&mdash;'}</td>
      <td ${tdR}><b>${plBalance(e.balance)}</b></td>
    </tr>`;
  }).join('');
  return `<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
      <div style="font-size:17px;font-weight:700;">${plPartyCode(company) ? `<span style="font-family:monospace;color:var(--text2);font-weight:600;margin-right:6px;">${esc(plPartyCode(company))}</span>` : ''}${esc(company)}</div>
      <div style="font-size:12px;color:var(--text2);">${from || to ? `${esc(fmtDMY(from) || '(start)')} to ${esc(fmtDMY(to) || '(today)')}` : 'All time'} &middot; ${L.lines.length} entr${L.lines.length === 1 ? 'y' : 'ies'}</div>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="setPlCompanyIdx(-1)">All companies</button>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;line-height:1.6;">${notes.join('<br>')}</div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th ${th}>V-No</th><th ${th}>Date</th><th ${th}>Particulars</th><th ${thR}>Debit</th><th ${thR}>Credit</th><th ${thR}>Balance</th></tr></thead>
      <tbody>
        <tr style="border-bottom:1px solid var(--border);">
          <td style="padding:7px 10px;"></td><td style="padding:7px 10px;white-space:nowrap;">${esc(fmtDMY(L.openingDate))}</td>
          <td style="padding:7px 10px;font-weight:700;">Opening balance</td><td ${tdR}></td><td ${tdR}></td><td ${tdR}><b>${plBalance(L.openingBal)}</b></td>
        </tr>
        ${body || `<tr><td colspan="6" style="padding:16px;text-align:center;color:var(--text3);font-style:italic;">No invoices or receipts in this period.</td></tr>`}
      </tbody>
      <tfoot><tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
        <td colspan="3" style="padding:8px 10px;text-align:right;">Total &middot; closing balance</td>
        <td ${tdR}>${plMoney(L.totalDr)}</td><td ${tdR}>${plMoney(L.totalCr)}</td><td ${tdR}>${plBalance(L.closing)}</td>
      </tr></tfoot>
    </table></div>`;
}
// A ledger invoice line -> the Sale Report showing just that invoice (or, for
// a delivery with no invoice no. yet, that job). The Sale Report's other
// filters are cleared so nothing hides the row.
// The Sale Report's own filters are snapshotted and put back on the way out
// (Back to Party Ledger, or any other report), like the Stock Summary jumps.
let plReturn = null;
function plClearReturn() {
  if (!plReturn) return;
  const r = plReturn;
  plReturn = null;
  for (const k of Object.keys(saleReportState)) if (!(k in r.restore)) delete saleReportState[k];
  Object.assign(saleReportState, r.restore);
  _persistSr();
}
function plReturnBarHtml() {
  if (!plReturn) return '';
  return `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--bg);border:1px solid var(--border);border-left:4px solid ${backTone('brand')};border-radius:var(--radius);padding:9px 12px;margin-bottom:12px;">
      <button ${backBtnAttrs('brand')} onclick="plReturnToLedger()">Back to ${esc(plReturn.backLabel || 'Party Ledger')}</button>
      <span style="font-size:12px;color:var(--text2);">Showing <b style="color:var(--text);">${esc(plReturn.label)}</b>, opened from ${esc(plReturn.fromText || plReturn.company + "'s ledger")}. Your own Sale Report filters come back when you leave.</span>
    </div>`;
}
function plReturnToLedger() {
  const back = plReturn;
  plClearReturn();                        // Sale Report filters restored before we leave
  if (!back) return;
  setReportsTab(back.pane || 'party-ledger');
  Promise.resolve(partyLedgerState._loadP).then(() => requestAnimationFrame(() => pageScrollTo(back.scrollY || 0)));
}
// from: '' = the Party Ledger's invoice lines, 'aging' = the Aging Report's.
function plOpenInvoiceInSaleReport(i, from) {
  const fromAging = from === 'aging';
  const l = ((fromAging ? agingState.lineRefs : partyLedgerState.lineRefs) || [])[i];
  if (!l) return;
  if (!hasPerm('rpt_sale_report', 'view')) { notify('Sale Report is not available for your role.'); return; }
  plClearReturn();                        // a second jump replaces the first cleanly
  const company = (fromAging ? agingState.company : partyLedgerState.company) || l.company;
  plReturn = {
    restore: JSON.parse(JSON.stringify(saleReportState)),
    label: l.noInvoice ? `E-${l.jobIds[0] || ''} (no invoice no. yet)` : `invoice ${l.invoice}`,
    company,
    pane: fromAging ? 'aging-report' : 'party-ledger',
    backLabel: fromAging ? 'Aging Report' : 'Party Ledger',
    fromText: fromAging ? `${company}'s aging` : `${company}'s ledger`,
    scrollY: pageScrollY(),
  };
  const st = saleReportState;
  Object.assign(st, { q: '', challanSearch: '', client: '', milOnly: false, billOnly: false, dateRange: '', dfrom: '', dto: '', colSearch: {} });
  for (const k of Object.keys(st.colFilters || {})) st.colFilters[k] = [];
  st.tab = l.source === 'waste' ? SALE_REPORT_WASTE_TAB : 'all';
  if (l.noInvoice) { if (l.jobIds.length) st.q = String(l.jobIds[0]); }
  else st.challanSearch = l.invoice;
  // Narrow to the company too (invoice search matches "822" inside "1822"),
  // when a job carries exactly this company name.
  if (l.source !== 'waste' && jobs.some(j => j.client === l.company)) st.client = l.company;
  _persistSr();
  setReportsTab('sale-report');
  pageScrollTo(0);
}
// ── Receipt entry ──
// Receipt Voucher (and the other entry types) - one form. A voucher records
// money received into one of our accounts: the Total, the tax the party
// deducted at source, and the Net Receipt that actually landed.
function plIsVoucher(r) { return !!r && ['bank', 'cheque', 'cash'].includes(r.kind); }
function plAccounts() { return ((partyLedgerState.data || {}).accounts) || []; }
// The account tax deducted is debited to (Chart of Accounts group marked
// "Tax deducted"), or null until one is set up.
function plTaxAccount() { return ((partyLedgerState.data || {}).taxAccount) || null; }
const PL_TAX_DEFAULT_NAME = 'Advance Income Tax (tax deducted)';
// A company's party account code from the Chart of Accounts ('' if not linked).
function plPartyCode(company) { return (((partyLedgerState.data || {}).partyCodes) || {})[partyKey(company)] || ''; }
function plAccountLabel(code) {
  const a = plAccounts().find(x => x.code === String(code || ''));
  return a ? `${a.code} ${a.name}` : '';
}
function openPartyReceiptModal(id, presetMode) {
  // A receipt voucher (new, or a saved one) opens as the paper voucher.
  const d0 = partyLedgerState.data || {};
  const r0 = id ? (d0.receipts || []).find(x => x.id === id) : null;
  if (!presetMode && (!r0 || plIsVoucher(r0))) return openReceiptVoucherPaper(id);
  if (!plCanEnter()) return;
  const d = partyLedgerState.data || {};
  const r = id ? (d.receipts || []).find(x => x.id === id) : null;
  const companies = partyLedgerState.companies.length ? partyLedgerState.companies : partyLedgerCompanyList(partyLedgerInvoices());
  const cur = r ? r.company : partyLedgerState.company;
  const today = localDateISO();
  const mode = presetMode || (!r || plIsVoucher(r) ? 'voucher' : r.kind);
  plEditingReceipt = r || null;
  const tax = r ? (+r.tax_deducted || 0) : 0;
  const total = r ? (+r.amount || 0) + tax : '';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:560px;">
    <h2>${r ? 'Edit' : 'New'} ${mode === 'voucher' ? 'Receipt Voucher' : 'Entry'}</h2>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Type *</label>
        <select id="plr-kind" onchange="plReceiptModeChanged()">
          <option value="voucher"${mode === 'voucher' ? ' selected' : ''}>Receipt Voucher (bank / cash)</option>
          ${['jv', 'credit_note', 'debit_note'].map(k => `<option value="${k}"${mode === k ? ' selected' : ''}>${esc(PARTY_KIND_LABELS[k])}${PARTY_DEBIT_KINDS.has(k) ? ' (adds to balance)' : ''}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">Voucher #</label>
        <div id="plr-vno-auto" style="display:${mode === 'voucher' ? '' : 'none'};padding:8px 2px;font-weight:700;font-family:monospace;"></div>
        <input type="text" id="plr-vno" value="${esc(r && !plIsVoucher(r) ? (r.voucher_no || '') : '')}" placeholder="e.g. JVO-27-0020" style="display:${mode === 'voucher' ? 'none' : ''};"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Received from (party) *</label>
        <select id="plr-company"><option value="">Pick the company…</option>
          ${companies.map(c => `<option value="${esc(c)}"${partyKey(c) === partyKey(cur) ? ' selected' : ''}>${esc(c)}</option>`).join('')}
        </select></div>
      <div class="form-group"><label class="form-label">Date *</label><input type="date" id="plr-date" value="${esc(r ? r.entry_date : today)}" max="${today}" onchange="plVoucherNoPreview()"></div>
    </div>
    <div id="plr-voucher-block" style="display:${mode === 'voucher' ? '' : 'none'};">
      <div class="form-row">
        <div class="form-group"><label class="form-label">Received into (account) *</label>
          <select id="plr-bank" onchange="plVoucherNoPreview()"><option value="">Pick the bank / cash account…</option>
            ${plAccounts().filter(a => a.active !== false || (r && r.bank_code === a.code)).map(a => `<option value="${esc(a.code)}"${r && r.bank_code === a.code ? ' selected' : ''}>${esc(a.code)} &nbsp; ${esc(a.name)}</option>`).join('')}
          </select></div>
        <div class="form-group"><label class="form-label">Against invoice no(s) <span style="font-weight:400;color:var(--text2);">(optional)</span></label><input type="text" id="plr-inv" value="${esc(r ? (r.invoice_nos || '') : '')}" placeholder="e.g. 822, 823"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label class="form-label">Total (Rs) *</label><input type="number" id="plr-total" min="0" step="any" value="${total === '' ? '' : esc(String(total))}" oninput="plReceiptNetSync()"></div>
        <div class="form-group"><label class="form-label">Tax Deducted (Rs)</label><input type="number" id="plr-tax" min="0" step="any" value="${tax ? esc(String(tax)) : ''}" placeholder="0" oninput="plReceiptNetSync()"></div>
        <div class="form-group"><label class="form-label">Net Receipt</label><div id="plr-net" style="padding:8px 2px;font-weight:700;">&mdash;</div></div>
      </div>
    </div>
    <div id="plr-other-block" style="display:${mode === 'voucher' ? 'none' : ''};">
      <div class="form-group"><label class="form-label">Amount (Rs) *</label><input type="number" id="plr-amount" min="0" step="any" value="${r && mode !== 'voucher' ? esc(String(+r.amount)) : ''}"></div>
    </div>
    <div class="form-group"><label class="form-label" id="plr-ref-label">${mode === 'voucher' ? 'Particular <span style="font-weight:400;color:var(--text2);">(cheque no., bank slip)</span>' : 'Reason / reference * <span style="font-weight:400;color:var(--text2);">(CPR no., or why)</span>'}</label><input type="text" id="plr-ref" value="${esc(r ? (r.reference || '') : '')}" placeholder="e.g. 2 CHQS Faysal Bank"></div>
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="plr-notes" value="${esc(r ? (r.notes || '') : '')}"></div>
    <div class="modal-actions">
      ${r ? `<button class="btn btn-danger" style="margin-right:auto;" onclick="deletePartyReceipt(${r.id})">Delete</button>` : ''}
      ${r && plIsVoucher(r) ? `<button class="btn" onclick="printPartyVoucher(${r.id})">Print Voucher</button>` : ''}
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="savePartyReceipt(${r ? r.id : 0})">Save</button>
    </div>
  </div>`);
  plReceiptNetSync();
  plVoucherNoPreview();
}
// The receipt voucher as the office's paper Cash / Bank Receipts Voucher:
// the same form is filled in, saved, reopened and printed. Anyone who can
// see the ledger can open a saved one; without edit rights it is read-only.
function openReceiptVoucherPaper(id) {
  const d = partyLedgerState.data || {};
  const r = id ? (d.receipts || []).find(x => x.id === id) : null;
  if (id && !r) { notify('Voucher not found.'); return; }
  const canEdit = plCanEnter();
  if (!r && !canEdit) return;
  const dis = canEdit ? '' : 'disabled';
  const companies = partyLedgerState.companies.length ? partyLedgerState.companies : partyLedgerCompanyList(partyLedgerInvoices());
  const cur = r ? r.company : partyLedgerState.company;
  const today = localDateISO();
  plEditingReceipt = r || null;
  const tax = r ? (+r.tax_deducted || 0) : 0;
  const total = r ? (+r.amount || 0) + tax : '';
  const taxAcct = plTaxAccount();
  const cell = 'border:1px solid #000;padding:6px 8px;';
  const accounts = plAccounts().filter(a => a.active !== false || (r && r.bank_code === a.code));
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:820px;">
    <input type="hidden" id="plr-kind" value="voucher">
    <div style="display:flex;align-items:center;gap:10px;font-size:12px;margin:-6px 0 8px;">
      ${r ? `<span style="font-weight:600;color:var(--text);">${canEdit ? 'Editing saved voucher' : 'Saved voucher'} ${esc(r.voucher_no || '')}</span>${canEdit ? ' <span style="color:var(--text2);">&middot; change any gray box, then Save</span>' : ''}` : ''}
      ${canEdit && !r ? `<a href="#" onclick="event.preventDefault(); closeModal(); openPartyReceiptModal(0, 'jv');" style="color:var(--text2);margin-left:auto;">Other entry: Tax deducted / Credit Note / Debit Note &rarr;</a>` : ''}
    </div>
    <div class="plv-paper" style="background:#fff;color:#000;border:1px solid #d6d3d1;border-radius:6px;padding:22px 26px;font-family:'Times New Roman',Times,serif;">
      <div style="text-align:center;font-size:25px;font-weight:bold;letter-spacing:0.5px;">SUPREME ART (PVT) LTD.</div>
      <div style="text-align:center;font-size:12px;margin-top:2px;">Plot # 148-B, Industrial Estate, Jamrud Road, Hayatabad, Peshawar &nbsp; NTN # 7226736-6</div>
      <div id="plv-title" style="text-align:center;font-size:19px;font-style:italic;text-decoration:underline;margin:10px 0 16px;">Receipts Voucher</div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) 240px;align-items:end;gap:20px;font-size:14.5px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span style="font-weight:bold;white-space:nowrap;">Received from:</span>
          <select id="plr-company" class="plv-fld" onchange="plInvPickCompanyChanged()" ${dis} style="flex:1;min-width:0;max-width:400px;font-weight:bold;">
            <option value="">Pick the company…</option>
            ${companies.map(c => `<option value="${esc(c)}"${partyKey(c) === partyKey(cur) ? ' selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
        </div>
        <table style="font-size:14.5px;border-collapse:collapse;width:100%;">
          <tr><td style="padding:3px 12px 3px 0;white-space:nowrap;">Voucher #</td><td style="white-space:nowrap;"><span id="plr-vno-auto" style="font-weight:bold;"></span></td></tr>
          <tr><td style="padding:3px 12px 3px 0;">Date</td><td><input type="date" id="plr-date" class="plv-fld" value="${esc(r ? r.entry_date : today)}" max="${today}" onchange="plVoucherNoPreview()" ${dis} style="width:auto;font-weight:bold;"></td></tr>
        </table>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:14.5px;">
        <tr>
          <th style="${cell}width:14%;font-weight:bold;">Account<br>Code</th>
          <th style="${cell}font-weight:bold;">Head of Account</th>
          <th style="${cell}width:19%;font-weight:bold;">Debit<br>Rs.</th>
          <th style="${cell}width:19%;font-weight:bold;">Credit<br>Rs.</th>
        </tr>
        <tr>
          <td style="${cell}text-align:center;font-weight:bold;" id="plv-bank-code"></td>
          <td style="${cell}">
            <select id="plr-bank" class="plv-fld" onchange="plVoucherNoPreview()" ${dis} style="width:100%;" title="The Cash / Bank account the money went into">
              <option value="">Pick Cash in Hand or the bank…</option>
              ${accounts.map(a => `<option value="${esc(a.code)}"${r && r.bank_code === a.code ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}
            </select>
          </td>
          <td style="${cell}text-align:right;font-weight:bold;" id="plr-net" title="What actually came in: Total − Tax Deducted">&mdash;</td>
          <td style="${cell}"></td>
        </tr>
        <tr>
          <td style="${cell}text-align:center;">${esc(taxAcct ? taxAcct.code : '')}</td>
          <td style="${cell}">${esc(taxAcct ? taxAcct.name : PL_TAX_DEFAULT_NAME)}${!taxAcct && canEdit ? ` <span style="font-family:system-ui,sans-serif;font-size:10.5px;color:#b45309;" title="Chart of Accounts: add a group used for 'Tax deducted' and the account under it - its code and name then show here">no account set</span>` : ''}</td>
          <td style="${cell}text-align:right;"><input type="number" id="plr-tax" class="plv-fld" min="0" step="any" value="${tax ? esc(String(tax)) : ''}" oninput="plReceiptNetSync()" ${dis} placeholder="0.00" title="Tax the party deducted at source" style="width:100%;text-align:right;"></td>
          <td style="${cell}"></td>
        </tr>
        <tr style="vertical-align:top;height:140px;">
          <td style="${cell}"></td>
          <td style="${cell}">
            <div style="font-size:13.5px;display:flex;align-items:flex-start;gap:6px;">
              <span style="padding-top:5px;white-space:nowrap;">Against invoice no(s):</span>
              <div style="flex:1;min-width:0;position:relative;">
                <input type="hidden" id="plr-inv" value="${esc(r ? (r.invoice_nos || '') : '')}">
                <button type="button" id="plv-inv-box" class="plv-fld plv-pick" onclick="plInvPickToggle()" ${dis} title="Tick the unpaid invoices this payment is for"></button>
                <div id="plv-inv-panel" style="display:none;"></div>
              </div>
            </div>
          </td>
          <td style="${cell}"></td>
          <td style="${cell}text-align:right;"><input type="number" id="plr-total" class="plv-fld" min="0" step="any" value="${total === '' ? '' : esc(String(total))}" oninput="plReceiptNetSync()" ${dis} placeholder="0.00" title="The full amount the party is paid off by" style="width:100%;text-align:right;font-weight:bold;"></td>
        </tr>
        <tr>
          <td style="border-left:1px solid #000;border-bottom:1px solid #000;"></td>
          <td style="${cell}text-align:right;font-weight:bold;">Total</td>
          <td style="${cell}text-align:right;font-weight:bold;" id="plv-dr-total">&mdash;</td>
          <td style="${cell}text-align:right;font-weight:bold;" id="plv-cr-total">&mdash;</td>
        </tr>
      </table>
      ${canEdit ? `<div style="font-family:system-ui,sans-serif;font-size:11.5px;color:#666;margin-top:6px;">Type the full amount in the party's <b>Credit</b> and the tax the party kept in the tax line's <b>Debit</b> — the bank's Debit (what actually came in) works itself out.</div>` : ''}
      <div style="margin-top:14px;font-size:14.5px;"><b>Rupees:</b> <span id="plv-words" style="border-bottom:1px solid #000;padding:0 6px;"></span></div>
      <div style="margin-top:10px;font-size:14.5px;display:flex;align-items:center;gap:6px;"><b>Particular:</b> <input type="text" id="plr-ref" class="plv-fld" value="${esc(r ? (r.reference || '') : '')}" placeholder="cheque no., bank slip…" ${dis} style="flex:1;"></div>
      <div style="margin-top:8px;font-size:13px;display:flex;align-items:center;gap:6px;color:#444;">Notes: <input type="text" id="plr-notes" class="plv-fld" value="${esc(r ? (r.notes || '') : '')}" ${dis} style="flex:1;"></div>
      <table style="width:100%;margin-top:44px;font-size:13px;text-align:center;">
        <tr>${['Prepared By', 'Checked By', 'Approved By', 'Received By'].map(t => `<td style="width:25%;"><div style="border-top:1px solid #000;margin:0 10px;padding-top:3px;">${t}</div></td>`).join('')}</tr>
      </table>
    </div>
    <div class="modal-actions">
      ${r && canEdit ? `<button class="btn btn-danger" style="margin-right:auto;" onclick="deletePartyReceipt(${r.id})">Delete</button>` : ''}
      ${r ? `<button class="btn" onclick="printPartyVoucher(${r.id})" title="Print the saved voucher">Print</button>` : ''}
      <button class="btn" onclick="closeModal()">${canEdit ? 'Cancel' : 'Close'}</button>
      ${canEdit ? `<button class="btn" onclick="savePartyReceipt(${r ? r.id : 0}, true)">Save &amp; Print</button>
      <button class="btn btn-primary" onclick="savePartyReceipt(${r ? r.id : 0})">Save</button>` : ''}
    </div>
  </div>`);
  plReceiptNetSync();
  plVoucherNoPreview();
  plInvPick.invoices = null;              // worked out fresh when the list is first opened
  plInvPickBox();
}
// ── Against invoice no(s): pick list ──
// The company's UNPAID invoices, each with what is still owed on it (as of
// today, leaving this voucher itself out), to tick. Saved as the same
// "822, 823" text as before, so printing and older vouchers are unchanged.
// A saved number that is not one of this company's invoices (e.g. a typo)
// stays listed, ticked, so it can be seen and unticked.
const plInvPick = { invoices: null };
function plInvPickSelected() { return agingInvoiceTokens((document.getElementById('plr-inv') || {}).value || ''); }
function plInvPickBox() {
  const box = document.getElementById('plv-inv-box');
  if (!box) return;
  const sel = plInvPickSelected();
  box.innerHTML = sel.length
    ? sel.map(t => `<span style="display:inline-block;background:#fff;border:1px solid #cbd5e1;border-radius:4px;padding:0 6px;margin:1px 4px 1px 0;font-size:13px;">${esc(t)}</span>`).join('')
    : `<span style="color:#888;">${box.disabled ? '' : 'Pick the invoices (optional)…'}</span>`;
}
function plInvPickCompanyChanged() {
  // Another company's invoices don't carry over.
  const inv = document.getElementById('plr-inv');
  if (inv) inv.value = '';
  plInvPickBox();
  const panel = document.getElementById('plv-inv-panel');
  if (panel && panel.style.display !== 'none') plInvPickRender();
}
function plInvPickToggle() {
  const panel = document.getElementById('plv-inv-panel');
  if (!panel) return;
  const open = panel.style.display === 'none';
  panel.style.display = open ? '' : 'none';
  if (open) plInvPickRender();
}
function plInvPickRender() {
  const panel = document.getElementById('plv-inv-panel');
  if (!panel) return;
  panel.style.cssText = 'position:absolute;left:0;width:100%;min-width:420px;top:100%;margin-top:4px;z-index:30;background:#fff;border:1px solid #94a3b8;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,0.18);font-family:system-ui,sans-serif;font-size:12.5px;color:#000;';
  const company = (document.getElementById('plr-company') || {}).value || '';
  if (!company) { panel.innerHTML = `<div style="padding:10px 12px;color:#666;">Pick the company at the top first.</div>`; return; }
  if (!plInvPick.invoices) plInvPick.invoices = partyLedgerInvoices();
  const A = partyAgingFor(company, plInvPick.invoices, localDateISO(), { excludeReceiptId: plEditingReceipt ? plEditingReceipt.id : 0 });
  const invItems = A.items.filter(it => it.type === 'inv' && it.key);
  const resolve = (t) => agingResolveKey(t, invItems);
  const selKeys = new Set(plInvPickSelected().map(resolve).filter(Boolean));
  const openInv = A.open.filter(it => it.type === 'inv' && it.key);
  const openKeys = new Set(openInv.map(it => it.key));
  const known = new Map(invItems.map(it => [it.key, it]));
  // Ticked on this voucher but not in the unpaid list: already paid, or not an invoice of this company.
  const extra = plInvPickSelected().filter(t => !openKeys.has(resolve(t)));
  const row = (value, main, sub, checked, warn) => `<label style="display:flex;align-items:center;gap:8px;padding:6px 12px;border-bottom:1px solid #f1f5f9;cursor:pointer;${warn ? 'background:#fff7ed;' : ''}">
      <input type="checkbox" class="plv-inv-cb" value="${esc(value)}"${checked ? ' checked' : ''} onchange="plInvPickChanged()" style="width:16px;height:16px;margin:0;accent-color:#16a34a;flex-shrink:0;">
      <span style="flex:1;min-width:0;">${main}</span><span style="white-space:nowrap;color:${warn ? '#9a3412' : '#334155'};">${sub}</span></label>`;
  const rows = [
    ...extra.map(t => { const it = known.get(resolve(t)); return row(t, `<b>${esc(t)}</b>`, it ? 'already paid' : 'not an invoice of this company', true, true); }),
    ...openInv.map(it => row(it.label, `<b>${esc(it.label)}</b> <span style="color:#64748b;">&middot; ${esc(fmtDMY(it.date))}${it.overdue > 0 ? ` &middot; <span style="color:${it.bucket.key === 'd30' ? '#854d0e' : '#991b1b'};">${it.overdue} days overdue</span>` : ''}</span>`,
      `${it.missingRate ? '<span style="color:#991b1b;">no rate &middot; </span>' : ''}Rs ${plMoney(it.balance)}${it.received > 0 ? ` <span style="color:#64748b;">of ${plMoney(it.amount)}</span>` : ''}`, selKeys.has(it.key), false)),
  ];
  panel.innerHTML = `
    <div style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#475569;">Unpaid invoices of <b style="color:#000;">${esc(company)}</b> &middot; still owed today</div>
    <div style="max-height:240px;overflow:auto;">${rows.join('') || `<div style="padding:10px 12px;color:#666;">No unpaid invoices for this company.</div>`}</div>
    <div style="display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid #e2e8f0;flex-wrap:wrap;">
      <span id="plv-inv-sum" style="color:#334155;"></span>
      <button type="button" id="plv-inv-fill" class="btn btn-sm" style="margin-left:auto;display:none;" onclick="plInvPickFillCredit()">Put this in Credit</button>
      <button type="button" class="btn btn-sm btn-primary" onclick="plInvPickToggle()">Done</button>
    </div>`;
  plInvPick.balances = new Map(openInv.map(it => [it.key, it.balance]));
  plInvPick.items = invItems;
  plInvPickSum();
}
function plInvPickChanged() {
  const vals = [...document.querySelectorAll('#plv-inv-panel .plv-inv-cb')].filter(cb => cb.checked).map(cb => cb.value);
  const inv = document.getElementById('plr-inv');
  if (inv) inv.value = vals.join(', ');
  plInvPickBox();
  plInvPickSum();
}
function plInvPickSelectedBalance() {
  const bal = plInvPick.balances || new Map();
  const items = plInvPick.items || [];
  return plInvPickSelected().reduce((a, t) => a + (bal.get(agingResolveKey(t, items)) || 0), 0);
}
function plInvPickSum() {
  const el = document.getElementById('plv-inv-sum');
  const fill = document.getElementById('plv-inv-fill');
  const n = plInvPickSelected().length;
  const total = Math.round(plInvPickSelectedBalance() * 100) / 100;
  if (el) el.innerHTML = n ? `${n} ticked &middot; still owed <b>Rs ${plMoney(total)}</b>` : 'Tick the invoices this payment is for.';
  if (fill) fill.style.display = total > 0 ? '' : 'none';
}
// Ticked invoices' balance -> the party's Credit (the full amount paid off).
function plInvPickFillCredit() {
  const t = document.getElementById('plr-total');
  if (!t || t.disabled) return;
  t.value = String(Math.round(plInvPickSelectedBalance() * 100) / 100);
  plReceiptNetSync();
}
function plReceiptModeChanged() {
  const v = (document.getElementById('plr-kind') || {}).value;
  // Picking "Receipt Voucher" in the plain form switches to the paper voucher.
  if (v === 'voucher' && !document.getElementById('plv-title')) { closeModal(); openReceiptVoucherPaper(0); return; }
  const vb = document.getElementById('plr-voucher-block');
  const ob = document.getElementById('plr-other-block');
  if (vb) vb.style.display = v === 'voucher' ? '' : 'none';
  if (ob) ob.style.display = v === 'voucher' ? 'none' : '';
  const auto = document.getElementById('plr-vno-auto');
  const typed = document.getElementById('plr-vno');
  if (auto) auto.style.display = v === 'voucher' ? '' : 'none';
  if (typed) typed.style.display = v === 'voucher' ? 'none' : '';
  const refLabel = document.getElementById('plr-ref-label');
  if (refLabel) refLabel.innerHTML = v === 'voucher'
    ? 'Particular <span style="font-weight:400;color:var(--text2);">(cheque no., bank slip)</span>'
    : 'Reason / reference * <span style="font-weight:400;color:var(--text2);">(CPR no., or why)</span>';
  plVoucherNoPreview();
}
// Receipt vouchers are numbered by the app: CRV-27-0001 (cash) / BRV-27-0001
// (bank) - prefix, financial year (July-June), running number.
let plEditingReceipt = null;
function plVoucherFy(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ''));
  const y = m ? +m[1] : new Date().getFullYear();
  const mo = m ? +m[2] : new Date().getMonth() + 1;
  return String((mo >= 7 ? y + 1 : y) % 100).padStart(2, '0');
}
function plVoucherNoPreview() {
  const el = document.getElementById('plr-vno-auto');
  if (!el) return;
  const code = (document.getElementById('plr-bank') || {}).value || '';
  const date = (document.getElementById('plr-date') || {}).value || '';
  const acct = plAccounts().find(a => a.code === code);
  // The paper voucher's title and the bank line's Account Code follow the account picked.
  const title = document.getElementById('plv-title');
  if (title) title.textContent = acct ? (acct.cash ? 'Cash Receipts Voucher' : 'Bank Receipts Voucher') : 'Receipts Voucher';
  const bc = document.getElementById('plv-bank-code');
  if (bc) bc.textContent = acct ? acct.code : '';
  const r = plEditingReceipt;
  if (r && plIsVoucher(r) && r.voucher_no && (!acct || !!acct.cash === (r.kind === 'cash'))) {
    el.innerHTML = esc(r.voucher_no);
    return;
  }
  if (!acct) {
    // Kept short (hint in the tooltip) so a new voucher's header is laid out
    // exactly like a saved one's.
    el.innerHTML = `<span title="CRV for Cash in Hand, BRV for a bank - the number shows once the account is picked" style="color:#888;">CRV / BRV-&hellip;</span>`;
    return;
  }
  // Show the number this voucher is about to get. The server hands the real
  // one out at save time; if someone else saves first, the saved notice
  // shows the number it actually got.
  const kind = acct.cash ? 'cash' : 'bank';
  const prefix = `${acct.cash ? 'CRV' : 'BRV'}-${plVoucherFy(date)}`;
  el.innerHTML = `${esc(prefix)}-&hellip;`;
  const ticket = ++plVoucherPeekTicket;
  api('GET', `/api/party-receipts/next-voucher-no?kind=${kind}&date=${encodeURIComponent(date || localDateISO())}`)
    .then(res => {
      if (ticket !== plVoucherPeekTicket || !el.isConnected || !res || !res.voucher_no) return;
      el.innerHTML = esc(res.voucher_no);
    })
    .catch(() => {});
}
let plVoucherPeekTicket = 0;
function plReceiptNetSync() {
  const total = Number((document.getElementById('plr-total') || {}).value || 0);
  const tax = Number((document.getElementById('plr-tax') || {}).value || 0);
  const any = total > 0 || tax > 0;
  const money2 = (n) => (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  // Bank Debit = what actually came in; Debit total (bank + tax) = Credit (party) = Total.
  set('plr-net', any ? money2(total - tax) : '—');
  set('plv-total-show', total > 0 ? money2(total) : '—');
  set('plv-dr-total', any ? money2(total) : '—');
  set('plv-cr-total', total > 0 ? money2(total) : '—');
  const w = document.getElementById('plv-words');
  if (w) w.textContent = total - tax > 0 ? plAmountWords(total - tax) : '';   // never "Zero Only"
}
async function savePartyReceipt(id, printAfter) {
  const val = (x) => ((document.getElementById(x) || {}).value || '').trim();
  const mode = val('plr-kind');
  const isVoucher = mode === 'voucher';
  const body = { company: val('plr-company'), entry_date: val('plr-date'), voucher_no: mode === 'voucher' ? '' : val('plr-vno'),
    reference: val('plr-ref'), notes: val('plr-notes') };
  if (!body.company) { await alertDialog({ title: 'Pick the party (company)', kind: 'warn' }); return; }
  if (!body.entry_date) { await alertDialog({ title: 'Pick the date', kind: 'warn' }); return; }
  if (body.entry_date > localDateISO()) { await alertDialog({ title: 'The date is in the future', kind: 'warn' }); return; }
  if (isVoucher) {
    const bank = val('plr-bank');
    const total = Number(val('plr-total').replace(/,/g, ''));
    const tax = Number(val('plr-tax').replace(/,/g, '') || 0);
    if (!bank) { await alertDialog({ title: 'Pick the account it was received into', message: 'Cash in Hand or one of the banks.', kind: 'warn' }); return; }
    if (!Number.isFinite(total) || total <= 0) { await alertDialog({ title: 'Enter the Total', kind: 'warn' }); return; }
    if (!Number.isFinite(tax) || tax < 0 || tax > total) { await alertDialog({ title: 'Tax Deducted must be between 0 and the Total', kind: 'warn' }); return; }
    Object.assign(body, { kind: (plAccounts().find(a => a.code === bank) || {}).cash ? 'cash' : 'bank', bank_code: bank, amount: total - tax, tax_deducted: tax, invoice_nos: val('plr-inv') });
  } else {
    const amt = Number(val('plr-amount').replace(/,/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) { await alertDialog({ title: 'Enter the amount', message: 'A number above 0.', kind: 'warn' }); return; }
    if (!body.reference) { await alertDialog({ title: 'Give the reason / reference', message: 'A Credit Note, Debit Note or Tax deducted entry must say why (e.g. the CPR no.).', kind: 'warn' }); return; }
    Object.assign(body, { kind: mode, amount: amt, tax_deducted: 0, bank_code: '', invoice_nos: '' });
  }
  showSaving(true);
  try {
    const saved = id ? await api('PUT', `/api/party-receipts/${id}`, body)
                     : await api('POST', '/api/party-receipts', body);
    await loadPartyLedgerData();
    closeModal();
    renderPartyLedger();
    notify(id ? 'Saved' : (isVoucher ? `Receipt voucher ${saved && saved.voucher_no ? saved.voucher_no + ' ' : ''}posted to the ledger` : 'Entry added'));
    // Save & Print: print the voucher as saved (with its number).
    if (printAfter && saved && saved.id) printPartyVoucher(saved.id);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Rupees in words, the way vouchers here write them (crore / lakh).
function plAmountWords(n) {
  n = Math.round((+n || 0) * 100) / 100;
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
    'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x) => x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
  const three = (x) => (x >= 100 ? ones[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
  let rupees = Math.floor(n);
  const paisa = Math.round((n - rupees) * 100);
  if (!rupees && !paisa) return 'Zero Only';
  const parts = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push((crore >= 1000 ? plAmountWords(crore).replace(/ Only$/, '') : three(crore)) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thousand) parts.push(two(thousand) + ' Thousand');
  if (rupees) parts.push(three(rupees));
  return (parts.join(' ') || 'Zero') + (paisa ? ' and ' + two(paisa) + ' Paisa' : '') + ' Only';
}
// The printed voucher, laid out like the office's paper Cash / Bank
// Receipts Voucher: our receiving account at the top (debited), the party
// in the body (credited) with the Total, then Tax Deducted and Net Receipt.
function printPartyVoucher(id) {
  const r = (((partyLedgerState.data || {}).receipts) || []).find(x => x.id === id);
  if (!r) { notify('Voucher not found.'); return; }
  const acct = plAccounts().find(a => a.code === String(r.bank_code || '')) || { code: r.bank_code || '', name: '' };
  const isCash = r.kind === 'cash' || !!acct.cash;
  const taxAcct = plTaxAccount();
  const net = +r.amount || 0, tax = +r.tax_deducted || 0, total = net + tax;
  const money = (n) => (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const b = 'border:1px solid #000;';
  const particular = [r.reference, r.notes].filter(Boolean).join(' · ');
  // Double entry: bank / cash Debit (what came in) + tax Debit = party Credit.
  const lines = [
    { code: acct.code, head: acct.name, dr: net, cr: 0 },
    ...(tax > 0 ? [{ code: taxAcct ? taxAcct.code : '', head: taxAcct ? taxAcct.name : PL_TAX_DEFAULT_NAME, dr: tax, cr: 0 }] : []),
  ];
  const area = document.getElementById('print-area');
  area.innerHTML = `
    <style>@media print { @page { size: A4 portrait; margin: 0.5in; } }</style>
    <div style="font-family:'Times New Roman',Times,serif;color:#000;width:100%;">
      <div style="text-align:center;font-size:24pt;font-weight:bold;letter-spacing:0.5px;">SUPREME ART (PVT) LTD.</div>
      <div style="text-align:center;font-size:9.5pt;margin-top:2px;">Plot # 148-B, Industrial Estate, Jamrud Road, Hayatabad, Peshawar &nbsp; NTN # 7226736-6</div>
      <div style="text-align:center;font-size:16pt;font-style:italic;text-decoration:underline;margin:10px 0 14px;">${isCash ? 'Cash' : 'Bank'} Receipts Voucher</div>
      <table style="width:100%;font-size:11pt;margin-bottom:8px;border-collapse:collapse;">
        <tr>
          <td style="width:60%;"></td>
          <td style="padding:2px 0;">Voucher #</td><td style="padding:2px 0 2px 10px;font-weight:bold;">${esc(r.voucher_no || '')}</td>
        </tr>
        <tr>
          <td style="padding:2px 0;">Received from: &nbsp;<b>${esc(r.company)}</b></td>
          <td style="padding:2px 0;">Date</td><td style="padding:2px 0 2px 10px;font-weight:bold;">${esc(fmtDMY(r.entry_date))}</td>
        </tr>
      </table>
      <table style="width:100%;border-collapse:collapse;font-size:11pt;">
        <tr>
          <th style="${b}padding:5px;width:14%;">Account<br>Code</th>
          <th style="${b}padding:5px;">Head of Account</th>
          <th style="${b}padding:5px;width:19%;">Debit<br>Rs.</th>
          <th style="${b}padding:5px;width:19%;">Credit<br>Rs.</th>
        </tr>
        ${lines.map(l => `<tr>
          <td style="${b}padding:6px;text-align:center;">${esc(l.code)}</td>
          <td style="${b}padding:6px;">${esc(l.head)}</td>
          <td style="${b}padding:6px;text-align:right;">${money(l.dr)}</td>
          <td style="${b}padding:6px;"></td>
        </tr>`).join('')}
        <tr style="height:260px;vertical-align:top;">
          <td style="${b}padding:6px;"></td>
          <td style="${b}padding:6px;">${r.invoice_nos ? `<div style="font-size:10pt;">Against invoice no = ${esc(r.invoice_nos)}</div>` : ''}</td>
          <td style="${b}padding:6px;"></td>
          <td style="${b}padding:6px;text-align:right;">${money(total)}</td>
        </tr>
        <tr>
          <td style="border-left:1px solid #000;border-bottom:1px solid #000;"></td>
          <td style="${b}padding:5px;text-align:right;font-weight:bold;">Total</td>
          <td style="${b}padding:5px;text-align:right;font-weight:bold;">${money(total)}</td>
          <td style="${b}padding:5px;text-align:right;font-weight:bold;">${money(total)}</td>
        </tr>
      </table>
      <div style="margin-top:14px;font-size:11pt;"><b>Rupees:</b> <span style="border-bottom:1px solid #000;padding:0 6px;">${net > 0 ? esc(plAmountWords(net)) : ''}</span></div>
      <div style="margin-top:10px;font-size:11pt;"><b>Particular:</b> <span style="border-bottom:1px solid #000;padding:0 6px;">${esc(particular)}</span></div>
      <table style="width:100%;margin-top:60px;font-size:10.5pt;text-align:center;">
        <tr>
          <td style="width:25%;"><div style="border-top:1px solid #000;margin:0 12px;padding-top:3px;">Prepared By</div></td>
          <td style="width:25%;"><div style="border-top:1px solid #000;margin:0 12px;padding-top:3px;">Checked By</div></td>
          <td style="width:25%;"><div style="border-top:1px solid #000;margin:0 12px;padding-top:3px;">Approved By</div></td>
          <td style="width:25%;"><div style="border-top:1px solid #000;margin:0 12px;padding-top:3px;">Received By</div></td>
        </tr>
      </table>
    </div>`;
  setTimeout(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); }, 250);
}
async function deletePartyReceipt(id) {
  const ok = await confirmDialog({ title: 'Delete this receipt?', message: 'It comes off the company\'s ledger. The deletion is kept in the audit log.', danger: true, confirmText: 'Delete' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/party-receipts/${id}`);
    await loadPartyLedgerData();
    closeModal();
    renderPartyLedger();
    notify('Receipt deleted');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// ── Opening balance ──
function openPartyOpeningModal() {
  const company = partyLedgerState.company;
  if (!plCanEnter() || !company) return;
  const o = ((partyLedgerState.data || {}).openings || []).find(x => partyKey(x.company) === partyKey(company)) || null;
  const amt = o ? +o.amount : 0;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px;">
    <h2>Opening Balance</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;"><b style="color:var(--text);">${esc(company)}</b><br>The balance at the START of the date below, as your accounts system shows it. Entries dated before it are treated as already inside this figure.</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">As of *</label><input type="date" id="plo-date" value="${esc(o ? o.as_of : localDateISO())}"></div>
      <div class="form-group"><label class="form-label">Amount (Rs) *</label><input type="number" id="plo-amount" min="0" step="any" value="${o ? esc(String(Math.abs(amt))) : ''}"></div>
      <div class="form-group"><label class="form-label">Side</label>
        <select id="plo-side"><option value="dr"${amt >= 0 ? ' selected' : ''}>Dr (they owe us)</option><option value="cr"${amt < 0 ? ' selected' : ''}>Cr (we owe them)</option></select></div>
    </div>
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="plo-notes" value="${esc(o ? (o.notes || '') : '')}"></div>
    <div class="modal-actions">
      ${o ? `<button class="btn btn-danger" style="margin-right:auto;" onclick="savePartyOpening(true)">Remove</button>` : ''}
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="savePartyOpening(false)">Save</button>
    </div>
  </div>`);
}
async function savePartyOpening(remove) {
  const company = partyLedgerState.company;
  const val = (x) => ((document.getElementById(x) || {}).value || '').trim();
  let body;
  if (remove) {
    const ok = await confirmDialog({ title: 'Remove the opening balance?', message: 'The ledger will start from zero again.', danger: true, confirmText: 'Remove' });
    if (!ok) return;
    body = { company, amount: '' };
  } else {
    const n = Number(val('plo-amount').replace(/,/g, ''));
    if (!val('plo-date')) { await alertDialog({ title: 'Pick the as-of date', kind: 'warn' }); return; }
    if (!Number.isFinite(n) || val('plo-amount') === '') { await alertDialog({ title: 'Enter the amount', kind: 'warn' }); return; }
    body = { company, as_of: val('plo-date'), amount: val('plo-side') === 'cr' ? -Math.abs(n) : Math.abs(n), notes: val('plo-notes') };
  }
  showSaving(true);
  try {
    await api('PUT', '/api/party-openings', body);
    await loadPartyLedgerData();
    closeModal();
    renderPartyLedger();
    notify(remove ? 'Opening balance removed' : 'Opening balance saved');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// ── Print / Excel ──
function partyLedgerPeriodText(from, to) {
  return (from || to) ? `Period from : ${fmtDMY(from) || '(start)'} To ${fmtDMY(to) || fmtDMY(localDateISO())}` : 'Period : All time';
}
function plPlainParticulars(e) {
  if (e.type === 'rcpt') {
    const r = e.receipt;
    if (plIsVoucher(r)) return r.reference || '';   // voucher lines: the Particular only
    const inv = r.invoice_nos ? `against invoice no = ${r.invoice_nos}` : '';
    if (e.taxPart) return ['Tax deducted at source', inv].filter(Boolean).join(' · ');
    const head = PARTY_KIND_LABELS[r.kind] || r.kind;
    return [head, r.reference, inv, r.notes].filter(Boolean).join(' · ');
  }
  const l = e.line;
  return [l.noInvoice ? 'delivery (no invoice no. yet)' : `invoice no = ${l.invoice}`,
          l.jobIds.map(id => 'E-' + id).join(' '), l.missingRate ? 'NO RATE - amount missing' : ''].filter(Boolean).join(' · ');
}
function printPartyLedger() {
  const s = partyLedgerState;
  const invoices = partyLedgerInvoices();
  const { from, to } = periodToDateRange(s.period, s.from, s.to);
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;white-space:nowrap;"';
  let table, scope;
  if (s.company) {
    const L = partyLedgerFor(s.company, invoices, from, to);
    scope = `Party ledger · ${s.company}`;
    table = `<table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;">
      <tr style="background:#f7f1ea;"><th ${tdL}>V-No</th><th ${tdL}>Date</th><th ${tdL}>Particulars</th><th ${tdR}>Debit</th><th ${tdR}>Credit</th><th ${tdR}>Balance</th></tr>
      <tr><td ${tdL}></td><td ${tdL}>${esc(fmtDMY(L.openingDate))}</td><td ${tdL}><b>Opening balance</b></td><td ${tdR}></td><td ${tdR}></td><td ${tdR}><b>${plBalance(L.openingBal)}</b></td></tr>
      ${L.lines.map(e => `<tr><td ${tdL}>${esc(e.vno)}</td><td ${tdL}>${esc(fmtDMY(e.date))}</td><td ${tdL}>${esc(plPlainParticulars(e))}</td><td ${tdR}>${e.debit ? plMoney(e.debit) : '-'}</td><td ${tdR}>${e.credit ? plMoney(e.credit) : '-'}</td><td ${tdR}>${plBalance(e.balance)}</td></tr>`).join('')}
      <tr style="background:#eee;font-weight:bold;"><td ${tdL} colspan="3">Total · closing balance</td><td ${tdR}>${plMoney(L.totalDr)}</td><td ${tdR}>${plMoney(L.totalCr)}</td><td ${tdR}>${plBalance(L.closing)}</td></tr>
    </table>`;
  } else {
    const rows = partyLedgerSummaryRows(invoices, from, to);
    if (!rows.length) { notify('Nothing to print.'); return; }
    scope = 'Party ledger · all companies';
    table = `<table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;">
      <tr style="background:#f7f1ea;"><th ${tdL}>Company</th><th ${tdR}>Opening</th><th ${tdR}>Invoiced (Dr)</th><th ${tdR}>Received (Cr)</th><th ${tdR}>Closing Balance</th></tr>
      ${rows.map(r => `<tr><td ${tdL}>${esc(r.company)}</td><td ${tdR}>${plBalance(r.openingBal)}</td><td ${tdR}>${plMoney(r.totalDr)}</td><td ${tdR}>${plMoney(r.totalCr)}</td><td ${tdR}>${plBalance(r.closing)}</td></tr>`).join('')}
    </table>`;
  }
  const area = document.getElementById('print-area');
  area.innerHTML = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({ title: 'LEDGER REPORT', scope, dateText: partyLedgerPeriodText(from, to), note: `Generated: ${fmtDMYT12(new Date())}` })}</div>
      ${table}
    </div>`;
  reportPrintPrepare(area, 'portrait');
  setTimeout(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); }, 300);
}
async function exportPartyLedger() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const s = partyLedgerState;
  const invoices = partyLedgerInvoices();
  const { from, to } = periodToDateRange(s.period, s.from, s.to);
  let header, aoa, scope, sheet;
  if (s.company) {
    const L = partyLedgerFor(s.company, invoices, from, to);
    header = ['V-No', 'Date', 'Particulars', 'Debit', 'Credit', 'Balance', 'Dr/Cr'];
    aoa = reportExcelAoa(header);
    const r2 = (n) => Math.round((+n || 0) * 100) / 100;
    aoa.push(['', fmtDMY(L.openingDate), 'Opening balance', '', '', r2(Math.abs(L.openingBal)), L.openingBal >= 0 ? 'Dr' : 'Cr']);
    L.lines.forEach(e => aoa.push([e.vno, fmtDMY(e.date), plPlainParticulars(e), e.debit ? r2(e.debit) : '', e.credit ? r2(e.credit) : '', r2(Math.abs(e.balance)), e.balance >= 0 ? 'Dr' : 'Cr']));
    aoa.push(['', '', 'Total · closing balance', r2(L.totalDr), r2(L.totalCr), r2(Math.abs(L.closing)), L.closing >= 0 ? 'Dr' : 'Cr']);
    scope = `Party ledger · ${s.company}`;
    sheet = s.company;
  } else {
    const rows = partyLedgerSummaryRows(invoices, from, to);
    if (!rows.length) { notify('Nothing to export.'); return; }
    header = ['Company', 'Opening', 'Invoiced (Dr)', 'Received (Cr)', 'Closing Balance', 'Dr/Cr'];
    aoa = reportExcelAoa(header);
    rows.forEach(r => aoa.push([r.company, Math.round(r.openingBal * 100) / 100, Math.round(r.totalDr * 100) / 100, Math.round(r.totalCr * 100) / 100, Math.round(Math.abs(r.closing) * 100) / 100, r.closing >= 0 ? 'Dr' : 'Cr']));
    scope = 'Party ledger · all companies';
    sheet = 'All companies';
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, { title: 'LEDGER REPORT', scope, dateText: partyLedgerPeriodText(from, to) });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheet).replace(/[:\\\/?*\[\]]/g, '-').slice(0, 31));
  XLSX.writeFile(wb, `supreme-art-ledger-${String(sheet).replace(/\s+/g, '-').toLowerCase()}-${localDateISO()}.xlsx`);
  notify('Exported!');
}

// ── Aging Report ─────────────────────────────────────────────────
// Every company's unpaid invoices, by age. An invoice is due 30 days after
// its invoice date (owner, 2026-09-27). Payments are matched to invoices
// the standard way ("cash application", as SAP / Dynamics do it):
//   1. first to the invoices the voucher names (Against invoice no(s)),
//   2. whatever is left pays the OLDEST unpaid invoices first (FIFO).
// Tax deducted and Credit Notes / JVs pay invoices off the same way; a
// Debit Note is a new amount owed; the opening balance is the oldest item.
// The unpaid balances minus any unapplied (advance) money always equal the
// Party Ledger's closing balance for the same date.
const AGING_DUE_DAYS = 30;
const AGING_BUCKETS = [
  { key: 'current', label: 'Not yet due',          short: 'Not yet due', min: -Infinity, max: 0,  color: '#166534', bg: '#dcfce7' },
  { key: 'd30',     label: '1–30 days overdue',    short: '1–30',        min: 1,         max: 30, color: '#854d0e', bg: '#fef9c3' },
  { key: 'd60',     label: '31–60 days overdue',   short: '31–60',       min: 31,        max: 60, color: '#9a3412', bg: '#ffedd5' },
  { key: 'd90',     label: '61–90 days overdue',   short: '61–90',       min: 61,        max: 90, color: '#991b1b', bg: '#fee2e2' },
  { key: 'd90p',    label: 'Over 90 days overdue', short: '90+',         min: 91,        max: Infinity, color: '#ffffff', bg: '#991b1b' },
];
const agingState = { company: '', asOf: '', bucket: '', lineRefs: [], companies: [] };
function agingUtc(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); }
function agingDays(fromIso, toIso) { return Math.round((agingUtc(toIso) - agingUtc(fromIso)) / 86400000); }
function agingAddDays(iso, n) { return new Date(agingUtc(iso) + n * 86400000).toISOString().slice(0, 10); }
function agingBucketOf(overdue) { return AGING_BUCKETS.find(b => overdue >= b.min && overdue <= b.max) || AGING_BUCKETS[0]; }
// "822, 823" / "822 & 823" / "822 and 823" -> ['822', '823']. A space alone
// does not split: "INV 822" is one number.
function agingInvoiceTokens(text) {
  return String(text || '').split(/[,;&\n]|\band\b/i).map(t => t.trim()).filter(Boolean);
}
// A typed invoice number -> the key of one of these invoice items ('' if
// none). Hand-typed "INV-823" against invoice "823" matches on the digits,
// but only when exactly one invoice has them.
function agingResolveKey(text, items) {
  const key = invoiceMatchKey(text);
  if (!key) return '';
  if (items.some(it => it.key === key)) return key;
  if (!/\d/.test(key)) return '';
  const digits = key.replace(/\D/g, '');
  const keys = new Set(items.filter(it => it.key && it.key.replace(/\D/g, '') === digits).map(it => it.key));
  return keys.size === 1 ? [...keys][0] : '';
}
// One company's aging as of a date. opts.excludeReceiptId leaves one
// receipt out (the voucher being edited, so its own invoices show unpaid).
function partyAgingFor(company, invoices, asOf, opts) {
  const o = opts || {};
  const d = partyLedgerState.data || {};
  const k = partyKey(company);
  const opening = (d.openings || []).find(x => partyKey(x.company) === k) || null;
  const since = opening ? String(opening.as_of || '') : '';
  // Same window as the ledger: entries before the opening's date are inside it.
  const inRange = (dt) => !!dt && dt <= asOf && (!since || dt >= since);
  const items = [];
  const credits = [];
  let undated = 0;
  for (const l of invoices) {
    if (partyKey(l.company) !== k) continue;
    if (!l.date) { undated++; continue; }
    if (!inRange(l.date)) continue;
    items.push({ type: 'inv', date: l.date, key: l.noInvoice ? '' : invoiceMatchKey(l.invoice), label: l.noInvoice ? '' : l.invoice,
      amount: +l.debit || 0, line: l, missingRate: !!l.missingRate, allocs: [] });
  }
  for (const r of (d.receipts || [])) {
    if (partyKey(r.company) !== k || (o.excludeReceiptId && r.id === o.excludeReceiptId)) continue;
    const dt = String(r.entry_date || '');
    if (!inRange(dt)) continue;
    const amt = (+r.amount || 0) + (+r.tax_deducted || 0);
    if (!(amt > 0)) continue;
    if (PARTY_DEBIT_KINDS.has(r.kind)) {
      items.push({ type: 'dn', date: dt, key: '', label: 'Debit Note ' + (r.voucher_no || r.reference || ''), amount: amt, receipt: r, allocs: [] });
    } else {
      credits.push({ date: dt, id: r.id, left: amt, receipt: r, named: agingInvoiceTokens(r.invoice_nos) });
    }
  }
  if (opening && since && since <= asOf) {
    const oa = +opening.amount || 0;
    if (oa > 0) items.push({ type: 'opening', date: since, key: '', label: 'Opening balance', amount: oa, allocs: [] });
    else if (oa < 0) credits.push({ date: since, id: 0, left: -oa, receipt: null, named: [] });
  }
  const rank = { opening: 0, inv: 1, dn: 2 };
  items.sort((a, b) => a.date.localeCompare(b.date) || rank[a.type] - rank[b.type]
    || String(a.label).localeCompare(String(b.label), undefined, { numeric: true }));
  credits.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  items.forEach(it => { it.balance = it.amount; });
  const apply = (c, it, how) => {
    const x = Math.min(c.left, it.balance);
    if (!(x > 0.004)) return;
    c.left -= x; it.balance -= x;
    it.allocs.push({ amount: x, how, date: c.date, vno: c.receipt ? (c.receipt.voucher_no || PARTY_KIND_LABELS[c.receipt.kind] || c.receipt.kind) : 'Opening balance (Cr)' });
  };
  // 1. The invoices each voucher names.
  const unmatched = [];
  for (const c of credits) {
    for (const t of c.named) {
      const key = agingResolveKey(t, items);
      const hits = key ? items.filter(it => it.key === key) : [];
      if (!hits.length) { unmatched.push({ text: t, vno: c.receipt ? (c.receipt.voucher_no || '') : '' }); continue; }
      hits.forEach(it => { if (c.left > 0.004) apply(c, it, 'named'); });
    }
  }
  // 2. The rest pays the oldest unpaid first.
  for (const c of credits) for (const it of items) { if (!(c.left > 0.004)) break; apply(c, it, 'oldest'); }
  const r2 = (n) => Math.round(n * 100) / 100;
  const open = items.filter(it => r2(it.balance) > 0).map(it => {
    const age = agingDays(it.date, asOf);
    const overdue = age - AGING_DUE_DAYS;
    return { ...it, balance: r2(it.balance), received: r2(it.amount - it.balance), due: agingAddDays(it.date, AGING_DUE_DAYS), age, overdue, bucket: agingBucketOf(overdue) };
  });
  const totals = Object.fromEntries(AGING_BUCKETS.map(b => [b.key, 0]));
  open.forEach(it => { totals[it.bucket.key] = r2(totals[it.bucket.key] + it.balance); });
  const due = r2(open.reduce((a, it) => a + it.balance, 0));
  const unapplied = r2(credits.reduce((a, c) => a + Math.max(0, c.left), 0));
  return { company, asOf, items, open, totals, due, unapplied, net: r2(due - unapplied), undated, unmatched,
    missingRate: open.filter(it => it.missingRate).length };
}
function agingSummaryRows(invoices, asOf) {
  return agingState.companies.map((c, i) => ({ idx: i, ...partyAgingFor(c, invoices, asOf) }))
    .filter(r => r.due > 0 || r.unapplied > 0);
}
function openAgingReport() {
  const pane = document.getElementById('rt-aging-report');
  if (!pane) return;
  pane.innerHTML = `<div style="font-size:13px;color:var(--text2);padding:18px 0;">Loading the aging report…</div>`;
  partyLedgerState._loadP = loadPartyLedgerData().then(renderAgingReport);
}
function setAgingCompanyIdx(i, bucket) {
  agingState.company = i < 0 ? '' : (agingState.companies[i] || '');
  agingState.bucket = bucket || '';
  renderAgingReport();
  if (i >= 0) pageScrollTo(0);
}
function setAgingAsOf(v) { agingState.asOf = v || localDateISO(); renderAgingReport(); }
function setAgingBucket(v) { agingState.bucket = v || ''; renderAgingReport(); }
function agingBucketPill(b) {
  return `<span style="display:inline-block;background:${b.bg};color:${b.color};font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;white-space:nowrap;">${esc(b.label)}</span>`;
}
function renderAgingReport() {
  const pane = document.getElementById('rt-aging-report');
  if (!pane) return;
  const s = agingState;
  if (!s.asOf) s.asOf = localDateISO();
  const d = partyLedgerState.data || {};
  const invoices = partyLedgerInvoices();
  s.companies = partyLedgerCompanyList(invoices);
  if (s.company && !s.companies.some(c => partyKey(c) === partyKey(s.company))) s.companies.push(s.company);
  const selIdx = s.companies.findIndex(c => partyKey(c) === partyKey(s.company));
  const toolbar = `
    <div style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Company</div>
        <select class="filter" onchange="setAgingCompanyIdx(parseInt(this.value, 10))" style="min-width:240px;">
          <option value="-1"${selIdx < 0 ? ' selected' : ''}>All companies (summary)</option>
          ${s.companies.map((c, i) => `<option value="${i}"${i === selIdx ? ' selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div>
        <div class="dash-flbl">As of</div>
        <input class="filter" type="date" value="${esc(s.asOf)}" max="${esc(localDateISO())}" onchange="setAgingAsOf(this.value)">
      </div>
      ${s.company ? `<div>
        <div class="dash-flbl">Bucket</div>
        <select class="filter" onchange="setAgingBucket(this.value)">
          <option value="">All unpaid</option>
          ${AGING_BUCKETS.map(b => `<option value="${b.key}"${s.bucket === b.key ? ' selected' : ''}>${esc(b.label)}</option>`).join('')}
        </select>
      </div>` : ''}
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-sm" onclick="exportAgingReport()" title="Unpaid invoices by age - due ${AGING_DUE_DAYS} days after the invoice date; payments go to the invoices named on the voucher first, then to the oldest">Excel</button>
        <button class="btn btn-sm" onclick="printAgingReport()">Print</button>
      </div>
    </div>`;
  if (d.error) { pane.innerHTML = toolbar + `<div class="empty">Could not load: ${esc(d.error)}</div>`; return; }
  pane.innerHTML = toolbar + (s.company ? agingCompanyHtml(s.company, invoices) : agingSummaryHtml(invoices));
}
function agingSummaryHtml(invoices) {
  const s = agingState;
  const rows = agingSummaryRows(invoices, s.asOf);
  if (!rows.length) return `<div class="empty">Nothing unpaid as of ${esc(fmtDMY(s.asOf))}.</div>`;
  const anyAdv = rows.some(r => r.unapplied > 0);
  const tot = { due: 0, adv: 0, ...Object.fromEntries(AGING_BUCKETS.map(b => [b.key, 0])) };
  rows.forEach(r => { tot.due += r.due; tot.adv += r.unapplied; AGING_BUCKETS.forEach(b => { tot[b.key] += r.totals[b.key]; }); });
  const th = 'text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;font-weight:700;white-space:nowrap;';
  const td = 'padding:8px 10px;text-align:right;white-space:nowrap;';
  const cellFor = (r, b) => r.totals[b.key] > 0
    ? `<td style="${td}cursor:pointer;" title="Show ${esc(r.company)}'s invoices ${esc(b.label.toLowerCase())}" onclick="event.stopPropagation(); setAgingCompanyIdx(${r.idx}, '${b.key}')">${plMoney(r.totals[b.key])}</td>`
    : `<td style="${td}color:var(--text3);">&mdash;</td>`;
  return `<div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${rows.length} compan${rows.length === 1 ? 'y' : 'ies'} with money owed as of ${esc(fmtDMY(s.asOf))}</div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);">
        <th style="${th}text-align:left;">Company</th>
        <th style="${th}">Total Due</th>
        ${AGING_BUCKETS.map(b => `<th style="${th}background:${b.bg};color:${b.color};">${esc(b.short)}</th>`).join('')}
        ${anyAdv ? `<th style="${th}" title="Money received that is not matched to any invoice yet (paid in advance / more than invoiced)">Advance</th>` : ''}
      </tr></thead>
      <tbody>${rows.map(r => `<tr class="row-hover-red cv-summary-row" style="border-bottom:1px solid var(--border);cursor:pointer;" onclick="setAgingCompanyIdx(${r.idx})">
        <td style="padding:8px 10px;font-weight:600;">${esc(r.company)}${r.missingRate ? ` <span title="Invoices without a rate - their amounts are missing" style="background:#fee2e2;color:#991b1b;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;">${r.missingRate} no rate</span>` : ''}</td>
        <td style="${td}font-weight:700;">${plMoney(r.due)}</td>
        ${AGING_BUCKETS.map(b => cellFor(r, b)).join('')}
        ${anyAdv ? `<td style="${td}">${r.unapplied > 0 ? plMoney(r.unapplied) : '&mdash;'}</td>` : ''}
      </tr>`).join('')}</tbody>
      <tfoot><tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
        <td style="padding:8px 10px;">Total</td>
        <td style="${td}">${plMoney(tot.due)}</td>
        ${AGING_BUCKETS.map(b => `<td style="${td}">${tot[b.key] > 0 ? plMoney(tot[b.key]) : '&mdash;'}</td>`).join('')}
        ${anyAdv ? `<td style="${td}">${plMoney(tot.adv)}</td>` : ''}
      </tr></tfoot>
    </table></div>`;
}
function agingItemTitle(it) {
  if (it.type === 'opening') return 'Opening balance';
  if (it.type === 'dn') return it.label;
  return it.line.noInvoice ? 'delivery (no invoice no. yet)' : it.label;
}
// "CRV-27-0002 on 26/09/2026: 100,000 (named on the voucher)" - how an invoice got paid.
function agingAllocText(it) {
  return it.allocs.map(a => `${a.vno} on ${fmtDMY(a.date)}: ${plMoney(a.amount)} (${a.how === 'named' ? 'named on the voucher' : 'oldest first'})`).join('\n');
}
function agingCompanyHtml(company, invoices) {
  const s = agingState;
  const A = partyAgingFor(company, invoices, s.asOf);
  const shown = A.open.filter(it => !s.bucket || it.bucket.key === s.bucket);
  s.lineRefs = [];
  const tdR = 'padding:7px 10px;text-align:right;white-space:nowrap;';
  const th = 'text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;white-space:nowrap;';
  const notes = [];
  if (A.unapplied > 0) notes.push(`<b>${plMoney(A.unapplied)}</b> received is not matched to any invoice (paid in advance, or more than invoiced) &mdash; net owed <b>${plBalance(A.net)}</b>.`);
  if (A.unmatched.length) notes.push(`<span style="color:#991b1b;">Voucher${A.unmatched.length === 1 ? '' : 's'} naming an invoice this company doesn't have: ${A.unmatched.map(u => `${esc(u.vno || 'entry')} &rarr; &ldquo;${esc(u.text)}&rdquo;`).join(', ')} &mdash; that money went to the oldest invoices instead.</span>`);
  if (A.missingRate) notes.push(`<span style="color:#991b1b;">${A.missingRate} invoice${A.missingRate === 1 ? ' has' : 's have'} a delivery with no rate &mdash; set it in the Sale Report or the amount due is short.</span>`);
  if (A.undated) notes.push(`<span style="color:#991b1b;">${A.undated} Waste of Board sale${A.undated === 1 ? '' : 's'} with no readable date left out.</span>`);
  const chips = AGING_BUCKETS.map(b => `<button type="button" onclick="setAgingBucket('${s.bucket === b.key ? '' : b.key}')" title="${s.bucket === b.key ? 'Show all unpaid' : 'Show only ' + esc(b.label.toLowerCase())}"
      style="border:2px solid ${s.bucket === b.key ? b.color : 'transparent'};background:${b.bg};color:${b.color};border-radius:10px;padding:6px 12px;cursor:pointer;text-align:left;font:inherit;">
      <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;">${esc(b.label)}</div>
      <div style="font-size:15px;font-weight:700;">${A.totals[b.key] > 0 ? plMoney(A.totals[b.key]) : '&mdash;'}</div>
    </button>`).join('');
  const body = shown.map(it => {
    const idx = it.type === 'inv' ? s.lineRefs.push(it.line) - 1 : -1;
    const click = idx >= 0 ? ` onclick="plOpenInvoiceInSaleReport(${idx}, 'aging')" title="Show ${it.line.noInvoice ? 'this delivery' : 'invoice ' + esc(it.label)} in the Sale Report" style="cursor:pointer;border-bottom:1px solid var(--border);"` : ` style="border-bottom:1px solid var(--border);"`;
    const jobsHtml = it.type === 'inv' ? it.line.jobIds.map(id => `<span class="plv-link" onclick="event.stopPropagation(); openEdit(${id})" title="Open the job card E-${id}">E-${id}</span>`).join(' ') : '';
    const head = it.type === 'inv' && !it.line.noInvoice
      ? `<span style="text-decoration:underline;text-underline-offset:2px;font-weight:600;">${esc(it.label)}</span>`
      : `<span style="font-weight:600;">${esc(agingItemTitle(it))}</span>`;
    return `<tr class="row-hover-red${idx >= 0 ? ' cv-summary-row' : ''}"${click}>
      <td style="padding:7px 10px;white-space:nowrap;">${head}${it.missingRate ? ' <span title="A delivery on this invoice has no rate, so its amount is missing" style="background:#fee2e2;color:#991b1b;font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;">no rate</span>' : ''}${it.type === 'inv' && it.line.source === 'waste' ? ' <span style="font-size:10px;color:var(--text2);">(Waste of Board)</span>' : ''}</td>
      <td style="padding:7px 10px;white-space:nowrap;">${esc(fmtDMY(it.date))}</td>
      <td style="padding:7px 10px;white-space:nowrap;">${esc(fmtDMY(it.due))}</td>
      <td style="padding:7px 10px;font-size:12px;">${jobsHtml}${it.type === 'inv' && it.line.names.length ? `<div style="font-size:11px;color:var(--text2);">${esc(it.line.names.join(' / '))}</div>` : ''}</td>
      <td style="${tdR}">${plMoney(it.amount)}</td>
      <td style="${tdR}"${it.allocs.length ? ` title="${esc(agingAllocText(it))}"` : ''}>${it.received > 0 ? `<span style="border-bottom:1px dotted var(--text2);">${plMoney(it.received)}</span>` : '&mdash;'}</td>
      <td style="${tdR}font-weight:700;">${plMoney(it.balance)}</td>
      <td style="${tdR}">${it.age}</td>
      <td style="${tdR}">${it.overdue > 0 ? it.overdue : '&mdash;'}</td>
      <td style="padding:7px 10px;">${agingBucketPill(it.bucket)}</td>
    </tr>`;
  }).join('');
  const shownTotal = shown.reduce((a, it) => a + it.balance, 0);
  return `<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
      <div style="font-size:17px;font-weight:700;">${esc(company)}</div>
      <div style="font-size:12px;color:var(--text2);">as of ${esc(fmtDMY(s.asOf))} &middot; ${A.open.length} unpaid &middot; total due <b style="color:var(--text);">${plMoney(A.due)}</b></div>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="setAgingCompanyIdx(-1)">All companies</button>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">${chips}</div>
    ${notes.length ? `<div style="font-size:12px;color:var(--text2);margin-bottom:8px;line-height:1.6;">${notes.join('<br>')}</div>` : ''}
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);">
        <th style="${th}">Invoice No</th><th style="${th}">Invoice Date</th><th style="${th}">Due Date</th><th style="${th}">Jobs</th>
        <th style="${th}text-align:right;">Invoice Amount</th><th style="${th}text-align:right;" title="Hover a figure to see which vouchers paid it">Received</th>
        <th style="${th}text-align:right;">Balance</th><th style="${th}text-align:right;">Days Old</th><th style="${th}text-align:right;">Days Overdue</th><th style="${th}">Bucket</th>
      </tr></thead>
      <tbody>${body || `<tr><td colspan="10" style="padding:16px;text-align:center;color:var(--text3);font-style:italic;">${A.open.length ? 'No invoices in this bucket.' : 'Nothing unpaid as of this date.'}</td></tr>`}</tbody>
      ${shown.length ? `<tfoot><tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
        <td colspan="6" style="padding:8px 10px;text-align:right;">${s.bucket ? esc((AGING_BUCKETS.find(b => b.key === s.bucket) || {}).label || '') + ' &middot; ' : ''}Total balance</td>
        <td style="${tdR}">${plMoney(shownTotal)}</td><td colspan="3"></td>
      </tr></tfoot>` : ''}
    </table></div>`;
}
function agingRowsForExport() {
  const s = agingState;
  const invoices = partyLedgerInvoices();
  if (s.company) {
    const A = partyAgingFor(s.company, invoices, s.asOf);
    return { company: A, rows: A.open.filter(it => !s.bucket || it.bucket.key === s.bucket) };
  }
  return { summary: agingSummaryRows(invoices, s.asOf) };
}
function agingScopeText() {
  const s = agingState;
  const b = s.bucket ? AGING_BUCKETS.find(x => x.key === s.bucket) : null;
  return s.company ? `Aging · ${s.company}${b ? ' · ' + b.label : ''}` : 'Aging · all companies';
}
function printAgingReport() {
  const s = agingState;
  const X = agingRowsForExport();
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;white-space:nowrap;"';
  let table;
  if (X.company) {
    if (!X.rows.length) { notify('Nothing to print.'); return; }
    table = `<table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;">
      <tr style="background:#f7f1ea;"><th ${tdL}>Invoice No</th><th ${tdL}>Invoice Date</th><th ${tdL}>Due Date</th><th ${tdL}>Jobs</th><th ${tdR}>Invoice Amount</th><th ${tdR}>Received</th><th ${tdR}>Balance</th><th ${tdR}>Days Old</th><th ${tdR}>Overdue</th><th ${tdL}>Bucket</th></tr>
      ${X.rows.map(it => `<tr><td ${tdL}>${esc(agingItemTitle(it))}</td><td ${tdL}>${esc(fmtDMY(it.date))}</td><td ${tdL}>${esc(fmtDMY(it.due))}</td><td ${tdL}>${it.type === 'inv' ? esc(it.line.jobIds.map(id => 'E-' + id).join(' ')) : ''}</td><td ${tdR}>${plMoney(it.amount)}</td><td ${tdR}>${it.received > 0 ? plMoney(it.received) : '-'}</td><td ${tdR}><b>${plMoney(it.balance)}</b></td><td ${tdR}>${it.age}</td><td ${tdR}>${it.overdue > 0 ? it.overdue : '-'}</td><td ${tdL}>${esc(it.bucket.label)}</td></tr>`).join('')}
      <tr style="background:#eee;font-weight:bold;"><td ${tdL} colspan="6">Total balance</td><td ${tdR}>${plMoney(X.rows.reduce((a, it) => a + it.balance, 0))}</td><td ${tdL} colspan="3"></td></tr>
    </table>
    <table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;margin-top:8px;"><tr>${AGING_BUCKETS.map(b => `<td ${tdL}><b>${esc(b.label)}</b><br>${plMoney(X.company.totals[b.key])}</td>`).join('')}<td ${tdL}><b>Total due</b><br>${plMoney(X.company.due)}</td></tr></table>`;
  } else {
    if (!X.summary.length) { notify('Nothing to print.'); return; }
    const t = (k) => X.summary.reduce((a, r) => a + (k === 'due' ? r.due : r.totals[k]), 0);
    table = `<table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;">
      <tr style="background:#f7f1ea;"><th ${tdL}>Company</th><th ${tdR}>Total Due</th>${AGING_BUCKETS.map(b => `<th ${tdR}>${esc(b.short)}</th>`).join('')}</tr>
      ${X.summary.map(r => `<tr><td ${tdL}>${esc(r.company)}</td><td ${tdR}><b>${plMoney(r.due)}</b></td>${AGING_BUCKETS.map(b => `<td ${tdR}>${r.totals[b.key] > 0 ? plMoney(r.totals[b.key]) : '-'}</td>`).join('')}</tr>`).join('')}
      <tr style="background:#eee;font-weight:bold;"><td ${tdL}>Total</td><td ${tdR}>${plMoney(t('due'))}</td>${AGING_BUCKETS.map(b => `<td ${tdR}>${plMoney(t(b.key))}</td>`).join('')}</tr>
    </table>`;
  }
  const area = document.getElementById('print-area');
  area.innerHTML = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({ title: 'AGING REPORT', scope: agingScopeText(), dateText: `As of ${fmtDMY(s.asOf)} · due ${AGING_DUE_DAYS} days after invoice date`, note: `Generated: ${fmtDMYT12(new Date())}` })}</div>
      ${table}
    </div>`;
  reportPrintPrepare(area, X.company ? 'landscape' : 'portrait');
  setTimeout(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); }, 300);
}
async function exportAgingReport() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const s = agingState;
  const X = agingRowsForExport();
  const r2 = (n) => Math.round((+n || 0) * 100) / 100;
  let header, aoa, sheet;
  if (X.company) {
    if (!X.rows.length) { notify('Nothing to export.'); return; }
    header = ['Invoice No', 'Invoice Date', 'Due Date', 'Jobs', 'Job Name', 'Invoice Amount', 'Received', 'Balance', 'Days Old', 'Days Overdue', 'Bucket'];
    aoa = reportExcelAoa(header);
    X.rows.forEach(it => aoa.push([agingItemTitle(it), fmtDMY(it.date), fmtDMY(it.due), it.type === 'inv' ? it.line.jobIds.map(id => 'E-' + id).join(' ') : '',
      it.type === 'inv' ? it.line.names.join(' / ') : '', r2(it.amount), r2(it.received), r2(it.balance), it.age, it.overdue > 0 ? it.overdue : 0, it.bucket.label]));
    aoa.push(['Total balance', '', '', '', '', '', '', r2(X.rows.reduce((a, it) => a + it.balance, 0)), '', '', '']);
    sheet = s.company;
  } else {
    if (!X.summary.length) { notify('Nothing to export.'); return; }
    header = ['Company', 'Total Due', ...AGING_BUCKETS.map(b => b.label), 'Advance (unmatched)'];
    aoa = reportExcelAoa(header);
    X.summary.forEach(r => aoa.push([r.company, r2(r.due), ...AGING_BUCKETS.map(b => r2(r.totals[b.key])), r2(r.unapplied)]));
    aoa.push(['Total', r2(X.summary.reduce((a, r) => a + r.due, 0)), ...AGING_BUCKETS.map(b => r2(X.summary.reduce((a, r) => a + r.totals[b.key], 0))), r2(X.summary.reduce((a, r) => a + r.unapplied, 0))]);
    sheet = 'All companies';
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, { title: 'AGING REPORT', scope: agingScopeText(), dateText: `As of ${fmtDMY(s.asOf)}` });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheet).replace(/[:\\\/?*\[\]]/g, '-').slice(0, 31));
  XLSX.writeFile(wb, `supreme-art-aging-${String(sheet).replace(/\s+/g, '-').toLowerCase()}-${s.asOf}.xlsx`);
  notify('Exported!');
}

