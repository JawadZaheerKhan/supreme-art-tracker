// ── Report row -> this item -> back ──────────────────────────
// Set while the user is here because they clicked a row in the Current
// Balance Summary. Holds the Inventory tab exactly as it was before the
// jump: that jump sets the paper / size / gsm filters, and those are ours
// to undo on the way out, not the user's to find later and wonder about.
let invReturn = null;
// Put the tab back the way we found it. Called both by the Back button and
// by setMode() when the user leaves Inventory some other way, so a jump's
// filters can never outlive the visit.
function invClearReturn() {
  if (!invReturn) return;
  const f = invReturn.filters;
  invFilterText = f.text; invFilterType = f.type; invFilterSize = f.size;
  invFilterGsm  = f.gsm;  invFilterStock = f.stock; invFilterOffcut = f.offcut;
  invViewMode = f.viewMode;
  const box = document.getElementById('inv-search-input');
  if (box) box.value = f.text;
  invReturn = null;
  renderInvReturnBar();
}
// ── Back bar on the Jobs tab ──────────────────────────────────────
// A job opened from somewhere else (Product Rate's shipment history) gets
// a "Back to ..." bar on top of the Jobs tab, like the Inventory / report
// jumps (owner, 2026-10-06). jobsReturn = { backLabel, label, reopen }.
// "Back to ..." buttons on the jump bars: filled, bold, in the colour of
// the place they go back to, so they stand out (owner, 2026-10-12).
const BACK_TONES = { brand: '#A32D2D', mil: '#7c3aed', stock: '#166534', import: '#dc2626', production: '#0C447C' };
function backTone(tone) { return BACK_TONES[tone] || BACK_TONES.brand; }
function backBtnAttrs(tone) {
  const c = backTone(tone);
  return `class="btn btn-sm back-jump-btn" style="background:${c};border-color:${c};color:#fff;font-weight:700;"`;
}
let jobsReturn = null;
function jobsClearReturn() {
  if (!jobsReturn) return;
  jobsReturn = null;
  jobsMilFocus = null; jobsJobFocus = null;
  renderJobsReturnBar();
}
// The bar sits on the tab the jump was made on: jobsReturn.where = 'jobs'
// (default) or 'products'.
function renderJobsReturnBar() {
  const where = jobsReturn ? (jobsReturn.where || 'jobs') : null;
  for (const id of ['jobs-return-bar', 'products-return-bar']) {
    const b = document.getElementById(id);
    if (b && id !== where + '-return-bar') { b.style.display = 'none'; b.innerHTML = ''; }
  }
  const bar = where ? document.getElementById(where + '-return-bar') : null;
  for (const id of ['jobs-return-bar', 'products-return-bar']) { const b = document.getElementById(id); if (b) b.classList.toggle('jr-float', !!(jobsReturn && jobsReturn.float) && b === bar); }
  if (!bar) return;
  bar.style.display = 'block';
  bar.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--bg);border:1px solid var(--border);border-left:4px solid ${backTone(jobsReturn.tone)};border-radius:var(--radius);padding:9px 12px;margin-bottom:12px;">
      <button ${backBtnAttrs(jobsReturn.tone)} onclick="jobsReturnBack()">Back to ${esc(jobsReturn.backLabel)}</button>
      <span style="font-size:12px;color:var(--text2);">Showing <b style="color:var(--text);">${esc(jobsReturn.label)}</b>, opened from there.</span>
    </div>`;
}
function jobsReturnBack() {
  const back = jobsReturn;
  jobsReturn = null;
  jobsMilFocus = null; jobsJobFocus = null;
  renderJobsReturnBar();
  if (typeof closeModal === 'function') closeModal();
  if (back && back.reopen) back.reopen();
}
// Product Rate -> a product's window -> a job number (job or shipment): the
// job card opens right there on the Products tab (owner, 2026-10-09 - it
// used to switch to the Jobs tab), with a Back bar - floating above the
// card while it is open - that reopens the same product's window.
function openJobFromProductHistory(jobNo, i) {
  const g = __productGroupsCache[i];
  const key = g ? g.key : null;
  closeModal();
  jobsReturn = {
    where: 'products',
    backLabel: g ? g.name : 'the product',
    label: 'E-' + jobNo,
    reopen: () => {
      const idx = key === null ? -1 : __productGroupsCache.findIndex(x => x.key === key);
      if (idx >= 0) openProductHistoryModal(idx);
    },
  };
  renderJobsReturnBar();
  setTimeout(() => openEdit(jobNo), 50);
}
function renderInvReturnBar() {
  const bar = document.getElementById('inv-return-bar');
  if (!bar) return;
  if (!invReturn) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
  bar.style.display = 'block';
  bar.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--bg);border:1px solid var(--border);border-left:4px solid ${backTone('stock')};border-radius:var(--radius);padding:9px 12px;margin-bottom:12px;">
      <button ${backBtnAttrs('stock')} onclick="invReturnToReport()">Back to ${esc(invReturn.reportLabel)}</button>
      <span style="font-size:12px;color:var(--text2);">Showing <b style="color:var(--text);">${esc(invReturn.label)}</b>, opened from ${invReturn.mode === 'inventory' ? 'there' : 'that report'}.</span>
    </div>`;
}
function invReturnToReport() {
  const back = invReturn;
  invClearReturn();                       // filters restored before we leave
  if (!back) return;
  setMode(back.mode || 'reports');
  if (back.mode === 'inventory') renderInventory();   // filters restored above
  if (back.reopen) back.reopen();         // a page that rebuilds itself (Imports), or a window (Brands & Suppliers)
  else openReportsGroup(back.group, back.pane);
  // Put the report back where they were reading it, once it has redrawn.
  requestAnimationFrame(() => pageScrollTo(back.scrollY || 0));
}
// Open one Current Balance Summary row in the Inventory tab: filter the tab
// down to that exact paper (type + size + gsm + fresh/offcut, and the brand
// too when the report is grouped by brand) so the card is the only thing on
// screen, and leave a way back.
function irOpenItem(i) {
  const row = (invReportState._rows || [])[i];
  if (!row || !tabAllowed('inventory')) return;
  const byBrand = invReportState.groupBy === 'brand' || invReportState.groupBy === 'both';
  invReturn = {
    filters: { text: invFilterText, type: invFilterType, size: invFilterSize,
               gsm: invFilterGsm, stock: invFilterStock, offcut: invFilterOffcut,
               viewMode: invViewMode },
    group: 'stocks-group', pane: 'inventory-report',
    reportLabel: 'Current Balance Summary',
    label: [row.paperType, row.size, row.gsm ? row.gsm + ' gsm' : '',
            row.isOffcut ? 'offcut' : '', byBrand ? row.brand : ''].filter(Boolean).join(' \u00b7 '),
    scrollY: pageScrollY(),
  };
  // The size / gsm values came off the item itself, so they match the
  // dropdown options exactly. Brand has no filter of its own — the search
  // box matches it, which is enough to isolate one brand of a paper.
  invFilterText   = byBrand && row.brand ? row.brand : '';
  invFilterType   = row.paperType || '';
  invFilterSize   = row.size || '';
  invFilterGsm    = row.gsm  || '';
  invFilterOffcut = row.isOffcut ? 'offcut' : 'fresh';
  invFilterStock  = '';
  invViewMode     = 'items';              // not the Pending Stock queue
  const box = document.getElementById('inv-search-input');
  if (box) box.value = invFilterText;
  setMode('inventory');
  renderInvReturnBar();   // setMode's render draws it too; this keeps irOpenItem self-contained
  pageScrollTo(0);
}
// Open one Imports row's paper in the Inventory tab - the same jump the
// Current Balance Summary rows have, with the same Back bar out. Yellow
// (new-to-inventory) rows never call this: there is no item to land on.
function importOpenItem(id) {
  const im = (importsCache || []).find(x => x.id === id);
  if (!im || !tabAllowed('inventory')) return;
  const norm = s => String(s || '').trim().toLowerCase();
  const item = (im.inventory_item_id != null && inventoryAll.find(it => it.id === im.inventory_item_id))
    || inventory.find(it =>
         norm(it.paper_type) === norm(im.paper_type)
      && norm(it.size)  === norm(im.size)
      && norm(it.gsm)   === norm(im.gsm)
      && norm(it.brand) === norm(im.brand)) || null;
  if (!item) { notify('No inventory item matches this import yet.'); return; }
  invReturn = {
    filters: { text: invFilterText, type: invFilterType, size: invFilterSize,
               gsm: invFilterGsm, stock: invFilterStock, offcut: invFilterOffcut,
               viewMode: invViewMode },
    reopen: () => openImportsPage(),
    reportLabel: 'Imports',
    label: [item.paper_type, item.size, item.gsm ? item.gsm + ' gsm' : '', item.brand]
      .filter(Boolean).join(' \u00b7 '),
    scrollY: pageScrollY(),
  };
  // The values come off the matched item itself, so they line up with the
  // dropdown options exactly. Brand has no filter of its own - the search
  // box matches it, which is enough to isolate one brand of a paper.
  invFilterText   = item.brand || '';
  invFilterType   = item.paper_type || '';
  invFilterSize   = item.size || '';
  invFilterGsm    = item.gsm  || '';
  invFilterOffcut = item.is_offcut ? 'offcut' : 'fresh';
  invFilterStock  = '';
  invViewMode     = 'items';              // not the Pending Stock queue
  const box = document.getElementById('inv-search-input');
  if (box) box.value = invFilterText;
  setMode('inventory');
  renderInvReturnBar();
  pageScrollTo(0);
}

