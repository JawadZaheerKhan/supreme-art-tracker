// ── PO Register tab (owner, 2026-12-14) ─────────────────────────────────────────────────────────────────────────────
// The PM writes each PO line as it comes: company, product, P.O. No., PO qty, delivery date. One sub-tab per company
// (a short name: "Global Pharmaceuticals" is "Global Pharma"; the PM can rename a tab), plus All. "Make Job Card" opens
// a new job card filled like Duplicate - from the product's latest job card - with the P.O. No., PO qty and delivery
// date in; the job card then belongs to that line. Colours: white = no job card yet, blue = job card made, yellow =
// partly delivered (the app's usual rule), green = delivered; a delivery date that has passed before delivery is red.
// Many lines share one P.O. No. (they show together). One PO line has ONE job card (owner, 2026-12-22 - no splits; a
// line that got two by mistake says so in red until the extra job card is deleted).
// A job card made without a PO line shows here by itself; one with no P.O. No. is under "No PO number", where the PM
// writes it and it goes onto the job card. Every job shows, the old delivered ones too (owner, 2026-12-15) - green, last.
// The PM Register is joined in here (owner, 2026-12-22 - "we dont need many reports ... both data in one tab and one
// view"): each line also shows the Printed UC qty, every delivery (partial / final), Wastage, Unrecorded, the PM's
// check, and the tick for the Transfer/Dispatch Note; Period and Print are on top.
// Server side: po-register-routes.js. Uses the page's helpers (api, esc, fmtDMY, openModal, closeModal, notify,
// confirmDialog, promptDialog, showSaving, jobs, isDone, isPartialDelivery, totalDeliveredCartons, openEdit, openAdd,
// openDuplicateJob, localDateISO) and the PM Register's (pmcRows, pmcCanOrder, pmcOrderCanEdit, pmcState,
// pmcOrderCellHtml, openDeliveryForm, deliveryEntryMs, ordinalOf, reportPeriodOptions, periodToDateRange).
'use strict';

const PO_BRAND = '#9b2743';
const PO_STATUS = {
  open:    { label: 'No job card yet',  bg: '#ffffff', fg: '#475569', chip: '#f1f5f9' },
  made:    { label: 'Job card made',    bg: '#eff6ff', fg: '#1d4ed8', chip: '#dbeafe' },
  partial: { label: 'Partly delivered', bg: '#fefce8', fg: '#a16207', chip: '#fef08a' },
  done:    { label: 'Delivered',        bg: '#f0fdf4', fg: '#15803d', chip: '#bbf7d0' },
};
const PO_FILTERS = [
  ['all', 'All'], ['open', 'No job card yet'], ['made', 'Job card made'], ['checked', 'PM checked · to deliver'],
  ['partial', 'Partly delivered'], ['done', 'Delivered'], ['late', 'Past delivery date'], ['nopo', 'No PO number'],
];

const po = {
  entries: [], from: null, shortMap: {}, canEdit: false, loaded: false, loading: false, err: '',
  tab: (() => { try { return localStorage.getItem('sa_po_tab') || 'all'; } catch (e) { return 'all'; } })(),
  filter: 'all', q: '', period: 'all', dfrom: '', dto: '',
};

// ── names ──
function poNorm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
// Owner, 2026-12-14: "Global Pharmaceuticals" -> "Global Pharma", "Global Pakistan" -> "Global Pak",
// "Ferozsons Laboratories" -> "Ferozsons"; (Pvt) / Ltd / Limited and the like are left off.
function poAutoShort(full) {
  const orig = String(full == null ? '' : full).replace(/\s+/g, ' ').trim();
  let s = orig
    .replace(/\((pvt|private)\.?\)/ig, ' ')
    .replace(/\b(pvt|private|limited|ltd|llc|inc|co|company)\b\.?/ig, ' ')
    .replace(/\bpharma(ceuticals?)?\b/ig, 'Pharma')
    .replace(/\bpakistan\b/ig, 'Pak')
    .replace(/\b(laborator(y|ies)|labs?)\b\.?/ig, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.&\-]+|[\s,.&\-]+$/g, '');
  return s || orig;
}
function poShort(full) { return po.shortMap[poNorm(full)] || poAutoShort(full); }
function poTabKey(full) { return poNorm(poShort(full)); }
function poNum(v) { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; }
function poFmt(n) { return (Math.round(n * 100) / 100).toLocaleString(); }
function poToday() { return typeof localDateISO === 'function' ? localDateISO() : new Date().toISOString().slice(0, 10); }
// A PO line's date (owner, 2026-12-22): its PO Date, else the day it was written.
function poDayOf(ts) { const d = ts ? new Date(ts) : null; return d && !isNaN(d) ? (typeof localDateISO === 'function' ? localDateISO(d) : d.toISOString().slice(0, 10)) : ''; }
function poDateOf(e) { return (e && (e.po_date || poDayOf(e.created_at))) || ''; }

