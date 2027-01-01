// ── Reports tab navigation ───────────────────────────────────
// ── Reports navigation ───────────────────────────────────────
// Reports has a 3-card landing (Dashboard / Reports / Imports). Each card
// opens a grouped view: Dashboard group hosts Dashboard + Stock In + Stock
// Out in its own sidebar; Analysis group hosts Stock Summary (room for
// more later). Imports skips the group concept and opens its modal
// directly from the card.

// Show one of the grouped views, hide the landing and other groups.
// Pass the wrapper id (e.g. 'stocks-group', 'jobs-group', 'trash-group').
// `pane` overrides the group's default landing pane — used when coming BACK
// to a specific report (see invReturnToReport), so the return trip doesn't
// detour through Stock In and refetch it on the way.
function openReportsGroup(groupId, pane) {
  // A jump's import-page filters must not outlive the visit.
  if (groupId !== 'imports-group') impClearReturn();
  if (groupId !== 'stocks-group') ssClearReturn();
  const landing = document.getElementById('reports-landing');
  if (landing) landing.style.display = 'none';
  document.querySelectorAll('#reports-mode .reports-group').forEach(g => {
    g.style.display = g.id === groupId ? 'block' : 'none';
  });
  placeAppDate();
  // Default each group to its first pane on entry so the user sees data
  // immediately rather than an empty sidebar+blank area.
  if (pane)                         setReportsTab(pane);
  else if (groupId === 'stocks-group')   setReportsTab(firstVisibleReportPane(groupId, 'stock-in'));
  else if (groupId === 'jobs-group')     setReportsTab(firstVisibleReportPane(groupId, 'jobs-report'));
  else if (groupId === 'trash-group')    setReportsTab(firstVisibleReportPane(groupId, 'trash-jobs'));
  requestAnimationFrame(syncReportsFlowIndicators);
}

// Return to the 3-card landing — hides every group.
function exitReportsGroup() {
  impClearReturn();
  ssClearReturn();
  srResetColFilters();
  const landing = document.getElementById('reports-landing');
  if (landing) landing.style.display = 'block';
  document.querySelectorAll('#reports-mode .reports-group').forEach(g => {
    g.style.display = 'none';
  });
  placeAppDate();
}

// Switch which pane is visible inside whichever report group is open.
// Updates the .active state and shows the matching #rt-* container.
// All report views render inline now (no modals), so every tab name maps
// to a #rt-<name> div and an open<Name>() builder.
function setReportsTab(name) {
  // A Stock Summary jump's filters must not outlive the visit to its target pane.
  if (ssReturn && name !== ssReturn.pane) ssClearReturn();
  if (plReturn && name !== 'sale-report') plClearReturn();
  // A pane whose sidebar entry is hidden (Access Register) can't be opened by name either.
  const _item = document.querySelector('.rsb-item[data-rt="' + name + '"]');
  if (_item && getComputedStyle(_item).display === 'none') return;
  document.querySelectorAll('.rsb-item').forEach(b => b.classList.toggle('active', b.dataset.rt === name));
  requestAnimationFrame(syncReportsFlowIndicators);
  const inlinePanes = ['cost-report', 'line-clearance', 'sale-report', 'party-ledger', 'aging-report', 'chart-accounts', 'stock-in', 'stock-out', 'stock-ret', 'manual-consumption', 'offcut-consumption', 'summary', 'inventory-report', 'mil-products', 'jobs-report', 'pm-checked', 'prod-report', 'job-numbers', 'dispatch-register', 'gate-pass', 'trash-jobs', 'trash-imports', 'trash-transactions', 'trash-papers', 'trash-patti', 'dp-printing', 'dp-die', 'dp-coatings', 'dp-breaking', 'dp-pasting', 'dp-sorting'];
  inlinePanes.forEach(p => {
    const el = document.getElementById('rt-' + p);
    if (el) el.style.display = p === name ? 'block' : 'none';
  });
  if (name === 'cost-report')     openCostReport();
  if (name === 'line-clearance')  openLineClearanceReport();
  if (name === 'sale-report')     openSaleReport();
  if (name === 'party-ledger')    openPartyLedger();
  if (name === 'aging-report')    openAgingReport();
  if (name === 'chart-accounts')  openChartAccounts();
  if (name === 'stock-in')        openStockMovementPane('in');
  if (name === 'stock-out')       openStockMovementPane('out');
  if (name === 'manual-consumption') openManualConsumptionPane();
  if (name === 'offcut-consumption') openOffcutConsumptionPane();
  if (name === 'stock-ret')       openStockMovementPane('ret');
  if (name === 'summary')         openStockSummary();
  if (name === 'inventory-report') openInventoryReport();
  if (name === 'jobs-report')     openJobsReport();
  if (name === 'mil-products')    openMilProductsReport();
  if (name === 'prod-report')     openProductionReport();
  if (name === 'pm-checked')      renderPmCheckedReport();
  if (name === 'job-numbers')     openJobNumbers();
  if (name === 'dispatch-register') openDispatchRegister();
  if (name === 'gate-pass' && typeof openGatePassRegister === 'function') openGatePassRegister();
  if (name === 'trash-jobs')         loadTrashAndRender('jobs');
  if (name === 'trash-imports')      loadTrashAndRender('imports');
  if (name === 'trash-transactions') loadTrashAndRender('transactions');
  if (name === 'trash-papers')       loadTrashAndRender('papers');
  if (name === 'trash-patti')        loadTrashAndRender('patti');
  if (name === 'dp-printing')     loadDailyProductionPrinting();
  if (name === 'dp-die')          loadDailyProductionDie();
  if (name === 'dp-coatings')     loadDailyProductionCoatings();
  if (name === 'dp-breaking')     loadDailyProductionBreaking();
  if (name === 'dp-pasting')      loadDailyProductionPasting();
  if (name === 'dp-sorting')      loadDailyProductionSorting();
}

