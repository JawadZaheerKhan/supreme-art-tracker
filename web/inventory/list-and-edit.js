// ── Inventory rendering ──────────────────────────────────────
function invStockState(item) {
  const bal = item.current_balance || 0;
  return bal <= 0 ? 'out' : 'ok';
}
function getInventoryFiltered() {
  const filtered = inventory.filter(it => {
    const t = invFilterText.toLowerCase();
    if (t) {
      if (!searchMatch(`${it.paper_type} ${it.size||''} ${it.gsm||''} ${it.brand||''}`, t)) return false;
    }
    if (invFilterType && it.paper_type !== invFilterType) return false;
    if (invFilterSize && (it.size||'') !== invFilterSize) return false;
    if (invFilterGsm  && (it.gsm||'')  !== invFilterGsm)  return false;
    // Offcut accepted from the Offcut queue tags its plain paper OFFCUT (offcut_tagged) till a Delivery comes in -
    // it counts as offcut here too (owner, 2026-12-11).
    const isOffInv = !!((it.is_offcut && !isPattiItem(it)) || it.offcut_tagged);
    if (invFilterOffcut === 'fresh'  && (isOffInv || isPattiItem(it)))  return false;
    if (invFilterOffcut === 'offcut' && !isOffInv) return false;
    if (invFilterOffcut === 'patti'  && !isPattiItem(it)) return false;
    const state = invStockState(it);
    if (invFilterStock === 'out' && state !== 'out') return false;
    return true;
  });
  // Sort: paper type → gsm (numeric) → size (numeric) → fresh-before-offcut → brand.
  // Matches the Inventory Report ordering so the inventory page reads in the
  // same way users scan the report (all 208 gsm cluster, then 230, etc.).
  filtered.sort((a, b) => {
    if (a.paper_type !== b.paper_type) return a.paper_type.localeCompare(b.paper_type);
    const ag = parseFloat(a.gsm) || 0, bg = parseFloat(b.gsm) || 0;
    if (ag !== bg) return ag - bg;
    const ad = parseSizeInches(a.size) || { w: 0, h: 0 };
    const bd = parseSizeInches(b.size) || { w: 0, h: 0 };
    if (ad.w !== bd.w) return ad.w - bd.w;
    if (ad.h !== bd.h) return ad.h - bd.h;
    if (!!a.is_offcut !== !!b.is_offcut) return a.is_offcut ? 1 : -1;
    return String(a.brand||'').localeCompare(String(b.brand||''));
  });
  return filtered;
}
// Distinct, sorted values for the size and GSM filter dropdowns.
// Set of {field}::{value} pairs hidden from dropdowns. Refreshed by
// loadDropdownHidden() at startup + after a hide/unhide. Used by
// invDistinct() to filter brand/supplier suggestions without touching
// the underlying inventory items.
let dropdownHidden = new Set();
async function loadDropdownHidden() {
  try {
    const rows = await api('GET', '/api/inventory/dropdown-hidden');
    dropdownHidden = new Set(rows.map(r => `${r.field}::${r.value}`));
  } catch { /* non-fatal — just means hidden list empty client-side */ }
}
// Paper types for a picker: the standard list, then every other type in the
// inventory (off-white, flying paper, local paper, sticker...). Stock Out
// could not pick off-white while its list was the fixed PAPERS one (owner,
// 2026-10-23).
function paperTypeList() {
  const used = invDistinct('paper_type').map(t => String(t).toLowerCase().trim());
  return [...PAPERS, ...[...new Set(used)].filter(t => !PAPERS.includes(t)).sort((a, b) => a.localeCompare(b))];
}
function invDistinct(field) {
  const filterable = field === 'brand' || field === 'supplier';
  return [...new Set(inventory.map(i => i[field]).filter(Boolean))]
    .filter(v => !filterable || !dropdownHidden.has(`${field}::${v}`))
    .sort((a,b)=>{
      const an = parseInt(a, 10), bn = parseInt(b, 10);
      if (!isNaN(an) && !isNaN(bn) && an !== bn) return an - bn;
      return String(a).localeCompare(String(b));
    });
}
// Daily activity stats. Populated by loadDailyStats() on inventory entry
// and after refresh. Numbers are inert until the first load completes; the
// stat tiles show "—" during that brief window.
let dailyStats = { packets: 0, cards: 0, reams: 0, cartons: 0, loaded: false };

function renderInventoryStats() {
  const s = {
    total: inventory.length,
    out:   inventory.filter(i => invStockState(i) === 'out').length,
  };
  // Daily packets/reams used — total stock consumed today by jobs (reason=
  // 'job-consumed'), split between packets (cards) and reams (papers) in
  // the breakdown line so the unit ambiguity is obvious to the reader.
  const fmtN = n => Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
  const dailyCell = (val) => !dailyStats.loaded
    ? `<div class="stat-value">—</div>`
    : `<div class="stat-value">${fmtN(val)}</div>`;
  document.getElementById('inv-stats-row').innerHTML = `
    <div class="stat"><div class="stat-label">Daily Packets</div>${dailyCell(dailyStats.cards)}</div>
    <div class="stat"><div class="stat-label">Daily Reams</div>${dailyCell(dailyStats.reams)}</div>
    <div class="stat"><div class="stat-label">Out of Stock</div><div class="stat-value ${s.out>0?'warn':''}">${s.out}</div></div>
  `;
}

// Fetch today's stock-out transactions + scan jobs for today's CTP→Printing
// transitions. Cheap enough to run on each Inventory-tab entry and refresh.
async function loadDailyStats() {
  const today = localDateISO();
  // 1) Packets/Reams used: sum |change|/packetSize across job-consumed today.
  let cards = 0, reams = 0;
  try {
    const txs = await api('GET', `/api/inventory/transactions?from=${today}&to=${today}&direction=out`);
    for (const t of txs) {
      if (t.reason !== 'job-consumed' && t.reason !== 'job-card' && t.reason !== 'manual-job-card') continue;
      const pt = t.paper_type || '';
      const ps = packetSize(pt);
      const units = Math.abs(t.change) / ps;
      if (isReamPaper(pt)) reams += units; else cards += units;
    }
  } catch (e) { /* leave at zero on error — header still renders */ }
  dailyStats.cards   = cards;
  dailyStats.reams   = reams;
  dailyStats.packets = cards + reams;
  // 2) Cartons "started printing today" — jobs whose stages[1].time has today's
  // date. stages[1] is the Printing stage (index 1 in STAGES). We compare
  // just the date part. Old stage timestamps were stored as en-PK locale
  // strings like "22/5/2026, 17:30:00 PM" (with comma + variable digits),
  // newer ones use fmtDMYT ("22/05/2026 17:30" with space). Handle both
  // by extracting the leading "d/m/yyyy" pattern as the comparison key.
  const dateKey = s => {
    const str = String(s || '');
    const m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!m) return '';
    return `${m[1].padStart(2,'0')}/${m[2].padStart(2,'0')}/${m[3]}`;
  };
  const todayDay = dateKey(fmtDMYT(new Date()));
  let cartons = 0;
  for (const j of jobs) {
    const t = j.stages && j.stages[1] && j.stages[1].time;
    if (!t) continue;
    if (dateKey(t) === todayDay) cartons += parseFloat(j.cartonqty) || 0;
  }
  dailyStats.cartons = cartons;
  dailyStats.loaded  = true;
  // Both dashboards consume dailyStats — refresh whichever is currently
  // visible. Inventory shows packets/reams/out-of-stock; Jobs shows the
  // Daily Unit Carton Qty card.
  renderInventoryStats();
  renderStats();
}
function renderInventoryFilters() {
  const types = invDistinct('paper_type');
  const sizes = invDistinct('size');
  const gsms  = invDistinct('gsm');
  document.getElementById('inv-type-filter').innerHTML = `<option value="">All paper types</option>` + types.map(t => `<option value="${esc(t)}" ${invFilterType===t?'selected':''}>${esc(t)}</option>`).join('');
  document.getElementById('inv-size-filter').innerHTML = `<option value="">All sizes</option>` + sizes.map(s => `<option value="${esc(s)}" ${invFilterSize===s?'selected':''}>${esc(s)}</option>`).join('');
  document.getElementById('inv-gsm-filter').innerHTML  = `<option value="">All GSM</option>` + gsms.map(g => `<option value="${esc(g)}" ${invFilterGsm===g?'selected':''}>${esc(g)} gsm</option>`).join('');
}
// The rarely used buttons of a paper or a brand of it: Batches, Edit and, last, Delete (public/row-menu.js).
function invMoreMenuHtml(it, what) {
  const batches = seeBtn('inv_btn_batches') && !it.is_offcut, del = seeBtn('inv_btn_delete');
  return `<details class="row-menu${batches || del ? '' : ' ceo-hide'}">
          <summary class="btn btn-sm" title="More" aria-label="More actions">&#8943;</summary>
          <div class="row-menu-list">
            ${batches ? `<button data-acc="inv_btn_batches" data-acc-need="view" onclick="openInvBatches(${it.id})" title="Batches of this ${what} and their stickers">Batches</button>` : ''}
            <button class="ceo-hide" onclick="openInvEdit(${it.id})">Edit</button>
            ${del ? `<button class="is-danger" onclick="deleteInvItem(${it.id})" title="Admin only: removes this item and its full stock history">Delete</button>` : ''}
          </div>
        </details>`;
}
// Single-row card body for one inventory item. Pulled out as a helper so
// the grouped multi-brand card (renderInvBrandRow) can reuse the same
// pill / spec / brand-line logic for each brand row inside the group.
function renderInvCardHtml(it) {
    const state = invStockState(it);
    // Stock state on this branch only has 'out' or 'ok' (reorder-threshold
    // was removed). Combine the Out-of-Stock badge with the Offcut badge
    // from the cut-sheets work — both can appear together.
    const stockBadge  = state === 'out' ? '<span class="inv-badge out">Out of Stock</span>' : '';
    // ...or offcut accepted into a normal paper from the Offcut queue, until a Delivery comes in (owner, 2026-12-11).
    const offcutBadge = isPattiItem(it) ? '<span class="inv-badge patti">Patti</span>' : it.is_offcut    ? '<span class="inv-badge offcut">Offcut</span>'    : it.offcut_paper ? '<span class="inv-badge offcut" title="Offcut paper - an item of its own, kept apart from the fresh paper of this size">Offcut</span>' : it.offcut_tagged ? '<span class="inv-badge offcut" title="Offcut from the Offcut queue is in this paper - the tag goes once a Delivery comes in">Offcut</span>' : '';
    const badge = offcutBadge + stockBadge;
    // Size + GSM live in a chip inline with the paper-type heading so they
    // get prominence as a primary identifier. The sub line below now only
    // carries the offcut origin (for offcut items) and the in/out pills.
    const specStr = [it.size, it.gsm ? it.gsm + ' gsm' : ''].filter(Boolean).map(esc).join(' · ');
    const specChip = specStr ? `<span class="inv-spec-chip">${specStr}</span>` : '';
    const subParts = [];
    if (it.is_offcut && it.cut_from_size) subParts.push('originally cut from ' + esc(it.cut_from_size));
    const subLine = subParts.join(' · ');
    // Pretty-print the balance also in packets/reams so users get the unit
    // they actually order/sell in. Round to 2 decimals; drop trailing zeros.
    const sheets = it.current_balance || 0;
    const ps     = packetSize(it.paper_type);
    const unit   = packetUnitLabel(it.paper_type).toLowerCase();
    const pkts   = sheets / ps;
    const pktsStr = (Number.isInteger(pkts) ? pkts : +pkts.toFixed(2)).toLocaleString();
    // Brand + supplier appear on the same bold line so the user can see
    // "who's the brand" and "who delivered it" at a glance. Brand uses the
    // existing uppercase styling; supplier is shown in slightly lighter
    // text right after it (mixed case so it doesn't shout).
    const brandSupplierLine = (it.brand || it.supplier)
      ? `<div class="inv-brand">${it.brand ? esc(it.brand) : ''}${it.brand && it.supplier ? '<span style="text-transform:none;letter-spacing:0;color:var(--text2);font-weight:500;"> · '+esc(it.supplier)+'</span>' : (it.supplier ? '<span style="text-transform:none;letter-spacing:0;color:var(--text2);font-weight:500;">'+esc(it.supplier)+'</span>' : '')}</div>`
      : '';
    // Sub line only renders if there's content (offcut origin).
    const subInner = subLine;
    const subLineHtml = subInner.trim() ? `<div class="inv-sub">${subInner}</div>` : '';
    return `
    <div class="inv-card ${state}">
      <div class="inv-main">
        <div class="inv-name">${esc(it.paper_type)}${specChip}${badge}</div>
        ${brandSupplierLine}
        ${subLineHtml}
      </div>
      <div class="inv-balance">
        <div class="inv-balance-num">${pktsStr}</div>
        <div class="inv-balance-unit">${unit}</div>
        <div class="inv-balance-sub">${sheets.toLocaleString()} ${esc(it.unit||'sheets')}</div>
      </div>
      <div class="inv-actions">
        <button class="btn btn-sm ceo-hide bf-stockin" onclick="openInvAddStock(${it.id})">+ Stock</button>
        <button class="btn btn-sm ceo-hide bf-stockout" onclick="openInvRemoveStock(${it.id})">&minus; Stock</button>
        <button class="btn btn-sm" onclick="openInvHistory(${it.id})">History${hasRecentCorrection(it) ? correctionDot(0, 'Balance was corrected today — a manual edit or a Reverse.', it.id) : ''}</button>
        ${invMoreMenuHtml(it, 'paper')}
      </div>
    </div>`;
}

// One row inside a multi-brand group card. Compact: brand · supplier on the
// left, packets + sheets in the middle, per-brand action buttons on the
// right. Shares the +Stock / History / Edit / Delete handlers with the
// standalone card — they target this specific inventory item by id.
function renderInvBrandRow(it, offcutRow) {
  const sheets = it.current_balance || 0;
  const ps     = packetSize(it.paper_type);
  const unit   = packetUnitLabel(it.paper_type).toLowerCase();
  const pkts   = sheets / ps;
  const pktsStr = (Number.isInteger(pkts) ? pkts : +pkts.toFixed(2)).toLocaleString();
  const brandText = it.brand
    ? `<b style="text-transform:uppercase;letter-spacing:0.03em;">${esc(it.brand)}</b>`
    : '<span style="color:var(--text2);font-style:italic;">No brand</span>';
  const supplierText = it.supplier
    ? `<span style="color:var(--text2);font-weight:500;"> · ${esc(it.supplier)}</span>`
    : '';
  const offcutRowTag = offcutRow ? ' <span class="inv-badge offcut" style="margin-left:6px;" title="This brand is offcut paper - the others on this card are fresh">Offcut</span>' : '';
  return `
    <div class="inv-brand-row">
      <div class="ibr-brand">${brandText}${supplierText}${offcutRowTag}</div>
      <div class="ibr-bal">
        <div class="ibr-bal-num">${pktsStr}</div>
        <div class="ibr-bal-sub">${sheets.toLocaleString()} sheets</div>
      </div>
      <div class="ibr-actions">
        <button class="btn btn-sm ceo-hide bf-stockin" onclick="openInvAddStock(${it.id})">+ Stock</button>
        <button class="btn btn-sm ceo-hide bf-stockout" onclick="openInvRemoveStock(${it.id})">&minus; Stock</button>
        ${invMoreMenuHtml(it, 'brand')}
      </div>
    </div>`;
}