// ── the rows: PO lines with their job card, then job cards with no PO line ──
function poJobsAll() {
  return (typeof jobs !== 'undefined' && Array.isArray(jobs)) ? jobs.filter(j => j && !j.deleted_at && !j.is_shade_card) : [];
}
function poRows() {
  const all = poJobsAll();
  const byId = new Map(all.map(j => [Number(j.id), j]));
  const taken = new Set();
  const rows = po.entries.map(e => {
    const ids = (Array.isArray(e.job_ids) ? e.job_ids : []).map(Number).filter(id => byId.has(id) && !taken.has(id));
    ids.forEach(id => taken.add(id));
    return { kind: 'entry', id: 'e' + e.id, e, jobs: ids.map(id => byId.get(id)) };
  });
  // A job card made the usual way, same company, product and P.O. No., belongs to a line that has none yet (one job
  // card per line - a second one shows by itself).
  for (const r of rows) {
    if (!r.e.po_no || r.jobs.length) continue;
    const j = all.find(x => !taken.has(Number(x.id)) && poNorm(x.ref) === poNorm(r.e.po_no) && poNorm(x.client) === poNorm(r.e.company) && poNorm(x.name) === poNorm(r.e.product));
    if (j) { r.jobs.push(j); taken.add(Number(j.id)); }
  }
  for (const j of all) {
    if (taken.has(Number(j.id))) continue;
    rows.push({ kind: 'job', id: 'j' + j.id, j, jobs: [j] });
  }
  // The PM Register's facts per job (its check, wastage, unrecorded) - only jobs checked or delivered have them.
  let pm = new Map();
  try { if (typeof pmcRows === 'function') pm = new Map(pmcRows().map(x => [Number(x.j.id), x])); } catch (e) { pm = new Map(); }
  for (const r of rows) poFill(r, pm);
  return rows;
}
function poFill(r, pm) {
  const src = r.kind === 'entry'
    ? { company: r.e.company, product: r.e.product, po_no: r.e.po_no, qty: r.e.po_qty, date: r.e.delivery_date || '' }
    : { company: r.j.client, product: r.j.name, po_no: r.j.ref, qty: r.j.qty, date: r.j.deadline || '' };
  Object.assign(r, src);
  r.po_no = String(r.po_no || '').trim();
  r.delivered = r.jobs.reduce((a, j) => a + totalDeliveredCartons(j), 0);
  const qty = poNum(r.qty);
  if (!r.jobs.length) r.status = 'open';
  else if (r.jobs.every(j => isDone(j)) || (qty > 0 && r.delivered >= qty)) r.status = 'done';
  else if (r.delivered > 0 || r.jobs.some(j => isPartialDelivery(j) || isDone(j))) r.status = 'partial';
  else r.status = 'made';
  r.late = r.status !== 'done' && !!r.date && r.date < poToday();
  r.tab = poTabKey(r.company);
  // From the PM Register.
  r.pm = r.jobs.map(j => pm.get(Number(j.id))).filter(Boolean);
  r.uc = r.jobs.reduce((a, j) => a + poNum(j.cartonqty), 0);
  r.wastage = r.pm.reduce((a, x) => a + (+x.wastage || 0), 0);
  r.missing = r.pm.reduce((a, x) => a + (+x.missing || 0), 0);
  r.missingSheets = r.pm.reduce((a, x) => a + ((x.missing && parseFloat(x.j.ups) > 0) ? x.missing / parseFloat(x.j.ups) : 0), 0);
  r.waiting = r.pm.filter(x => typeof pmcCanOrder === 'function' && pmcCanOrder(x));   // checked by the PM, not delivered
  r.ships = [];
  for (const j of r.jobs) {
    const list = (Array.isArray(j.deliveries) ? j.deliveries : []).map(d => ({ j, d, ms: deliveryEntryMs(d) }))
      .sort((a, b) => (isFinite(a.ms) ? a.ms : 0) - (isFinite(b.ms) ? b.ms : 0));
    list.forEach((s, i) => r.ships.push({ ...s, no: i + 1, final: isDone(j) && i === list.length - 1, cartons: poNum(s.d && s.d.cartons) }));
  }
  // A line delivered in full: its last delivery is the final one.
  if (r.status === 'done' && r.ships.length) r.ships[r.ships.length - 1].final = true;
  // The row's date for the Period: the latest of the PO line written, the PM's check and the last delivery.
  const t = v => { const n = Date.parse(v || ''); return Number.isFinite(n) ? n : 0; };
  r.activityMs = Math.max(r.kind === 'entry' ? t(r.e.created_at) : 0, ...r.jobs.map(j => t(j.created_at)),
    ...r.pm.map(x => Math.max(x.checkMs || 0, x.lastDelMs || 0)), ...r.ships.map(s => isFinite(s.ms) ? s.ms : 0));
}
// When a row was written: the PO line's own time, else its newest job card's.
function poWhen(r) {
  const t = v => { const n = Date.parse(v || ''); return Number.isFinite(n) ? n : 0; };
  if (r.kind === 'entry') return t(r.e.created_at) || 1e15 + r.e.id;
  return Math.max(0, ...r.jobs.map(j => t(j.created_at) || Number(j.id)));
}
function poMatches(r, f) {
  if (f === 'all') return true;
  if (f === 'late') return r.late;
  if (f === 'nopo') return !r.po_no;
  if (f === 'checked') return r.waiting.length > 0;
  return r.status === f;
}
function poInPeriod(r) {
  if (!po.dfrom && !po.dto) return true;
  const ms = r.activityMs;
  if (!ms) return false;
  return (!po.dfrom || ms >= new Date(po.dfrom + 'T00:00:00').getTime()) && (!po.dto || ms <= new Date(po.dto + 'T23:59:59').getTime());
}
function poInTab(r) { return (po.tab === 'all' || r.tab === po.tab) && poInPeriod(r); }

// ── loading ──
async function poLoad() {
  if (po.loading) return;
  po.loading = true;
  try {
    const d = await api('GET', '/api/po-register');
    po.entries = d.entries || []; po.from = d.from || null; po.shortMap = d.short_names || {};
    po.canEdit = !!d.can_edit; po.loaded = true; po.err = '';
  } catch (e) { po.err = e.message || 'Could not load the PO Register'; }
  po.loading = false;
}
async function enterPoRegister() {
  poRender();
  try { if (typeof fetchJobsSynced === 'function' && typeof jobsSyncAt !== 'undefined' && jobsSyncAt) await fetchJobsSynced(false); } catch (e) { /* the list on hand is used */ }
  await poLoad();
  if (typeof mode === 'undefined' || mode === 'po-register') poRender();
}