// ── Cost Report (owner, 2026-10-31) ──────────────────────────
// The Hamza Guide's Sales table and Cost Settings, same columns, filters and
// formulas, on the Tracker's own jobs and deliveries. Cost = Board + Coating.
//   Board   = kg per packet (size x GSM) x job card packets x Rs/kg (the job's
//             own typed rate, else the paper's Cost Settings row)
//   Coating = Rs/sheet from Cost Settings x the job card's Sheets Qty
//   Revenue = each shipment's cartons x rate x (1 + tax)
function _crPeriodRange(period, customFrom, customTo) {
  if (!period) return { from: null, to: null };
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const iso = (dt) => {
    const yy = dt.getFullYear(); const mm = String(dt.getMonth() + 1).padStart(2, '0'); const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  };
  if (period === 'today')      return { from: iso(new Date(y, m, d)),     to: iso(new Date(y, m, d + 1)) };
  if (period === 'week') {
    const day = now.getDay(); // 0 = Sunday
    const start = new Date(y, m, d - day);
    return { from: iso(start), to: iso(new Date(y, m, d - day + 7)) };
  }
  if (period === 'month')      return { from: iso(new Date(y, m, 1)),     to: iso(new Date(y, m + 1, 1)) };
  if (period === 'last-month') return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 1)) };
  if (period === 'year')       return { from: iso(new Date(y, 0, 1)),     to: iso(new Date(y + 1, 0, 1)) };
  if (period === 'last-year')  return { from: iso(new Date(y - 1, 0, 1)), to: iso(new Date(y, 0, 1)) };
  if (period === 'custom')     return {
    from: (customFrom || '').slice(0, 10) || null,
    // Custom picker is inclusive on both ends, so push `to` forward one
    // day so date === to still counts.
    to:   customTo   ? iso(new Date(customTo + 'T00:00:00').valueOf() + 86400000) : null,
  };
  return { from: null, to: null };
}
function _crStageDate(stageTime) {
  if (!stageTime) return '';
  const value = String(stageTime).trim();
  let match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s|,|$)/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function _crJobDate(j) {
  const deliveredStage = j && j.stages && j.stages[STAGES.length - 1];
  const deliveredDate = _crStageDate(deliveredStage && deliveredStage.time);
  if (deliveredDate) return deliveredDate;
  if (j.dateissued) return String(j.dateissued).slice(0, 10);
  if (j.created_at) return String(j.created_at).slice(0, 10);
  return '';
}
function _crJobType(j) {
  const s = (j && j.name || '').toLowerCase();
  if (!s) return '';
  if (/\bsyrup\b|\bsusp(?:ension)?\b/.test(s))              return 'syrup';
  if (/\bleaflet\b|\binsert\b/.test(s))                     return 'leaflet';
  if (/\blabels?\b|\bstickers?\b/.test(s))                  return 'label';
  if (/\bcapsules?\b|\bcaps?\b/.test(s))                    return 'capsule';
  if (/\btablets?\b|\btabs?\b/.test(s))                     return 'tablet';
  return '';
}
function _crParsePaperString(s) {
  s = String(s || '').trim();
  if (!s) return { paperType: '', l: null, w: null, gsm: null };
  const parts = s.split(/[·|\/]/).map(x => x.trim()).filter(Boolean);
  let paperType = '', l = null, w = null, gsm = null;
  for (const part of parts) {
    // "20x30" / "20 × 30" / "20 x 30" sheet-size token
    const sizeM = part.match(/^\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i);
    if (sizeM && l == null) { l = parseFloat(sizeM[1]); w = parseFloat(sizeM[2]); continue; }
    // "210gsm" / "210 gsm" / bare "210" GSM token
    const gsmM = part.match(/(\d+(?:\.\d+)?)\s*gsm/i);
    if (gsmM && gsm == null) { gsm = parseFloat(gsmM[1]); continue; }
    const bareNum = part.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
    if (bareNum && gsm == null && l != null) { gsm = parseFloat(bareNum[1]); continue; }
    // First alphabetic non-GSM segment wins as paper-type name.
    if (!paperType && /[a-z]/i.test(part) && !/gsm/i.test(part) && !/^\d/.test(part)) {
      paperType = part;
    }
  }
  return { paperType, l, w, gsm };
}
function _crParsePaper(job) {
  const jobLike = (typeof job === 'object' && job !== null) ? job : { paper: job };
  let { paperType, l, w, gsm } = _crParsePaperString(jobLike.paper);
  // Free-text top-level fields that some tracker jobs use in place of
  // (or in addition to) the composed paper string.
  if ((l == null || w == null) && jobLike.size) {
    const sz = _crParsePaperString(jobLike.size);
    if (l == null) l = sz.l;
    if (w == null) w = sz.w;
    if (!paperType && sz.paperType) paperType = sz.paperType;
    if (gsm == null && sz.gsm != null) gsm = sz.gsm;
  }
  if (gsm == null && jobLike.gsm) {
    const n = parseFloat(String(jobLike.gsm).replace(/[^0-9.\-]/g, ''));
    if (Number.isFinite(n)) gsm = n;
  }
  // Inventory-item fallback — pulls paper_type / size / gsm from the
  // linked mirror row (loaded into inventoryAll alongside jobs).
  const invId = jobLike.inventory_item_id;
  if (invId && inventoryAll) {
    const it = inventoryAll.find(i => Number(i.id) === Number(invId));
    if (it) {
      if (!paperType && it.paper_type) paperType = it.paper_type;
      if ((l == null || w == null) && it.size) {
        const sz = _crParsePaperString(it.size);
        if (l == null) l = sz.l;
        if (w == null) w = sz.w;
      }
      if (gsm == null && it.gsm != null) {
        const n = parseFloat(String(it.gsm).replace(/[^0-9.\-]/g, ''));
        if (Number.isFinite(n)) gsm = n;
      }
    }
  }
  return { paperType, l, w, gsm };
}
function _crPacketsConsumed(j) {
  const raw = j && j.particulars && j.particulars.quantity_of_packets;
  const n = parseFloat(String(raw == null ? '' : raw).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function _crIsReamPaper(paperType) {
  const s = String(paperType || '').trim().toLowerCase();
  if (!s) return false;
  // First check the exact PAPER_TYPES_REAM set case-insensitively
  for (const t of (typeof PAPER_TYPES_REAM !== 'undefined' ? PAPER_TYPES_REAM : [])) {
    if (String(t).toLowerCase() === s) return true;
  }
  // Fallback: keyword sniff — "art paper", "off-white", "offset" all
  // read as paper. Anything with "card" or "board" is a packet type.
  if (/\b(art\s*paper|off[-\s]?white|offset)\b/.test(s)) return true;
  return false;
}
function _crEffRate(entry) {
  if (!entry) return 0;
  const r = Number(entry.rate) || 0;
  const p = Number(entry.per_qty) || 1;
  return p > 0 ? r / p : 0;
}
// Board rate per kg goes by paper type + brand (owner, 2026-11-05): bleach board of every
// size and GSM costs the same per kg; Ningbo and Indo differ.
// Board net Rs/kg (owner, 2026-11-05): the per-kg rate plus its GST %.
function _crNetRate(entry) { return _crEffRate(entry) * (1 + ((entry && Number(entry.gst_pct)) || 0) / 100); }
function _crPaperKey(paperType, brand) {
  const norm = v => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `paper:${norm(paperType)}|${norm(brand)}`;
}
// A job's board cost per packet (ream) from Cost Settings: the brands its main paper was
// issued from, weighted by sheets (brands with no rate left out). A brand priced per kg
// counts its net rate x the packet's kg; one priced per packet (owner, 2026-11-05) its net
// rate as it is. Not issued yet: its paper item's brand.
function _crBoardPerPack(entry, kgPerPack) {
  const net = _crNetRate(entry);
  return entry && entry.unit === 'rs_per_packet' ? net : net * (kgPerPack || 0);
}
// ── Batch rates (owner, 2026-11-10) ──
// A batch is one Stock In of one paper item (1st, 2nd, 3rd... per size and GSM). Each can have
// its own rate; one without follows the batch before it (by date) of the same paper type +
// brand, and the paper type + brand's own rate is the 1st batch and all older stock - every
// issue from before batches were kept counts as the 1st batch.
let _costBatchList = [];             // [{ item_id, n, at, po_no, invoice_no, challan_no, received, batch_label }]
let _costAllocs = new Map();         // stock-out tx id -> [{ n, sheets }]
const crGroupBatchKey = (groupKey, n) => `${groupKey}|b${Number(n)}`;   // a batch's own rate in Cost Settings
let _costBatchOut = new Map();       // 'item|n' -> sheets taken out of that batch
const _csOpenGroups = new Set();     // Cost Settings: paper type + brand rows opened to show their batches
const crBatchKey = (itemId, n) => Number(itemId) + '|' + Number(n);
function crItemById(id) { return id && inventoryAll ? inventoryAll.find(i => Number(i.id) === Number(id)) || null : null; }
function crBuildBatchEff() { /* batch rates are plain Cost Settings rows now - nothing to work out */ }
// The rate a batch is costed at: its own (paper type + brand, batch n), else the paper type + brand rate.
function crBatchEntry(itemId, n) {
  const it = crItemById(itemId);
  if (!it || !_costRates) return null;
  const g = _crPaperKey(it.paper_type, it.brand);
  if (it.is_offcut) return _costRates.get(g) || null;   // offcuts have no batches: the paper rate
  return _costRates.get(crGroupBatchKey(g, n)) || _costRates.get(g) || null;
}
function crBatchOwn(itemId, n) { const it = crItemById(itemId); return !!(it && _costRates && _costRates.get(crGroupBatchKey(_crPaperKey(it.paper_type, it.brand), n))); }
function crBatchInfo(itemId, n) { return _costBatchList.find(b => Number(b.item_id) === Number(itemId) && Number(b.n) === Number(n)) || null; }
function crBatchName(itemId, n) {
  if (invIsOffcutItem(itemId)) return 'offcut';
  const b = crBatchInfo(itemId, n);
  return `${ordinalNum(n)} batch${b ? ' (' + (b.batch_label || invBatchNo(n, b.at || BATCH_ERA_START)) + ')' : ''}`;
}
function ordinalNum(n) { const v = n % 100, sx = ['th', 'st', 'nd', 'rd']; return n + (sx[(v - 20) % 10] || sx[v] || sx[0]); }
// kg per packet / ream of one paper item.
function crItemKgPerPack(it) {
  if (!it) return 0;
  const d = _crParsePaperString(it.size || '');
  const g = parseFloat(String(it.gsm == null ? '' : it.gsm).replace(/[^0-9.\-]/g, ''));
  return (d.l && d.w && g > 0) ? (d.l * d.w * g) / (_crIsReamPaper(it.paper_type) ? 3100 : 15500) : 0;
}
// A job's board, paper by paper (main, 2nd, 3rd) and batch by batch: each paper's packets (the
// job card's) shared over the batches its issues came from, by sheets, each at its batch's rate.
// Issued without a batch record: the 1st batch. Nothing issued yet: the job card's paper item.
function crJobBoardParts(j, main) {
  const p = j.particulars || {};
  const papers = [{ src: 'primary', label: 'Main', packets: main.packets, itemId: j.inventory_item_id, kgPerPack: main.kgPerPack, paperType: main.paperType }];
  for (const [key, src, label] of [['secondary_paper', 'secondary', '2nd'], ['third_paper', 'third', '3rd']]) {
    const x = p[key];
    if (!x || typeof x !== 'object') continue;
    const it = crItemById(x.inventory_item_id);
    papers.push({ src, label, packets: parseFloat(x.packets) || 0, itemId: x.inventory_item_id, kgPerPack: crItemKgPerPack(it), paperType: it ? it.paper_type : '' });
  }
  const issued = Array.isArray(j.issued_items) ? j.issued_items : [];
  const parts = [];
  for (const pp of papers) {
    if (!(pp.packets > 0)) continue;
    const split = new Map();
    const add = (itemId, n, sh) => { const k = crBatchKey(itemId, n); split.set(k, (split.get(k) || 0) + sh); };
    for (const x of issued) {
      if (!x) continue;
      const src = x.source === 'secondary' || x.source === 'third' ? x.source : 'primary';
      if (src !== pp.src) continue;
      const sh = parseFloat(x.sheets) || 0;
      if (!(sh > 0)) continue;
      const alloc = x.tx_id ? _costAllocs.get(Number(x.tx_id)) : null;
      const allocSum = Array.isArray(alloc) ? alloc.reduce((a, b) => a + (+b.sheets || 0), 0) : 0;
      if (allocSum > 0 && !invIsOffcutItem(x.item_id)) for (const b of alloc) add(x.item_id, +b.n || 1, sh * (+b.sheets || 0) / allocSum);
      else add(x.item_id, 1, sh);   // no batch record, or an offcut (offcuts have no batches)
    }
    const total = [...split.values()].reduce((a, v) => a + v, 0);
    if (!(total > 0)) { split.clear(); add(pp.itemId || 0, 1, 1); }
    const tot = [...split.values()].reduce((a, v) => a + v, 0);
    for (const [k, sh] of split) {
      const [itemId, n] = k.split('|').map(Number);
      const it = crItemById(itemId);
      const kgPerPack = crItemKgPerPack(it) || pp.kgPerPack || 0;
      const entry = it ? crBatchEntry(itemId, n) : (_costRates ? _costRates.get(_crPaperKey(pp.paperType, '')) || null : null);
      const packets = pp.packets * sh / tot;
      const perPack = _crBoardPerPack(entry, kgPerPack);
      parts.push({ paper: pp.label, itemId, n, item: it, packets, kgPerPack, kg: packets * kgPerPack,
        net: _crNetRate(entry), unit: entry && entry.unit === 'rs_per_packet' ? 'packet' : 'kg', perPack, cost: packets * perPack,
        own: crBatchOwn(itemId, n), noRate: !(perPack > 0) });
    }
  }
  return parts;
}
// One line of the breakdown: "2nd · 2nd batch (02-2026): 20 pkts × Rs 295/kg = 4,560".
function crPartText(x, plain) {
  const pk = Math.round(x.packets * 100) / 100;
  const rate = x.net ? `Rs ${(Math.round(x.net * 100) / 100).toLocaleString('en-IN')}/${x.unit}` : 'no rate';
  return `${x.paper} · ${x.itemId ? crBatchName(x.itemId, x.n) : '1st batch'}: ${pk.toLocaleString('en-IN')} pkts × ${rate} = ${Math.round(x.cost).toLocaleString('en-IN')}`;
}
function _crCoatingKey(name) {
  return `coating:${String(name || '').trim().toLowerCase()}`;
}
function _crUniquePaperTuples(inventory) {
  const seen = new Map();
  for (const it of inventory) {
    if (!it || !it.paper_type) continue;
    const key = _crPaperKey(it.paper_type, it.brand);
    if (seen.has(key)) continue;
    seen.set(key, { paper_type: String(it.paper_type).trim(), brand: String(it.brand || '').trim() });
  }
  return [...seen.values()].sort((a, b) =>
    a.paper_type.localeCompare(b.paper_type, undefined, { sensitivity: 'base' }) || a.brand.localeCompare(b.brand, undefined, { sensitivity: 'base' }));
}
const costReportState = { company: '', type: '', period: 'today', from: '', to: '', q: '', po: '', ch: '' };
let _costRates = null;        // Map: key -> { key, category, label, rate, per_qty, unit }
let _costBoardRates = null;   // Map: job id -> this job's own Rs/kg
let _costLastRows = null, _costLastTotals = null;
