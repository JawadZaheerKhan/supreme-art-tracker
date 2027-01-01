// ── CEO Dashboard ─────────────────────────────────────────────────
// Owner, 2026-10-09: one place where the CEO sees everything, in small
// tiles, for any period. Each tile shows its total; "See more" opens the
// details. Figures come from the same code as the reports: paper issued =
// the Stock Out report's rows, sales and wastage = the Sale Report's rows
// (buildSaleReportRows), job states = the Jobs tab's views, production =
// the Production Report (with its own date filter). "Right now" tiles
// ignore the date filter. View only.
const ceoDash = { range: 'this-month', dfrom: '', dto: '', prange: 'today', pdfrom: '', pdto: '', srange: 'this-month', sdfrom: '', sdto: '', mrange: 'this-month', mdfrom: '', mdto: '', saleCo: '', sLoaded: null, jobIssued: null, stalePaper: null, txs: null, imports: null, prod: null, err: '', open: '' };
const CEO_DASH_RANGES = [['today', 'Today'], ['this-week', 'This week'], ['this-month', 'This month'], ['last-month', 'Last month'], ['this-year', 'This year'], ['', 'All time'], ['custom', 'Custom range…']];
function ceoDashRangeBounds(range, dfrom, dto) {
  if (range === 'today') { const d = localDateISO(); return resolveDateFilterBounds('custom', d, d); }
  return resolveDateFilterBounds(range, dfrom, dto);
}
function ceoDashBounds() { return ceoDashRangeBounds(ceoDash.range, ceoDash.dfrom, ceoDash.dto); }
function ceoDashProdBounds() { return ceoDashRangeBounds(ceoDash.prange, ceoDash.pdfrom, ceoDash.pdto); }
function ceoDashSalesBounds() { return ceoDashRangeBounds(ceoDash.mrange, ceoDash.mdfrom, ceoDash.mdto); }
function setCeoDashSalesRange(v) { ceoDash.mrange = v; if (v !== 'custom') { ceoDash.mdfrom = ''; ceoDash.mdto = ''; } renderCeoDash(); }
function setCeoDashSalesCustom() {
  ceoDash.mdfrom = (document.getElementById('cd-mdfrom') || {}).value || '';
  ceoDash.mdto   = (document.getElementById('cd-mdto')   || {}).value || '';
  if (ceoDash.mdfrom && ceoDash.mdto) renderCeoDash();
}
// Sales See more: a company clicked shows its deliveries; '' = the company list.
function ceoDashSaleCo(k) { ceoDash.saleCo = k; renderCeoDash(); }
// "without a rate" from a tile: open Sales See more on the deliveries with no rate.
function ceoDashNoRate(ev) { if (ev) ev.stopPropagation(); ceoDash.open = 'sale-ex'; ceoDash.saleCo = '__norate'; renderCeoDash(); }
// A Rate typed on the Dashboard: saved on that delivery as the Sale Report saves it, then the figures redrawn.
// One rate for every delivery of a job that has none (owner, 2026-11-14).
async function ceoDashSaveRates(jobId, idxCsv, value) {
  if (String(value).trim() === '') return;
  for (const i of String(idxCsv).split(',').map(Number).filter(Number.isFinite)) await saveDeliveryEntryField(jobId, i, 'rate', value);
  if (mode === 'dashboard') renderCeoDash();
}
async function ceoDashSaveRate(jobId, index, value) {
  if (String(value).trim() === '') return;
  await saveDeliveryEntryField(jobId, index, 'rate', value);
  if (mode === 'dashboard') renderCeoDash();
}
function ceoDashStockBounds() { return ceoDashRangeBounds(ceoDash.srange, ceoDash.sdfrom, ceoDash.sdto); }
function ceoDashIso(ms) { return ms == null ? '' : localDateISO(new Date(ms)); }
function ceoDashRangeText(b) {
  return !b ? 'All time' : (b.from != null && b.to != null && ceoDashIso(b.from) === ceoDashIso(b.to)) ? fmtDMY(ceoDashIso(b.from))
    : `${b.from != null ? fmtDMY(ceoDashIso(b.from)) : '…'} – ${b.to != null ? fmtDMY(ceoDashIso(b.to)) : '…'}`;
}
// Several figures load at the same time: they are drawn together, not each on its own.
let _ceoDashDraw = null;
function ceoDashSoon() {
  if (_ceoDashDraw) return;
  _ceoDashDraw = setTimeout(() => { _ceoDashDraw = null; if (mode === 'dashboard') renderCeoDash(); }, 80);
}
function enterCeoDashboard() { renderCeoDash(); loadCeoDash(); loadCeoDashStock(); }
// Paper issued has its own date filter (owner, 2026-11-03).
function setCeoDashStockRange(v) { ceoDash.srange = v; if (v !== 'custom') { ceoDash.sdfrom = ''; ceoDash.sdto = ''; } renderCeoDash(); if (v !== 'custom') loadCeoDashStock(); }
function setCeoDashStockCustom() {
  ceoDash.sdfrom = (document.getElementById('cd-sdfrom') || {}).value || '';
  ceoDash.sdto   = (document.getElementById('cd-sdto')   || {}).value || '';
  if (ceoDash.sdfrom && ceoDash.sdto) loadCeoDashStock();
}
// The packets a job's delivered cartons were made from, every delivery: cartons / (ups x
// packet size x cut), as the Sale Report's Packets; with no ups on file, the card's packets
// shared out by the printed UC.
function jobDeliveredPackets(j) {
  const F = jobShipmentFigures(j);
  const cartons = (Array.isArray(j.deliveries) ? j.deliveries : []).reduce((a, d) => a + (parseFloat(d && d.cartons) || 0), 0);
  if (!cartons) return 0;
  if (F.pkPerUnit > 0) return cartons * F.pkPerUnit;
  return (F.packets > 0 && Number.isFinite(F.cartonQtyNum) && F.cartonQtyNum > 0) ? F.packets * cartons / F.cartonQtyNum : 0;
}
// A job's paper on its card, paper by paper (owner, 2026-11-11). The card's packets are the total of every
// paper: the 2nd / 3rd paper's packets come off the 1st. Each part in its paper's unit (reams for paper, pkts
// for board); approved extra packets go to their own paper. The offcut in it comes from the stock records.
// base = the card's share (delivered is worked out on it), pk = base + extra packets.
function ceoDashJobParts(j) {
  const p = j.particulars || {};
  const itemOf = id => (id ? inventoryAll.find(i => Number(i.id) === Number(id)) : null);
  const tops = packetTopupsApproved(j);
  const topFor = key => tops.filter(t => (t.paper || null) === key).reduce((a, t) => a + (parseFloat(t.qty) || 0), 0);
  const total = parseFloat(p.quantity_of_packets) || 0;
  const extras = [];
  let extrasPk = 0;
  for (const [key, label] of [['secondary_paper', '2nd'], ['third_paper', '3rd']]) {
    const x = p[key];
    const base = x && x.inventory_item_id ? (parseFloat(x.packets) || 0) : 0;
    const top = topFor(key);
    if (!(base + top > 0)) continue;
    extrasPk += base;
    const it = itemOf(x.inventory_item_id);
    extras.push({ label, base, pk: base + top, ream: !!(it && isReamPaper(it.paper_type)), itemId: x.inventory_item_id });
  }
  const mainIt = itemOf(j.inventory_item_id);
  const mainBase = Math.max(0, total - extrasPk), mainTop = topFor(null);
  const main = mainBase + mainTop > 0 ? [{ label: '1st', base: mainBase, pk: mainBase + mainTop, ream: !!(mainIt && isReamPaper(mainIt.paper_type)), itemId: j.inventory_item_id }] : [];
  return [...main, ...extras];
}
// The jobs counted as Used in a period: every job that left Printing in it (now in
// Coating or later, Ready, Delivered). Jobs processed without paper are kept apart.
function ceoDashUsedJobs(sb) {
  const inR = ms => ms != null && Number.isFinite(ms) && (!sb || ((sb.from == null || ms >= sb.from) && (sb.to == null || ms <= sb.to)));
  const used = [], waived = [];
  for (const j of (jobs || [])) {
    if (j.is_shade_card || (j.stage_index || 0) < 2) continue;
    const ms = jobLeftPrintingMs(j);
    if (!inR(ms)) continue;
    const parts = ceoDashJobParts(j);
    const pk = parts.reduce((a, x) => a + x.pk, 0);
    if (!pk) continue;
    // Delivered (owner, 2026-11-11): a normal job with any delivery (a partial one too) counts all its used
    // packets; a MIL job counts per delivery - its delivered share - as the Sale Report does.
    const isMil = !!(j.stock_group_name || j.group_job_id);
    const shipped = (Array.isArray(j.deliveries) && j.deliveries.length > 0) || (j.stage_index || 0) >= STAGES.length - 1;
    const total = parseFloat((j.particulars || {}).quantity_of_packets) || 0;
    const r = isMil ? (total > 0 ? jobDeliveredPackets(j) / total : 0) : 0;
    for (const x of parts) x.delivered = isMil ? x.base * r : (shipped ? x.pk : 0);
    const it = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
    const x = { j, ms, pk, parts, ream: !!(it && isReamPaper(it.paper_type)), delivered: parts.reduce((a, q) => a + q.delivered, 0) };
    ((j.particulars || {}).paper_waived ? waived : used).push(x);
  }
  return { used, waived };
}
let ceoDashStockSeq = 0;
async function loadCeoDashStock() {
  const b = ceoDashStockBounds(), seq = ++ceoDashStockSeq;
  const qs = new URLSearchParams({ direction: 'out', include_offcut_auto: '1' });   // + offcut stock-outs (kept apart below)
  if (b && b.from != null) qs.set('from', ceoDashIso(b.from));
  if (b && b.to != null)   qs.set('to', ceoDashIso(b.to));
  ceoDash.txs = null; ceoDash.jobIssued = null; ceoDash.err = ''; ceoDash.bal = null;
  if (mode === 'dashboard') ceoDashSoon();
  // Where the issued paper went (owner, 2026-11-14) - on its own, so a failure leaves the rest.
  const bq = new URLSearchParams();
  if (b && b.from != null) bq.set('from', ceoDashIso(b.from));
  if (b && b.to != null)   bq.set('to', ceoDashIso(b.to));
  api('GET', '/api/reports/paper-trace?' + bq.toString())
    .then(r => { if (seq === ceoDashStockSeq) { ceoDash.bal = r; if (mode === 'dashboard') ceoDashSoon(); } })
    .catch(e => { if (seq === ceoDashStockSeq) { ceoDash.bal = { error: e.message }; if (mode === 'dashboard') ceoDashSoon(); } });
  try {
    const ids = ceoDashUsedJobs(b).used.map(x => x.j.id);
    const [txs, issued] = await Promise.all([
      api('GET', '/api/inventory/transactions?' + qs.toString()),
      // A read, not a save: sent directly, so two loads close together never trip the duplicate-save guard.
      ids.length ? apiSend('POST', '/api/reports/job-issued', { ids }) : [],
    ]);
    if (seq !== ceoDashStockSeq) return;
    const all = Array.isArray(txs) ? txs : [];
    ceoDash.txs = all.filter(t => !t.item_is_offcut);      // fresh paper out of the store = Issued
    ceoDash.offTxs = all.filter(t => t.item_is_offcut);    // out of offcut stock
    const m = new Map();
    for (const r of (Array.isArray(issued) ? issued : [])) { const l = m.get(r.job_id) || []; l.push(r); m.set(r.job_id, l); }
    ceoDash.jobIssued = m;
    ceoDash.jobIssuedIds = new Set(ids);
  } catch (e) { if (seq !== ceoDashStockSeq) return; ceoDash.err = e.message; ceoDash.txs = []; ceoDash.offTxs = []; ceoDash.jobIssued = new Map(); }
  ceoDash.sLoaded = b;
  if (mode === 'dashboard') ceoDashSoon();
}
function setCeoDashRange(v) { ceoDash.range = v; if (v !== 'custom') { ceoDash.dfrom = ''; ceoDash.dto = ''; } renderCeoDash(); if (v !== 'custom') loadCeoDash(false); }
function setCeoDashCustom() {
  ceoDash.dfrom = (document.getElementById('cd-dfrom') || {}).value || '';
  ceoDash.dto   = (document.getElementById('cd-dto')   || {}).value || '';
  loadCeoDash(false);
}
function setCeoDashProdRange(v) { ceoDash.prange = v; if (v !== 'custom') { ceoDash.pdfrom = ''; ceoDash.pdto = ''; } renderCeoDash(); if (v !== 'custom') loadCeoDashProd(); }
function setCeoDashProdCustom() {
  ceoDash.pdfrom = (document.getElementById('cd-pdfrom') || {}).value || '';
  ceoDash.pdto   = (document.getElementById('cd-pdto')   || {}).value || '';
  loadCeoDashProd();
}
// withProd false = only the main date filter changed (Production keeps its own).
async function loadCeoDash(withProd) {
  ceoDashSoon();
  ensureOffDays().then(() => { if (mode === 'dashboard') ceoDashSoon(); });
  if (withProd !== false) loadCeoDashProd();
  const [imports, stale, ignored, running] = await Promise.all([
    api('GET', '/api/imports').catch(() => []),
    api('GET', '/api/reports/stale-paper-issues').catch(() => []),
    api('GET', '/api/report-warnings/ignored').catch(() => []),
    api('GET', '/api/dashboard/running-now').catch(() => null),
  ]);
  ceoDash.running = Array.isArray(running) ? running : null;
  ceoDash.ignored = new Map((Array.isArray(ignored) ? ignored : []).map(x => [ceoWarnKey(x.kind, x.job_id, x.delivery_index), x]));
  ceoDash.imports = Array.isArray(imports) ? imports : [];
  ceoDash.stalePaper = Array.isArray(stale) ? stale : [];
  if (mode === 'dashboard') ceoDashSoon();
}
// Production = the Production Report's own figures (Daily Production
// register). "All time" runs from an early start, like that report.
let ceoDashProdSeq = 0;
async function loadCeoDashProd() {
  const b = ceoDashProdBounds(), seq = ++ceoDashProdSeq;
  const from = b && b.from != null ? ceoDashIso(b.from) : '2020-01-01';
  const to   = b && b.to   != null ? ceoDashIso(b.to)   : localDateISO();
  ceoDash.prod = null;
  if (mode === 'dashboard') ceoDashSoon();
  const data = await api('GET', `/api/reports/production?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`).catch(e => ({ error: e.message }));
  if (seq !== ceoDashProdSeq) return;
  ceoDash.prod = data;
  if (mode === 'dashboard') ceoDashSoon();
}
// The Sale Report's own rows for this period (filters cleared), so the
// dashboard's sales and wastage are the report's figures exactly.
function ceoDashSaleRows(b) {
  const saved = JSON.parse(JSON.stringify(saleReportState));
  try {
    const cf = Object.fromEntries(Object.keys(saved.colFilters || {}).map(k => [k, []]));
    Object.assign(saleReportState, { client: '', q: '', challanSearch: '', milOnly: false, tab: 'all', colFilters: cf, colSearch: {},
      dateRange: b ? 'custom' : '', dfrom: b ? ceoDashIso(b.from) : '', dto: b ? ceoDashIso(b.to) : '' });
    return buildSaleReportRows('all') || [];
  } catch (e) { return []; }
  finally { for (const k of Object.keys(saleReportState)) delete saleReportState[k]; Object.assign(saleReportState, saved); }
}
// The Jobs Report's own rows (Delivered, this period, every filter cleared),
// so the Dashboard's wastage per job is the report's Wastage column.
function ceoDashJobsReportRows(b) {
  if (typeof buildJobsReportRows !== 'function' || typeof jobsReportState === 'undefined') return [];
  const saved = JSON.parse(JSON.stringify(jobsReportState));
  try {
    const cf = Object.fromEntries(Object.keys(saved.colFilters || {}).map(k => [k, []]));
    Object.assign(jobsReportState, { mode: 'delivered', view: 'delivery', sortBy: '', client: '', q: '', milOnly: false, shadeOnly: false, milGroup: '', tab: 'all',
      colFilters: cf, colSearch: {}, period: b ? 'custom' : 'all', dfrom: b && b.from != null ? ceoDashIso(b.from) : '', dto: b && b.to != null ? ceoDashIso(b.to) : '' });
    return buildJobsReportRows() || [];
  } catch (e) { return []; }
  finally { for (const k of Object.keys(jobsReportState)) delete jobsReportState[k]; Object.assign(jobsReportState, saved); }
}
function ceoDashFigures() {
  const b = ceoDashBounds();
  const inRange = ms => ms != null && Number.isFinite(ms) && (!b || ((b.from == null || ms >= b.from) && (b.to == null || ms <= b.to)));
  const n = v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const newest = (x, y) => (y.ms || 0) - (x.ms || 0);
  const all = jobs || [];
  const f = {};
  // 1. headline (period)
  const createdMs = j => j.created_at ? new Date(j.created_at).getTime() : (j.dateissued ? new Date(j.dateissued + 'T12:00:00').getTime() : null);
  f.createdList = all.map(j => ({ j, ms: createdMs(j) })).filter(x => inRange(x.ms)).sort(newest);
  f.newJobs = f.createdList.length;
  // A job is delivered on the day a delivery was recorded for it - partial or full - as the Jobs and
  // Sale Reports date it; with no delivery recorded, the day it went forward to Delivered. Finalizing
  // is not a delivery, so its date never counts (owner, 2026-11-06). A job with deliveries on several
  // days in the period counts once, on the latest of them.
  const deliveredAll = [];
  for (const j of all) {
    if (j.deleted_at) continue;
    const two = hasTwoDeliveries(j);
    const st = (Array.isArray(j.deliveries) ? j.deliveries : []).filter(d => !two || !isDcDelivery(d)).map(deliveryEntryMs).filter(t => Number.isFinite(t));
    let ms = null;
    if (st.length) {
      const hits = st.filter(inRange);
      if (hits.length) ms = Math.max(...hits);
    } else if (isDone(j)) {
      const rec = j.stages && j.stages[STAGES.length - 1];
      const t = jobDeliveredAnchorMs(j);
      if (!(rec && rec.finalized) && inRange(t)) ms = t;
    }
    if (ms != null) deliveredAll.push({ j, ms, partial: isMilJobRow(j) ? isPartialDelivery(j) : !isDone(j) || isPartialDelivery(j) });
  }
  deliveredAll.sort(newest);
  // Shade cards are not sales, UC or wastage - counted apart, so the jobs match those tiles.
  f.deliveredList = deliveredAll.filter(x => !isShadeOnly(x.j));
  f.deliveredShade = deliveredAll.filter(x => isShadeOnly(x.j));
  f.deliveredJobs = f.deliveredList.length;
  f.deliveredPartial = f.deliveredList.filter(x => x.partial).length;
  f.uc = 0; f.shipments = 0; f.shipList = [];
  for (const j of all) {
    if (isShadeOnly(j)) continue;
    for (const d of (Array.isArray(j.deliveries) ? j.deliveries : [])) {
      const ms = deliveryEntryMs(d);
      if (!inRange(ms) || isShadeShipment(j, d)) continue;
      f.uc += n(d && d.cartons); f.shipments++;
      f.shipList.push({ j, ms, cartons: n(d && d.cartons) });
    }
  }
  f.shipList.sort(newest);
  f.paperLoaded = Array.isArray(ceoDash.txs);
  f.packets = 0; f.reams = 0; f.paperKg = 0;
  const paperBy = new Map();
  for (const t of (ceoDash.txs || [])) {
    if (!(t.change < 0)) continue;
    const sheets = Math.abs(t.change), ps = packetSize(t.paper_type || '');
    const units = sheets / ps, ream = isReamPaper(t.paper_type);
    if (ream) f.reams += units; else f.packets += units;
    const w = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    if (w !== null) f.paperKg += units * w;
    const label = [t.paper_type, t.item_size, t.item_gsm ? t.item_gsm + 'gsm' : ''].filter(Boolean).join(' ') || '—';
    const e = paperBy.get(label) || { label, units: 0, ream, kg: 0 };
    e.units += units; if (w !== null) e.kg += units * w;
    paperBy.set(label, e);
  }
  f.paperBy = [...paperBy.values()].sort((x, y) => y.kg - x.kg || y.units - x.units);
  // Report warnings (all time): Wastage UPS below 0, and packets over the job card.
  {
    const all = ceoDashSaleRows(null);
    const neg = all.filter(r => !r._merged && r.wastage !== null && r.wastage !== undefined && +r.wastage < 0);
    const over = all.filter(r => !r._merged && r.pkOver);
    // Ignored (owner, 2026-11-11): left out while the figure is the one that was ignored.
    const ign = ceoDash.ignored instanceof Map ? ceoDash.ignored : new Map();
    const isIgnored = (kind, r, v) => { const x = ign.get(ceoWarnKey(kind, r.id, r.deliveryIndex)); return !!x && (x.value === null || Math.abs(+x.value - v) < 0.01); };
    f.alarmNeg = neg.filter(r => !isIgnored('wastage-negative', r, +r.wastage));
    f.alarmOver = over.filter(r => !isIgnored('packets-over', r, +r.pkOver.cum));
    f.alarmIgnored = [...neg.filter(r => isIgnored('wastage-negative', r, +r.wastage)).map(r => ({ r, kind: 'wastage-negative', text: `wastage ${(+r.wastage).toLocaleString()}` })),
      ...over.filter(r => isIgnored('packets-over', r, +r.pkOver.cum)).map(r => ({ r, kind: 'packets-over', text: `${Math.round(r.pkOver.cum * 100) / 100} of ${r.pkOver.J} ${r.pkOver.unit}` }))];
  }
  // 3 + 5. sales and wastage (period) - the Sale Report's rows
  const rows = ceoDashSaleRows(b);
  const sumBy = (keyOf, valOf) => { const m = new Map(); for (const r of rows) { const k = keyOf(r); const v = valOf(r); if (!k || v == null) continue; m.set(k, (m.get(k) || 0) + v); } return m; };
  // Sales (own date filter): the Sale Report's rows for that period. A delivery with no
  // rate adds nothing and is counted, so it can be marked.
  const saleRows = ceoDashSaleRows(ceoDashSalesBounds());
  f.saleEx = saleRows.reduce((a, r) => a + (+r.amountExTax || 0), 0);
  f.saleInc = saleRows.reduce((a, r) => a + (+r.amountIncTax || 0), 0);
  f.saleNoRate = saleRows.filter(r => r.rate === null || r.rate === undefined).length;
  const coMap = new Map();
  for (const r of saleRows) {
    const name = String(r.client || '').trim() || '—', k = name.toLowerCase();
    const e = coMap.get(k) || { key: k, name, ex: 0, inc: 0, noRate: 0, rows: [] };
    e.ex += +r.amountExTax || 0; e.inc += +r.amountIncTax || 0;
    if (r.rate === null || r.rate === undefined) e.noRate++;
    e.rows.push(r);
    coMap.set(k, e);
  }
  f.saleCompanies = [...coMap.values()].sort((x, y) => y.ex - x.ex || y.noRate - x.noRate);
  f.saleRowsCount = saleRows.length;
  const wk = rows.reduce((a, r) => a + (+r.wastageKg || 0), 0), ik = rows.reduce((a, r) => a + (+r.issuedKg || 0), 0);
  f.wastagePct = ik > 0 ? wk * 100 / ik : null; f.wastageKg = wk; f.issuedKg = ik;
  const pctBy = keyOf => {
    const m = new Map();
    for (const r of rows) { const k = keyOf(r); if (!k) continue; const e = m.get(k) || { w: 0, i: 0 }; e.w += +r.wastageKg || 0; e.i += +r.issuedKg || 0; m.set(k, e); }
    return [...m].filter(([, e]) => e.i > 0 && e.w > 0).map(([k, e]) => [k, e.w * 100 / e.i]).sort((x, y) => y[1] - x[1]);
  };
  f.wasteByCompany = pctBy(r => r.client);
  f.wasteByProduct = pctBy(r => resolveProductKey(String(r.name || '').trim()).name);
  // Wastage as a plain figure, per job: the Jobs Report's Wastage column
  // (Delivered, this period) - printed cartons not delivered, on a job's
  // closing delivery. A MIL delivery merged across jobs stays one line.
  const wasteJobs = new Map();
  for (const r of ceoDashJobsReportRows(b)) {
    if (r.wastage === null || r.wastage === undefined) continue;
    const key = r.idDisplay || ('E-' + r.id);
    const e = wasteJobs.get(key) || { id: r.id, idDisplay: key, name: r.name, ups: 0 };
    e.ups += +r.wastage || 0;
    wasteJobs.set(key, e);
  }
  // Wastage Sheets = Wastage UPS ÷ the job's ups (blank when ups is not set).
  for (const e of wasteJobs.values()) {
    const jj = all.find(x => x.id === e.id);
    const upsN = parseFloat(jj && jj.ups);
    e.sheets = upsN > 0 ? e.ups / upsN : null;
    // Unrecorded wastage (owner, 2026-12-14): the job tile's missing-quantity check - cartons the issued sheets,
    // recorded wastage and ups say should be there but are neither Ready / delivered nor written as waste.
    let mq = null; try { mq = jj ? jobMissingQty(jj) : null; } catch (err) { mq = null; }
    e.unrec = mq && mq.state === 'miss' ? mq.missing : 0;
    e.unrecSheets = e.unrec ? mq.missingSheets : 0;
  }
  f.wasteJobs = [...wasteJobs.values()].filter(e => e.ups).sort((x, y) => y.ups - x.ups);
  f.wasteUps = f.wasteJobs.reduce((a, e) => a + e.ups, 0);
  f.wasteSheets = f.wasteJobs.reduce((a, e) => a + (e.sheets || 0), 0);
  f.unrecUps = f.wasteJobs.reduce((a, e) => a + (e.unrec || 0), 0);
  f.unrecSheets = f.wasteJobs.reduce((a, e) => a + (e.unrecSheets || 0), 0);
  f.unrecJobs = f.wasteJobs.filter(e => e.unrec > 0).length;
  // 2. jobs right now
  const live = all;
  f.stage = {}; f.views = {};
  for (const v of ['new', 'ctp', 'pending', 'active', 'storage', 'billing', 'partial', 'blocked']) { f.views[v] = live.filter(j => jobInView(j, v)); f.stage[v] = f.views[v].length; }
  const today = localDateISO();
  f.late = live.filter(j => !isDone(j) && j.deadline && String(j.deadline).slice(0, 10) < today)
    .sort((x, y) => String(x.deadline).localeCompare(String(y.deadline)));
  f.blocked = live.filter(j => isBlocked(j));
  f.partial = live.filter(j => isPartialDelivery(j) && !isDone(j))
    .map(j => ({ j, left: isReopenedDelivery(j) && !isMilJobRow(j) ? Math.max(0, readyCartonsTotal(j) - totalDeliveredCartons(j)) : partialLeftCartons(j) }))   // MIL: what its POs are short
    .sort((x, y) => y.left - x.left);
  // 4. stock right now
  const pend = f.views.pending;
  f.pendingQueue = pend;
  // Low / Out of Stock (owner, 2026-11-14): by what was used - the paper the store gave to E jobs and manual
  // jobs in the Stock date filter's period - against the stock now (used 50, have 20 -> 30 more for the next
  // period); a paper the Pending Stock jobs need more of than is in stock counts too.
  const papers = new Map(), haveOf = new Map();
  const pKey = (t, sz, g) => [String(t || '').trim().toLowerCase(), String(sz || '').trim().toLowerCase(), String(g || '').trim()].join('|');
  for (const i of (inventoryAll || [])) { if (!i || isOffcutLike(i) || i.deleted_at) continue; /* fresh paper only: not offcut paper or OFFCUT-tagged paper either (2026-12-13) */ const k = pKey(i.paper_type, i.size, i.gsm); haveOf.set(k, (haveOf.get(k) || 0) + (+i.current_balance || 0)); }
  const paperOf = (t, sz, g) => {
    const k = pKey(t, sz, g);
    if (!papers.has(k)) papers.set(k, { label: [t, sz, g ? g + 'gsm' : ''].filter(Boolean).join(' '), used: 0, need: 0, have: haveOf.get(k) || 0, ps: packetSize(t), unit: isReamPaper(t) ? 'reams' : 'pkts', jobs: 0 });
    return papers.get(k);
  };
  for (const t of (ceoDash.txs || [])) {
    if (!(t.change < 0) || !(t.reason === 'job-consumed' || t.reason === 'manual-job-card')) continue;
    paperOf(t.paper_type, t.item_size, t.item_gsm).used += Math.abs(t.change);
  }
  for (const j of pend) {
    const it = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
    const need = n(j.sheets);
    if (!it || !need) continue;
    const e = paperOf(it.paper_type, it.size, it.gsm);
    e.need += need; e.jobs++;
  }
  f.shortPapers = [...papers.values()].map(e => Object.assign(e, { want: Math.max(e.used, e.need) })).filter(e => e.have < e.want)
    .sort((x, y) => (x.have > 0) - (y.have > 0) || (y.want - y.have) / y.ps - (x.want - x.have) / x.ps);
  f.imports = (ceoDash.imports || []).filter(i => i.status === 'pending' || i.status === 'partial');
  // MIL - the MIL Products report's own figures, as on the END of the
  // Production date filter (the two share one block and one filter; never
  // later than today). MIL Qty is the level to keep ready on the shelf
  // (the Mill Quantities sheet's REFILL = READY - MIL): a product whose
  // ready is below it needs refilling.
  const pb = ceoDashProdBounds();
  const milEnd = pb && pb.to != null ? ceoDashIso(pb.to) : '';
  f.milAsOf = milEnd && milEnd < localDateISO() ? milEnd : '';
  f.mil = typeof jrMilRows === 'function' ? jrMilRows({ asOf: f.milAsOf, q: '', client: '' }) : [];
  f.milTot = f.mil.reduce((a, r) => ({ milQty: a.milQty + r.milQty, ready: a.ready + r.ready, shipped: a.shipped + r.shipped }), { milQty: 0, ready: 0, shipped: 0 });
  f.milLow = f.mil.filter(r => r.milQty > 0 && r.ready < r.milQty)
    .map(r => ({ ...r, short: r.milQty - r.ready }))
    .sort((x, y) => y.short - x.short);
  // Offcut and Patti on hand, biggest first (owner, 2026-12-13): Offcut stock is the store's offcut - offcut paper
  // items, paper tagged OFFCUT and old offcut that came off a job (isStoreOffcut, as Stock Summary's Offcut items
  // only); Patti is the PM's old offcut paper, a tile of its own.
  const onHand = pick => (inventoryAll || []).filter(i => i && !i.deleted_at && pick(i) && (+i.current_balance || 0) > 0)
    .map(i => ({ label: [i.paper_type, i.size, i.gsm ? i.gsm + 'gsm' : '', i.brand].filter(Boolean).join(' '), sheets: +i.current_balance || 0, ps: packetSize(i.paper_type), unit: isReamPaper(i.paper_type) ? 'reams' : 'pkts' }))
    .sort((x, y) => y.sheets - x.sheets);
  f.offcuts = onHand(isStoreOffcut);
  f.patti = onHand(i => i.is_offcut && isPattiItem(i));
  f.offcutSheets = f.offcuts.reduce((a, e) => a + e.sheets, 0);
  // Imports due in the next 7 days, plus any already past their date.
  const in7 = localDateISO(new Date(Date.now() + 7 * 864e5));
  f.importsSoon = f.imports.filter(i => i.expected_arrival && String(i.expected_arrival).slice(0, 10) <= in7)
    .map(i => ({ i, d: String(i.expected_arrival).slice(0, 10) }))
    .sort((x, y) => x.d.localeCompare(y.d));
  f.importsOverdue = f.importsSoon.filter(x => x.d < today).length;
  // Paper issued in the period, by paper type.
  const byType = new Map();
  for (const t of (ceoDash.txs || [])) {
    if (!(t.change < 0)) continue;
    const type = String(t.paper_type || '—');
    const units = Math.abs(t.change) / packetSize(t.paper_type || '');
    const w = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    const k = byType.get(type) || { type, units: 0, kg: 0, ream: isReamPaper(t.paper_type) };
    k.units += units; if (w !== null) k.kg += units * w;
    byType.set(type, k);
  }
  f.paperByType = [...byType.values()].sort((x, y) => y.kg - x.kg || y.units - x.units);
  // Packets issued vs used (owner, 2026-11-03), like for like: the jobs that left
  // Printing in the period (now in Coating or later, Ready, Delivered). Used = their
  // job-card packets (+ approved extra packets); Issued = the paper issued to those same
  // jobs from the store, any date - fresh paper only (offcut left the store as fresh paper
  // already; a job printed on offcut still counts in Used). Jobs processed without paper are listed apart.
  // Board counts in packets, paper in reams.
  // Owner, 2026-11-11: Issued = all paper out of the store in the period (the Paper issued tile's figure);
  // Used / Delivered = the printed jobs' 1st / 2nd / 3rd paper and offcut, each in its own unit.
  const uj = ceoDashUsedJobs(ceoDash.sLoaded);
  const iu = { loaded: !!ceoDash.jobIssued && f.paperLoaded, issued: { pkts: f.packets, reams: f.reams }, used: { pkts: 0, reams: 0 }, off: { pkts: 0, reams: 0 },
    delivered: { pkts: 0, reams: 0 }, usedJobs: [], waived: uj.waived.sort(newest) };
  for (const x of uj.used) {
    for (const q of x.parts) {
      const un = q.ream ? 'reams' : 'pkts';
      iu.used[un] += q.pk; iu.delivered[un] += q.delivered;
    }
    // Fresh paper the store issued to this job (any date), and the offcut issued to it at any stage.
    x.issued = { pkts: 0, reams: 0 }; x.off = { pkts: 0, reams: 0 };
    for (const r of ((ceoDash.jobIssued && ceoDash.jobIssued.get(x.j.id)) || [])) {
      const un = isReamPaper(r.paper_type) ? 'reams' : 'pkts', v = (+r.sheets || 0) / packetSize(r.paper_type || '');
      if (r.offcut) { x.off[un] += v; iu.off[un] += v; } else x.issued[un] += v;
    }
    iu.usedJobs.push(x);
  }
  iu.usedJobs.sort(newest);
  // Manual jobs + sold / damaged (owner, 2026-11-14), off fresh paper or offcut. Where the issued paper went:
  // to E jobs, manual jobs, to offcut, sold / damaged.
  iu.manual = { pkts: 0, reams: 0 }; iu.other = { pkts: 0, reams: 0 }; iu.toOffcut = { pkts: 0, reams: 0 }; iu.toE = { pkts: 0, reams: 0 };
  iu.manualRows = []; iu.otherRows = [];
  for (const t of [...(ceoDash.txs || []), ...(ceoDash.offTxs || [])]) {
    if (!(t.change < 0)) continue;
    const un = isReamPaper(t.paper_type) ? 'reams' : 'pkts', v = Math.abs(t.change) / packetSize(t.paper_type || ''), off = !!t.item_is_offcut;
    if (t.reason === 'manual-job-card') { iu.manual[un] += v; iu.manualRows.push({ t, v, un, off }); }
    // Moved to offcut, a job number on it or not (owner, 2026-11-16: 6 such October rows were counted as "other").
    else if (!off && t.reason === 'offcut') iu.toOffcut[un] += v;
    else if (t.job_id) { if (!off) iu.toE[un] += v; }          // off offcut: already in the E job's card packets
    else { iu.other[un] += v; iu.otherRows.push({ t, v, un, off }); }
  }
  iu.manualRows.sort((a, b) => new Date(b.t.created_at) - new Date(a.t.created_at));
  iu.otherRows.sort((a, b) => new Date(b.t.created_at) - new Date(a.t.created_at));
  f.issuedUsed = iu;
  // A job that left Printing since the figures were fetched: fetch again, once.
  if (iu.loaded && ceoDash.jobIssuedIds && uj.used.some(x => !ceoDash.jobIssuedIds.has(x.j.id))) {
    ceoDash.jobIssuedIds = new Set(uj.used.map(x => x.j.id));
    setTimeout(loadCeoDashStock, 0);
  }
  // Over-issued: more paper went out than the job needs, decision pending.
  f.overIssued = typeof hasOverIssuePending === 'function' ? live.filter(j => hasOverIssuePending(j)) : [];
  f.prod = ceoDashProduction(ceoDash.prod);
  return f;
}
// Per stage, from the Production Report's machine-day rows (each row is
// tagged with its stage(s) by the operators roster): sheets (units for
// Pasting), Printing's N-up physical total, wastage, jobs, and the same per
// machine for See more. null = loading, { error } = could not load (e.g. no
// Production Report access).
const CEO_DASH_STAGES = [['printing', 'Printing', 'sheets', 'sheets printed'], ['coatings', 'Coating', 'sheets', 'sheets coated'], ['diecut', 'Die Cutting', 'sheets', 'sheets die-cut'], ['pasting', 'Pasting', 'units', 'units pasted']];
// When a job left Printing: the moment it reached the next stage it got to (Coating,
// or later when Coating was skipped). null when no stage after Printing is stamped.
function jobLeftPrintingMs(j) {
  for (let i = 2; i < STAGES.length; i++) {
    const r = j.stages && j.stages[i];
    if (!r) continue;
    let ms = r.at ? new Date(r.at).getTime() : NaN;
    if (!isFinite(ms) && r.time) {
      const m = String(fmtStageTime(r.time)).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
      if (m) ms = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime();
    }
    if (isFinite(ms)) return ms;
  }
  return null;
}
function ceoDashProduction(data) {
  if (!data) return null;
  if (data.error) return { error: data.error };
  // QC checks, it is not a machine of the stage (owner, 2026-11-14): left out of every stage.
  const rows = (Array.isArray(data.byMachineDaily) ? data.byMachineDaily : []).filter(r => !/^\s*qc\b/i.test(String(r.machine || '')));
  const add = (e, r) => { e.sheets += +r.sheets || 0; e.mult += +r.sheets_mult || 0; e.waste += +r.waste || 0; e.jobs += +r.jobs || 0; return e; };
  const blank = () => ({ sheets: 0, mult: 0, waste: 0, jobs: 0 });
  const out = {};
  for (const [key] of CEO_DASH_STAGES) {
    const rs = rows.filter(r => Array.isArray(r.sections) && r.sections.includes(key));
    const machines = new Map();
    for (const r of rs) { const m = String(r.machine || '—'); machines.set(m, add(machines.get(m) || blank(), r)); }
    out[key] = Object.assign(rs.reduce(add, blank()), { machines: [...machines].map(([machine, e]) => ({ machine, ...e })).sort((x, y) => y.sheets - x.sheets) });
  }
  return out;
}
// Per MIL product: MIL Qty, Ready (on the shelf) and Shipped. A product whose
// ready is below its MIL Qty says "Needs refill" in red under its name.
function ceoDashMilTable(rows) {
  if (!rows.length) return '<div class="cd-sub">No MIL products</div>';
  const n = v => (+v || 0).toLocaleString();
  const body = rows.map(r => {
    const low = r.milQty > 0 && r.ready < r.milQty;
    const edge = 'border-bottom:1px solid var(--border);';
    return `<tr title="${low ? 'Ready is below the MIL Qty - needs refill' : ''}">
      <td style="padding:5px 6px;${edge}">${esc(r.product)}${low ? ' <span class="row-why">Needs refill</span>' : ''}</td>
      <td style="padding:5px 6px;text-align:right;${edge}">${n(r.milQty)}</td>
      <td style="padding:5px 6px;text-align:right;font-weight:700;color:${low ? '#b91c1c' : '#166534'};${edge}">${n(r.ready)}</td>
      <td style="padding:5px 6px;text-align:right;${edge}">${n(r.shipped)}</td>
    </tr>`;
  }).join('');
  return `<table style="width:100%;border-collapse:separate;border-spacing:0 3px;font-size:12.5px;">
      <thead><tr style="color:var(--text2);font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;">
        <th style="text-align:left;padding:2px 6px;">Product</th><th style="text-align:right;padding:2px 6px;">MIL Qty</th><th style="text-align:right;padding:2px 6px;">Ready</th><th style="text-align:right;padding:2px 6px;">Shipped</th>
      </tr></thead><tbody>${body}</tbody></table>`;
}
// MIL pop-ups end with a way into the MIL Products report.
function ceoDashMilLink() {
  if (typeof tabAllowed === 'function' && !tabAllowed('reports')) return '';
  return '<div style="margin-top:10px;"><button class="btn btn-sm bf-mil" style="font-weight:700;" onclick="ceoDashOpenMilReport()">Open the MIL Products report</button></div>';
}
function ceoDashOpenMilReport() { ceoDash.open = ''; setMode('reports'); openReportsGroup('jobs-group', 'mil-products'); }
// Report warnings: Ignore / Undo (owner, 2026-11-11).
function ceoWarnKey(kind, jobId, idx) { return kind + '|' + Number(jobId) + '|' + Number(idx); }
async function ceoDashIgnoreWarning(kind, jobId, idx, value) {
  if (!(ceoDash.ignored instanceof Map)) ceoDash.ignored = new Map();
  const k = ceoWarnKey(kind, jobId, idx);
  ceoDash.ignored.set(k, { kind, job_id: jobId, delivery_index: idx, value });
  renderCeoDash();
  try { await api('POST', '/api/report-warnings/ignore', { kind, job_id: jobId, delivery_index: idx, value }); }
  catch (e) { ceoDash.ignored.delete(k); renderCeoDash(); notify('Could not ignore it: ' + (e.message || e)); }
}
async function ceoDashUnignoreWarning(kind, jobId, idx) {
  if (!(ceoDash.ignored instanceof Map)) return;
  const k = ceoWarnKey(kind, jobId, idx), prev = ceoDash.ignored.get(k);
  ceoDash.ignored.delete(k);
  renderCeoDash();
  try { await api('DELETE', `/api/report-warnings/ignore/${encodeURIComponent(kind)}/${jobId}/${idx}`); }
  catch (e) { if (prev) ceoDash.ignored.set(k, prev); renderCeoDash(); notify('Could not undo: ' + (e.message || e)); }
}
function ceoDashMore(key) { ceoDash.open = key; ceoDash.saleCo = ''; renderCeoDash(); }
function ceoDashCloseMore() { ceoDash.open = ''; ceoDash.saleCo = ''; renderCeoDash(); }
// ── Running now (owner, 2026-11-11) ── each machine's latest line clearance: its New Job is on it now.
function ceoRunSince(x) {
  if (x.cleared || !x.new_job) return '';   // cleared, or no job on the machine
  const at = new Date(String(x.entry_date).slice(0, 10) + 'T' + (x.entry_time || '00:00') + ':00');
  const ago = jrDur(workMins(at.getTime(), Date.now(), false));   // work time only (owner, 2026-11-11)
  const today = String(x.entry_date).slice(0, 10) === localDateISO();
  return (today ? '' : esc(fmtDMY(String(x.entry_date).slice(0, 10))) + ' ') + esc(hm12(x.entry_time)) + ' · ' + ago;
}
function ceoRunFiltered() {
  const q = String(ceoDash.runQ || '').trim().toLowerCase();
  return (ceoDash.running || []).filter(x => !q || [x.machine, lcJobNo(x.new_job), x.new_job, x.job_name, x.new_company]
    .some(v => String(v || '').toLowerCase().includes(q)));
}
function ceoRunCountText() {
  const all = (ceoDash.running || []).length, n = ceoRunFiltered().length;
  return n === all ? `${all} machine${all === 1 ? '' : 's'}` : `${n} of ${all} machines`;
}
const ceoRunManualTag = x => lcIsSpecialJob(x.new_job) ? ' <small class="cd-run-manual">manual</small>' : '';
// The stage each machine is for (print / diecut / coat / embellish, etc.) - so a card tells you "BOBST is a Printing
// machine" at a glance. Only the stage roles; info-only ones (driver, loader) are left out (owner, 2026-12-17).
function ceoRunStageLabel(x) {
  const roles = Array.isArray(x && x.roles) ? x.roles : [];
  const labels = roles.map(id => { const r = (typeof ROLES !== 'undefined') && ROLES.find(y => y.id === id); return r && !r.info ? r.label : ''; }).filter(Boolean);
  return labels.length ? [...new Set(labels)].join(' / ') : '';
}
// The list: machine - job name (the job number when the job is not in the app).
function ceoRunListHtml() {
  const r = ceoRunFiltered();
  if (!r.length) return '<div class="cd-sub">No machine matches.</div>';
  return '<div class="cd-run-grid">' + r.map(x => { const stg = ceoRunStageLabel(x); return `<div class="cd-run-item${x.job_id ? ' is-link' : ''}"${x.job_id ? ` onclick="ceoDashOpenJob(${x.job_id})" title="Open ${esc(lcJobNo(x.new_job))}"` : ''}>
      <b>${esc(x.machine)}</b>${stg ? ` <small style="color:var(--text2);font-weight:600;font-size:10.5px;">· ${esc(stg)}</small>` : ''}<span>${esc(x.job_name || lcJobNo(x.new_job))}${ceoRunManualTag(x)}</span></div>`; }).join('') + '</div>';
}
// See more: machine - stage - job no. - job name - company - since.
function ceoRunTableHtml() {
  const r = ceoRunFiltered();
  if (!r.length) return '<div class="cd-sub">No machine matches.</div>';
  return `<table class="cd-run-tbl"><thead><tr><th>Machine</th><th>Stage</th><th>Job No.</th><th>Job Name</th><th>Company</th><th>Since</th></tr></thead><tbody>${r.map(x => `<tr>
      <td><b>${esc(x.machine)}</b></td>
      <td style="color:var(--text2);">${esc(ceoRunStageLabel(x) || '—')}</td>
      <td>${x.job_id ? `<a onclick="ceoDashOpenJob(${x.job_id})">${esc(lcJobNo(x.new_job))}</a>` : esc(lcJobNo(x.new_job))}${ceoRunManualTag(x)}</td>
      <td>${esc(x.job_name || '')}</td><td>${esc(x.new_company || '')}</td><td style="white-space:nowrap;">${ceoRunSince(x)}</td></tr>`).join('')}</tbody></table>`;
}
// Typing in the search keeps the cursor: only the list and the count redraw.
function ceoDashRunSearch(v) {
  ceoDash.runQ = v;
  const el = document.getElementById('cd-run-list'); if (el) el.innerHTML = ceoRunListHtml();
  const n = document.getElementById('cd-run-n'); if (n) n.textContent = ceoRunCountText();
}
function ceoDashOpenJob(id) {
  const pop = ceoDash.open, y = pageScrollY();
  ceoDash.open = '';
  jobsReturn = {
    where: 'jobs', backLabel: 'Dashboard', label: 'E-' + id, tone: 'brand', float: true,
    reopen: () => { setMode('dashboard'); ceoDash.open = pop; renderCeoDash(); requestAnimationFrame(() => pageScrollTo(y)); },
  };
  view = 'all'; jobsMilFocus = null; jobsJobFocus = id;
  setMode('jobs');
  renderTabs();
  renderJobs();
  renderJobsReturnBar();
  pageScrollTo(0);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ceoDash.open && mode === 'dashboard') ceoDashCloseMore(); });