// ── the tab ──
function poSetTab(k) { po.tab = k; try { localStorage.setItem('sa_po_tab', k); } catch (e) { /* private mode */ } poRender(); }
function poSetFilter(f) { po.filter = f; poRender(); }
function poSearch(v) { po.q = v; poRenderBody(); }
function poSetPeriod(v) {
  po.period = v;
  if (v !== 'custom') { const r = v === 'all' ? { from: '', to: '' } : periodToDateRange(v); po.dfrom = r.from; po.dto = r.to; }
  poRender();
}
function poSetDate(k, v) { po[k] = v; poRender(); }
// The Transfer/Dispatch Note ticks (the PM Register's, shared).
function poDcCan() { return typeof pmcOrderCanEdit === 'function' && pmcOrderCanEdit(); }
function poTick(id, on) { if (on) pmcState.sel.add(id); else pmcState.sel.delete(id); poRender(); }
function poTickAll(on) {
  for (const r of poVisibleRows()) for (const x of r.waiting) { if (on) pmcState.sel.add(x.j.id); else pmcState.sel.delete(x.j.id); }
  poRender();
}

function poRender() {
  const el = document.getElementById('po-register-mode');
  if (!el) return;
  if (!po.loaded) {
    el.innerHTML = po.err
      ? `<div class="empty" style="padding:30px;">${esc(po.err)} <button class="btn btn-sm" onclick="enterPoRegister()">Retry</button></div>`
      : `<div class="empty" style="padding:30px;">Loading the PO Register…</div>`;
    return;
  }
  const rows = poRows();
  // A tick for the Transfer/Dispatch Note stays only on a job the PM checked that is not delivered.
  if (typeof pmcState !== 'undefined') {
    const can = new Set(rows.flatMap(r => r.waiting.map(x => x.j.id)));
    for (const id of [...pmcState.sel]) if (!can.has(id)) pmcState.sel.delete(id);
  }
  // Company tabs: only companies with something here, A-Z by short name.
  const tabs = new Map();
  for (const r of rows) {
    if (!r.company) continue;
    const t = tabs.get(r.tab) || { key: r.tab, label: poShort(r.company), fulls: new Set(), n: 0, open: 0 };
    t.fulls.add(String(r.company).trim()); t.n++; if (r.status !== 'done') t.open++;
    tabs.set(r.tab, t);
  }
  if (po.tab !== 'all' && !tabs.has(po.tab)) po.tab = 'all';
  const tabList = [...tabs.values()].sort((a, b) => a.label.localeCompare(b.label));
  // The company tabs are white (owner, 2026-12-22), so they stand apart from the status filters under them.
  const tabBtn = (key, label, n, title) => `<button type="button" class="tab po-co-tab${po.tab === key ? ' active' : ''}" data-k="${esc(key)}" onclick="poSetTab(this.dataset.k)" title="${esc(title || '')}">${esc(label)} <span style="opacity:.7;font-size:11px;">${n}</span></button>`;
  const tabsHtml = tabBtn('all', 'All', rows.length, 'Every company')
    + tabList.map(t => tabBtn(t.key, t.label, t.n, [...t.fulls].join(' / '))).join('');
  const inTab = rows.filter(poInTab);
  const chips = PO_FILTERS.map(([k, l]) => {
    const n = inTab.filter(r => poMatches(r, k)).length;
    const st = PO_STATUS[k];
    const dot = st ? `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${st.chip};border:1px solid ${st.fg};margin-right:5px;"></span>`
      : k === 'late' ? `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#fecaca;border:1px solid #b91c1c;margin-right:5px;"></span>`
      : k === 'checked' ? `<span style="color:#e10600;font-weight:900;margin-right:4px;">&#10004;</span>` : '';
    return `<button type="button" class="tab${po.filter === k ? ' active' : ''}" onclick="poSetFilter('${k}')">${dot}${l} <span style="opacity:.7;font-size:11px;">${n}</span></button>`;
  }).join('');
  const cur = tabs.get(po.tab);
  const renameBtn = po.canEdit && cur
    ? `<button class="btn btn-sm" onclick="poRenameTab()" title="Change this tab's short name (${esc([...cur.fulls].join(' / '))})">&#9998; Rename tab</button>` : '';
  const nSel = typeof pmcState !== 'undefined' ? pmcState.sel.size : 0;
  const dcBtn = poDcCan()
    ? `<button class="btn btn-sm" onclick="openDeliveryForm()" ${nSel ? '' : 'disabled'} title="One form for the Delivery Incharge with the jobs ticked (jobs the PM checked, not delivered yet)" style="font-weight:700;border-color:#1e40af;color:#1e40af;">&#128666; Transfer/Dispatch Note (${nSel})</button>` : '';
  const sel = 'padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-family:var(--font);';
  el.innerHTML = `
    <style>#po-register-mode .po-co-tab:not(.active) { background: #fff; border-color: #d6d3d1; color: #1f2937; box-shadow: 0 1px 2px rgba(0,0,0,.06); }
      #po-register-mode .po-co-tab:not(.active):hover { border-color: ${PO_BRAND}; }</style>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:4px 0 10px;">
      <div style="font-size:20px;font-weight:800;color:${PO_BRAND};">&#128209; PO Register <span style="font-size:12px;font-weight:600;color:var(--text2);">with the PM Register</span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select onchange="poSetPeriod(this.value)" title="Period: a line's latest PO, PM check or delivery" style="${sel}">${typeof reportPeriodOptions === 'function' ? reportPeriodOptions(po.period) : '<option value="all">All</option>'}</select>
        ${po.period === 'custom' ? `<input type="date" value="${esc(po.dfrom)}" onchange="poSetDate('dfrom', this.value)" style="${sel}"><input type="date" value="${esc(po.dto)}" onchange="poSetDate('dto', this.value)" style="${sel}">` : ''}
        <input type="search" id="po-q" value="${esc(po.q)}" oninput="poSearch(this.value)" placeholder="Search PO No., product, job no." style="padding:7px 10px;border:1px solid var(--border);border-radius:8px;min-width:240px;font-family:var(--font);">
        ${dcBtn}
        <button class="btn btn-sm" onclick="poPrint()" title="Print what is shown">&#128424; Print</button>
        ${renameBtn}
        ${po.canEdit ? `<button class="btn btn-primary" onclick="poOpenEntry()">+ Add PO</button>` : ''}
      </div>
    </div>
    <div class="tabs" style="flex-wrap:wrap;gap:6px;margin:0 0 10px;">${tabsHtml}</div>
    <div class="tabs" style="flex-wrap:wrap;gap:6px;margin:0 0 12px;">${chips}</div>
    <div id="po-body"></div>`;
  poRenderBody(rows);
}

