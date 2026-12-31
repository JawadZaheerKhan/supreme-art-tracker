
// Product Rate table (finance feature) — Hamza's own product →
// default-rate list. Loaded once at boot like inventory/printingMachines;
// refreshed after any add/edit/delete on the Product Rate report.
async function loadProductRates() {
  try {
    productRates = await api('GET', '/api/product-rates');
  } catch (e) {
    productRates = [];
  }
}
// Product Aliases (finance feature) — folds a differently-named
// job into an existing product tile (Product Rate tab's "+" button). See
// resolveProductKey()/buildProductGroups(). Loaded once at boot; refreshed
// after adding an alias.
// Product Special Colors (Products tab) - keyed by the tile's product name,
// lowercased. Every NEW job of that product starts with them.
async function loadProductSpecials() {
  try {
    productSpecials = await api('GET', '/api/product-specials');
  } catch (e) {
    productSpecials = [];
  }
}
// Product names (owner, 2026-11-03): the earlier names folded into a product and the
// name set on its tile. Loaded for everyone who makes jobs (GET /api/product-names).
let _pnAliases = new Map(), _pnNames = new Map();
// A product's key: its name, lower case, extra spaces ignored (owner, 2026-11-26: "fenbro susp 90ml uc" and
// "fenbro susp  90ml uc" were two tiles) - as the server's productKeyOf.
// The same few thousand names are asked for over and over (every tile, every delivery): each is worked out once.
const _prodKeys = new Map();
function prodKey(s) {
  const t = String(s == null ? '' : s);
  let k = _prodKeys.get(t);
  if (k === undefined) {
    k = t.trim().replace(/\s+/g, ' ').toLowerCase();
    if (_prodKeys.size > 20000) _prodKeys.clear();
    _prodKeys.set(t, k);
  }
  return k;
}
// A list's rows by product key, the first one winning as a search from the top would. Built again when the list is
// replaced or changes length.
function byProdKey(list, field) {
  let c = byProdKey.made.get(list);
  if (!c || c.n !== list.length) {
    c = { n: list.length, rows: new Map() };
    for (const x of list) { const k = prodKey(x[field]); if (!c.rows.has(k)) c.rows.set(k, x); }
    byProdKey.made.set(list, c);
  }
  return c.rows;
}
byProdKey.made = new WeakMap();
async function loadProductNames() {
  try {
    const d = await api('GET', '/api/product-names');
    _pnAliases = new Map((d.aliases || []).map(a => [prodKey(a.alias), String(a.canonical || '').trim()]));
    _pnNames = new Map((d.names || []).map(n => [prodKey(n.key), String(n.name || '').trim()]));
  } catch (e) { console.error('Product names not loaded', e); }
  await loadProductsMaster();
}
// Products added without a job card, and every product's details (owner, 2026-11-23): company, item code, No. of
// Colors, UPS - by the product key. Read by everyone who makes job cards: a new job with the name fills them in.
let productsMaster = [];
let productChecks = new Map();   // key -> { amma, shade, no_shade, eleaflet } (see productChecksOf)
async function loadProductsMaster() {
  const [pm, pc] = await Promise.all([api('GET', '/api/products').catch(() => []), api('GET', '/api/product-checks').catch(() => [])]);
  productsMaster = Array.isArray(pm) ? pm : [];
  productChecks = new Map((Array.isArray(pc) ? pc : []).map(r => [prodKey(r.key), r]));
}
// Artworks & Matter Approval and Shade Card of a product (owner, 2026-12-25: "should also be saved to product so that
// new jobs get it unless that job is marked artwork changed"): as last ticked on one of its job cards (the server keeps
// it), else as on its newest job card that is not Artwork changed. null = nothing known (a new product).
function productChecksOf(key) {
  if (!key) return null;
  const r = productChecks.get(prodKey(key));
  if (r) return { amma: !!r.amma, shade: !!r.shade, no_shade: !!r.no_shade, eleaflet: !!r.eleaflet };
  const j = (jobs || []).filter(x => x && x.job_type !== 'design_change' && productOfName(x.name).key === key).sort((a, b) => b.id - a.id)[0];
  if (!j) return null;
  const p = j.particulars || {};
  const yes = k => String(((p[k] || {}).quantity) || '').trim().toLowerCase() === 'yes';
  return { amma: yes('artworks_matter_approval'), shade: yes('shade_card'), no_shade: yes('no_shade_card'), eleaflet: yes('e_leaflet') };
}
// The job card's boxes for them: [product tick, particulars row, box id]. No Shade Card and E-Leaflet (owner,
// 2026-12-28) follow the product like the first two. Design's checks go off on an Artwork changed card; E-Leaflet is
// the product's specification and stays.
const JOB_CHECK_BOXES = [['amma', 'artworks_matter_approval', 'p-ctp-amma', true], ['shade', 'shade_card', 'p-ctp-shade', true],
  ['no_shade', 'no_shade_card', 'p-ctp-noshade', true], ['eleaflet', 'e_leaflet', 'p-ctp-eleaflet', false]];
