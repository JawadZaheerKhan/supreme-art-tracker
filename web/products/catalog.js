// ── Products tab (finance feature) ────────────────────────
// Replaces the old "Product Rate" Reports card. Groups every job in
// memory by product name (same case-insensitive key productRateFor()
// already uses, so a tile's Rate edit lands on exactly the row that
// feeds effectiveRate() for that name — no separate aliasing/normalizing
// scheme). Each tile shows Jobs / Cartons shipped / Revenue (shipped
// cartons × each job's own effective rate) / Avg Rate, with the default
// Rate editable inline for delivery_write holders. Click a tile for its
// full shipment history across every job with that name.
let productsFilter = loadPersistedFilters('products', { search: '', code: '', company: '', type: '', dateRange: '', dfrom: '', dto: '', noRate: false });
// "No rate" filter (owner, 2026-11-21): products with no Rate saved on their tile (none, or 0).
function productSavedRate(g) {
  const row = productRateRow(g.key);
  const v = row ? Number(row.rate) : null;
  return Number.isFinite(v) && v > 0 ? v : null;
}
function toggleProductsNoRate() {
  productsFilter.noRate = !productsFilter.noRate;
  _persistProductsFilter();
  refilterProductsGrid();
}
let __productGroupsAll = [];
let __productGroupsCache = [];
let productSpecials = [];