// Card that groups multiple brand variants of the same paper into one
// visual block. Header shows the paper / size / gsm + TOTAL balance
// across all brands; body lists each brand as a sub-row with its own
// quantity + action buttons.
function renderInvGroupCardHtml(items) {
  const rep = items[0];
  // Group state = worst stock state across brands (out wins). Visually the
  // group is "out" only if ALL brands are out.
  const allOut = items.every(it => invStockState(it) === 'out');
  const state  = allOut ? 'out' : 'ok';
  const stockBadge  = state === 'out' ? '<span class="inv-badge out">Out of Stock</span>' : '';
  // The card says Offcut only when every brand in it is offcut; a card with fresh brands too tags just the offcut
  // brand's own row (owner, 2026-12-14: 23x33 300gsm read Offcut for 5 brands when only 9 packets of one were).
  const allOffcut = items.every(isOffcutLike);
  const offcutBadge = isPattiItem(rep) ? '<span class="inv-badge patti">Patti</span>' : (rep.is_offcut || allOffcut) ? '<span class="inv-badge offcut" title="Offcut paper">Offcut</span>' : '';
  const badge = offcutBadge + stockBadge;
  const specStr = [rep.size, rep.gsm ? rep.gsm + ' gsm' : ''].filter(Boolean).map(esc).join(' · ');
  const specChip = specStr ? `<span class="inv-spec-chip">${specStr}</span>` : '';
  const totalSheets = items.reduce((a, it) => a + (it.current_balance || 0), 0);
  const ps    = packetSize(rep.paper_type);
  const unit  = packetUnitLabel(rep.paper_type).toLowerCase();
  const pkts  = totalSheets / ps;
  const pktsStr = (Number.isInteger(pkts) ? pkts : +pkts.toFixed(2)).toLocaleString();
  const groupHasCorrection = items.some(hasRecentCorrection);
  // Sort brand rows by brand name so the order is stable run-to-run.
  const sortedItems = [...items].sort((a, b) => (a.brand || '').localeCompare(b.brand || ''));
  return `
    <div class="inv-card ${state} inv-card-grouped">
      <div class="inv-group-head">
        <div class="inv-name">${esc(rep.paper_type)}${specChip}${badge}<span class="inv-group-count">${items.length} brands</span></div>
        <div class="inv-group-total">
          <div class="inv-balance-num">${pktsStr}</div>
          <div class="inv-balance-unit">total ${unit}</div>
          <div class="inv-balance-sub">${totalSheets.toLocaleString()} sheets</div>
          <button class="btn btn-sm" style="margin-top:7px;" onclick="openInvHistory(${rep.id})">History${groupHasCorrection ? correctionDot(0, 'A balance in this paper group was corrected today — a manual edit or a Reverse.', rep.id) : ''}</button>
        </div>
      </div>
      <div class="inv-group-body">
        ${sortedItems.map(it => renderInvBrandRow(it, !allOffcut && !isPattiItem(it) && isOffcutLike(it))).join('')}
      </div>
    </div>`;
}

function renderInventoryList() {
  const filtered = getInventoryFiltered();
  const el = document.getElementById('inventory-list');
  if (!filtered.length) {
    el.innerHTML = `<div class="empty">${inventory.length===0?'No inventory items yet. Click <b>+ New Paper</b> to add the first one.':'No items match this filter.'}</div>`;
    return;
  }
  // Group filtered items by (paper_type, size, gsm, is_offcut). Items
  // sharing all four are brand variants of the same logical paper and get
  // rendered as a single grouped card. Singletons render as before.
  // The key is aggressively normalized so two items the user thinks are
  // identical actually collapse to the same group regardless of how they
  // were typed: lowercase, strip ALL whitespace (including non-breaking
  // spaces and the space in "29 x 25"), then strip a trailing "gsm". This
  // catches the cases that the simple trim+lowercase version missed:
  // "29X25" / "29x25" / "29 x 25" / "29x25 " (trailing space) / "29x25 "
  // (non-breaking space) all collapse to the same family. Same for GSM:
  // "250" / "250gsm" / "250 gsm" / " 250 " all become "250".
  const norm = (s) => String(s || '')
    .replace(/\s+/g, '')        // collapse all whitespace (incl. NBSP)
    .toLowerCase()
    .replace(/gsm$/, '');       // strip trailing 'gsm' if present
  const keyOf = (it) => [norm(it.paper_type), norm(it.size), norm(it.gsm), it.is_offcut ? 'offcut' : 'fresh'].join('||');
  const groupOrder = [];   // preserves filtered-list order on first encounter
  const groups     = new Map();
  for (const it of filtered) {
    const k = keyOf(it);
    if (!groups.has(k)) { groups.set(k, []); groupOrder.push(k); }
    groups.get(k).push(it);
  }
  el.innerHTML = groupOrder.map(k => {
    const items = groups.get(k);
    return items.length === 1 ? renderInvCardHtml(items[0]) : renderInvGroupCardHtml(items);
  }).join('');
}
function renderInventory() {
  renderInvReturnBar();
  syncInvOffcutToggle();
  renderInventoryStats();
  renderInventoryFilters();
  // Refresh the Pending Stock toggle button regardless of mode so the
  // count + active highlight track new pending jobs in real time.
  renderInvPendingToggle();
  if (invViewMode === 'pending') renderInvPendingList();
  else                           renderInventoryList();
}

// Pending Stock toggle in the inventory toolbar. Active state = solid
// green with the count baked in. Idle state = green outline so the button
// still reads as "this is the pending queue" without yelling at you.
function renderInvPendingToggle() {
  const btn = document.getElementById('inv-pending-toggle');
  if (!btn) return;
  const pendCount   = jobs.filter(invPendingForStore).length;
  const topupCount  = jobs.reduce((n, j) => n + packetTopupsPending(j).length, 0);
  const count = pendCount + topupCount;
  const label = document.getElementById('inv-pending-label');
  if (label) label.textContent = count ? `Pending Stock (${count})` : 'Pending Stock';
  btn.classList.toggle('is-on', invViewMode === 'pending');
  const search = document.getElementById('inv-search-input');
  if (search) search.placeholder = invViewMode === 'pending' ? 'Search any job (no., name, company) or paper - see its stage and issuance...' : 'Search paper type, brand...';
}