// Fresh from the server when a new card opens - another job card may have changed them since the page loaded.
function refreshProductChecks() {
  return api('GET', '/api/product-checks').then(pc => { if (Array.isArray(pc)) productChecks = new Map(pc.map(r => [prodKey(r.key), r])); }).catch(() => {});
}
// Shade Card and No Shade Card are one or the other (owner, 2026-12-28) - on the job card, at the CTP station and in
// the Design window: ticking one takes the other off.
const CHECK_PAIRS = [['p-ctp-shade', 'p-ctp-noshade'], ['sf-shade_card-p0', 'sf-no_shade_card-p0'], ['dz-shade', 'dz-noshade']];
function checkPairsTidy() {
  for (const [a, b] of CHECK_PAIRS) { const x = document.getElementById(a), y = document.getElementById(b); if (x && y && x.checked && y.checked) y.checked = false; }
}
if (typeof document !== 'undefined') document.addEventListener('change', e => {
  const t = e.target; if (!t || t.type !== 'checkbox' || !t.checked || !t.id) return;
  for (const pr of CHECK_PAIRS) {
    const i = pr.indexOf(t.id); if (i < 0) continue;
    const other = document.getElementById(pr[1 - i]);
    if (other && other.checked) { other.checked = false; other.dispatchEvent(new Event('change', { bubbles: true })); }
  }
});
function jobChecksOntoParticulars(p, c) {
  if (!p || !c) return;
  for (const [k, row] of JOB_CHECK_BOXES) p[row] = { ...(p[row] || {}), quantity: c[k] ? 'Yes' : '' };
}
// The job card's two boxes follow its type (owner, 2026-12-25): Artwork changed ticked - both off, Design verifies
// the new artwork and ticks them; Artwork changed taken off a new card - the product's ticks again.
function jobChecksFollowType() {
  if (!document.getElementById('p-ctp-amma')) return;
  const box = id => document.getElementById(id) || {};
  if (jobTypeFromForm() === 'design_change') { for (const [, , id, design] of JOB_CHECK_BOXES) if (design) box(id).checked = false; return; }
  if (String((document.getElementById('f-editing-id') || {}).value || '')) return;   // an existing job keeps its own
  const c = productChecksOf(productOfName((document.getElementById('f-name') || {}).value || '').key);
  if (c) for (const [k, , id, design] of JOB_CHECK_BOXES) if (design) box(id).checked = !!c[k];
}
// Owner, 2026-12-21: these three scanned productsMaster / productRates /
// diesData.links on every lookup, and the Products tab calls them once per
// tile (hundreds to thousands) - so N tiles x M rows is quadratic and the
// tab hung for ~a minute on open. Keyed Maps, rebuilt only when the
// underlying array reference changes, turn each lookup into O(1).
let _pmByKey = null, _pmByKeySrc = null;
function _ensurePmByKey() {
  if (_pmByKeySrc === productsMaster) return _pmByKey;
  _pmByKey = new Map();
  for (const p of (productsMaster || [])) if (p && p.key) _pmByKey.set(prodKey(p.key), p);
  _pmByKeySrc = productsMaster;
  return _pmByKey;
}
function productMasterOf(key) { return _ensurePmByKey().get(prodKey(key)) || null; }
let _prByKey = null, _prByKeySrc = null;
function _ensurePrByKey() {
  if (_prByKeySrc === productRates) return _prByKey;
  _prByKey = new Map();
  for (const r of (productRates || [])) if (r && r.product) _prByKey.set(prodKey(r.product), r);
  _prByKeySrc = productRates;
  return _prByKey;
}
function productRateRow(key) { return _ensurePrByKey().get(prodKey(key)) || null; }
let _dlByKey = null, _dlByKeySrc = null;
function _ensureDlByKey() {
  const links = diesData && Array.isArray(diesData.links) ? diesData.links : null;
  if (_dlByKeySrc === links) return _dlByKey;
  _dlByKey = new Map();
  for (const l of (links || [])) {
    if (!l || !l.product_key) continue;
    const k = prodKey(l.product_key);
    if (!_dlByKey.has(k)) _dlByKey.set(k, []);
    _dlByKey.get(k).push(l);
  }
  _dlByKeySrc = links;
  return _dlByKey;
}
// The product a job name belongs to: { key, name } with the name as it is set now.
function productOfName(jobName) {
  const own = String(jobName || '').trim();
  if (!own) return { key: '', name: '' };
  const canon = _pnAliases.get(prodKey(own));
  const base = canon || own;
  const key = prodKey(base);
  return { key, name: _pnNames.get(key) || base };
}
// What a new or duplicated job is saved as: its product's current name when the name
// typed is (or was) a product's, else as typed.
function productNameForNewJob(typed) {
  const t = String(typed || '').trim();
  if (!t) return t;
  const p = productOfName(t);
  if (_pnAliases.has(prodKey(t)) || _pnNames.has(p.key)) return p.name;
  const pm = productMasterOf(p.key);   // a product added on the Products tab (no job yet): as it was written there
  if (pm) return pm.name;
  const same = (jobs || []).find(j => prodKey(j.name) === p.key);
  return same ? productOfName(same.name).name : t;
}
// The Job Name box's dropdown: every product's name, as set now.
function productNamesByKey() {
  const seen = new Map();
  for (const j of (jobs || [])) {
    const p = productOfName(j.name);
    if (p.key && !seen.has(p.key)) seen.set(p.key, p.name);
  }
  for (const [k, n] of _pnNames) if (!seen.has(k)) seen.set(k, n);
  for (const p of (productsMaster || [])) if (p.key && !seen.has(p.key)) seen.set(p.key, _pnNames.get(p.key) || p.name);   // products with no job yet
  return seen;
}
function productNamesDatalistHtml() {
  return '<datalist id="product-names-dl">' + [...productNamesByKey().values()].sort((a, b) => a.localeCompare(b)).map(n => `<option value="${esc(n)}">`).join('') + '</datalist>';
}
// A name no product has (owner, 2026-12-22): said under the box, on the job card and the PO Register's Add PO, with the
// closest names to pick from - so a spelling mistake is caught. It never stops the save. While typing it waits for a
// pause; `now` (leaving the box) says it at once. Nothing is said while the job list is not the full one.
let _newProductTimer = null;
function newProductCheck(inputId, noteId, now) {
  clearTimeout(_newProductTimer);
  const el = document.getElementById(inputId), note = document.getElementById(noteId);
  if (!el || !note) return;
  const p = productOfName(el.value);
  const names = p.key && jobsSyncAt ? productNamesByKey() : null;
  if (!names || names.has(p.key)) { note.innerHTML = ''; return; }
  if (!now) { _newProductTimer = setTimeout(() => newProductCheck(inputId, noteId, true), 600); return; }
  if (note.innerHTML && note.dataset.key === p.key) return;   // said already - a redraw on leaving the box would swallow a click on a name
  note.dataset.key = p.key;
  const close = [...names.values()].map(n => ({ n, score: productNameSimilarity(p.name, n) }))
    .filter(x => x.score >= 0.45).sort((a, b) => b.score - a.score).slice(0, 3);
  note.innerHTML = `<div class="new-product-note"><b>&#9888; New product</b> - no product has this name yet. If it is not new, check the spelling.${close.length
    ? `<div class="npn-close">Did you mean: ${close.map(x => `<button type="button" data-name="${esc(x.n)}" onclick="newProductPick('${inputId}', this.dataset.name)">${esc(x.n)}</button>`).join(' ')}</div>` : ''}</div>`;
}
function newProductPick(inputId, name) {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.value = name;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
async function loadProductAliases() {
  try {
    productAliases = await api('GET', '/api/product-aliases');
  } catch (e) {
    productAliases = [];
  }
}
// Case-insensitive lookup by product name — a job's own name IS the
// product it's printing, so this is what a not-yet-priced job suggests.
// Resolves through productAliases first, so a job folded into another
// product (via the "+" button) suggests THAT product's rate, not its own
// name's (usually nonexistent) rate row.
function productRateFor(productName) {
  const own = prodKey(productName);
  if (!own) return null;
  const aliasRow = byProdKey(productAliases, 'alias').get(own);
  const name = aliasRow ? prodKey(aliasRow.canonical) : own;
  const row = byProdKey(productRates, 'product').get(name);
  return row ? Number(row.rate) : null;
}
// What Rate to actually show/use for a job: its own saved rate once set
// (fixed, per Hamza — "same until I change it"), else the Product Rate
// table's current suggestion for a job with this name, else nothing.
function effectiveRate(job) {
  if (job && job.rate !== null && job.rate !== undefined && job.rate !== '') return { value: Number(job.rate), suggested: false };
  const suggested = productRateFor(job && job.name);
  return suggested !== null ? { value: suggested, suggested: true } : null;
}
// The price of ONE shipment. Each delivery entry carries its own rate / tax_pct, and rate_override: true when its rate
// differed from the product's standard rate at the moment it was set (stored by the server, never recomputed — so
// changing the product's standard rate later doesn't turn old shipments yellow). Entries recorded before per-delivery
// pricing existed have no rate of their own and simply follow the job's rate; they are never yellow.
function shipmentPricing(j, d) {
  const jr = effectiveRate(j);
  const jobTax = (j && j.tax_pct !== null && j.tax_pct !== undefined && j.tax_pct !== '') ? Number(j.tax_pct) : 18;
  return {
    rate: (d && d.rate !== null && d.rate !== undefined && d.rate !== '') ? Number(d.rate) : (jr ? jr.value : null),
    tax: (d && d.tax_pct !== null && d.tax_pct !== undefined && d.tax_pct !== '') ? Number(d.tax_pct) : jobTax,
    override: !!(d && d.rate_override === true),
  };
}
const RATE_OVERRIDE_STYLE = 'color:#ca8a04;font-weight:700;';
// Company Settings (NTN, Destination) — Supreme Art Finance only. Loaded
// once at boot like Product Rate; refreshed after any add/edit/delete on
// the Company Settings modal (see openCompanySettings, Jobs toolbar).
// ── Company tolerance % (owner, 2026-11-04) ──
// How far a delivery may go over or under the PO: 5% on a 10,000 PO = 9,500 to 10,500.
// Set per company from the Jobs tab's Company Settings; read by everyone who records
// deliveries or reads the Jobs Report (GET /api/company-tolerances).
let companyTols = [];
async function loadCompanyTols() {
  try { companyTols = await api('GET', '/api/company-tolerances'); } catch (e) { companyTols = []; }
}
// The settings row a job's company is: same name, same letters, or every word of one in the other (one match only).
function companyTolRow(client) {
  const name = String(client || '').trim().toLowerCase();
  if (!name) return null;
  const exact = companyTols.find(c => String(c.company || '').trim().toLowerCase() === name);
  if (exact) return exact;
  const sq = companySquash(client);
  const same = sq && companyTols.find(c => companySquash(c.company) === sq);
  if (same) return same;
  const want = companyTokens(client);
  if (!want.length) return null;
  const hits = companyTols.filter(c => { const have = companyTokens(c.company); return have.length && companyTokenSubset(want, have); });
  return hits.length === 1 ? hits[0] : null;
}
// A job's company as Company Settings names it ("ferozsons" -> "Ferozsons Laboratories Limited"); as typed
// when Company Settings has no row for it.
function companyNameOf(client) {
  const n = String(client || '').trim();
  const r = n ? companyTolRow(n) : null;
  return (r && String(r.company || '').trim()) || n;
}
function companyTolFor(client) {
  const r = companyTolRow(client);
  const v = r && r.tolerance_pct !== null && r.tolerance_pct !== undefined && r.tolerance_pct !== '' ? Number(r.tolerance_pct) : null;
  return Number.isFinite(v) ? v : null;
}
// A job's PO band: { po, pct, lo, hi }. null without a PO, for a MIL or shade-card job, or with no
// tolerance set (zeroIfNone: count it as 0% - exactly the PO).
function jobTolBand(j, zeroIfNone) {
  if (!j || isShadeOnly(j) || j.stock_group_name || j.group_job_id) return null;   // MIL jobs never count (owner, 2026-11-05)
  const po = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  if (!(po > 0)) return null;
  let pct = companyTolFor(j.client);
  if (pct === null) { if (!zeroIfNone) return null; pct = 0; }
  return { po, pct, lo: Math.round(po * (1 - pct / 100)), hi: Math.round(po * (1 + pct / 100)) };
}
// The delivery box's quantity: what is ready and not shipped, but no more than the
// tolerance still allows (the band's top less what has gone already).
function deliveryTolPrefill(j, shipped, readyLeft) {
  if (!(readyLeft > 0)) return '';
  const band = jobTolBand(j);
  if (!band) return readyLeft;
  const v = Math.min(readyLeft, Math.max(0, band.hi - shipped));
  return v > 0 ? v : '';
}
// Delivery details (owner, 2026-12-22): as at the Dispatch station, Delivered UC Qty is every Carton Shipper + Loose
// Carton Shipper line, qty in each x cartons - never more than the company's tolerance still allows on the PO. It can be
// typed by hand; the next shipper change sets it again.
function shipperTextPieces(t) { return shipperLines(t).reduce((a, l) => a + l.per * l.cartons, 0); }
function deliveryTolRoom(j) { const band = jobTolBand(j); return band ? Math.max(0, band.hi - totalDeliveredCartons(j)) : Infinity; }
function deliveryQtyNoteHtml(j, main, loose, qty) {
  const sum = +(shipperTextPieces(main) + shipperTextPieces(loose)).toFixed(3), room = deliveryTolRoom(j), q = parseFloat(qty) || 0;
  const n = v => (+v.toFixed(3)).toLocaleString();
  if (sum > room) return `<span style="color:#b91c1c;font-weight:700;">Shippers total ${n(sum)} - ${n(sum - room)} over the tolerance, ${n(room)} allowed</span>`;
  if (q > room) return `<span style="color:#b91c1c;font-weight:700;">${n(q - room)} over the tolerance, ${n(room)} allowed</span>`;
  if (!sum) return '';
  return sum === q ? '<span style="color:#166534;">= the shippers</span>' : `<span style="color:#b45309;font-weight:700;">Shippers total ${n(sum)}</span>`;
}
function deliveryQtyNote(jobId) {
  const v = id => (document.getElementById(id) || {}).value || '', el = document.getElementById('deliv-qty-note'), j = jobs.find(x => x.id === jobId);
  if (el && j) el.innerHTML = deliveryQtyNoteHtml(j, v('deliv-cartons-packets'), v('deliv-loose-packets'), v('deliv-cartons'));
}
function deliveryQtyFromShippers(jobId) {
  const v = id => (document.getElementById(id) || {}).value || '', q = document.getElementById('deliv-cartons'), j = jobs.find(x => x.id === jobId);
  if (!q || !j) return;
  const sum = shipperTextPieces(v('deliv-cartons-packets')) + shipperTextPieces(v('deliv-loose-packets'));
  if (sum > 0) { q.value = String(+Math.min(sum, deliveryTolRoom(j)).toFixed(3)); q.dataset.auto = '1'; }
  else if (q.dataset.auto === '1') { q.value = ''; q.dataset.auto = ''; }
  deliveryQtyNote(jobId);
}
async function saveDeliveryShipper(jobId, key, value) {
  await saveDeliveryDraft(jobId, key, value);
  const q = document.getElementById('deliv-cartons');
  if (q && q.dataset.auto !== undefined) await saveDeliveryDraft(jobId, 'cartons', q.value);
}
function deliveryTolLine(j, shipped, readyLeft) {
  const band = jobTolBand(j);
  if (!band) return '';
  const room = Math.max(0, band.hi - shipped);
  const n = v => Math.round(v).toLocaleString();
  return `<div style="margin-top:4px;font-size:12px;color:#1e40af;">Tolerance <b>&plusmn;${band.pct}%</b>: deliver <b>${n(band.lo)} &ndash; ${n(band.hi)}</b> on the PO of ${n(band.po)}${shipped ? ` &middot; ${n(room)} more allowed` : ''}${readyLeft > 0 ? ` &middot; ready ${n(readyLeft)} &rarr; <b>${n(Math.min(readyLeft, room))}</b> within tolerance` : ''}${readyLeft > room ? ` <span style="color:#b91c1c;font-weight:700;">(${n(readyLeft - room)} over)</span>` : ''}</div>`;
}
function jrDeliveredState(j, SF) { return tolState(j, totalDeliveredCartons(j) || parseFloat(String(j.delqty || '').replace(/[^0-9.\-]/g, '')) || 0, isDone(j) || (SF && SF.closed)); }
function tolState(j, got, closed) {
  const band = jobTolBand(j, true);
  if (!band) return { delivState: '', delivTip: '' };
  const n = v => Math.round(v).toLocaleString();
  const tip = `PO ${n(band.po)} ±${band.pct}% = ${n(band.lo)} to ${n(band.hi)} · delivered ${n(got)}`;
  // Written on the Jobs Report by jrDelivNotes (owner, 2026-12-26; colours before). Short of the PO but within the
  // tolerance is said on hover only.
  if (got > band.hi) return { delivState: 'over', delivTip: 'Above the tolerance: ' + tip };
  if (closed && got < band.lo) return { delivState: 'under', delivTip: 'Below the tolerance: ' + tip };
  if (closed && got < band.po) return { delivState: '', delivTip: 'Less than the PO, within the tolerance: ' + tip };
  return { delivState: '', delivTip: '' };
}
// Every company name: on jobs and in Company Settings, one each.
function companyNamesAll() {
  const seen = new Map();
  for (const c of companyTols) { const n = String(c.company || '').trim(); if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n); }
  for (const j of (jobs || [])) { const n = String(j.client || '').trim(); if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n); }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