// Syrup/Susp/Tab/Caps/Labels/Leaflets/Sachet/Sticker — Hamza's actual
// product categories, detected as whole tokens in the product name so
// "cap" doesn't false-match inside another word. Purely a display/filter
// convenience; never stored.
function detectProductType(name) {
  const tokens = String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (tokens.some(t => t === 'syrup' || t === 'syrups')) return 'Syrup';
  if (tokens.some(t => t === 'susp' || t === 'suspension' || t === 'suspensions')) return 'Susp';
  if (tokens.some(t => t === 'tab' || t === 'tabs' || t === 'tablet' || t === 'tablets')) return 'Tab';
  if (tokens.some(t => t === 'cap' || t === 'caps' || t === 'capsule' || t === 'capsules')) return 'Caps';
  if (tokens.some(t => t === 'label' || t === 'labels')) return 'Labels';
  if (tokens.some(t => t === 'leaflet' || t === 'leaflets')) return 'Leaflets';
  if (tokens.some(t => t === 'sachet' || t === 'sachets')) return 'Sachet';
  if (tokens.some(t => t === 'sticker' || t === 'stickers')) return 'Sticker';
  return '';
}
// Date filter scopes which JOBS contribute to each product's totals — a
// job outside the window is skipped entirely (same as it never existed
// for this tile), rather than filtering product tiles by some aggregate
// date. Anchored on the Delivered stamp when there is one, falling back
// to the job's created date so a not-yet-delivered job can still be
// scoped by "This month" etc.
// Resolves a job's own name to the product it should group under: its own
// name, unless an alias row (added via a tile's "+" button) folds it into
// a different product's canonical name. Returns { key, name } — key is
// what groups are keyed by (lowercase), name is the display name (the
// canonical product's own name when aliased, so every folded-in job shows
// under one consistent title rather than its own, possibly-different one).
function resolveProductKey(jobName) {
  const own = prodKey(jobName);
  const aliasRow = byProdKey(productAliases, 'alias').get(own);
  const r = aliasRow
    ? { key: prodKey(aliasRow.canonical), name: String(aliasRow.canonical || '').trim() }
    : { key: own, name: String(jobName || '').trim() };
  if (_pnNames.has(r.key)) r.name = _pnNames.get(r.key);   // the name set on the tile
  return r;
}
function buildProductGroups() {
  const bounds = resolveDateFilterBounds(productsFilter.dateRange, productsFilter.dfrom, productsFilter.dto);
  const groups = new Map();
  for (const j of (jobs || [])) {
    const name = String(j.name || '').trim();
    if (!name) continue;
    if (bounds) {
      const anchor = jobDeliveredAnchorMs(j) ?? (j.created_at ? new Date(j.created_at).getTime() : null);
      if (anchor === null) continue;
      if (bounds.from !== null && anchor < bounds.from) continue;
      if (bounds.to   !== null && anchor > bounds.to)   continue;
    }
    const resolved = resolveProductKey(name);
    const key = resolved.key;
    if (!groups.has(key)) {
      groups.set(key, { key, name: resolved.name, companies: new Set(), jobs: [], cartons: 0, revenue: 0, type: detectProductType(resolved.name) });
    }
    const g = groups.get(key);
    if (j.client) g.companies.add(companyNameOf(j.client));   // the Company Settings name (owner, 2026-11-14)
    g.jobs.push(j);
    const shipped = totalDeliveredCartons(j);
    g.cartons += shipped;
    for (const d of (Array.isArray(j.deliveries) ? j.deliveries : [])) {
      const p = shipmentPricing(j, d);
      const c = parseFloat(d && d.cartons) || 0;
      if (p.rate !== null && c > 0) g.revenue += c * p.rate;
    }
  }
  // Products added without a job card (owner, 2026-11-23): a tile with no jobs (red) - by the date it was added when a
  // date filter is on. Every tile carries its saved details (company, code, colours, UPS) when it has them.
  for (const pm0 of (productsMaster || [])) {
    if (!pm0 || !pm0.key) continue;
    const pm = { ...pm0, key: prodKey(pm0.key) };
    if (!groups.has(pm.key)) {
      if (bounds) {
        const at = pm.created_at ? new Date(pm.created_at).getTime() : null;
        if (at === null || (bounds.from !== null && at < bounds.from) || (bounds.to !== null && at > bounds.to)) continue;
      }
      const nm = _pnNames.get(pm.key) || pm.name;
      groups.set(pm.key, { key: pm.key, name: nm, companies: new Set(), jobs: [], cartons: 0, revenue: 0, type: detectProductType(nm) });
    }
    const g = groups.get(pm.key);
    g.master = pm;
    if (pm.company) g.companies.add(companyNameOf(pm.company));
  }
  return [...groups.values()];
}
// ── Products tab: Products / Plates / Dies (owner, 2026-12-03) ─────────
// Plates: every plate in use, by company and product (the blank plates stay in the Store). Dies: each die - size,
// supplier, brand - and the products it cuts (current, or old after a design change).
let productsSub = (() => { try { return ['products', 'plates', 'dies'].includes(localStorage.getItem('sa_products_sub')) ? localStorage.getItem('sa_products_sub') : 'products'; } catch (e) { return 'products'; } })();
let diesData = null, platesAll = null, diesLoading = false, platesLoading = false;
const productsSubPanel = { q: '', company: '' };
function setProductsSub(s) {
  productsSub = s;
  try { localStorage.setItem('sa_products_sub', s); } catch (e) { /* private mode */ }
  productsSubPanel.q = ''; productsSubPanel.company = '';
  renderProductsTab();
}
async function loadDies(force) {
  if (diesLoading || (diesData && !force)) return;
  diesLoading = true;
  try { diesData = await api('GET', '/api/dies'); } catch (e) { diesData = diesData || { dies: [], links: [] }; }
  diesLoading = false;
}
async function loadPlatesAll(force) {
  if (platesLoading || (platesAll && !force)) return;
  platesLoading = true;
  try { platesAll = await api('GET', '/api/plates/all'); } catch (e) { platesAll = platesAll || []; }
  platesLoading = false;
}
// A product's dies: current first, then old.
// Owner, 2026-12-21: this rebuilt the die-by-id Map on every call and scanned
// every link - called once per product tile, so a Products tab with hundreds
// of tiles paid die.length x tiles work. Build the die-by-id Map lazily
// and look up each product's links through _dlByKey.
let _diesById = null, _diesByIdSrc = null;
function _ensureDiesById() {
  const ds = diesData && Array.isArray(diesData.dies) ? diesData.dies : null;
  if (_diesByIdSrc === ds) return _diesById;
  _diesById = new Map();
  for (const d of (ds || [])) if (d && d.id != null) _diesById.set(d.id, d);
  _diesByIdSrc = ds;
  return _diesById;
}
function productDiesOf(key) {
  if (!diesData) return [];
  const byId = _ensureDiesById();
  const links = _ensureDlByKey().get(prodKey(key)) || [];
  return links.filter(l => byId.has(l.die_id)).map(l => ({ ...byId.get(l.die_id), link: l }))
    .sort((a, b) => (a.link.status === 'current' ? 0 : 1) - (b.link.status === 'current' ? 0 : 1));
}
// The product's plate size, set in its Plates window (owner, 2026-12-03).
function productPlateSizeOf(key) { const pm = typeof productMasterOf === 'function' ? productMasterOf(key) : null; return String((pm && pm.plate_colors && pm.plate_colors.__size) || ''); }
function productCompanyOf(g) { if (!g) return ''; if (g.master && g.master.company) return String(g.master.company); for (const c of (g.companies || [])) if (c) return String(c); return ''; }
// A die is its size and the products it cuts (owner, 2026-12-10: no supplier / brand).
function dieLabel(d) { return String((d && d.size) || ''); }
// Search text with spaces and x / × / * ignored, so "120x45" finds "120 x 45 mm".
function dieSearchNorm(v) { return String(v || '').toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, ''); }
function renderProductsSubtabs() {
  const el = document.getElementById('products-subtabs');
  if (!el) return;
  el.innerHTML = [['products', 'Products'], ['plates', 'Plates'], ['dies', 'Dies']]
    .map(([k, l]) => `<button class="tab ${productsSub === k ? 'active' : ''}" onclick="setProductsSub('${k}')">${l}</button>`).join('');
  const onProducts = productsSub === 'products';
  // The grid keeps its own layout (display: grid - clearing it made every tile a full-width row, 2026-12-04).
  const tb = document.getElementById('products-toolbar'); if (tb) tb.style.display = onProducts ? '' : 'none';
  const gr = document.getElementById('products-grid'); if (gr) gr.style.display = onProducts ? 'grid' : 'none';
  if (!onProducts) productsPagerHide();   // products-paging.js
  const panel = document.getElementById('products-sub-panel');
  if (panel) panel.style.display = onProducts ? 'none' : '';
}
function productsSubFilterBar(placeholder, extra) {
  const companies = [...new Set((__productGroupsAll || []).flatMap(g => [...(g.companies || [])]).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return `<div class="toolbar" style="margin-bottom:10px;">
    <div class="search-wrap"><input type="text" id="psub-q" placeholder="${esc(placeholder)}" value="${esc(productsSubPanel.q)}" oninput="productsSubPanel.q=this.value; renderProductsSubPanel(true)"><span class="search-icon">&#128269;</span></div>
    <select class="filter" onchange="productsSubPanel.company=this.value; renderProductsSubPanel()"><option value="">All companies</option>${companies.map(c => `<option value="${esc(c)}" ${productsSubPanel.company === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    ${extra || ''}
  </div>`;
}
// The group (tile) of a product key, for its windows (Plates, Details) - added to the tile list if it is not there.
function productGroupIndex(key) {
  let i = (__productGroupsCache || []).findIndex(g => g.key === key);
  if (i >= 0) return i;
  const g = (__productGroupsAll || []).find(x => x.key === key);
  if (!g) return -1;
  __productGroupsCache.push(g);
  return __productGroupsCache.length - 1;
}
function openProductPlatesByKey(key) { const i = productGroupIndex(key); if (i >= 0) openProductPlates(i); }
async function renderProductsSubPanel(keepFocus) {
  const panel = document.getElementById('products-sub-panel');
  if (!panel || productsSub === 'products') return;
  if (productsSub === 'plates' && !platesAll) { panel.innerHTML = '<div class="empty" style="padding:30px;">Loading plates…</div>'; await loadPlatesAll(); }
  if (productsSub === 'dies' && !diesData) { panel.innerHTML = '<div class="empty" style="padding:30px;">Loading dies…</div>'; await loadDies(); }
  renderKeepingFocus(panel, productsSub === 'plates' ? platesPanelHtml() : diesPanelHtml());   // the search box stays while typing
  if (keepFocus) refocusIfLost('psub-q');
}
// Plates: the plates in use of every product, by company - the totals of one company or the whole company.
function platesPanelHtml() {
  const groups = new Map((__productGroupsAll || []).map(g => [g.key, g]));
  const byProduct = new Map();
  for (const p of platesAll || []) {
    const key = productOfName(p.product_name || p.product_key).key || p.product_key;
    if (!byProduct.has(key)) byProduct.set(key, []);
    byProduct.get(key).push(p);
  }
  // A product whose job went past CTP has its plates even when CTP never recorded them at the Station (owner,
  // 2026-12-03: "5 colours so 5 plates, inside leaflet so 6") - the set from its No. of Colors / Inside Leaflet, the
  // same as its Plates window. Plates CTP recorded (or entered by hand) win. A new product with no job: none.
  const pastCtp = j => j && !j.deleted_at && ((j.stage_index || 0) >= 1 || (j.stages && j.stages[0] && j.stages[0].status === 'done'));
  let noColors = 0;
  for (const g of (__productGroupsAll || [])) {
    if (byProduct.has(g.key)) continue;
    const done = (g.jobs || []).filter(pastCtp);
    if (!done.length) continue;
    const slots = productPlateSlots(g.key, g.jobs);
    if (!slots.length) { noColors++; continue; }
    const lastJob = done.slice().sort((a, b) => b.id - a.id)[0];
    const at = (lastJob.stages && lastJob.stages[0] && lastJob.stages[0].at) || lastJob.dateissued || '';
    byProduct.set(g.key, slots.map(x => ({ product_key: g.key, product_name: g.name, color_name: x.name ? `${x.slot} · ${x.name}` : x.slot, size_name: productPlateSizeOf(g.key), made_at: at, made_job_id: lastJob.id, fromColors: true })));
  }
  const q = productsSubPanel.q.trim().toLowerCase(), co = productsSubPanel.company.toLowerCase();
  const rows = [...byProduct.entries()].map(([key, list]) => {
    const g = groups.get(key);
    const company = productCompanyOf(g);
    const last = list.reduce((a, p) => (!a || new Date(p.made_at) > new Date(a.made_at)) ? p : a, null);
    return { key, name: (g && g.name) || list[0].product_name || key, company, list, last, fromColors: !!list[0].fromColors, sizes: [...new Set(list.map(p => p.size_name).filter(Boolean))] };
  }).filter(r => (!q || r.name.toLowerCase().includes(q) || r.company.toLowerCase().includes(q)) && (!co || r.company.toLowerCase() === co));
  const total = rows.reduce((a, r) => a + r.list.length, 0);
  const byCo = new Map();
  for (const r of rows) { const c = r.company || '(no company)'; if (!byCo.has(c)) byCo.set(c, []); byCo.get(c).push(r); }
  const cos = [...byCo.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }));
  const th = l => `<th style="text-align:left;padding:6px 8px;">${l}</th>`;
  const head = `<div style="display:flex;gap:18px;flex-wrap:wrap;align-items:baseline;margin:0 0 10px;font-size:13px;">
      <span><b style="font-size:20px;">${total.toLocaleString()}</b> plates</span><span><b>${rows.length.toLocaleString()}</b> products</span><span><b>${cos.length}</b> ${cos.length === 1 ? 'company' : 'companies'}</span>
      <span style="color:var(--text2);font-size:12px;">Every product whose job went past CTP: its No. of Colors (+1 for Inside Leaflet), or the plates CTP recorded. New products with no job have none. Blank plates are in the Store.</span></div>${noColors ? `<div style="font-size:12px;color:#b45309;margin:-4px 0 10px;">&#9888; ${noColors} printed product${noColors === 1 ? ' has' : 's have'} no No. of Colors on the product or its jobs - not counted.</div>` : ''}`;
  if (!rows.length) return productsSubFilterBar('Search product or company...') + head + `<div class="empty" style="padding:30px;">${byProduct.size ? 'No product matches.' : 'No product with a job past CTP yet.'}</div>`;
  return productsSubFilterBar('Search product or company...') + head + cos.map(([c, list]) => `
    <div style="margin-bottom:14px;border:1px solid var(--border);border-radius:10px;background:#fff;overflow:hidden;">
      <div style="padding:8px 12px;background:var(--bg2);font-weight:800;display:flex;justify-content:space-between;"><span>${esc(c)}</span><span>${(n => n.toLocaleString() + (n === 1 ? ' plate' : ' plates'))(list.reduce((a, r) => a + r.list.length, 0))} &middot; ${list.length} product${list.length === 1 ? '' : 's'}</span></div>
      <div class="report-scroll-wrap" style="min-height:0;"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;">
        <thead><tr>${th('Product')}${th('Plates')}${th('Colours')}${th('Plate size')}${th('Last made / job')}</tr></thead>
        <tbody>${list.sort((a, b) => a.name.localeCompare(b.name)).map(r => `<tr style="cursor:pointer;" onclick="openProductPlatesByKey('${esc(r.key).replace(/'/g, '&#39;')}')" title="Open its plates">
          <td style="padding:5px 8px;font-weight:700;">${esc(r.name)}</td>
          <td style="padding:5px 8px;font-weight:800;" title="${r.fromColors ? 'From its No. of Colors / Inside Leaflet' : 'Recorded at the CTP Station / entered by hand'}">${r.list.length}${r.fromColors ? '' : ' <span style="font-size:10px;color:#15803d;">&#10004; CTP</span>'}</td>
          <td style="padding:5px 8px;">${r.list.map(p => esc(p.color_name)).join(', ')}</td>
          <td style="padding:5px 8px;">${esc(r.sizes.join(', ')) || '&mdash;'}</td>
          <td style="padding:5px 8px;white-space:nowrap;">${r.last ? esc(fmtDMY(r.last.made_at)) + (r.last.made_job_id ? ' &middot; E-' + r.last.made_job_id : '') : '&mdash;'}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>`).join('');
}
// Dies: each die and the products it cuts.
function diesPanelHtml() {
  const can = seeBtn('die_btn_edit');
  const q = productsSubPanel.q.trim().toLowerCase(), co = productsSubPanel.company.toLowerCase();
  const groups = new Map((__productGroupsAll || []).map(g => [g.key, g]));
  const coOf = key => productCompanyOf(groups.get(key)).toLowerCase();
  const linksOf = id => diesData.links.filter(l => l.die_id === id);
  const list = diesData.dies.filter(d => {
    const ls = linksOf(d.id);
    if (co && !ls.some(l => coOf(l.product_key) === co)) return false;
    if (!q) return true;
    const nq = dieSearchNorm(q);
    return dieSearchNorm(d.size).includes(nq) || ls.some(l => dieSearchNorm(l.product_name || l.product_key).includes(nq) || dieSearchNorm((groups.get(l.product_key) || {}).name).includes(nq));
  });
  const chip = (d, l) => `<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;margin:2px;border-radius:999px;font-size:12px;${l.status === 'current' ? 'background:#e0f2fe;color:#075985;font-weight:700;' : 'background:#f1f5f9;color:#64748b;text-decoration:line-through;'}" title="${l.status === 'current' ? 'In use' : 'Old - not used since ' + esc(fmtDMY(l.old_at || ''))}">${esc(l.product_name || l.product_key)}${l.status === 'old' ? ' (old)' : ''}${can ? ` <button type="button" onclick="openDieLinkMenu(${d.id}, '${esc(l.product_key).replace(/'/g, '&#39;')}')" title="Old / current / remove" style="border:none;background:none;padding:0 2px;cursor:pointer;color:inherit;">&#8942;</button>` : ''}</span>`;
  const newBtn = can ? `<button class="btn btn-primary" onclick="openDieModal()">+ New Die</button>` : '';
  const head = `<div style="font-size:13px;margin:0 0 10px;"><b style="font-size:20px;">${diesData.dies.length}</b> dies <span style="color:var(--text2);font-size:12px;margin-left:10px;">One die can cut many products of the same size. An artwork change keeps the same die unless you change it.</span></div>`;
  return productsSubFilterBar('Search die size or product...', newBtn) + head + (list.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;">${list.map(d => {
    const ls = linksOf(d.id).sort((a, b) => (a.status === 'current' ? 0 : 1) - (b.status === 'current' ? 0 : 1));
    const cur = ls.filter(l => l.status === 'current').length;
    return `<div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:#fff;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
        <div><div style="font-weight:800;font-size:15px;">${esc(d.size)}</div>
          ${d.notes ? `<div style="font-size:12px;margin-top:2px;">${esc(d.notes)}</div>` : ''}</div>
        ${can ? `<span style="white-space:nowrap;"><button class="btn btn-sm" onclick="openDieModal(${d.id})" title="Edit">Edit</button> <button class="btn btn-sm bf-delete" onclick="deleteDie(${d.id})" title="Remove this die">&times;</button></span>` : ''}
      </div>
      <div style="margin-top:8px;font-size:11px;color:var(--text3);text-transform:uppercase;">${cur} product${cur === 1 ? '' : 's'}${ls.length > cur ? ` &middot; ${ls.length - cur} old` : ''}</div>
      <div style="margin-top:2px;">${ls.map(l => chip(d, l)).join('') || '<span style="color:var(--text3);font-size:12px;">No product linked yet</span>'}</div>
      ${can ? `<button class="btn btn-sm" style="margin-top:8px;" onclick="openDieModal(${d.id})">Products&hellip;</button>` : ''}
    </div>`;
  }).join('')}</div>` : `<div class="empty" style="padding:30px;">${diesData.dies.length ? 'No die matches.' : (can ? 'No dies yet - + New Die adds one.' : 'No dies yet.')}</div>`);
}
// The New / Edit Die form: its size and the products it cuts, picked from the product list (owner, 2026-12-10).
let dieEditSel = new Map();   // product key -> name, while the form is open
function dieProductChoices() {
  const seen = new Map();
  for (const g of (__productGroupsAll || [])) if (g && g.key && !seen.has(g.key)) seen.set(g.key, { key: g.key, name: g.name || g.key, company: productCompanyOf(g) });
  for (const [k, n] of dieEditSel) if (!seen.has(k)) seen.set(k, { key: k, name: n, company: '' });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}
function renderDieProductPicker() {
  const chips = document.getElementById('die-prod-chips'), box = document.getElementById('die-prod-list');
  if (!chips || !box) return;
  const kq = v => esc(v).replace(/'/g, '&#39;');
  chips.innerHTML = dieEditSel.size ? [...dieEditSel.entries()].map(([k, n]) => `<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;margin:2px;border-radius:999px;font-size:12px;background:#e0f2fe;color:#075985;font-weight:700;">${esc(n)} <button type="button" onclick="toggleDieProduct('${kq(k)}')" title="Take off" style="border:none;background:none;padding:0 2px;cursor:pointer;color:inherit;">&times;</button></span>`).join('')
    : '<span style="color:var(--text3);font-size:12px;">No product picked yet</span>';
  const q = dieSearchNorm((document.getElementById('die-prod-q') || {}).value);
  const all = dieProductChoices().filter(p => !q || dieSearchNorm(p.name).includes(q) || dieSearchNorm(p.company).includes(q));
  const shown = all.slice(0, 150);
  box.innerHTML = shown.length ? shown.map(p => `<label style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-bottom:1px solid var(--border);cursor:pointer;font-size:13px;">
      <input type="checkbox" ${dieEditSel.has(p.key) ? 'checked' : ''} onchange="toggleDieProduct('${kq(p.key)}')">
      <span style="flex:1;min-width:0;">${esc(p.name)}</span>${p.company ? `<span style="color:var(--text3);font-size:11px;">${esc(p.company)}</span>` : ''}</label>`).join('')
      + (all.length > shown.length ? `<div style="padding:6px 8px;font-size:12px;color:var(--text3);">${all.length - shown.length} more - type to narrow it down</div>` : '')
    : '<div style="padding:10px;font-size:12px;color:var(--text3);">No product matches.</div>';
}
function toggleDieProduct(key) {
  if (dieEditSel.has(key)) dieEditSel.delete(key);
  else { const p = dieProductChoices().find(x => x.key === key); dieEditSel.set(key, p ? p.name : key); }
  renderDieProductPicker();
}
function openDieModal(id) {
  if (!seeBtn('die_btn_edit')) return;
  const d = id ? (diesData.dies.find(x => x.id === id) || {}) : {};
  dieEditSel = new Map();
  if (id) {
    const groups = new Map((__productGroupsAll || []).map(g => [g.key, g]));
    for (const l of diesData.links.filter(x => x.die_id === id)) dieEditSel.set(l.product_key, (groups.get(l.product_key) || {}).name || l.product_name || l.product_key);
  }
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:560px;">
    <h2>${id ? 'Edit die' : '+ New Die'}</h2>
    <div class="form-group"><label class="form-label">Size *</label><input type="text" id="die-size" value="${esc(d.size || '')}" maxlength="80" placeholder="e.g. 120 x 45 x 160 mm"></div>
    <div class="form-group"><label class="form-label">Products this die cuts</label>
      <div id="die-prod-chips" style="margin-bottom:6px;"></div>
      <input type="text" id="die-prod-q" placeholder="Search product or company..." oninput="renderDieProductPicker()" autocomplete="off">
      <div id="die-prod-list" style="max-height:240px;overflow:auto;border:1px solid var(--border);border-radius:8px;margin-top:6px;background:#fff;"></div>
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="saveDie(${id || 0})">${id ? 'Save' : 'Add Die'}</button></div>
  </div>`);
  renderDieProductPicker();
  setTimeout(() => { const el = document.getElementById('die-size'); if (el) el.focus(); }, 50);
}
async function saveDie(id) {
  const size = String((document.getElementById('die-size') || {}).value || '').trim();
  if (!size) { await alertDialog({ title: 'Type the die size', kind: 'warn' }); return; }
  const body = { size, products: [...dieEditSel.entries()].map(([key, name]) => ({ key, name })) };
  showSaving(true);
  try {
    await api(id ? 'PUT' : 'POST', id ? `/api/dies/${id}` : '/api/dies', body);
    await loadDies(true); closeModal(); renderProductsSubPanel(); if (productsSub === 'products') refilterProductsGrid();
    notify(id ? 'Die saved' : 'Die added');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteDie(id) {
  const d = diesData.dies.find(x => x.id === id); if (!d) return;
  if (!(await confirmDialog({ title: `Remove die ${d.size}?`, message: 'It leaves the Dies list and the products. Its history stays in the Activity Log.', danger: true, confirmText: 'Remove' }))) return;
  showSaving(true);
  try { await api('DELETE', `/api/dies/${id}`); await loadDies(true); renderProductsSubPanel(); notify('Die removed'); } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Link a product to a die (owner, 2026-12-10: the product's other dies stay as they are - an artwork change does not
// mean a new die).
function openDieLinkModal(id, presetKey) {
  const d = diesData.dies.find(x => x.id === id); if (!d) return;
  const names = [...new Set((__productGroupsAll || []).map(g => g.name))].sort((a, b) => a.localeCompare(b));
  const preset = presetKey ? ((__productGroupsAll || []).find(g => g.key === presetKey) || {}).name || '' : '';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>Link a product &middot; die ${esc(d.size)}</h2>
    <div class="form-group"><label class="form-label">Product (Job Name)</label><input type="text" id="die-link-name" list="die-link-dl" autocomplete="off" value="${esc(preset)}" placeholder="type to search"><datalist id="die-link-dl">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="saveDieLink(${id})">Link</button></div>
  </div>`);
  setTimeout(() => { const el = document.getElementById('die-link-name'); if (el) el.focus(); }, 50);
}
async function saveDieLink(id) {
  const name = String((document.getElementById('die-link-name') || {}).value || '').trim();
  if (!name) { await alertDialog({ title: 'Pick the product', kind: 'warn' }); return; }
  const g = (__productGroupsAll || []).find(x => x.name.toLowerCase() === name.toLowerCase());
  const key = g ? g.key : productOfName(name).key;
  if (!key) { await alertDialog({ title: 'Not a product', message: 'Pick a product from the list.', kind: 'warn' }); return; }
  showSaving(true);
  try {
    const r = await api('POST', `/api/dies/${id}/link`, { product_key: key, product_name: g ? g.name : name });
    await loadDies(true); closeModal(); renderProductsSubPanel(); if (productsSub === 'products') refilterProductsGrid();
    notify('Linked');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function openDieLinkMenu(id, key) {
  const l = diesData.links.find(x => x.die_id === id && x.product_key === key); if (!l) return;
  const d = diesData.dies.find(x => x.id === id) || {};
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px;">
    <h2 style="font-size:16px;">${esc(l.product_name || key)}</h2>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">Die ${esc(d.size || '')} - now <b>${l.status === 'current' ? 'in use' : 'old'}</b>.</div>
    <div class="modal-actions" style="flex-wrap:wrap;">
      <button class="btn" onclick="closeModal()">Cancel</button>
      ${l.status === 'current' ? `<button class="btn" onclick="setDieLinkStatus(${id}, '${esc(key).replace(/'/g, '&#39;')}', 'old')">Mark old (not used)</button>` : `<button class="btn" onclick="setDieLinkStatus(${id}, '${esc(key).replace(/'/g, '&#39;')}', 'current')">In use again</button>`}
      <button class="btn bf-delete" onclick="setDieLinkStatus(${id}, '${esc(key).replace(/'/g, '&#39;')}', 'remove')" title="Linked by mistake">Remove link</button>
    </div>
  </div>`);
}
async function setDieLinkStatus(id, key, status) {
  showSaving(true);
  try { await api('POST', `/api/dies/${id}/link-status`, { product_key: key, status }); await loadDies(true); closeModal(); renderProductsSubPanel(); if (productsSub === 'products') refilterProductsGrid(); notify('Saved'); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// A tile's Die line: its current die(s) - click to see it in Dies.
function productDieLineHtml(g, i) {
  const ds = productDiesOf(g.key).filter(d => d.link.status === 'current');
  const can = seeBtn('die_btn_edit');
  if (!ds.length && !can) return '';
  return `<div onclick="event.stopPropagation()" style="font-size:12px;margin-top:3px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;cursor:default;">
    <span style="color:var(--text3);font-size:10px;text-transform:uppercase;">Die</span>
    ${ds.length ? ds.map(d => `<span style="font-weight:700;color:#075985;">${esc(d.size)}</span>`).join(' ') : '<span style="color:var(--text3);">&mdash;</span>'}
    ${can ? `<button type="button" onclick="openProductDiePicker(${i})" style="border:1px solid var(--border);background:#fff;border-radius:5px;padding:0 6px;font-size:11px;cursor:pointer;color:var(--text2);" title="Add a die to this product (its other dies stay)">+ Die</button>` : ''}
  </div>`;
}
function openProductDiePicker(i) {
  const g = __productGroupsCache[i]; if (!g || !diesData) return;
  const mine = productDiesOf(g.key);
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>Die &middot; ${esc(g.name)}</h2>
    ${mine.length ? `<div style="font-size:12.5px;margin-bottom:8px;">${mine.map(d => `<div>${d.link.status === 'current' ? '<b>Now:</b>' : '<span style="color:var(--text3);">Old:</span>'} ${esc(dieLabel(d))}${d.link.status === 'old' && d.link.old_at ? ` <span style="color:var(--text3);">(until ${esc(fmtDMY(d.link.old_at))})</span>` : ''}</div>`).join('')}</div>` : ''}
    <div class="form-group"><label class="form-label">Die</label><select id="pdie-pick"><option value="">— pick a die —</option>${diesData.dies.map(d => `<option value="${d.id}">${esc(dieLabel(d))}</option>`).join('')}</select></div>
    <div style="font-size:12px;color:var(--text2);">Not in the list? Add it in <b>Dies</b> (+ New Die) first. The product's other dies stay as they are.</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="saveProductDiePick(${i})">Save</button></div>
  </div>`);
}
async function saveProductDiePick(i) {
  const g = __productGroupsCache[i]; if (!g) return;
  const id = parseInt((document.getElementById('pdie-pick') || {}).value, 10);
  if (!id) { await alertDialog({ title: 'Pick a die', kind: 'warn' }); return; }
  showSaving(true);
  try { await api('POST', `/api/dies/${id}/link`, { product_key: g.key, product_name: g.name }); await loadDies(true); closeModal(); refilterProductsGrid(); notify('Die saved on the product'); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Plates made before the app, entered by hand on the product (owner, 2026-12-03) - so its plate count is right.
async function openOldPlatesModal(i) {
  const g = __productGroupsCache[i]; if (!g) return;
  let sizes = [];
  try { sizes = await api('GET', '/api/plates/sizes'); } catch (e) { sizes = []; }
  const slots = productPlateSlots(g.key, g.jobs);
  const names = slots.length ? slots.map(x => x.name || x.slot) : PLATE_CMYK;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:560px;">
    <h2>+ Old plates &middot; ${esc(g.name)}</h2>
    <div class="form-group"><label class="form-label">Plates</label><div id="op-list" style="display:flex;flex-wrap:wrap;gap:8px;">${names.map(n => `<label style="display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border:1px solid var(--border);border-radius:8px;cursor:pointer;"><input type="checkbox" class="op-c" value="${esc(n)}" checked> ${esc(n)}</label>`).join('')}</div>
      <input type="text" id="op-more" placeholder="more, comma separated - e.g. Gold, Pantone 286" style="margin-top:8px;"></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      <div class="form-group" style="flex:1 1 200px;"><label class="form-label">Plate size</label><select id="op-size"><option value="">—</option>${(Array.isArray(sizes) ? sizes : []).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
      <div class="form-group" style="flex:1 1 160px;"><label class="form-label">Made on (if known)</label><input type="date" id="op-date"></div>
    </div>
    <div class="modal-actions"><button class="btn" onclick="openProductPlates(${i})">Back</button><button class="btn btn-primary" onclick="saveOldPlates(${i})">Add plates</button></div>
  </div>`);
}
async function saveOldPlates(i) {
  const g = __productGroupsCache[i]; if (!g) return;
  const colors = [...document.querySelectorAll('.op-c:checked')].map(x => x.value)
    .concat(String((document.getElementById('op-more') || {}).value || '').split(',').map(s => s.trim()).filter(Boolean));
  if (!colors.length) { await alertDialog({ title: 'Pick the plates', kind: 'warn' }); return; }
  showSaving(true);
  try {
    await api('POST', `/api/plates/product/${encodeURIComponent(g.key)}/old`, { name: g.name, colors, size_id: (document.getElementById('op-size') || {}).value || null, made_on: (document.getElementById('op-date') || {}).value || '' });
    platesAll = null; _productPlatesCache.delete(g.key);
    notify(`${colors.length} old plate${colors.length === 1 ? '' : 's'} added`);
    openProductPlates(i);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
function renderProductsTab() {
  // Plates / Dies are about every product ever printed - the Products date filter does not cut them down.
  if (productsSub === 'products') __productGroupsAll = buildProductGroups();
  else { const dr = productsFilter.dateRange; productsFilter.dateRange = ''; try { __productGroupsAll = buildProductGroups(); } finally { productsFilter.dateRange = dr; } }
  renderProductsSubtabs();
  if (!diesData) loadDies().then(() => { if (mode === 'products') { if (productsSub === 'products') productsRedrawSoon(); else renderProductsSubPanel(); } });
  if (productsSub !== 'products') { renderProductsSubPanel(); return; }
  const newBtn = document.getElementById('products-new-btn');
  if (newBtn) newBtn.style.display = seeBtn('products_btn_new') ? '' : 'none';
  const companySel = document.getElementById('products-company-filter');
  if (productsFilter.company) productsFilter.company = companyNameOf(productsFilter.company);   // a saved "ferozsons" pick
  if (companySel) {
    const seen = new Map();
    for (const g of __productGroupsAll) for (const c of g.companies) if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
    const cur = String(productsFilter.company || '').trim();
    if (cur && !seen.has(cur.toLowerCase())) seen.set(cur.toLowerCase(), cur);
    companySel.innerHTML = '<option value="">All companies</option>' + [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .map(n => `<option value="${esc(n)}" ${cur && cur.toLowerCase() === n.toLowerCase() ? 'selected' : ''}>${esc(n)}</option>`).join('');
  }
  const searchEl = document.getElementById('products-search');
  if (searchEl && searchEl.value !== productsFilter.search) searchEl.value = productsFilter.search;
  const codeEl = document.getElementById('products-code-filter');
  if (codeEl && codeEl.value !== (productsFilter.code || '')) codeEl.value = productsFilter.code || '';
  const typeSel = document.getElementById('products-type-filter');
  if (typeSel) typeSel.value = productsFilter.type;
  const dateSel = document.getElementById('products-date-range');
  if (dateSel) dateSel.value = productsFilter.dateRange;
  const dateCustom = document.getElementById('products-date-custom');
  if (dateCustom) dateCustom.style.display = productsFilter.dateRange === 'custom' ? 'inline-flex' : 'none';
  const dfromEl = document.getElementById('products-dfrom');
  if (dfromEl) dfromEl.value = productsFilter.dfrom;
  const dtoEl = document.getElementById('products-dto');
  if (dtoEl) dtoEl.value = productsFilter.dto;
  refilterProductsGrid();
}
function refilterProductsGrid() {
  const search = (productsFilter.search || '').trim().toLowerCase();
  const company = (productsFilter.company || '').trim().toLowerCase();
  const type = productsFilter.type || '';
  // Item Code (owner, 2026-10-09): a product shows when any of its jobs'
  // Code contains it; spaces ignored on both sides.
  const codeNeedle = String(productsFilter.code || '').toLowerCase().replace(/\s+/g, '');
  // No rate: only for someone who can see rates (the tile's Rate row) - otherwise it is off.
  const canNoRate = hasPerm('products_btn_rate', 'view');
  const noRate = canNoRate && !!productsFilter.noRate;
  const base = __productGroupsAll.filter(g => {
    if (type && g.type !== type) return false;
    if (codeNeedle && !(g.jobs || []).some(j => searchMatch(j.jobcode, codeNeedle))) return false;
    if (company && ![...g.companies].some(c => c.toLowerCase() === company)) return false;
    if (search && !searchMatch([g.name, ...g.companies].join(' '), search)) return false;
    return true;
  });
  const nrBtn = document.getElementById('products-norate-btn');
  if (nrBtn) {
    nrBtn.style.display = canNoRate ? '' : 'none';
    nrBtn.classList.toggle('is-on', noRate);
    const n = base.filter(g => productSavedRate(g) === null).length;   // within the other filters picked
    const nEl = document.getElementById('products-norate-n');
    if (nEl) nEl.textContent = '(' + n + ')';
  }
  const filtered = noRate ? base.filter(g => productSavedRate(g) === null) : base;
  filtered.sort((a, b) => b.revenue - a.revenue || b.cartons - a.cartons || a.name.localeCompare(b.name));
  __productGroupsCache = filtered;
  const grid = document.getElementById('products-grid');
  // The lists the tiles' boxes offer (company names, plate sizes) - once for the whole grid.
  if (productTileCanEdit() && !ptSizeNames) loadPtSizeNames();
  const lists = productTileCanEdit() ? `${companyNamesDatalistHtml()}<datalist id="pt-size-dl">${(ptSizeNames || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist>` : '';
  const from = productsPageFrom(filtered.length), page = filtered.slice(from, from + PRODUCTS_PER_PAGE);   // products-paging.js
  if (grid) grid.innerHTML = lists + (filtered.length
    ? page.map((g, i) => productTileHtml(g, from + i)).join('')
    : `<div style="grid-column:1/-1;text-align:center;color:var(--text3);font-style:italic;padding:30px;">No products match.</div>`);
  productsPagerDraw(from, page.length, filtered.length);
  fillPlateSets();   // each tile's plate sets in hand (owner, 2026-12-23)
  const countEl = document.getElementById('products-count');
  if (countEl) countEl.textContent = filtered.length + (filtered.length !== __productGroupsAll.length ? ' of ' + __productGroupsAll.length : '');
}
function _persistProductsFilter() { persistFilters('products', productsFilter); }
function setProductsSearch(v) { productsFilter.search = v; _persistProductsFilter(); refilterProductsGrid(); }
function setProductsCodeFilter(v) { productsFilter.code = v; _persistProductsFilter(); refilterProductsGrid(); }
function setProductsCompanyFilter(v) { productsFilter.company = v; _persistProductsFilter(); refilterProductsGrid(); }
function setProductsTypeFilter(v) { productsFilter.type = v; _persistProductsFilter(); refilterProductsGrid(); }
// Date range changes which JOBS feed the aggregation in the first place
// (see buildProductGroups), so it needs a full rebuild, not just a
// refilter of the already-built groups.
function setProductsDateRange(v) {
  productsFilter.dateRange = v;
  const custom = document.getElementById('products-date-custom');
  if (custom) custom.style.display = v === 'custom' ? 'inline-flex' : 'none';
  if (v !== 'custom') { productsFilter.dfrom = ''; productsFilter.dto = ''; }
  _persistProductsFilter();
  __productGroupsAll = buildProductGroups();
  refilterProductsGrid();
}
function setProductsDateCustom() {
  productsFilter.dfrom = (document.getElementById('products-dfrom') || {}).value || '';
  productsFilter.dto   = (document.getElementById('products-dto')   || {}).value || '';
  _persistProductsFilter();
  __productGroupsAll = buildProductGroups();
  refilterProductsGrid();
}
// The product's item code(s) under its name on the tile (owner, 2026-10-09):
// the distinct Codes of its jobs, newest job first; three shown, the rest
// on hover. Nothing when no job carries a code.
function productCodesLine(g) {
  const seen = new Set(), codes = [];
  const mc = String((g.master && g.master.code) || '').trim();   // the code saved on the product first
  if (mc) { seen.add(mc.toLowerCase()); codes.push(mc); }
  for (const j of [...(g.jobs || [])].sort((a, b) => b.id - a.id)) {
    const c = String(j.jobcode || '').trim();
    if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); codes.push(c); }
  }
  if (!codes.length) return '';
  const shown = codes.slice(0, 3).map(esc).join(', ');
  const more = codes.length > 3 ? ` <span style="color:var(--text3);">+${codes.length - 3} more</span>` : '';
  return `<div style="font-size:12px;color:var(--text);margin-top:3px;word-break:break-word;" title="${esc(codes.join(', '))}"><b>Code:</b> ${shown}${more}</div>`;
}
// ── Product tile: every detail edited on the tile itself (owner, 2026-12-04: "make it editable ... we don't need a
// plate button or details ... when something changed a save button appears for confirmation") ──
let ptSizeNames = null;
function productTileCanEdit() { return isSuperAdmin() || hasPerm('products_btn_new', 'yes'); }
async function loadPtSizeNames() {
  ptSizeNames = [];
  try { const list = await api('GET', '/api/plates/sizes'); ptSizeNames = [...new Set((Array.isArray(list) ? list : []).map(s => s.name).filter(Boolean))]; } catch (e) { /* typed by hand */ }
  const dl = document.getElementById('pt-size-dl');
  if (dl) dl.innerHTML = ptSizeNames.map(n => `<option value="${esc(n)}">`).join('');
}
function ptIn(field, val, ph, extra) { return `<input type="text" class="pt-in" data-f="${field}" value="${esc(val || '')}" placeholder="${esc(ph || '')}" ${extra || ''}>`; }
// The plate size list, drawn by the app (owner, 2026-12-28: "on the tablet the CTP operator can't see the plate size
// drop down"): a tablet's browser shows a box's own suggestion list barely or not at all, so a plate size box opens
// this list under it instead - every size, narrowed down as it is typed; a tap writes it in. Typing a new size still
// works.
(function sizePickInstall() {
  if (typeof window === 'undefined' || window._sizePickOn) return;
  window._sizePickOn = true;
  const LISTS = /^(pt|pp)-size-dl$/;
  let pop = null, cur = null;
  const close = () => { if (pop) { pop.remove(); pop = null; } cur = null; };
  const place = () => {
    if (!pop || !cur) return;
    if (!cur.isConnected) { close(); return; }
    const r = cur.getBoundingClientRect();
    pop.style.minWidth = Math.max(160, r.width) + 'px';
    pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pop.offsetWidth - 4)) + 'px';
    const below = window.innerHeight - r.bottom, above = r.top;
    if (below < 180 && above > below) { pop.style.top = ''; pop.style.bottom = (window.innerHeight - r.top + 2) + 'px'; pop.style.maxHeight = Math.min(260, above - 8) + 'px'; }
    else { pop.style.bottom = ''; pop.style.top = (r.bottom + 2) + 'px'; pop.style.maxHeight = Math.min(260, below - 8) + 'px'; }
  };
  const draw = () => {
    if (!cur) return;
    const dl = document.getElementById(cur.dataset.sizeList);
    const all = dl ? [...dl.options].map(o => o.value).filter(Boolean) : [];
    if (!all.length) { if (pop) { pop.remove(); pop = null; } return; }
    const q = String(cur.value || '').trim().toLowerCase();
    let list = q ? all.filter(v => v.toLowerCase().includes(q)) : all;
    if (!list.length || (list.length === 1 && list[0].toLowerCase() === q)) list = all;   // a size already in: the others to change it
    if (!pop) {
      pop = document.createElement('div');
      pop.className = 'size-pick';
      pop.addEventListener('mousedown', e => e.preventDefault());   // the box keeps its focus
      pop.addEventListener('click', e => {
        const b = e.target.closest('[data-v]'); if (!b || !cur) return;
        const el = cur;
        el.value = b.dataset.v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        close();
        el.blur();
      });
      document.body.appendChild(pop);
    }
    pop.innerHTML = list.map(v => `<button type="button" data-v="${esc(v)}"${v.toLowerCase() === q ? ' class="on"' : ''}>${esc(v)}</button>`).join('');
    place();
  };
  document.addEventListener('focusin', e => {
    const el = e.target;
    const id = el && el.tagName === 'INPUT' ? (el.getAttribute('list') || el.dataset.sizeList || '') : '';
    if (!LISTS.test(id)) { if (cur && el !== cur && !(pop && pop.contains(el))) close(); return; }
    if (el.hasAttribute('list')) { el.dataset.sizeList = id; el.removeAttribute('list'); }   // not the browser's list as well
    cur = el;
    draw();
  });
  document.addEventListener('click', e => {   // tapped again while it has the focus (the list was closed)
    const el = e.target;
    if (el && el.tagName === 'INPUT' && el.dataset.sizeList && el === document.activeElement && !pop) { cur = el; draw(); }
  });
  document.addEventListener('input', e => { if (e.target === cur) draw(); });
  document.addEventListener('focusout', e => { if (e.target === cur) setTimeout(() => { if (cur && document.activeElement !== cur) close(); }, 200); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pop) close(); });
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
})();
// The plates: each one's letter (C, M, Y, K, Spot 1 ..., Leaflet) and the colour it prints.
function ptSlotsHtml(slots) {
  if (!slots.length) return '<span style="color:var(--text3);font-size:12px;">Type its No. of Colors - its plates show here.</span>';
  return slots.map(x => plateChipHtml(x.slot, x.name, { can: true, wrap: 'pt-slot', l: 'pt-slot-l', n: 'pt-in pt-slot-n' })).join('');
}
// One plate as a small chip: its letter on its colour, then the colour it prints. o.can: both can be changed; o.wrap,
// o.l, o.n: the classes its screen reads it back by; o.attr: more on the chip. A plate with no letter shows its name only.
const PLATE_SLOT_BG = { C: '#00aeef', M: '#ec008c', Y: '#ffe600', K: '#231f20' };
function plateSlotCss(slot) { return `background:${PLATE_SLOT_BG[slot] || '#e5e7eb'};color:${slot === 'Y' || !PLATE_SLOT_BG[slot] ? '#111' : '#fff'};`; }
function plateChipHtml(slot, name, o = {}) {
  const letter = !slot ? ''
    : o.can && !/^Leaflet/.test(slot)
      ? `<select class="pchip-l ${o.l || ''}" onchange="plateChipLetter(this)" title="Which plate this is - click to change it" style="${plateSlotCss(slot)}">${PLATE_SLOT_CHOICES.map(c => `<option value="${esc(c)}" ${c === slot ? 'selected' : ''} style="background:#fff;color:#111;">${esc(c)}</option>`).join('')}</select>`
      : `<span class="pchip-l ${o.l || ''}" data-slot="${esc(slot)}" style="${plateSlotCss(slot)}">${esc(slot)}</span>`;
  const colour = o.can ? `<input type="text" class="pchip-n ${o.n || ''}" value="${esc(name || '')}" placeholder="colour" title="The colour this plate prints">`
    : name || o.after ? `<span class="pchip-n">${esc(name || '')}${o.after || ''}</span>` : '';
  // --ink: the plate's colour, for a screen that shows it as a dot (the Products tab).
  return `<span class="pchip ${o.wrap || ''}" ${o.attr || ''}${PLATE_SLOT_BG[slot] ? ` style="--ink:${PLATE_SLOT_BG[slot]};"` : ''}>${letter}${colour}</span>`;
}
// A plate's letter changed (owner, 2026-11-24): its colour and, when the name was the usual one, the new usual name.
function plateChipLetter(sel) {
  sel.style.cssText = plateSlotCss(sel.value);
  sel.closest('.pchip').style.setProperty('--ink', PLATE_SLOT_BG[sel.value] || '');
  const nm = sel.closest('.pchip').querySelector('input.pchip-n');
  if (nm && (!nm.value.trim() || Object.values(PLATE_SLOT_DEFAULT).includes(nm.value.trim()))) nm.value = PLATE_SLOT_DEFAULT[sel.value] || '';
}
// A made plate's name in two: "Spot 1 · Gold" -> its letter and its colour; a name with no letter is all colour.
function plateNameParts(name) {
  const k = plateSlotKey(name), t = String(name || '').trim();
  const slot = PLATE_SLOT_CHOICES.find(c => c.toLowerCase() === k) || (/^leaflet( \d+)?$/.test(k) ? 'L' + k.slice(1) : '');
  return slot ? { slot, name: plateNameColour(t) } : { slot: '', name: t };
}
// At the Station only its own tiles (the Products tab's grid may still be in the page with the same numbers).
function ptTile(i) {
  const root = (typeof mode !== 'undefined' && mode === 'station' && document.getElementById('station-root')) || document.getElementById('products-grid') || document;
  return root.querySelector(`[data-ptile="${i}"]`);
}
function ptSlotsNow(el) {
  return [...el.querySelectorAll('.pt-slot')].map(c => { const s = c.querySelector('.pt-slot-l'); return { slot: s ? (s.tagName === 'SELECT' ? s.value : s.dataset.slot) : '', name: String((c.querySelector('.pt-slot-n') || {}).value || '').trim() }; }).filter(x => x.slot);
}
// No. of Colors / Inside Leaflet typed: the plates again, the colours typed so far kept.
function ptRedrawSlots(i) {
  const el = ptTile(i); if (!el) return;
  const count = String((el.querySelector('[data-f="colors"]') || {}).value || '').trim();
  const leaflet = !!(el.querySelector('[data-f="leaflet"]') || {}).checked;
  const now = ptSlotsNow(el), typed = {};
  now.forEach(x => { typed[x.slot] = x.name; });
  typed.__slots = now.map(x => x.slot).filter(s => !/^Leaflet/.test(s));
  const box = el.querySelector('[data-pt-slots]');
  if (box) box.innerHTML = ptSlotsHtml(plateSlotsOf(count, leaflet, typed));
  ptDirty(i);
}
function ptDirty(i) { const el = ptTile(i); const bar = el && el.querySelector('[data-pt-save]'); if (bar) bar.style.display = 'flex'; }
// Revision - / + on the tile (owner, 2026-12-04: "how do i change it, there is no option").
function ptRevStep(i, d) {
  const el = ptTile(i); const inp = el && el.querySelector('[data-f="revision"]'); if (!inp) return;
  inp.value = String(Math.max(1, (parseInt(inp.value, 10) || 1) + d));
  ptDirty(i);
}
function ptCancel() { if (typeof mode !== 'undefined' && mode === 'station') { stationSnapshotDraft(); stationRender(); } else refilterProductsGrid(); }
// A tile with a change not saved yet - a refresh would lose it.
function ptAnyDirty() { return [...document.querySelectorAll('[data-pt-save]')].some(b => b.style.display === 'flex'); }
// The plates on a tile as the product keeps them (letters, colours, leaflet, size); null when two plates share a letter.
async function ptPlateOf(el) {
  const f = k => String((el.querySelector(`[data-f="${k}"]`) || {}).value || '').trim();
  const slots = ptSlotsNow(el);
  const seen = new Set();
  for (const x of slots) { if (seen.has(x.slot)) { await alertDialog({ title: `Two plates are ${x.slot}`, message: 'Pick another letter for one of them.', kind: 'warn' }); return null; } seen.add(x.slot); }
  const plate = {};
  slots.forEach(x => { plate[x.slot] = x.name; });
  plate.__slots = slots.map(x => x.slot).filter(s => !/^Leaflet/.test(s));
  plate.__leaflet = !!(el.querySelector('[data-f="leaflet"]') || {}).checked;
  if (f('size')) plate.__size = f('size');
  return plate;
}
async function saveProductTile(i) {
  const g = __productGroupsCache[i], el = ptTile(i);
  if (!g || !el) return;
  const f = k => String((el.querySelector(`[data-f="${k}"]`) || {}).value || '').trim();
  const leaflet = !!(el.querySelector('[data-f="leaflet"]') || {}).checked;
  const plate = await ptPlateOf(el); if (!plate) return;
  // Revision typed by hand (owner, 2026-12-04).
  const revTxt = f('revision'), rev = Number(revTxt || '1');
  if (!Number.isInteger(rev) || rev < 1 || rev > 999) { await alertDialog({ title: 'Revision is a number', message: 'Type how many times the artwork was revised - 1, 2, 3 ...', kind: 'warn' }); return; }
  // The form as it is before this save goes into the history under the old number (owner, 2026-12-05).
  const snapshot = productSnapshot(g), nextJob = productNextRevisionJob(g);
  // Up a revision: its Design (reason) - one box (owner, 2026-12-07: "the reason and design column is the same thing"),
  // never asked for on Save ("when I click save it should not ask for the reason or design") - empty is fine.
  const reason = f('design');
  showSaving(true);
  try {
    await api('PUT', `/api/products/${encodeURIComponent(g.key)}`, { name: g.name, company: f('company'), code: f('code'), colors: f('colors'), ups: f('ups'), leaflet, design: f('design') });
    await api('PUT', `/api/products/${encodeURIComponent(g.key)}/plate-colors`, { name: g.name, colors: plate, count: f('colors') });
    if (rev !== productRevisionOf(g.key)) await api('PUT', `/api/products/${encodeURIComponent(g.key)}/revision`, { name: g.name, revision: rev, snapshot, job_id: nextJob, reason });
    // E-Leaflet (owner, 2026-12-28): with the product's ticks.
    const eLeafEl = el.querySelector('[data-f="eleaflet"]');
    if (eLeafEl && eLeafEl.checked !== !!(productChecksOf(g.key) || {}).eleaflet) await api('PUT', `/api/product-checks/${encodeURIComponent(g.key)}`, { eleaflet: eLeafEl.checked });
    await loadProductsMaster();
    await loadPlatesAll(true);   // its newest set took the plate size and names too
    _productPlatesCache.delete(g.key);
    stationPlInvRows = null; _jobPlateSet.clear(); _artworkSets.clear();
    notify(`"${g.name}" saved - a new job card of it starts with these`);
    refilterProductsGrid();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// The product's MIL (owner, 2026-12-24: "this product will have the MIL sign and check box and MIL Qty"): its group -
// the one named after it, else the one its jobs are in (as the server finds it). mil_on false = the tick is off.
function productMilGroup(g) {
  if (!g) return null;
  const ids = new Set((g.jobs || []).map(j => j && j.group_job_id).filter(Boolean));
  const byName = s => resolveProductKey(String(s.product || '')).key === g.key;
  const list = (stockGroups || []).filter(s => s && !s.deleted_at && (byName(s) || ids.has(s.id)));
  return list.sort((a, b) => (byName(b) - byName(a)) || (b.id - a.id))[0] || null;
}
function productIsMil(g) { const m = productMilGroup(g); return !!(m && m.mil_on !== false); }
function productMilCellsHtml(g, i, cell) {
  const m = productMilGroup(g), on = !!(m && m.mil_on !== false);
  const canTick = canCreateMil(), canQty = isSuperAdmin() || hasPerm('job_btn_edit');
  const stop = 'onclick="event.stopPropagation()" oninput="event.stopPropagation()" onchange="event.stopPropagation()"';
  const tick = `<label ${stop} style="display:inline-flex;align-items:center;gap:5px;cursor:${canTick ? 'pointer' : 'default'};" title="${canTick ? 'MIL: every new job of this product joins its MIL group. Off: its new jobs are normal jobs.' : 'Only the Create Mil Job button can change this'}"><input type="checkbox" ${on ? 'checked' : ''} ${canTick ? '' : 'disabled'} onchange="productMilToggle(${i}, this)" style="width:16px;height:16px;"> Yes</label>`;
  const qty = !on ? '' : canQty
    ? `<input type="text" class="pt-in" inputmode="numeric" value="${esc((m && m.po_qty) || '')}" placeholder="MIL qty" ${stop.replace('onchange="event.stopPropagation()"', '')} onchange="event.stopPropagation(); productMilQtySave(${i}, this)" title="The MIL Qty - the same one the MIL report and the MIL group tile show" style="width:90px;">`
    : esc((m && m.po_qty) || '');
  return cell('MIL', tick) + (on ? cell('MIL Qty', qty, 'flex:0 0 96px;') : '');
}
async function productMilToggle(i, cb) {
  const g = __productGroupsCache[i]; if (!g || !cb) return;
  const on = !!cb.checked;
  const ok = await confirmDialog(on
    ? { title: `Make "${g.name}" MIL?`, message: 'Every new job of this product joins its MIL group - its tile on the Jobs tab and the MIL report. Jobs already made stay as they are.', confirmText: 'Make it MIL' }
    : { title: `"${g.name}" no longer MIL?`, message: 'Its new jobs will be normal jobs - even one duplicated from a MIL job. The jobs already in its MIL stay MIL until delivered; its MIL Qty and history are kept, and ticking it again brings them back.', confirmText: 'Turn MIL off' });
  if (!ok) { cb.checked = !on; return; }
  showSaving(true);
  try {
    await api('PUT', `/api/products/${encodeURIComponent(g.key)}/mil`, { name: g.name, on });
    await loadStockGroups();
    notify(on ? `"${g.name}" is MIL - its new jobs join its MIL` : `"${g.name}" is no longer MIL - its new jobs are normal jobs`);
    refilterProductsGrid();
  } catch (e) { cb.checked = !on; notify('Error: ' + e.message); }
  showSaving(false);
}
async function productMilQtySave(i, el) {
  const m = productMilGroup(__productGroupsCache[i]); if (!m || !el) return;
  const v = String(el.value || '').trim();
  if (String(m.po_qty || '') === v) return;
  showSaving(true);
  try {
    const u = await api('PATCH', `/api/stock-groups/${m.id}`, { po_qty: v || null });
    const ix = stockGroups.findIndex(s => s && s.id === u.id);
    if (ix >= 0) stockGroups[ix] = { ...stockGroups[ix], ...u };
    notify('MIL Qty saved');
  } catch (e) { el.value = m.po_qty || ''; notify('Error: ' + e.message); }
  showSaving(false);
}
function productTileHtml(g, i) {
  const rateRow = productRateRow(g.key);
  const savedRate = rateRow ? Number(rateRow.rate) : null;
  const avgRate = g.cartons > 0 && g.revenue > 0 ? g.revenue / g.cartons : savedRate;
  const companies = [...g.companies].sort().join(', ');
  // Rate and Revenue/Avg Rate each have their own Access Register row
  // (products_btn_rate / products_btn_revenue) — independent of Product
  // Rate tab access itself, so Hamza can show the tile without its
  // pricing to a role that shouldn't see it.
  const canEditRate = hasPerm('products_btn_rate', 'yes');
  const canSeeRate = hasPerm('products_btn_rate', 'view');
  const canSeeRevenue = hasPerm('products_btn_revenue', 'view');
  const statCols = canSeeRevenue ? 4 : 2;
  // No job yet (owner, 2026-11-23): the tile in red, with what was saved for it and its Edit / Delete.
  const noJob = !g.jobs.length;
  const m = g.master || {};
  const canDetails = seeBtn('products_btn_new');
  const detailBits = [m.colors ? `<b>Colors:</b> ${esc(m.colors)}` : '', m.ups ? `<b>UPS:</b> ${esc(m.ups)}` : ''].filter(Boolean).join(' &middot; ');
  const tileStyle = noJob
    ? 'border:2px solid #dc2626;border-radius:10px;padding:9px 12px;background:#fef2f2;cursor:pointer;box-shadow:0 0 0 3px rgba(220,38,38,.10);'
    : 'border:1px solid var(--border);border-radius:10px;padding:10px 13px;background:#fff;cursor:pointer;';
  // Wide row with everything (owner, 2026-12-04: "all its info should show up on it"): the details - filled from the
  // newest job card where the product has none - across the width: code, company, colours and plates, plate size,
  // inside leaflet, UPS, die, revision, jobs / cartons / revenue.
  const v = productDetailValues(g);
  const rev = productRevisionOf(g.key);
  const slots = productPlateSlots(g.key, g.jobs);
  const dash = '<span style="color:var(--text3);font-weight:400;">&mdash;</span>';
  const cell = (label, val, x) => `<div style="min-width:0;${x || ''}"><div style="color:var(--text3);font-size:10.5px;font-weight:500;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px;">${label}</div><div style="font-weight:500;font-size:13px;color:var(--text);word-break:break-word;">${val || dash}</div></div>`;
  const plateChips = slots.map(x => plateChipHtml(x.slot, x.name)).join('');
  const curDies = productDiesOf(g.key).filter(d => d.link.status === 'current');
  const dieVal = (curDies.length ? curDies.map(d => esc(d.size)).join(', ') : '') + (seeBtn('die_btn_edit') ? ` <button type="button" onclick="event.stopPropagation(); openProductDiePicker(${i})" style="border:1px solid var(--border);background:#fff;border-radius:5px;padding:0 5px;font-size:10.5px;font-weight:600;cursor:pointer;color:var(--text2);">+ Die</button>` : '');
  const btn = (onclick, label, title, x) => `<button type="button" class="pt-act" onclick="event.stopPropagation(); ${onclick}" title="${title}" style="${x || ''}">${label}</button>`;
  // Coatings (owner, 2026-12-22: the artwork details "in product rate tab" too) - its newest job card's, which Design
  // checks; on this product only.
  const coatJob = [...(g.jobs || [])].filter(x => x && !x.is_shade_card && Array.isArray(x.coatings) && x.coatings.some(Boolean)).sort((a, b) => b.id - a.id)[0];
  const coatVal = coatJob ? `${esc(coatJob.coatings.filter(Boolean).join(', '))} <span style="font-weight:400;color:var(--text3);font-size:11px;">(E-${coatJob.id})</span>` : '';
  // The product's plate block (owner, 2026-12-23): its newest set's name, its plate size and its plates - one thing.
  const setHead = `<div class="pset-top"><div data-set-head><b style="font-size:12px;">Plates</b></div><div data-set-right style="display:flex;gap:6px;align-items:center;"></div></div>`;
  return `<div class="${noJob ? 'pt-nojob' : ''}" data-ptroot style="${tileStyle}" onclick="openProductHistoryModal(${i})" title="${noJob ? 'No job card yet - a new job with this name joins this tile' : 'Click to view shipment history'}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
      <div style="font-weight:600;font-size:15.5px;color:var(--text);flex:1;min-width:0;word-break:break-word;">${esc(g.name)}${seeBtn('products_btn_name') ? ` <button type="button" onclick="event.stopPropagation(); openRenameProductModal(${i})" title="Rename this product - new and duplicated jobs take the new name" style="border:none;background:none;padding:0 2px;cursor:pointer;color:var(--text2);font-size:13px;vertical-align:middle;">Rename</button>` : ''}${productIsMil(g) ? ` <span class="pt-tag" title="MIL - every new job of this product joins its MIL group" style="background:#f3efff;color:#6d28d9;font-weight:600;">MIL</span>` : ''}${g.type ? ` <span class="pt-tag">${esc(g.type)}</span>` : ''} <span class="pt-tag" title="How many times the artwork was revised - typed on the product">Revision-${rev}</span>${noJob ? ` <span title="A new product - no job card yet. Its first job card will be a New product job." style="display:inline-block;font-size:10.5px;font-weight:800;color:#fff;background:#dc2626;border-radius:999px;padding:1px 8px;letter-spacing:.03em;vertical-align:middle;">NEW &middot; NO JOB YET</span>` : ''}</div>
      ${canSeeRate ? `<span onclick="event.stopPropagation()" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text2);white-space:nowrap;">
        Rate
        <input type="number" min="0" step="any" value="${savedRate !== null ? esc(String(savedRate)) : ''}" placeholder="&mdash;" ${canEditRate ? '' : 'disabled'} onchange="saveProductRateInline(${i}, this.value)" style="width:70px;padding:3px 5px;border:1px solid var(--border);border-radius:5px;text-align:right;">
        ${canEditRate ? `<button type="button" onclick="event.stopPropagation(); openAddToProductModal(${i})" title="Add another product's jobs (past and future) into this one" style="width:20px;height:20px;line-height:1;padding:0;border:1px solid var(--border);border-radius:5px;background:#fff;color:var(--text2);font-weight:700;cursor:pointer;">&plus;</button>` : ''}
      </span>` : ''}
    </div>
    ${productTileCanEdit() ? `<div data-ptile="${i}" onclick="event.stopPropagation()" oninput="ptDirty(${i})" onchange="ptDirty(${i})" style="cursor:default;">
      <div class="pt-cells">
        ${cell('Item Code', ptIn('code', v.code, 'item code'), 'flex:0 1 130px;')}
        ${cell('Company', ptIn('company', v.company || companies, 'company', 'list="company-names-dl" autocomplete="off"'), 'flex:1 1 200px;max-width:320px;')}
        ${cell('Revision', `<div style="display:flex;align-items:center;gap:4px;">
          <button type="button" onclick="ptRevStep(${i}, -1)" title="One less" style="width:22px;height:22px;padding:0;border:1px solid var(--border);border-radius:6px;background:#fff;font-weight:500;color:var(--text2);cursor:pointer;">&minus;</button>
          ${ptIn('revision', String(rev), '1', 'inputmode="numeric" title="How many times the artwork was revised - type it or use - / +" style="width:46px;text-align:center;"')}
          <button type="button" onclick="ptRevStep(${i}, 1)" title="One more" style="width:22px;height:22px;padding:0;border:1px solid var(--border);border-radius:6px;background:#fff;font-weight:500;color:var(--text2);cursor:pointer;">+</button></div>`)}
        ${cell('Colors', ptIn('colors', v.colors, 'e.g. 4+1', `title="No. of Colors, e.g. 4 or 4+1" oninput="ptRedrawSlots(${i})"`), 'flex:0 0 64px;')}
        ${cell('Inside Leaflet', `<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" data-f="leaflet" ${v.leaflet ? 'checked' : ''} onchange="ptRedrawSlots(${i})" style="width:16px;height:16px;"> Yes</label>`)}
        ${cell('E-Leaflet', `<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;" title="The product has an e-leaflet - no plate"><input type="checkbox" data-f="eleaflet" ${(productChecksOf(g.key) || {}).eleaflet ? 'checked' : ''} onchange="ptDirty(${i})" style="width:16px;height:16px;"> Yes</label>`)}
        ${cell('UPS', ptIn('ups', v.ups, 'ups'), 'flex:0 0 52px;')}
        ${cell('Die', dieVal)}
        ${cell('Coatings', coatVal)}
        ${productMilCellsHtml(g, i, cell)}
        ${cell('Jobs', String(g.jobs.length))}
        ${cell('Cartons', g.cartons.toLocaleString())}
        ${canSeeRevenue ? cell('Revenue', g.revenue > 0 ? fmtRate(g.revenue) : '') + cell('Avg Rate', avgRate ? fmtRate(avgRate) : '') : ''}
        ${cell('Design (reason)', `<textarea class="pt-in" data-f="design" rows="1" placeholder="the design, and why it changed - kept with each revision" style="resize:vertical;">${esc(m.design || '')}</textarea>`, 'flex:1 1 260px;')}
      </div>
      <div class="pt-sets"><div data-set-block style="${PLATE_SET_BOX}">${setHead}
        <div class="pset-row">${ptIn('size', productPlateSizeOf(g.key), 'plate size', 'list="pt-size-dl" autocomplete="off" title="Plate size"').replace('class="pt-in"', 'class="pt-in pset-size"')}
          <div data-pt-slots class="pset-plates">${ptSlotsHtml(slots)}</div></div>
      </div>
      <div data-plate-sets="${esc(g.key)}" oninput="event.stopPropagation()" onchange="event.stopPropagation()" style="display:contents;"></div></div>
      <div data-pt-save style="display:none;align-items:center;gap:8px;margin-top:10px;padding:8px 10px;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;">
        <span style="font-size:12.5px;font-weight:700;color:#92400e;flex:1;">Changed - save it?</span>
        <button type="button" class="btn btn-sm" onclick="ptCancel()">Cancel</button>
        <button type="button" class="btn btn-sm btn-primary" onclick="saveProductTile(${i})">Save</button>
      </div>
    </div>` : `<div class="pt-cells">
      ${cell('Item Code', productCodesLine(g) ? productCodesLine(g).replace(/^<div[^>]*>|<\/div>$/g, '').replace('<b>Code:</b> ', '') : esc(v.code || ''))}
      ${cell('Company', esc(v.company || companies || ''))}
      ${cell('No. of Colors', esc(v.colors || ''))}
      ${cell('Inside Leaflet', v.leaflet ? '&#10004; Yes' : 'No')}
      ${cell('UPS', esc(v.ups || ''))}
      ${cell('Die', dieVal)}
      ${cell('Coatings', coatVal)}
      ${productMilCellsHtml(g, i, cell)}
      ${cell('Jobs', String(g.jobs.length))}
      ${cell('Cartons', g.cartons.toLocaleString())}
      ${canSeeRevenue ? cell('Revenue', g.revenue > 0 ? fmtRate(g.revenue) : '') + cell('Avg Rate', avgRate ? fmtRate(avgRate) : '') : ''}
      ${cell('Design (reason)', m.design ? `<span style="white-space:pre-wrap;">${esc(m.design)}</span>` : '', 'flex:0 1 auto;')}
    </div>
    <div class="pt-sets"><div data-set-block style="${PLATE_SET_BOX}">${setHead}
      <div data-set-view class="pset-row"><div><b>${esc(productPlateSizeOf(g.key)) || dash}</b></div><div class="pset-plates">${plateChips || dash}</div></div>
    </div>
    <div data-plate-sets="${esc(g.key)}" onclick="event.stopPropagation()" style="display:contents;"></div></div>`}
    <div class="pt-acts">
      ${btn(`printProductSheet(${i})`, 'Artwork Specification Form', 'Every detail on one page (Revision-' + rev + ') - staple it with the job card' + (rev > 1 ? '; the Destruction Form prints with it as page 2' : ''))}
      ${rev > 1 ? btn(`printProductSheet(${i}, 'destruction')`, 'Destruction form', 'Old artwork, plates and shade card of Revision-' + (rev - 1) + ' destroyed - signed by Design, CTP and the Production Manager') : ''}
      ${btn(`openRevisionHistory(${i})`, 'Revision history', 'The current revision (as saved now) and every earlier one as its Artwork Specification Form was')}
      ${btn(`openProductChangeHistory(${i})`, 'Change history', 'Who changed what on this product, and when')}
      ${btn(`openProductPlates(${i})`, 'Plate history', "Plates made / used at CTP, and plates made before the app (+ Old plates)")}
      ${noJob && canDetails ? btn(`deleteProductNoJobs(${i})`, 'Delete', 'Delete this product - it has no jobs', 'border-color:#fca5a5;color:#b91c1c;') : ''}
      ${productSpecialsTileRow(g, i)}
    </div>
  </div>`;
}
// A product's change history (owner, 2026-12-22: "there should be history of each product in product tab so we know
// who made what changes"): its details, plates and colours, plate size, revision, die, Special Colors, rate, and the
// artwork details Design saved on its job cards - who, when and what, newest first. Searchable.
async function openProductChangeHistory(i) {
  const g = __productGroupsCache[i];
  if (!g) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:820px;">
    <h2 style="margin:0 0 4px;">Change history &middot; ${esc(g.name)}</h2>
    <input type="text" id="pch-q" class="filter" placeholder="Search - a person, a plate, a word ..." oninput="productHistoryFilter()" style="width:100%;box-sizing:border-box;margin-bottom:8px;">
    <div id="pch-body" style="max-height:60vh;overflow:auto;">Loading ...</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
  let rows = [];
  try { rows = await api('GET', `/api/products/${encodeURIComponent(g.key)}/history`); } catch (e) { const b = document.getElementById('pch-body'); if (b) b.textContent = 'Error: ' + e.message; return; }
  window.__pchRows = Array.isArray(rows) ? rows : [];
  productHistoryFilter();
}
function productHistoryFilter() {
  const body = document.getElementById('pch-body'); if (!body) return;
  const q = String((document.getElementById('pch-q') || {}).value || '').trim();
  const who = r => r.actor_name || r.user_name || (typeof userLabel === 'function' && r.user_email ? userLabel(r.user_email) : (r.user_email || ''));
  const where = r => ({ product: 'Product', product_specials: 'Special Colors', product_rate: 'Rate', die: 'Die', job: r.entity_id ? `Job E-${r.entity_id}` : 'Job' }[r.entity_type] || '');
  const list = (window.__pchRows || []).filter(r => !q || searchMatch([who(r), r.summary, where(r)].join(' '), q.toLowerCase()));
  if (!list.length) { body.innerHTML = `<div style="color:var(--text2);font-style:italic;padding:10px;">${(window.__pchRows || []).length ? 'Nothing matches.' : 'No changes logged for this product yet.'}</div>`; return; }
  const td = 'padding:6px 8px;border-bottom:1px solid var(--border);vertical-align:top;font-size:12.5px;';
  body.innerHTML = `<table style="width:100%;border-collapse:collapse;"><thead><tr style="background:var(--bg2);">
      <th style="${td}text-align:left;white-space:nowrap;">When</th><th style="${td}text-align:left;">Who</th><th style="${td}text-align:left;">Where</th><th style="${td}text-align:left;">What changed</th></tr></thead><tbody>
    ${list.map(r => `<tr><td style="${td}white-space:nowrap;">${esc(fmtDMYT12(new Date(r.created_at)))}</td><td style="${td}font-weight:700;">${esc(who(r))}</td><td style="${td}white-space:nowrap;color:var(--text2);">${esc(where(r))}</td><td style="${td}">${esc(String(r.summary || ''))}</td></tr>`).join('')}
    </tbody></table>`;
}
// "Special Colors" line on a product tile. Kept with the product only -
// never applied to any job (owner, 2026-10-06) - and printed from here as
// 4x3 stickers, four colours per label.
function productSpecialsFor(key) {
  const k = prodKey(key);
  const row = (productSpecials || []).find(r => prodKey(r.product_key) === k);
  return row && Array.isArray(row.special_colors) ? row.special_colors : [];
}
function specialColorsText(list) {
  return (list || []).map(s => (s.name || '(no name)') + ((s.mix || []).length ? ' (' + s.mix.map(m => [m.color, m.pct ? m.pct + '%' : ''].filter(Boolean).join(' ')).join(' + ') + ')' : '')).join(', ');
}
function productSpecialsTileRow(g, i) {
  if (!hasPerm('products_btn_specials', 'view')) return '';
  const list = productSpecialsFor(g.key);
  const canEdit = hasPerm('products_btn_specials', 'yes');
  return `<div onclick="event.stopPropagation()" style="flex:1 1 280px;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:11px;cursor:default;">
      <span style="color:var(--text3);font-size:10px;text-transform:uppercase;white-space:nowrap;">Special Colors</span>
      <span style="min-width:0;color:${list.length ? 'var(--text)' : 'var(--text3)'};word-break:break-word;">${list.length ? esc(specialColorsText(list)) : '&mdash;'}</span>
      ${list.length ? `<button type="button" class="btn btn-sm" onclick="event.stopPropagation(); printProductSpecialsTile(${i})" title="Print these Special Colors as 4x3 stickers (4 colours per sticker)" style="padding:2px 8px;font-size:11px;">Print</button>` : ''}
      ${canEdit ? `<button type="button" class="btn btn-sm" onclick="event.stopPropagation(); openProductSpecialsModal(${i})" title="Set this product's Special Colors" style="padding:2px 8px;font-size:11px;">${list.length ? 'Edit' : '+ Add Special Color'}</button>` : ''}
    </div>`;
}
let __productSpecialsKey = '';
let __productSpecialsName = '';
function openProductSpecialsModal(i) {
  const g = __productGroupsCache[i];
  if (!g) return;
  __productSpecialsKey = g.key;
  __productSpecialsName = g.name;
  const list = productSpecialsFor(g.key);
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:720px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <h2 style="margin:0;font-size:17px;">Special Colors &middot; ${esc(g.name)}</h2>
      <button class="btn btn-sm" onclick="closeModal()" style="padding:2px 8px;font-size:14px;line-height:1;">&times;</button>
    </div>
    <div class="f-specials-head">
      <span class="f-specials-title">Special Colors</span>
      <span class="f-specials-hint">Up to 5. Each can have up to 4 mixes.</span>
      <button type="button" class="btn btn-sm" onclick="addSpecialColor()" id="f-add-special">+ Add Special Color</button>
    </div>
    <div id="f-specials-wrap" data-specials="${esc(JSON.stringify(list))}"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn" onclick="printProductSpecialsFromEditor()" title="Print what is in the boxes above (saved or not)">Print</button>
      <button class="btn btn-primary" onclick="saveProductSpecials()">Save</button>
    </div>
  </div>`);
  renderSpecials(list);
}
// The editor's colours, tidied the way they are saved.
function productSpecialsFromEditor() {
  return readSpecialsFromDOM()
    .map(s => ({
      name: (s.name || '').toLowerCase(),
      mix: (s.mix || []).map(m => ({ color: (m.color || '').toLowerCase(), pct: (m.pct || '').trim() })).filter(m => m.color || m.pct),
    }))
    .filter(s => s.name || s.mix.length)
    .slice(0, MAX_SPECIALS);
}
function printProductSpecialsTile(i) {
  const g = __productGroupsCache[i];
  if (!g) return;
  printSpecialColorStickers(g.name, productSpecialsFor(g.key));
}
function printProductSpecialsFromEditor() {
  const list = productSpecialsFromEditor();
  if (!list.length) { notify('Add a Special Color first.'); return; }
  closeModal();
  printSpecialColorStickers(__productSpecialsName, list);
}
// One 4x3 sticker (same label, border and header as the Stickers tab's
// 4x3, box widened into the spare margin) holding up to FOUR special
// colours in a 2 x 2 grid; 1 colour gets the whole box, 2 sit side by side.
function buildSpecialColorStickerHTML(product, group, date, startNo, total) {
  const col = (s, k) => `
      <div class="spc-col">
        <div class="spc-name"><span class="spc-no" title="Special Color ${startNo + k} of ${total}">${startNo + k}</span>${specialColorNameHtml(s.name)}</div>
        ${(s.mix || []).length ? `<table class="spc-mix">${s.mix.map(m => `<tr><td>${esc(m.color || '')}</td><td class="spc-pct">${m.pct ? esc(m.pct) + '%' : ''}</td></tr>`).join('')}</table>` : '<div class="spc-nomix">No mix</div>'}
      </div>`;
  return `
    <div class="sticker sticker-4x3 spc-sticker">
      <div class="sticker-header spc-header">
        <div class="sticker-logo" role="img" aria-label="Supreme Art"></div>
        <div class="sticker-header-divider"></div>
        <div class="spc-brand"><b>Supreme Art</b>Private Limited</div>
        <div class="spc-date">Date:<b>${esc(fmtStickerDate(date))}</b></div>
      </div>
      <div class="sticker-row spc-product-row">
        <div class="sticker-row-label">Product</div>
        <div class="sticker-row-value"><span class="sticker-fit">${esc(product || '')}</span></div>
      </div>
      <div class="spc-body spc-n${Math.min(group.length, 4)}">${group.map(col).join('')}${group.length === 3 ? '<div class="spc-col"></div>' : ''}</div>
    </div>`;
}
// A colour name with its code picked out: "dark blue ( 295c)" -> the words
// plain, "295c)" in .spc-code (any word holding a number is the code).
function specialColorNameHtml(name) {
  const n = String(name || '').trim();
  if (!n) return '(no name)';
  return n.split(/\s+/).map(w => /\d/.test(w) ? '<span class="spc-code">' + esc(w) + '</span>' : esc(w)).join(' ');
}
// Shrinks each colour column's text until it fits its box.
function fitSpecialColorStickers(root) {
  root.querySelectorAll('.spc-col').forEach(c => {
    let pt = c.closest('.spc-n1') ? 14 : (c.closest('.spc-n2') ? 11 : 10);
    c.style.fontSize = pt + 'pt';
    while (pt > 4.5 && c.scrollHeight > c.clientHeight + 1) { pt -= 0.5; c.style.fontSize = pt + 'pt'; }
  });
}
// Prints a product's Special Colors on 4in x 3in labels - the Stickers
// tab's 4x3 format - four colours per label (owner, 2026-10-06).
function printSpecialColorStickers(product, list) {
  const colors = (list || []).filter(s => s && (s.name || (s.mix || []).length));
  if (!colors.length) { notify('No Special Colors to print.'); return; }
  const date = localDateISO();
  const sheets = [];
  for (let k = 0; k < colors.length; k += 4) {
    sheets.push(`<div class="stickers-sheet size-4x3 spc-sheet"><div class="stickers-sheet-grid">${buildSpecialColorStickerHTML(product, colors.slice(k, k + 4), date, k + 1, colors.length)}</div></div>`);
  }
  const area = document.getElementById('print-area');
  area.innerHTML = sheets.join('');
  // Same page set-up as the Stickers tab's 4x3 print.
  document.querySelectorAll('#__jc-print-page, #__stk-print-page').forEach(el => el.remove());
  const pageStyle = document.createElement('style');
  pageStyle.id = '__stk-print-page';
  pageStyle.textContent = '@media print {' +
    '  @page { size: 4in 3in; margin: 0; }' +
    '  #print-area { width: 4in !important; padding: 0 !important; }' +
    '}';
  document.head.appendChild(pageStyle);
  const prevTitle = document.title;
  document.title = ' ';
  const restore = () => {
    document.title = prevTitle;
    if (pageStyle.parentNode) pageStyle.parentNode.removeChild(pageStyle);
    window.removeEventListener('afterprint', restore);
    clearTimeout(restoreFallback);
  };
  window.addEventListener('afterprint', restore);
  const restoreFallback = setTimeout(restore, 30000);
  waitForPrintImages(area).then(() => {
    const prev = area.getAttribute('style') || '';
    area.style.cssText = 'display:block; position:absolute; left:-10000px; top:0; width:auto;';
    void area.offsetWidth;
    fitStickerText(area);
    fitStickerBrand(area);
    fitSpecialColorStickers(area);
    area.setAttribute('style', prev);
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}
async function saveProductSpecials() {
  const list = readSpecialsFromDOM()
    .map(s => ({
      name: (s.name || '').toLowerCase(),
      mix: (s.mix || []).map(m => ({ color: (m.color || '').toLowerCase(), pct: (m.pct || '').trim() })).filter(m => m.color || m.pct),
    }))
    .filter(s => s.name || s.mix.length)
    .slice(0, MAX_SPECIALS);
  showSaving(true);
  try {
    await api('PUT', '/api/product-specials', { product: __productSpecialsName, special_colors: list });
    await loadProductSpecials();
    closeModal();
    refilterProductsGrid();
    notify(list.length ? 'Special Colors saved' : 'Special Colors removed from this product');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
function openRenameProductModal(i) {
  const g = __productGroupsCache[i];
  if (!g) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>Product name</h2>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">New and duplicated jobs take this name, and the Job Name box offers it. Its ${g.jobs.length} job${g.jobs.length === 1 ? '' : 's'} so far keep${g.jobs.length === 1 ? 's' : ''} its own name and stay on this tile.</div>
    <div class="form-group"><label class="form-label">Name</label><input type="text" id="rename-product-input" value="${esc(g.name)}" maxlength="200" onkeydown="if(event.key==='Enter') saveRenameProduct(${i})"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveRenameProduct(${i})">Save</button>
    </div>
  </div>`);
  setTimeout(() => { const el = document.getElementById('rename-product-input'); if (el) { el.focus(); el.select(); } }, 50);
}
async function saveRenameProduct(i) {
  const g = __productGroupsCache[i];
  const el = document.getElementById('rename-product-input');
  if (!g || !el) return;
  const to = el.value.trim().replace(/\s+/g, ' ');
  if (!to) { await alertDialog({ title: 'Name required', message: 'Type the product name.', kind: 'warn' }); return; }
  if (to === g.name) { closeModal(); return; }
  showSaving(true);
  try {
    await api('POST', '/api/products/rename', { from_key: g.key, to_name: to });
    await Promise.all([loadProductNames(), loadProductAliases(), loadProductRates(), loadProductSpecials()]);
    closeModal();
    renderProductsTab();
    notify(`Renamed to "${to}"`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