// What is shown: the tab, Period, filter and search; lines of one P.O. No. together, newest PO on top (owner,
// 2026-12-14) - what was written last, a PO line or a job card; delivered ones last.
function poVisibleGroups(rowsIn) {
  const rows = rowsIn || poRows();
  const q = poNorm(po.q);
  const list = rows.filter(r => poInTab(r) && poMatches(r, po.filter)
    && (!q || [r.po_no, r.product, r.company, ...r.jobs.map(j => 'e-' + j.id)].some(v => poNorm(v).includes(q))));
  const groups = new Map();
  for (const r of list) {
    const k = r.po_no ? 'po:' + poNorm(r.company) + '|' + poNorm(r.po_no) : 'row:' + r.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const gKey = g => [g.some(r => r.status !== 'done') ? 0 : 1, Math.max(...g.map(poWhen))];
  return [...groups.values()].map(g => ({ g, k: gKey(g) })).sort((a, b) =>
    a.k[0] - b.k[0] || b.k[1] - a.k[1]).map(x => x.g);
}
function poVisibleRows(rowsIn) { return poVisibleGroups(rowsIn).flat(); }
function poTotals(list) {
  return list.reduce((t, r) => ({ qty: t.qty + poNum(r.qty), uc: t.uc + r.uc, del: t.del + r.delivered, w: t.w + r.wastage, m: t.m + r.missing, ms: t.ms + r.missingSheets }),
    { qty: 0, uc: 0, del: 0, w: 0, m: 0, ms: 0 });
}

function poRenderBody(rowsIn) {
  const body = document.getElementById('po-body');
  if (!body) return;
  const sorted = poVisibleGroups(rowsIn);
  if (!sorted.length) {
    body.innerHTML = `<div class="empty" style="padding:30px;">${po.entries.length || (rowsIn || []).length ? 'Nothing here.' : 'No PO lines yet - "+ Add PO" writes the first.'}</div>`;
    return;
  }
  const flat = sorted.flat();
  const showCo = po.tab === 'all';
  const tickCol = poDcCan() && flat.some(r => r.waiting.length);
  const waitingShown = flat.flatMap(r => r.waiting.map(x => x.j.id));
  const th = (s, right, title) => `<th style="text-align:${right ? 'right' : 'left'};padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text2);border-bottom:2px solid var(--border);white-space:nowrap;"${title ? ` title="${esc(title)}"` : ''}>${s}</th>`;
  const tickAll = tickCol ? `<th style="padding:8px 6px;border-bottom:2px solid var(--border);width:28px;"><input type="checkbox" title="Tick every job the PM checked that is not delivered (shown here)" ${waitingShown.length && waitingShown.every(id => pmcState.sel.has(id)) ? 'checked' : ''} onchange="poTickAll(this.checked)" style="width:16px;height:16px;cursor:pointer;"></th>` : '';
  const tot = poTotals(flat);
  const nCols = (tickCol ? 1 : 0) + (showCo ? 1 : 0) + 9 + (po.canEdit ? 1 : 0);   // PO, Product, Qty, Due, Job, UC, Delivered, Wastage, Status
  let html = `<div style="overflow-x:auto;background:#fff;border:1px solid var(--border);border-radius:10px;">
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr>${tickAll}${th('P.O. No.')}${showCo ? th('Company') : ''}${th('Product')}${th('PO Qty', 1, 'With the PO date (blue)')}${th('Due Date', 0, "The client's delivery date - each delivery's date under it: green on time, red late")}${th('Job Card')}${th('Printed UC', 1)}${th('Delivered', 1)}${th('Wastage', 1, 'What the operators recorded; under it the Unrecorded - printed UC less delivered less recorded wastage')}${th('Status', 0, 'The stage the job is in')}${po.canEdit ? th('') : ''}</tr></thead><tbody>`;
  for (const g of sorted) g.forEach((r, i) => { html += poRowHtml(r, i, g.length, showCo, tickCol); });
  const tdT = 'padding:8px 10px;text-align:right;white-space:nowrap;';
  const lead = (tickCol ? 1 : 0) + (showCo ? 1 : 0) + 2;
  html += `</tbody><tfoot><tr style="font-weight:700;background:var(--bg2);border-top:2px solid var(--border);">
      <td colspan="${lead}" style="padding:8px 10px;">${flat.length} line${flat.length === 1 ? '' : 's'}</td>
      <td style="${tdT}">${tot.qty ? poFmt(tot.qty) : ''}</td><td></td><td></td>
      <td style="${tdT}">${tot.uc ? poFmt(tot.uc) : ''}</td><td style="${tdT}">${tot.del ? poFmt(tot.del) : ''}</td>
      <td style="${tdT}">${tot.w ? poFmt(tot.w) + ' UC' : ''}${tot.m ? `<div style="margin-top:3px;"><span class="jr-missing">Unrecorded ${poFmt(tot.m)} UC${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(tot.ms) : ''}</span></div>` : ''}</td>
      <td colspan="${nCols - lead - 6}"></td></tr></tfoot></table></div>`;
  body.innerHTML = html;
}

// The stage the job is in (owner, 2026-12-22: the Status column says where the job is).
function poStageText(j) {
  if (!j) return '';
  if (isDone(j)) return 'Delivered';
  const st = String(j.issuance_status || '');
  if (st === 'new') return j.design && j.design.status === 'in' ? 'In Design' : 'New job';
  if (st === 'pending') return 'Pending Stock';
  const si = Math.max(0, Math.min(STAGES.length - 1, parseInt(j.stage_index, 10) || 0));
  return STAGES[si] + (typeof isBlocked === 'function' && isBlocked(j) ? ' (blocked)' : '');
}
// The client's due date of a row: the PO line's delivery date; a job card with no PO line has its own, if any.
function poDueOf(r) { return r.kind === 'entry' ? (r.e.delivery_date || '') : (r.j.po_due_date || ''); }
// The job card's own date (its Date field, else the day it was made).
function poMadeOf(j) { return (j && (j.dateissued || poDayOf(j.created_at))) || ''; }
// Each delivery's date under the due date (owner, 2026-12-22): green on or before the due date, red after it.
function poShipDatesHtml(r, print) {
  const due = poDueOf(r);
  return r.ships.filter(s => isFinite(s.ms) && s.ms).map(s => {
    const day = poDayOf(s.ms);
    const late = !!due && day > due;
    const color = !due ? (print ? '#000' : 'var(--text2)') : late ? '#b91c1c' : '#15803d';
    const tip = !due ? 'Delivered' : late ? `Delivered after the due date (${fmtDMY(due)})` : 'Delivered on time';
    return `<div style="font-size:${print ? '7pt' : '11px'};font-weight:700;color:${color};white-space:nowrap;" title="${tip}">${r.ships.length > 1 ? ordinalOf(s.no) + ' ' : ''}Delivered ${fmtDMY(day)}${late && !print ? ' &#9888;' : late ? ' (late)' : ''}</div>`;
  }).join('');
}
// The deliveries under the Delivered total: "1st · 5,000 · 12/12/2026" - partial yellow, the last of a delivered job green.
function poShipsHtml(r) {
  if (!r.ships.length) return '';
  return r.ships.map(s => {
    const partial = !s.final;
    return `<div style="font-size:10.5px;font-weight:700;margin-top:2px;white-space:nowrap;"><span style="display:inline-block;padding:0 6px;border-radius:999px;background:${partial ? '#fef3c7' : '#dcfce7'};color:${partial ? '#92400e' : '#166534'};">${ordinalOf(s.no)}${partial ? ' · partial' : (s.no > 1 ? ' · final' : '')}</span> ${poFmt(s.cartons)}${isFinite(s.ms) && s.ms ? ` · ${fmtDMY(new Date(s.ms))}` : ''}</div>`;
  }).join('');
}

function poRowHtml(r, i, n, showCo, tickCol) {
  const st = PO_STATUS[r.status];
  const td = (s, extra) => `<td style="padding:8px 10px;vertical-align:top;${extra || ''}">${s}</td>`;
  const top = i === 0 ? 'border-top:2px solid var(--border);' : 'border-top:1px dashed var(--border);';
  let poCell;
  if (r.po_no) poCell = i === 0 ? `<b>${esc(r.po_no)}</b>${n > 1 ? `<div style="font-size:11px;color:var(--text2);">${n} products</div>` : ''}` : `<span style="color:var(--text3);">〃</span>`;
  else if (r.kind === 'job' && po.canEdit) poCell = `<div style="display:flex;gap:4px;"><input id="po-jref-${r.j.id}" placeholder="Write P.O. No." style="width:110px;padding:4px 6px;border:1px solid #f59e0b;border-radius:6px;" onkeydown="if(event.key==='Enter')poSaveJobPo(${r.j.id})"><button class="btn btn-sm" onclick="poSaveJobPo(${r.j.id})">Save</button></div>`;
  else poCell = `<span style="color:#b45309;font-weight:600;">No PO number</span>`;
  // The job card with the day it was made, the PM's check (red tick, as in the PM Register) and the Transfer/Dispatch
  // Note it is on.
  const jobsCell = r.jobs.length
    ? r.jobs.map(j => {
        const x = r.pm.find(p => p.j.id === j.id);
        const waiting = r.waiting.includes(x);
        return `<span onclick="openEdit(${j.id})" title="Open the job card" style="cursor:pointer;color:${waiting ? '#e10600' : '#1d4ed8'};font-weight:700;text-decoration:underline;white-space:nowrap;">${waiting ? '&#10004; ' : ''}E-${j.id}</span>`
          + (poMadeOf(j) ? `<div style="font-size:11px;color:var(--text2);white-space:nowrap;" title="The job card's date">${fmtDMY(poMadeOf(j))}</div>` : '')
          + (waiting && x.c ? `<div style="font-size:10.5px;color:#e10600;font-weight:600;white-space:nowrap;" title="${x.c.by ? 'Checked by ' + esc(x.c.by) : 'Checked by the PM'}">PM checked ${esc(fmtDMY(x.c.at))}</div>${typeof pmcOrderCellHtml === 'function' ? pmcOrderCellHtml(x) : ''}` : '');
      }).join('<br>')
      + (r.kind === 'entry' && r.jobs.length > 1 ? `<div style="font-size:11px;color:#b91c1c;font-weight:800;margin-top:3px;" title="One PO line has one job card - delete the one made by mistake">&#9888; ${r.jobs.length} job cards - one PO line has one; delete the extra</div>` : '')
    : `<span style="color:var(--text3);">—</span>`;
  const qty = poNum(r.qty);
  const delivered = r.jobs.length ? `${poFmt(r.delivered)}${qty ? ` <span style="color:var(--text2);">/ ${poFmt(qty)}</span>` : ''}${poShipsHtml(r)}` : '—';
  // The due date (a job card with no PO line: its own deadline, marked so), then each delivery's date.
  const noLineDeadline = r.kind === 'job' && !r.j.po_due_date && r.date;
  const date = (r.date
    ? `<span style="white-space:nowrap;${r.late ? 'color:#b91c1c;font-weight:800;' : ''}" ${r.late ? 'title="Past the due date and not delivered"' : ''}>${fmtDMY(r.date)}</span>${noLineDeadline ? `<div style="font-size:10.5px;color:var(--text3);">deadline</div>` : ''}${r.late ? `<div style="font-size:11px;color:#b91c1c;font-weight:700;">${poDaysLate(r.date)} late</div>` : ''}`
    : '<span style="color:var(--text3);">—</span>') + poShipDatesHtml(r);
  // Status: the stage each job card is in (owner, 2026-12-22).
  const stageTxt = r.jobs.length ? [...new Set(r.jobs.map(poStageText))].join(' / ') : st.label;
  const status = `<span style="display:inline-block;background:${st.chip};color:${st.fg};font-weight:700;font-size:11px;padding:2px 8px;border-radius:999px;white-space:nowrap;" title="${esc(st.label)}">${esc(stageTxt)}</span>`
    + (r.status === 'partial' ? `<div style="font-size:10.5px;color:#a16207;font-weight:700;margin-top:2px;">Partly delivered</div>` : '')
    + (r.waiting.length ? `<div style="margin-top:3px;"><span style="display:inline-block;background:#fee2e2;color:#b91c1c;font-weight:800;font-size:10.5px;padding:1px 8px;border-radius:999px;white-space:nowrap;">&#10004; PM checked · to deliver</span></div>` : '')
    + (r.kind === 'job' ? `<div style="font-size:10.5px;color:var(--text2);margin-top:2px;" title="This job card was made without a PO line">from the job card</div>` : '');
  let actions = '';
  if (po.canEdit) {
    actions = r.kind === 'entry'
      ? `<div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
          ${r.jobs.length || r.status === 'done' ? '' : `<button class="btn btn-sm" style="background:${PO_BRAND};color:#fff;border-color:${PO_BRAND};" onclick="poMakeJob(${r.e.id})" title="A new job card filled from this product's last job card, with this PO">Make Job Card</button>`}
          <button class="btn btn-sm" onclick="poOpenEntry(${r.e.id})" title="Edit this PO line">&#9998;</button>
          <button class="btn btn-sm" onclick="poDeleteEntry(${r.e.id})" title="Remove this PO line">&#128465;</button>
        </div>` : '';
  }
  const tick = tickCol ? td(r.waiting.map(x => `<input type="checkbox" ${pmcState.sel.has(x.j.id) ? 'checked' : ''} onchange="poTick(${x.j.id}, this.checked)" title="E-${x.j.id} in the Transfer/Dispatch Note" style="width:16px;height:16px;cursor:pointer;">`).join('<br>'), 'padding:8px 6px;') : '';
  const right = 'text-align:right;white-space:nowrap;';
  // Wastage (what the operators recorded) and, under it, the Unrecorded - both in UC (owner, 2026-12-22: printed UC
  // less delivered = all the waste; the operators' share is Wastage, the rest is Unrecorded, also in sheets).
  const wasteCell = (r.wastage ? `${poFmt(r.wastage)} <span style="font-size:10.5px;color:var(--text2);">UC</span>` : '')
    + (r.missing ? `<div style="margin-top:3px;"><span class="jr-missing" style="cursor:pointer;white-space:nowrap;" onclick="openMissingQty(${r.pm.find(x => x.missing).j.id})" title="Unrecorded: printed UC less delivered, less the wastage the operators wrote. Click for the working.">Unrecorded ${poFmt(r.missing)} UC${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(r.missingSheets) : ''}</span></div>` : '');
  // The PO date in blue under the PO Qty (owner, 2026-12-22).
  const qtyCell = (qty ? poFmt(qty) : esc(r.qty || '—'))
    + (r.kind === 'entry' && poDateOf(r.e) ? `<div style="font-size:11px;color:#1d4ed8;font-weight:700;white-space:nowrap;" title="PO date">${fmtDMY(poDateOf(r.e))}</div>` : '');
  const notes = r.kind === 'entry' && r.e.notes ? `<div style="font-size:11px;color:var(--text2);">${esc(r.e.notes)}</div>` : '';
  return `<tr style="background:${st.bg};${top}">
    ${tick}${td(poCell)}${showCo ? td(`<span title="${esc(r.company)}">${esc(poShort(r.company))}</span>`, 'white-space:nowrap;') : ''}
    ${td(`<b>${esc(r.product || '')}</b>${notes}`)}${td(qtyCell, right)}
    ${td(date)}${td(jobsCell)}${td(r.uc ? poFmt(r.uc) : '', right)}${td(delivered, right)}${td(wasteCell, right)}
    ${td(status)}${po.canEdit ? td(actions, 'text-align:right;') : ''}
  </tr>`;
}
function poDaysLate(date) {
  const d = Math.round((Date.parse(poToday() + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 864e5);
  return d === 1 ? '1 day' : d + ' days';
}

// ── print: what is shown, as on screen ──
function poPrint() {
  const list = poVisibleRows();
  if (!list.length) { notify('Nothing to print - empty filter result.'); return; }
  const td = 'border:1px solid #000;padding:3px 5px;vertical-align:top;';
  const tdR = td + 'text-align:right;white-space:nowrap;';
  const bg = r => r.status === 'done' ? 'background:#dcfce7;' : r.status === 'partial' ? 'background:#fef3c7;' : '';
  const tot = poTotals(list);
  const f = n => n ? poFmt(n) : '';
  const filter = (PO_FILTERS.find(x => x[0] === po.filter) || [, 'All'])[1];
  const tabName = po.tab === 'all' ? 'All companies' : (list[0] ? poShort(list[0].company) : po.tab);
  const scope = `${tabName} · ${filter}${po.dfrom || po.dto ? ' · ' + (po.dfrom ? fmtDMY(po.dfrom) : '…') + ' to ' + (po.dto ? fmtDMY(po.dto) : '…') : ''}${po.q.trim() ? ' · Search: ' + po.q.trim() : ''} · green = delivered, yellow = partial`;
  const html = `<div style="${REPORT_PRINT_WRAP}">
    <div style="margin-bottom:6px;">${reportPrintHeading({ title: 'PO REGISTER', scope, dateText: `Printed: ${fmtDMYT12(new Date())}` })}</div>
    <table style="width:100%;font-size:8pt;border-collapse:collapse;">
      <tr style="background:#f3eee4;"><th style="${td}">P.O. No.</th><th style="${td}">Company</th><th style="${td}">Product</th><th style="${td}">PO Qty</th><th style="${td}">Due Date</th><th style="${td}">Job Card</th><th style="${td}">Printed UC</th><th style="${td}">Delivered</th><th style="${td}">Wastage (UC)</th><th style="${td}">Status</th></tr>
      ${list.map(r => `<tr style="${bg(r)}">
        <td style="${td}white-space:nowrap;"><b>${esc(r.po_no || '')}</b></td><td style="${td}">${esc(poShort(r.company || ''))}</td><td style="${td}">${esc(r.product || '')}</td>
        <td style="${tdR}">${poNum(r.qty) ? poFmt(poNum(r.qty)) : esc(r.qty || '')}${r.kind === 'entry' && poDateOf(r.e) ? `<div style="font-size:7pt;">PO ${fmtDMY(poDateOf(r.e))}</div>` : ''}</td>
        <td style="${td}white-space:nowrap;">${r.date ? fmtDMY(r.date) : ''}${r.late ? ' (late)' : ''}${poShipDatesHtml(r, true)}</td>
        <td style="${td}white-space:nowrap;">${r.jobs.map(j => (r.waiting.some(x => x.j.id === j.id) ? '&#10004; ' : '') + 'E-' + j.id + (poMadeOf(j) ? `<div style="font-size:7pt;">${fmtDMY(poMadeOf(j))}</div>` : '')).join('')}</td>
        <td style="${tdR}">${f(r.uc)}</td>
        <td style="${tdR}">${f(r.delivered)}${r.ships.map(s => `<div style="font-size:7pt;">${ordinalOf(s.no)}${s.final ? '' : ' partial'} ${poFmt(s.cartons)}</div>`).join('')}</td>
        <td style="${tdR}">${f(r.wastage)}${r.missing ? `<div style="font-size:7pt;">Unrecorded ${poFmt(r.missing)}${typeof mqSheetsTxt === 'function' ? mqSheetsTxt(r.missingSheets) : ''}</div>` : ''}</td>
        <td style="${td}white-space:nowrap;">${r.jobs.length ? esc([...new Set(r.jobs.map(poStageText))].join(' / ')) : PO_STATUS[r.status].label}${r.status === 'partial' ? '<br>Partly delivered' : ''}${r.waiting.length ? '<br>PM checked' : ''}</td></tr>`).join('')}
      <tr style="font-weight:bold;background:#f3eee4;"><td style="${td}" colspan="3">${list.length} line${list.length === 1 ? '' : 's'}</td><td style="${tdR}">${f(tot.qty)}</td><td style="${td}"></td><td style="${td}"></td><td style="${tdR}">${f(tot.uc)}</td><td style="${tdR}">${f(tot.del)}</td><td style="${tdR}">${f(tot.w)}${tot.m ? `<div style="font-size:7pt;">Unrecorded ${f(tot.m)}</div>` : ''}</td><td style="${td}"></td></tr>
    </table></div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>${html}`;
  reportPrintPrepare(area, 'landscape');
  setTimeout(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); }, 200);
}

// ── add / edit a PO line ──
function poKnownPairs() {
  const pairs = new Map();
  const add = (c, p) => { if (!c || !p) return; const k = poNorm(c) + '|' + poNorm(p); if (!pairs.has(k)) pairs.set(k, { company: String(c).trim(), product: String(p).trim() }); };
  for (const j of poJobsAll().slice().sort((a, b) => b.id - a.id)) add(j.client, j.name);
  for (const e of po.entries) add(e.company, e.product);
  return [...pairs.values()];
}
function poProductOptions() {
  const c = poNorm((document.getElementById('po-f-company') || {}).value);
  const list = poKnownPairs().filter(p => !c || poNorm(p.company) === c).map(p => p.product);
  const dl = document.getElementById('po-dl-product');
  if (dl) dl.innerHTML = [...new Set(list)].sort((a, b) => a.localeCompare(b)).map(p => `<option value="${esc(p)}"></option>`).join('');
}
function poOpenEntry(id, keep) {
  const e = id ? po.entries.find(x => x.id === id) : (keep || {});
  if (id && !e) { notify('That PO line is gone - refresh.'); return; }
  const companies = [...new Set(poKnownPairs().map(p => p.company))].sort((a, b) => a.localeCompare(b));
  const curTab = !id && !keep && po.tab !== 'all' ? poKnownPairs().find(p => poTabKey(p.company) === po.tab) : null;
  const v = k => esc(e[k] == null ? '' : e[k]);
  const lbl = s => `<div style="font-size:12px;font-weight:700;color:var(--text2);margin:10px 0 4px;">${s}</div>`;
  const inp = 'width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-family:var(--font);font-size:14px;box-sizing:border-box;';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>${id ? 'Edit PO line' : 'Add PO'}</h2>
    ${lbl('Company *')}<input id="po-f-company" list="po-dl-company" style="${inp}" value="${id || keep ? v('company') : (curTab ? esc(curTab.company) : '')}" oninput="poProductOptions()" placeholder="Pick or type the company">
    <datalist id="po-dl-company">${companies.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
    ${lbl('Product (job name) *')}<input id="po-f-product" list="po-dl-product" style="${inp}" value="${v('product')}" placeholder="Pick the product - or type a new one">
    <datalist id="po-dl-product"></datalist>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div>${lbl('P.O. No.')}<input id="po-f-po" style="${inp}" value="${v('po_no')}"></div>
      <div>${lbl('PO Qty')}<input id="po-f-qty" style="${inp}" value="${v('po_qty')}" inputmode="numeric"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div>${lbl('PO Date')}<input id="po-f-podate" type="date" style="${inp}" value="${esc(e.po_date || (id ? poDayOf(e.created_at) : poToday()))}" title="The PO's own date - today, or the day it came"></div>
      <div>${lbl('Delivery Date (due)')}<input id="po-f-date" type="date" style="${inp}" value="${v('delivery_date')}" title="The client's delivery date - the Due date on the job card"></div>
    </div>
    ${lbl('Notes')}<input id="po-f-notes" style="${inp}" value="${v('notes')}" placeholder="Optional">
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      ${id ? '' : `<button class="btn" onclick="poSaveEntry(0, true)" title="Save, then add another product on the same P.O. No.">Save &amp; add another product</button>`}
      <button class="btn btn-primary" onclick="poSaveEntry(${id || 0})">Save</button>
    </div>
  </div>`);
  poProductOptions();
  setTimeout(() => { const f = document.getElementById(id || keep ? 'po-f-product' : 'po-f-company'); if (f) f.focus(); }, 50);
}
async function poSaveEntry(id, another) {
  const g = k => (document.getElementById(k) || {}).value || '';
  const body = { company: g('po-f-company').trim(), product: g('po-f-product').trim(), po_no: g('po-f-po').trim(),
    po_qty: g('po-f-qty').trim(), delivery_date: g('po-f-date'), notes: g('po-f-notes').trim(), po_date: g('po-f-podate') };
  if (!body.company || !body.product) { notify('Pick the company and the product.'); return; }
  showSaving(true);
  try {
    if (id) {
      const r = await api('PUT', `/api/po-register/${id}`, body);
      // A new P.O. No. went onto this line's job cards too.
      for (const j of (r && r.jobs) || []) jobs = jobs.map(x => Number(x.id) === Number(j.id) ? { ...x, ref: j.ref } : x);
    } else await api('POST', '/api/po-register', body);
    await poLoad();
    closeModal(); poRender();
    notify(id ? 'PO line saved' : 'PO line added');
    if (another) poOpenEntry(0, { company: body.company, po_no: body.po_no, delivery_date: body.delivery_date, po_date: body.po_date });
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function poDeleteEntry(id) {
  const e = po.entries.find(x => x.id === id);
  if (!e) return;
  if (!(await confirmDialog({ title: 'Remove this PO line?', message: `${e.product} - PO ${e.po_no || '(no number)'}. Its job cards stay as they are. The Activity Log keeps a record.`, danger: true, confirmText: 'Remove' }))) return;
  showSaving(true);
  try { await api('DELETE', `/api/po-register/${id}`); await poLoad(); poRender(); notify('PO line removed'); }
  catch (err) { notify('Error: ' + err.message); }
  showSaving(false);
}

// ── make the job card ──
function poSetVal(id, val) {
  const el = document.getElementById(id);
  if (!el || val == null) return;
  el.value = val;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function poMakeJob(entryId) {
  const e = po.entries.find(x => x.id === entryId);
  if (!e) { notify('That PO line is gone - refresh.'); return; }
  // Like Duplicate: the product's latest job card of this company.
  const src = poJobsAll().filter(j => poNorm(j.client) === poNorm(e.company) && poNorm(j.name) === poNorm(e.product))
    .sort((a, b) => b.id - a.id)[0];
  if (src) openDuplicateJob(src.id);
  else { openAdd(); poSetVal('f-name', e.product); poSetVal('f-client', e.company); }
  poSetVal('f-ref', e.po_no);
  poSetVal('f-qty', e.po_qty);
  poSetVal('f-deadline', e.delivery_date || '');
  window._poPendingEntryId = e.id;   // saveAdd gives the new job card to this line
  if (!src) notify('New product - no earlier job card to copy from. Fill in the rest.');
}
// Called by saveAdd once the job card is made.
async function poLinkNewJob(entryId, jobId) {
  try {
    const e = await api('POST', `/api/po-register/${entryId}/link`, { job_id: jobId });
    const i = po.entries.findIndex(x => x.id === e.id);
    if (i >= 0) po.entries[i] = e; else po.entries.push(e);
    if (typeof mode !== 'undefined' && mode === 'po-register') poRender();
  } catch (err) { notify('PO Register: ' + err.message); }
}

// ── a job card with no P.O. No. ──
async function poSaveJobPo(jobId) {
  const el = document.getElementById('po-jref-' + jobId);
  const v = el ? el.value.trim() : '';
  if (!v) { notify('Write the P.O. No.'); return; }
  showSaving(true);
  try {
    const r = await api('POST', `/api/po-register/job/${jobId}/po-no`, { po_no: v });
    jobs = jobs.map(x => Number(x.id) === Number(jobId) ? { ...x, ref: r.ref } : x);
    poRender();
    notify(`P.O. No. ${v} written on E-${jobId}`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── a company tab's short name ──
async function poRenameTab() {
  const rows = poRows().filter(r => r.tab === po.tab && r.company);
  const fulls = [...new Set(rows.map(r => String(r.company).trim()))];
  if (!fulls.length) return;
  const v = await promptDialog({ title: 'Short name for this tab', message: fulls.join(' / ') + ' - leave it empty to go back to the app\'s own short name.', defaultValue: poShort(fulls[0]), confirmText: 'Save' });
  if (v === null || v === undefined) return;
  showSaving(true);
  try {
    let map = po.shortMap;
    for (const f of fulls) { const r = await api('PUT', '/api/po-register/short-name', { company: f, short: String(v).trim() }); map = r.short_names || map; }
    po.shortMap = map;
    po.tab = poTabKey(fulls[0]);
    try { localStorage.setItem('sa_po_tab', po.tab); } catch (e) { /* private mode */ }
    poRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