function companyNamesDatalistHtml() {
  return '<datalist id="company-names-dl">' + companyNamesAll().map(n => `<option value="${esc(n)}">`).join('') + '</datalist>';
}
// The Jobs tab's Company Settings: add a company, set each one's tolerance %.
function openCompanyTolerances() {
  if (!document.getElementById('ct-other-css')) document.head.insertAdjacentHTML('beforeend', `<style id="ct-other-css">
    .ct-other { margin-top: 3px; font-size: 12px; color: #92400e; }
    .ct-edit { border: 0; background: none; cursor: pointer; color: var(--text2); font-size: 14px; padding: 0 4px; }
    .ct-edit:hover { color: #A32D2D; }
    .ct-other .ct-fix { padding: 1px 10px; font-size: 11.5px; margin-left: 4px; border-color: #d97706; color: #92400e; }
  </style>`);
  const can = isSuperAdmin() || hasPerm('job_btn_company_settings', 'yes');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <h2>Company Settings</h2>
    ${can ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px;">
      <div style="flex:1 1 220px;min-width:0;"><label class="form-label">New company</label><input type="text" id="ct-new-name" list="company-names-dl" autocomplete="off" placeholder="Company name"></div>
      <div style="flex:0 0 120px;"><label class="form-label">Tolerance %</label><input type="number" id="ct-new-pct" min="0" max="100" step="any" placeholder="e.g. 5"></div>
      <button class="btn btn-primary" onclick="addCompanyTolerance()">+ Add</button>
    </div>${companyNamesDatalistHtml()}` : ''}
    <input type="text" id="ct-search" placeholder="Search company…" oninput="renderCompanyTolList()" style="margin-bottom:8px;">
    <div id="ct-list" style="max-height:55vh;overflow:auto;"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
  renderCompanyTolList();
}
// Settings rows, then companies on jobs that have none yet (setting one adds it).
function companyTolListRows() {
  const rows = companyTols.map(c => ({ id: c.id, company: String(c.company || '').trim(), pct: c.tolerance_pct, jobs: 0, ids: [], other: new Map() }));
  for (const j of (jobs || [])) {
    const n = String(j.client || '').trim();
    if (!n) continue;
    const hit = companyTolRow(n);
    const row = hit ? rows.find(r => r.company.toLowerCase() === String(hit.company || '').trim().toLowerCase()) : rows.find(r => r.company.toLowerCase() === n.toLowerCase());
    if (row) {
      row.jobs++; row.ids.push(j.id);
      // Typed another way on the job (owner, 2026-11-14) - shown under the row with a Fix.
      const k = n.toLowerCase();
      if (row.other && k !== row.company.toLowerCase()) row.other.set(k, (row.other.get(k) || 0) + 1);
    } else rows.push({ company: n, pct: null, jobs: 1, ids: [j.id] });
  }
  return rows.sort((a, b) => a.company.localeCompare(b.company));
}
function renderCompanyTolList() {
  const el = document.getElementById('ct-list'); if (!el) return;
  const can = isSuperAdmin() || hasPerm('job_btn_company_settings', 'yes');
  const q = String((document.getElementById('ct-search') || {}).value || '').trim().toLowerCase();
  const rows = companyTolListRows().filter(r => !q || searchMatch(r.company, q));
  el.innerHTML = rows.length ? `<div class="table-box"><table style="width:100%;border-collapse:collapse;font-size:13px;">
    <thead><tr style="background:var(--bg2);"><th style="text-align:left;padding:6px 8px;">Company</th><th style="text-align:right;padding:6px 8px;width:130px;">Tolerance %</th>${can ? '<th style="width:70px;"></th>' : ''}</tr></thead>
    <tbody>${rows.map(r => `<tr style="border-bottom:1px solid var(--border);">
      <td style="padding:6px 8px;">${esc(r.company)}${can && r.id ? ` <button type="button" class="ct-edit" onclick="renameCompanyTol(${r.id})" title="Edit the name - it changes on all this company's jobs">Edit</button>` : ''} ${r.jobs ? `<a data-company="${esc(r.company)}" onclick="companyJobsList(this.dataset.company)" style="font-size:11.5px;color:#1d4ed8;cursor:pointer;text-decoration:underline;" title="Open this company's jobs">${r.jobs} job${r.jobs === 1 ? '' : 's'} &rsaquo;</a>` : '<small style="color:var(--text2);">0 jobs</small>'}${companyTolOtherHtml(r, can)}</td>
      <td style="padding:4px 8px;text-align:right;">${can
        ? `<input type="number" min="0" max="100" step="any" value="${r.pct === null || r.pct === undefined ? '' : esc(String(+r.pct))}" placeholder="none" data-company="${esc(r.company)}" onchange="saveCompanyTol(this.dataset.company, this.value)" style="width:90px;padding:4px 6px;text-align:right;">`
        : (r.pct === null || r.pct === undefined ? '<span style="color:var(--text3);">none</span>' : esc(String(+r.pct)) + '%')}</td>
      ${can ? `<td style="padding:4px 8px;text-align:right;">${(!r.jobs && r.id) ? `<button class="btn btn-sm btn-danger" data-company="${esc(r.company)}" onclick="deleteCompanyTol(${r.id}, this.dataset.company)" title="No jobs under this company - delete it">Delete</button>` : ''}</td>` : ''}
    </tr>`).join('')}</tbody></table></div>` : '<div style="color:var(--text3);font-style:italic;padding:10px;">No companies match.</div>';
}
// "On jobs as ..." under a Company Settings row: the other ways its jobs have the company typed.
function companyTolOtherHtml(r, can) {
  if (!r.other || !r.other.size) return '';
  return [...r.other.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => `<div class="ct-other">&#9888; On ${n} job${n === 1 ? '' : 's'} as &ldquo;${esc(name)}&rdquo;${can && r.id ? ` <button class="btn btn-sm ct-fix" data-from="${esc(name)}" data-company="${esc(r.company)}" data-n="${n}" onclick="fixCompanyJobs(${r.id}, this.dataset.from, this.dataset.company, +this.dataset.n)" title="Change these jobs to ${esc(r.company)}">Fix</button>` : ''}</div>`).join('');
}
// Edit a company's name (owner, 2026-11-14): changes on all its jobs, the ones typed another way too.
async function renameCompanyTol(id) {
  const r = companyTolListRows().find(x => x.id === id);
  if (!r) return;
  const others = r.other ? [...r.other.keys()] : [];
  const to = await promptDialog({ title: 'Edit company name', defaultValue: r.company, confirmText: 'Save',
    message: `The new name goes on all ${r.jobs} job${r.jobs === 1 ? '' : 's'} of ${r.company}${others.length ? ` (the ones typed as ${others.map(o => '"' + o + '"').join(', ')} too)` : ''}, and its client logins.` });
  if (to === null || to === undefined) return;
  const name = String(to).trim().replace(/\s+/g, ' ');
  if (!name || name === r.company) return;
  const other = companyTols.find(c => c.id !== id && String(c.company || '').trim().toLowerCase() === name.toLowerCase());
  if (other) {
    const ok = await confirmDialog({ title: `"${other.company}" is already a company`, confirmText: 'Join them',
      message: `Join the two? All ${r.jobs} job${r.jobs === 1 ? '' : 's'} of ${r.company} move to ${other.company}, and "${r.company}" leaves Company Settings. ${other.company}'s tolerance stays.` });
    if (!ok) return;
  }
  showSaving(true);
  try {
    const res = await api('POST', `/api/company-tolerances/${id}/rename`, { to: name, also: others });
    await Promise.all([loadCompanyTols(), loadJobs()]);
    notify(res.merged ? `Joined into ${res.company} · ${res.jobs} job${res.jobs === 1 ? '' : 's'}` : `Renamed to ${res.company || name} · ${res.jobs} job${res.jobs === 1 ? '' : 's'}`);
    if (document.getElementById('ct-list')) renderCompanyTolList(); else openCompanyTolerances();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function fixCompanyJobs(id, from, company, n) {
  const ok = await confirmDialog({ title: 'Fix the company name?', message: `${n} job${n === 1 ? '' : 's'} with the company typed as "${from}" will be changed to "${company}". Client logins on "${from}" move too.`, confirmText: 'Fix' });
  if (!ok) return;
  showSaving(true);
  try {
    const r = await api('POST', `/api/company-tolerances/${id}/fix-jobs`, { from });
    await loadJobs();
    notify(`${company}: ${r.jobs} job${r.jobs === 1 ? '' : 's'} fixed${r.users ? ` · ${r.users} client login${r.users === 1 ? '' : 's'}` : ''}`);
    if (document.getElementById('ct-list')) renderCompanyTolList(); else openCompanyTolerances();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// A company's jobs, newest first; a job clicked opens its job card (company and the rest editable there).
function companyJobsList(company) {
  const row = companyTolListRows().find(r => r.company === company);
  const list = (row ? row.ids : []).map(id => (jobs || []).find(j => j.id === id)).filter(Boolean).sort((a, b) => b.id - a.id);
  const body = document.querySelector('#modal-root .modal'); if (!body) return;
  const td = 'padding:6px 8px;border-bottom:1px solid var(--border);';
  body.innerHTML = `<h2>${esc(company)}</h2>
    <div style="margin-bottom:8px;"><button class="btn btn-sm" onclick="openCompanyTolerances()">All companies</button></div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">${list.length} job${list.length === 1 ? '' : 's'}. Click a job to open its job card - change its Company, or anything else, and save there.</div>
    <div style="max-height:60vh;overflow:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th style="text-align:left;${td}">Job</th><th style="text-align:left;${td}">Name</th><th style="text-align:left;${td}">Company on the job</th><th style="text-align:left;${td}">Stage</th><th style="text-align:right;${td}">PO Qty</th></tr></thead>
      <tbody>${list.map(j => `<tr class="cv-summary-row" style="cursor:pointer;" onclick="companyJobOpen(${j.id})">
        <td style="${td}font-weight:700;">E-${j.id}</td>
        <td style="${td}">${esc(j.name || '')}</td>
        <td style="${td}">${esc(j.client || '')}</td>
        <td style="${td}">${esc(isDone(j) ? 'Delivered' : (STAGES[j.stage_index || 0] || ''))}</td>
        <td style="${td}text-align:right;">${esc(String(j.qty || ''))}</td>
      </tr>`).join('')}</tbody></table></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`;
}
function companyJobOpen(id) { closeModal(); openEdit(id); }
async function saveCompanyTol(company, value) {
  showSaving(true);
  try {
    await api('POST', '/api/company-tolerances', { company, tolerance_pct: String(value).trim() });
    await loadCompanyTols();
    notify(String(value).trim() === '' ? `${company}: no tolerance` : `${company}: tolerance ${value}%`);
    renderCompanyTolList();
    if (document.getElementById('jr-content') && typeof renderJobsReport === 'function') renderJobsReport();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteCompanyTol(id, company) {
  const ok = await confirmDialog({ title: `Delete "${company}"?`, message: 'It has no jobs. It leaves Company Settings, with its tolerance (and any NTN / Destination set for the Sale Report).', danger: true, confirmText: 'Delete' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/company-tolerances/${id}`);
    await loadCompanyTols();
    if (typeof loadCompanySettings === 'function' && Array.isArray(companySettings) && companySettings.length) await loadCompanySettings();
    notify(`Deleted "${company}"`);
    renderCompanyTolList();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function addCompanyTolerance() {
  const name = String((document.getElementById('ct-new-name') || {}).value || '').trim();
  const pct = String((document.getElementById('ct-new-pct') || {}).value || '').trim();
  if (!name) { await alertDialog({ title: 'Company name required', message: 'Type the company name.', kind: 'warn' }); return; }
  await saveCompanyTol(name, pct);
  const a = document.getElementById('ct-new-name'), b = document.getElementById('ct-new-pct');
  if (a) a.value = ''; if (b) b.value = '';
}

async function loadCompanySettings() {
  try {
    companySettings = await api('GET', '/api/company-settings');
  } catch (e) {
    companySettings = [];
  }
}
// Case-insensitive lookup by company name — matches job.client.
function companySettingsFor(company) {
  const name = String(company || '').trim().toLowerCase();
  if (!name) return null;
  return companySettings.find(c => String(c.company || '').trim().toLowerCase() === name) || null;
}
// Job cards carry whatever the shop writes ("Shaigan Pharma", "Stanley")
// while Company Settings holds the registered name ("Shaigan Pharmaceuticals
// Pvt Ltd"), so names are compared as words, not as raw text: the same word
// spelt long or short counts as one, and legal suffixes are ignored entirely.
const COMPANY_WORD_SYNONYMS = {
  pharmaceutical: 'pharma', pharmaceuticals: 'pharma', pharmaceutica: 'pharma',
  laboratory: 'lab', laboratories: 'lab', labs: 'lab',
  foods: 'food', industries: 'industry', intl: 'international',
  pak: 'pakistan',
};
// 'lt' is a truncated 'ltd' ("Herbion Pakistan Pvt Lt").
const COMPANY_WORD_NOISE = new Set(['pvt', 'private', 'ltd', 'lt', 'limited', 'co', 'company', 'inc', 'corp', 'corporation', 'the', 'and']);
// Trade words that shops drop or swap freely — "Herbion Pharma" and
// "Herbion Pakistan" are one company. Only consulted as a FALLBACK when a
// full-word match finds nothing, and never allowed to empty a name.
const COMPANY_GENERIC_WORDS = new Set(['pharma', 'lab', 'food', 'industry', 'international', 'pakistan', 'group']);
const coreCompanyTokens = (toks) => {
  const core = toks.filter(t => !COMPANY_GENERIC_WORDS.has(t));
  return core.length ? core : toks;
};
// One side's words all present in the other, in ANY order — so the
// registered name's extra middle words ("Global PHARMACEUTICAL Pakistan")
// don't break a shorter job-card spelling ("Global Pakistan").
const companyTokenSubset = (a, b) => a.length > 0 && b.length > 0 &&
  (a.every(t => b.includes(t)) || b.every(t => a.includes(t)));
// Spacing and punctuation never decide a match: "GlobalPak" = "Global Pak".
const companySquash = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// Every space-free spelling a name could reasonably take: each generic
// word optionally dropped, each word optionally in its short form. So
// "Global Pharmaceutical Pakistan" also answers to "globalpakistan" and
// "globalpak" written as one word.
const COMPANY_SHORT_FORMS = { pakistan: 'pak' };
function companyJoinedVariants(toks) {
  let acc = [''];
  for (const t of toks) {
    const opts = new Set([t]);
    if (COMPANY_SHORT_FORMS[t]) opts.add(COMPANY_SHORT_FORMS[t]);
    if (COMPANY_GENERIC_WORDS.has(t)) opts.add('');
    const next = [];
    for (const a of acc) for (const o of opts) next.push(a + o);
    acc = next;
  }
  return new Set(acc.filter(Boolean));
}
function companyTokens(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter(Boolean)
    .map(t => COMPANY_WORD_SYNONYMS[t] || t)
    .filter(t => !COMPANY_WORD_NOISE.has(t));
}
function resolveCompanySettings(company) {
  const name = String(company || '').trim().toLowerCase();
  if (!name) return null;
  const exact = companySettings.find(c => String(c.company || '').trim().toLowerCase() === name);
  if (exact) return exact;
  // Same letters, different spacing/punctuation → same company.
  const squashed = companySquash(company);
  const spaceFree = squashed && companySettings.find(c => companySquash(c.company) === squashed);
  if (spaceFree) return spaceFree;
  const want = companyTokens(company);
  if (!want.length) return null;
  // Graded matching, strictest first; stop at the first grade with hits:
  //   1) every word of one side appears in the other (any order) —
  //      "Global Pakistan" ⊆ "Global Pharmaceutical Pakistan".
  //   2) the same after dropping generic trade words from both sides —
  //      "Herbion Pharma" → "herbion" vs "Herbion Pakistan" → "herbion".
  //   3) those core words squashed together — catches one-word spellings.
  const grades = [
    (a, b) => companyTokenSubset(a, b),
    (a, b) => companyTokenSubset(coreCompanyTokens(a), coreCompanyTokens(b)),
    (a, b) => { const va = companyJoinedVariants(a); return [...companyJoinedVariants(b)].some(v => va.has(v)); },
  ];
  let hits = [];
  for (const match of grades) {
    hits = companySettings.filter(c => {
      const have = companyTokens(c.company);
      return have.length && match(want, have);
    });
    if (hits.length) break;
  }
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    // A bare "Stanley" or "Global" when both a pharma and a non-pharma company
    // of that name are on file means the pharma one — that's the core business.
    // A name that matches word for word still wins over that default.
    const sameLength = hits.filter(c => companyTokens(c.company).length === want.length);
    if (sameLength.length === 1) return sameLength[0];
    const pharma = hits.filter(c => companyTokens(c.company).includes('pharma'));
    if (pharma.length === 1) return pharma[0];
  }
  // Still ambiguous: leave it blank rather than put one company's NTN on
  // another's invoice.
  return null;
}
// Rs 12.5, Rs 12 (no trailing zeros) — up to 2 decimal places.
function fmtRate(n) { return 'Rs ' + Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 }); }
// Text for the top-of-tile Rate fact, shared by both tile renderers (each
// wraps this in its own label markup — the two use different conventions).
// Shows the job's own saved rate plainly; shows the Product Rate table's
// current suggestion in a lighter, explicitly-labeled way so it's never
// mistaken for a rate that's actually been set on this job.
function rateFactText(job) {
  if (!hasPerm('job_btn_pricing', 'view')) return '';
  const r = effectiveRate(job);
  if (!r) return '';
  return r.suggested
    ? `${fmtRate(r.value)} <span style="color:var(--text2);font-style:italic;">(suggested)</span>`
    : fmtRate(r.value);
}

// Machine dropdown source for the Job Card. Falls back to the hardcoded
// MACHINES const if the API is unreachable (auth error, transient 500)
// so the form is never blank.
async function loadPrintingMachines() {
  try {
    // Role id in the operators table is 'print' (not 'printing').
    const list = await api('GET', '/api/operators/machines?role=print');
    printingMachines = Array.isArray(list) ? list : [];
  } catch {
    printingMachines = null;
  }
}

// Station loader, called on every PIN. The terminal already holds the whole
// list from page load, so this asks only for what changed since (~10 KB).
// It used to replace `jobs` with the ?active=1 list (1.3 MB) every time. That
// left the synced list without its delivered jobs, so the next changed-only
// refresh found job numbers it didn't have and re-downloaded everything
// (7.5 MB) - once per PIN, about a fifth of a day's Vercel Fast Origin
// Transfer in Nov 2026. ?active=1 is now only the fallback for a terminal
// whose page-load list never arrived; never assign `jobs` a partial list
// while jobsSyncAt is set.
async function loadJobsForStation() {
  try {
    if (jobsSyncAt) await fetchJobsSynced(false);
    else jobs = await api('GET', '/api/jobs?active=1');
  }
  catch(e) { notify('Error loading jobs: ' + e.message); }
}

async function loadInventory(opts) {
  try {
    // Fetch dropdown-hidden list in parallel — cheap and needed for the brand/
    // supplier suggestion filtering in invDistinct(). Non-blocking failure.
    const hiddenP = loadDropdownHidden();
    const fresh = await api('GET', '/api/inventory');
    // The 1-minute background refresh redraws nothing when stock is unchanged.
    const sameAsBefore = !!(opts && opts.fromPoll) && JSON.stringify(fresh) === JSON.stringify(inventoryAll);
    inventoryAll = fresh;
    // Not an item that only passed offcut from job to job through the Offcut queue (owner, 2026-12-14) - it never
    // held stock; inventoryAll keeps it so its job's paper is still named.
    inventory = inventoryAll.filter(i => !i.deleted_at && !i.pass_through_only);
    await hiddenP;
    if (sameAsBefore) return;
    if (mode === 'inventory') {
      renderInventory();
      // Refresh daily stats whenever inventory reloads (after edits, deletes,
      // adding stock, etc.). Runs in the background — render isn't blocked.
      loadDailyStats();
    }
    // When viewing Jobs, re-render so each pending job's "Issue Stock" button
    // recomputes its red/green state against the freshly loaded balances.
    // Cheap — renderJobs is a pure-render of an in-memory array.
    if (mode === 'jobs') renderJobs();
  } catch(e) {
    notify('Error loading inventory: ' + e.message);
  }
}

// Keep one shared selection shape physically moving between sibling tabs.
// Reusable for both the top app modes and the Jobs status tabs.
// Two-row top bar when the tabs, the logo and the name / Logout do not fit one
// line (see .topbar-stacked). Under 1200px the media rules already stack it.
function fitTopbar() {
  const bar = document.querySelector('.topbar'), nav = document.getElementById('mode-switch');
  if (!bar || !nav) return;
  const was = bar.classList.contains('topbar-stacked');
  bar.classList.remove('topbar-stacked');
  bar.classList.add('is-measuring');   // the date only sits in here when the bar has two rows
  // The menu has a row of its own on every page, the Station's too (public/layout.css; owner, 2026-12-30).
  const ownRow = !!document.body.dataset.mode;
  const tight = window.innerWidth > 1200 && bar.offsetParent !== null
    && (ownRow || nav.scrollWidth > nav.clientWidth + 1 || bar.scrollWidth > bar.clientWidth + 1);
  bar.classList.toggle('topbar-stacked', tight);
  bar.classList.remove('is-measuring');
  document.body.classList.toggle('topbar-stacked', tight);
  placeAppDate();
  if (tight !== was && nav.classList.contains('flow-connected')) requestAnimationFrame(() => syncFlowingTabIndicator(nav));
}
// The top bar's real height: the Warnings / Ready columns start right under it.
function watchTopbarHeight() {
  const bar = document.querySelector('.topbar');
  if (!bar || !window.ResizeObserver) return;
  new ResizeObserver(() => {
    if (bar.offsetHeight) document.documentElement.style.setProperty('--topbar-h', bar.offsetHeight + 'px');
  }).observe(bar);
}
// Where the date + Refresh sit, so they never hold a row of their own and nothing
// covers them (owner, 2026-12-27): in the red bar when it has two rows (tablets,
// phones, many tabs), else beside the first row of the open page.
function placeAppDate() {
  const el = document.getElementById('app-date'), notis = document.getElementById('right-notis');
  if (!el || !notis) return;
  const wide = window.innerWidth, mode = document.body.dataset.mode;
  const first = host => { if (host.firstElementChild !== el) host.prepend(el); };
  if (wide <= 1200 || document.body.classList.contains('topbar-stacked')) return first(document.querySelector('.topbar-right'));
  if (mode === 'jobs') {
    if (wide >= 1440) return first(notis);
    const tiles = document.querySelector('.jobs-hero-row');
    if (tiles.lastElementChild !== el) tiles.append(el);
    return;
  }
  const open = mode === 'reports'
    && [...document.querySelectorAll('#reports-mode .reports-group')].find(g => g.style.display === 'block');
  if (open && open.id === 'jobs-group') {   // its sub tabs run across the top
    const tabs = open.querySelector('.reports-sidebar');
    if (tabs.lastElementChild !== el) tabs.append(el);
  } else if (open) first(open.querySelector('.reports-content'));
  else if (el.nextElementSibling !== notis) notis.before(el);
}
window.addEventListener('resize', placeAppDate);
document.addEventListener('DOMContentLoaded', watchTopbarHeight);
function syncFlowingTabIndicator(containerOrId) {
  if (containerOrId === 'mode-switch' || (containerOrId && containerOrId.id === 'mode-switch')) fitTopbar();
  const box = typeof containerOrId === 'string'
    ? document.getElementById(containerOrId)
    : containerOrId;
  if (!box) return;
  box.classList.add('flow-connected');
  let indicator = box.querySelector(':scope > .flowing-tab-indicator');
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = 'flowing-tab-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    box.appendChild(indicator);
  }
  const active = box.querySelector(':scope > button.active');
  if (!active || active.offsetParent === null) return;
  const x = active.offsetLeft;
  const w = active.offsetWidth;
  box.style.setProperty('--flow-x', `${x}px`);
  box.style.setProperty('--flow-w', `${w}px`);
  // On a phone / tablet the tabs are a sideways-scrolling row: bring the
  // open tab into view (centred) so it is never hidden off the edge.
  if (box.scrollWidth > box.clientWidth + 1) {
    const target = Math.max(0, Math.round(x - (box.clientWidth - w) / 2));
    // A direct jump: a smooth scroll gets cut short by the tab's own grow animation.
    if (Math.abs(box.scrollLeft - target) > 4) box.scrollLeft = target;
  }
  if (!syncFlowingTabIndicator.resizeBound) {
    syncFlowingTabIndicator.resizeBound = true;
    window.addEventListener('resize', () => {
      fitTopbar();
      syncFlowingTabIndicator('mode-switch');
      syncFlowingTabIndicator('tabs-wrap');
    });
  }
}

// Vertical version of the shared liquid selector for every Reports group.
// It measures the active row so section headings and role-hidden rows do not
// disturb the travel distance.
// The Reports tab button takes you back to the report you left (Stock Out,
// Sale Report...) exactly as it was - filters, scroll, figures. Nothing is
// fetched: the report is still on the page, only hidden (owner, 2026-10-12).
// Clicking Reports while already in Reports, or after "Back" to the report
// cards, shows the cards as before.
let lastReportsGroup = null;
function openReportsTab() {
  if (mode === 'reports') { setMode('reports'); return; }
  const g = lastReportsGroup;
  setMode('reports');
  const el = g ? document.getElementById(g) : null;
  if (!el || mode !== 'reports') return;
  const landing = document.getElementById('reports-landing');
  if (landing) landing.style.display = 'none';
  el.style.display = 'block';
  requestAnimationFrame(syncReportsFlowIndicators);
}
function syncReportsFlowIndicators() {
  document.querySelectorAll('#reports-mode .reports-sidebar').forEach(sidebar => {
    if (sidebar.offsetParent === null) return;
    sidebar.classList.add('report-flow-connected');
    let indicator = sidebar.querySelector(':scope > .report-flowing-indicator');
    if (!indicator) {
      indicator = document.createElement('span');
      indicator.className = 'report-flowing-indicator';
      indicator.setAttribute('aria-hidden', 'true');
      sidebar.appendChild(indicator);
    }
    const active = sidebar.querySelector(':scope > .rsb-item.active');
    if (!active || active.offsetParent === null) return;
    const sidebarRect = sidebar.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const y = activeRect.top - sidebarRect.top + sidebar.scrollTop;
    const h = activeRect.height;
    const previousY = Number(sidebar.dataset.reportFlowY);
    const moved = Number.isFinite(previousY) && Math.abs(previousY - y) > 1;
    sidebar.style.setProperty('--report-flow-y', `${y}px`);
    sidebar.style.setProperty('--report-flow-h', `${h}px`);
    // On a phone the menu is one swipe row (CSS, max-width 800px): the
    // highlight also needs the chip's x and width, and the open chip is
    // scrolled into view.
    sidebar.style.setProperty('--report-flow-x', `${active.offsetLeft}px`);
    sidebar.style.setProperty('--report-flow-w', `${active.offsetWidth}px`);
    if (sidebar.scrollWidth > sidebar.clientWidth + 1) {
      sidebar.scrollLeft = Math.max(0, active.offsetLeft - (sidebar.clientWidth - active.offsetWidth) / 2);
    }
    sidebar.dataset.reportFlowY = String(y);
    if (moved) {
      sidebar.classList.remove('is-report-flowing');
      void sidebar.offsetWidth;
      sidebar.classList.add('is-report-flowing');
      clearTimeout(sidebar._reportFlowTimer);
      sidebar._reportFlowTimer = setTimeout(() => sidebar.classList.remove('is-report-flowing'), 1180);
    }
  });
  if (!syncReportsFlowIndicators.resizeBound) {
    syncReportsFlowIndicators.resizeBound = true;
    window.addEventListener('resize', () => requestAnimationFrame(syncReportsFlowIndicators));
  }
}

// Mode (top-level page) switching — toggles between Jobs / Inventory / Users
// and swaps the topbar's primary action button accordingly.
// The Jobs-row "+ New Job": on the Jobs tab, for whoever can see it. Also run
// at startup - the app opens on Jobs without a setMode (owner, 2026-10-29).
function syncJobsNewBtn(m = mode) {
  const b = document.getElementById('jobs-new-btn');
  if (b) b.style.display = (m === 'jobs' && seeBtn('job_btn_new_job')) ? '' : 'none';
  // DC shortcut for the PM (owner, 2026-12-07) - whoever may PM-check.
  const dc = document.getElementById('jobs-dc-btn');
  if (dc) dc.style.display = (m === 'jobs' && typeof pmcOrderCanEdit === 'function' && pmcOrderCanEdit()) ? '' : 'none';
  // Gate Pass beside it (owner, 2026-12-29) - see gate-pass.js.
  const gpb = document.getElementById('jobs-gp-btn');
  if (gpb) gpb.style.display = (m === 'jobs' && typeof gpCanMake === 'function' && gpCanMake()) ? '' : 'none';
}
function setMode(m) {
  // Role gates — collapse any disallowed tab to the user's home tab so
  // disallowed views can't be reached even via a stray setMode() call.
  // Operators fall back to Station, but which tabs they may reach is the
  // Access Register's call, not a hardcoded list: this used to pin them to
  // Jobs + Station outright, so granting an operator the Reports tab showed
  // the button and then bounced them straight back to Station. By default
  // they still hold only job_tab_access and station_access, so the tabs they
  // land on are unchanged until someone grants them more.
  // The Forms tab was removed (2026-09-29) - a stale call lands on the home tab.
  if (m === 'forms') m = firstAllowedTab();
  if (isOperator() && !tabAllowed(m)) m = 'station';
  // Store Manager has no business on Stickers/Station.
  if (isStoreManager() && (m === 'stickers' || m === 'station')) m = 'inventory';
  // Users tab: admin (full), ceo (read-only — every write button is
  // tagged .ceo-hide), and production_manager (operators-only — the
  // Authorized Users + Recent Activity sections are tagged .pm-hide
  // so PM lands on a Users tab that's effectively just the Floor
  // Operators roster). Everyone else is bounced to Jobs.
  if (m === 'users' && !isSuperAdmin() && !isAdmin() && !hasRole('ceo') && !isProductionManager() && !isFinance()) m = 'jobs';
  // Client View tab — admin preview only. Store manager / operator get
  // bounced to Jobs since they don't have the role gate for it. Finance
  // may enter to see the role-block-msg placeholder.
  if (m === 'client-view' && !isSuperAdmin() && !isAdmin() && !hasRole('ceo') && !isProductionManager() && !isFinance()) m = 'jobs';
  // Station tab: PIN-gated shop-floor terminal. Admin / PM / operator
  // process; CEO enters read-only (all write buttons are .ceo-hide, plus
  // a server-side reject on station-update for the ceo role). Finance
  // may enter to see the role-block-msg placeholder.
  if (m === 'station' && !canRunStation() && !isFinance()) m = 'jobs';
  // Every tab follows its Access Register row; a hidden one can't be entered.
  if (!tabAllowed(m)) m = firstAllowedTab();
  // Leaving Reports clears the Sale Report's per-column filters (session-scoped).
  if (mode === 'reports' && m !== 'reports') srResetColFilters();
  // ...and remembers which report was open, for the Reports button.
  if (mode === 'reports' && m !== 'reports') {
    const open = [...document.querySelectorAll('#reports-mode .reports-group')].find(g => g.style.display !== 'none');
    lastReportsGroup = open ? open.id : null;
  }
  // Leaving Inventory undoes the filters a report-row jump applied, however
  // the user leaves — Back button, top-bar tab, or a bounce above.
  if (m !== 'inventory') invClearReturn();
  // Same for a jump into Jobs (Product Rate history -> a job).
  if (jobsReturn && m !== (jobsReturn.where || 'jobs')) jobsClearReturn();
  mode = m;
  // Every top tab but Jobs and the Station may count or list old jobs: bring in the archive, then open it again.
  // Not Production Planning: the server sends each row's job with the plan, so it needs none of them.
  if (m !== 'jobs' && m !== 'station' && m !== 'production-planning') jobsArchiveFor(() => { if (mode !== m) return; if (m === 'products') productsRedrawSoon(); else setMode(m); });
  // For CSS: the phone / tablet rules leave the Station tab alone.
  document.body.dataset.mode = m;
  placeAppDate();
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
  requestAnimationFrame(() => syncFlowingTabIndicator('mode-switch'));
  document.getElementById('jobs-mode').style.display      = m === 'jobs' ? 'block' : 'none';
  document.getElementById('products-mode').style.display  = m === 'products' ? 'block' : 'none';
  const dtEl = document.getElementById('design-tasks-mode');
  if (dtEl) dtEl.style.display = m === 'design-tasks' ? 'block' : 'none';
  const poEl = document.getElementById('po-register-mode');
  if (poEl) poEl.style.display = m === 'po-register' ? 'block' : 'none';
  const ppEl = document.getElementById('production-planning-mode');
  if (ppEl) ppEl.style.display = m === 'production-planning' ? 'block' : 'none';
  document.getElementById('inventory-mode').style.display = m === 'inventory' ? 'block' : 'none';
  const cartonEl = document.getElementById('carton-shippers-mode');
  if (cartonEl) cartonEl.style.display = m === 'carton-shippers' ? 'block' : 'none';
  const platesEl = document.getElementById('plates-mode');
  if (platesEl) platesEl.style.display = m === 'plates' ? 'block' : 'none';
  const storeEl = document.getElementById('store-mode');
  if (storeEl) storeEl.style.display = m === 'store' ? 'block' : 'none';
  document.getElementById('reports-mode').style.display   = (m === 'reports' || m === 'mgr-dp') ? 'block' : 'none';
  document.body.classList.toggle('mgr-dp-on', m === 'mgr-dp');
  if (m === 'mgr-dp') { openReportsGroup('daily-production-group'); openDailyProduction(); }
  if (m !== 'mgr-operators') opsSectionGoHome();
  document.getElementById('stickers-mode').style.display  = m === 'stickers' ? 'block' : 'none';
  document.getElementById('users-mode').style.display     = m === 'users' ? 'block' : 'none';
  const dashEl = document.getElementById('dashboard-mode');
  if (dashEl) dashEl.style.display = m === 'dashboard' ? 'block' : 'none';
  document.getElementById('station-mode').style.display   = m === 'station' ? 'block' : 'none';
  const mgrOpsEl = document.getElementById('mgr-operators-mode');
  if (mgrOpsEl) mgrOpsEl.style.display = m === 'mgr-operators' ? 'block' : 'none';
  if (m === 'mgr-operators') mgrOpsLoad();
  const clientViewEl = document.getElementById('client-view-mode');
  if (clientViewEl) clientViewEl.style.display = m === 'client-view' ? 'block' : 'none';
  const factoryEl = document.getElementById('factory-mode');
  if (factoryEl) factoryEl.style.display = m === 'factory' ? 'block' : 'none';
  // Project Animation: stop drawing the 3D view while its tab is off screen.
  if (m !== 'client-view' && typeof clientAnim !== 'undefined' && clientAnim['client-view']) clientAnim['client-view'].setActive(false);
  if (m !== 'factory' && typeof clientAnim !== 'undefined' && clientAnim.factory) clientAnim.factory.setActive(false);
  if (typeof syncClientAnimTimer === 'function') syncClientAnimTimer();
  const addBtn    = document.getElementById('topbar-add');
  const exportBtn = document.getElementById('topbar-export');
  const refreshBtn= document.getElementById('app-date-refresh');
  // Jobs keeps its + New Job on the number-tiles row instead (owner, 2026-10-24).
  syncJobsNewBtn(m);
  // ...and Inventory its + New Paper (owner, 2026-10-24).
  const invNewBtn = document.getElementById('inv-new-btn');
  if (invNewBtn) invNewBtn.style.display = (m === 'inventory' && seeBtn('inv_btn_add_paper')) ? '' : 'none';
  const invPattiBtn = document.getElementById('inv-patti-btn');
  if (invPattiBtn) invPattiBtn.style.display = (m === 'inventory' && seeBtn('inv_btn_add_patti')) ? '' : 'none';
  syncOffcutQueueBtns();
  if (m === 'jobs') {
    addBtn.style.display = 'none';
    addBtn.textContent = '+ New Job';     addBtn.onclick = openAdd;
    exportBtn.style.display = '';
    if (refreshBtn) refreshBtn.style.display = '';
    render();
    loadDailyStats();   // fills the Daily Printed UC Qty card
  } else if (m === 'design-tasks') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterDesignTasks();
  } else if (m === 'production-planning') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterProductionPlanning();
  } else if (m === 'po-register') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterPoRegister();
  } else if (m === 'products') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    renderProductsTab();
  } else if (m === 'inventory') {
    addBtn.style.display = 'none';
    addBtn.textContent = '+ New Paper';   addBtn.onclick = openInvAdd;
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = '';
    // Offcuts are visible to everyone with inventory write — admin, PM,
    // AND store keeper. Owner change: store keeper handles day-to-day
    // stock and now needs the offcut side too.
    // (Both now sit on the number-tiles row: #inv-new-btn / #inv-offcut-btn.)
    renderInventory();
    loadDailyStats();   // fetch today's activity in the background
  } else if (m === 'reports') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    // Always land on the 3-card landing when entering Reports — leaves
    // any sub-view state intact in case the user navigates back into a
    // group, but presents the same starting screen every time.
    exitReportsGroup();
  } else if (m === 'stickers') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    initStickersTab();
  } else if (m === 'users') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    loadUsersAndAudit();
  } else if (m === 'carton-shippers') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterCartonShippers();
  } else if (m === 'plates') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    openPlateStore();
  } else if (m === 'store') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterStore();
  } else if (m === 'dashboard') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterCeoDashboard();
  } else if (m === 'client-view') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterClientView();
  } else if (m === 'factory') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    refreshClientAnim('factory');
  } else if (m === 'station') {
    addBtn.style.display = 'none';
    exportBtn.style.display = 'none';
    if (refreshBtn) refreshBtn.style.display = 'none';
    enterStation();
  }
  // Fixed-canvas behaviour for Station — calculator-app feel on tablets:
  // no pinch-zoom, no body scroll, content fits the viewport. Restored on
  // exit so the rest of the app keeps normal zoom.
  const vp = document.querySelector('meta[name="viewport"]');
  if (m === 'station') {
    document.body.classList.add('station-fixed');
    if (vp) vp.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover');
  } else {
    document.body.classList.remove('station-fixed');
    if (vp) vp.setAttribute('content', 'width=device-width, initial-scale=1.0');
  }
  if (m !== 'station') {
    stationClosePad?.();
    stationCloseQwerty?.();
  }
}
function refreshCurrent() {
  if (mode === 'jobs') loadJobs();
  else if (mode === 'inventory') loadInventory();
  else if (mode === 'users') loadUsersAndAudit();
  else if (mode === 'station') loadJobs().then(stationRender);
  else if (mode === 'client-view') loadClientViewJobs(true);
  else if (mode === 'carton-shippers') loadCartons();
}