function ceoDashRangeBar(prefix, range, dfrom, dto, onRange, onCustom, reload) {
  const opts = CEO_DASH_RANGES.map(([v, l]) => `<option value="${v}" ${range === v ? 'selected' : ''}>${l}</option>`).join('');
  const custom = range === 'custom' ? `
      <input type="date" id="${prefix}dfrom" class="filter" value="${esc(dfrom)}" onchange="${onCustom}()" style="padding:6px;">
      <span style="color:var(--text2);font-size:12px;">to</span>
      <input type="date" id="${prefix}dto" class="filter" value="${esc(dto)}" onchange="${onCustom}()" style="padding:6px;">` : '';
  return `<div class="cd-bar">
      <select class="filter" onchange="${onRange}(this.value)">${opts}</select>
      ${custom}
      <button class="btn btn-sm" onclick="${reload}()" title="Load the latest figures">Refresh</button>
      <span class="cd-range-label">${range === 'custom' && !(dfrom && dto) ? 'Pick both dates' : esc(ceoDashRangeText(ceoDashRangeBounds(range, dfrom, dto)))}</span>
    </div>`;
}
function renderCeoDash() {
  const el = document.getElementById('ceo-dash');
  if (!el || mode !== 'dashboard') return;
  const fmt = v => (+v || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const date = ms => ms == null ? '' : esc(fmtDMY(ceoDashIso(ms)) || '');
  const dmy = d => d ? esc(fmtDMY(String(d).slice(0, 10)) || '') : '';
  const f = ceoDashFigures();
  // A tile = label + total (+ a short line). Its details stay out of the way
  // until "See more" opens them in a pop-up.
  const details = {};
  const tile = (key, fam, label, value, sub, more) => {
    const action = { created: 'View jobs', delivered: 'View deliveries', uc: 'View deliveries' }[key] || 'View breakdown';
    if (more) details[key] = { fam, label, more };
    return `<div class="cd-tile cd-${fam}"><div class="cd-label">${label}</div><div class="cd-value">${value}</div>${sub ? `<div class="cd-sub">${sub}</div>` : ''}${more ? `<div class="cd-foot"><button class="cd-more" onclick="ceoDashMore('${key}')"><span class="cd-action-label">${action}</span></button></div>` : ''}</div>`;
  };
  const job = j => `<a onclick="ceoDashOpenJob(${j.id})">E-${j.id}</a> ${esc(j.name || '')}`;
  // The same with the purple MIL sign on a MIL job (Ready to Deliver, Partly delivered).
  const jobMil = j => job(j) + ((j.stock_group_name || j.group_job_id) ? ' <span class="mil-sign" style="vertical-align:1px;">MIL</span>' : '');
  const list = (items, empty) => items.length ? `<div class="cd-list">${items.join('')}</div>` : `<div class="cd-sub">${empty}</div>`;
  const row = (left, right) => `<div><span>${left}</span><b>${right}</b></div>`;
  const head = t => `<div class="cd-pop-h">${t}</div>`;
  const jobList = (arr, right, empty) => () => list(arr.map(j => row(job(j), right(j))), empty);
  const due = j => j.deadline ? 'due ' + dmy(j.deadline) : '';
  const seeMoney = isSuperAdmin() || hasPerm('job_btn_pricing', 'view') || hasPerm('rpt_sale_report', 'view') || hasPerm('products_btn_revenue', 'view');
  const paperVal = !f.paperLoaded ? '…' : [f.packets ? fmt(f.packets) + ' pkts' : '', f.reams ? fmt(f.reams) + ' reams' : ''].filter(Boolean).join(' · ') || '0';
  const p = f.prod;
  const prodTiles = !p ? '<div class="cd-tile cd-prod"><div class="cd-label">Production</div><div class="cd-sub">Loading…</div></div>'
    : p.error ? `<div class="cd-tile cd-prod"><div class="cd-label">Production</div><div class="cd-sub">Could not load (${esc(p.error)}).</div></div>`
    : `${CEO_DASH_STAGES.map(([key, label, unit, doneText]) => {
        const s = p[key];
        const nUp = key === 'printing' && s.mult > s.sheets ? ` · ${fmt(s.mult)} with N-up` : '';
        const jobsTxt = x => `${fmt(x)} job${x === 1 ? '' : 's'}`;
        return tile('prod-' + key, 'prod', label, fmt(s.sheets), doneText + nUp, () =>
          list(s.machines.map(m => row(esc(m.machine), `${fmt(m.sheets)} ${unit}${key === 'printing' && m.mult > m.sheets ? ` (${fmt(m.mult)} N-up)` : ''} · wastage ${fmt(m.waste)} · ${jobsTxt(m.jobs)}`)), 'Nothing recorded')
          + `<div class="cd-sub" style="margin-top:8px;">Total: ${fmt(s.sheets)} ${unit}${nUp} · wastage ${fmt(s.waste)} · ${jobsTxt(s.jobs)}</div>`);
      }).join('')}`;
  if (ceoDash.running && ceoDash.running.length) details.running = { fam: 'prod', label: 'Running now', more: ceoRunTableHtml };
  const body = `
    ${ceoDashRangeBar('cd-', ceoDash.range, ceoDash.dfrom, ceoDash.dto, 'setCeoDashRange', 'setCeoDashCustom', 'loadCeoDash')}
    ${ceoDash.err ? `<div class="cd-sub" style="color:#991b1b;">Paper figures could not load: ${esc(ceoDash.err)}</div>` : ''}

    <div class="cd-zone cd-zone-1">
    <div class="cd-sec">Period summary</div>
    <div class="cd-grid">
      ${tile('created', 'new', 'Jobs created', fmt(f.newJobs), '', () => list(f.createdList.map(x => row(job(x.j), date(x.ms))), 'No jobs created'))}
      ${tile('delivered', 'del', 'Jobs delivered', fmt(f.deliveredJobs), [f.deliveredPartial ? `${fmt(f.deliveredPartial)} partly delivered` : '', f.deliveredShade.length ? `+ ${fmt(f.deliveredShade.length)} shade card${f.deliveredShade.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '), () => list(f.deliveredList.map(x => row(job(x.j), date(x.ms) + (x.partial ? ' · partial' : ''))), 'No jobs delivered')
          + (f.deliveredShade.length ? head(`Shade cards · ${fmt(f.deliveredShade.length)} (not in sales, UC or wastage)`) + list(f.deliveredShade.map(x => row(job(x.j), date(x.ms))), '') : ''))}
      ${tile('uc', 'ship', 'UC delivered', fmt(f.uc), `${fmt(f.shipments)} shipment${f.shipments === 1 ? '' : 's'}`, () => list(f.shipList.map(x => row(job(x.j), `${fmt(x.cartons)} · ${date(x.ms)}`)), 'No deliveries'))}
      ${tile('waste', 'waste', 'Wastage', f.wastagePct == null ? '—' : fmt(f.wastagePct) + '%', f.issuedKg ? `${fmt(f.wastageKg)} of ${fmt(f.issuedKg)} kg` : 'no deliveries', () =>
          head('By company · highest first') + list(f.wasteByCompany.map(([k, v]) => row(esc(k), fmt(v) + '%')), 'No wastage recorded')
          + head('By product · highest first') + list(f.wasteByProduct.map(([k, v]) => row(esc(k), fmt(v) + '%')), 'No wastage recorded'))}
      ${tile('waste-ups', 'waste', 'Wastage UPS', fmt(f.wasteUps), `${fmt(f.wasteSheets)} sheets · ${fmt(f.wasteJobs.length)} job${f.wasteJobs.length === 1 ? '' : 's'}${f.unrecUps ? `<br><span class="cd-unrec">${fmt(Math.round(f.unrecUps))} unrecorded · ${fmt(Math.round(f.unrecSheets))} sheets</span>` : ''}`, () => `${f.unrecUps ? `<div class="cd-sub"><span class="cd-unrec">Unrecorded</span> ${fmt(Math.round(f.unrecUps))} UPS · ${fmt(Math.round(f.unrecSheets))} sheets on ${fmt(f.unrecJobs)} job${f.unrecJobs === 1 ? '' : 's'}.</div>` : ''}` + list(f.wasteJobs.map(e => row(`<a onclick="ceoDashOpenJob(${e.id})">${esc(e.idDisplay)}</a> ${esc(e.name || '')}`, `${fmt(e.ups)} UPS · ${e.sheets === null ? '— sheets' : fmt(e.sheets) + ' sheets'}${e.unrec ? ` <span class="cd-unrec" title="Unrecorded: expected from issued sheets, recorded wastage and ups, less Ready / delivered">${fmt(Math.round(e.unrec))} UPS · ${fmt(+e.unrecSheets.toFixed(1))} sh unrecorded</span>` : ''}`)), 'No wastage in this period'))}
      ${(f.alarmNeg.length || f.alarmOver.length || f.alarmIgnored.length) ? tile('alarm', 'alarm', '&#9888; Report warnings', fmt(f.alarmNeg.length + f.alarmOver.length),
          [f.alarmNeg.length ? `${fmt(f.alarmNeg.length)} wastage below 0` : '', f.alarmOver.length ? `${fmt(f.alarmOver.length)} packets over the job card` : '', f.alarmIgnored.length ? `${fmt(f.alarmIgnored.length)} ignored` : ''].filter(Boolean).join(' · ') + ' · all time', () => {
            const canIgn = seeBtn('dash_btn_ignore_warning');
            const ignBtn = (kind, r, v) => canIgn ? ` <button class="btn btn-sm" data-acc="dash_btn_ignore_warning" onclick="event.stopPropagation(); ceoDashIgnoreWarning('${kind}', ${r.id}, ${r.deliveryIndex}, ${v})" title="This one is fine - hide it (it comes back if the figure changes)" style="padding:1px 7px;font-size:10.5px;margin-left:6px;">Ignore</button>` : '';
            const undoBtn = (kind, r) => canIgn ? ` <button class="btn btn-sm" data-acc="dash_btn_ignore_warning" onclick="event.stopPropagation(); ceoDashUnignoreWarning('${kind}', ${r.id}, ${r.deliveryIndex})" title="Show this warning again" style="padding:1px 7px;font-size:10.5px;margin-left:6px;">Undo</button>` : '';
            return ``
              + (f.alarmNeg.length ? head(`Wastage UPS below 0 · ${fmt(f.alarmNeg.length)}`) + list(f.alarmNeg.map(r => row(job({ id: r.id, name: r.name }), `${fmt(r.wastage)} · ${esc(r.deliveredAt || '')}${ignBtn('wastage-negative', r, +r.wastage)}`)), '') : '')
              + (f.alarmOver.length ? head(`Packets over the job card · ${fmt(f.alarmOver.length)}`) + list(f.alarmOver.map(r => row(job({ id: r.id, name: r.name }), `${fmt(Math.round(r.pkOver.cum * 100) / 100)} of ${fmt(r.pkOver.J)} ${r.pkOver.unit} · ${esc(r.deliveredAt || '')}${ignBtn('packets-over', r, +r.pkOver.cum)}`)), '') : '')
              + (!f.alarmNeg.length && !f.alarmOver.length ? '<div class="cd-sub">No warnings left.</div>' : '')
              + (f.alarmIgnored.length ? head(`Ignored · ${fmt(f.alarmIgnored.length)}`) + list(f.alarmIgnored.map(x => row(job({ id: x.r.id, name: x.r.name }), `<span style="color:var(--text2);font-weight:500;">${esc(x.text)} · ${esc(x.r.deliveredAt || '')}</span>${undoBtn(x.kind, x.r)}`)), '') : '');
          }) : ''}
    </div>
    </div>

    <div class="cd-zone cd-zone-2">
    <div class="cd-sec">Jobs <small>· today</small></div>
    <div class="cd-grid">
      ${tile('v-new', 'new', 'New jobs', fmt(f.stage.new), 'waiting to start', jobList(f.views.new, due, 'None'))}
      ${tile('v-ctp', 'new', 'CTP', fmt(f.stage.ctp), '', jobList(f.views.ctp, due, 'None'))}
      ${tile('pending', 'stock', 'Pending Stock', fmt(f.pendingQueue.length), 'jobs waiting for paper', jobList(f.pendingQueue, j => j.sheets ? fmt(j.sheets) + ' sheets' : '', 'None'))}
      ${tile('v-active', 'prod', 'In progress', fmt(f.stage.active), '', jobList(f.views.active, j => esc(STAGES[j.stage_index || 0] || ''), 'None'))}
      ${tile('v-storage', 'ready', 'Ready to Deliver', fmt(f.stage.storage), '', () => list(f.views.storage.map(j => row(jobMil(j), due(j))), 'None'))}
      ${tile('partial', 'ship', 'Partly delivered', fmt(f.partial.length), 'left to ship', () => list(f.partial.map(x => row(jobMil(x.j), fmt(x.left) + ' left')), 'None partly delivered'))}
      ${tile('late', 'out', 'Overdue jobs', fmt(f.late.length), '', jobList(f.late, j => dmy(j.deadline), 'None past deadline'))}
      ${tile('blocked', 'block', 'Blocked', fmt(f.blocked.length), '', jobList(f.blocked, j => { const s = (j.stages || {})[j.stage_index || 0] || {}; return esc(STAGES[j.stage_index || 0] || '') + (s.notes ? ' · ' + esc(s.notes) : ''); }, 'Nothing blocked'))}
    </div>
    </div>

    ${ceoDash.running && ceoDash.running.length ? `<div class="cd-zone cd-zone-2">
    <div class="cd-sec">Running now <small>· from QA's line clearance - each machine's latest New Job</small></div>
    <div class="cd-run">
      <div class="cd-run-bar">
        <input type="search" class="filter" placeholder="Search machine, job, company..." value="${esc(ceoDash.runQ || '')}" oninput="ceoDashRunSearch(this.value)">
        <span class="cd-run-n" id="cd-run-n">${ceoRunCountText()}</span>
        <button class="cd-more" onclick="ceoDashMore('running')">View machines</button>
      </div>
      <div id="cd-run-list">${ceoRunListHtml()}</div>
    </div>
    </div>` : ''}

    <div class="cd-zone cd-zone-3">
    <div class="cd-sec">Production &amp; MIL <small>· one date filter for both</small></div>
    ${ceoDashRangeBar('cd-p', ceoDash.prange, ceoDash.pdfrom, ceoDash.pdto, 'setCeoDashProdRange', 'setCeoDashProdCustom', 'loadCeoDashProd')}
    <div class="cd-grid cd-fill">
      ${prodTiles}
    </div>
    <div class="cd-subsec">MIL <small>· as on ${esc(fmtDMY(f.milAsOf || localDateISO()))}${f.milAsOf ? '' : ' (today)'}</small></div>
    <div class="cd-grid cd-fill">
      ${tile('mil-rs', 'mil cd-wide', 'MIL ready &amp; shipped', `<span class="cd-pair"><span><b style="color:#15803d;">${fmt(f.milTot.ready)}</b> <small>ready</small></span><span><b style="color:#ca8a04;">${fmt(f.milTot.shipped)}</b> <small>shipped</small></span></span>`, `${fmt(f.mil.length)} MIL products`, () => ceoDashMilTable(f.mil) + ceoDashMilLink())}
      ${tile('mil-low', f.milLow.length ? 'out' : 'mil', 'Needs refill', fmt(f.milLow.length), 'ready below MIL Qty', () => list(f.milLow.map(r => row(esc(r.product), `ready ${fmt(r.ready)} of ${fmt(r.milQty)} · <b style="color:#dc2626;">short ${fmt(r.short)}</b>`)), 'Every MIL product has its MIL Qty ready') + ceoDashMilLink())}
    </div>
    </div>

    <div class="cd-zone cd-zone-4">
    <div class="cd-sec">Stock</div>
    <div class="cd-subsec">Paper issued <small>· its own date filter</small></div>
    ${ceoDashRangeBar('cd-s', ceoDash.srange, ceoDash.sdfrom, ceoDash.sdto, 'setCeoDashStockRange', 'setCeoDashStockCustom', 'loadCeoDashStock')}
    <div class="cd-grid cd-fill">
      ${(() => {
        const iu = f.issuedUsed;
        const u = x => [x.pkts ? fmt(x.pkts) + ' pkts' : '', x.reams ? fmt(x.reams) + ' reams' : ''].filter(Boolean).join(' + ') || '0';
        // Offcut was issued no fresh paper: left out of the difference, shown apart.
        const signed = (d, un) => Math.abs(d) < 0.005 ? '' : (d > 0 ? '+' : '') + fmt(d) + ' ' + un;
        const off = iu.off;
        const partsSum = (x, pick) => x.parts.reduce((a, q) => { if (pick(q)) a[q.ream ? 'reams' : 'pkts'] += q.pk; return a; }, { pkts: 0, reams: 0 });
        const partsTxt = x => x.parts.map(q => `${q.label} ${fmt(q.pk)} ${q.ream ? 'reams' : 'pkts'}`).join(' + ') + ((x.off.pkts || x.off.reams) ? ` · offcut ${u(x.off)}` : '');
        // Owner, 2026-11-14: Used = E jobs printed (fresh or offcut) + manual jobs (fresh or offcut); sold /
        // damaged also left. Issued - all of it = the difference: 0 = all accounted for.
        const add = (...xs) => xs.reduce((a, x) => ({ pkts: a.pkts + (x.pkts || 0), reams: a.reams + (x.reams || 0) }), { pkts: 0, reams: 0 });
        const usedAll = add(iu.used, iu.manual);
        const hasOther = iu.other.pkts || iu.other.reams;
        const value = !iu.loaded ? '…' : `<span class="cd-pair"><span><b style="color:#1d4ed8;">${u(iu.issued)}</b> <small>issued</small></span><span><b style="color:#15803d;">${u(usedAll)}</b> <small>used</small></span><span><b style="color:#7c3aed;">${u(iu.delivered)}</b> <small>delivered</small></span></span>`;
        const sub = !iu.loaded ? 'loading…' : '';   // the breakdown is in See more (owner, 2026-11-14)
        const manualList = iu.manualRows.map(r => row(`Manual job ${esc(extractManualJobCardNo(r.t.notes) || '—')}${r.off ? ' <small style="color:#0369a1;font-weight:700;">OFFCUT</small>' : ''}`,
          `${esc([r.t.paper_type, r.t.item_size, r.t.item_gsm ? r.t.item_gsm + 'gsm' : ''].filter(Boolean).join(' '))} · ${fmt(r.v)} ${r.un} · ${esc(fmtDMYT12(r.t.created_at))}`));
        const otherList = iu.otherRows.map(r => row(`${esc(String(r.t.reason || '').replace(/^./, c => c.toUpperCase()))}${r.off ? ' <small style="color:#0369a1;font-weight:700;">OFFCUT</small>' : ''}`,
          `${esc([r.t.paper_type, r.t.item_size, r.t.item_gsm ? r.t.item_gsm + 'gsm' : ''].filter(Boolean).join(' '))} · ${fmt(r.v)} ${r.un} · ${esc(fmtDMYT12(r.t.created_at))}`));
        // A job printed on offcut was issued no fresh paper: not short, so no red.
        // Issued to the job against its fresh (not offcut) card paper, pkts and reams each on their own.
        const gap = x => { const card = partsSum(x, () => true), fresh = { pkts: card.pkts - x.off.pkts, reams: card.reams - x.off.reams };
          return [['pkts', x.issued.pkts - fresh.pkts], ['reams', x.issued.reams - fresh.reams]].filter(([, d]) => Math.abs(d) >= 0.005)
            .map(([un, d]) => ` · <b style="color:${d > 0 ? '#b45309' : '#b91c1c'};">${d > 0 ? '+' : ''}${fmt(d)} ${un}</b>`).join(''); };
        // By company (owner, 2026-11-03): issued vs used per company, most used first.
        const byCo = new Map();
        for (const x of iu.usedJobs) {
          const name = String(x.j.client || '').trim() || '—', k = name.toLowerCase();
          const e = byCo.get(k) || { name, jobs: 0, issued: { pkts: 0, reams: 0 }, used: { pkts: 0, reams: 0 }, delivered: { pkts: 0, reams: 0 }, off: { pkts: 0, reams: 0 } };
          e.jobs++; e.issued.pkts += x.issued.pkts; e.issued.reams += x.issued.reams;
          for (const q of x.parts) { const un = q.ream ? 'reams' : 'pkts'; e.used[un] += q.pk; e.delivered[un] += q.delivered; }
          e.off.pkts += x.off.pkts; e.off.reams += x.off.reams;
          byCo.set(k, e);
        }
        const coDiff = e => { const d = { pkts: e.issued.pkts - (e.used.pkts - e.off.pkts), reams: e.issued.reams - (e.used.reams - e.off.reams) };
          return [d.pkts, d.reams].some(v => Math.abs(v) >= 0.005) ? ' · ' + [['pkts', d.pkts], ['reams', d.reams]].filter(([, v]) => Math.abs(v) >= 0.005).map(([un, v]) => `<b style="color:${v > 0 ? '#b45309' : '#b91c1c'};">${v > 0 ? '+' : ''}${fmt(v)} ${un}</b>`).join(' ') : ''; };
        const coRows = [...byCo.values()].sort((a, b) => (b.used.pkts + b.used.reams) - (a.used.pkts + a.used.reams))
          .map(e => row(`${esc(e.name)} <small style="color:var(--text2);">${fmt(e.jobs)} job${e.jobs === 1 ? '' : 's'}</small>`, `issued to these jobs ${u(e.issued)} · used ${u(e.used)} · delivered ${u(e.delivered)}${coDiff(e)}${(e.off.pkts || e.off.reams) ? ` · <span style="color:var(--text2);font-weight:500;">${u(e.off)} on offcut</span>` : ''}`));
        // See more, simple (owner, 2026-11-14): a small summary table, one line on what each means, then the
        // manual jobs (one line per job), companies and jobs as tables - each opened with a tap.
        const nn = v => Math.abs(v) < 0.005 ? '<span style="color:var(--text3);">—</span>' : fmt(v);
        const sg = v => Math.abs(v) < 0.005 ? '<span style="color:var(--text3);">—</span>' : `<b style="color:${v > 0 ? '#b45309' : '#b91c1c'};">${v > 0 ? '+' : ''}${fmt(v)}</b>`;
        const th = 'padding:6px 8px;font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--text2);border-bottom:2px solid var(--border);';
        const td = 'padding:6px 8px;border-bottom:1px solid var(--border);';
        const tbl = (heads, rows, empty) => rows.length ? `<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead><tr>${heads.map((h, k) => `<th style="${th}text-align:${k ? 'right' : 'left'};">${h}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(r => `<tr>${r.map((c, k) => `<td style="${td}text-align:${k ? 'right' : 'left'};${k ? 'white-space:nowrap;' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
          : `<div class="cd-sub" style="padding:6px 0;">${empty}</div>`;
        const fold = (title, inner) => `<details style="margin-top:10px;border:1px solid var(--border);border-radius:8px;padding:6px 10px;"><summary style="cursor:pointer;font-weight:800;font-size:13px;">${title}</summary><div style="margin-top:6px;">${inner}</div></details>`;
        const summary = tbl(['', 'Packets', 'Reams'], [
          ['<b style="color:#1d4ed8;">Issued</b> <small style="color:var(--text2);">from the store</small>', nn(iu.issued.pkts), nn(iu.issued.reams)],
          [`<b style="color:#15803d;">Used on E jobs</b> <small style="color:var(--text2);">${fmt(iu.usedJobs.length)} printed</small>`, nn(iu.used.pkts), nn(iu.used.reams)],
          [`<b style="color:#15803d;">Used on manual jobs</b> <small style="color:var(--text2);">${fmt(new Set(iu.manualRows.map(r => extractManualJobCardNo(r.t.notes) || '—')).size)} jobs</small>`, nn(iu.manual.pkts), nn(iu.manual.reams)],
          ...(hasOther ? [['Sold / damaged', nn(iu.other.pkts), nn(iu.other.reams)]] : []),
          ['<b style="color:#7c3aed;">Delivered</b>', nn(iu.delivered.pkts), nn(iu.delivered.reams)],
        ], '');
        // Manual jobs: one line per job number.
        const mj = new Map();
        for (const r of iu.manualRows) {
          const no = extractManualJobCardNo(r.t.notes) || '—';
          const e = mj.get(no) || { no, papers: new Set(), pkts: 0, reams: 0, off: false, ms: 0 };
          e.papers.add([r.t.paper_type, r.t.item_size, r.t.item_gsm ? r.t.item_gsm + 'gsm' : ''].filter(Boolean).join(' '));
          e[r.un] += r.v; if (r.off) e.off = true;
          e.ms = Math.max(e.ms, new Date(r.t.created_at).getTime() || 0);
          mj.set(no, e);
        }
        const mjRows = [...mj.values()].sort((a, c) => c.ms - a.ms).map(e => [`<b>${esc(e.no)}</b>${e.off ? ' <small style="color:#0369a1;font-weight:700;">OFFCUT</small>' : ''}<div style="font-size:11px;color:var(--text2);">${esc([...e.papers].join(', '))}</div>`, nn(e.pkts), nn(e.reams), e.ms ? esc(fmtDMY(localDateISO(new Date(e.ms)))) : '']);
        const coTbl = [...byCo.values()].sort((a, c) => (c.used.pkts + c.used.reams) - (a.used.pkts + a.used.reams))
          .map(e => [`${esc(e.name)} <small style="color:var(--text2);">${fmt(e.jobs)}</small>`, u(e.used), u(e.delivered)]);
        const jobTbl = iu.usedJobs.map(x => {
          const card = partsSum(x, () => true), got = { pkts: x.issued.pkts + x.off.pkts, reams: x.issued.reams + x.off.reams };
          const dlv = partsSum({ parts: x.parts.map(q => ({ ...q, pk: q.delivered })) }, () => true);
          const diff = [['pkts', got.pkts - card.pkts], ['reams', got.reams - card.reams]].filter(([, v]) => Math.abs(v) >= 0.005)
            .map(([un, v]) => `${sg(v)} ${un}`).join(' ') || sg(0);
          return [job(x.j), u(card), u(got), u(dlv), diff];
        });
        // See more by company (owner, 2026-11-14): what each company's jobs were issued in the period, used
        // (the jobs printed in it) and delivered - tap a company for its jobs. Manual jobs and sold / damaged on
        // their own lines; the total is the tile's figures.
        const Zc = () => ({ pkts: 0, reams: 0 });
        const cos = new Map();
        const coOf = name => { const nm = companyNameOf(name) || '—', k = nm.toLowerCase(); if (!cos.has(k)) cos.set(k, { name: nm, issued: Zc(), used: Zc(), delivered: Zc(), jobs: [] }); return cos.get(k); };
        for (const t of (ceoDash.txs || [])) {
          if (!(t.change < 0) || !t.job_id || t.reason === 'manual-job-card' || t.reason === 'offcut') continue;   // moved to offcut has its own line
          const jj = (jobs || []).find(x => x.id === t.job_id);
          coOf(jj ? jj.client : '(job deleted)').issued[isReamPaper(t.paper_type) ? 'reams' : 'pkts'] += Math.abs(t.change) / packetSize(t.paper_type || '');
        }
        for (const x of iu.usedJobs) { const e = coOf(x.j.client); for (const q of x.parts) { const k = q.ream ? 'reams' : 'pkts'; e.used[k] += q.pk; e.delivered[k] += q.delivered; } e.jobs.push(x); }
        const sumRows = (rows, pick) => rows.reduce((a, r) => { a[r.un] += r.v; return a; }, Zc());
        const manualIss = sumRows(iu.manualRows.filter(r => !r.off)), soldIss = sumRows(iu.otherRows.filter(r => !r.off));
        const offIss = iu.toOffcut;
        const grid = 'display:grid;grid-template-columns:minmax(0,1.5fr) repeat(3,minmax(0,1fr));gap:8px;align-items:center;';
        const cell = x => `<span style="text-align:right;white-space:nowrap;">${u(x)}</span>`;
        const dash = '<span style="text-align:right;color:var(--text3);">—</span>';
        const tdS = 'padding:5px 6px;border-bottom:1px solid var(--border);';
        const jobsTable = list2 => `<table style="width:100%;border-collapse:collapse;font-size:12.5px;margin:4px 0 6px;">
            <thead><tr style="color:var(--text2);font-size:10.5px;text-transform:uppercase;"><th style="${tdS}text-align:left;">Job</th><th style="${tdS}text-align:right;">Card</th><th style="${tdS}text-align:right;">Issued to it</th><th style="${tdS}text-align:right;">Delivered</th><th style="${tdS}text-align:right;">Difference</th></tr></thead>
            <tbody>${list2.map(x => {
              const card = partsSum(x, () => true), got = { pkts: x.issued.pkts + x.off.pkts, reams: x.issued.reams + x.off.reams };
              const dl = partsSum({ parts: x.parts.map(q => ({ ...q, pk: q.delivered })) }, () => true);
              const d = [['pkts', got.pkts - card.pkts], ['reams', got.reams - card.reams]].filter(([, v]) => Math.abs(v) >= 0.005)
                .map(([un, v]) => `<b style="color:${v > 0 ? '#b45309' : '#b91c1c'};">${v > 0 ? '+' : ''}${fmt(v)} ${un}</b>`).join(' ') || '<span style="color:var(--text3);">—</span>';
              return `<tr><td style="${tdS}">${job(x.j)}</td><td style="${tdS}text-align:right;white-space:nowrap;">${u(card)}</td><td style="${tdS}text-align:right;white-space:nowrap;">${u(got)}</td><td style="${tdS}text-align:right;white-space:nowrap;">${u(dl)}</td><td style="${tdS}text-align:right;white-space:nowrap;">${d}</td></tr>`;
            }).join('')}</tbody></table>`;
        const coRow = e => `<details style="border-bottom:1px solid var(--border);"><summary style="${grid}padding:7px 4px;cursor:pointer;font-size:13px;"><span style="font-weight:700;">&#9656; ${esc(e.name)} <small style="color:var(--text2);font-weight:500;">${fmt(e.jobs.length)} printed</small></span>${cell(e.issued)}${cell(e.used)}${cell(e.delivered)}</summary>
            ${e.jobs.length ? jobsTable(e.jobs) : '<div class="cd-sub" style="padding:4px 6px 8px;">No job of this company printed in the period - its paper is still waiting to print.</div>'}</details>`;
        const plainRow = (label, iss, used) => `<div style="${grid}padding:7px 4px;border-bottom:1px solid var(--border);font-size:13px;"><span style="font-weight:700;">${label}</span>${cell(iss)}${used ? cell(used) : dash}${dash}</div>`;
        const coList = [...cos.values()].sort((a2, b2) => (b2.used.pkts + b2.used.reams * 5 + b2.issued.pkts + b2.issued.reams * 5) - (a2.used.pkts + a2.used.reams * 5 + a2.issued.pkts + a2.issued.reams * 5));
        const zeroX = x => Math.abs(x.pkts) < 0.005 && Math.abs(x.reams) < 0.005;
        return tile('issued-used', 'stock cd-wide', 'Packets issued vs used vs delivered', value, sub, iu.loaded ? () =>
          `<div style="${grid}padding:4px;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;color:var(--text2);border-bottom:2px solid var(--border);"><span>Company</span><span style="text-align:right;">Issued</span><span style="text-align:right;">Used</span><span style="text-align:right;">Delivered</span></div>`
          + (coList.length ? coList.map(coRow).join('') : '<div class="cd-sub" style="padding:6px;">No E job paper in this period</div>')
          + (!zeroX(manualIss) || !zeroX(iu.manual) ? plainRow('Manual jobs', manualIss, iu.manual) : '')
          + (!zeroX(offIss) ? plainRow('Moved to offcut', offIss, null) : '')
          + (!zeroX(soldIss) ? plainRow('Sold / damaged', soldIss, null) : '')
          + `<div style="${grid}padding:8px 4px;font-size:13px;font-weight:800;border-top:2px solid var(--border);"><span>Total</span>${cell(iu.issued)}${cell(usedAll)}${cell(iu.delivered)}</div>`
          + (iu.waived.length ? `<div class="cd-sub" style="margin-top:8px;">Processed without paper (not counted): ${iu.waived.map(x => job(x.j)).join(', ')}</div>` : '')
          : null);
      })()}
      ${(() => {
        // Where the issued paper went (owner, 2026-11-14): the paper issued in the period, followed to today.
        // E jobs: a printed job's card is shared out by how much of its paper came in the period (issued 40 of
        // its 50 -> 80% of its card); what it was issued above that is the difference. Offcut is followed through
        // the offcut stock first in, first out. Issued = everything below; the difference should be 0.
        const iu = f.issuedUsed, b = ceoDash.bal;
        const Z = () => ({ pkts: 0, reams: 0 }), z = v => Math.abs(v) < 0.005;
        const u = x => [!z(x.pkts) ? fmt(x.pkts) + ' pkts' : '', !z(x.reams) ? fmt(x.reams) + ' reams' : ''].filter(Boolean).join(' + ') || '0';
        const sgn = x => [['pkts', x.pkts], ['reams', x.reams]].filter(([, v]) => !z(v)).map(([un, v]) => (v > 0 ? '+' : '') + fmt(v) + ' ' + un).join(' · ');
        const ready = iu.loaded && b && !b.error && Array.isArray(b.jobs);
        if (!ready) return tile('paper-balance', 'stock cd-wide', 'Where the issued paper went', b && b.error ? '—' : '…', b && b.error ? 'could not load: ' + esc(b.error) : 'loading…', null);
        const add = (a, x) => { a.pkts += +x.pkts || 0; a.reams += +x.reams || 0; return a; };
        const unOf = t => isReamPaper(t) ? 'reams' : 'pkts';
        // Per job: each paper it got (type, size, gsm, offcut or not) - issued in the period / ever.
        const keyOf = (t, sz, g, off) => [t, sz, g, off ? 'offcut' : ''].map(x => String(x == null ? '' : x).trim().toLowerCase()).join('|');
        const itKey = id => { const it = (inventoryAll || []).find(i => i.id === Number(id)); return it ? keyOf(it.paper_type, it.size, it.gsm, it.is_offcut) : ''; };
        const per = new Map();
        for (const r of b.jobs) {
          const e = per.get(r.job_id) || { id: r.job_id, name: r.name, deleted: r.deleted, period: Z(), total: Z(), keys: new Map() };
          const un = unOf(r.paper_type), ps = packetSize(r.paper_type || '');
          const k = keyOf(r.paper_type, r.size, r.gsm, r.offcut);
          const kk = e.keys.get(k) || { un, period: 0, total: 0 };
          // Sent to offcut from this paper (owner, 2026-11-17): off the issue - it is Moved to offcut now.
          const retP = Math.min(+r.s_ret_period || 0, +r.s_period || 0) / ps, retT = (+r.s_ret_total || 0) / ps;
          kk.period += (+r.s_period || 0) / ps - retP; kk.total += (+r.s_total || 0) / ps - retT;
          e.keys.set(k, kk);
          e.period[un] += (+r.s_period || 0) / ps; e.total[un] += (+r.s_total || 0) / ps;
          e.ret = e.ret || Z(); e.ret[un] += retP;
          per.set(r.job_id, e);
        }
        const E = { all: Z(), delivered: Z(), notDelivered: Z(), notPrinted: Z(), diff: Z(), deleted: Z(), ignored: Z(), sentOff: Z() };
        const rows = { printed: [], notPrinted: [], deleted: [] };
        for (const e of per.values()) {
          add(E.all, e.period);
          const j = e.deleted ? null : (jobs || []).find(x => x.id === e.id);
          if (!j) { add(E.deleted, e.period); rows.deleted.push(e); continue; }
          const ret = e.ret || Z();
          add(E.sentOff, ret);
          const printed = !j.is_shade_card && (j.stage_index || 0) >= 2 && jobLeftPrintingMs(j) != null;
          if (!printed) { add(E.notPrinted, { pkts: e.period.pkts - ret.pkts, reams: e.period.reams - ret.reams }); rows.notPrinted.push({ e, j }); continue; }
          // The card and its delivered share, per unit (as Packets issued vs used reads them).
          const parts = ceoDashJobParts(j);
          const isMil = !!(j.stock_group_name || j.group_job_id);
          const shipped = (Array.isArray(j.deliveries) && j.deliveries.length > 0) || (j.stage_index || 0) >= STAGES.length - 1;
          const totalPk = parseFloat((j.particulars || {}).quantity_of_packets) || 0;
          const r = isMil ? (totalPk > 0 ? jobDeliveredPackets(j) / totalPk : 0) : 0;
          const card = Z(), dlv = Z();
          for (const q of parts) { const k = q.ream ? 'reams' : 'pkts'; card[k] += q.pk; dlv[k] += isMil ? q.base * r : (shipped ? q.pk : 0); }
          // The card's packets go to the paper that matches it first (owner, 2026-11-16); what is left is shared out
          // over the job's other papers of that unit (by what is left of them, else by what they got).
          const usedK = new Map([...e.keys.keys()].map(k => [k, 0]));
          const leftK = new Map([...e.keys].map(([k, v]) => [k, v.total]));
          const rest = Z();
          for (const q of parts) {
            const un = q.ream ? 'reams' : 'pkts';
            let need = q.pk;
            const k = itKey(q.itemId);
            if (k && leftK.has(k)) { const take = Math.min(need, Math.max(0, leftK.get(k))); usedK.set(k, usedK.get(k) + take); leftK.set(k, leftK.get(k) - take); need -= take; }
            rest[un] += need;
          }
          for (const un of ['pkts', 'reams']) {
            if (z(rest[un])) continue;
            const ks = [...e.keys].filter(([, v]) => v.un === un).map(([k]) => k);
            if (!ks.length) continue;
            const remSum = ks.reduce((a, k) => a + Math.max(0, leftK.get(k)), 0), totSum = ks.reduce((a, k) => a + e.keys.get(k).total, 0);
            for (const k of ks) usedK.set(k, usedK.get(k) + rest[un] * (remSum > 0 ? Math.max(0, leftK.get(k)) / remSum : totSum > 0 ? e.keys.get(k).total / totSum : 1 / ks.length));
          }
          const x = { e, j, used: Z(), dlv: Z(), diff: Z(), gap: Z() };
          for (const [k, v] of e.keys) x.gap[v.un] += v.total - usedK.get(k);
          x.fp = Math.round((x.gap.pkts + x.gap.reams * 1000) * 100) / 100;
          for (const [k, v] of e.keys) {
            if (z(v.period)) continue;
            const u = usedK.get(k) * v.period / Math.max(v.total, v.period);   // this period's share of that paper
            x.used[v.un] += u; x.diff[v.un] += v.period - u;
          }
          for (const un of ['pkts', 'reams']) x.dlv[un] = card[un] > 0 ? x.used[un] * Math.min(1, dlv[un] / card[un]) : 0;
          E.delivered.pkts += x.dlv.pkts; E.delivered.reams += x.dlv.reams;
          E.notDelivered.pkts += x.used.pkts - x.dlv.pkts; E.notDelivered.reams += x.used.reams - x.dlv.reams;
          // Marked (owner, 2026-11-16) while the job's figures stay the same: sent to offcut (only an extra, +), or ignored.
          const igMap = ceoDash.ignored instanceof Map ? ceoDash.ignored : new Map();
          const held = kind => { const m = igMap.get(ceoWarnKey(kind, j.id, 0)); return !!m && (m.value === null || Math.abs(+m.value - x.fp) < 0.01); };
          x.sentOff = held('paper-diff-offcut') && (x.diff.pkts > 0.005 || x.diff.reams > 0.005);
          x.ignored = !x.sentOff && held('paper-diff');
          add(x.sentOff ? E.sentOff : x.ignored ? E.ignored : E.diff, x.diff);
          rows.printed.push(x);
        }
        const manualRows = iu.manualRows.filter(r => !r.off), soldRows = iu.otherRows.filter(r => !r.off);
        const manual = manualRows.reduce((a, r) => { a[r.un] += r.v; return a; }, Z());
        const sold = soldRows.reduce((a, r) => { a[r.un] += r.v; return a; }, Z());
        const off = { moved: Z(), e: Z(), manual: Z(), other: Z(), still: Z() };
        for (const k of ['pkts', 'reams']) { const o = (b.offcut || {})[k]; if (o) for (const c of Object.keys(off)) off[c][k] = +o[c] || 0; }
        const toOff = iu.toOffcut;
        // The traced parts add up to what was moved to offcut (a reversed or edge row can shift the trace a little).
        for (const k of ['pkts', 'reams']) { const m = off.moved[k]; if (m > 0) for (const c of ['e', 'manual', 'other', 'still']) off[c][k] = off[c][k] * toOff[k] / m; }
        // Anything else that left the store (a stock-out the lines above do not cover).
        const rest = { pkts: iu.issued.pkts - E.all.pkts - manual.pkts - toOff.pkts - sold.pkts, reams: iu.issued.reams - E.all.reams - manual.reams - toOff.reams - sold.reams };
        const D = add(add(add(Z(), E.diff), E.deleted), rest);
        const dTxt = sgn(D);
        const value = `<span class="cd-pair"><span><b style="color:#1d4ed8;">${u(iu.issued)}</b> <small>issued</small></span><span>${dTxt ? `<b style="color:#b45309;">${dTxt}</b> <small>difference</small>` : '<b style="color:#15803d;">&#10003; 0</b> <small>difference - all accounted for</small>'}</span></span>`;
        const sub = '';   // the breakdown is in See more (owner, 2026-11-14)
        const nn = v => Math.abs(v) < 0.005 ? '<span style="color:var(--text3);">—</span>' : fmt(v);
        const sv = v => Math.abs(v) < 0.005 ? '<span style="color:var(--text3);">—</span>' : `<b style="color:${v > 0 ? '#b45309' : '#b91c1c'};">${v > 0 ? '+' : ''}${fmt(v)}</b>`;
        const th = 'padding:6px 8px;font-size:11px;text-transform:uppercase;letter-spacing:.03em;color:var(--text2);border-bottom:2px solid var(--border);';
        // One line of the table: level 0 = a heading line, 1 = under it, 2 = under that.
        const line = (lvl, label, x, opt = {}) => {
          if (opt.skipEmpty && z(x.pkts) && z(x.reams)) return '';
          const pad = 8 + lvl * 20, strong = opt.total || lvl === 0;
          const cell = v => opt.signed ? sv(v) : nn(v);
          return `<tr${opt.total ? ' style="border-top:2px solid var(--border);"' : ''}>
            <td style="padding:6px 8px 6px ${pad}px;border-bottom:1px solid var(--border);${strong ? 'font-weight:800;' : lvl === 2 ? 'color:var(--text2);' : 'font-weight:600;'}">${lvl === 2 ? '&#8627; ' : ''}${label}${opt.note ? ` <small style="color:var(--text2);font-weight:500;">${opt.note}</small>` : ''}</td>
            <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;white-space:nowrap;${strong ? 'font-weight:800;' : ''}">${cell(x.pkts)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;white-space:nowrap;${strong ? 'font-weight:800;' : ''}">${cell(x.reams)}</td></tr>`;
        };
        const sentOn = !z(E.sentOff.pkts) || !z(E.sentOff.reams);
        const offOn = !z(toOff.pkts) || !z(toOff.reams) || sentOn;
        const eShown = { pkts: E.all.pkts - E.sentOff.pkts, reams: E.all.reams - E.sentOff.reams };
        const offShown = { pkts: toOff.pkts + E.sentOff.pkts, reams: toOff.reams + E.sentOff.reams };
        const printedAll = add(add(Z(), E.delivered), E.notDelivered);
        const table = `<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;margin:4px 0 8px;">
            <thead><tr><th style="${th}text-align:left;"></th><th style="${th}text-align:right;">Packets</th><th style="${th}text-align:right;">Reams</th></tr></thead>
            <tbody>
            ${line(0, '<span style="color:#1d4ed8;">Issued from the store</span>', iu.issued)}
            ${line(1, 'E jobs', eShown, { note: `${fmt(per.size)} jobs` })}
            ${line(2, 'Delivered', E.delivered, { skipEmpty: true })}
            ${line(2, 'Printed, not delivered yet', E.notDelivered, { skipEmpty: true })}
            ${line(2, 'Not printed yet', E.notPrinted, { skipEmpty: true, note: `${fmt(rows.notPrinted.length)} jobs` })}
            ${line(2, 'Issued more (+) / less (−) than the card used', E.diff, { skipEmpty: true, signed: true })}
            ${line(2, 'Job deleted since', E.deleted, { skipEmpty: true })}
            ${line(2, 'Ignored', E.ignored, { skipEmpty: true, signed: true, note: 'difference you ignored' })}
            ${line(1, 'Manual jobs', manual, { skipEmpty: true, note: `${fmt(new Set(manualRows.map(r => extractManualJobCardNo(r.t.notes) || '—')).size)} jobs` })}
            ${offOn ? line(1, 'Moved to offcut', offShown) : ''}
            ${sentOn ? line(2, 'Sent to offcut from jobs', E.sentOff, { note: 'old / extra paper of a job, sent to offcut' }) : ''}
            ${offOn ? line(2, 'Taken from offcut for E jobs', off.e, { skipEmpty: true }) : ''}
            ${offOn ? line(2, 'Taken from offcut for manual jobs', off.manual, { skipEmpty: true }) : ''}
            ${offOn ? line(2, 'Sold / damaged from offcut', off.other, { skipEmpty: true }) : ''}
            ${offOn ? line(2, 'Still in offcut', off.still, { skipEmpty: true }) : ''}
            ${line(1, 'Sold / damaged', sold, { skipEmpty: true })}
            ${line(1, 'Other stock-outs', rest, { skipEmpty: true, signed: true })}
            ${line(0, dTxt ? 'Difference' : 'Difference &#10003;', D, { total: true, signed: true })}
            </tbody></table></div>`;
        const td = 'padding:6px 8px;border-bottom:1px solid var(--border);';
        const tbl = (heads, trs, empty) => trs.length ? `<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;">
            <thead><tr>${heads.map((h, k) => `<th style="${th}text-align:${k ? 'right' : 'left'};">${h}</th>`).join('')}</tr></thead>
            <tbody>${trs.map(r => `<tr>${r.map((c, k) => `<td style="${td}text-align:${k ? 'right' : 'left'};${k ? 'white-space:nowrap;' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
          : `<div class="cd-sub" style="padding:6px 0;">${empty}</div>`;
        const fold = (title, inner) => `<details style="margin-top:10px;border:1px solid var(--border);border-radius:8px;padding:6px 10px;"><summary style="cursor:pointer;font-weight:800;font-size:13px;">${title}</summary><div style="margin-top:6px;">${inner}</div></details>`;
        const canMark = seeBtn('dash_btn_ignore_warning');
        const markBtn = (x, kind, text, tip) => ` <button class="btn btn-sm" data-acc="dash_btn_ignore_warning" onclick="event.stopPropagation(); ceoDashIgnoreWarning('${kind}', ${x.j.id}, 0, ${x.fp})" title="${tip}" style="padding:1px 7px;font-size:10.5px;margin-left:6px;">${text}</button>`;
        const diffJobs = rows.printed.filter(x => !x.sentOff && !x.ignored && (!z(x.diff.pkts) || !z(x.diff.reams)))
          .sort((a, c) => (Math.abs(c.diff.pkts) + Math.abs(c.diff.reams) * 5) - (Math.abs(a.diff.pkts) + Math.abs(a.diff.reams) * 5))
          .map(x => [job(x.j), u(x.e.period), u(x.used), [['pkts', x.diff.pkts], ['reams', x.diff.reams]].filter(([, v]) => !z(v)).map(([un, v]) => `${sv(v)} ${un}`).join(' ')
            + (canMark ? ((x.diff.pkts > 0.005 || x.diff.reams > 0.005) ? markBtn(x, 'paper-diff-offcut', 'Sent to offcut', 'The extra went to offcut (added by hand) - count it under Moved to offcut') : '')
              + markBtn(x, 'paper-diff', 'Ignore', 'This one is fine - take it out of the difference') : '')]);
        const waiting = rows.notPrinted.sort((a, c) => (c.e.period.pkts + c.e.period.reams * 5) - (a.e.period.pkts + a.e.period.reams * 5))
          .map(x => [job(x.j), nn(x.e.period.pkts), nn(x.e.period.reams)]);
        const mj = new Map();
        for (const r of manualRows) {
          const no = extractManualJobCardNo(r.t.notes) || '—';
          const e = mj.get(no) || { no, papers: new Set(), pkts: 0, reams: 0, ms: 0 };
          e.papers.add([r.t.paper_type, r.t.item_size, r.t.item_gsm ? r.t.item_gsm + 'gsm' : ''].filter(Boolean).join(' '));
          e[r.un] += r.v; e.ms = Math.max(e.ms, new Date(r.t.created_at).getTime() || 0);
          mj.set(no, e);
        }
        const mjRows = [...mj.values()].sort((a, c) => c.ms - a.ms).map(e => [`<b>${esc(e.no)}</b><div style="font-size:11px;color:var(--text2);">${esc([...e.papers].join(', '))}</div>`, nn(e.pkts), nn(e.reams)]);
        return tile('paper-balance', 'stock cd-wide', 'Where the issued paper went', value, sub, () =>
          table
          + (diffJobs.length ? fold(`Jobs whose card does not match what they were issued · ${fmt(diffJobs.length)}`, tbl(['Job', 'Issued', 'Card used', 'Difference'], diffJobs, '')) : '')
          + fold(`Not printed yet · ${fmt(waiting.length)} jobs`, tbl(['Job', 'Packets', 'Reams'], waiting, 'None'))
          + (mjRows.length ? fold(`Manual jobs · ${fmt(mjRows.length)}`, tbl(['Manual job', 'Packets', 'Reams'], mjRows, '')) : '')
          + (rows.deleted.length ? fold(`Jobs deleted since · ${fmt(rows.deleted.length)}`, tbl(['Job', 'Packets', 'Reams'], rows.deleted.map(e => [`E-${e.id} ${esc(e.name || '')}`, nn(e.period.pkts), nn(e.period.reams)]), '')) : ''));
      })()}
      ${tile('paper', 'stock', 'Paper issued', paperVal, f.paperLoaded ? fmt(f.paperKg) + ' kg (fresh paper)' : 'loading…', f.paperLoaded ? () => list(f.paperBy.map(e => row(esc(e.label), `${fmt(e.units)} ${e.ream ? 'reams' : 'pkts'} · ${fmt(e.kg)} kg`)), 'No paper issued') : null)}
      ${tile('paper-type', 'stock', 'Paper by type', f.paperLoaded ? fmt(f.paperByType.length) : '…', f.paperLoaded ? 'paper types issued' : 'loading…', f.paperLoaded ? () => list(f.paperByType.map(e => row(esc(e.type), `${fmt(e.units)} ${e.ream ? 'reams' : 'pkts'} · ${fmt(e.kg)} kg`)), 'No paper issued') : null)}
    </div>
    <div class="cd-subsec">Today</div>
    <div class="cd-grid">
      ${tile('short', f.shortPapers.some(e => e.have <= 0) ? 'out' : 'low', 'Low / Out of Stock', fmt(f.shortPapers.length), 'papers short', () => {
        const q = (e, v) => `${fmt(Math.max(0, v) / e.ps)} ${e.unit}`;
        return list(f.shortPapers.map(e => row(`${esc(e.label)} <small style="color:${e.have <= 0 ? '#dc2626' : '#b45309'};font-weight:700;">${e.have <= 0 ? 'OUT' : 'LOW'}</small>`,
            `used ${q(e, e.used)} · have ${q(e, e.have)} · <span style="color:#dc2626;">need ${q(e, e.want - e.have)} more</span>${e.need > e.used ? ` <small style="color:var(--text2);font-weight:500;">(pending jobs need ${q(e, e.need)})</small>` : ''}`)),
            'Enough paper for what was used in this period');
      })}
      ${(() => {
        // Due this week is part of Pending imports (owner, 2026-11-14).
        const lbl = i => esc([i.paper_type, i.size, i.gsm ? i.gsm + 'gsm' : ''].filter(Boolean).join(' '));
        const soonIds = new Set(f.importsSoon.map(x => x.i.id));
        const subTxt = f.importsSoon.length ? `${fmt(f.importsSoon.length)} due this week${f.importsOverdue ? ` · <b style="color:#dc2626;">${fmt(f.importsOverdue)} late</b>` : ''}` : 'none due this week';
        return tile('imports', 'import', 'Pending imports', fmt(f.imports.length), subTxt, () =>
          head(`Due this week · ${fmt(f.importsSoon.length)}`)
          + list(f.importsSoon.map(x => row(lbl(x.i), `${fmt(x.i.packets)} · ${dmy(x.d)}${x.d < localDateISO() ? ' <b style="color:#dc2626;">late</b>' : ''}`)), 'Nothing due in the next 7 days')
          + head(`Later · ${fmt(f.imports.length - soonIds.size)}`)
          + list(f.imports.filter(i => !soonIds.has(i.id)).map(i => row(lbl(i), `${fmt(i.packets)}${i.expected_arrival ? ' · ' + dmy(i.expected_arrival) : ''}`)), 'None'));
      })()}
      ${(() => {
        // Offcut in pkts + reams (owner, 2026-11-14); See more shows the sheets too. Patti beside it (owner, 2026-12-13).
        const stockTile = (key, fam, label, arr, empty) => {
          const o = arr.reduce((a, e) => { a[e.unit] += e.sheets / e.ps; return a; }, { pkts: 0, reams: 0 });
          const val = [o.pkts ? fmt(o.pkts) + ' pkts' : '', o.reams ? fmt(o.reams) + ' reams' : ''].filter(Boolean).join(' + ') || '0';
          return tile(key, fam, label, val, `${fmt(arr.length)} papers`, () => list(arr.map(e => row(esc(e.label), `${fmt(e.sheets / e.ps)} ${e.unit} · ${fmt(e.sheets)} sheets`)), empty));
        };
        return stockTile('offcut', 'offcut', 'Offcut stock', f.offcuts, 'No offcut on hand')
          + stockTile('patti', 'patti', 'Patti stock', f.patti, 'No Patti on hand');
      })()}
      ${(() => {
        // Paper changed on the card, the old paper's issue never reversed (owner, 2026-11-03).
        const st = ceoDash.stalePaper;
        const byJob = new Map();
        for (const r of (st || [])) { const e = byJob.get(r.job_id) || { id: r.job_id, name: r.job_name, rows: [] }; e.rows.push(r); byJob.set(r.job_id, e); }
        // Ignore (owner, 2026-11-16): a job's warning hides while its old issues stay the same - the sheets add up to
        // what was ignored; a new or changed issue shows it again.
        const ign = ceoDash.ignored instanceof Map ? ceoDash.ignored : new Map();
        const all = [...byJob.values()].map(e => Object.assign(e, { sheets: e.rows.reduce((a, r) => a + (+r.sheets || 0), 0) }));
        const isIgn = e => { const x = ign.get(ceoWarnKey('stale-paper', e.id, 0)); return !!x && (x.value === null || Math.abs(+x.value - e.sheets) < 0.5); };
        const jl = all.filter(e => !isIgn(e)), ignored = all.filter(isIgn);
        const canIgn = seeBtn('dash_btn_ignore_warning');
        const btn = (e, undo) => !canIgn ? '' : undo
          ? ` <button class="btn btn-sm" data-acc="dash_btn_ignore_warning" onclick="event.stopPropagation(); ceoDashUnignoreWarning('stale-paper', ${e.id}, 0)" title="Show this warning again" style="padding:1px 7px;font-size:10.5px;margin-left:6px;">Undo</button>`
          : ` <button class="btn btn-sm" data-acc="dash_btn_ignore_warning" onclick="event.stopPropagation(); ceoDashIgnoreWarning('stale-paper', ${e.id}, 0, ${e.sheets})" title="This one is fine - hide it (it comes back if the job gets another old issue)" style="padding:1px 7px;font-size:10.5px;margin-left:6px;">Ignore</button>`;
        const pl = (t, sz, g, off) => [t, sz, g ? g + 'gsm' : '', off ? 'offcut' : ''].filter(Boolean).map(esc).join(' ');
        const amt = r => { const p = (+r.sheets || 0) / packetSize(r.paper_type || ''); return `${fmt(p)} ${isReamPaper(r.paper_type) ? 'reams' : 'pkts'}`; };
        return tile('stale-paper', jl.length ? 'out' : 'stock', 'Old paper not reversed', st ? fmt(jl.length) : '…', st ? 'paper changed, old issue still on the job' : 'loading…', st ? () =>
          `<div class="cd-sub">These jobs were issued a paper that is no longer on their job card: the paper was changed and that issue was never reversed. Reverse it from the paper's History (or the Stock Out report) so the stock comes back.</div>`
          + list(jl.map(e => row(`<a onclick="ceoDashOpenJob(${e.id})">E-${e.id}</a> ${esc(e.name || '')}`,
              e.rows.map(r => `issued ${pl(r.paper_type, r.size, r.gsm, r.offcut)} · ${amt(r)} · ${date(new Date(r.created_at).getTime())} &middot; card: ${pl(r.card_type, r.card_size, r.card_gsm, r.card_offcut) || '—'}${seeBtn('job_btn_paper_to_offcut') ? ` <button class="btn btn-sm bf-next" data-acc="job_btn_paper_to_offcut" onclick="event.stopPropagation(); jhSendToOffcut(${e.id}, ${r.id}, ${+((+r.sheets || 0) / packetSize(r.paper_type || '')).toFixed(2)}, '${packetUnitLabel(r.paper_type || '').toLowerCase()}', 'return')" title="Send what was not used of this old paper back to the store - through the Offcut / Returns queue" style="font-weight:700;padding:1px 7px;font-size:10.5px;margin-left:6px;">Send to store</button>` : ''}`).join('<br>') + btn(e, false))), 'Every issued paper is on its job card') : null);
      })()}
      ${tile('over-issued', 'over', 'Over-issued paper', fmt(f.overIssued.length), 'waiting for a decision', jobList(f.overIssued, j => { const p = overIssuePending(j) || {}; return `${esc(String(p.total_packets ?? ''))} ${esc(p.unit || 'packets')}${p.challan_no ? ' · challan ' + esc(p.challan_no) : ''}`; }, 'Nothing over-issued'))}
    </div>
    </div>
    ${seeMoney ? (() => {
      const red = 'color:#b91c1c;font-weight:700;';
      // Clickable: opens the deliveries without a rate, to set them.
      const noRateTxt = n => n ? ` · <a onclick="ceoDashNoRate(event)" style="${red}cursor:pointer;text-decoration:underline;">${fmt(n)} without a rate</a>` : '';
      const canRate = isSuperAdmin() || hasPerm('job_btn_pricing', 'yes');
      // A delivery with no rate: a Rate box to set it (a merged shared-invoice row opens its job instead).
      const rateBox = r => (!canRate || r._merged) ? `<span style="${red}">no rate</span>`
        : `<span style="${red}">no rate</span> <input type="number" min="0" step="any" placeholder="Rate" onclick="event.stopPropagation()" onchange="ceoDashSaveRate(${r.id}, ${r.deliveryIndex}, this.value)" style="width:78px;padding:3px 5px;border:1px solid #fca5a5;border-radius:5px;text-align:right;font-size:12px;margin-left:4px;">`;
      const saleRow = (r, withCo) => {
        const none = r.rate === null || r.rate === undefined;
        return row(`<a onclick="ceoDashOpenJob(${r.id})">${esc(r.idDisplay || ('E-' + r.id))}</a> <span style="${none ? red : ''}">${esc(r.name || '')}</span>${withCo ? ` <small style="color:var(--text2);">${esc(r.client || '')}</small>` : ''}`,
          `${fmt(r.cartons)} UC · ${esc(r.deliveredAt || '')} · ${none ? rateBox(r) : `excl. ${fmtRate(r.amountExTax)} · incl. ${fmtRate(r.amountIncTax)}`}`);
      };
      // See more (owner, 2026-11-14): each tile its own figure - excl. tax or incl. tax; the companies, one clicked
      // shows its deliveries. "Without a rate" is just the jobs and a Rate box (one per job, for all its deliveries).
      const more = kind => () => {
        const amt = x => fmtRate(kind === 'inc' ? x.inc : x.ex);
        const rowAmt = r => fmtRate(kind === 'inc' ? r.amountIncTax : r.amountExTax);
        if (ceoDash.saleCo === '__norate') {
          const byJob = new Map();
          for (const r of [].concat(...f.saleCompanies.map(c => c.rows)).filter(r => r.rate === null || r.rate === undefined)) {
            const e = byJob.get(r.id) || { r, idx: [], merged: false };
            e.idx.push(r.deliveryIndex); if (r._merged) e.merged = true;
            byJob.set(r.id, e);
          }
          const box = e => (!canRate || e.merged) ? `<span style="${red}">no rate</span>`
            : `<input type="number" min="0" step="any" placeholder="Rate" onclick="event.stopPropagation()" onchange="ceoDashSaveRates(${e.r.id}, '${e.idx.join(',')}', this.value)" style="width:90px;padding:4px 6px;border:1px solid #fca5a5;border-radius:5px;text-align:right;font-size:13px;">`;
          return `<div style="margin-bottom:8px;"><button class="btn btn-sm" onclick="ceoDashSaleCo('')">All companies</button></div>`
            + head(`Without a rate · ${fmt(byJob.size)} job${byJob.size === 1 ? '' : 's'}`)
            + list([...byJob.values()].map(e => row(`<a onclick="ceoDashOpenJob(${e.r.id})">${esc(e.r.idDisplay || ('E-' + e.r.id))}</a> ${esc(e.r.name || '')} <small style="color:var(--text2);">${esc(e.r.client || '')}</small>`, box(e))), 'Every delivery in this period has a rate');
        }
        const co = ceoDash.saleCo && f.saleCompanies.find(c => c.key === ceoDash.saleCo);
        if (co) {
          return `<div style="margin-bottom:8px;"><button class="btn btn-sm" onclick="ceoDashSaleCo('')">All companies</button></div>`
            + head(`${esc(co.name)} · ${amt(co)}${noRateTxt(co.noRate)}`)
            + list(co.rows.map(r => {
                const none = r.rate === null || r.rate === undefined;
                return row(`<a onclick="ceoDashOpenJob(${r.id})">${esc(r.idDisplay || ('E-' + r.id))}</a> <span style="${none ? red : ''}">${esc(r.name || '')}</span>`,
                  `${fmt(r.cartons)} UC · ${esc(r.deliveredAt || '')} · ${none ? rateBox(r) : rowAmt(r)}`);
              }), 'No deliveries');
        }
        return `<div class="cd-sub">Click a company to see its deliveries.</div>`
          + head(`By company · highest first${noRateTxt(f.saleNoRate)}`)
          + `<div class="cd-list">` + f.saleCompanies.map(c => `<div class="cd-co-row" onclick="ceoDashSaleCo('${esc(c.key).replace(/'/g, '&#39;')}')"><span>${esc(c.name)} <small style="color:var(--text2);">${fmt(c.rows.length)} deliver${c.rows.length === 1 ? 'y' : 'ies'}</small>${c.noRate ? ` <small style="${red}">${fmt(c.noRate)} no rate</small>` : ''}</span><b>${amt(c)} &rsaquo;</b></div>`).join('') + `</div>`
          + (f.saleCompanies.length ? '' : '<div class="cd-sub">No sales</div>');
      };
      return `<div class="cd-zone cd-zone-5">
    <div class="cd-sec">Sales <small>· its own date filter</small></div>
    ${ceoDashRangeBar('cd-m', ceoDash.mrange, ceoDash.mdfrom, ceoDash.mdto, 'setCeoDashSalesRange', 'setCeoDashSalesCustom', 'renderCeoDash')}
    <div class="cd-grid cd-fill">
      ${tile('sale-ex', 'money', 'Sale excl. tax', fmtRate(f.saleEx), `${fmt(f.saleRowsCount)} deliver${f.saleRowsCount === 1 ? 'y' : 'ies'}${noRateTxt(f.saleNoRate)}`, more('ex'))}
      ${tile('sale-inc', 'money', 'Sale incl. tax', fmtRate(f.saleInc), `with sales tax${noRateTxt(f.saleNoRate)}`, more('inc'))}
    </div>
    </div>`;
    })() : ''}`;
  const open = ceoDash.open && details[ceoDash.open];
  const pop = !open ? '' : `<div class="cd-pop-bg" onclick="if (event.target === this) ceoDashCloseMore()">
      <div class="cd-pop cd-${open.fam}"><div class="cd-pop-top"><b>${open.label}</b><button class="cd-pop-x" onclick="ceoDashCloseMore()" title="Close">&#10005;</button></div>
      <div class="cd-pop-body">${open.more()}</div></div></div>`;
  el.innerHTML = body + pop;
}