// Inventory search box while Pending Stock is open: job no. ("1039" /
// "E-1039"), name, company, code, PO or its paper.
function invPendingSearchHit(j) {
  const q = String(invFilterText || '').trim();
  if (!q) return true;
  const idQ = q.toLowerCase().replace(/^e[-\s]?/, '');
  if (/^\d+$/.test(idQ) && String(j.id).includes(idQ)) return true;
  const it = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  return searchMatch([j.name, j.client, j.jobcode, j.ref, it && it.paper_type, it && it.size, it && it.gsm, it && it.brand].filter(Boolean).join(' '), q);
}
// Job lookup in Pending Stock (owner, 2026-10-29): the search also finds jobs
// that are NOT waiting for stock - by job no., name, company, code or PO (not
// by paper, which would list every job on that board) - and says where each
// one is and what was issued, so the store manager sees why it isn't queued.
function invLookupJobs() {
  const q = String(invFilterText || '').trim();
  if (!q) return [];
  const idQ = q.toLowerCase().replace(/^e[-\s]?/, '');
  const numeric = /^\d+$/.test(idQ);
  const hit = j => (numeric && String(j.id).includes(idQ))
    || searchMatch([j.name, j.client, j.jobcode, j.ref].filter(Boolean).join(' '), q);
  return jobs.filter(j => !invPendingQueued(j) && !packetTopupsPending(j).length && hit(j))
    .sort((a, b) => (numeric ? (String(b.id) === idQ) - (String(a.id) === idQ) : 0) || b.id - a.id)
    .slice(0, 30);
}
// Where the job is, in words, for the lookup card.
function invJobWhere(j) {
  const si = j.stage_index || 0;
  if (isInDesign(j)) return { text: j.job_type === 'new_product' ? 'With Design - new product, to be verified' : 'With Design - artwork changes', color: '#0284c7' };
  if (isNewJob(j)) return { text: 'New Job - not sent to the store yet (still with the Production Manager)', color: '#7c3aed' };
  if (isCtpQueue(j)) return { text: 'At CTP - plates being made' + (issuedPrimarySheets(j) > 0 ? ' (paper already issued)' : ''), color: '#2563eb' };
  if (isDone(j)) return { text: 'Delivered', color: '#a16207' };
  if (isBlocked(j)) return { text: 'Blocked at ' + (STAGES[si] || 'its stage'), color: '#dc2626' };
  if (si === 6) return { text: 'Ready to Deliver', color: '#16a34a' };
  return { text: 'In production - at ' + (STAGES[si] || 'its stage'), color: '#1e40af' };
}
// One paper as a label: type · size · gsm.
function invPaperText(it) {
  return it ? `${it.is_offcut ? offcutWordOf(it) + ' · ' : ''}${it.paper_type}${it.size ? ' · ' + it.size : ''}${it.gsm ? ' · ' + it.gsm + 'gsm' : ''}` : '';
}
// Paper / packets edits of the searched jobs (owner, 2026-10-29), fetched in
// one call a moment after typing stops and kept for a minute.
const _paperTrail = new Map();   // job id -> { t, list }
let _paperTrailTimer = null;
function ensurePaperTrail(ids) {
  const now = Date.now();
  const want = [...new Set(ids)].filter(id => { const e = _paperTrail.get(id); return !e || now - e.t > 60000; }).slice(0, 50);
  if (!want.length) return;
  clearTimeout(_paperTrailTimer);
  _paperTrailTimer = setTimeout(async () => {
    try {
      const d = await api('GET', '/api/jobs/paper-trail?ids=' + want.join(','));
      const t = Date.now();
      for (const id of want) _paperTrail.set(id, { t, list: (d && d[id]) || [] });
      if (invViewMode === 'pending' && mode === 'inventory') renderInvPendingList();
    } catch (e) { /* the lookup still works without it */ }
  }, 350);
}
function invTrailHtml(j) {
  const e = _paperTrail.get(j.id);
  if (!e || !e.list.length) return '';
  const item = id => id ? inventoryAll.find(i => i.id === +id) : null;
  const paperTxt = id => { const it = item(id); return it ? invPaperText(it) : (id ? 'paper #' + id : 'none'); };
  const extraTxt = v => {
    if (!v || !v.item) return 'none';
    const it = item(v.item);
    return paperTxt(v.item) + (v.packets ? ' · ' + v.packets + ' ' + (it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets') : '');
  };
  const arrow = (b, a) => `${esc(b)} &rarr; <b>${esc(a)}</b>`;
  const lines = e.list.map(c => {
    const parts = c.items.map(x =>
      x.what === 'paper'   ? 'Paper: ' + arrow(paperTxt(x.before), paperTxt(x.after)) :
      x.what === 'size'    ? 'Size/GSM: ' + arrow(x.before || 'blank', x.after || 'blank') :
      x.what === 'packets' ? 'Packets: ' + arrow(x.before || 'blank', x.after || 'blank') :
      x.what === '2nd' || x.what === '3rd' ? x.what + ' paper: ' + arrow(extraTxt(x.before), extraTxt(x.after)) :
      x.what === 'reissue' ? 'Paper changed after it was issued - sent back to Pending Stock' :
      esc(x.text || ''));
    return `<div>${esc(fmtDMY(c.at))}${c.by ? ' &middot; ' + esc(c.by) : ''}: ${parts.join(' &nbsp;|&nbsp; ')}</div>`;
  });
  return `<div class="inv-sub" style="margin-top:5px;color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:4px 8px;"><b>Paper / packets edited:</b>${lines.join('')}</div>`;
}
function invLookupCardHtml(j) {
  const where = invJobWhere(j);
  const P = j.particulars || {};
  // What the job card asks for (the board required).
  const main = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const unitOf = it => it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
  const need = [];
  if (main) need.push(`${esc(invPaperText(main))}${packetsDisplay(j) ? ' &middot; <b>' + esc(packetsDisplay(j)) + ' ' + esc(unitOf(main)) + '</b>' : ''}`);
  [['secondary_paper', '2nd'], ['third_paper', '3rd']].forEach(([k, l]) => {
    const sec = P[k]; if (!sec || !sec.inventory_item_id) return;
    const it = inventoryAll.find(i => i.id === sec.inventory_item_id);
    if (it) need.push(`${l} paper: ${esc(invPaperText(it))}${sec.packets ? ' &middot; <b>' + esc(String(sec.packets)) + ' ' + esc(unitOf(it)) + '</b>' : ''}`);
  });
  // What has been issued against it, per paper + brand.
  const issued = new Map();
  for (const x of (Array.isArray(j.issued_items) ? j.issued_items : [])) {
    if (!x) continue;
    const it = inventoryAll.find(i => i.id === x.item_id);
    const key = (x.source || 'primary') + '|' + (it ? invPaperText(it) : (x.paper || 'Paper')) + '|' + (x.brand || '');
    const row = issued.get(key) || { source: x.source || 'primary', paper: it ? invPaperText(it) : (x.paper || 'Paper'), brand: x.brand || '', sheets: 0, it };
    row.sheets += parseFloat(x.sheets) || 0;
    issued.set(key, row);
  }
  const issuedList = [...issued.values()].filter(r => r.sheets > 0).map(r => {
    const ps = r.it ? packetSize(r.it.paper_type) : 0;
    const amt = ps ? `${fmtPkts(r.sheets / ps)} ${unitOf(r.it)} (${r.sheets.toLocaleString()} sheets)` : `${r.sheets.toLocaleString()} sheets`;
    const tag = r.source === 'secondary' ? '2nd paper: ' : r.source === 'third' ? '3rd paper: ' : '';
    return `${tag}${esc(r.paper)}${r.brand ? ' (' + esc(r.brand) + ')' : ''} &middot; <b>${amt}</b>`;
  });
  const issuedLine = issuedList.length
    ? `<span style="color:#166534;font-weight:700;">&#10003; Issued${j.issued_at ? ' ' + esc(fmtDMY(j.issued_at)) : ''}:</span> ${issuedList.join(' &nbsp;|&nbsp; ')}`
    : P.paper_waived
      ? '<span style="color:#a16207;font-weight:700;">Sent to production without paper (Admin) - nothing issued</span>'
      : (isNewJob(j) || isCtpQueue(j))
        ? '<span style="color:var(--text2);">Nothing issued yet</span>'
        : '<span style="color:#dc2626;font-weight:700;">No paper issued in the app</span>';
  return `
      <div class="inv-card inv-pending-row" style="border-left:3px solid ${where.color};">
        <div class="inv-main">
          <div class="inv-name">
            <b>#${j.id}</b> &middot; ${esc(j.name)}
            <span class="badge" style="background:#fff;color:${where.color};border:1px solid ${where.color};font-weight:700;margin-left:8px;">${esc(where.text)}</span>
          </div>
          <div class="inv-sub">${j.client ? esc(j.client) + ' &middot; ' : ''}Job card asks for: ${need.length ? need.join(' &nbsp;|&nbsp; ') : '<span style="font-style:italic;">no paper linked</span>'}</div>
          <div class="inv-sub" style="margin-top:3px;">${issuedLine}</div>
          ${invTrailHtml(j)}
        </div>
        <div class="inv-actions">
          <button class="btn btn-sm" onclick="openHistory(${j.id})">History</button>
          <button class="btn btn-sm" onclick="openEdit(${j.id})">Edit / View</button>
        </div>
      </div>`;
}
function toggleInvViewMode() {
  invViewMode = invViewMode === 'pending' ? 'items' : 'pending';
  renderInventory();
}

// Render the queue of pending-stock jobs as a list of compact rows
// inside the inventory tab. Each row shows the linked paper, how many
// packets the job needs, the live balance on that paper, and an
// Issue Stock button that runs the same issueStock() flow the job card
// used to have. Store-keeper-friendly: no jumping between tabs.
function renderInvPendingList() {
  const el = document.getElementById('inventory-list');
  if (!el) return;
  // Job number order, lowest first, and the Inventory search box finds a
  // job here (owner, 2026-10-13 - it used to be deadline order).
  const pendingJobs = jobs
    .filter(invPendingForStore)
    .filter(invPendingSearchHit)
    .sort((a, b) => a.id - b.id);
  // Extra-packets top-up requests: one row per pending request, grouped
  // after the fresh-issuance rows. Approve/Reject buttons let the store
  // keeper act without leaving this tab.
  const topupRows = [];
  jobs.forEach(j => {
    if (invPendingSearchHit(j)) packetTopupsPending(j).forEach(t => topupRows.push({ job: j, topup: t }));
  });
  topupRows.sort((a, b) => a.job.id - b.job.id || (a.topup.requested_at || '').localeCompare(b.topup.requested_at || ''));
  const lookup = invLookupJobs();
  if (String(invFilterText || '').trim()) ensurePaperTrail([...pendingJobs, ...topupRows.map(r => r.job), ...lookup].map(j => j.id));
  const lookupHtml = lookup.length ? `
      <div style="margin:14px 0 6px;font-size:12px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;">Other jobs matching "${esc(String(invFilterText).trim())}" - not waiting for stock</div>
      ${lookup.map(invLookupCardHtml).join('')}` : '';
  if (!pendingJobs.length && !topupRows.length && String(invFilterText || '').trim()) {
    el.innerHTML = lookupHtml
      ? `<div class="empty" style="padding:12px;text-align:center;color:var(--text2);">No job waiting for stock matches "${esc(String(invFilterText).trim())}".</div>` + lookupHtml
      : `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">No job matches "${esc(String(invFilterText).trim())}".</div>`;
    return;
  }
  if (!pendingJobs.length && !topupRows.length) {
    el.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">
      No jobs are waiting for stock right now. Newly created jobs will appear here for the store keeper to issue stock against.
    </div>`;
    return;
  }
  const topupHtml = topupRows.map(({ job: j, topup: t }) => {
    const invIt = topupItem(j, t);
    const groupMembers = invIt ? paperGroupMembers(invIt) : [];
    const have  = groupMembers.reduce((a, x) => a + (x.current_balance || 0), 0);
    const ps    = invIt ? packetSize(invIt.paper_type) : 100;
    const unit  = invIt ? packetUnitLabel(invIt.paper_type).toLowerCase() : 'packets';
    const need  = Math.round(parseFloat(t.qty) * ps);
    const enough = invIt && have >= need;
    const brandList = [...new Set(groupMembers.map(x => (x.brand || '').trim()).filter(Boolean))].join('/');
    const paperLabel = invIt
      ? `${esc(invIt.paper_type)}${invIt.size?' · '+esc(invIt.size):''}${invIt.gsm?' · '+esc(invIt.gsm)+'gsm':''}${brandList?' · '+esc(brandList):''}`
      : '<span style="color:var(--text2);font-style:italic;">No paper linked</span>';
    const approveBtn = seeBtn('inv_btn_stock_out')
      ? `<button class="btn btn-sm ${enough ? 'bf-stockout' : 'btn-low-stock'} ceo-hide" onclick="approvePacketsTopup(${j.id}, '${esc(t.id)}')" title="Approve and deduct ${need.toLocaleString()} sheets">Approve</button>` : '';
    const rejectBtn = seeBtn('inv_btn_stock_out')
      ? `<button class="btn btn-sm btn-danger ceo-hide" onclick="rejectPacketsTopup(${j.id}, '${esc(t.id)}')" title="Reject this top-up request">Reject</button>` : '';
    return `
      <div class="inv-card inv-pending-row" style="border-left:3px solid #eab308;">
        <div class="inv-main">
          <div class="inv-name">
            <b>#${j.id}</b> &middot; ${esc(j.name)}
            <span class="badge" style="background:rgba(22,163,74,0.35);color:#166534;box-shadow:inset 0 0 0 1px rgba(22,163,74,0.55);margin-left:8px;">TOP-UP · ${topupOrd(t).toUpperCase()} · +${esc(String(t.qty))} ${esc(unit)}</span>
          </div>
          <div class="inv-sub">
            ${j.client ? esc(j.client) + ' &middot; ' : ''}
            ${paperLabel}
            &middot; requested by ${esc(userLabel(t.requested_by_email) || 'unknown')}
          </div>
        </div>
        <div class="inv-balance">
          ${invIt ? (() => {
            const psH = packetSize(invIt.paper_type);
            const uH  = packetUnitLabel(invIt.paper_type).toLowerCase();
            const pH  = psH ? have / psH : 0;
            const pStr = Number.isInteger(pH) ? String(pH) : (+pH.toFixed(2)).toString();
            return `<div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;">On hand</div>
                    <div style="font-size:16px;font-weight:700;color:${enough?'var(--green-text)':'#A32D2D'};">${pStr} ${uH}</div>
                    <div style="font-size:11px;color:var(--text2);">${have.toLocaleString()} sheets</div>`;
          })() : ''}
        </div>
        <div class="inv-actions">
          ${approveBtn}
          ${rejectBtn}
          <button class="btn btn-sm" onclick="openHistory(${j.id})">History</button>
        </div>
      </div>`;
  }).join('');
  el.innerHTML = pendingJobs.map(j => {
    const invIt    = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
    // Store keeper can issue from ANY brand in the paper group — so on-hand
    // and enough-checks pool the whole group, not just the linked item.
    // Brand names of every group member are shown together (century/ningbo)
    // so at a glance you see which brands make up that pooled balance.
    const groupMembers = invIt ? paperGroupMembers(invIt) : [];
    const have     = groupMembers.reduce((a, x) => a + (x.current_balance || 0), 0);
    const need     = jobStockNeedSheets(j);
    const enough   = !need || (invIt && have >= need);
    const isOut    = !enough && have <= 0;
    const shortBy  = enough ? 0 : (need - have);
    const cls      = enough ? 'btn-success' : (isOut ? 'btn-waiting' : 'btn-low-stock');
    const label    = enough ? 'Issue Stock' : (isOut ? 'Out of Stock' : 'Low Stock');
    const tip      = enough
      ? 'Issue stock and start this job'
      : (invIt
          ? `Stock short by ${shortBy.toLocaleString()} sheets (have ${have.toLocaleString()}, need ${need.toLocaleString()}).`
          : 'No paper picked yet — open the job’s Edit to link an inventory item.');
    const brandList = [...new Set(groupMembers.map(x => (x.brand || '').trim()).filter(Boolean))].join('/');
    const paperLabel = invIt
      ? `${esc(invIt.paper_type)}${invIt.size?' · '+esc(invIt.size):''}${invIt.gsm?' · '+esc(invIt.gsm)+'gsm':''}${brandList?' · '+esc(brandList):''}`
      : '<span style="color:var(--text2);font-style:italic;">No paper linked</span>';
    const packetsIn = parseFloat((j.particulars || {}).quantity_of_packets) || 0;
    // Pending Stock badge shows the REDUCED need — offcut pre-consumed
    // at CTP forward is already gone from inventory, so the store keeper
    // only needs to physically issue the fresh remainder. Old jobs
    // (before this feature landed) have no offcut_pre_consumed and see
    // the full number, same as before.
    const preConsumedPkts = (() => {
      const rec = (j.particulars || {}).offcut_pre_consumed;
      return rec && Number.isFinite(+rec.total_packets) ? +rec.total_packets : 0;
    })();
    // 2nd-paper packets (fresh or offcut) — subtracted from the primary
    // display so "10 packets total, 5 in 2nd paper" reads as "5 primary +
    // 5 2nd" on the two tiles instead of "10 + 5". A legacy 2nd paper that
    // was auto-consumed is already in preConsumedPkts, so exclude it here.
    const extraPkts = (key) => {
      const sec = (j.particulars || {})[key];
      if (!sec || !sec.inventory_item_id || secondaryInPreConsumed(j, key)) return 0;
      const packets = parseFloat(sec.packets);
      if (!Number.isFinite(packets) || packets <= 0) return 0;
      return packets;
    };
    const freshSecPkts = extraPkts('secondary_paper');
    const freshThirdPkts = extraPkts('third_paper');   // the 3rd paper's share comes off too
    const reducedPackets = Math.max(0, packetsIn - preConsumedPkts - freshSecPkts - freshThirdPkts);
    // When offcut pre-consumed OR fresh 2nd paper is set, show the
    // FRESH remainder on the primary side. Without this, the badge
    // showed "50 packets needed · 10 from offcut" or "10 packets" (with
    // secondary also 5), instead of the correct reduced number.
    const pktStr = (preConsumedPkts > 0 || freshSecPkts > 0 || freshThirdPkts > 0)
      ? (reducedPackets > 0 ? String(reducedPackets) : '')
      : (packetsDisplay(j) || (packetsIn > 0 ? String(packetsIn) : ''));
    const offcutNote = preConsumedPkts > 0
      ? ` <span style="background:#cffafe;color:#155e75;font-weight:700;font-size:11px;padding:1px 6px;border-radius:6px;margin-left:6px;border:1px solid #67e8f9;">${preConsumedPkts} from offcut</span>`
      : [[freshSecPkts, '2nd'], [freshThirdPkts, '3rd']].filter(x => x[0] > 0)
          .map(([n, l]) => ` <span style="background:rgba(22,163,74,0.35);color:#166534;font-weight:700;font-size:11px;padding:1px 6px;border-radius:6px;margin-left:6px;border:1px solid rgba(22,163,74,0.55);">${n} from ${l} paper</span>`).join('');
    const unit = invIt ? packetUnitLabel(invIt.paper_type).toLowerCase() : 'packets';
    // Partial issuance callout. When a store keeper has manually issued
    // some but not all of the required sheets, show a badge + a "Top up"
    // action pre-filled with the exact shortfall so the next click
    // finishes the job.
    const partial = partialPendingSheets(j);
    const invPs = invIt ? packetSize(invIt.paper_type) : 100;
    const partialPkts = partial ? (partial / invPs) : 0;
    const partialPktsStr = partialPkts ? (Number.isInteger(partialPkts) ? String(partialPkts) : (+partialPkts.toFixed(2)).toString()) : '';
    // Offcut jobs: the Issue Stock button is offcut blue (same blue as the
    // Offcut badges and + Add Offcut) so the row calls out "this pulls from
    // the offcut ledger". Paper Cutting can also issue these at the Station.
    const offcut = isOffcutJob(j);
    // Bigger, louder partial-issued badge — owner ask: same banner energy
    // the over-issue callout used to have, with the leftover count spelled
    // out so nobody misses it. Kept as a badge (not a full-width banner)
    // because this tile already sits inside the Pending Stock list which
    // is dense. Yellow for fresh paper; offcut uses its own blue instead
    // (matches the Station's light-blue treatment for the same top-up).
    const partialBadge = partial
      ? (offcut
          ? `<span class="badge" style="background:#cffafe;color:#155e75;border:1px solid #67e8f9;font-weight:800;font-size:12px;letter-spacing:0.03em;padding:3px 10px;margin-left:8px;">&#9888; LOW ISSUANCE &middot; ${partialPktsStr} ${unit} STILL NEEDED</span>`
          : `<span class="badge" style="background:#fff;color:#dc2626;border:1px solid #dc2626;font-weight:800;font-size:12px;letter-spacing:0.03em;padding:3px 10px;margin-left:8px;">&#9888; LOW ISSUANCE &middot; ${partialPktsStr} ${unit} STILL NEEDED</span>`)
      : '';
    const topupBtn = (partial && seeBtn('inv_btn_stock_out'))
      ? `<button class="btn btn-sm ceo-hide" style="${offcut ? OFFCUT_BTN_LIGHT_STYLE : 'background:var(--bf-stockout);border-color:var(--bf-stockout-border);color:var(--bf-stockout-text);font-weight:700;'}" data-acc="${offcut ? 'inv_btn_offcut_issuance' : 'inv_btn_stock_out'}" onclick="issueStock(${j.id})" title="Issue the remaining ${partialPktsStr} ${unit} (${partial.toLocaleString()} sheets) to finish this job — from any brand in this paper group">Issue More ${partialPktsStr} ${unit}</button>`
      : '';
    const offcutOk = !offcut || seeBtn('inv_btn_offcut_issuance');
    const offcutStyle = offcut
      ? ` style="${OFFCUT_BTN_STYLE}"`
      : '';
    const offcutBadge = offcut ? OFFCUT_PENDING_BADGE : '';
    const issueBtn = (!partial && seeBtn('inv_btn_stock_out') && offcutOk)
      ? `<button class="btn btn-sm ${offcut ? '' : cls} ceo-hide"${offcutStyle} data-acc="${offcut ? 'inv_btn_offcut_issuance' : 'inv_btn_stock_out'}" onclick="issueStock(${j.id})" title="${esc(tip)}">${label}</button>`
      : '';
    // Only render the primary tile when the primary side actually needs
    // stock. When the job is in the pending queue solely because its
    // fresh secondary is still owed, skip the primary tile — the
    // secondary tile below carries the entire request.
    const primaryStillNeeded = j.issuance_status === 'pending' || ctpAwaitingStock(j) || isPartialIssuance(j);
    const primaryTile = primaryStillNeeded ? `
      <div class="inv-card inv-pending-row"${offcut ? ' style="border-left:3px solid #0891b2;"' : (partial ? ' style="border-left:3px solid #16a34a;"' : '')}>
        <div class="inv-main">
          <div class="inv-name">
            <b>#${j.id}</b> &middot; ${esc(j.name)}
            ${offcutBadge}
            ${isCtpQueue(j) ? '<span class="badge badge-ctp" style="margin-left:8px;" title="Plates are still being made at CTP. Stock can be issued now — the job will then go straight to Printing when CTP finishes.">AT CTP</span>' : ''}
            ${j.priority && normalizePriority(j.priority) === 'Urgent' ? '<span class="badge badge-urgent" style="margin-left:8px;">URGENT</span>' : ''}
            ${partialBadge}
          </div>
          <div class="inv-sub">
            ${j.client ? esc(j.client) + ' &middot; ' : ''}
            ${paperLabel}
            ${pktStr ? ` &middot; <span style="color:#A32D2D;font-weight:800;font-size:14px;text-transform:uppercase;letter-spacing:0.03em;">${esc(pktStr)} ${unit} needed</span>${offcutNote}` : ''}
            ${j.deadline ? ` &middot; <span style="font-weight:600;">Due ${esc(fmtDMY(j.deadline))}</span>` : ''}
          </div>
          ${String(invFilterText || '').trim() ? invTrailHtml(j) : ''}
        </div>
        <div class="inv-balance">
          ${invIt ? (() => {
            const psH = packetSize(invIt.paper_type);
            const uH  = packetUnitLabel(invIt.paper_type).toLowerCase();
            const pH  = psH ? have / psH : 0;
            const pStr = Number.isInteger(pH) ? String(pH) : (+pH.toFixed(2)).toString();
            return `<div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;">On hand</div>
                    <div style="font-size:16px;font-weight:700;color:${enough?'var(--green-text)':'#A32D2D'};">${pStr} ${uH}</div>
                    <div style="font-size:11px;color:var(--text2);">${have.toLocaleString()} sheets</div>`;
          })() : ''}
        </div>
        <div class="inv-actions">
          ${topupBtn}
          ${issueBtn}
          ${isDone(j) && seeBtn('inv_btn_dismiss_pending') ? `<button class="btn btn-sm btn-danger" onclick="dismissPendingStock(${j.id})" title="Remove this delivered job from the pending queue">Dismiss</button>` : ''}
          <button class="btn btn-sm" onclick="openHistory(${j.id})">History</button>
          <button class="btn btn-sm" onclick="openEdit(${j.id})">Edit / View</button>
        </div>
      </div>` : '';
    // Secondary-paper tile — emitted right below the primary when the
    // job has a 2nd paper (fresh or offcut) that still needs issuing.
    // Rendered even when the primary is fully done so the store keeper
    // can finish the secondary side independently.
    // One tile per extra paper: the 2nd paper and the 3rd paper (same rules).
    // The edit line goes on the job's first row only (owner, 2026-10-29).
    let trailLeft = !primaryTile && !!String(invFilterText || '').trim();
    const extraTile = (key, source, ord) => {
      const remSecSheets = secondaryPendingSheets(j, key);
      if (remSecSheets <= 0) return '';
      const secRef = j.particulars && j.particulars[key];
      const secIt = secRef && inventoryAll.find(x => x.id === secRef.inventory_item_id);
      if (!secIt) return '';
      const secGroup = paperGroupMembers(secIt);
      const secHave = secGroup.reduce((a, x) => a + (x.current_balance || 0), 0);
      const secEnough = secHave >= remSecSheets;
      const secOut = !secEnough && secHave <= 0;
      const secCls = secEnough ? 'btn-success' : (secOut ? 'btn-waiting' : 'btn-low-stock');
      const secLabel = secEnough ? 'Issue Stock' : (secOut ? 'Out of Stock' : 'Low Stock');
      const secTip = secEnough
        ? `Issue ${ord} paper stock for this job`
        : `${ord} paper stock short by ${(remSecSheets - secHave).toLocaleString()} sheets (have ${secHave.toLocaleString()}, need ${remSecSheets.toLocaleString()}).`;
      const secBrands = [...new Set(secGroup.map(x => (x.brand || '').trim()).filter(Boolean))].join('/');
      const secPaperLabel = `${esc(secIt.paper_type)}${secIt.size?' · '+esc(secIt.size):''}${secIt.gsm?' · '+esc(secIt.gsm)+'gsm':''}${secBrands?' · '+esc(secBrands):''}`;
      const secPs = packetSize(secIt.paper_type);
      const secUnit = packetUnitLabel(secIt.paper_type).toLowerCase();
      const secRemPkts = secPs ? remSecSheets / secPs : 0;
      const secRemStr = Number.isInteger(secRemPkts) ? String(secRemPkts) : (+secRemPkts.toFixed(2)).toString();
      const secIsOffcut = !!secIt.is_offcut;
      const secIssueBtn = seeBtn('inv_btn_stock_out')
        ? `<button class="btn btn-sm ${secIsOffcut ? '' : secCls} ceo-hide"${secIsOffcut ? ` style="${OFFCUT_BTN_STYLE}"` : ''} data-acc="${secIsOffcut ? 'inv_btn_offcut_issuance' : 'inv_btn_stock_out'}" onclick="issueStock(${j.id}, '${source}')" title="${esc(secTip)}">${secLabel}</button>`
        : '';
      return `
      <div class="inv-card inv-pending-row" style="border-left:3px solid #eab308;background:rgba(250,204,21,0.14);">
        <div class="inv-main">
          <div class="inv-name">
            <b>#${j.id}</b> &middot; ${esc(j.name)}
            <span class="badge" style="background:rgba(22,163,74,0.35);color:#166534;margin-left:8px;font-weight:800;font-size:11px;letter-spacing:0.04em;padding:3px 8px;">${ord.toUpperCase()} PAPER</span>
            ${secIsOffcut ? pendingTagBadge(secIt) : ''}
          </div>
          <div class="inv-sub">
            ${j.client ? esc(j.client) + ' &middot; ' : ''}
            ${secPaperLabel}
            &middot; <span style="color:#166534;font-weight:800;font-size:14px;text-transform:uppercase;letter-spacing:0.03em;">${esc(secRemStr)} ${secUnit} needed</span>
          </div>
          ${trailLeft ? (trailLeft = false, invTrailHtml(j)) : ''}
        </div>
        <div class="inv-balance">
          ${(() => {
            const pH = secPs ? secHave / secPs : 0;
            const pStr = Number.isInteger(pH) ? String(pH) : (+pH.toFixed(2)).toString();
            return `<div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;">On hand</div>
                    <div style="font-size:16px;font-weight:700;color:${secEnough?'var(--green-text)':'#A32D2D'};">${pStr} ${secUnit}</div>
                    <div style="font-size:11px;color:var(--text2);">${secHave.toLocaleString()} sheets</div>`;
          })()}
        </div>
        <div class="inv-actions">
          ${secIssueBtn}
          <button class="btn btn-sm" onclick="openHistory(${j.id})">History</button>
          <button class="btn btn-sm" onclick="openEdit(${j.id})">Edit / View</button>
        </div>
      </div>`;
    };
    return primaryTile + extraTile('secondary_paper', 'secondary', '2nd') + extraTile('third_paper', 'third', '3rd');
  }).join('') + topupHtml + lookupHtml;
}