// The reverse hop: the Current Balance Summary's yellow Import pill opens
// the Imports page showing exactly those booked shipments, flashed, with a
// bar back to the report - the mirror image of the report-to-Inventory
// jump above. impReturn holds the Imports page's own filters so Back (or
// wandering off to another report group) puts them back untouched.
let impReturn = null;
function impClearReturn() {
  if (!impReturn) return;
  Object.assign(importsPageState, impReturn.filters);
  impReturn = null;
}
function renderImpReturnBar() {
  const bar = document.getElementById('imp-return-bar');
  if (!bar) return;
  if (!impReturn) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
  bar.style.display = 'block';
  bar.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--bg);border:1px solid var(--border);border-left:4px solid ${backTone('import')};border-radius:var(--radius);padding:9px 12px;margin-bottom:12px;">
      <button ${backBtnAttrs('import')} onclick="impReturnToReport()">Back to ${esc(impReturn.backLabel || 'Current Balance Summary')}</button>
      <span style="font-size:12px;color:var(--text2);">Showing the pending import${impReturn.ids.length === 1 ? '' : 's'} for <b style="color:var(--text);">${esc(impReturn.label)}</b>, opened from that report.</span>
    </div>`;
}
function impReturnToReport() {
  const back = impReturn;
  impClearReturn();                       // filters restored before we leave
  if (!back) return;
  openReportsGroup('stocks-group', back.backPane || 'inventory-report');
  requestAnimationFrame(() => pageScrollTo(back.scrollY || 0));
}
// ── Stock Summary cell jumps ─────────────────────────────────
// A summary cell is a number with a story elsewhere: an IN figure lives in
// the Stock In report, an OUT figure in Stock Out, a balance in the Current
// Balance Summary. Clicking the cell opens that report narrowed to the SAME
// item and the SAME dates the cell covered - one bucket's range for a
// period cell, the summary's whole window for Total Out / Stock Now - with
// a bar back to the summary. The target report's own filters are
// snapshotted and restored on the way out, like every other jump here.
let ssReturn = null;
function ssIsoDay(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// bi >= 0: that bucket's clamped range (end is exclusive - step back a day).
// bi < 0: the summary's whole From/To window.
function ssRangeFor(bi) {
  const b = (stockSummaryState._buckets || [])[bi];
  if (bi < 0 || !b) return { from: stockSummaryState.from, to: stockSummaryState.to };
  return { from: ssIsoDay(b.start), to: ssIsoDay(new Date(b.end.getTime() - 86400000)) };
}
function ssClearReturn() {
  if (!ssReturn) return;
  const r = ssReturn;
  ssReturn = null;
  if (r.direction) Object.assign(stockMovementStates[r.direction], r.restore);
  else if (r.target === 'offcut') Object.assign(offcutConsumptionState, r.restore);
  else Object.assign(invReportState, r.restore);
  // A jump made from inside another jump (Stock Out -> its offcut) unwinds
  // that one too, so no report is left on a jump's filters.
  if (r.parent) { ssReturn = r.parent; ssClearReturn(); return; }
  renderSsReturnBars();
}
function renderSsReturnBars() {
  for (const id of ['sm-in-return', 'sm-out-return', 'ir-return-bar', 'oc-return-bar']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const mine = !!ssReturn && ssReturn.barId === id;
    el.style.display = mine ? 'block' : 'none';
    el.innerHTML = mine ? `
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--bg);border:1px solid var(--border);border-left:4px solid ${backTone('stock')};border-radius:var(--radius);padding:9px 12px;margin-bottom:12px;">
        <button ${backBtnAttrs('stock')} onclick="ssReturnToSummary()">Back to ${esc(ssReturn.backLabel || 'Stock Summary')}</button>
        <span style="font-size:12px;color:var(--text2);">Showing <b style="color:var(--text);">${esc(ssReturn.label)}</b> &middot; ${esc(ssReturn.rangeText)}, opened from ${ssReturn.historyJobId ? 'the job\'s History' : ssReturn.historyItemId ? 'the paper\'s History' : ssReturn.fromActivity ? 'the Activity Log' : 'that report'}.</span>
      </div>` : '';
  }
}
function ssReturnToSummary() {
  const back = ssReturn;
  // A Stock Out -> offcut jump goes back to Stock Out with Stock Out's own
  // jump (if it had one) still active - so keep that one out of the clear.
  const parent = back && back.parent;
  if (back) back.parent = null;
  ssClearReturn();                        // filters restored before we leave
  if (!back) return;
  if (back.backToStockOut) {
    ssReturn = parent || null;
    renderSsReturnBars();
    openReportsGroup('stocks-group', 'stock-out');
    const y = back.scrollY || 0;
    requestAnimationFrame(() => pageScrollTo(y));
    setTimeout(() => pageScrollTo(y), 450);   // after Stock Out has re-rendered
    return;
  }
  // Opened from a job's History: back to the tab it was on, History reopened.
  if (back.historyJobId) { setMode(back.prevMode || 'jobs'); openHistory(back.historyJobId); return; }
  // Opened from a paper's History / the Activity Log (an edited entry).
  if (back.historyItemId) { setMode(back.prevMode || 'inventory'); openInvHistory(back.historyItemId); return; }
  if (back.fromActivity) { setMode(back.prevMode || 'users'); return; }
  setReportsTab('summary');
  requestAnimationFrame(() => pageScrollTo(back.scrollY || 0));
}
// ── Job History → Stock Out ─────────────────────────────────
// A stock-issue line in a job's History names the paper and opens that
// issuance in the Stock Out report (the job's stock-outs, the issuance
// flashed), with a bar back to the History (owner, 2026-10-01).
let jhAuditRows = {};
function jhPaperLabel(it) {
  if (!it) return '';
  return [it.paper_type, it.size, it.gsm ? it.gsm + 'gsm' : ''].filter(Boolean).join(' ') + (it.brand ? ' · ' + it.brand : '');
}
// Which History lines open an issuance: stock issues, and the old automatic
// "auto-consumed from offcut" at CTP (before 16 Sep 2026).
// A job's History with its paper issues' reversals in it (owner, 2026-11-16): each reversal its own line, and the
// issue it undid says "(reversed on ...)".
// Issues of the open job's History: reversed ones, and what each sent to offcut (sheets) - for the Sent to offcut button.
let jhRevTx = new Set(), jhSentTx = new Map();
// When the open job was last sent back for re-issuance (paper changed after issue, or Move to Pending Stock) - an issue
// before that also gets "Sent to offcut", even with the same paper on the card (owner, 2026-11-19: E-1491, E-1210 - their
// paper went to another job).
let jhReissueAt = 0;
const JH_REISSUE_ACTIONS = ['job.paper_change_reissue', 'job.move_to_pending_stock', 'job.move_to_ctp'];
function jhWithReversals(audit, revs) {
  const rows = Array.isArray(audit) ? audit.slice() : [];
  const all = Array.isArray(revs) ? revs : [];
  jhRevTx = new Set(all.filter(r => r.kind === 'reversal' || !r.kind).map(r => Number(r.reverses_tx_id)));
  jhSentTx = new Map();
  for (const r of all.filter(r => r.kind === 'offcut')) jhSentTx.set(Number(r.reverses_tx_id), (jhSentTx.get(Number(r.reverses_tx_id)) || 0) + Math.abs(+r.change || 0));
  jhShortIssueLines(rows, all.filter(r => r.kind === 'issue'));
  // Edit paper (owner, 2026-11-21): the wrong paper's issue was reversed only to move it to the right paper - not paper
  // coming back. Its "Paper edited" line says so; the issue it moved says "(paper changed to ... on ...)", and no
  // separate "Issue reversed" line. The paper is named as it is NOW (a later rename shows).
  const edited = new Map();
  for (const a of rows) {
    const m = a && a.action === 'job.paper_edited' && a.metadata;
    if (m && m.tx_id) edited.set(Number(m.tx_id), a);
  }
  const invNow = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const nameNow = id => { const it = invNow.find(i => i.id === Number(id)); return it ? jhPaperLabel(it) + (it.is_offcut ? ' (offcut)' : '') : ''; };
  for (let k = 0; k < rows.length; k++) {
    const a = rows[k];
    if (!a || a.action !== 'job.paper_edited') continue;
    const m = a.metadata || {};
    let s = String(a.summary || '').replace(/ \((?:Job E-\d+)?\)/, '');
    const to = nameNow(m.to_item_id), from = nameNow(m.from_item_id);
    if (to && from) s = s.replace(/ moved from .*? to .*?( · |$)/, ` moved from ${from} to ${to}$1`);
    rows[k] = { ...a, summary: s };
  }
  const list = all.filter(r => (r.kind === 'reversal' || !r.kind) && !edited.has(Number(r.reverses_tx_id)));
  const day = t => fmtDMY(localDateISO(new Date(t)));
  // With the time too (owner, 2026-11-26: several issues reversed the same day - which line undid which).
  const dayTime = t => `${day(t)} ${fmtTime12(t)}`;
  for (let k = 0; k < rows.length; k++) {
    const a = rows[k];
    const ids = a && a.metadata && Array.isArray(a.metadata.tx_ids) ? a.metadata.tx_ids.map(Number) : [];
    const ed = jhIsIssueEntry(a) ? ids.map(x => edited.get(x)).find(Boolean) : null;
    if (ed) { const to = nameNow(ed.metadata && ed.metadata.to_item_id); rows[k] = { ...a, summary: `${a.summary || ''} (paper changed${to ? ' to ' + to : ''} on ${day(ed.created_at)})` }; }
  }
  if (!list.length) return rows.sort((x, y) => new Date(y.created_at) - new Date(x.created_at));
  const revOf = new Map(list.map(r => [Number(r.reverses_tx_id), r]));
  // One row per reversal (owner, 2026-12-12), as in the Inventory history: the issue says when and by whom it was
  // reversed, and its reversal is not a row of its own. Part of an issue reversed: how much, on the same row.
  const folded = new Set();
  const whoOf = r => r.actor_name || userLabel(r.user_email) || '';
  for (let k = 0; k < rows.length; k++) {
    const a = rows[k];
    const ids = a && a.metadata && Array.isArray(a.metadata.tx_ids) ? a.metadata.tx_ids.map(Number) : [];
    const hit = ids.map(x => revOf.get(x)).filter(Boolean);
    if (hit.length && jhIsIssueEntry(a)) {
      hit.forEach(r => folded.add(r.id));
      const last = hit.reduce((x, y) => new Date(y.created_at) > new Date(x.created_at) ? y : x);
      const by = whoOf(last) ? ` by ${whoOf(last)}` : '';
      if (hit.length >= ids.length) rows[k] = { ...a, summary: `${a.summary || ''} (reversed on ${dayTime(last.created_at)}${by})`, _jhReversed: true };
      else {
        const part = hit.map(r => { const ps = packetSize(r.paper_type || ''); return `${fmtPkts(Math.abs(+r.change || 0) / ps, { keepZero: true })} ${packetUnitLabel(r.paper_type || '').toLowerCase()}`; }).join(' + ');
        rows[k] = { ...a, summary: `${a.summary || ''} (${part} of it reversed on ${dayTime(last.created_at)}${by})` };
      }
    }
    else if (jhIsIssueEntry(a) && ids.some(x => jhSentTx.has(x))) rows[k] = { ...a, summary: `${a.summary || ''} (sent back)` };
  }
  for (const r of list) {
    if (folded.has(r.id)) continue;
    const sheets = Math.abs(+r.change || 0), ps = packetSize(r.paper_type || '');
    const paper = [r.paper_type, r.size, r.gsm ? r.gsm + 'gsm' : ''].filter(Boolean).join(' ') + (r.brand ? ' · ' + r.brand : '') + (r.offcut ? ' (offcut)' : '');
    rows.push({ id: -Number(r.id), action: 'job.paper_reversed', created_at: r.created_at, user_email: r.user_email, actor_name: r.actor_name || '', _jhReversal: true,
      summary: `Issue reversed: ${fmtPkts(sheets / ps, { keepZero: true })} ${packetUnitLabel(r.paper_type || '').toLowerCase()} of ${paper} back to stock — the issue of ${r.issued_at ? dayTime(r.issued_at) : '?'}` });
  }
  return rows.sort((x, y) => new Date(y.created_at) - new Date(x.created_at));
}
// A paper issue in a job's History, short and in packets (owner, 2026-11-26: "Issued 46350 sheets (hamdam paper,
// ningbo)" said nothing of how much of which paper): "1st paper: 463.5 packets - bleach board 25x36 230gsm (hamdam
// paper 427 + ningbo 36.5) · 81.5 packets still needed". The papers are the entry's own (an older entry saved none:
// the issues written with it, same moment - not everything the job was ever issued).
function jhShortIssueLines(rows, issues) {
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const allJobs = typeof jobs !== 'undefined' ? jobs : [];
  const claimed = new Set();
  // Only another issue line owns its stock outs (E-489: a later "issuance repaired" line lists the 15 Sep ones too).
  rows.forEach(a => { if (a && a.action === 'job.issue_stock' && a.metadata && Array.isArray(a.metadata.tx_ids)) a.metadata.tx_ids.forEach(x => claimed.add(Number(x))); });
  const ORD = { primary: '1st', secondary: '2nd', third: '3rd' };
  for (let k = 0; k < rows.length; k++) {
    const a = rows[k];
    if (!a || a.action !== 'job.issue_stock') continue;
    const job = allJobs.find(j => j.id === Number(a.entity_id)) || null;
    const m = a.metadata || {};
    const own = (job && Array.isArray(job.issued_items)) ? job.issued_items : [];
    let items = Array.isArray(m.items) && m.items.length ? m.items.map(x => ({ ...x })) : [];
    if (!items.length) {
      const at = Date.parse(a.created_at) || 0;
      items = issues.filter(t => !claimed.has(Number(t.id)) && Math.abs((Date.parse(t.created_at) || 0) - at) <= 30000)
        .map(t => ({ item_id: t.item_id, tx_id: t.id, sheets: Math.abs(+t.change || 0), brand: t.brand || '', paper_type: t.paper_type,
          paper: [t.paper_type, t.size, t.gsm ? t.gsm + 'gsm' : ''].filter(Boolean).join(' '), offcut: t.offcut }));
      items.forEach(x => claimed.add(Number(x.tx_id)));
    }
    if (!items.length) continue;
    items.forEach(x => {
      const mine = own.find(o => o && x.tx_id && Number(o.tx_id) === Number(x.tx_id));
      x.source = (mine && mine.source) || m.source || (m.secondary === true ? 'secondary' : m.secondary === false ? 'primary' : '');
      const it = inv.find(i => i.id === Number(x.item_id));
      if (!x.paper_type) x.paper_type = it ? it.paper_type : String(x.paper || '');
      if (x.offcut === undefined) x.offcut = !!(it && it.is_offcut);
    });
    const groups = new Map();
    for (const x of items) { const g = (x.source || '') + '|' + (x.paper || ''); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
    const pk = (sheets, pt) => fmtPkts(sheets / packetSize(pt), { keepZero: true });
    const parts = [...groups.values()].map(g => {
      const f = g[0], unit = packetUnitLabel(f.paper_type).toLowerCase();
      const total = g.reduce((s, x) => s + (+x.sheets || 0), 0);
      const brands = g.filter(x => x.brand);
      const by = g.length > 1 && brands.length ? ` (${g.map(x => `${x.brand || 'no brand'} ${pk(+x.sheets || 0, f.paper_type)}`).join(' + ')})` : (brands.length ? ` · ${brands[0].brand}` : '');
      return `${ORD[f.source] ? ORD[f.source] + ' paper: ' : ''}${pk(total, f.paper_type)} ${unit} — ${f.paper || 'paper'}${f.offcut ? ' (offcut)' : ''}${by}`;
    });
    const s = String(a.summary || '');
    const tail = [];
    const need = /([\d,]+) sheets still needed/.exec(s);
    const main = items.find(x => x.source === 'primary') || items[0];
    if (need) tail.push(`${pk(parseInt(need[1].replace(/,/g, ''), 10) || 0, main.paper_type)} ${packetUnitLabel(main.paper_type).toLowerCase()} still needed`);
    const cut = /cut to ([^,·]+?),/.exec(s);
    if (cut) tail.push('cut to ' + cut[1].trim());
    if (/issued while at CTP/.test(s)) tail.push('issued at CTP');
    rows[k] = { ...a, summary: [parts.join(' · '), ...tail].join(' · '), _jhItems: items, _jhSources: [...new Set(items.map(x => x.source).filter(Boolean))] };
  }
}
// History text in packets only (owner, 2026-11-26: "my concern is packets only no sheets"): "9 packets (-900 sheets)"
// -> "9 packets", "99,400 -> 91,100 sheets (-8,300)" -> "994 -> 911 packets (-83)", "7000 sheets" -> "70 packets".
// Display only - what was saved stays as it is.
function histPacketsText(text, paperType) {
  const ps = packetSize(paperType || ''), unit = packetUnitLabel(paperType || '').toLowerCase();
  const P = n => fmtPkts((parseInt(String(n).replace(/,/g, ''), 10) || 0) / ps, { keepZero: true });
  return String(text == null ? '' : text)
    .replace(/(\d[\d,.]*\s+(?:packets?|reams?|pkts?))\s*\(\s*[-+]?[\d,]+\s+sheets\s*\)/gi, '$1')
    .replace(/(\d[\d,.]*\s+(?:packets?|reams?|pkts?))\s*\/\s*[\d,]+\s+sheets/gi, '$1')
    .replace(/\b([\d,]+)\s*(?:->|→)\s*([\d,]+)\s+sheets(?:\s*\(([-+])([\d,]+)\))?/g, (m, a, b, sg, c) => `${P(a)} -> ${P(b)} ${unit}${c ? ` (${sg}${P(c)})` : ''}`)
    .replace(/([-+]?)\b([\d,]+)\s+sheets\b/g, (m, sg, n) => `${sg}${P(n)} ${unit}`);
}
// Which paper of the card an issue was (owner, 2026-11-16): "1st paper issued", "2nd paper issued"... - the issued
// paper (type, size, gsm - any brand) matched with the card's 1st / 2nd / 3rd paper; offcut says so.
function jhIssueLabel(a, job) {
  if (job && jhIsOffcutEntry(a, job)) return 'Offcut issued';
  // What the issue was saved for: primary / secondary / third (older ones: only "secondary" true or false).
  const m = (a && a.metadata) || {};
  const saved = { primary: '1st', secondary: '2nd', third: '3rd' }[m.source] || (m.secondary === true ? '2nd' : m.secondary === false ? '1st' : '');
  if (saved) return saved + ' paper issued';
  const srcs = (a && a._jhSources) || [];
  if (srcs.length) return ['primary', 'secondary', 'third'].filter(x => srcs.includes(x)).map(x => ({ primary: '1st', secondary: '2nd', third: '3rd' })[x]).join(' + ') + ' paper issued';
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const key = it => it ? [it.paper_type, it.size, it.gsm].map(x => String(x == null ? '' : x).trim().toLowerCase()).join('|') : '';
  const p = (job && job.particulars) || {};
  const card = job ? [[1, job.inventory_item_id], [2, p.secondary_paper && p.secondary_paper.inventory_item_id], [3, p.third_paper && p.third_paper.inventory_item_id]]
    .map(([n, id]) => [n, key(inv.find(i => i.id === Number(id)))]).filter(c => c[1]) : [];
  const nums = new Set();
  for (const x of jhEntryItems(a, job)) {
    const k = key(inv.find(i => i.id === Number(x && x.item_id)));
    const hit = k && card.find(c => c[1] === k);
    if (hit) nums.add(hit[0]);
  }
  const ord = n => ({ 1: '1st', 2: '2nd', 3: '3rd' })[n];
  return nums.size ? [...nums].sort().map(ord).join(' + ') + ' paper issued' : 'Paper issued';
}
// Old paper on an issue line (owner, 2026-11-17): the issued paper is no longer on the card (not its 1st / 2nd / 3rd paper)
// and something of it is left - a "Sent to offcut" button for each such issue.
function jhCardKeys(job) {
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const key = it => it ? [it.paper_type, it.size, it.gsm, it.is_offcut ? 'o' : ''].map(x => String(x == null ? '' : x).trim().toLowerCase()).join('|') : '';
  const p = (job && job.particulars) || {};
  return { key, keys: new Set([job && job.inventory_item_id, p.secondary_paper && p.secondary_paper.inventory_item_id, p.third_paper && p.third_paper.inventory_item_id]
    .map(id => key(inv.find(i => i.id === Number(id)))).filter(Boolean)) };
}
function jhToOffcutBtns(jobId, a, job) {
  if (!job || !a || a.action !== 'job.issue_stock' || !seeBtn('job_btn_paper_to_offcut')) return '';
  const items = a.metadata && Array.isArray(a.metadata.items) ? a.metadata.items : [];
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const { key, keys } = jhCardKeys(job);
  return items.map(x => {
    const txId = Number(x && x.tx_id), it = inv.find(i => i.id === Number(x && x.item_id));
    const reissued = jhReissueAt > 0 && (Date.parse(a.created_at) || 0) < jhReissueAt;
    if (!txId || !it || jhRevTx.has(txId) || (keys.has(key(it)) && !reissued)) return '';
    const left = Math.max(0, (+x.sheets || 0) - (jhSentTx.get(txId) || 0));
    if (!(left > 0)) return '';
    const ps = packetSize(it.paper_type), unit = packetUnitLabel(it.paper_type).toLowerCase(), pk = +(left / ps).toFixed(2);
    const why = keys.has(key(it)) ? 'The job was sent back for re-issuance after this issue' : 'This paper is no longer on the job card';
    return `<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;"><button class="btn btn-sm" data-acc="job_btn_paper_to_offcut" onclick="event.stopPropagation(); jhSendToOffcut(${jobId}, ${txId}, ${pk}, '${unit}', 'return')" style="${JH_TO_STORE_STYLE}" title="${why} - send what was not used back to the store. It waits in the Offcut / Returns queue: the store accepts it as a return, or the PM issues it to another job. What is not sent back counts as used by this job.">Send to store (${pk} ${unit})</button></div>`;
  }).join('');
}
// Reverse on a paper issue in the job's History (owner, 2026-12-12): the PM undoes a Patti issue (the Patti goes back
// to stock) or offcut issued from the Offcut queue (it waits in the queue again - the store accepts it or the PM gives
// it to another job). The store reverses any issue here too. The server checks who may reverse what.
function jhIssueKind(a, job) {
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const its = jhEntryItems(a, job).map(x => inv.find(i => i.id === Number(x && x.item_id))).filter(Boolean);
  if (its.length && its.every(isPattiItem)) return 'patti';
  if (its.length && its.every(isOffcutLike)) return 'offcut';
  return 'paper';
}
function jhIssueReverseBtn(jobId, a, job) {
  if (!a || a.action !== 'job.issue_stock' || a._jhReversed) return '';
  const ids = a.metadata && Array.isArray(a.metadata.tx_ids) ? a.metadata.tx_ids.map(Number) : [];
  if (!ids.some(x => !jhRevTx.has(x))) return '';
  const kind = jhIssueKind(a, job);
  const store = isSuperAdmin() || ['yes', '30-day'].includes(permLevel('inv_btn_reverse'));
  const ok = store || (kind === 'patti' && canIssuePatti()) || (kind === 'offcut' && hasPerm('job_btn_offcut_queue_issue'));
  if (!ok) return '';
  const what = kind === 'patti' ? 'the Patti goes back to stock' : kind === 'offcut' ? 'offcut from the Offcut queue goes back to the queue; other paper goes back to stock' : 'the paper goes back to stock';
  return `<div style="margin-top:4px;"><button class="btn btn-sm ceo-hide bf-delete" style="font-weight:600;padding:2px 9px;font-size:11px;" onclick="event.stopPropagation(); jhReverseIssue(${jobId}, ${a.id})" title="Undo this issue - ${what}">Reverse</button></div>`;
}
async function jhReverseIssue(jobId, auditId) {
  const a = jhRevRows[auditId] || jhAuditRows[auditId];
  if (!a) return;
  const job = jobs.find(x => x.id === jobId);
  const kind = jhIssueKind(a, job);
  const ids = (a.metadata && Array.isArray(a.metadata.tx_ids) ? a.metadata.tx_ids.map(Number) : []).filter(x => !jhRevTx.has(x));
  const after = kind === 'patti' ? 'The Patti goes back to stock and the job needs its paper again.'
    : kind === 'offcut' ? 'Offcut issued from the Offcut queue goes back to the queue - the store can accept it there, or you can give it to another job. The job needs its paper again.'
    : 'The paper goes back to stock and the job needs it again.';
  const ok = await confirmDialog({ title: 'Reverse this issue?', message: `${a.summary || ''}\n\n${after}`, confirmText: 'Reverse', danger: true });
  if (!ok) return;
  showSaving(true);
  try {
    const r = await api('POST', `/api/jobs/${jobId}/issue-reverse`, { tx_ids: ids });
    if (r && r.job && r.job.id) jobs = jobs.map(x => x.id === jobId ? { ...x, ...r.job } : x);
    try { await loadInventory(); } catch (e) {}
    notify(r && r.to_queue ? 'Reversed - the offcut is back in the Offcut queue' : 'Reversed');
    render();
    openHistory(jobId);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
const JH_TO_STORE_STYLE = 'background:var(--bf-next);border-color:var(--bf-next-border);color:var(--bf-next-text);font-weight:700;padding:2px 10px;font-size:11.5px;';
async function jhSendToOffcut(jobId, txId, maxPkts, unit, kind) {
  const toStore = kind === 'return';
  const v = await promptDialog({ title: toStore ? 'Send the old paper back to the store' : 'Send the old paper to offcut', confirmText: toStore ? 'Send to store' : 'Send to offcut', defaultValue: String(maxPkts),
    message: toStore
      ? `Old paper of Job E-${jobId} (no longer on its card, or the job was sent back for re-issuance). How many ${unit} of it go back to the store? (up to ${maxPkts}) - what you don't send back counts as used by this job. They wait in the Offcut / Returns queue: the store accepts them as a return, or the PM issues them to another job.`
      : `Old paper of Job E-${jobId} (no longer on its card, or the job was sent back for re-issuance). How many ${unit} of it went to offcut? (up to ${maxPkts}) - they wait in the Offcut queue until the store accepts them.` });
  if (v === null || v === undefined) return;
  const n = parseFloat(String(v).trim());
  if (!(n > 0) || n > maxPkts + 0.001) { notify(`Enter 0 to ${maxPkts} ${unit}`); return; }
  showSaving(true);
  try {
    await api('POST', `/api/jobs/${jobId}/paper-to-offcut`, { tx_id: txId, packets: n, kind: toStore ? 'return' : 'offcut' });
    notify(toStore ? `${n} ${unit} sent back - waiting in the Offcut / Returns queue for the store` : `${n} ${unit} sent to the Offcut queue - into stock once the store accepts it`);
    try { await loadOffcutQueue(); } catch (e) { /* the list refreshes on its own later */ }
    if (document.getElementById('job-audit-content')) openHistory(jobId);
    if (typeof mode !== 'undefined' && mode === 'dashboard') loadCeoDash(false);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
function jhIsIssueEntry(a) {
  return !!a && (a.action === 'job.issue_stock' || (a.action === 'job.process_from_ctp' && /offcut/i.test(a.summary || '')));
}
// The paper items an entry is about: its own (newer entries), else what the
// job was issued (issued_items).
function jhEntryItems(a, job) {
  if (a && Array.isArray(a._jhItems) && a._jhItems.length) return a._jhItems;
  const items = a && a.metadata && Array.isArray(a.metadata.items) ? a.metadata.items : null;
  if (items && items.length) return items;
  const own = job && Array.isArray(job.issued_items) ? job.issued_items : [];
  // The old automatic offcut step tagged its rows source: 'offcut'.
  if (a && a.action === 'job.process_from_ctp') { const off = own.filter(x => x && x.source === 'offcut'); if (off.length) return off; }
  return own;
}
// Offcut paper lives in its own report (Stock Out leaves offcut out).
function jhIsOffcutEntry(a, job) {
  if (a && a.action === 'job.process_from_ctp') return true;
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const found = jhEntryItems(a, job).map(x => inv.find(i => i.id === x.item_id)).filter(Boolean);
  return found.length > 0 && found.every(i => i.is_offcut);
}
// Paper names. Deleting an item now only hides it, so it's still named;
// items erased before 1 Oct 2026 (with their stock movements - E-344's
// offcut, for one) are gone and said so.
function jhIssuePapers(a, job) {
  const items = jhEntryItems(a, job);
  const inv = typeof inventoryAll !== 'undefined' ? inventoryAll : [];
  const out = items.map(x => {
    if (x && x.paper) return `${x.paper}${x.brand ? ' · ' + x.brand : ''}`;
    const it = inv.find(i => i.id === (x && x.item_id));
    return it ? jhPaperLabel(it) + (it.deleted_at ? ' (deleted from Inventory)' : '') : 'paper item deleted from Inventory';
  }).filter(Boolean);
  return [...new Set(out)];
}
function jhOpenIssuance(jobId, auditId) {
  const a = jhAuditRows[auditId];
  if (!a) return;
  const job = (typeof jobs !== 'undefined' ? jobs : []).find(j => j.id === jobId);
  if (jhIsOffcutEntry(a, job)) return jhOpenOffcutIssuance(jobId, a);
  if (!hasPerm('rpt_stock_out', 'view')) { notify('The Stock Out report is not available for your role.'); return; }
  const txIds = (a.metadata && Array.isArray(a.metadata.tx_ids)) ? a.metadata.tx_ids : [];
  const auditDay = localDateISO(new Date(a.created_at));
  const prevMode = mode;
  closeModal();
  setMode('reports');                     // entering Reports clears any older jump first
  ssClearReturn();
  const st = stockMovementStates.out;
  ssReturn = {
    direction: 'out', barId: 'sm-out-return', pane: 'stock-out',
    restore: { period: st.period, from: st.from, to: st.to, paperType: st.paperType,
               size: st.size, gsm: st.gsm, challan: st.challan, jobCard: st.jobCard, viewMode: st.viewMode },
    label: `Job E-${jobId} · stock issued ${fmtDMY(auditDay)}`,
    rangeText: 'all of this job\'s stock-outs',
    scrollY: 0, backLabel: `Job E-${jobId} History`, historyJobId: jobId, prevMode,
  };
  // All of the job's stock-outs (an Entry Date can put the row on another
  // day than the History line), the issuance itself flashed.
  Object.assign(st, { period: 'all', from: '', to: '', paperType: '', size: '', gsm: '', challan: '', jobCard: 'e-' + jobId, viewMode: 'list' });
  openReportsGroup('stocks-group', 'stock-out');
  renderSsReturnBars();
  pageScrollTo(0);
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const ids = txIds.length ? txIds
      : (st.rows || []).filter(t => t.job_id === jobId && localDateISO(new Date(t.recorded_at || t.created_at)) === auditDay).map(t => t.id);
    const els = ids.map(id => document.querySelector(`tr[data-sm-row="out-${id}"]`)).filter(Boolean);
    if (els.length || tries > 40) {
      clearInterval(timer);
      els.forEach(el => { const prev = el.style.background; el.style.transition = 'background 0.3s'; el.style.background = '#fde68a'; setTimeout(() => { el.style.background = prev; }, 2200); });
      if (els[0]) els[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, 150);
}
// The same jump into the Offcut Consumption report, for offcut paper.
// ── Stock Out "+ offcut" note ───────────────────────────────
// A job that took both fresh and offcut paper: its Stock Out rows (fresh)
// name the offcut too, and the offcut sign opens that issuance in Offcut
// Consumption with a bar back to Stock Out (owner, 2026-10-05).
// jobId -> { ids: [tx ids], parts: [{ label, sheets, ps, unit }] }
function smOffcutIndex(txs) {
  const byJob = new Map();
  for (const t of Array.isArray(txs) ? txs : []) {
    if (!t || !t.job_id || !t.item_is_offcut || !((+t.change || 0) < 0)) continue;
    const e = byJob.get(t.job_id) || { ids: [], items: new Map() };
    e.ids.push(t.id);
    const key = [t.paper_type, t.item_size, t.item_gsm].join('|');
    const it = e.items.get(key) || { label: [t.paper_type, t.item_size, t.item_gsm ? t.item_gsm + 'gsm' : ''].filter(Boolean).join(' '),
      sheets: 0, ps: packetSize(t.paper_type || ''), unit: packetUnitLabel(t.paper_type || '').toLowerCase() };
    it.sheets += Math.abs(+t.change || 0);
    e.items.set(key, it);
    byJob.set(t.job_id, e);
  }
  return byJob;
}
function smOffcutForJob(jobId) {
  const m = stockMovementStates.out && stockMovementStates.out.offcutByJob;
  return (jobId && m && m.get(jobId)) || null;
}
// Plain text, for print / Excel: "+ offcut: 40 packets bleach board 20x30 270gsm".
function smOffcutText(direction, t) {
  if (direction !== 'out' || !t || t.item_is_offcut) return '';
  const o = smOffcutForJob(t.job_id);
  if (!o) return '';
  const pk = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  return '+ offcut: ' + [...o.items.values()].map(it => `${pk(it.sheets / it.ps)} ${it.unit} ${it.label}`).join(' + ');
}
function smOffcutNoteHtml(direction, t) {
  const text = smOffcutText(direction, t);
  if (!text) return '';
  return `<div><span class="sm-offcut-note" onclick="event.stopPropagation(); smOpenOffcut(${t.job_id})" title="Job E-${t.job_id} also used offcut paper - click to open that issuance in the Offcut report">${esc(text)}</span></div>`;
}
function smOpenOffcut(jobId) {
  const o = smOffcutForJob(jobId);
  if (!o) return;
  if (!hasPerm('rpt_offcut_consumption', 'view')) { notify('The Patti report is not available for your role.'); return; }
  // Stock Out may itself be a jump (e.g. from a job's History): keep that
  // one as the parent instead of clearing it, so Back returns to it intact.
  const parent = (ssReturn && ssReturn.direction === 'out') ? ssReturn : null;
  if (ssReturn && !parent) ssClearReturn();
  const st = offcutConsumptionState;
  ssReturn = {
    target: 'offcut', barId: 'oc-return-bar', pane: 'offcut-consumption',
    restore: { period: st.period, from: st.from, to: st.to, paperType: st.paperType, jobCard: st.jobCard, dir: st.dir || 'out' },
    label: `Job E-${jobId} · offcut issued`,
    rangeText: 'all of this job\'s offcut issuance',
    scrollY: pageScrollY(), backLabel: 'Stock Out', backToStockOut: true, parent,
  };
  Object.assign(st, { period: 'all', from: '', to: '', paperType: '', jobCard: 'e-' + jobId, dir: 'out' });
  openReportsGroup('stocks-group', 'offcut-consumption');
  renderSsReturnBars();
  pageScrollTo(0);
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const els = o.ids.map(id => document.querySelector(`tr[data-oc-row="${id}"]`)).filter(Boolean);
    if (els.length || tries > 40) {
      clearInterval(timer);
      els.forEach(el => { const prev = el.style.background; el.style.transition = 'background 0.3s'; el.style.background = '#fde68a'; setTimeout(() => { el.style.background = prev; }, 2200); });
      if (els[0]) els[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, 150);
}
function jhOpenOffcutIssuance(jobId, a) {
  if (!hasPerm('rpt_offcut_consumption', 'view')) { notify('The Patti report is not available for your role.'); return; }
  const txIds = (a.metadata && Array.isArray(a.metadata.tx_ids)) ? a.metadata.tx_ids : [];
  const auditDay = localDateISO(new Date(a.created_at));
  const prevMode = mode;
  closeModal();
  setMode('reports');
  ssClearReturn();
  const st = offcutConsumptionState;
  ssReturn = {
    target: 'offcut', barId: 'oc-return-bar', pane: 'offcut-consumption',
    restore: { period: st.period, from: st.from, to: st.to, paperType: st.paperType, jobCard: st.jobCard, dir: st.dir || 'out' },
    label: `Job E-${jobId} · offcut issued ${fmtDMY(auditDay)}`,
    rangeText: 'all of this job\'s offcut issuance',
    scrollY: 0, backLabel: `Job E-${jobId} History`, historyJobId: jobId, prevMode,
  };
  Object.assign(st, { period: 'all', from: '', to: '', paperType: '', jobCard: 'e-' + jobId, dir: 'out' });
  openReportsGroup('stocks-group', 'offcut-consumption');
  renderSsReturnBars();
  pageScrollTo(0);
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    const ids = txIds.length ? txIds
      : (st.rows || []).filter(t => t.job_id === jobId && localDateISO(new Date(t.recorded_at || t.created_at)) === auditDay).map(t => t.id);
    const els = ids.map(id => document.querySelector(`tr[data-oc-row="${id}"]`)).filter(Boolean);
    if (els.length || tries > 40) {
      clearInterval(timer);
      els.forEach(el => { const prev = el.style.background; el.style.transition = 'background 0.3s'; el.style.background = '#fde68a'; setTimeout(() => { el.style.background = prev; }, 2200); });
      if (els[0]) els[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      else if (tries > 40 && !(st.rows || []).some(t => t.job_id === jobId)) {
        notify(`E-${jobId}: no offcut issuance on record - if its offcut paper item was deleted from Inventory, its stock movements went with it.`);
      }
    }
  }, 150);
}
function ssJumpMovement(direction, ri, bi) {
  const row = (stockSummaryState._rows || [])[ri];
  if (!row || !hasPerm(direction === 'in' ? 'rpt_stock_in' : 'rpt_stock_out', 'view')) return;
  ssClearReturn();                        // a second jump replaces the first cleanly
  const { from, to } = ssRangeFor(bi);
  const st = stockMovementStates[direction];
  ssReturn = {
    direction, barId: `sm-${direction}-return`, pane: 'stock-' + direction,
    restore: { period: st.period, from: st.from, to: st.to, paperType: st.paperType,
               size: st.size, gsm: st.gsm, challan: st.challan, jobCard: st.jobCard, viewMode: st.viewMode },
    label: [row.item.paper_type, row.item.size, row.item.gsm ? row.item.gsm + ' gsm' : '', row.item.brand]
      .filter(Boolean).join(' \u00b7 '),
    rangeText: `${fmtDMY(from)} to ${fmtDMY(to)}`,
    scrollY: pageScrollY(),
  };
  Object.assign(st, { period: 'custom', from, to,
    paperType: row.item.paper_type || '', size: row.item.size || '',
    gsm: row.item.gsm != null && row.item.gsm !== '' ? String(row.item.gsm) : '',
    challan: '', jobCard: '', viewMode: 'list' });
  setReportsTab('stock-' + direction);    // rebuilds the pane from state + fetches
  renderSsReturnBars();
  pageScrollTo(0);
}
function ssJumpBalance(ri, bi) {
  const row = (stockSummaryState._rows || [])[ri];
  if (!row || !hasPerm('rpt_current_balance', 'view')) return;
  ssClearReturn();
  const { from, to } = ssRangeFor(bi);
  const s = invReportState;
  ssReturn = {
    barId: 'ir-return-bar', pane: 'inventory-report',
    restore: { period: s.period, from: s.from, to: s.to, paperType: s.paperType,
               search: s.search, offcutMode: s.offcutMode, stockLevel: s.stockLevel },
    label: [row.item.paper_type, row.item.size, row.item.gsm ? row.item.gsm + ' gsm' : '', row.item.brand]
      .filter(Boolean).join(' \u00b7 '),
    rangeText: `${fmtDMY(from)} to ${fmtDMY(to)}`,
    scrollY: pageScrollY(),
  };
  // Search takes "size gsm" (the CB search is word-wise), the paper-type
  // filter the type - together they isolate exactly this item's rows.
  // Custom range = balance as at the range end, which is exactly what the
  // clicked cell showed (a range ending today reads the live balance).
  Object.assign(s, { period: 'custom', from, to,
    paperType: row.item.paper_type || '',
    search: [row.item.size, row.item.gsm].filter(v => v || v === 0).join(' '),
    offcutMode: 'fresh', stockLevel: '' });
  setReportsTab('inventory-report');      // openInventoryReport rebuilds + rewinds balances
  renderSsReturnBars();
  pageScrollTo(0);
}

// Flash the jumped-to import rows once the table has rendered.
function flashImportRows(ids) {
  let first = null;
  for (const id of ids) {
    const el = document.querySelector(`tr[data-imp-row="${id}"]`);
    if (!el) continue;
    if (!first) first = el;
    el.classList.remove('cv-tile-jump-flash');
    void el.offsetWidth;
    el.classList.add('cv-tile-jump-flash');
    setTimeout(() => el.classList.remove('cv-tile-jump-flash'), 1600);
  }
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
// Stock Summary's yellow Pending Import pill - same hop as the Current
// Balance Summary's, with Back returning to the Stock Summary instead.
function ssOpenImports(ri) {
  const row = (stockSummaryState._rows || [])[ri];
  const ids = (row && row.importIds) || [];
  if (!ids.length || !hasPerm('imports_tab_access', 'view')) return;
  impReturn = {
    filters: { ...importsPageState },
    ids: ids.slice(),
    backPane: 'summary', backLabel: 'Stock Summary',
    label: [row.item.paper_type, row.item.size, row.item.gsm ? row.item.gsm + ' gsm' : '', row.item.brand]
      .filter(Boolean).join(' \u00b7 '),
    scrollY: pageScrollY(),
  };
  importsPageState.status = 'pending';
  importsPageState.paperType = row.item.paper_type || '';
  importsPageState.expectedDate = '';
  importsPageState.bookedDate = '';
  openReportsGroup('imports-group');
  renderImportsPage();
  loadImports().then(() => { renderImportsTable(); flashImportRows(ids); });
  pageScrollTo(0);
}
function irOpenImports(i) {
  const row = (invReportState._rows || [])[i];
  const ids = (row && row.importIds) || [];
  if (!ids.length || !hasPerm('imports_tab_access', 'view')) return;
  impReturn = {
    filters: { ...importsPageState },
    ids: ids.slice(),
    label: [row.paperType, row.size, row.gsm ? row.gsm + ' gsm' : '', row.isOffcut ? 'offcut' : '', row.brand]
      .filter(Boolean).join(' \u00b7 '),
    scrollY: pageScrollY(),
  };
  // Narrow the page to where those rows live: the actionable statuses and
  // that paper type, date filters off. impClearReturn puts it all back.
  // (Stock Summary's own jumps live further below: ssJumpMovement / ssJumpBalance.)
  importsPageState.status = 'pending';
  importsPageState.paperType = row.paperType || '';
  importsPageState.expectedDate = '';
  importsPageState.bookedDate = '';
  openReportsGroup('imports-group');
  renderImportsPage();
  loadImports().then(() => { renderImportsTable(); flashImportRows(ids); });
  pageScrollTo(0);
}

function setInvFilter(v)      { invFilterText  = v; renderInventory(); }
function setInvTypeFilter(v)   { invFilterType   = v; renderInventory(); }
function setInvSizeFilter(v)   { invFilterSize   = v; renderInventory(); }
function setInvGsmFilter(v)    { invFilterGsm    = v; renderInventory(); }
function setInvStockFilter(v)  { invFilterStock  = v; renderInventory(); }
function setInvOffcutFilter(v) { invFilterOffcut = v; renderInventory(); }
// The Offcut only toggle follows the filter (a jump from a report can set it too).
function syncInvOffcutToggle() {
  const on = invFilterOffcut === 'offcut';
  const box = document.getElementById('inv-offcut-only');
  if (box) box.checked = on;
  const t = document.getElementById('inv-offcut-toggle');
  if (t) t.classList.toggle('is-on', on);
  const pOn = invFilterOffcut === 'patti';
  const pb = document.getElementById('inv-patti-only');
  if (pb) pb.checked = pOn;
  const pt = document.getElementById('inv-patti-toggle');
  if (pt) pt.classList.toggle('is-on', pOn);
}