async function dismissPendingStock(jobId) {
  const ok = await confirmDialog({
    title: 'Dismiss pending stock?',
    message: 'This job is already delivered. Dismissing removes it from the pending stock queue without issuing paper.',
    danger: true,
    confirmText: 'Dismiss',
  });
  if (!ok) return;
  try {
    await api('POST', `/api/jobs/${jobId}/dismiss-pending`);
    notify('Pending stock dismissed');
    await loadJobs();
    renderInventory();
  } catch (e) { notify('Error: ' + e.message); }
}

// ── Inventory modals ─────────────────────────────────────────
// Shared <datalist>s — sizes / gsms / brands seen across existing inventory.
// Embedded in every modal that has a size/gsm/brand input so users can pick
// from existing values OR type a new one.
function invDatalistsHtml() {
  const sizes     = invDistinct('size');
  const gsms      = invDistinct('gsm');
  const brands    = invDistinct('brand');
  const suppliers = invDistinct('supplier');
  return `
    <datalist id="inv-sizes">${sizes.map(s=>`<option value="${esc(s)}">`).join('')}</datalist>
    <datalist id="inv-gsms">${gsms.map(g=>`<option value="${esc(g)}">`).join('')}</datalist>
    <datalist id="inv-brands">${brands.map(b=>`<option value="${esc(b)}">`).join('')}</datalist>
    <datalist id="inv-suppliers">${suppliers.map(s=>`<option value="${esc(s)}">`).join('')}</datalist>`;
}

// Renders a "pick from list OR add new" combobox. The effective value is
// always readable via document.getElementById(id).value — there's a hidden
// input under that id which the select / text input both write into.
// Picking "+ Add new…" from the dropdown reveals a text input below it.
// onChange runs whenever either side updates the value (chain extra hooks
// like checkInvDuplicate via this param).
function invComboHtml({ id, options, value = '', placeholder = '', addLabel = '+ Add new…', onChange = '', manageField = null }) {
  const inList = !!value && options.includes(value);
  const onChangeCall = onChange ? `; ${onChange}` : '';
  // Admin-only "Manage…" option inline at the bottom of the dropdown. Folded
  // into the combo (rather than a separate floating button) so there's one
  // coherent control for everything brand/supplier-related.
  const showManage = manageField && isAdmin();
  const manageOption = showManage
    ? `<option value="__manage:${manageField}__">Manage ${manageField}s…</option>`
    : '';
  return `
    <input type="hidden" id="${id}" value="${esc(value)}">
    <select id="${id}__select"
            onchange="invComboPick(this, '${id}')${onChangeCall}"
            style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;">
      ${!value ? `<option value="">— Select —</option>` : ''}
      ${options.map(o => `<option value="${esc(o)}"${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}
      ${(!inList && value) ? `<option value="${esc(value)}" selected>${esc(value)}</option>` : ''}
      <option value="__add_new__">${addLabel}</option>
      ${manageOption}
    </select>
    <input type="text" id="${id}__new" class="lc-input"
           placeholder="${esc(placeholder)}"
           oninput="document.getElementById('${id}').value=this.value.toLowerCase()${onChangeCall}"
           style="display:none;margin-top:6px;width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;">
  `;
}
// Click handler shared by every invComboHtml combo. Toggles the text input
// based on whether the user picked "+ Add new…" or an existing option, and
// opens the management modal when the inline "⚙ Manage…" option is picked.
function invComboPick(sel, hiddenId) {
  const hidden = document.getElementById(hiddenId);
  const textEl = document.getElementById(hiddenId + '__new');
  if (!hidden || !textEl) return;
  // Inline Manage… — open the field's management modal, revert the select
  // back to whatever the saved value was so the dropdown doesn't show the
  // pseudo-option as the active choice.
  const manageMatch = String(sel.value).match(/^__manage:(\w+)__$/);
  if (manageMatch) {
    sel.value = hidden.value || '';
    openManageInvField(manageMatch[1]);
    return;
  }
  if (sel.value === '__add_new__') {
    textEl.style.display = '';
    textEl.value = '';
    hidden.value = '';
    setTimeout(() => textEl.focus(), 0);
  } else {
    textEl.style.display = 'none';
    textEl.value = '';
    hidden.value = sel.value;
  }
}

// Admin-only manage modal — lists every distinct brand / supplier with how
// many inventory items use it and a Delete button. Clicking Delete clears
// that value from ALL matching items (the items themselves stay; only the
// brand/supplier tag is cleared). Lets the user clean up typo duplicates
// like "century" vs "Century" without one-by-one edits.
function openManageInvField(field) {
  if (!canWrite()) return;
  const fieldLabel = field === 'brand' ? 'Brand' : 'Supplier';
  const values = invDistinct(field);
  const rows = values.map(v => {
    const count = inventory.filter(i => (i[field] || '') === v).length;
    const esc1 = String(v).replace(/'/g, "\\'");
    return `<tr>
      <td style="padding:6px 10px;border-bottom:1px solid var(--border);">${esc(v)}</td>
      <td style="padding:6px 10px;text-align:right;color:var(--text2);border-bottom:1px solid var(--border);">${count} item${count !== 1 ? 's' : ''}</td>
      <td style="padding:6px 10px;border-bottom:1px solid var(--border);text-align:right;">
        <button class="btn btn-sm btn-danger" onclick="deleteInvFieldValue('${field}', '${esc1}')">Hide</button>
      </td>
    </tr>`;
  }).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Manage ${fieldLabel}s</h2>
    <p style="font-size:12px;color:var(--text2);margin:0 0 12px;">
      Hide a ${fieldLabel.toLowerCase()} to stop showing it in the dropdown for new items.
      Existing items keep their ${fieldLabel.toLowerCase()} tag and their stock history is untouched.
      Useful for fixing typo duplicates without rewriting history.
    </p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <tr style="background:#f9fafb;">
        <th style="padding:6px 10px;text-align:left;border-bottom:1px solid var(--border);">${fieldLabel}</th>
        <th style="padding:6px 10px;text-align:right;border-bottom:1px solid var(--border);">Usage</th>
        <th style="padding:6px 10px;border-bottom:1px solid var(--border);"></th>
      </tr>
      ${rows || `<tr><td colspan="3" style="padding:18px;text-align:center;color:var(--text2);">No ${fieldLabel.toLowerCase()}s yet.</td></tr>`}
    </table>
    <div class="modal-actions"><button class="btn btn-primary" onclick="closeModal()">Done</button></div>
  </div>`);
}

async function deleteInvFieldValue(field, value) {
  if (!canWrite()) return;
  const count = inventory.filter(i => (i[field] || '') === value).length;
  const fieldLabel = field === 'brand' ? 'brand' : 'supplier';
  const ok = await confirmDialog({
    title: `Hide "${value}" from the ${fieldLabel} dropdown?`,
    message: `It will be hidden from new-item suggestions. The ${count} existing item${count !== 1 ? 's' : ''} tagged "${value}" keep that tag — their stock history is untouched. Admin can restore it from the same screen later.`,
    confirmText: 'Hide',
  });
  if (!ok) return;
  try {
    await api('DELETE', `/api/inventory/dropdown/${encodeURIComponent(field)}/${encodeURIComponent(value)}`);
    await loadDropdownHidden();
    openManageInvField(field);  // re-render with the value gone
    notify(`"${value}" hidden from ${fieldLabel} list`);
  } catch (e) {
    notify('Failed to hide: ' + e.message);
  }
}

// ── Brands & Suppliers (owner, 2026-11-05) ──
// Every brand / supplier with its items. Type a new spelling to rename it on every
// item, or change one item's brand / supplier in its own box.
const invBrandsState = { field: 'brand', open: '' };
function invItemName(i) {
  return `${i.paper_type || ''}${i.size ? ' ' + i.size : ''}${i.gsm ? ' ' + i.gsm + 'gsm' : ''}${i.is_offcut ? ' (offcut)' : ''}`;
}
function openInvBrands(field) {
  if (field) { invBrandsState.field = field; invBrandsState.open = ''; }
  const f = invBrandsState.field, label = f === 'brand' ? 'Brand' : 'Supplier';
  const can = hasPerm('inv_btn_brands', 'yes');
  // Fresh paper only - offcuts are left out of this window (owner, 2026-11-05).
  const items = (inventory || []).filter(i => i && !i.deleted_at && !i.is_offcut);
  const groups = new Map();
  for (const i of items) {
    const v = String(i[f] || '').trim();
    if (!groups.has(v)) groups.set(v, []);
    groups.get(v).push(i);
  }
  const names = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
  const all = names.filter(Boolean);
  const listId = 'inv-brands-dl';
  const fmtN = n => (Number(n) || 0).toLocaleString();
  const rows = names.map(v => {
    const its = groups.get(v).sort((a, b) => invItemName(a).localeCompare(invItemName(b), undefined, { numeric: true }));
    const isOpen = invBrandsState.open === v;
    const vArg = esc(JSON.stringify(v));
    const types = [...new Set(its.map(i => String(i.paper_type || '').trim()).filter(Boolean))].sort();
    const typesHtml = types.length ? `<div style="font-size:11px;color:var(--text2);margin-top:3px;">${types.map(esc).join(' &middot; ')}</div>` : '';
    const head = `<tr style="border-top:1px solid var(--border);">
      <td style="padding:7px 10px;">${v
        ? (can ? `<input type="text" value="${esc(v)}" data-from="${esc(v)}" onchange="invRenameValue('${f}', this.dataset.from, this.value, this)" title="Type the right spelling - every item with this ${label.toLowerCase()} changes" style="width:100%;max-width:260px;padding:5px 8px;border:1px solid var(--border);border-radius:6px;">` : `<b>${esc(v)}</b>`)
        : `<i style="color:var(--text2);">no ${label.toLowerCase()}</i>`}${typesHtml}</td>
      <td style="padding:7px 10px;text-align:right;white-space:nowrap;vertical-align:top;"><button class="btn btn-sm" onclick='invBrandsToggle(${vArg})'>${its.length} item${its.length === 1 ? '' : 's'} ${isOpen ? '&#9650;' : '&#9660;'}</button></td>
    </tr>`;
    if (!isOpen) return head;
    return head + `<tr><td colspan="2" style="padding:0 10px 10px 22px;background:var(--bg2);">
      <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
        ${its.map(i => `<tr style="border-top:1px solid var(--border);">
          <td style="padding:5px 6px;">${tabAllowed('inventory') ? `<a href="#" onclick="event.preventDefault(); invBrandsGoToItem(${i.id})" title="Open this item in Inventory - a Back bar brings you here again" style="color:var(--brand);font-weight:600;text-decoration:underline;">${esc(invItemName(i))}</a>` : esc(invItemName(i))}${f === 'supplier' && i.brand ? ` <span style="color:var(--text2);">&middot; ${esc(i.brand)}</span>` : ''}</td>
          <td style="padding:5px 6px;text-align:right;color:var(--text2);white-space:nowrap;">${fmtN(i.current_balance)} sheets</td>
          <td style="padding:5px 6px;text-align:right;">${can
            ? `<input type="text" list="${listId}" value="${esc(i[f] || '')}" placeholder="no ${label.toLowerCase()}" onchange="invSetItemValue(${i.id}, '${f}', this.value, this)" title="This item's ${label.toLowerCase()} only" style="width:170px;padding:4px 7px;border:1px solid var(--border);border-radius:6px;font-size:12px;">`
            : esc(i[f] || '')}</td>
        </tr>`).join('')}
      </table></td></tr>`;
  }).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
      <h2 style="margin:0;">Brands &amp; Suppliers</h2>
      <button class="btn btn-sm" onclick="closeModal()" style="padding:2px 8px;font-size:14px;line-height:1;" title="Close">&times;</button>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:10px;">
      ${['brand', 'supplier'].map(k => `<button class="btn btn-sm${k === f ? ' btn-primary' : ''}" onclick="openInvBrands('${k}')">${k === 'brand' ? 'Brands' : 'Suppliers'} (${new Set(items.map(i => String(i[k] || '').trim()).filter(Boolean)).size})</button>`).join('')}
    </div>
    <div style="font-size:11.5px;color:var(--text2);margin-bottom:10px;line-height:1.45;">
      ${can ? `Type the right spelling in a ${label.toLowerCase()}'s box to change it on every item${f === 'brand' ? ' (its jobs and its board rate in Cost Settings follow)' : ''}. Open its items to change one item's ${label.toLowerCase()}.` : `Every ${label.toLowerCase()} in the inventory and its items.`}
    </div>
    <datalist id="${listId}">${all.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
    <div style="max-height:60vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead style="position:sticky;top:0;background:var(--bg2);z-index:1;"><tr>
          <th style="text-align:left;padding:8px 10px;">${label}</th><th style="text-align:right;padding:8px 10px;">Items</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="2" style="padding:16px;text-align:center;color:var(--text2);">Nothing yet.</td></tr>`}</tbody>
      </table>
    </div>
    <div class="modal-actions"><button class="btn btn-primary" onclick="closeModal()">Done</button></div>
  </div>`);
}
// Open one item in Inventory, filtered down to it, with a Back bar to this window.
function invBrandsGoToItem(id) {
  const item = (inventory || []).find(i => i.id === id);
  if (!item || !tabAllowed('inventory')) return;
  closeModal();
  invReturn = {
    filters: { text: invFilterText, type: invFilterType, size: invFilterSize,
               gsm: invFilterGsm, stock: invFilterStock, offcut: invFilterOffcut,
               viewMode: invViewMode },
    mode: 'inventory',
    reopen: () => openInvBrands(),
    reportLabel: 'Brands & Suppliers',
    label: [item.paper_type, item.size, item.gsm ? item.gsm + ' gsm' : '', item.is_offcut ? 'offcut' : '', item.brand]
      .filter(Boolean).join(' \u00b7 '),
    scrollY: pageScrollY(),
  };
  invFilterText   = item.brand || '';
  invFilterType   = item.paper_type || '';
  invFilterSize   = item.size || '';
  invFilterGsm    = item.gsm  || '';
  invFilterOffcut = item.is_offcut ? 'offcut' : 'fresh';
  invFilterStock  = '';
  invViewMode     = 'items';
  const box = document.getElementById('inv-search-input');
  if (box) box.value = invFilterText;
  setMode('inventory');
  renderInvReturnBar();
  pageScrollTo(0);
}
function invBrandsToggle(v) {
  invBrandsState.open = invBrandsState.open === v ? '' : v;
  openInvBrands();
}
async function invRenameValue(field, from, to, el) {
  const label = field === 'brand' ? 'brand' : 'supplier';
  const next = String(to || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!next) { notify('Type the new spelling.'); if (el) el.value = from; return; }
  if (next === from) { if (el) el.value = from; return; }
  const n = (inventory || []).filter(i => i && !i.deleted_at && String(i[field] || '').trim() === from).length;
  const merging = (inventory || []).some(i => i && !i.deleted_at && String(i[field] || '').trim() === next);
  const ok = await confirmDialog({
    title: `Rename ${label} "${from}" to "${next}"?`,
    message: `${n} item${n === 1 ? '' : 's'} change${merging ? ` - "${next}" already exists, so the two become one ${label}` : ''}.${field === 'brand' ? ' The jobs issued from it and its board rate in Cost Settings follow.' : ''}`,
    confirmText: 'Rename',
  });
  if (!ok) { if (el) el.value = from; return; }
  try {
    await api('POST', '/api/inventory/rename-value', { field, from, to: next });
    if (invBrandsState.open === from) invBrandsState.open = next;
    await Promise.all([loadInventory(), loadJobs()]);
    notify(`${label === 'brand' ? 'Brand' : 'Supplier'} renamed to "${next}"`);
    openInvBrands();
  } catch (e) {
    if (el) el.value = from;
    await alertDialog({ title: 'Could not rename', message: e.message, kind: 'warn' });
  }
}
async function invSetItemValue(id, field, value, el) {
  const it = (inventory || []).find(i => i.id === id);
  const before = it ? String(it[field] || '') : '';
  try {
    await api('PATCH', `/api/inventory/${id}/brand-supplier`, { field, value });
    await Promise.all([loadInventory(), field === 'brand' ? loadJobs() : null]);
    notify('Saved');
    openInvBrands();
  } catch (e) {
    if (el) el.value = before;
    await alertDialog({ title: 'Could not change it', message: e.message, kind: 'warn' });
  }
}

function openInvAdd() {
  // Default the paper-type combo to the first known type so the form opens
  // with a populated value (matches the old behavior of an auto-selected
  // first <option>). Brand and Supplier start blank — there's no sensible
  // default for either.
  const defaultPaperType = PAPER_TYPES[0] || '';
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Add Paper Item</h2>
    ${invDatalistsHtml()}
    <div class="form-row">
      <div class="form-group"><label class="form-label">Paper Type *</label>
        ${invComboHtml({ id: 'inv-paper-type', options: PAPER_TYPES, value: defaultPaperType, placeholder: 'New paper type', onChange: 'invOpeningSync(); checkInvDuplicate();' })}
      </div>
      <div class="form-group">
        <label class="form-label">Brand</label>
        ${invComboHtml({ id: 'inv-brand', options: invDistinct('brand'), placeholder: 'New brand (e.g. Century)', onChange: 'checkInvDuplicate();', manageField: 'brand' })}
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Size</label><input type="text" id="inv-size" class="lc-input" list="inv-sizes" placeholder="e.g. 25x36" oninput="checkInvDuplicate()"></div>
      <div class="form-group"><label class="form-label">GSM</label><input type="text" id="inv-gsm" list="inv-gsms" placeholder="e.g. 300" oninput="checkInvDuplicate()"></div>
    </div>
    <div class="form-group">
      <label class="form-label">Supplier</label>
      ${invComboHtml({ id: 'inv-supplier', options: invDistinct('supplier'), placeholder: 'New supplier', manageField: 'supplier' })}
    </div>
    <!-- Live duplicate hint — turns yellow when the typed fields already
         match an existing inventory item, so the user knows the "Opening"
         will top up the existing item rather than create a new row. -->
    <div id="inv-dup-hint" style="display:none;margin:-6px 0 4px;padding:8px 10px;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;font-size:12px;color:#78350f;"></div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label" id="inv-opening-packets-label">Opening — Packets</label>
        <input type="number" id="inv-opening-packets" placeholder="0" min="0" step="any" oninput="invOpeningSync('packets')">
      </div>
      <div class="form-group">
        <label class="form-label">Opening — Sheets</label>
        <input type="number" id="inv-opening" placeholder="0" min="0" oninput="invOpeningSync('sheets')">
      </div>
    </div>
    <div class="form-group"><label class="form-label">Opening Notes</label><input type="text" id="inv-opening-notes" placeholder="e.g. Initial stock count"></div>
    <label style="display:flex;align-items:flex-start;gap:8px;margin:2px 0 6px;padding:8px 10px;border:1px solid #67e8f9;background:#ecfeff;border-radius:6px;cursor:pointer;font-size:13px;color:#155e75;">
      <input type="checkbox" id="inv-offcut-paper" style="margin-top:2px;" onchange="checkInvDuplicate()">
      <span><b>Offcut paper</b> - its own item, tagged OFFCUT, kept apart from the fresh paper of the same size (a delivery of that size goes to the fresh one).</span>
    </label>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button id="inv-add-btn" class="btn btn-primary" onclick="saveInvAdd()">Add Item</button>
    </div>
  </div>`);
  invOpeningSync();
  checkInvDuplicate();
}

// Live duplicate check, case-insensitive. "ningbo" / "Ningbo" / "NINGBO" all
// match. If a duplicate exists in (paper_type, size, gsm, brand), hide the
// "Add Item" button and show a red warning with a button to open the existing
// item's Edit modal instead. Server enforces the same rule with a 409.
function checkInvDuplicate() {
  const hint  = document.getElementById('inv-dup-hint');
  const addBtn = document.getElementById('inv-add-btn');
  if (!hint) return;
  const norm = s => String(s || '').trim().toLowerCase();
  const pt    = (document.getElementById('inv-paper-type')||{}).value || '';
  const size  = (document.getElementById('inv-size')||{}).value || '';
  const gsm   = (document.getElementById('inv-gsm')||{}).value || '';
  const brand = (document.getElementById('inv-brand')||{}).value || '';
  const offPaper = !!(document.getElementById('inv-offcut-paper') || {}).checked;
  // Skip the check until at least the paper type has a value — empty form
  // shouldn't match anything.
  if (!pt) {
    hint.style.display = 'none'; hint.innerHTML = '';
    if (addBtn) addBtn.style.display = '';
    return;
  }
  // Only block against fresh-stock items (is_offcut = false / null). The
  // "Add Paper Item" form always creates fresh stock; offcut items are only
  // born via the cut-sheets workflow at issuance time. So a fresh 20x15 is
  // legitimately distinct from an existing offcut 20x15.
  const match = inventory.find(i =>
    !i.is_offcut && !!i.offcut_paper === offPaper &&
    norm(i.paper_type) === norm(pt) &&
    norm(i.size)  === norm(size) &&
    norm(i.gsm)   === norm(gsm) &&
    norm(i.brand) === norm(brand)
  );
  if (match) {
    hint.style.display = 'block';
    hint.style.background = '#fee2e2';
    hint.style.borderColor = '#dc2626';
    hint.style.color = '#7f1d1d';
    hint.innerHTML =
      `<b>This paper item already exists.</b><br>` +
      `<b>${esc(match.paper_type)}${match.size?' · '+esc(match.size):''}${match.gsm?' · '+esc(match.gsm)+'gsm':''}${match.brand?' · '+esc(match.brand):''}</b> ` +
      `(current balance: ${(match.current_balance||0).toLocaleString()} sheets).<br>` +
      `<span style="font-size:11px;">Use <b>+ Stock</b> on the existing card to add more, or click below to open it.</span>` +
      `<div style="margin-top:8px;"><button type="button" class="btn btn-sm" onclick="closeModal(); openInvEdit(${match.id});">Open existing item</button></div>`;
    if (addBtn) addBtn.style.display = 'none';   // hard refusal — no add allowed
  } else {
    hint.style.display = 'none';
    hint.innerHTML = '';
    if (addBtn) addBtn.style.display = '';
  }
}
// Two-way sync between the Packets and Sheets inputs in the Add Item modal.
// Called with 'packets' or 'sheets' to indicate which the user just edited,
// or with no argument when the paper type changed (recompute from whichever
// has a value, preferring packets).
function invOpeningSync(source) {
  const ptype = document.getElementById('inv-paper-type').value;
  const ps = packetSize(ptype);
  const packetsEl = document.getElementById('inv-opening-packets');
  const sheetsEl  = document.getElementById('inv-opening');
  const lbl       = document.getElementById('inv-opening-packets-label');
  if (lbl) lbl.textContent = `Opening — ${packetUnitLabel(ptype)} (×${ps})`;
  if (!packetsEl || !sheetsEl) return;
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    sheetsEl.value = isNaN(p) ? '' : Math.round(p * ps);
  } else if (source === 'sheets') {
    const s = parseFloat(sheetsEl.value);
    packetsEl.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  } else {
    const p = parseFloat(packetsEl.value);
    if (!isNaN(p)) sheetsEl.value = Math.round(p * ps);
    else {
      const s = parseFloat(sheetsEl.value);
      if (!isNaN(s)) packetsEl.value = +(s / ps).toFixed(2);
    }
  }
}
async function saveInvAdd() {
  const data = {
    paper_type: (document.getElementById('inv-paper-type').value || '').trim(),
    size:       document.getElementById('inv-size').value.trim(),
    gsm:        document.getElementById('inv-gsm').value.trim(),
    brand:      (document.getElementById('inv-brand').value || '').trim(),
    supplier:   (document.getElementById('inv-supplier').value || '').trim(),
    opening_balance:   parseInt(document.getElementById('inv-opening').value, 10) || 0,
    opening_notes:     document.getElementById('inv-opening-notes').value.trim(),
    offcut_paper:      !!(document.getElementById('inv-offcut-paper') || {}).checked,
  };
  if (!data.paper_type) { await alertDialog({ title: 'Paper type is required', kind: 'warn' }); return; }
  showSaving(true);
  try {
    // Server returns 409 if the exact paper item already exists (case- and
    // whitespace-insensitive). The thrown error message includes which item
    // collided, so we can surface it directly.
    const saved = await api('POST', '/api/inventory', data);
    await loadInventory();
    closeModal();
    notify(saved && saved.restored ? 'Deleted paper item brought back, with its history' : 'Paper item added');
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// + Add Patti (owner, 2026-12-12): the old + Add Offcut, for paper only - a Patti item (is_offcut) of its paper, size
// and gsm, with its opening as Left over (from a job) or Adjustment. In the PM's hands (inv_btn_add_patti).
function openInvAddPatti() {
  if (!(isSuperAdmin() || hasPerm('inv_btn_add_patti'))) { notify('Add Patti is not on for you in the Access Register.'); return; }
  const types = PAPER_TYPES.filter(t => isReamPaper(t));
  const defaultPaperType = types.includes('art paper') ? 'art paper' : (types[0] || '');
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2 style="color:#92400e;">Add Patti</h2>
    <div style="margin:-4px 0 12px;padding:8px 12px;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;font-size:12px;color:#92400e;">
      Paper only (reams). A Patti item of its own - kept apart from fresh paper and from board offcut, which comes off job cards through the Offcut queue.
    </div>
    ${invDatalistsHtml()}
    <div class="form-row">
      <div class="form-group"><label class="form-label">Paper Type *</label>
        ${invComboHtml({ id: 'inv-paper-type', options: types, value: defaultPaperType, placeholder: 'e.g. art paper', onChange: 'invOpeningSync();' })}
      </div>
      <div class="form-group">
        <label class="form-label">Brand</label>
        ${invComboHtml({ id: 'inv-brand', options: invDistinct('brand'), placeholder: 'New brand (e.g. Century)', manageField: 'brand' })}
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Size (patti) *</label><input type="text" id="inv-size" class="lc-input" list="inv-sizes" placeholder="e.g. 23x8"></div>
      <div class="form-group"><label class="form-label">GSM</label><input type="text" id="inv-gsm" list="inv-gsms" placeholder="e.g. 80"></div>
    </div>
    <div class="form-group">
      <label class="form-label">Supplier</label>
      ${invComboHtml({ id: 'inv-supplier', options: invDistinct('supplier'), placeholder: 'New supplier', manageField: 'supplier' })}
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label" id="inv-opening-packets-label">Opening &mdash; Reams</label>
        <input type="number" id="inv-opening-packets" placeholder="0" min="0" step="any" oninput="invOpeningSync('packets')">
      </div>
      <div class="form-group">
        <label class="form-label">Opening &mdash; Sheets</label>
        <input type="number" id="inv-opening" placeholder="0" min="0" oninput="invOpeningSync('sheets')">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Reason</label>
        <select id="inv-open-reason" onchange="offcutJobBoxSync('inv-open-reason', 'inv-open-job-wrap')" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;">${STOCK_IN_REASONS.offcut.map(([v, l], i) => `<option value="${v}"${i === 0 ? ' selected' : ''}>${l}</option>`).join('')}</select>
      </div>
    </div>
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="inv-opening-notes" placeholder="optional"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveInvAddPatti()">Add Patti</button>
    </div>
  </div>`);
  invOpeningSync();
}
async function saveInvAddPatti() {
  const data = {
    paper_type: (document.getElementById('inv-paper-type').value || '').trim(),
    size:       document.getElementById('inv-size').value.trim(),
    gsm:        document.getElementById('inv-gsm').value.trim(),
    brand:      (document.getElementById('inv-brand').value || '').trim(),
    supplier:   (document.getElementById('inv-supplier').value || '').trim(),
    opening_balance: parseInt(document.getElementById('inv-opening').value, 10) || 0,
    opening_notes:   document.getElementById('inv-opening-notes').value.trim(),
    is_offcut: true,
    opening_reason: (document.getElementById('inv-open-reason') || {}).value || 'patti',
    opening_job: String((document.getElementById('inv-open-job') || {}).value || '').trim().replace(/^E-?\s*/i, ''),
  };
  if (!data.paper_type) { await alertDialog({ title: 'Paper type is required', kind: 'warn' }); return; }
  if (!isReamPaper(data.paper_type)) { await alertDialog({ title: 'Patti is for paper only', message: 'Board offcut comes off job cards through the Offcut queue.', kind: 'warn' }); return; }
  if (!data.size)       { await alertDialog({ title: 'Patti size is required', kind: 'warn' }); return; }
  if (data.opening_balance > 0 && data.opening_reason === 'left-over' && !/^\d+$/.test(data.opening_job)) {
    await alertDialog({ title: 'Enter the job number', message: 'Left over: type the E-number of the job it was left over from (e.g. 1007).', kind: 'warn' }); return;
  }
  showSaving(true);
  try {
    const saved = await api('POST', '/api/inventory', data);
    await loadInventory();
    closeModal();
    notify(saved && saved.restored ? 'Deleted Patti item brought back, with its history' : 'Patti item added');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

async function openInvEdit(id) {
  // Refresh inventory before showing the edit form so the "Was:" value
  // reflects the real current balance, not a stale cached one. Without
  // this a user can enter their new value based on an out-of-date
  // display, leading to the wrong correction delta. The 409 guard on
  // save is the backstop; this is the cheap proactive layer.
  await loadInventory();
  const it = inventoryAll.find(x => x.id === id); if (!it) return;
  const curBalSheets = it.current_balance || 0;
  const sheetsUnit   = esc(it.unit || 'sheets');
  // The DB stores sheets, but admins think in packets / reams. Convert for
  // display, convert back on save. ps is 100 for cards, 500 for reams.
  const ps        = packetSize(it.paper_type);
  const packUnit  = packetUnitLabel(it.paper_type);              // "Packets" or "Reams"
  const packUnitL = packUnit.toLowerCase();
  const curBalPkts = curBalSheets / ps;
  // Trim trailing zeros for clean display (207.75 not 207.7500).
  const curBalPktsStr = Number.isInteger(curBalPkts) ? String(curBalPkts) : (+curBalPkts.toFixed(2)).toString();
  // Direct balance correction — available to admin, stock keeper, and
  // regular user (CEO stays read-only). The server writes a reason=
  // 'correction' transaction (visible in History, hidden from Stock
  // In/Out and Dashboard movement totals) and records who made the
  // edit in the audit log.
  const balanceSection = canWrite()
    ? `<div class="form-group" style="margin-top:14px;border-top:1px solid var(--border);padding-top:14px;">
         <label class="form-label" style="color:#A32D2D;">Current Balance <span style="font-weight:400;font-size:11px;color:var(--text2);">(corrections won't show in Stock In/Out reports — but are logged in History)</span></label>
         <div style="display:flex;gap:8px;align-items:center;">
           <input type="number" id="inv-balance" value="${curBalPktsStr}" min="0" step="0.01" data-original-pkts="${curBalPktsStr}" data-pack-size="${ps}" style="flex:1;">
           <span style="color:var(--text2);font-size:13px;white-space:nowrap;">${packUnit.toLowerCase()}</span>
         </div>
         <div style="display:flex;gap:6px;align-items:center;margin-top:8px;">
           <span style="font-size:11px;color:var(--text2);white-space:nowrap;">Adjust by:</span>
           <input type="number" id="inv-balance-adjust" min="0" step="0.01" placeholder="e.g. 5" style="flex:1;padding:6px 8px;">
           <button type="button" class="btn btn-sm" title="Add this many ${packUnitL} to current balance"
                   onclick="invBalanceAdjust(1)"
                   style="padding:4px 12px;font-weight:700;background:#DCFCE7;border-color:#86EFAC;color:#166534;">+</button>
           <button type="button" class="btn btn-sm" title="Subtract this many ${packUnitL} from current balance"
                   onclick="invBalanceAdjust(-1)"
                   style="padding:4px 12px;font-weight:700;background:#FEE2E2;border-color:#FCA5A5;color:#991B1B;">&minus;</button>
         </div>
         <div style="font-size:11px;color:var(--text2);margin-top:4px;">Was: <b>${curBalPktsStr}</b> ${packUnitL} (${curBalSheets.toLocaleString()} ${sheetsUnit}). Changing this writes a "correction" entry to the item's History — leave it as-is for a normal edit.</div>
         <label class="form-label" style="margin-top:8px;font-size:11px;">Reason for correction <span style="font-weight:400;color:var(--text2);">(optional)</span></label>
         <input type="text" id="inv-correction-notes" placeholder="e.g. physical count off by 2 ${packUnitL}">
       </div>`
    : `<div style="font-size:12px;color:var(--text2);margin-top:8px;">Current balance: <b>${curBalPktsStr}</b> ${packUnitL} (${curBalSheets.toLocaleString()} ${sheetsUnit}).</div>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Edit Paper Item</h2>
    ${invDatalistsHtml()}
    <div class="form-row">
      <div class="form-group"><label class="form-label">Paper Type *</label>
        ${invComboHtml({ id: 'inv-paper-type', options: PAPER_TYPES, value: it.paper_type || '', placeholder: 'New paper type' })}
      </div>
      <div class="form-group">
        <label class="form-label">Brand</label>
        ${invComboHtml({ id: 'inv-brand', options: invDistinct('brand'), value: it.brand || '', placeholder: 'New brand', manageField: 'brand' })}
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Size</label><input type="text" id="inv-size" class="lc-input" list="inv-sizes" value="${esc(it.size||'')}"></div>
      <div class="form-group"><label class="form-label">GSM</label><input type="text" id="inv-gsm" list="inv-gsms" value="${esc(it.gsm||'')}"></div>
    </div>
    <div class="form-group">
      <label class="form-label">Supplier</label>
      ${invComboHtml({ id: 'inv-supplier', options: invDistinct('supplier'), value: it.supplier || '', placeholder: 'New supplier', manageField: 'supplier' })}
    </div>
    ${canRenamePaper() ? '' : `<div style="font-size:11.5px;color:var(--text2);margin:-4px 0 6px;">Paper Type, Size and GSM can only be changed by an admin.</div>`}
    ${balanceSection}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveInvEdit(${id})">Save Changes</button>
    </div>
  </div>`);
  // Paper Type / Size / GSM: an admin's own row (owner, 2026-11-21) - locked for everyone else.
  if (!canRenamePaper()) {
    // Paper Type is a combo (hidden value + a select + a "new" text box): lock what can be typed or picked.
    const pt = document.getElementById('inv-paper-type');
    const ptGroup = pt && pt.closest('.form-group');
    const els = [...(ptGroup ? ptGroup.querySelectorAll('select, input:not([type=hidden]), button') : []), document.getElementById('inv-size'), document.getElementById('inv-gsm')];
    for (const el of els) {
      if (!el) continue;
      if ('readOnly' in el) el.readOnly = true;
      el.disabled = true; el.title = 'Only an admin can change this';
      el.style.background = 'var(--bg2)'; el.style.cursor = 'not-allowed';
    }
  }
}
function canRenamePaper() { return isSuperAdmin() || hasPerm('inv_btn_rename_paper'); }
// Quick +/- adjustment for Current Balance. sign: +1 to add, -1 to subtract.
// Reads the "Adjust by" field, applies to inv-balance, clears the adjust field.
// User still clicks Save Changes to commit; this just does the arithmetic.
function invBalanceAdjust(sign) {
  const bal = document.getElementById('inv-balance');
  const adj = document.getElementById('inv-balance-adjust');
  if (!bal || !adj) return;
  const amt = parseFloat(adj.value);
  if (!Number.isFinite(amt) || amt <= 0) { adj.focus(); return; }
  const cur = parseFloat(bal.value) || 0;
  const next = cur + sign * amt;
  bal.value = next < 0 ? 0 : (Number.isInteger(next) ? String(next) : (+next.toFixed(2)).toString());
  adj.value = '';
  adj.focus();
}

async function saveInvEdit(id) {
  const data = {
    paper_type: (document.getElementById('inv-paper-type').value || '').trim(),
    size:       document.getElementById('inv-size').value.trim(),
    gsm:        document.getElementById('inv-gsm').value.trim(),
    brand:      (document.getElementById('inv-brand').value || '').trim(),
    supplier:   (document.getElementById('inv-supplier').value || '').trim(),
  };
  if (!data.paper_type) { await alertDialog({ title: 'Paper type is required', kind: 'warn' }); return; }
  // The paper renamed (admin): it changes everywhere - say so first (owner, 2026-11-21).
  const was = inventoryAll.find(x => x.id === id);
  const nrm = v => String(v == null ? '' : v).trim().toLowerCase();
  const renamed = !!was && (nrm(was.paper_type) !== nrm(data.paper_type) || nrm(was.size) !== nrm(data.size) || nrm(was.gsm) !== nrm(data.gsm));
  if (renamed) {
    if (!canRenamePaper()) { await alertDialog({ title: 'Only an admin can change the paper', message: 'Paper Type, Size and GSM are locked for your role.', kind: 'warn' }); return; }
    const nm = (o) => [o.paper_type, o.size, o.gsm ? o.gsm + 'gsm' : ''].filter(Boolean).join(' ');
    const ok = await confirmDialog({ title: 'Change this paper everywhere?', confirmText: 'Change it',
      message: `${nm(was)}${was.is_offcut ? ' (offcut)' : ''}\n→ ${nm(data)}${was.is_offcut ? ' (offcut)' : ''}\n\nEvery stock entry, History, report, job card (Size line) and issued list of this item will show the new paper. No stock moves.` });
    if (!ok) return;
  }
  // Balance correction. Field is in PACKETS / REAMS for usability,
  // but the DB column stores sheets — so convert before sending. Only fire
  // the correction transaction if the rounded sheet count actually changed.
  const balEl = document.getElementById('inv-balance');
  if (balEl && canWrite()) {
    const ps        = parseInt(balEl.dataset.packSize, 10) || 100;
    const newPkts   = parseFloat(balEl.value);
    const oldPkts   = parseFloat(balEl.dataset.originalPkts);
    const newSheets = Number.isFinite(newPkts) ? Math.round(newPkts * ps) : null;
    const oldSheets = Number.isFinite(oldPkts) ? Math.round(oldPkts * ps) : 0;
    if (Number.isFinite(newPkts) && newSheets !== oldSheets) {
      const delta     = newSheets - oldSheets;
      const deltaPkts = (delta / ps);
      const deltaPktsStr = Number.isInteger(deltaPkts) ? String(deltaPkts) : (+deltaPkts.toFixed(2)).toString();
      const sign  = delta > 0 ? '+' : '';
      const unitL = ps === 500 ? 'reams' : 'packets';
      const ok = await confirmDialog({
        title: 'Correct balance?',
        message: `${oldPkts.toLocaleString()} → ${newPkts.toLocaleString()} ${unitL} (${sign}${deltaPktsStr} ${unitL} · ${sign}${delta.toLocaleString()} sheets)\n\nThis writes a "correction" entry to the item's History and will NOT appear in Stock In / Stock Out reports.`,
        confirmText: 'Save correction',
      });
      if (!ok) return;
      data.current_balance = newSheets;
      // Concurrency guard: tell the server what we BELIEVED the current
      // balance was when we opened the form. If a delivery / job issuance
      // changed it since, the server rejects with 409 rather than silently
      // applying the wrong delta. Prevents the "I deducted 33 but history
      // shows 83" class of bug caused by a stale cached display.
      data.expected_balance_sheets = oldSheets;
      const notesEl = document.getElementById('inv-correction-notes');
      if (notesEl && notesEl.value.trim()) data.correction_notes = notesEl.value.trim();
    }
  }
  showSaving(true);
  try {
    await api('PUT', `/api/inventory/${id}`, data);
    await loadInventory();
    if (renamed) { try { await loadJobs(); } catch (e) { /* the job cards refresh on their own later */ } }
    closeModal(); notify(renamed ? 'Paper changed everywhere' : 'Item updated');
  } catch(e) {
    // 409 = stale balance. Show a friendly message + the actual current value
    // so the user can redo with fresh numbers. The form auto-closes; they
    // re-open and the displayed Was: will be the real one.
    if (/balance changed|409/i.test(e.message)) {
      await loadInventory();   // pull in the fresh number for next open
      const fresh = inventoryAll.find(x => x.id === id);
      const freshPs   = fresh ? packetSize(fresh.paper_type) : 100;
      const freshPkts = fresh ? (fresh.current_balance || 0) / freshPs : 0;
      const unitFresh = freshPs === 500 ? 'reams' : 'packets';
      await alertDialog({
        kind: 'warn',
        title: 'Stock changed while you were editing',
        message: `Someone (or another tab) changed this item's balance between when you opened this form and now. Current balance is ${freshPkts.toLocaleString()} ${unitFresh}. Re-open Edit and try again. No correction was applied.`,
      });
      closeModal();
    } else {
      notify('Error: ' + e.message);
    }
  }
  showSaving(false);
}

// Admin-only hard delete of an inventory item. Server blocks the delete if
// any pending-issuance jobs still reference the item; otherwise it cascades
// the full stock-transaction history. Two-step confirm because there's no
// undo button — the ledger goes with it.
async function deleteInvItem(id) {
  if (!hasPerm('inv_btn_delete')) return;
  const it = inventoryAll.find(x => x.id === id);
  if (!it) return;
  const label = `${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''}${it.brand?' · '+it.brand:''}`;
  const bal   = it.current_balance || 0;
  const ok = await confirmDialog({
    title: 'Delete this paper item?',
    message: `${label}\nCurrent balance: ${bal.toLocaleString()} sheets\n\nIt moves to the Archive (Archive → Paper Items) and leaves the Inventory list and pickers. Its stock-in / stock-out history, the reports and the jobs that used it keep it. Restore it from the Archive, or add the same paper again. Pending jobs that use this paper block the delete.`,
    danger: true,
    confirmText: 'Delete',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/inventory/${id}`);
    await loadInventory();
    notify('Item deleted');
  } catch (e) {
    notify('Delete failed: ' + e.message);
  }
  showSaving(false);
}

// Stock reasons (owner, 2026-11-11), in the owner's order - paper and offcut each have their own.
const STOCK_OUT_REASONS = {
  paper:  [['job-card', 'Job Card (pending)'], ['manual-job-card', 'Manual Job Card'], ['offcut', 'Patti'], ['proofing', 'Proofing'], ['sold', 'Sold'], ['damaged', 'Damaged'], ['adjustment', 'Adjustment']],
  offcut: [['manual-job-card', 'Manual Job Card'], ['job-card', 'Job Card (pending)'], ['proofing', 'Proofing'], ['damaged', 'Damaged'], ['adjustment', 'Adjustment']],
};
const STOCK_IN_REASONS = {
  // No Offcut reason (owner, 2026-12-12): offcut paper is an item of its own - the Offcut tick on Add Paper Item.
  paper:  [['delivery', 'Delivery'], ['return', 'Returned'], ['adjustment', 'Adjustment']],
  // Patti stock in (owner, 2026-12-12): the reason is Patti - not Left over, and no job number.
  offcut: [['patti', 'Patti'], ['adjustment', 'Adjustment']],
};
// <option>s for a paper (it.is_offcut picks the offcut list); the first one is chosen.
// "Patti" (moving paper into its Patti item, the old Offcut reason - owner, 2026-12-12) is for paper only.
function stockReasonOptionsHtml(lists, it) {
  return lists[it && it.is_offcut ? 'offcut' : 'paper'].filter(([v]) => !(v === 'offcut' && it && !isReamPaper(it.paper_type))).map(([v, l], i) => `<option value="${v}"${i === 0 ? ' selected' : ''}>${l}</option>`).join('');
}
function openInvAddStock(id) {
  const it = inventoryAll.find(x => x.id === id); if (!it) return;
  const label = `${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''}${it.brand?' · '+it.brand:''}`;
  const ps = packetSize(it.paper_type);
  const unit = packetUnitLabel(it.paper_type);
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Add Stock</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;"><b style="color:var(--text)">${esc(label)}</b><br>Current: ${(it.current_balance||0).toLocaleString()} sheets · 1 ${unit.slice(0,-1).toLowerCase()} = ${ps} sheets</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Quantity — ${unit}</label>
        <input type="number" id="stock-packets" placeholder="0" min="0" step="any" oninput="stockQtySync('packets', ${ps})">
      </div>
      <div class="form-group">
        <label class="form-label">Quantity — Sheets *</label>
        <input type="number" id="stock-qty" placeholder="0" min="1" oninput="stockQtySync('sheets', ${ps})">
      </div>
    </div>
    ${it.is_offcut ? `<div class="form-row">
      <div class="form-group"><label class="form-label">Reason</label>
        <select id="stock-reason" onchange="stockInReasonChanged()" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;">${stockReasonOptionsHtml(STOCK_IN_REASONS, it)}</select>
      </div>
    </div>` : `<div class="form-row">
      <div class="form-group"><label class="form-label">Challan No. <span style="font-weight:400;color:var(--text2);">(optional)</span></label><input type="text" id="stock-challan" placeholder="e.g. CH-2026-042"></div>
      <div class="form-group"><label class="form-label">Reason</label>
        <select id="stock-reason" onchange="stockInReasonChanged()">${stockReasonOptionsHtml(STOCK_IN_REASONS, it)}</select>
      </div>
    </div>`}
    <div id="stock-batch-wrap"></div>
    ${stockEntryDateHtml('stock-date')}
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="stock-notes" placeholder="${it.is_offcut ? 'optional' : 'e.g. Delivered by XYZ Suppliers'}"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockin" onclick="saveInvAddStock(${id})">Add</button>
    </div>
  </div>`);
  invFillBatchBox('stock-batch-wrap', id, 'in', 'stock-batch');
}
// Two-way sync in the Add Stock modal — same idea as invOpeningSync.
function stockQtySync(source, ps) {
  const packetsEl = document.getElementById('stock-packets');
  const sheetsEl  = document.getElementById('stock-qty');
  if (!packetsEl || !sheetsEl) return;
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    sheetsEl.value = isNaN(p) ? '' : Math.round(p * ps);
  } else {
    const s = parseFloat(sheetsEl.value);
    packetsEl.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  }
}
async function saveInvAddStock(id) {
  const qty = parseInt(document.getElementById('stock-qty').value, 10);
  if (!qty || qty <= 0) { await alertDialog({ title: 'Quantity must be a positive number', kind: 'warn' }); return; }
  const entryDate = await readStockEntryDate('stock-date');
  if (entryDate === false) return;
  // Offcut: no challan; a Left over names the job it came from (owner, 2026-11-21).
  const jobEl = document.getElementById('stock-job');
  const isLeftOver = !!jobEl && document.getElementById('stock-reason').value === 'left-over';
  const jobNo = isLeftOver ? String(jobEl.value || '').trim().replace(/^E-?\s*/i, '') : '';
  if (isLeftOver && !/^\d+$/.test(jobNo)) { await alertDialog({ title: 'Enter the job number', message: 'Left over: type the E-number of the job it was left over from (e.g. 1007).', kind: 'warn' }); return; }
  const data = {
    change: qty,
    entry_date: entryDate,
    reason: document.getElementById('stock-reason').value,
    notes:  document.getElementById('stock-notes').value.trim(),
    challan_no: ((document.getElementById('stock-challan') || {}).value || '').trim() || null,
    job_card: jobNo || undefined,
    // Only a delivery opens / adds to a batch; a return or adjustment counts in the 1st.
    batch: document.getElementById('stock-reason').value === 'delivery' ? (parseInt((document.getElementById('stock-batch') || {}).value, 10) || null) : null,
  };
  showSaving(true);
  try {
    await api('POST', `/api/inventory/${id}/transactions`, data);
    await loadInventory();
    closeModal(); notify(`+${qty.toLocaleString()} sheets added`);
    if (data.reason === 'delivery' && seeBtn('inv_btn_print_sticker') && hasPerm('inv_btn_print_sticker')
        && await confirmDialog({ title: 'Print stickers?', message: 'Print the stickers for this Stock In now? You can also print them later from the Batches button, the Stock In report or History.', confirmText: 'Print stickers', cancelText: 'Not now' })) {
      const list = await invBatchesOf(id);
      const n = data.batch || (list.length ? list[list.length - 1].n : 1);
      showSaving(false);
      await openInvSticker(id, n);
      return;
    }
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// Manual stock-OUT. Mirrors openInvAddStock but writes a negative change
// and offers stock-out-flavored reasons. Job Card No. is optional; if it
// matches a real job, the ledger row links to it (Stock Out report shows
// the E-<id> automatically) and a currently-pending job flips out of the
// Pending Stock queue since the store keeper has manually issued the paper.
function openInvRemoveStock(id, opts) {
  opts = opts || {};
  const it = inventoryAll.find(x => x.id === id); if (!it) return;
  const label = `${it.paper_type}${it.size?' · '+it.size:''}${it.gsm?' · '+it.gsm+'gsm':''}${it.brand?' · '+it.brand:''}`;
  const ps    = packetSize(it.paper_type);
  const unit  = packetUnitLabel(it.paper_type);
  const have  = it.current_balance || 0;
  const haveP = have / ps;
  const havePktsStr = (Number.isInteger(haveP) ? haveP : +haveP.toFixed(2)).toLocaleString();
  const preSheets = parseInt(opts.preqty, 10);
  const preSheetsVal = Number.isFinite(preSheets) && preSheets > 0 ? preSheets : '';
  const prePkts     = preSheetsVal ? (+(preSheetsVal / ps).toFixed(2)) : '';
  const preJobCard  = opts.jobCard ? String(opts.jobCard) : '';
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2 style="color:#991B1B;">Remove Stock</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;"><b style="color:var(--text)">${esc(label)}</b><br>On hand: <b style="color:#166534;">${havePktsStr} ${unit.toLowerCase()}</b> (${have.toLocaleString()} sheets) &middot; 1 ${unit.slice(0,-1).toLowerCase()} = ${ps} sheets</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Quantity — ${unit}</label>
        <input type="number" id="stockout-packets" value="${prePkts}" placeholder="0" min="0" step="any" oninput="stockOutQtySync('packets', ${ps})">
      </div>
      <div class="form-group">
        <label class="form-label">Quantity — Sheets *</label>
        <input type="number" id="stockout-qty" value="${preSheetsVal}" placeholder="0" min="1" oninput="stockOutQtySync('sheets', ${ps})">
      </div>
    </div>
    <div class="form-row">
      ${it.is_offcut ? '' /* offcuts: no Challan No. (owner, 2026-11-11) */ : '<div class="form-group"><label class="form-label">Challan No. <span style="font-weight:400;color:var(--text2);">(optional)</span></label><input type="text" id="stockout-challan" placeholder="e.g. CH-2026-042"></div>'}
      <div class="form-group"><label class="form-label">Reason</label>
        <select id="stockout-reason" onchange="stockOutReasonChanged(${id})">${stockReasonOptionsHtml(STOCK_OUT_REASONS, it)}</select>
      </div>
    </div>
    <div id="stockout-batch-wrap"></div>
    ${stockEntryDateHtml('stockout-date')}
    <div id="stockout-jobchips-wrap" style="margin-bottom:8px;"></div>
    <div id="stockout-manual-wrap" style="display:none;margin-bottom:8px;">
      <div class="form-group"><label class="form-label">Manual Job Card No.</label><input type="text" id="stockout-jobcard" value="${esc(preJobCard)}" placeholder="e.g. any offline reference — 11729, ABC-42"></div>
    </div>
    <div id="stockout-warn-wrap" style="display:none;margin-bottom:8px;">
      <div class="bulkout-warn-banner bulkout-warn-banner--over" id="stockout-warn-banner">
        <span class="split-footer-icon">&#9888;</span>
        <span id="stockout-warn-msg">Over the jobs' need — extra issuance is not allowed.</span>
        <span class="split-footer-tally" id="stockout-warn-tally"></span>
      </div>
    </div>
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="stockout-notes" placeholder="Optional details"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-delete" id="stockout-save-btn" onclick="saveInvRemoveStock(${id})">Remove</button>
    </div>
  </div>`);
  stockOutReasonChanged(id);
  invFillBatchBox('stockout-batch-wrap', id, 'out', 'stockout-batch');
}
// Live over/partial warning for the Remove Stock dialog — same banner
// style + rules as the bulk stock-out row warning. Only fires when the
// reason is Job Card (pending) with at least one chip selected and a
// non-zero sheets value that doesn't match the sum of the selected
// chips' needs. Silent in every other state.
function stockOutRecomputeWarning(itemId) {
  const wrap = document.getElementById('stockout-warn-wrap');
  const banner = document.getElementById('stockout-warn-banner');
  const msgEl = document.getElementById('stockout-warn-msg');
  const tallyEl = document.getElementById('stockout-warn-tally');
  const saveBtn = document.getElementById('stockout-save-btn');
  if (!wrap || !banner) return;
  const reasonEl = document.getElementById('stockout-reason');
  const reason = reasonEl ? reasonEl.value : '';
  const chips = document.querySelectorAll('#stockout-chips .jobchip.is-sel');
  const sheetsEl = document.getElementById('stockout-qty');
  const sheets = parseInt(sheetsEl && sheetsEl.value, 10) || 0;
  if (reason !== 'job-card' || !chips.length || sheets <= 0) {
    wrap.style.display = 'none';
    if (saveBtn) saveBtn.disabled = false;
    return;
  }
  let needSheets = 0;
  chips.forEach(c => { needSheets += parseInt(c.dataset.need, 10) || 0; });
  const diff = sheets - needSheets;
  if (diff === 0) {
    wrap.style.display = 'none';
    if (saveBtn) saveBtn.disabled = false;
    return;
  }
  const it = inventoryAll.find(x => x.id === itemId);
  const ps = it ? packetSize(it.paper_type) : 100;
  const unit = it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
  const fmt = n => { const v = n / ps; return Number.isInteger(v) ? v.toLocaleString() : (+v.toFixed(2)).toLocaleString(); };
  banner.classList.toggle('bulkout-warn-banner--over',    diff > 0);
  banner.classList.toggle('bulkout-warn-banner--partial', diff < 0);
  if (diff > 0) {
    // Over-issuance is BLOCKED now (owner rule). Save button greys
    // out with the red banner so the store keeper can't push it
    // through; they must reduce the number first.
    if (msgEl)   msgEl.textContent   = `Over by ${fmt(diff)} ${unit} — extra issuance is not allowed. Reduce to ${fmt(needSheets)} ${unit} to save.`;
    if (tallyEl) tallyEl.textContent = `Jobs need ${fmt(needSheets)} · trying to issue ${fmt(sheets)} ${unit}`;
    if (saveBtn) saveBtn.disabled = true;
  } else {
    if (msgEl)   msgEl.textContent   = `Issued: ${fmt(sheets)} / ${fmt(needSheets)} ${unit} · ${fmt(-diff)} ${unit} still pending`;
    if (tallyEl) tallyEl.textContent = `Short by ${fmt(-diff)} ${unit}`;
    if (saveBtn) saveBtn.disabled = false;
  }
  wrap.style.display = '';
}
function stockOutQtySync(source, ps) {
  const packetsEl = document.getElementById('stockout-packets');
  const sheetsEl  = document.getElementById('stockout-qty');
  if (!packetsEl || !sheetsEl) return;
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    sheetsEl.value = isNaN(p) ? '' : Math.round(p * ps);
  } else {
    const s = parseFloat(sheetsEl.value);
    packetsEl.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  }
  const it = sheetsEl.dataset.itemId ? inventoryAll.find(x => x.id === parseInt(sheetsEl.dataset.itemId, 10)) : null;
  stockOutRecomputeWarning(it ? it.id : (window._stockOutItemId || 0));
}
function stockOutReasonChanged(itemId) {
  const reason = document.getElementById('stockout-reason').value;
  const chipsWrap = document.getElementById('stockout-jobchips-wrap');
  const manualWrap = document.getElementById('stockout-manual-wrap');
  if (!chipsWrap || !manualWrap) return;
  window._stockOutItemId = itemId;   // remembered so stockOutQtySync can recompute the warning
  if (reason === 'job-card') {
    chipsWrap.style.display = '';
    manualWrap.style.display = 'none';
    stockOutLoadPendingChips(itemId);
  } else if (reason === 'manual-job-card' || reason === 'adjustment') {
    // Adjustment gets the field too — a store keeper correcting a balance
    // against a specific (often offline) job card needs somewhere to
    // record that reference; it used to only exist for Manual Job Card
    // and got silently dropped if typed anywhere else.
    chipsWrap.style.display = 'none';
    manualWrap.style.display = '';
  } else {
    chipsWrap.style.display = 'none';
    manualWrap.style.display = 'none';
  }
  stockOutRecomputeWarning(itemId);
}
function stockOutLoadPendingChips(itemId) {
  const wrap = document.getElementById('stockout-jobchips-wrap');
  if (!wrap) return;
  const it = inventoryAll.find(x => x.id === itemId);
  if (!it) { wrap.innerHTML = ''; return; }
  const key = paperGroupKey(it);
  const ps = packetSize(it.paper_type);
  const unit = packetUnitLabel(it.paper_type);
  // Includes 2nd-paper (secondary) matches — see pendingJobChipsForGroup.
  const candidates = pendingJobChipsForGroup(key);
  if (!candidates.length) {
    wrap.innerHTML = '<div style="font-size:12px;color:var(--text3);padding:4px 0;">No pending jobs for this paper group</div>';
    return;
  }
  wrap.innerHTML = '<div style="font-size:11px;font-weight:600;color:var(--text2);margin-bottom:4px;">Select pending job(s):</div><div id="stockout-chips" style="display:flex;flex-wrap:wrap;gap:6px;">' +
    candidates.map(c => {
      const need = c.needSheets;
      // Fractional-preserving packet display — Math.ceil was rounding
      // a 1.5-packet partial-issued remainder up to 2 in the chip and
      // tooltip, which mismatched the "1.5 packets needed" callout on
      // the tile. Now shows 1.5 as 1.5 and any integer as an integer.
      const needPktsRaw = ps ? (need / ps) : 0;
      const needPkts = Number.isInteger(needPktsRaw) ? needPktsRaw : +needPktsRaw.toFixed(2);
      return `<button type="button" class="jobchip" data-jobid="${c.jobId}" data-need="${need}" data-source="${c.source}" data-topupid="${esc(c.topupId || '')}"
        onclick="stockOutToggleChip(this, ${ps})"
        title="${esc(c.label)} · ${needPkts} ${unit} needed${c.source === 'secondary' ? ' (2nd paper)' : c.source === 'third' ? ' (3rd paper)' : ''}"
        style="padding:5px 10px;border:1.5px solid var(--border);border-radius:999px;background:#fff;color:var(--text);font-size:12px;font-weight:600;cursor:pointer;">${esc(c.label)} (${needPkts} ${unit.toLowerCase()})</button>`;
    }).join('') + '</div>';
}
function stockOutToggleChip(chip, ps) {
  const sel = !chip.classList.contains('is-sel');
  chip.classList.toggle('is-sel', sel);
  if (sel) { chip.style.background = '#166534'; chip.style.color = '#fff'; chip.style.borderColor = '#166534'; }
  else { chip.style.background = '#fff'; chip.style.color = 'var(--text)'; chip.style.borderColor = 'var(--border)'; }
  let totalSheets = 0;
  document.querySelectorAll('#stockout-chips .jobchip.is-sel').forEach(c => {
    totalSheets += parseInt(c.dataset.need, 10) || 0;
  });
  if (totalSheets > 0) {
    const packetsEl = document.getElementById('stockout-packets');
    const sheetsEl = document.getElementById('stockout-qty');
    if (sheetsEl) sheetsEl.value = totalSheets;
    if (packetsEl) packetsEl.value = +(totalSheets / ps).toFixed(2);
  }
  stockOutRecomputeWarning(window._stockOutItemId || 0);
}
async function saveInvRemoveStock(id) {
  const it = inventoryAll.find(x => x.id === id);
  const qty = parseInt(document.getElementById('stockout-qty').value, 10);
  if (!qty || qty <= 0) { await alertDialog({ title: 'Quantity must be a positive number', kind: 'warn' }); return; }
  const have = it ? (it.current_balance || 0) : 0;
  if (qty > have) { await alertDialog({ title: 'Not enough stock', message: `On hand is ${have.toLocaleString()} sheets. Requested ${qty.toLocaleString()}. Reconcile the count first (Edit → Adjust by).`, kind: 'warn' }); return; }
  const reason = document.getElementById('stockout-reason').value;
  const challanNo = ((document.getElementById('stockout-challan') || {}).value || '').trim() || null;
  const entryDate = await readStockEntryDate('stockout-date');
  if (entryDate === false) return;
  const notes = document.getElementById('stockout-notes').value.trim();
  const batch = invBatchPicked(document.getElementById('stockout-batch'));
  const batchShort = invBatchShort(id, batch, qty);
  if (batchShort) { await alertDialog({ title: 'Not enough in that batch', message: batchShort, kind: 'warn' }); return; }

  // Job Card (pending) reason — route through /api/jobs/:id/issue-stock
  // per selected chip, mirroring the bulk-out job-card branch. This
  // guarantees challan_no is saved on the job-consumed row (the manual
  // /api/inventory/:id/transactions path only linked the FIRST chip
  // because job_card was a comma-joined string — over-issues, offcuts,
  // and multi-chip issuance all fell through the cracks there).
  if (reason === 'job-card') {
    const selected = [...document.querySelectorAll('#stockout-chips .jobchip.is-sel')].map(c => ({
      jobId: parseInt(c.dataset.jobid, 10),
      needSheets: parseInt(c.dataset.need, 10) || 0,
      source: c.dataset.source || 'primary',
      topupId: c.dataset.topupid || null,
    })).filter(j => Number.isFinite(j.jobId));
    if (!selected.length) { await alertDialog({ title: 'Pick at least one pending job', message: 'Tick one or more pending-stock jobs for this paper — or switch the reason to Manual Job Card.', kind: 'warn' }); return; }
    // Pre-submit over-issue confirm — mirrors the bulk-out flow: LAST
    // selected chip absorbs whatever's left over, so only that one can
    // exceed its need. Fire one dialog if it will.
    let remaining = qty;
    const overageWarnings = [];
    const ps = it ? packetSize(it.paper_type) : 100;
    const unit = it ? packetUnitLabel(it.paper_type).toLowerCase() : 'packets';
    for (let ji = 0; ji < selected.length; ji++) {
      const j = selected[ji];
      if (remaining <= 0) break;
      const isLast = (ji === selected.length - 1);
      const share = isLast ? remaining : Math.min(remaining, j.needSheets);
      if (share > j.needSheets) {
        const over = share - j.needSheets;
        const overPk = over / ps;
        overageWarnings.push(`E-${j.jobId}: +${(Number.isInteger(overPk) ? overPk : +overPk.toFixed(2)).toLocaleString()} ${unit}`);
      }
      remaining -= share;
    }
    // Over a job's need is a stop (the server refuses over-issue) - owner, 2026-10-13.
    if (overageWarnings.length) {
      await alertDialog({
        title: 'More than the jobs need',
        message: `Extra issuance is not allowed. Reduce the quantity to what these jobs need:\n\n${overageWarnings.join('\n')}`,
        kind: 'warn',
      });
      return;
    }

    showSaving(true);
    let flipped = 0, partials = 0, errored = 0, topupsApproved = 0;
    const _bpool = new Map();   // the typed batch amounts, shared out job by job
    remaining = qty;
    try {
      for (let ji = 0; ji < selected.length; ji++) {
        const j = selected[ji];
        if (remaining <= 0) break;
        const isLast = (ji === selected.length - 1);
        const share = isLast ? remaining : Math.min(remaining, j.needSheets);
        if (share <= 0) continue;
        try {
          // A TOP-UP chip is approved through the top-up route, like Stock
          // Out (Bulk) and Pending Stock do (owner, 2026-10-13: it was sent as
          // a normal issue and failed on jobs already issued).
          const result = (j.source === 'topup' && j.topupId)
            ? await api('POST', `/api/jobs/${j.jobId}/packets-topup/${encodeURIComponent(j.topupId)}/approve`, {
                splits: [{ item_id: id, sheets: share, batch: invBatchCarve(_bpool, id, batch, share) }], challan_no: challanNo, entry_date: entryDate,
              })
            : await api('POST', `/api/jobs/${j.jobId}/issue-stock`, {
                splits: [{ item_id: id, sheets: share, batch: invBatchCarve(_bpool, id, batch, share) }],
                challan_no: challanNo,
                entry_date: entryDate,
                source: j.source || 'primary',
              });
          remaining -= share;
          if (j.source === 'topup') topupsApproved++;
          else if (result && result.issuance_status === 'issued' && !(result.particulars && result.particulars.partial_pending_sheets)) flipped++;
          else if (result && result.particulars && result.particulars.partial_pending_sheets) partials++;
        } catch (e) { console.error('Issue for E-' + j.jobId + ' failed:', e); errored++; }
      }
      await loadInventory();
      await loadJobs();
      closeModal();
      render();
      const bits = [];
      if (flipped) bits.push(`${flipped} job${flipped === 1 ? '' : 's'} fully issued`);
      if (partials) bits.push(`${partials} partial`);
      if (topupsApproved) bits.push(`${topupsApproved} top-up${topupsApproved === 1 ? '' : 's'} approved`);
      if (errored)  bits.push(`${errored} failed`);
      notify(`−${qty.toLocaleString()} sheets removed${bits.length ? ' · ' + bits.join(', ') : ''}`);
    } catch(e) { notify('Error: ' + e.message); }
    showSaving(false);
    return;
  }

  // Manual Job Card / Sold / Damaged / Offcut / Adjustment — plain
  // inventory transaction. Manual Job Card and Adjustment both expose the
  // Job Card No. field (see stockOutReasonChanged) — its value is sent as
  // job_card so the server links it to a real job when the reference
  // resolves to one, or records it in the ledger notes otherwise.
  let jobCard = null;
  if (reason === 'manual-job-card' || reason === 'adjustment') {
    jobCard = (document.getElementById('stockout-jobcard').value || '').trim() || null;
  }
  const mjcWarn = jobCard ? manualJobCardWarning(jobCard, id) : '';
  if (mjcWarn && !(await confirmDialog({ title: 'This will not issue the job', message: mjcWarn, confirmText: 'Save as Manual Job Card anyway' }))) return;
  const data = {
    change: -qty,
    reason: reason,
    notes,
    job_card: jobCard,
    challan_no: challanNo,
    entry_date: entryDate,
    batch,
  };
  showSaving(true);
  try {
    const result = await api('POST', `/api/inventory/${id}/transactions`, data);
    await loadInventory();
    if (result && (result.job_flipped || result.job_fully_issued || result.job_partial_remaining || result.linked_job_id)) {
      await loadJobs();
    }
    closeModal();
    render();
    let tail = '';
    if (result && result.job_fully_issued && result.linked_job_id) tail = ` · Job E-${result.linked_job_id} fully issued (out of Pending Stock)`;
    else if (result && result.job_partial_remaining) tail = ` · Job E-${result.linked_job_id} partial — ${result.job_partial_remaining.toLocaleString()} sheets still needed`;
    notify(`−${qty.toLocaleString()} sheets removed${tail}`);
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// A Manual Job Card (or Adjustment) entry whose Job Card No. is an app job
// still waiting in Pending Stock takes the paper out of stock but does NOT
// issue that job - it stays in Pending Stock and a later issue takes paper
// again (owner, 2026-10-13, E-1039). Returns the warning text, or ''.
function manualJobCardWarning(ref, itemId) {
  const m = String(ref || '').trim().match(/^E?-?\s*(\d+)$/i);
  if (!m) return '';
  const j = (jobs || []).find(x => x && x.id === parseInt(m[1], 10));
  if (!j || !isPendingIssuance(j)) return '';
  const lbl = it => it ? [it.paper_type, it.size, it.gsm ? it.gsm + 'gsm' : '', it.is_offcut ? 'offcut' : ''].filter(Boolean).join(' ') : 'no paper set';
  const grp = it => it ? [it.paper_type || '', it.size || '', String(it.gsm || ''), !!it.is_offcut].join('|') : '';
  const jobPaper = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const pick = inventoryAll.find(i => i.id === itemId);
  const other = jobPaper && pick && grp(jobPaper) !== grp(pick);
  return `E-${j.id} (${j.name}) is an app job waiting in Pending Stock for ${lbl(jobPaper)}.\n\n`
    + `A Manual Job Card entry takes the paper out of stock but does NOT issue this job - it stays in Pending Stock, and issuing it later takes paper again.\n\n`
    + `To issue it, use the reason "Job Card (pending)".`
    + (other ? `\n\nAlso: you picked ${lbl(pick)}, but its job card says ${lbl(jobPaper)}. If that is the paper it really uses, change the paper on the job card first.` : '');
}

