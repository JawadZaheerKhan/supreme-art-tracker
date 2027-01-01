// ── Plate Store + Plate Register (owner, 2026-11-23) ───────────────────
// Blank plates per size (each for its machines); a plate made at the CTP Station takes one out by itself. The
// Register lists every plate made, reused or removed, with its job, product, colour, size, reason and who.
let plateStoreTab = 'store', plateSizesCache = [], plateRegRows = null, plateRegFrom = '', plateRegTo = '', plateRegQ = '', plateRegSub = 'in';
const PLATE_REASON_TXT = { first: 'First set', damaged: 'Damaged', scratched: 'Scratched', worn: 'Worn out', artwork: 'Artwork changed', lost: 'Lost', size: 'New machine size', other: 'Other' };
const PLATE_TX_TXT = { 'store-in': 'Stock In (Store)', 'store-out': 'Stock Out (Store)', opening: 'Opening balance', delivery: 'Delivery', 'stock-in': 'Stock In', 'plate-made': 'Plate made (CTP)', 'new-job': 'New job', 'old-job': 'Old job', damaged: 'Damaged', adjustment: 'Adjustment', 'damaged-blank': 'Damaged blank', wasted: 'Wasted at CTP', test: 'Test plate' };
async function openPlateStore(tab) {
  plateStoreTab = tab || plateStoreTab || 'store';
  if (!plateRegFrom) { const t = localDateISO(); plateRegFrom = t.slice(0, 8) + '01'; plateRegTo = t; }
  // Its own top tab (owner, 2026-11-24): a page, not a popup.
  const root = document.getElementById('plates-root');
  if (!root) return;
  if (typeof mode !== 'undefined' && mode !== 'plates') { setMode('plates'); return; }
  root.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
      <button class="btn ${plateStoreTab === 'store' ? 'btn-primary' : ''}" onclick="openPlateStore('store')">Plate Store</button>
      <button class="btn ${plateStoreTab === 'register' ? 'btn-primary' : ''}" onclick="openPlateStore('register')">Register</button>
      <button class="btn ${plateStoreTab === 'process' ? 'btn-primary' : ''}" onclick="openPlateStore('process')">In Process</button>
    </div>
    <div id="plate-store-body" style="background:#fff;border:1px solid var(--border);border-radius:10px;padding:12px;">Loading…</div>`;
  if (plateStoreTab === 'store') await renderPlateStore();
  else if (plateStoreTab === 'process') await loadPlatesProcessApp();
  else await loadPlateRegister();
}
// ── CTP Station: Plates in process + Products (owner, 2026-11-24) ─────────────
// In process: the jobs whose plates are out on the floor (Printing .. Pasting). A job that gets Ready turns green and
// blinks until CTP taps "Picked up" (the plates are back) - then it leaves the list. Only jobs Ready from the day this
// started blink (the older ones were picked up long ago).
const PLATE_PICKUP_FROM = Date.parse('2026-11-24T00:00:00+05:00');
let stationPickups = null, _stationProcessTimer = null, stationProcessQ = '', stationCtpProductsQ = '';
// A job forwarded from Printing (owner, 2026-11-24): its plates are free - when Printing was done.
function plateJobReadyAt(j) {
  const st = (j && j.stages) || {};
  if (!((j.stage_index || 0) >= 2 || isDone(j))) return null;
  const s1 = st['1'] || st[1];
  const at = s1 && s1.at ? Date.parse(s1.at) : null;
  return Number.isFinite(at) ? at : null;
}
function plateJobSlots(j) {
  const p = (j && j.particulars) || {};
  const colors = String(((p.plates || {}).quantity) || ((p.no_of_colors || {}).quantity) || '').trim();
  const leaflet = String(((p.inside_leaflet || {}).quantity) || '').trim().toLowerCase() === 'yes';
  const pm = typeof productMasterOf === 'function' ? productMasterOf(productOfName(j.name).key) : null;
  return plateSlotsOf(colors, leaflet, pm && pm.plate_colors);
}
function stationPlatesProcessLists() {
  const picked = new Set((stationPickups || []).map(x => Number(x.job_id)));
  const q = String(stationProcessQ || '').trim();
  const match = j => !q || stationJobMatches(j, q);
  const ready = (jobs || []).filter(j => j && !j.deleted_at && !picked.has(j.id) && (plateJobReadyAt(j) || 0) >= PLATE_PICKUP_FROM && match(j))
    .sort((a, b) => (plateJobReadyAt(b) || 0) - (plateJobReadyAt(a) || 0));
  // In process = processed to Printing (the plates are on the press).
  const inProc = (jobs || []).filter(j => j && !j.deleted_at && !isDone(j) && !isBlocked(j) && (j.stage_index || 0) === 1 && match(j))
    .sort((a, b) => b.id - a.id);
  return { ready, inProc };
}
async function stationOpenPlatesProcess() {
  stationView = 'plates-process';
  stationRender();
  await stationLoadPickups();
  if (!_stationProcessTimer) _stationProcessTimer = setInterval(async () => {
    if (typeof mode === 'undefined' || mode !== 'station' || stationView !== 'plates-process') return;
    try { await loadJobsForStation(); } catch (e) { /* next time */ }
    await stationLoadPickups();
  }, 30000);
}
async function stationLoadPickups() {
  try { stationPickups = await api('GET', '/api/station/plates/pickups'); } catch (e) { stationPickups = stationPickups || []; }
  if (stationView === 'plates-process') stationRender();
}
function stationPlatesProcessHtml() { return stationPlatesHead('', null) + platesProcessBodyHtml(); }
// Re-draw In Process wherever it is open: the CTP station, or the app's Plate Store tab.
function plateCanPickup() { return (typeof mode !== 'undefined' && mode === 'station' && !!stationOperator) || isSuperAdmin() || hasPerm('plate_btn_pickup', 'yes'); }
function platesProcessRerender() { if (typeof mode !== 'undefined' && mode === 'station') stationRender(); else renderPlatesProcessApp(); }
function platesProcessBodyHtml() {
  const { ready, inProc } = stationPlatesProcessLists();
  const chips = j => plateJobSlots(j).map(x => `<span style="display:inline-block;padding:1px 7px;margin:1px;border-radius:999px;background:#e0e7ff;color:#1e3a8a;font-size:11px;font-weight:800;">${esc(plateSlotText(x))}</span>`).join('');
  const card = (j, isReady) => `<div class="${isReady ? 'plate-ready-blink' : ''}" style="display:flex;align-items:center;gap:10px;padding:10px 12px;margin:8px 0;border:1px solid ${isReady ? '#16a34a' : 'var(--border)'};border-left:5px solid ${isReady ? '#16a34a' : '#93c5fd'};border-radius:10px;background:#fff;">
      <div style="font-weight:900;font-size:17px;min-width:70px;">#${j.id}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:800;font-size:15px;">${esc(j.name || '')}</div>
        <div style="font-size:12px;color:var(--text2);">${esc(j.client || '')}${j.machine ? ' · ' + esc(j.machine) : ''} · ${isReady ? `<b style="color:#166534;">Printing done - pick up the plates</b> (now at ${esc(isDone(j) ? 'Delivered' : STAGES[j.stage_index || 0] || '')})` : esc(STAGES[j.stage_index || 0] || '')}</div>
        <div style="margin-top:3px;">${chips(j)}</div>
      </div>
      ${isReady && plateCanPickup() ? `<button class="btn bf-next" onclick="stationPlatesPickup(${j.id})" style="padding:10px 14px;font-weight:800;white-space:nowrap;">Picked up</button>` : ''}
    </div>`;
  return stationSearchBarHtml('station-process-search', stationProcessQ, '\u{1F50D} Job no., name or item code…', "stationProcessQ = this.value; platesProcessRerender(); refocusIfLost('station-process-search')", "stationProcessQ = ''; platesProcessRerender()")
    + `<div style="padding:0 16px 24px;">
      ${stationPickups == null ? '<div class="empty">Loading…</div>' : ''}
      ${ready.length ? `<div style="font-weight:900;color:#166534;margin-top:8px;">&#10003; Printing done - pick up the plates (${ready.length})</div>${ready.map(j => card(j, true)).join('')}` : ''}
      <div style="font-weight:900;color:#1e3a8a;margin-top:12px;">On Printing - plates on the press (${inProc.length})</div>
      ${inProc.map(j => card(j, false)).join('') || '<div class="empty">No job on Printing right now.</div>'}
    </div>`;
}
// In Process in the app's Plate Store tab too (owner, 2026-11-24): the same lists; Picked up with its own row.
let _platesProcessTimer = null;
async function loadPlatesProcessApp() {
  const el = document.getElementById('plate-store-body'); if (!el) return;
  try { stationPickups = await api('GET', '/api/plates/pickups'); } catch (e) { stationPickups = stationPickups || []; }
  renderPlatesProcessApp();
  if (!_platesProcessTimer) _platesProcessTimer = setInterval(async () => {
    if (typeof mode === 'undefined' || mode !== 'plates' || plateStoreTab !== 'process') return;
    try { stationPickups = await api('GET', '/api/plates/pickups'); } catch (e) { /* next time */ }
    renderPlatesProcessApp();
  }, 30000);
}
function renderPlatesProcessApp() {
  const el = document.getElementById('plate-store-body'); if (!el || plateStoreTab !== 'process') return;
  renderKeepingFocus(el, platesProcessBodyHtml());   // the search box stays while typing (2026-12-03)
}
async function stationPlatesPickup(id) {
  const j = (jobs || []).find(x => x && x.id === id);
  const ok = await confirmDialog({ title: 'Plates picked up?', message: `#${id} ${j ? j.name : ''}\nThe plates of this job are back with CTP.`, confirmText: 'Picked up' });
  if (!ok) return;
  showSaving(true);
  try {
    if (typeof mode !== 'undefined' && mode === 'station' && stationOperator) await api('POST', '/api/station/plates/pickup', { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '', job_id: id });
    else await api('POST', '/api/plates/pickup', { job_id: id });
    stationPickups = (stationPickups || []).concat([{ job_id: id }]);
    notify(`#${id} plates picked up`);
    platesProcessRerender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Plates Inventory at the CTP Station (owner, 2026-12-22: "products and its plates - how many types of plates we have
// of this product in inventory"): every product's plates in hand - per plate size, how many and which colours - from
// the plates made (Make plate / the job's plates) and the old plates entered by hand. Searchable; each product's
// Plate history (made, replaced, scrapped) one click away.
let stationPlInvRows = null, stationPlInvQ = '';
// Plate sets (owner, 2026-12-23): plates in use -> product key -> its sets [{ no, size_name, size_id, plates, job, at }],
// by set number. A plate with no set number yet (should not happen after the server's migration) is a set of its size.
function plateSetsByProduct(rows) {
  const out = new Map();
  for (const p of (rows || [])) {
    if (!p) continue;
    const k = p.product_key || '';
    if (!out.has(k)) out.set(k, new Map());
    const sets = out.get(k), no = p.set_no != null ? 'n' + p.set_no : 's' + (p.size_id || 0);
    if (!sets.has(no)) sets.set(no, { no: p.set_no != null ? Number(p.set_no) : null, size_name: p.size_name || '', size_id: p.size_id || null, plates: [], job: null, at: null });
    const s = sets.get(no);
    s.plates.push(p);
    if (p.made_job_id && (!s.at || String(p.made_at || '') < String(s.at))) { s.job = p.made_job_id; s.at = p.made_at; }
    if (!s.at) s.at = p.made_at || null;
  }
  const res = new Map();
  for (const [k, sets] of out) res.set(k, [...sets.values()].sort((a, b) => (a.no || 999) - (b.no || 999)));
  return res;
}
// A set on one line: "Set 2 · CTCP Plate CD 1030 x 790 · C·Cyan M·Magenta ..." - a colour there twice (made before
// sets, never replaced) reads "Cyan ×2".
function plateSetRowHtml(s, extra) {
  const chip = t => `<span style="display:inline-block;padding:3px 9px;margin:2px;border-radius:999px;font-weight:800;font-size:12px;background:#e0e7ff;color:#1e3a8a;">${t}</span>`;
  const counts = new Map();
  for (const p of s.plates) { const c = p.color_name || 'Plate'; counts.set(c, (counts.get(c) || 0) + 1); }
  return `<div style="margin-top:6px;display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;">
    <div style="min-width:190px;font-size:12.5px;"><b style="color:#6d28d9;">Set ${s.no || '?'}</b> &middot; ${s.size_name ? `<b>${esc(s.size_name)}</b>` : '<b style="color:#b91c1c;">plate size not known</b>'} <span style="color:#6d28d9;">&times; ${s.plates.length}</span>
      ${s.job || s.at ? `<div style="font-size:11px;color:var(--text2);">${s.job ? 'made for E-' + s.job : 'entered'}${s.at ? ' &middot; ' + esc(fmtDMY(s.at)) : ''}</div>` : ''}</div>
    <div style="flex:1;min-width:0;">${[...counts.entries()].map(([c, n]) => chip(esc(c) + (n > 1 ? ` &times;${n}` : ''))).join('')}</div>${extra || ''}</div>`;
}
function plateCanDestroySet() { return isSuperAdmin() || hasPerm('plate_btn_destroy_set', 'yes'); }
async function plateDestroySet(key, no) {
  const sets = (plateSetsByProduct(platesAll || []).get(key) || []);
  const s = sets.find(x => x.no === no);
  const ok = await confirmDialog({ title: `Destroy plate Set ${no}?`, danger: true, confirmText: 'Destroy set',
    message: `${s ? (s.plates[0].product_name || key) + '\n' + (s.size_name || '') + ' · ' + s.plates.map(p => p.color_name).join(', ') : key}\n\nAll its plates leave the Plates Inventory. The Plate history keeps them.` });
  if (!ok) return;
  showSaving(true);
  try {
    const r = await api('POST', `/api/plates/product/${encodeURIComponent(key)}/sets/${no}/destroy`, {});
    notify(`Set ${no} destroyed (${r.destroyed} plates)`);
    await loadPlatesAll(true);
    _productPlatesCache.delete(key);
    fillPlateSets();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// ── Plate sets as one thing (owner, 2026-12-23: "set 1, its plate size, then all plates with its colors - one thing") ──
// A product's newest set is its plates: the product's Plate size and Plates boxes, under that set's name - saving them
// saves the set too. Its older sets each show as the same block below, edited on their own.
const PLATE_COLOUR_SLOT_C = { cyan: 'c', magenta: 'm', yellow: 'y', black: 'k', 'inside leaflet': 'leaflet' };
function plateSlotKey(name) { const s = String(name || '').split(' · ')[0].trim().toLowerCase(); return PLATE_COLOUR_SLOT_C[s] || s; }
// The colour a plate prints: "Spot 1 · Pantone 299C" -> "Pantone 299C"; an old "Cyan" -> "Cyan".
function plateNameColour(name) {
  const t = String(name || ''), i = t.indexOf(' · ');
  if (i >= 0) return t.slice(i + 3).trim();
  const w = t.trim().toLowerCase();
  return PLATE_COLOUR_SLOT_C[w] && w !== 'inside leaflet' ? t.trim() : '';
}
function plateSetsSplit(sets) {
  const numbered = (sets || []).filter(s => s.no);
  const newest = numbered.length ? numbered.reduce((a, b) => (b.no > a.no ? b : a)) : null;
  return { newest, older: (sets || []).filter(s => s !== newest).sort((a, b) => (b.no || 0) - (a.no || 0)) };
}
function plateSetMeta(s) { return `${s.job ? 'made for E-' + s.job : 'entered'}${s.at ? ' &middot; ' + esc(fmtDMY(s.at)) : ''} &middot; ${s.plates.length} plate${s.plates.length === 1 ? '' : 's'}`; }
const PLATE_LBL = 'color:var(--text3);font-size:10px;text-transform:uppercase;letter-spacing:.03em;';
const PLATE_SET_BOX = 'margin-top:10px;border:1px solid #ddd6fe;border-radius:10px;padding:8px 10px;background:#faf8ff;';
function plateSetChips(s) {
  const counts = new Map();
  for (const p of s.plates) { const c = p.color_name || 'Plate'; counts.set(c, (counts.get(c) || 0) + 1); }
  return [...counts.entries()].map(([c, n]) => { const x = plateNameParts(c); return plateChipHtml(x.slot, x.name, { after: n > 1 ? ` &times;${n}` : '' }); }).join('');
}
function plateSetSizeText(s) { return s.size_name ? `<b>${esc(s.size_name)}</b>` : '<b style="color:#b91c1c;">plate size not known</b>'; }
// The head of the product's plate block: its set's name, when it was made, and the set's buttons on the right.
function plateSetHeadHtml(s) {
  return s ? `<b style="color:#6d28d9;font-size:13px;">Set ${s.no}</b> <span style="font-size:11.5px;color:var(--text2);">${plateSetMeta(s)} &middot; new jobs start with this set</span>`
    : `<b style="font-size:12px;">Plates</b> <span style="font-size:11.5px;color:var(--text2);">- no set made at CTP yet; its first Make plate makes Set 1</span>`;
}
// The product's plate block filled from its newest set: the head, and the boxes (not while a change waits to be saved).
function plateSetEditorFill(block, s, right) {
  if (!block) return;
  const head = block.querySelector('[data-set-head]'); if (head) head.innerHTML = plateSetHeadHtml(s);
  const r = block.querySelector('[data-set-right]'); if (r) r.innerHTML = right || '';
  if (!s) return;
  const view = block.querySelector('[data-set-view]');
  if (view) { view.innerHTML = `<div>${plateSetSizeText(s)}</div><div class="pset-plates">${plateSetChips(s)}</div>`; return; }
  const tile = block.closest('[data-ptile]'), bar = tile && tile.querySelector('[data-pt-save]');
  if (bar && bar.style.display === 'flex') return;
  const size = block.querySelector('[data-f="size"]'); if (size && s.size_name) size.value = s.size_name;
  block.querySelectorAll('.pt-slot').forEach(c => {
    const l = c.querySelector('.pt-slot-l'), slot = l ? (l.tagName === 'SELECT' ? l.value : l.dataset.slot) : '';
    const p = s.plates.find(x => plateSlotKey(x.color_name) === plateSlotKey(slot)), n = c.querySelector('.pt-slot-n');
    if (p && n) n.value = plateNameColour(p.color_name);
  });
}
// An older set: the same block - its plate size and plates - edited on its own (Products tab), or shown (CTP).
function plateCanEditSet() { return isSuperAdmin() || hasPerm('products_btn_new', 'yes') || hasPerm('products_btn_specials', 'yes'); }
function plateOlderSetHtml(key, s, canEdit, right) {
  const size = canEdit ? `<input type="text" class="pt-in pset-size" data-ps-size value="${esc(s.size_name || '')}" placeholder="plate size" title="Plate size" list="pt-size-dl" autocomplete="off">` : `<div>${plateSetSizeText(s)}</div>`;
  const plates = canEdit
    ? s.plates.map(p => { const x = plateNameParts(p.color_name); return plateChipHtml(x.slot, x.name, { can: true, n: 'pt-in', attr: `data-ps-plate="${p.id}" data-name="${esc(p.color_name || '')}" data-was="${esc(x.slot + '|' + x.name)}"` }); }).join('')
    : plateSetChips(s);
  return `<div class="pset" data-key="${esc(key)}" data-no="${s.no || ''}" oninput="psetDirty(this)" onchange="psetDirty(this)" style="${PLATE_SET_BOX}background:#fff;">
    <div class="pset-top"><div><b style="color:#6d28d9;font-size:13px;">Set ${s.no || '?'}</b> <span style="font-size:11.5px;color:var(--text2);">${plateSetMeta(s)} &middot; older set, kept until destroyed</span></div><div style="display:flex;gap:6px;align-items:center;">${right || ''}</div></div>
    <div class="pset-row">${size}<div class="pset-plates">${plates}</div></div>
    ${canEdit ? `<div data-ps-save style="display:none;align-items:center;gap:8px;margin-top:8px;padding:7px 10px;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;">
      <span style="font-size:12.5px;font-weight:700;color:#92400e;flex:1;">Set ${s.no} changed - save it?</span>
      <button type="button" class="btn btn-sm" onclick="fillPlateSets()">Cancel</button>
      <button type="button" class="btn btn-sm btn-primary" onclick="psetSave(this)">Save</button></div>` : ''}
  </div>`;
}
function psetDirty(el) { const bar = el.querySelector('[data-ps-save]'); if (bar) bar.style.display = 'flex'; }
function psetBody(box) {
  return { size_name: String((box.querySelector('[data-ps-size]') || {}).value || '').trim(),
    names: [...box.querySelectorAll('[data-ps-plate]')].map(el => {
      const l = el.querySelector('.pchip-l'), slot = l ? (l.tagName === 'SELECT' ? l.value : l.dataset.slot) : '';
      const name = String((el.querySelector('input.pchip-n') || {}).value || '').trim();
      // Not touched: the name it has, as it was written.
      return { id: +el.dataset.psPlate, name: slot + '|' + name === el.dataset.was ? el.dataset.name : [slot, name].filter(Boolean).join(' · ') };
    }) };
}
async function psetSave(btn) {
  const box = btn.closest('.pset'); if (!box) return;
  const key = box.dataset.key, no = +box.dataset.no;
  const body = psetBody(box);
  showSaving(true);
  try {
    const r = await api('PUT', `/api/plates/product/${encodeURIComponent(key)}/sets/${no}`, body);
    notify(r.changed ? `Set ${no} saved` : 'Nothing changed');
    await loadPlatesAll(true);
    _productPlatesCache.delete(key);
    stationPlInvRows = null; _jobPlateSet.clear(); _artworkSets.clear();
    fillPlateSets();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
const plateDestroyBtn = (key, no) => `<button type="button" class="btn btn-sm bf-delete" data-key="${esc(key)}" onclick="event.stopPropagation(); plateDestroySet(this.dataset.key, ${no})" style="padding:2px 8px;" title="All its plates leave the Plates Inventory - the Plate history keeps them">Destroy set</button>`;
// The Products tab tiles: the product's plate block (its newest set) and its older sets - once every plate in use is loaded.
function fillPlateSets() {
  artworkOlderSetsFill();   // the artwork window's, when it is open
  const els = document.querySelectorAll('[data-plate-sets]');
  if (!els.length) return;
  if (!platesAll) { if (platesLoading) setTimeout(fillPlateSets, 400); else loadPlatesAll().then(() => { if (platesAll) fillPlateSets(); }); return; }
  if (ptSizeNames === null) loadPtSizeNames();
  const by = plateSetsByProduct(platesAll);
  const canDel = plateCanDestroySet(), canEdit = plateCanEditSet();
  els.forEach(el => {
    const key = el.getAttribute('data-plate-sets');
    const { newest, older } = plateSetsSplit(by.get(key) || []);
    const root = el.closest('[data-ptroot]');
    plateSetEditorFill(root && root.querySelector('[data-set-block]'), newest, newest && canDel ? plateDestroyBtn(key, newest.no) : '');
    el.innerHTML = older.length
      ? older.map(s => plateOlderSetHtml(key, s, canEdit && !!s.no, canDel && s.no ? plateDestroyBtn(key, s.no) : '')).join('')
      : '';
  });
}
function stationOpenPlatesInventory() { stationView = 'plates-inventory'; stationPlInvRows = null; stationRender(); }
function stationPlatesInventoryHtml() {
  if (stationPlInvRows === null) {
    stationPlInvRows = 'loading';
    api('GET', '/api/plates/all').then(r => { stationPlInvRows = Array.isArray(r) ? r : []; }).catch(e => { stationPlInvRows = { error: e.message }; })
      .then(() => { if (mode === 'station' && stationView === 'plates-inventory') stationRender(); });
  }
  const head = stationPlatesHead('', null)
    + stationSearchBarHtml('station-plinv-search', stationPlInvQ, '\u{1F50D} Product, plate size or colour…', "stationPlInvQ = this.value; stationRender(); refocusIfLost('station-plinv-search')", "stationPlInvQ = ''; stationRender()");
  if (stationPlInvRows === 'loading') return head + '<div class="empty" style="padding:20px;">Loading…</div>';
  if (stationPlInvRows && stationPlInvRows.error) return head + `<div class="empty" style="padding:20px;">Error: ${esc(stationPlInvRows.error)}</div>`;
  const rows = stationPlInvRows || [];
  // product -> its plate sets (owner, 2026-12-23: a set = one job's plates on one plate size / machine)
  const byProd = new Map();
  for (const [k, sets] of plateSetsByProduct(rows)) byProd.set(k, { key: k, name: sets[0].plates[0].product_name || k, sets, n: sets.reduce((a, s) => a + s.plates.length, 0) });
  const q = String(stationPlInvQ || '').trim().toLowerCase();
  let list = [...byProd.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (q) list = list.filter(g => searchMatch([g.name, ...g.sets.map(s => s.size_name), ...g.sets.flatMap(s => s.plates.map(p => p.color_name))].join(' '), q));
  const sizeTotals = new Map();
  for (const g of byProd.values()) for (const s of g.sets) { const sz = s.size_name || '(size not set)'; sizeTotals.set(sz, (sizeTotals.get(sz) || 0) + 1); }
  const nSets = [...byProd.values()].reduce((a, g) => a + g.sets.length, 0);
  const chip = (t, x) => `<span style="display:inline-block;padding:3px 9px;margin:2px;border-radius:999px;font-weight:800;font-size:12px;${x || 'background:#e0e7ff;color:#1e3a8a;'}">${esc(t)}</span>`;
  const shown = list.slice(0, 150);
  window.__plInvShown = shown;
  const tiles = shown.map((g, i) => `<div style="background:#fff;border:1px solid var(--border);border-radius:10px;padding:10px 12px;">
      <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;">
        <div style="font-weight:800;font-size:15px;flex:1;min-width:0;word-break:break-word;">${esc(g.name)}</div>
        <div style="font-weight:800;font-size:14px;color:#6d28d9;white-space:nowrap;">${g.sets.length} set${g.sets.length === 1 ? '' : 's'} &middot; ${g.n} plate${g.n === 1 ? '' : 's'}</div>
        <button type="button" onclick="stationPlInvHistory(${i})" style="border:none;background:none;text-decoration:underline;padding:2px 0;font-size:12.5px;cursor:pointer;color:var(--text2);">Plate history</button>
      </div>
      ${g.sets.map(s => plateSetRowHtml(s)).join('')}
    </div>`).join('');
  return head + `<div style="padding:0 16px 24px;">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;font-size:13px;">
        <b>${nSets.toLocaleString()} plate sets in hand</b> &middot; ${rows.length.toLocaleString()} plates &middot; ${byProd.size.toLocaleString()} products
        <span style="flex-basis:100%;height:0;"></span>
        ${[...sizeTotals.entries()].sort((a, b) => b[1] - a[1]).map(([sz, n]) => chip(`${sz}: ${n} set${n === 1 ? '' : 's'}`, 'background:#f5f3ff;color:#5b21b6;border:1px solid #ddd6fe;')).join('')}
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;">${tiles || `<div class="empty">${rows.length ? 'No product matches.' : 'No plates recorded yet - Make plate for a job puts them here.'}</div>`}</div>
      ${list.length > shown.length ? `<div style="font-size:12px;color:var(--text2);text-align:center;margin-top:8px;">${list.length - shown.length} more - type to narrow</div>` : ''}
    </div>`;
}
function stationPlInvHistory(i) {
  const g = (window.__plInvShown || [])[i]; if (!g) return;
  __productGroupsCache = [{ key: g.key, name: g.name, jobs: (jobs || []).filter(j => j && productOfName(j.name).key === g.key), companies: new Set() }];
  openProductPlates(0);
}
// Products at the CTP Station: find a product, open its plates and set the colour under each plate.
function stationOpenCtpProducts() {
  stationView = 'ctp-products'; stationRender();
  if (jobsSyncAt) jobsArchiveFor(() => { if (mode === 'station' && stationView === 'ctp-products' && !ptAnyDirty()) stationRender(); });   // products with only old jobs
}
function stationCtpProductsHtml() {
  const q = String(stationCtpProductsQ || '').trim().toLowerCase();
  let groups = buildProductGroups();
  if (q) groups = groups.filter(g => searchMatch([g.name, ...g.companies, ...(g.jobs || []).map(j => j.jobcode || '')].join(' '), q));
  groups.sort((a, b) => a.name.localeCompare(b.name));
  const shown = groups.slice(0, 80);
  __productGroupsCache = shown;
  // Dies and the Store's plate sizes come once; the tiles redraw with them unless a change is waiting to be saved.
  if (!diesData) loadDies().then(() => { if (mode === 'station' && stationView === 'ctp-products' && !ptAnyDirty()) stationRender(); });
  if (ptSizeNames === null) loadPtSizeNames();
  return stationPlatesHead('', null)
    + stationSearchBarHtml('station-ctpprod-search', stationCtpProductsQ, '\u{1F50D} Product name, company or item code…', "stationCtpProductsQ = this.value; stationRender(); refocusIfLost('station-ctpprod-search')", "stationCtpProductsQ = ''; stationRender()")
    + `<datalist id="pt-size-dl">${(ptSizeNames || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="st-ctp-prods" style="padding:0 16px 24px;display:grid;grid-template-columns:minmax(0, 1fr);gap:10px;">${shown.map(stationCtpProductTileHtml).join('') || '<div class="empty">No product matches.</div>'}
      ${groups.length > shown.length ? `<div style="font-size:12px;color:var(--text2);text-align:center;">${groups.length - shown.length} more - type to narrow</div>` : ''}</div>`;
}
// A product at the CTP Station (owner, 2026-12-04: "same like the products tab, with the info he needs and can edit"):
// the wide tile - name, revision, company, item code, UPS, die, jobs as text; what CTP sets - No. of Colors, plate size,
// Inside Leaflet and each plate's letter and colour - edited on it, "Changed - save it?" before it is saved.
function stationCtpProductTileHtml(g, i, job) {
  const v = productDetailValues(g), rev = productRevisionOf(g.key), slots = productPlateSlots(g.key, g.jobs);
  // On a job's CTP screen (owner, 2026-12-22: "this should also be same shared data not different"): No. of Colors and
  // Inside Leaflet are the job's own boxes above - the plates here follow them, and the product is saved with the
  // job's Save numbers / Done. Hidden here so there is one box for each.
  // owner, 2026-12-22: "the colors column is above - and below too so there should be one" - on a job no cell here at
  // all; the values the plates are drawn from are kept out of sight and filled from the boxes above.
  const onJob = !!job;
  const colorsCell = ptIn('colors', v.colors, 'e.g. 4 or 4+1', `inputmode="text" oninput="ptRedrawSlots(${i})"`);
  const leafletCell = `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" data-f="leaflet" ${v.leaflet ? 'checked' : ''} onchange="ptRedrawSlots(${i})" style="width:20px;height:20px;"> Yes</label>`;
  const noJob = !g.jobs.length;
  const dash = '<span style="color:var(--text3);font-weight:400;">&mdash;</span>';
  const cell = (label, val, x) => `<div style="min-width:0;${x || ''}"><div style="color:var(--text3);font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;">${label}</div><div style="font-weight:700;font-size:13.5px;word-break:break-word;">${val || dash}</div></div>`;
  const dies = productDiesOf(g.key).filter(d => d.link.status === 'current').map(d => esc(d.size)).join(', ');
  return `<div style="border:${noJob ? '2px solid #dc2626' : '1px solid var(--border)'};border-radius:10px;padding:12px 14px;background:${noJob ? '#fef2f2' : '#fff'};">
    <div style="font-weight:800;font-size:16px;word-break:break-word;">${esc(g.name)} <span title="How many times the artwork was revised - typed on the product" style="font-size:10.5px;font-weight:800;padding:1px 8px;border-radius:999px;vertical-align:middle;white-space:nowrap;background:${rev > 1 ? '#e0f2fe;color:#0369a1' : '#ecfeff;color:#155e75'};">Revision-${rev}</span>${noJob ? ' <span style="font-size:10.5px;font-weight:800;color:#fff;background:#dc2626;border-radius:999px;padding:1px 8px;vertical-align:middle;">NEW &middot; NO JOB YET</span>' : ''}</div>
    <div data-ptile="${i}" oninput="ptDirty(${i})" onchange="ptDirty(${i})">
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px 14px;margin-top:8px;">
        ${cell('Company', esc(v.company || [...g.companies].sort().join(', ')), 'grid-column:span 2;')}
        ${cell('Item Code', esc(v.code || ''))}
        ${onJob ? `<div style="display:none;">${colorsCell}${leafletCell}</div>` : cell('No. of Colors', colorsCell)}
        ${onJob ? '' : cell('Inside Leaflet', leafletCell)}
        ${cell('UPS', esc(v.ups || ''))}
        ${cell('Die', dies)}
        ${cell('Jobs', String(g.jobs.length))}
        ${g.master && g.master.design ? cell('Design (reason)', `<span style="white-space:pre-wrap;">${esc(g.master.design)}</span>`, 'grid-column:1/-1;') : ''}
      </div>
      <div data-set-block style="${PLATE_SET_BOX}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div data-set-head><b style="font-size:12px;">Plates</b></div><div data-set-right style="display:flex;gap:6px;align-items:center;"></div></div>
        <div class="pset-row">${ptIn('size', productPlateSizeOf(g.key), 'plate size', 'list="pt-size-dl" autocomplete="off" title="Plate size"').replace('class="pt-in"', 'class="pt-in pset-size"')}
          <div data-pt-slots class="pset-plates">${ptSlotsHtml(slots)}</div></div>
      </div>
      <div data-pt-save style="display:none;align-items:center;gap:8px;margin-top:10px;padding:8px 10px;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;">
        <span style="font-size:13px;font-weight:700;color:#92400e;flex:1;">${onJob ? 'Product changed - save it on the product?' : 'Changed - save it?'}</span>
        <button type="button" class="btn" onclick="${onJob ? 'stationCtpCancel()' : 'ptCancel()'}">Cancel</button>
        <button type="button" class="btn btn-primary" onclick="stationSaveCtpProduct(${i})">Save</button>
      </div>
    </div>
    <div style="margin-top:8px;display:flex;gap:14px;flex-wrap:wrap;"><button type="button" onclick="openProductPlates(${i})" title="Plates made / used at CTP" style="border:none;background:none;text-decoration:underline;padding:2px 0;font-size:12.5px;cursor:pointer;color:var(--text2);">Plate history</button>
      <button type="button" onclick="openProductChangeHistory(${i})" title="Who changed what on this product" style="border:none;background:none;text-decoration:underline;padding:2px 0;font-size:12.5px;cursor:pointer;color:var(--text2);">Change history</button></div>
  </div>`;
}
// ── A product's latest job card (owner, 2026-12-23: "the product should have the latest job card details saved to it ...
// when a job ctp is forwarding has different details than its product it will highlight it to ctp") ──
// The product's newest job card (not a shade card); client: only that company's; forwarded: only ones past CTP.
function productLatestJob(key, { client, exceptId, forwarded } = {}) {
  let best = null;
  for (const j of (jobs || [])) {
    if (!j || j.deleted_at || j.is_shade_card || j.id === exceptId || (best && j.id < best.id)) continue;
    if (forwarded && !((j.stage_index || 0) > 0)) continue;
    if (client !== undefined && prodKey(j.client) !== prodKey(client)) continue;
    if (productOfName(j.name).key === key) best = j;
  }
  return best;
}
// What is saved on the product goes over its latest job card on a duplicate: Item Code, UPS, No. of Colors, Inside
// Leaflet. A card CTP has not forwarded yet, or forwarded after the product was last saved, is newer - it only gets
// what it has empty.
function productDetailsOnto(template, latest, key) {
  const m = productMasterOf(key);
  if (!m) return template;
  const s0 = (latest.stages || {})[0] || {}, sent = Date.parse(s0.at || ''), saved = Date.parse(m.updated_at || '');
  const wins = (latest.stage_index || 0) > 0 && Number.isFinite(saved) && (!Number.isFinite(sent) || saved + 60000 >= sent);
  const pick = (mine, prod) => { const a = String(mine == null ? '' : mine).trim(), b = String(prod == null ? '' : prod).trim(); return wins ? (b || a) : (a || b); };
  template.jobcode = pick(template.jobcode, m.code);
  template.ups = pick(template.ups, m.ups);
  const p = template.particulars, qty = k => String(((p[k] || {}).quantity) || '').trim();
  const colors = pick(qty('no_of_colors') || qty('plates'), m.colors);
  if (colors && colors !== qty('no_of_colors')) {
    p.no_of_colors = { ...(p.no_of_colors || {}), quantity: colors };
    p.plates = { ...(p.plates || {}), quantity: colors };
  }
  const pc = m.plate_colors || {};
  if (Object.prototype.hasOwnProperty.call(pc, '__leaflet') && (wins || !p.inside_leaflet)) p.inside_leaflet = { ...(p.inside_leaflet || {}), quantity: pc.__leaflet === true ? 'Yes' : '' };
  return template;
}
// Where a job is not the same as its product: [{ label, job, product }]. Item Code, UPS, company, colours and leaflet
// against what is saved on the product (else its last job CTP forwarded); coatings and paper against that last job.
// Quantities are each order's own. now: the No. of Colors / Inside Leaflet in the Station's boxes, not saved yet.
function jobProductDiffs(j, now) {
  if (!j || j.is_shade_card) return [];
  const key = productOfName(j.name).key;
  const m = key ? productMasterOf(key) : null, last = key ? productLatestJob(key, { exceptId: j.id, forwarded: true }) : null;
  if (!m && !last) return [];
  const L = last || {}, lp = L.particulars || {}, jp = j.particulars || {}, pc = (m && m.plate_colors) || {};
  const q = (p, k) => String(((p[k] || {}).quantity) || '').trim();
  const text = v => String(v == null ? '' : v).trim();
  const flat = v => text(v).toLowerCase().replace(/\s+/g, '').replace(/[×*]/g, 'x');
  const out = [];
  const add = (label, job, product, same) => {
    if (!text(product) || (same ? same(job) === same(product) : flat(job) === flat(product))) return;
    out.push({ label, job: text(job) || 'empty', product: text(product) });
  };
  add('Company', companyNameOf(j.client), companyNameOf(text(m && m.company) || L.client || ''));
  add('Item Code', j.jobcode, text(m && m.code) || L.jobcode);
  add('UPS', j.ups, text(m && m.ups) || L.ups);
  add('No. of Colors', now && now.colors !== undefined ? now.colors : (q(jp, 'no_of_colors') || q(jp, 'plates')), text(m && m.colors) || q(lp, 'no_of_colors') || q(lp, 'plates'));
  const leafKnown = Object.prototype.hasOwnProperty.call(pc, '__leaflet');
  if (leafKnown || last) {
    const yes = v => v ? 'Yes' : 'No';
    add('Inside Leaflet', yes(now && now.leaflet !== undefined ? now.leaflet : q(jp, 'inside_leaflet').toLowerCase() === 'yes'), yes(leafKnown ? pc.__leaflet === true : q(lp, 'inside_leaflet').toLowerCase() === 'yes'));
  }
  if (last) {
    const coats = x => (Array.isArray(x.coatings) ? x.coatings : []).slice().sort().join(', ') || 'None';
    add('Coatings', coats(j), coats(last));
    add('Paper', j.paper_resolved || j.paper, last.paper_resolved || last.paper);
    add('Size / GSM', j.size, last.size);
    add('Cutting Size', normalizeCuttingSize(jp.cutting_size_gsm), normalizeCuttingSize(lp.cutting_size_gsm));
  }
  return out;
}
// No. of Colors / Inside Leaflet as they stand in the CTP Station's boxes.
function stationCtpNow() {
  const boxes = [...document.querySelectorAll('.station-update input[id^="sf-no_of_colors-p"]')].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const leaf = document.getElementById('sf-inside_leaflet-p0');
  return { ...(boxes.length ? { colors: boxes.map(b => String(b.value || '').trim()).filter(Boolean).pop() || '' } : {}), ...(leaf ? { leaflet: leaf.checked } : {}) };
}
function stationCtpDiffsDraw() {
  const box = document.getElementById('st-ctp-diffs'), j = (jobs || []).find(x => x && x.id === stationJobId);
  if (!box || !j) return;
  const d = jobProductDiffs(j, stationCtpNow());
  box.innerHTML = d.length ? `<div class="ctp-diffs"><b>&#9888; Not the same as the product - check before forwarding</b>
    <table><tr><th></th><th>This job</th><th>Product</th></tr>${d.map(x => `<tr><td>${esc(x.label)}</td><td class="cd-job">${esc(x.job)}</td><td>${esc(x.product)}</td></tr>`).join('')}</table></div>` : '';
}
// Asked before a job with other details than its product leaves CTP. true = forward it.
async function ctpForwardDiffsOk(j, now) {
  await oldJobsBringProduct(productOfName(j.name).key);   // the product's last card may be an old one
  const d = jobProductDiffs(j, now);
  if (!d.length) return true;
  return !!(await confirmDialog({ title: `E-${j.id} is not the same as its product`, danger: true,
    message: d.map(x => `${x.label}: this job ${x.job} - product ${x.product}`).join('\n') + '\n\nIf the job is wrong, go back and have the job card corrected. If it is right, forward it - the product then takes this job\'s details.' + (d.some(x => x.label === 'No. of Colors' || x.label === 'Inside Leaflet') ? ' Its colours and leaflet change only with Save on the product block.' : ''),
    confirmText: 'It is right - forward', cancelText: 'Go back' }));
}
// A Station opened on its own has the open jobs only: the full list once, for the product's last job.
let _ctpFullJobsAsked = false;
function stationCtpFullJobs() {
  const j = (jobs || []).find(x => x && x.id === stationJobId), key = j ? productOfName(j.name).key : '';
  const full = jobsSyncAt || _ctpFullJobsAsked;
  if (full && !oldProductMissing(key)) return;
  _ctpFullJobsAsked = true;
  (full ? Promise.resolve() : fetchJobsSynced(false)).then(() => oldJobsBringProduct(key)).then(() => {
    if (mode !== 'station' || stationView !== 'update') return;
    if (full && !ptAnyDirty()) { stationSnapshotDraft(); stationRender(); } else stationCtpDiffsDraw();   // the product's plates and job count too
  }).catch(() => { _ctpFullJobsAsked = false; });
}
// The job's product on the CTP job screen (owner, 2026-12-22: "this ctp station should also have all his related
// details which he can edit and check of the product - which plate and its color is it and which plate size"): the
// CTP Products tile of this job's product - No. of Colors, plate size, Inside Leaflet, each plate and its colour - with
// its own Save (onto the product, so this job card and the next ones show it).
function stationCtpJobProductHtml(j) {
  const key = productOfName(j && j.name).key;
  const g = key ? productGroupFresh(key) : null;
  if (!g) return '';
  __productGroupsCache = [g];
  if (!diesData) loadDies().then(() => { if (mode === 'station' && stationJobId === j.id && !ptAnyDirty()) { stationSnapshotDraft(); stationRender(); } });
  if (ptSizeNames === null) loadPtSizeNames();
  setTimeout(() => { stationCtpSyncProduct(true); stationCtpDiffsDraw(); }, 0);   // the boxes above are what the plates follow
  stationCtpFullJobs();
  stationCtpSetsFill();
  return `<div style="margin:14px 0 6px;">
    <div style="font-weight:800;font-size:14px;letter-spacing:.03em;text-transform:uppercase;margin-bottom:4px;">Product - plates, colours and plate size</div>
    <datalist id="pt-size-dl">${(ptSizeNames || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="st-ctp-prods">${stationCtpProductTileHtml(g, 0, j)}</div>
    <div id="st-ctp-sets" data-job="${j.id}" style="margin-top:10px;"></div>
  </div>`;
}
// Plate set for this job (owner, 2026-12-23: "the repeat job uses the existing set; if it has two sets, the CTP
// operator picks which set he forwarded"). Loaded once per job; Use this set records it (the job printed with it).
let _stCtpSets = null;
function stationCtpSetsFill(force) {
  setTimeout(async () => {
    const el = document.getElementById('st-ctp-sets'); if (!el) return;
    const id = Number(el.dataset.job);
    const stale = !_stCtpSets || _stCtpSets.id !== id || (!_stCtpSets.loading && Date.now() - (_stCtpSets.t || 0) > 30000);
    if (force || stale) {
      _stCtpSets = { id, loading: true };
      try { _stCtpSets = { id, t: Date.now(), d: await api('GET', `/api/station/plates/job/${id}`) }; } catch (e) { _stCtpSets = { id, t: Date.now(), error: e.message }; }
    }
    const box = document.getElementById('st-ctp-sets'); if (!box || Number(box.dataset.job) !== id) return;
    box.innerHTML = stationCtpSetsHtml(_stCtpSets);
    // The product's plate block above is its newest set: its name, and Use this set / This job's set on it.
    const d = _stCtpSets && _stCtpSets.d, tile = ptTile(0);
    if (d && tile) {
      const { newest } = plateSetsSplit([...plateSetsByProduct(d.plates || []).values()].flat());
      plateSetEditorFill(tile.querySelector('[data-set-block]'), newest, newest ? stationCtpSetCtl(d, newest) : '');
    }
  }, 0);
}
// The set this job printed with: the one made for it, or the one CTP picked for it (a damaged plate remade is not it).
function stationCtpMineSet(d) {
  const ev = [...((d && d.done) || [])].reverse().find(e => (e.action === 'reused' || (e.action === 'made' && e.reason !== 'damaged')) && e.set_no != null);
  return ev ? { no: Number(ev.set_no), made: ev.action === 'made' } : null;
}
function stationCtpSetCtl(d, s) {
  const mine = stationCtpMineSet(d);
  return mine && s.no === mine.no
    ? `<span style="font-weight:800;color:#166534;white-space:nowrap;">&#10003; This job's set${mine.made ? ' (made for it)' : ''}</span>`
    : s.no ? `<button type="button" class="btn btn-sm" onclick="stationCtpUseSet(${d.job.id}, ${s.no})" style="font-weight:700;">Use this set</button>` : '';
}
function stationCtpSetsHtml(x) {
  if (!x || x.loading) return '<div style="font-size:13px;color:var(--text3);">Loading the plate sets…</div>';
  if (x.error) return `<div style="font-size:13px;color:#b91c1c;">${esc(x.error)}</div>`;
  const d = x.d;
  const { newest, older } = plateSetsSplit([...plateSetsByProduct(d.plates || []).values()].flat());
  const note = '<div style="font-size:12px;color:var(--text2);margin-top:6px;">A new set (another machine size, or the artwork changed): <b>Plates</b> tab &rarr; Make plate &rarr; New job. The old sets stay until they are destroyed.</div>';
  if (!newest && !older.length) return '<div style="font-size:13px;color:var(--text2);">No plate set made at CTP yet - Make plate (Plates tab &rarr; New job) makes Set 1.</div>' + note;
  return (older.length ? `<div style="${PLATE_LBL}font-size:10.5px;">Older plate sets of this product <span style="text-transform:none;">- if this job printed with one of them, pick it</span></div>`
    + older.map(s => plateOlderSetHtml('', s, false, stationCtpSetCtl(d, s))).join('') : '') + note;
}
async function stationCtpUseSet(jobId, no) {
  if (!stationOperator) { notify('You were signed out at the Station - enter your PIN again.'); return; }
  showSaving(true);
  try {
    await api('POST', '/api/station/plates/reuse', { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '', job_id: jobId, set_no: no });
    notify(`Set ${no} for #${jobId}`);
    stationCtpSetsFill(true);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// The job's No. of Colors / Inside Leaflet boxes -> the product's plates on the same screen: one number, not two.
// Runs once the screen is drawn and on every change of those boxes (the number pad fires input too).
// Cancel on the product (owner, 2026-12-22: "it should ask for save or cancel"): the product stays as saved - its
// plates are not redrawn from the boxes above again until those boxes change. Per job: the box values cancelled.
const stationCtpCancelled = {};
function stationCtpBoxValues() {
  const boxes = [...document.querySelectorAll('.station-update input[id^="sf-no_of_colors-p"]')];
  const leafBox = document.getElementById('sf-inside_leaflet-p0');
  return boxes.map(b => String(b.value || '').trim()).join(',') + '|' + (leafBox && leafBox.checked ? 1 : 0);
}
function stationCtpCancel() {
  stationCtpCancelled[stationJobId] = stationCtpBoxValues();
  stationSnapshotDraft();
  stationRender();
}
function stationCtpSyncProduct(initial) {
  if (typeof mode === 'undefined' || mode !== 'station' || stationView !== 'update' || !stationOperator || stationOperator.stage_index !== 0) return;
  if (initial === true && stationCtpCancelled[stationJobId] === stationCtpBoxValues()) return;
  if (initial !== true) delete stationCtpCancelled[stationJobId];
  const el = ptTile(0); if (!el) return;
  const boxes = [...document.querySelectorAll('.station-update input[id^="sf-no_of_colors-p"]')].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const colorsNow = (boxes.map(b => String(b.value || '').trim()).filter(Boolean).pop()) || '';
  const leafBox = document.getElementById('sf-inside_leaflet-p0');
  const cIn = el.querySelector('[data-f="colors"]'), lIn = el.querySelector('[data-f="leaflet"]');
  let changed = false;
  // The job's box empty, the product has one: the box starts with the product's - only when the screen opens. Never
  // while CTP types: a box cleared to write a new number would get the old one back, and the number pad's next key
  // went after it ("3" cleared, "4" typed -> "34", owner 2026-12-25).
  if (initial === true && !colorsNow && boxes.length && cIn && cIn.value && !boxes.some(b => b === document.activeElement)) {
    boxes[boxes.length - 1].value = cIn.value;
  }
  if (cIn && colorsNow && cIn.value !== colorsNow) { cIn.value = colorsNow; changed = true; }
  // Inside Leaflet never saved on this job: its box starts with the product's tick (a box not ticked yet is not a "no").
  const jj = jobs.find(x => x.id === stationJobId), leafPart = jj && jj.particulars && jj.particulars.inside_leaflet;
  if (leafBox && !leafBox.checked && lIn && lIn.checked && !(leafPart && String(leafPart.quantity || '').trim() !== '') && stationDraftValues[leafBox.id] === undefined) leafBox.checked = true;
  if (lIn && leafBox && lIn.checked !== leafBox.checked) { lIn.checked = leafBox.checked; changed = true; }
  // The screen just opened: Plates from the colours and the leaflet as they now stand (the leaflet's plate counted).
  if (initial === true) { const cb = stationColorsBoxForPlates(); if (cb) platesFollowColors(cb, document.getElementById(cb.id.replace('no_of_colors', 'plates')), leafBox); }
  if (changed) ptRedrawSlots(0);   // keeps the colour names typed, marks it to be saved
}
// How many plates the colours make - the same count as the plates drawn under them (plateSlotsOf): the colours, and
// the leaflet's plate - the "+1" of "4+1", or the Inside Leaflet tick (never two). Owner, 2026-12-25: "inside leaflet
// ticked, so the plates should become 5".
function plateTotalOf(colors, leaflet) {
  const nums = String(colors || '').match(/\d+/g) || [];
  const main = Math.min(16, parseInt(nums[0], 10) || 0);
  let extra = Math.min(8, nums.slice(1).reduce((a, n) => a + (parseInt(n, 10) || 0), 0));
  if (leaflet && !extra && main) extra = 1;
  return main + extra;
}
// Plates follow No. of Colors and Inside Leaflet (owner, 2026-12-25: "2 colours in the artwork, so the plates get 2
// too"): while the Plates box is empty or still shows what it was given by itself, it takes the count. A different
// number written in Plates by hand stays.
function platesFollowColors(colorsEl, platesEl, leafEl) {
  if (!colorsEl || !platesEl) return;
  const colors = String(colorsEl.value || '').trim();
  const n = plateTotalOf(colors, !!(leafEl && leafEl.checked));
  const want = colors ? String(n || colors) : '';
  const plates = String(platesEl.value || '').trim();
  // What it showed by itself: the count it was last given; on a screen just drawn, what came with the colours it
  // opened with (as typed, or their count with or without the leaflet).
  const c0 = String(colorsEl.defaultValue || '').trim();
  const auto = platesEl.dataset.auto !== undefined ? [platesEl.dataset.auto] : [c0, String(plateTotalOf(c0, false)), String(plateTotalOf(c0, true))];
  if (!plates || auto.includes(plates)) { platesEl.value = want; platesEl.dataset.auto = want; }
  else platesEl.dataset.auto = '\u0000';   // written by hand: stays
}
// The No. of Colors box a leaflet tick goes with: the last one filled (else the last).
function stationColorsBoxForPlates() {
  const boxes = [...document.querySelectorAll('.station-update input[id^="sf-no_of_colors-p"]')].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  return boxes.filter(b => String(b.value || '').trim()).pop() || boxes.pop() || null;
}
if (typeof window !== 'undefined' && !window._ctpSyncInstalled) {
  window._ctpSyncInstalled = true;
  const onBox = e => {
    const t = e.target;
    // The job card form's own boxes (the PM's New / Edit card) follow the same way.
    if (t && (t.id === 'p-ctp-colors' || t.id === 'p-ctp-leaflet')) {
      platesFollowColors(document.getElementById('p-ctp-colors'), document.getElementById('p-ctp-plates'), document.getElementById('p-ctp-leaflet'));
      return;
    }
    if (!(t && t.id && /^sf-(no_of_colors|inside_leaflet)-p\d+$/.test(t.id))) return;
    const leaf = document.getElementById('sf-inside_leaflet-p0');
    const cBox = t.id.startsWith('sf-no_of_colors-') ? (e.type === 'input' ? t : null) : stationColorsBoxForPlates();
    if (cBox) platesFollowColors(cBox, document.getElementById(cBox.id.replace('no_of_colors', 'plates')), leaf);
    stationCtpSyncProduct(); stationCtpDiffsDraw();
  };
  document.addEventListener('input', onBox);
  document.addEventListener('change', onBox);
}
// The job's product with a change not saved or cancelled yet (Save numbers / Done waits for it), or null.
function stationCtpProductPending() {
  if (!stationOperator || stationOperator.stage_index !== 0) return null;
  const el = ptTile(0), bar = el && el.querySelector('[data-pt-save]');
  const g = __productGroupsCache && __productGroupsCache[0];
  return el && g && bar && bar.style.display === 'flex' ? { el, g } : null;
}
// Saved through the PIN-checked Station route - the plates, No. of Colors, Inside Leaflet and plate size together.
async function stationSaveCtpProduct(i) {
  const g = __productGroupsCache[i], el = ptTile(i);
  if (!g || !el) return;
  if (!stationOperator) { notify('You were signed out at the Station - enter your PIN again and redo it.'); return; }
  const plate = await ptPlateOf(el); if (!plate) return;
  const count = String((el.querySelector('[data-f="colors"]') || {}).value || '').trim();
  showSaving(true);
  try {
    if (stationOperator.viaJobCard) await api('PUT', `/api/products/${encodeURIComponent(g.key)}/plate-colors`, { name: g.name, colors: plate, count });
    else await api('POST', `/api/station/products/${encodeURIComponent(g.key)}/plate-colors`, { name: g.name, colors: plate, count, pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '' });
    await loadProductsMaster();
    _productPlatesCache.delete(g.key);
    _stCtpSets = null; _jobPlateSet.clear(); _artworkSets.clear();   // its newest set took the plate size and names too
    delete stationCtpCancelled[stationJobId];
    notify(`"${g.name}" saved - a new job of it starts with these plates`);
    stationSnapshotDraft();   // on a job screen: the numbers typed so far stay
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// At the CTP Station the Plate Store's calls go through the PIN-checked station routes (owner, 2026-11-24).
function plateAtStation() { return typeof mode !== 'undefined' && mode === 'station' && stationView === 'plate-store' && !!stationOperator; }
function plateCan(key) { return plateAtStation() || isSuperAdmin() || hasPerm(key, 'yes'); }
function plateCanDelete() { return isSuperAdmin() || hasPerm('plate_btn_delete', 'yes'); }
function plateApi(method, path, body) {
  // Signed out at the Station while a plate window was open: say so - the app's own route would only answer "Not allowed".
  if (method !== 'GET' && typeof mode !== 'undefined' && mode === 'station' && !stationOperator) return Promise.reject(new Error('You were signed out at the Station - close this, enter your PIN again and redo it.'));
  if (!plateAtStation() || (method === 'GET' && path === '/api/plates/sizes')) return api(method, path, body);
  const who = { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '' };
  if (method === 'GET' && path.startsWith('/api/plates/stock-tx')) {
    const qs = Object.fromEntries(new URLSearchParams(path.split('?')[1] || ''));
    return api('POST', '/api/station/plates/stock-tx', { ...qs, ...who });
  }
  if (method === 'PUT' && path.startsWith('/api/plates/sizes/')) return api('POST', '/api/station/plates/sizes/' + path.split('/').pop(), { ...(body || {}), ...who });
  if (method === 'PUT' && /^\/api\/plates\/stock-tx\/\d+$/.test(path)) return api('POST', `/api/station/plates/stock-tx/${path.split('/').pop()}/edit`, { ...(body || {}), ...who });   // Edit an entry (2026-12-03)
  // A read (the Store's plate items on Edit) carries no PIN - a GET with a body was refused by the browser (2026-12-24).
  if (method === 'GET') return api('GET', path.replace('/api/plates/', '/api/station/plates/'));
  return api(method, path.replace('/api/plates/', '/api/station/plates/'), { ...(body || {}), ...who });
}
// A plate's name in the Plates table (owner, 2026-12-24): "CTCP Plate" plain and grey, the machine - "SM-74" - bold red,
// on one line (on the tablet it broke over three); its size under it, plain and grey - "745 x 605". The size is the
// one in the name, else the Store's.
// extra: put after the size on its line (the Usage register: the brand - "745 x 605 · Huafeng").
function plateSizeCellHtml(z, extra) {
  const name = String((z && z.name) || '');
  const m = name.match(/\d+(?:\.\d+)?\s*[x×*]\s*\d+(?:\.\d+)?/i);
  const head = (m ? (name.slice(0, m.index) + name.slice(m.index + m[0].length)).replace(/[\s,\-–·]+$/, '').replace(/^[\s,\-–·]+/, '').replace(/\s*,\s*,/g, ',') : name) || name;
  const size = m ? m[0].replace(/\s*[x×*]\s*/i, ' x ') : String((z && z.store_size) || '').trim();
  const p = head.match(/^(.*\bplates?\b)\s+(.+)$/i);   // "CTCP Plate" + "SM-74"
  const grey = 'font-weight:500;color:#6b7280;';
  // The machine in red (owner, 2026-12-28).
  return `<div style="white-space:nowrap;">${p ? `<span style="${grey}">${esc(p[1])}</span> <b style="font-weight:800;color:#b91c1c;">${esc(p[2])}</b>` : `<b style="font-weight:800;color:var(--text);">${esc(head)}</b>`}</div>`
    + (size || extra ? `<div style="white-space:nowrap;font-size:12px;${grey}">${esc([size, extra].filter(Boolean).join(' · '))}</div>` : '');
}
async function renderPlateStore() {
  const el = document.getElementById('plate-store-body'); if (!el) return;
  try { plateSizesCache = await plateApi('GET', '/api/plates/sizes'); } catch (e) { el.textContent = 'Error: ' + e.message; return; }
  // The CTP operator only uses plates - Stock In is the Store's (owner, 2026-11-25): no Stock In at the Station.
  const canAdd = plateCan('plate_btn_add'), canIn = !plateAtStation() && plateCan('plate_btn_stock_in'), canUse = plateCan('plate_btn_use');
  const th = 'style="text-align:left;padding:8px;"';
  const rows = plateSizesCache.map(z => {
    const low = z.balance < 0 || (z.low_at > 0 && z.balance <= z.low_at);
    return `<tr style="border-bottom:1px solid var(--border);">
      <td style="padding:8px;">${plateSizeCellHtml(z)}${z.linked ? '' : '<div style="font-size:10.5px;font-weight:600;color:#b45309;">not linked to the Store</div>'}</td>
      <td style="padding:8px;">${esc(z.brand || '') || '&mdash;'}</td>
      <td style="padding:8px;">${esc(z.supplier || '') || '&mdash;'}</td>
      <td style="padding:8px;">${(z.machines || []).map(esc).join(', ') || '&mdash;'}</td>
      <td style="padding:8px;text-align:right;font-weight:800;font-size:14px;color:${low ? '#b91c1c' : '#166534'};">${z.balance.toLocaleString()}${z.balance < 0 ? '<div style="font-size:10.5px;font-weight:600;">stock in missing</div>' : ''}</td>
      <td style="padding:8px;text-align:right;white-space:nowrap;">
        ${canIn ? `<button class="btn btn-sm bf-stockin" style="font-weight:700;" onclick="plateStockInForm(${z.id})">+ Stock In</button>` : ''}
        ${canUse ? `<button class="btn btn-sm bf-stockout" style="font-weight:700;white-space:nowrap;" onclick="plateUseForm(${z.id})">Make plate</button>` : ''}
        <button class="btn btn-sm" onclick="plateStockHistory(${z.id})">History</button>
        ${canAdd ? `<button class="btn btn-sm" onclick="plateAddForm(${z.id})">Edit</button>` : ''}
      </td></tr>`;
  }).join('');
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
      <div style="font-size:12.5px;color:var(--text2);">${plateSizesCache.some(z => z.linked) ? 'The CTCP plates of the Store - their sizes and stock come from there (a new plate is added in the Store). Make plate takes them out of the Store and, for a job, puts the plates on its product (Plates Inventory).' : 'Blank plates. A plate CTP makes at the Station also takes one out by itself.'}</div>
      ${canAdd && !plateSizesCache.some(z => z.linked) ? '<button class="btn btn-primary" onclick="plateAddForm(0)">+ Add Plate</button>' : ''}
    </div>
    <div class="table-box"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th ${th}>Size</th><th ${th}>Brand</th><th ${th}>Supplier</th><th ${th}>Machine</th><th style="text-align:right;padding:8px;">In stock</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" style="padding:16px;text-align:center;color:var(--text3);">No plates yet - + Add Plate.</td></tr>'}</tbody>
    </table></div>`;
}
// Add Plate / Edit - like Add Paper Item (owner, 2026-11-24).
function plateAddForm(id) {
  const z = plateSizesCache.find(x => x.id === id) || null;
  // A plate of the Store (owner, 2026-11-24): its name, brand, supplier and stock come from the Store - only the
  // machines it prints on are set here (a plate CTP makes for a job on that machine comes out of it).
  if (z && z.linked) {
    openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:480px;">
      <h2>Plate</h2>
      <div style="font-size:14px;font-weight:800;margin-bottom:2px;">${esc(z.name)}</div>
      <div style="font-size:12px;color:var(--text2);margin-bottom:10px;">From the Store${z.store_sku ? ' · ' + esc(z.store_sku) : ''}${z.brand ? ' · ' + esc(z.brand) : ''}${z.supplier ? ' · ' + esc(z.supplier) : ''} · in stock ${Number(z.balance).toLocaleString()} - its name, brand and supplier are changed in the Store.</div>
      <div class="form-group"><label class="form-label">Machine</label><input type="text" id="pl-machine" value="${esc((z.machines || []).join(', '))}" placeholder="e.g. SM74-1, SM74-2"></div>
      <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="plateMachineSave(${z.id})">Save</button></div>
    </div>`);
    setTimeout(() => { const e = document.getElementById('pl-machine'); if (e) e.focus(); }, 50);
    return;
  }
  const v = z || { name: '', brand: '', supplier: '', machines: [] };
  const f = (fid, label, val, extra) => `<div class="form-group"><label class="form-label">${label}</label><input ${extra || 'type="text"'} id="${fid}" value="${esc(val || '')}"></div>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>${z ? 'Edit Plate' : 'Add Plate'}</h2>
    <div class="form-row">${f('pl-size', 'Size *', v.name, 'type="text" placeholder="e.g. 745 x 605"')}${f('pl-machine', 'Machine', (v.machines || []).join(', '), 'type="text" placeholder="e.g. SM74-1, SM74-2"')}</div>
    <div class="form-row">${f('pl-brand', 'Brand', v.brand, 'type="text" placeholder="e.g. Kodak"')}${f('pl-supplier', 'Supplier', v.supplier, 'type="text"')}</div>
    ${z ? '' : f('pl-opening', 'Opening Balance (plates)', '', 'type="number" min="0" step="1" placeholder="0"')}
    <div class="form-group"><label class="form-label">Store item <span style="font-weight:400;color:var(--text2);">(its stock is the Store's)</span></label><select id="pl-store" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;"><option value="">Loading…</option></select></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="plateAddSave(${id || 0})">${z ? 'Save' : 'Add Plate'}</button></div>
  </div>`);
  setTimeout(() => { const e = document.getElementById('pl-size'); if (e) e.focus(); }, 50);
  plateStoreOptions(z ? z.store_part_id : null);
}
// The Store's plate items for the Store item box (owner, 2026-11-24: plates live in the Store).
async function plateStoreOptions(cur) {
  const sel = document.getElementById('pl-store'); if (!sel) return;
  let list = [];
  try { list = await plateApi('GET', '/api/plates/store-parts'); } catch (e) { sel.innerHTML = '<option value="">Could not load the Store items</option>'; return; }
  const used = new Map((plateSizesCache || []).filter(x => x.store_part_id).map(x => [Number(x.store_part_id), x.name]));
  sel.innerHTML = '<option value="">- not linked (its own stock here) -</option>' + list.map(pt => {
    const other = used.get(Number(pt.id));
    return `<option value="${pt.id}" ${Number(cur) === Number(pt.id) ? 'selected' : ''}>${esc((pt.sku ? '[' + pt.sku + '] ' : '') + pt.name + (pt.brand ? ' · ' + pt.brand : ''))} - ${Number(pt.qty).toLocaleString()} ${esc(pt.unit || '')}${other && Number(cur) !== Number(pt.id) ? ' (linked to ' + esc(other) + ')' : ''}</option>`;
  }).join('');
}
async function plateMachineSave(id) {
  const z = plateSizesCache.find(x => x.id === id); if (!z) return;
  showSaving(true);
  try {
    await plateApi('PUT', `/api/plates/sizes/${id}`, { name: z.name, machines: String((document.getElementById('pl-machine') || {}).value || '').trim() });
    closeModal(); notify('Plate saved');
    await renderPlateStore();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function plateAddSave(id) {
  const g = x => String((document.getElementById(x) || {}).value || '').trim();
  const body = { name: g('pl-size'), machines: g('pl-machine'), brand: g('pl-brand'), supplier: g('pl-supplier') };
  const st = document.getElementById('pl-store');
  if (st && !/Loading|Could not/.test((st.options[0] || {}).text || '')) body.store_part_id = st.value ? parseInt(st.value, 10) : null;
  if (!body.name) { await alertDialog({ title: 'Size is required', kind: 'warn' }); return; }
  if (!id) body.opening = parseInt(g('pl-opening'), 10) || 0;
  showSaving(true);
  try {
    if (id) await plateApi('PUT', `/api/plates/sizes/${id}`, body); else await plateApi('POST', '/api/plates/sizes', body);
    closeModal(); notify(id ? 'Plate saved' : 'Plate added');
    await renderPlateStore();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Stock In: Delivery (with its challan) or Adjustment; a date for a late entry.
function plateStockInForm(id) {
  const z = plateSizesCache.find(x => x.id === id); if (!z) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:480px;">
    <h2 style="color:#166534;">+ Stock In</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:10px;"><b style="color:var(--text);">${esc(z.name)}</b>${z.brand ? ' · ' + esc(z.brand) : ''} · in stock ${z.balance}</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Quantity (plates) *</label><input type="number" id="pl-qty" min="1" step="1" placeholder="0"></div>
      <div class="form-group"><label class="form-label">Reason</label><select id="pl-reason" onchange="document.getElementById('pl-challan-wrap').style.display = this.value === 'delivery' ? '' : 'none'" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;"><option value="delivery">Delivery</option><option value="adjustment">Adjustment</option></select></div>
    </div>
    <div class="form-group" id="pl-challan-wrap"><label class="form-label">Challan No.</label><input type="text" id="pl-challan" placeholder="e.g. 1290"></div>
    ${stockEntryDateHtml('pl-date')}
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="pl-notes" placeholder="optional"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn bf-stockin" onclick="plateStockSave(${id}, 'in')">Add</button></div>
  </div>`);
  setTimeout(() => { const e = document.getElementById('pl-qty'); if (e) e.focus(); }, 50);
}
// Use: New job / Old job (the job number + name) / Damaged / Adjustment; Old job and Damaged: who damaged it and why.
function plateUseForm(id) {
  const z = plateSizesCache.find(x => x.id === id); if (!z) return;
  window._plUseSize = id;   // the plate size - which of the product's sets are in it
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:480px;">
    <h2 style="color:#DC2626;">Make plate</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:10px;"><b style="color:var(--text);">${esc(z.name)}</b>${z.brand ? ' · ' + esc(z.brand) : ''} · in stock ${z.balance}</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Quantity (plates) *</label><input type="number" id="pl-qty" min="1" step="1" placeholder="0"></div>
      <div class="form-group"><label class="form-label">Reason</label><select id="pl-reason" onchange="plateUseReasonSync()" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;"><option value="new-job">New job</option><option value="old-job">Old job</option><option value="damaged">Damaged</option><option value="adjustment">Adjustment</option></select></div>
    </div>
    <div class="form-row" id="pl-job-wrap">
      <div class="form-group"><label class="form-label">Job No.</label><input type="text" id="pl-job-no" list="pl-job-no-dl" autocomplete="off" placeholder="pick or type, e.g. 1558" oninput="plateUseJobName()"></div>
      <div class="form-group"><label class="form-label">Job Name</label><input type="text" id="pl-job-name" list="pl-job-name-dl" autocomplete="off" placeholder="pick or type" oninput="plateUseJobNo()"></div>
    </div>
    ${plateJobDatalistsHtml()}
    <div class="form-group" id="pl-plates-wrap" style="display:none;"></div>
    <div class="form-group" id="pl-dmg-wrap" style="display:none;"><label class="form-label">Damaged by whom / reason *</label><input type="text" id="pl-dmg" placeholder="e.g. SM74 operator - scratched on the press"></div>
    ${stockEntryDateHtml('pl-date')}
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="pl-notes" placeholder="optional"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn bf-stockout" onclick="plateStockSave(${id}, 'out')">Make plate</button></div>
  </div>`);
  setTimeout(() => { const e = document.getElementById('pl-qty'); if (e) e.focus(); }, 50);
}
function plateUseReasonSync() {
  const r = (document.getElementById('pl-reason') || {}).value;
  const show = (id, on) => { const e = document.getElementById(id); if (e) e.style.display = on ? '' : 'none'; };
  show('pl-job-wrap', r === 'new-job' || r === 'old-job');
  show('pl-dmg-wrap', r === 'old-job' || r === 'damaged');
  plateUsePlatesSync();
}
function plateUseJobName() {
  const no = String((document.getElementById('pl-job-no') || {}).value || '').trim().replace(/^E-?\s*/i, '');
  const j = /^\d+$/.test(no) ? (jobs || []).find(x => x && x.id === parseInt(no, 10)) : null;
  const nm = document.getElementById('pl-job-name');
  if (nm && j) nm.value = j.name || '';
  plateUsePlatesSync();
}
// Job No. / Job Name dropdowns (owner, 2026-11-24): the app's jobs - newest first, each number with its name; one
// name each. Anything not in the list can still be typed.
function plateJobDatalistsHtml() {
  const list = [...(jobs || [])].filter(j => j && !j.deleted_at).sort((a, b) => b.id - a.id);
  const names = [...new Set(list.map(j => String(j.name || '').trim()).filter(Boolean))];
  return `<datalist id="pl-job-no-dl">${list.map(j => `<option value="${j.id}">${esc(j.name || '')}</option>`).join('')}</datalist>`
    + `<datalist id="pl-job-name-dl">${names.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>`;
}
// A job name picked: its newest job's number, when the number box is still empty.
function plateUseJobNo() {
  const nm = String((document.getElementById('pl-job-name') || {}).value || '').trim().toLowerCase();
  const noEl = document.getElementById('pl-job-no');
  if (!nm || !noEl || String(noEl.value || '').trim()) return;
  const j = [...(jobs || [])].filter(x => x && String(x.name || '').trim().toLowerCase() === nm).sort((a, b) => b.id - a.id)[0];
  if (j) noEl.value = String(j.id);
  plateUsePlatesSync();
}
// One save at a time (owner, 2026-12-28: a double click made the entry twice) - the second click does nothing.
let _plateStockSaving = false;
async function plateStockSave(id, dir) {
  if (_plateStockSaving) return;
  _plateStockSaving = true;
  const btns = [...document.querySelectorAll('.modal .modal-actions button')];
  btns.forEach(b => { b.disabled = true; });
  try { await plateStockSaveNow(id, dir); }
  finally { _plateStockSaving = false; btns.forEach(b => { b.disabled = false; }); }
}
async function plateStockSaveNow(id, dir) {
  const g = x => String((document.getElementById(x) || {}).value || '').trim();
  const qty = parseInt(g('pl-qty'), 10);
  if (!(qty > 0)) { await alertDialog({ title: 'Enter how many plates', kind: 'warn' }); return; }
  const reason = g('pl-reason');
  const entryDate = await readStockEntryDate('pl-date');
  if (entryDate === false) return;
  const body = { size_id: id, qty, direction: dir, reason, entry_date: entryDate, notes: g('pl-notes') };
  if (dir === 'in' && reason === 'delivery') body.challan_no = g('pl-challan');
  if (dir === 'out') {
    if (reason === 'new-job' || reason === 'old-job') {
      body.job_no = g('pl-job-no').replace(/^E-?\s*/i, ''); body.job_name = g('pl-job-name');
      if (!body.job_no && !body.job_name) { await alertDialog({ title: 'Enter the job', message: 'Pick or type the job number or the job name.', kind: 'warn' }); return; }
      body.plate_names = [...document.querySelectorAll('.pl-plate-pick:checked')].map(x => x.value);
      const setPick = parseInt(g('pl-set'), 10);
      if (reason === 'old-job' && setPick > 0) body.set_no = setPick;
    }
    if (reason === 'old-job' || reason === 'damaged') {
      body.damaged_by = g('pl-dmg');
      if (!body.damaged_by) { await alertDialog({ title: 'Who damaged it and why?', message: 'Write who damaged the plate and the reason.', kind: 'warn' }); return; }
    }
  }
  showSaving(true);
  try {
    const res = await plateApi('POST', '/api/plates/stock', body);
    closeModal();
    const z = plateSizesCache.find(x => x.id === id);
    notify(`${dir === 'in' ? '+' : '-'}${qty} ${z ? z.name : ''} plates${res && res.plates_made ? ` · ${res.plates_made} on ${res.plates_product}${res.plates_set ? ' Set ' + res.plates_set : ''} (Plates Inventory)${res.plates_replaced ? `, ${res.plates_replaced} old replaced` : ''}` : ''}`);
    if (res && res.plates_made) { _productPlatesCache.clear(); stationPlInvRows = null; platesAll = null; _stCtpSets = null; _jobPlateSet.clear(); _artworkSets.clear(); }
    plateRegRows = null;
    await renderPlateStore();
    storeFrameReload();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function plateStockHistory(id) {
  const z = plateSizesCache.find(x => x.id === id); if (!z) return;
  const el = document.getElementById('plate-store-body'); if (!el) return;
  el.innerHTML = 'Loading…';
  let rows = [];
  try { rows = await plateApi('GET', `/api/plates/stock-tx?size_id=${id}`); } catch (e) { el.textContent = 'Error: ' + e.message; return; }
  const th = 'style="text-align:left;padding:6px 8px;"';
  const del = plateCanDelete();
  plateTxCache = rows;
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><b>${esc(z.name)}${z.brand ? ' · ' + esc(z.brand) : ''} &middot; history</b><button class="btn btn-sm" onclick="renderPlateStore()">Back</button></div>
    <div class="report-scroll-wrap" style="min-height:0;"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;">
      <thead><tr><th ${th}>Date</th><th style="text-align:right;padding:6px 8px;">Change</th><th ${th}>Reason</th><th ${th}>Job</th><th ${th}>Damaged by / reason</th><th ${th}>Challan</th><th ${th}>Notes</th><th ${th}>By</th>${del ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows.map(t => `<tr><td style="padding:5px 8px;white-space:nowrap;">${esc(fmtDMYT12(t.created_at))}${t.recorded_at ? `<div style="font-size:10px;color:#92400e;font-weight:700;">LATE · entered ${esc(fmtDMY(t.recorded_at))}</div>` : ''}</td>
        <td style="padding:5px 8px;text-align:right;font-weight:800;color:${t.change > 0 ? '#166534' : '#b91c1c'};">${t.change > 0 ? '+' : ''}${t.change}</td>
        <td style="padding:5px 8px;">${esc(PLATE_TX_TXT[t.reason] || t.reason)}</td>
        <td style="padding:5px 8px;">${(t.job_id || t.job_no || t.job_name) ? [t.job_id ? 'E-' + t.job_id : esc(t.job_no || ''), esc(t.job_name || '')].filter(Boolean).join(' · ') : '&mdash;'}</td>
        <td style="padding:5px 8px;">${esc(t.damaged_by || '') || '&mdash;'}</td>
        <td style="padding:5px 8px;">${esc(t.challan_no || '') || '&mdash;'}</td>
        <td style="padding:5px 8px;">${esc(t.notes || '')}</td>
        <td style="padding:5px 8px;">${esc(withPersonCode(t.actor_name) || userLabel(t.user_email) || '')}</td>${del ? `<td style="padding:5px 8px;">${plateTxDelBtn(t, 'history')}</td>` : ''}</tr>`).join('') || '<tr><td colspan="9" style="padding:12px;text-align:center;color:var(--text3);">Nothing yet.</td></tr>'}</tbody>
    </table></div>`;
}
// A product's plates from its No. of Colors (owner, 2026-11-24): every product in the app was printed, so it has its
// plates - 4 colours = Cyan, Magenta, Yellow, Black; 5 = CMYK + Spot 1; 6 = CMYK + Spot 1, Spot 2 ...; fewer than 4 =
// Spot 1...; the "+1" of "4+1" is the inside leaflet's plate. Spot colours get their names later.
// leaflet = the job's Inside Leaflet box is ticked: it has the leaflet's plate even when CTP wrote "5", not "4+1"
// (owner, 2026-11-24 - he may forget the +1). Never two.
function defaultPlateNames(colors, leaflet) {
  const nums = String(colors || '').match(/\d+/g) || [];
  const main = Math.min(16, parseInt(nums[0], 10) || 0);
  let extra = Math.min(8, nums.slice(1).reduce((a, n) => a + (parseInt(n, 10) || 0), 0));
  if (leaflet && !extra && main) extra = 1;
  const out = [];
  if (main >= 4) { out.push('Cyan', 'Magenta', 'Yellow', 'Black'); for (let k = 1; k <= main - 4; k++) out.push('Spot ' + k); }
  else if (main === 1) out.push('Black');                                    // 1-3 colours are CMYK too (owner, 2026-11-24)
  else out.push(...['Cyan', 'Magenta', 'Yellow'].slice(0, main));
  for (let k = 1; k <= extra; k++) out.push(extra === 1 ? 'Inside Leaflet' : 'Inside Leaflet ' + k);
  return out;
}
// A product's plate count and inside leaflet: its newest job's Plates box (else No. of Colors) and Inside Leaflet
// tick; a product with no job: the No. of Colors saved on it.
// The plates as slots (owner, 2026-11-24): C, M, Y, K, Spot 1 ..., Leaflet - each with the colour it prints under it
// (Cyan, Magenta, Yellow, Black by default; spots and the leaflet get theirs typed). saved = the names set on the
// product, which win.
function plateSlotsOf(colors, leaflet, saved) {
  const nums = String(colors || '').match(/\d+/g) || [];
  const main = Math.min(16, parseInt(nums[0], 10) || 0);
  let extra = Math.min(8, nums.slice(1).reduce((a, n) => a + (parseInt(n, 10) || 0), 0));
  if (leaflet && !extra && main) extra = 1;
  const out = [];
  // 1-3 colours are CMYK plates too (owner, 2026-11-24): 1 = K, 2 = C M, 3 = C M Y - "Edit" on the product says which.
  const cmyk = main >= 4 ? ['C', 'M', 'Y', 'K'] : main === 1 ? ['K'] : ['C', 'M', 'Y'].slice(0, main);
  const sv = (saved && typeof saved === 'object') ? saved : {};
  const main4 = cmyk.concat(Array.from({ length: Math.max(0, main - 4) }, (_, k) => 'Spot ' + (k + 1)));
  const picked = Array.isArray(sv.__slots) && sv.__slots.length === main4.length ? sv.__slots : main4;
  picked.forEach(slot => out.push({ slot, def: PLATE_SLOT_DEFAULT[slot] || '' }));
  for (let k = 1; k <= extra; k++) out.push({ slot: extra === 1 ? 'Leaflet' : 'Leaflet ' + k, def: '' });
  return out.map(x => ({ ...x, name: Object.prototype.hasOwnProperty.call(sv, x.slot) ? String(sv[x.slot] || '') : x.def }));
}
const PLATE_SLOT_DEFAULT = { C: 'Cyan', M: 'Magenta', Y: 'Yellow', K: 'Black' };
const PLATE_SLOT_CHOICES = ['C', 'M', 'Y', 'K', 'Spot 1', 'Spot 2', 'Spot 3', 'Spot 4', 'Spot 5', 'Spot 6'];
// How a plate reads: "Y · Pantone 123", "Spot 1 · Gold", or just "Spot 1".
function plateSlotText(x) { return x.name ? `${x.slot} · ${x.name}` : x.slot; }
function productPlateSlots(key, jobsOf) {
  const c = productColorsOf(key, jobsOf);
  const pm = typeof productMasterOf === 'function' ? productMasterOf(key) : null;
  return plateSlotsOf(c.colors, c.leaflet, pm && pm.plate_colors);
}
function productColorsOf(key, jobsOf) {
  // Set on the product by CTP (owner, 2026-11-24): that wins - else its newest job's.
  const pm0 = typeof productMasterOf === 'function' ? productMasterOf(key) : null;
  if (pm0 && String(pm0.colors || '').trim()) return { colors: String(pm0.colors).trim(), leaflet: !!(pm0.plate_colors && pm0.plate_colors.__leaflet) };
  const list =(jobsOf || (jobs || []).filter(j => j && productOfName(j.name).key === key)).slice().sort((a, b) => b.id - a.id);
  for (const j of list) {
    const p = j.particulars || {};
    const c = String(((p.plates || {}).quantity) || ((p.no_of_colors || {}).quantity) || '').trim();
    if (c) return { colors: c, leaflet: String(((p.inside_leaflet || {}).quantity) || '').trim().toLowerCase() === 'yes' };
  }
  const pm = typeof productMasterOf === 'function' ? productMasterOf(key) : null;
  return { colors: pm ? String(pm.colors || '').trim() : '', leaflet: false };
}
// Its plates by name: the ones CTP recorded (in use), else the set from its colours.
const _productPlatesCache = new Map();
async function productPlateNames(key, jobsOf) {
  let real = _productPlatesCache.get(key);
  if (!real) {
    try { const d = await api('GET', `/api/plates/product/${encodeURIComponent(key)}`); real = d.plates.filter(p => p.status === 'active').map(p => p.color_name); }
    catch (e) { real = []; }
    _productPlatesCache.set(key, real);
  }
  if (real.length) return [...new Set(real)];
  return productPlateSlots(key, jobsOf).map(plateSlotText);
}
// Use -> Old job: which plates of the job (owner, 2026-11-24). Ticking them sets the quantity.
async function plateUsePlatesSync() {
  const wrap = document.getElementById('pl-plates-wrap');
  if (!wrap) return;
  const reason = (document.getElementById('pl-reason') || {}).value;
  // A New job too (owner, 2026-12-22: "use means make plate"): its plates, all ticked - they go on the product.
  if (reason !== 'old-job' && reason !== 'new-job') { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  const isNew = reason === 'new-job';
  const no = String((document.getElementById('pl-job-no') || {}).value || '').trim().replace(/^E-?\s*/i, '');
  const nm = String((document.getElementById('pl-job-name') || {}).value || '').trim();
  const j = /^\d+$/.test(no) ? (jobs || []).find(x => x && x.id === parseInt(no, 10)) : null;
  const name = (j && j.name) || nm;
  if (!name) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  const key = productOfName(name).key;
  // The product's plate sets in this plate size (owner, 2026-12-23): a New job makes a new set (the old ones stay until
  // destroyed); an Old job's plates made again go into a set - the job's own, or the one picked.
  let inUse = [];
  try { inUse = ((await api('GET', `/api/plates/product/${encodeURIComponent(key)}`)).plates || []).filter(p => p.status === 'active'); } catch (e) { inUse = []; }
  const sizeId = window._plUseSize || null;
  const sets = [...plateSetsByProduct(inUse).values()].flat().filter(s => s.size_id === sizeId);
  window._plUseSets = sets;
  const slotNames = productPlateSlots(key).map(plateSlotText);
  const names = isNew && slotNames.length ? slotNames : (sets.length ? [...new Set(sets[sets.length - 1].plates.map(p => p.color_name))] : await productPlateNames(key));
  if (!names.length) { wrap.style.display = ''; wrap.innerHTML = '<div style="font-size:12px;color:var(--text2);">No. of Colors is not on this job - write the plates in Notes.</div>'; return; }
  const setTxt = s => `Set ${s.no} · ${s.plates.map(p => p.color_name).join(', ')}${s.job ? ' (made for E-' + s.job + ')' : ''}`;
  const setLine = isNew
    ? `<div style="font-size:12px;margin-bottom:6px;padding:6px 8px;border-radius:6px;background:#f5f3ff;color:#5b21b6;">${sets.length ? `A <b>new set</b> for this job. This product's ${sets.length} set${sets.length === 1 ? '' : 's'} in this size stay${sets.length === 1 ? 's' : ''} until destroyed (Products tab). More plates for the same job join its set.` : 'The first set of this product in this plate size.'}</div>`
    : sets.length ? `<div style="margin-bottom:6px;"><label class="form-label">Which set?</label><select id="pl-set" onchange="plateUseSetPick()" style="width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:#fff;">
        <option value="">This job's set (else the newest)</option>${sets.map(s => `<option value="${s.no}">${esc(setTxt(s))}</option>`).join('')}</select></div>` : '';
  wrap.style.display = '';
  wrap.innerHTML = setLine + `<label class="form-label">Which plates? <span style="font-weight:400;color:var(--text2);">(${isNew ? 'untick any not made' : 'tick the ones made again - each replaces its old one in the set'})</span></label>
    <div id="pl-plate-picks" style="display:flex;flex-wrap:wrap;gap:6px;">${plateUsePicksHtml(names, isNew)}</div>`;
  if (isNew) plateUsePlatesQty();
}
function plateUsePicksHtml(names, on) {
  return names.map(n => `<label style="display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border:1px solid var(--border);border-radius:999px;cursor:pointer;font-size:13px;font-weight:700;background:#fff;"><input type="checkbox" class="pl-plate-pick" value="${esc(n)}" ${on ? 'checked' : ''} onchange="plateUsePlatesQty()"> ${esc(n)}</label>`).join('');
}
// Old job: a set picked - its plates to tick.
function plateUseSetPick() {
  const no = parseInt((document.getElementById('pl-set') || {}).value, 10);
  const sets = window._plUseSets || [];
  const s = sets.find(x => x.no === no) || sets[sets.length - 1];
  const el = document.getElementById('pl-plate-picks');
  if (s && el) el.innerHTML = plateUsePicksHtml([...new Set(s.plates.map(p => p.color_name))], false);
}
function plateUsePlatesQty() {
  const n = document.querySelectorAll('.pl-plate-pick:checked').length;
  const q = document.getElementById('pl-qty');
  if (q && n) q.value = String(n);
}
// Delete a wrong Stock In / Use entry (owner, 2026-11-24): the plates in stock move back. Its own Access Register row;
// a plate made at the CTP Station is not deleted here.
let plateTxCache = [];
function plateTxDelBtn(t, from) {
  if (t.reason === 'plate-made') return '';
  if (t.from_store) return '<span style="font-size:11px;color:var(--text3);" title="Entered in the Store - change it there">in the Store</span>';
  // Reverse, like the Store's (owner, 2026-11-24): the entry goes and the stock comes back.
  return `<button class="btn btn-sm bf-delete" style="font-weight:600;padding:3px 10px;white-space:nowrap;" title="Reverse this entry - the stock comes back" onclick="plateTxDelete(${t.id}, '${from}')">Reverse</button>`;
}
async function plateTxDelete(id, from) {
  const t = (from === 'register' ? plateRegRows : plateTxCache).find(x => x.id === id); if (!t) return;
  const isIn = t.change > 0, n = Math.abs(t.change);
  const job = t.job_id ? 'E-' + t.job_id : (t.job_no || '');
  const what = `${isIn ? 'Stock In +' : 'Use -'}${n} ${t.size_name || ''} · ${PLATE_TX_TXT[t.reason] || t.reason}${job ? ' · Job ' + job : ''}${t.job_name ? ' ' + t.job_name : ''} · ${fmtDMY(t.created_at)}`;
  const ok = await confirmDialog({ title: 'Reverse this plate entry?', danger: true, confirmText: 'Reverse',
    message: `${what}\n\n${isIn ? n + ' plates come off' : n + ' plates go back into'} the Store stock. The entry leaves the Register and the Store - the Activity Log keeps what it was.` });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/plates/stock-tx/${id}`);
    notify('Entry reversed');
    storeFrameReload();
    if (from === 'register') await loadPlateRegister();
    else { try { plateSizesCache = await plateApi('GET', '/api/plates/sizes'); } catch (e) {} await plateStockHistory(t.size_id); }
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Edit a plate entry (owner, 2026-12-03): Reason, Job No., Job Name, Plates, Damaged by, Notes (a Stock In: its challan)
// - whoever uses plates (and the CTP at the Station); the Super Admin also the plate and the quantity, the whole entry.
function plateCanEditTx() { return plateAtStation() || isSuperAdmin() || hasPerm('plate_btn_use', 'yes') || hasPerm('plate_btn_delete', 'yes') || hasPerm('store_btn_stock_out', 'yes'); }
const PLATE_EDIT_REASONS = { out: [['new-job', 'New job'], ['old-job', 'Old job'], ['damaged', 'Damaged'], ['adjustment', 'Adjustment']], in: [['delivery', 'Delivery'], ['adjustment', 'Adjustment']] };
// A column typed in the table: saved when the box is left (owner, 2026-12-03); the Store entry follows.
async function plateTxInline(id, field, value) {
  const t = (plateRegRows || []).find(x => x.id === id);
  if (!t) return;
  const body = { reason: t.reason, job_no: t.job_id ? 'E-' + t.job_id : (t.job_no || ''), job_name: t.job_name || '', plate_names: t.plate_names || '',
    damaged_by: t.damaged_by || '', notes: t.notes || '', challan_no: t.challan_no || '' };
  body[field] = String(value == null ? '' : value).trim();
  showSaving(true);
  try {
    const row = await plateApi('PUT', `/api/plates/stock-tx/${id}`, body);
    Object.assign(t, row, { size_name: t.size_name, size_brand: t.size_brand, job_name: row.job_name || t.job_name });
    notify('Saved' + (t.store_tx_ids && t.store_tx_ids.length ? ' - in the Store too' : ''));
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
  renderPlateRegister();
}
async function openPlateTxEdit(id) {
  const t = (plateRegRows || []).find(x => x.id === id);
  if (!t) return;
  const dir = t.change > 0 ? 'in' : 'out';
  const whole = isSuperAdmin();   // the Edit button is the Super Admin's - at the Station too (2026-12-03)
  if (whole && !(plateSizesCache || []).length) { try { plateSizesCache = await plateApi('GET', '/api/plates/sizes'); } catch (e) { /* the plate stays */ } }
  const jobNoTxt = t.job_id ? 'E-' + t.job_id : (t.job_no || '');
  const reasons = PLATE_EDIT_REASONS[dir];
  const cur = reasons.some(([k]) => k === t.reason) ? t.reason : reasons[reasons.length - 1][0];
  const f = (id2, label, val, extra) => `<div class="form-group" style="flex:1 1 200px;min-width:0;"><label class="form-label">${label}</label><input type="text" id="${id2}" value="${esc(val || '')}" ${extra || ''}></div>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:600px;">
    <h2>Edit ${dir === 'in' ? 'Stock In' : 'plate use'} &middot; ${esc(fmtDMYT12(t.created_at))}</h2>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">${esc(t.size_name || '')} &middot; ${Math.abs(t.change)} plate${Math.abs(t.change) === 1 ? '' : 's'}${whole ? '' : ' - the plate and the quantity: Reverse it and enter it again, or ask the Super Admin.'}</div>
    ${whole ? `<div style="display:flex;gap:10px;flex-wrap:wrap;padding:8px 10px;margin-bottom:10px;background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;">
      <div class="form-group" style="flex:2 1 240px;margin:0;"><label class="form-label">Plate (Super Admin)</label><select id="pte-size">${(plateSizesCache || []).map(z => `<option value="${z.id}" ${z.id === t.size_id ? 'selected' : ''}>${esc(z.name)}${z.brand ? ' · ' + esc(z.brand) : ''}</option>`).join('')}</select></div>
      <div class="form-group" style="flex:1 1 110px;margin:0;"><label class="form-label">Qty (Super Admin)</label><input type="number" id="pte-qty" min="1" step="1" value="${Math.abs(t.change)}"></div>
      <div class="form-group" style="flex:1 1 150px;margin:0;"><label class="form-label">Date</label><input type="date" id="pte-date" max="${localDateISO()}" value="${esc(new Date(t.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }))}"></div>
      <div style="flex-basis:100%;font-size:11.5px;color:#92400e;">Changing these moves the plates in stock - and the Store's - as if it had been entered so.</div>
    </div>` : ''}
    <div class="form-group"><label class="form-label">Reason</label><select id="pte-reason" onchange="plateTxEditReason()">${reasons.map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    ${dir === 'out' ? `<div id="pte-job-row" style="display:flex;gap:10px;flex-wrap:wrap;">${f('pte-jobno', 'Job No.', jobNoTxt, 'placeholder="e.g. E-1612 or 1612"')}${f('pte-jobname', 'Job Name', t.job_name, 'placeholder="as on the job"')}</div>
      ${f('pte-plates', 'Plates', t.plate_names, 'placeholder="e.g. C · Cyan, M · Magenta"')}
      <div id="pte-dmg-row">${f('pte-damaged', 'Damaged by (who and why)', t.damaged_by)}</div>` : f('pte-challan', 'Challan No.', t.challan_no)}
    ${f('pte-notes', 'Notes', t.notes)}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="savePlateTxEdit(${t.id})">Save</button></div>
  </div>`);
  plateTxEditReason();
}
// New / Old job: the job; Old job / Damaged: who damaged it.
function plateTxEditReason() {
  const r = String((document.getElementById('pte-reason') || {}).value || '');
  const jr = document.getElementById('pte-job-row'), dr = document.getElementById('pte-dmg-row');
  if (jr) jr.style.display = r === 'new-job' || r === 'old-job' ? 'flex' : 'none';
  if (dr) dr.style.display = r === 'old-job' || r === 'damaged' ? '' : 'none';
}
async function savePlateTxEdit(id) {
  const t = (plateRegRows || []).find(x => x.id === id); if (!t) return;
  const g = k => String((document.getElementById(k) || {}).value || '').trim();
  const reason = g('pte-reason');
  const body = { reason, job_no: g('pte-jobno'), job_name: g('pte-jobname'), plate_names: g('pte-plates'), damaged_by: g('pte-damaged'), notes: g('pte-notes'), challan_no: g('pte-challan'), date: g('pte-date') };
  if (document.getElementById('pte-qty')) {
    body.whole = true; body.qty = parseInt(g('pte-qty'), 10); body.size_id = parseInt(g('pte-size'), 10);
    if (!(body.qty > 0)) { await alertDialog({ title: 'Enter how many plates', kind: 'warn' }); return; }
    if (body.qty !== Math.abs(t.change) || body.size_id !== t.size_id) {
      const z = (plateSizesCache || []).find(x => x.id === body.size_id);
      if (!(await confirmDialog({ title: 'Change the whole entry?', message: `${Math.abs(t.change)} ${t.size_name || ''} -> ${body.qty} ${z ? z.name : ''}\n\nThe plates in stock (and the Store's) move to match, as if it had been entered so.`, confirmText: 'Change it' }))) return;
    }
  }
  showSaving(true);
  try {
    await plateApi('PUT', `/api/plates/stock-tx/${id}`, body);
    closeModal();
    notify('Plate entry changed');
    await loadPlateRegister();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Register (owner, 2026-11-24): every plate line's Stock In and Usage in a period, each with the columns it needs.
async function loadPlateRegister() {
  const el = document.getElementById('plate-store-body'); if (!el) return;
  el.innerHTML = 'Loading…';
  try { plateRegRows = await plateApi('GET', `/api/plates/stock-tx?from=${plateRegFrom}&to=${plateRegTo}`); } catch (e) { el.textContent = 'Error: ' + e.message; return; }
  renderPlateRegister();
}
// Green column filters on the Register (owner, 2026-11-24): Plate, Reason; Usage also Job No., Job Name, Plates,
// Damaged by. Each sub-tab keeps its own.
const plateRegColState = { in: { colPick: {} }, use: { colPick: {} } };
const plateRegPlateOf = t => [t.size_name, t.size_brand].filter(Boolean).join(' · ') || '(none)';
const plateRegJobNo = t => t.job_id ? 'E-' + t.job_id : (t.job_no || '');
const PR_COL_DEFS = {
  plate:   { label: 'Plate',               vals: t => [plateRegPlateOf(t)] },
  reason:  { label: 'Reason',              vals: t => [PLATE_TX_TXT[t.reason] || t.reason || '(none)'] },
  jobno:   { label: 'Job No.',             vals: t => [plateRegJobNo(t) || '(none)'] },
  jobname: { label: 'Job Name',            vals: t => [String(t.job_name || '').trim() || '(none)'] },
  plates:  { label: 'Plates',              vals: t => { const v = String(t.plate_names || '').split(',').map(x => x.trim()).filter(Boolean); return v.length ? v : ['(none)']; } },
  damaged: { label: 'Damaged by',          vals: t => [String(t.damaged_by || '').trim() || '(none)'] },
};
// The rows of the sub-tab picked, by the search box (the column filters come on top).
function plateRegBaseRows() {
  const isIn = plateRegSub !== 'use';
  const q = String(plateRegQ || '').trim().toLowerCase();
  return (plateRegRows || []).filter(t => isIn ? t.change > 0 : t.change < 0)
    .filter(t => !q || [plateRegPlateOf(t), PLATE_TX_TXT[t.reason] || t.reason, plateRegJobNo(t), t.job_name, t.plate_names, t.damaged_by, t.challan_no, t.notes, t.actor_name, t.user_email].join(' ').toLowerCase().includes(q));
}
function renderPlateRegister() {
  const el = document.getElementById('plate-store-body'); if (!el) return;
  // The CTP Station's Usage tab (owner, 2026-12-22: "it should have only usage no stock in") - Stock In is the Store's.
  const usageOnly = plateAtStation();
  if (usageOnly) plateRegSub = 'use';
  const isIn = plateRegSub !== 'use';
  const plateOf = plateRegPlateOf, jobNo = plateRegJobNo;
  const picks = invColState('pr').colPick || {};
  const rows = plateRegBaseRows().filter(t => invColPass(picks, PR_COL_DEFS, t));
  const total = rows.reduce((a, t) => a + Math.abs(t.change), 0);
  const inCount = (plateRegRows || []).filter(t => t.change > 0).length, useCount = (plateRegRows || []).filter(t => t.change < 0).length;
  // Fits the screen on a tablet and a laptop (owner, 2026-11-24): tight cells, the time under the date, the reason above
  // the job no., no box of its own to scroll - the page scrolls.
  const th = l => `<th style="text-align:left;padding:6px 4px;vertical-align:bottom;">${l}</th>`;
  const td = (v, x) => `<td style="padding:5px 4px;vertical-align:top;${x || ''}">${v}</td>`;
  const dash = '<span style="color:var(--text3)">&mdash;</span>';
  const by = t => esc(withPersonCode(t.actor_name) || userLabel(t.user_email) || '');
  const date = t => {
    const s = String(fmtDMYT12(t.created_at) || ''), k = s.indexOf(' ');
    return `<div style="white-space:nowrap;">${esc(k > 0 ? s.slice(0, k) : s)}</div><div style="white-space:nowrap;font-size:11px;color:var(--text2);">${esc(k > 0 ? s.slice(k + 1) : '')}</div>`
      + (t.recorded_at ? `<div style="font-size:10px;color:#92400e;font-weight:700;">LATE · entered ${esc(fmtDMY(t.recorded_at))}</div>` : '');
  };
  const fh = (k, l) => th(invColHeadHtml('pr', k, l));   // a column with its green filter
  // Editable columns (owner, 2026-12-03): Date, Reason (+ Job No.), Job Name, Plates, Damaged by, Notes (a Stock In:
  // Challan No.) are typed in the table itself and saved when left - whoever uses plates, also the CTP at the Station.
  // The Edit button is the Super Admin's: everything, the plate and the quantity too. The Store entry follows both.
  const canIn = plateCanEditTx();
  const editable = t => canIn && !t.from_store && t.reason !== 'plate-made';
  // The whole text shows, wrapped over more lines (owner, 2026-12-04: "he has to swipe left in a column ... text should
  // be whole written in rows") - a box that grows with its text; Enter or leaving it saves.
  const inp = (t, field, val, x) => `<textarea class="pr-in pr-ta" rows="1" placeholder="${field === 'job_no' ? 'job no.' : '—'}" title="Type to change - saved when you leave the box (the Store too)" oninput="prFit(this)" onkeydown="if (event.key === 'Enter') { event.preventDefault(); this.blur(); }" onchange="plateTxInline(${t.id}, '${field}', this.value.replace(/\\s*\\n\\s*/g, ' ').trim())" style="${x || ''}">${esc(val || '')}</textarea>`;
  const del = plateCanDelete() || isSuperAdmin();
  const delTd = t => del ? td(`<div style="display:flex;flex-direction:column;gap:4px;align-items:stretch;">${isSuperAdmin() && !t.from_store && t.reason !== 'plate-made' ? `<button class="btn btn-sm" onclick="openPlateTxEdit(${t.id})" title="Super Admin: change everything - the plate, the quantity, the date and the rest">Edit</button>` : ''}${plateCanDelete() ? plateTxDelBtn(t, 'register') : ''}</div>`) : '';
  const qtyTh = '<th style="text-align:right;padding:6px 5px;vertical-align:bottom;">Qty</th>';
  const head = isIn
    ? th('Date') + fh('plate', 'Plate') + qtyTh + fh('reason', 'Reason') + th('Challan No.') + th('Notes') + th('By') + (del ? th('') : '')
    : th('Date') + fh('plate', 'Plate') + qtyTh + th(`${invColHeadHtml('pr', 'reason', 'Reason')}<div style="margin-top:2px;">${invColHeadHtml('pr', 'jobno', 'Job No.')}</div>`) + fh('jobname', 'Job Name') + fh('plates', 'Plates') + fh('damaged', 'Damaged by') + th('Notes') + th('By') + (del ? th('') : '');
  const anyPick = Object.values(picks).some(v => v && v.length);
  const reasonSel = t => `<select class="pr-in" onchange="plateTxInline(${t.id}, 'reason', this.value)">${PLATE_EDIT_REASONS[t.change > 0 ? 'in' : 'out'].map(([k, l]) => `<option value="${k}" ${k === t.reason ? 'selected' : ''}>${l}</option>`).join('')}${PLATE_EDIT_REASONS[t.change > 0 ? 'in' : 'out'].some(([k]) => k === t.reason) ? '' : `<option value="${esc(t.reason)}" selected>${esc(PLATE_TX_TXT[t.reason] || t.reason)}</option>`}</select>`;
  const reasonJob = t => editable(t)
    ? `${reasonSel(t)}${t.reason === 'new-job' || t.reason === 'old-job' ? inp(t, 'job_no', jobNo(t), 'font-weight:700;margin-top:2px;') : ''}`
    : `<div>${esc(PLATE_TX_TXT[t.reason] || t.reason)}</div>${jobNo(t) ? `<div style="font-weight:700;">${esc(jobNo(t))}</div>` : ''}`;
  const dateCell = t => editable(t)
    ? `<input type="date" class="pr-in" value="${esc(String(new Date(t.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' })))}" max="${localDateISO()}" onchange="plateTxInline(${t.id}, 'date', this.value)" style="width:128px;">${date(t).replace(/^<div style="white-space:nowrap;">[^<]*<\/div>/, '')}`
    : date(t);
  const cell = (t, field, val, x, show) => editable(t) ? inp(t, field, val, x) : (show || esc(val || '') || dash);
  // The plate as in the Plates table (owner, 2026-12-24): "CTCP Plate" grey, the machine bold, then size · brand.
  const plateCell = t => t.size_name ? plateSizeCellHtml({ name: t.size_name }, t.size_brand || '') : '<span style="color:var(--text3)">&mdash;</span>';
  const body = rows.map(t => '<tr style="border-bottom:1px solid var(--border);">' + (isIn
    ? td(dateCell(t)) + td(plateCell(t)) + td('+' + t.change, 'text-align:right;font-weight:800;color:#166534;') + td(editable(t) ? reasonSel(t) : esc(PLATE_TX_TXT[t.reason] || t.reason)) + td(cell(t, 'challan_no', t.challan_no)) + td(cell(t, 'notes', t.notes)) + td(by(t)) + delTd(t)
    : td(dateCell(t)) + td(plateCell(t)) + td(String(Math.abs(t.change)), 'text-align:right;font-weight:800;color:#b91c1c;') + td(reasonJob(t), 'min-width:96px;') + td(cell(t, 'job_name', t.job_name), 'min-width:110px;') + td(cell(t, 'plate_names', t.plate_names, 'font-weight:700;color:#1e3a8a;'), 'font-weight:700;color:#1e3a8a;min-width:96px;') + td(cell(t, 'damaged_by', t.damaged_by), 'min-width:96px;') + td(cell(t, 'notes', t.notes), 'min-width:90px;') + td(by(t)) + delTd(t)) + '</tr>').join('');
  const sub = (id, label, n) => `<button class="btn btn-sm" style="${plateRegSub === id ? (id === 'in' ? 'background:var(--bf-stockin);border-color:var(--bf-stockin-border);color:var(--bf-stockin-text);' : 'background:var(--bf-stockout);border-color:var(--bf-stockout-border);color:var(--bf-stockout-text);') : ''}font-weight:700;" onclick="plateRegSub = '${id}'; renderPlateRegister()">${label} (${n})</button>`;
  // The search box stays while typing (2026-12-03 - it lost the cursor after every letter).
  renderKeepingFocus(el, `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:8px;">
      ${usageOnly ? `<div style="font-weight:800;font-size:14px;color:#b91c1c;align-self:center;">Usage (${useCount})</div>` : `<div style="display:flex;gap:6px;">${sub('in', '+ Stock In', inCount)}${sub('use', 'Usage', useCount)}</div>`}
      <div><div class="dash-flbl">From</div><input type="date" class="filter" value="${plateRegFrom}" onchange="plateRegFrom = this.value; loadPlateRegister()"></div>
      <div><div class="dash-flbl">To</div><input type="date" class="filter" value="${plateRegTo}" onchange="plateRegTo = this.value; loadPlateRegister()"></div>
      <div><div class="dash-flbl">Search</div><input type="search" id="plate-reg-q" class="filter" value="${esc(plateRegQ)}" placeholder="plate, job, reason, challan" oninput="plateRegQ = this.value; renderPlateRegister()"></div>
      ${anyPick ? `<button class="btn btn-sm" onclick="plateRegColState[plateRegSub === 'use' ? 'use' : 'in'].colPick = {}; renderPlateRegister()">Clear filters</button>` : ''}
      <div style="margin-left:auto;font-size:13px;">Total <b style="color:${isIn ? '#166534' : '#b91c1c'};">${total.toLocaleString()}</b> plates ${isIn ? 'in' : 'used'}</div>
    </div>
    <div class="table-box"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12px;line-height:1.3;">
      <thead><tr style="background:var(--bg2);">${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="11" style="padding:14px;text-align:center;color:var(--text3);">No ${isIn ? 'stock in' : 'usage'} in this period.</td></tr>`}</tbody>
    </table></div>`);
  el.querySelectorAll('textarea.pr-ta').forEach(prFit);
}
// A register box as tall as its text (its lines wrapped).
function prFit(ta) { ta.style.height = 'auto'; if (ta.scrollHeight) ta.style.height = (ta.scrollHeight + 2) + 'px'; }   // hidden: one line
// A product's plates (its tile): the plates in use per size, and its register.
async function openProductPlates(i) {
  const g = __productGroupsCache[i]; if (!g) return;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:900px !important;">
    <h2>Plates &middot; ${esc(g.name)}</h2><div id="product-plates-body">Loading…</div>
    <div class="modal-actions">${(typeof mode !== 'undefined' && mode === 'station') || !(isSuperAdmin() || hasPerm('products_btn_new', 'yes') || hasPerm('plate_btn_add', 'yes')) ? '' : `<button class="btn" onclick="openOldPlatesModal(${i})" title="Plates made before the app - so its plate count is right">+ Old plates</button>`}<button class="btn bf-normal" onclick="closeModal()">Close</button></div></div>`);
  const el = document.getElementById('product-plates-body');
  let d;
  try { d = await api('GET', `/api/plates/product/${encodeURIComponent(g.key)}`); } catch (e) { if (el) el.textContent = 'Error: ' + e.message; return; }
  if (!el) return;
  const active = d.plates.filter(p => p.status === 'active');
  const bySize = new Map();
  for (const pl of active) { const k = pl.size_name || '—'; if (!bySize.has(k)) bySize.set(k, []); bySize.get(k).push(pl); }
  const act = a => a === 'made' ? 'Made' : a === 'reused' ? 'Reused' : 'Removed';
  const chip = (t, title) => `<span title="${esc(title || '')}" style="display:inline-block;padding:4px 10px;margin:2px;border-radius:999px;background:#e0e7ff;color:#1e3a8a;font-weight:800;font-size:12.5px;">${esc(t)}</span>`;
  // No plates recorded by CTP yet: the set from its colours (owner, 2026-11-24) - it was printed, so it has them.
  const c = productColorsOf(g.key, g.jobs);
  // Each plate: its slot (C, M, Y, K, Spot 1, Leaflet) and under it the colour it prints - change it when a plate
  // prints another colour (owner, 2026-11-24).
  const slots = productPlateSlots(g.key, g.jobs);
  const canName = (typeof mode !== 'undefined' && mode === 'station' && !!stationOperator) || isSuperAdmin() || hasPerm('products_btn_new', 'yes') || hasPerm('products_btn_specials', 'yes');
  // CTP sets the product's plates here (owner, 2026-11-24): No. of Colors / Plates and Inside Leaflet - the cards
  // follow as it is typed; a new job of this product starts with them and CTP checks them when processing it.
  const setupHtml = canName ? `<div style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;background:var(--bg2);border-radius:8px;">
      <div><div class="dash-flbl">No. of Colors / Plates</div><input type="text" id="pp-count" class="filter" value="${esc(c.colors)}" placeholder="e.g. 4 or 4+1" style="width:130px;" oninput="ppRedraw()"></div>
      <label style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;padding-bottom:7px;cursor:pointer;"><input type="checkbox" id="pp-leaflet" ${c.leaflet ? 'checked' : ''} onchange="ppRedraw()" style="width:18px;height:18px;"> Inside Leaflet</label>
      <div><div class="dash-flbl">Plate size</div><input type="text" id="pp-size" class="filter" list="pp-size-dl" autocomplete="off" value="${esc(productPlateSizeOf(g.key))}" placeholder="pick or type" style="width:170px;"><datalist id="pp-size-dl"></datalist></div>
    </div>` : '';
  // Plate size suggestions: the Store's plate sizes (owner, 2026-12-03).
  if (canName) api('GET', '/api/plates/sizes').then(list => { const dl = document.getElementById('pp-size-dl'); if (dl && Array.isArray(list)) dl.innerHTML = [...new Set(list.map(s => s.name).filter(Boolean))].map(n => `<option value="${esc(n)}">`).join(''); }).catch(() => {});
  const sizeLine = !canName && productPlateSizeOf(g.key) ? `<div style="font-size:12.5px;margin-bottom:8px;"><b>Plate size:</b> ${esc(productPlateSizeOf(g.key))}</div>` : '';
  const slotHtml = setupHtml + sizeLine + `<div id="pp-slots">${ppSlotsHtml(slots, canName, c)}</div>`
    + (canName ? `<div style="display:flex;margin-top:8px;"><button class="btn btn-sm btn-primary" style="margin-left:auto;" onclick="saveProductPlateNames(${i})">Save</button></div>` : '');
  const setHtml = (bySize.size
    ? `<div style="font-size:12px;color:var(--text2);margin-bottom:4px;">Made at the CTP Station:</div>` + [...bySize.entries()].map(([sz, list]) => `<div style="margin-bottom:6px;"><span style="font-size:12px;color:var(--text2);font-weight:700;">${esc(sz)}:</span> ${list.map(pl => chip(pl.color_name, `Made ${fmtDMY(pl.made_at)}${pl.made_job_id ? ' on E-' + pl.made_job_id : ''} by ${pl.made_by || ''}`)).join('')}</div>`).join('') + '<div style="height:8px;"></div>'
    : '') + slotHtml;
  const th = l => `<th style="text-align:left;padding:6px 8px;">${l}</th>`;
  const td = v => `<td style="padding:5px 8px;">${v}</td>`;
  const dash = '<span style="color:var(--text3)">&mdash;</span>';
  const usage = Array.isArray(d.usage) ? d.usage : [];
  el.innerHTML = `<div style="font-weight:800;margin-bottom:6px;">Plates</div>${setHtml}
    <div style="font-weight:800;margin:12px 0 6px;">Plate usage <span style="font-weight:400;font-size:12px;color:var(--text2);">(Plate Store - Use)</span></div>
    <div class="report-scroll-wrap" style="min-height:0;"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;">
      <thead><tr>${th('Date')}${th('Job')}${th('Plates')}${th('Qty')}${th('Reason')}${th('Damaged by / reason')}${th('Plate size')}</tr></thead>
      <tbody>${usage.map(t => `<tr>${td(esc(fmtDMYT12(t.created_at)))}${td(t.job_id ? 'E-' + t.job_id : esc(t.job_no || '') || dash)}${td(esc(t.plate_names || '') || dash)}${td(String(Math.abs(t.change)))}${td(esc(PLATE_TX_TXT[t.reason] || t.reason))}${td(esc(t.damaged_by || '') || dash)}${td(esc([t.size_name, t.size_brand].filter(Boolean).join(' · ')))}</tr>`).join('') || '<tr><td colspan="7" style="padding:12px;text-align:center;color:var(--text3);">No plates used for it yet.</td></tr>'}</tbody>
    </table></div>
    ${d.events.length ? `<div style="font-weight:800;margin:12px 0 6px;">CTP Station</div>
    <div class="report-scroll-wrap" style="min-height:0;"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:12.5px;">
      <thead><tr>${th('When')}${th('Job')}${th('Plate')}${th('Size')}${th('What')}${th('Reason')}${th('By')}</tr></thead>
      <tbody>${d.events.map(e => `<tr>${td(esc(fmtDMYT12(e.created_at)))}${td(e.job_id ? 'E-' + e.job_id : dash)}${td('<b>' + esc(e.color_name || '') + '</b>')}${td(esc(e.size_name || ''))}${td(act(e.action))}${td(esc(PLATE_REASON_TXT[e.reason] || e.reason || '') || dash)}${td(esc(withPersonCode(e.by_name || '')))}</tr>`).join('')}</tbody>
    </table></div>` : ''}`;
}
// The plate cards: the letter (C, M, Y, K, Spot 1 ..., Leaflet) and under it the colour it prints.
function ppSlotsHtml(slots, canName, c) {
  if (!slots.length) return `<div style="color:var(--text3);">${canName ? 'Type its No. of Colors / Plates above - its plates show here.' : 'No. of Colors / Plates is not set yet.'}</div>`;
  return `<div class="pset-plates">${slots.map(x => plateChipHtml(x.slot, x.name, { can: canName, wrap: 'pp-card', l: 'pp-slot', n: 'pp-name' })).join('')}</div>`;
}
// No. of Colors / Plates or Inside Leaflet typed: the cards again, the names typed so far kept.
function ppRedraw() {
  const box = document.getElementById('pp-slots'); if (!box) return;
  const count = String((document.getElementById('pp-count') || {}).value || '').trim();
  const leaflet = !!(document.getElementById('pp-leaflet') || {}).checked;
  const typed = {}, order = [];
  for (const card of document.querySelectorAll('.pp-card')) {
    const s = card.querySelector('.pp-slot');
    const slot = s ? (s.tagName === 'SELECT' ? s.value : s.dataset.slot) : '';
    if (!slot) continue;
    typed[slot] = String((card.querySelector('.pp-name') || {}).value || '');
    order.push(slot);
  }
  typed.__slots = order.filter(x => !/^Leaflet/.test(x));   // kept while the number of plates stays the same
  box.innerHTML = ppSlotsHtml(plateSlotsOf(count, leaflet, typed), true, { colors: count, leaflet });
}
async function saveProductPlateNames(i) {
  const g = __productGroupsCache[i]; if (!g) return;
  const colors = {}, slots = [];
  for (const card of document.querySelectorAll('.pp-card')) {
    const s = card.querySelector('.pp-slot');
    const slot = s ? (s.tagName === 'SELECT' ? s.value : s.dataset.slot) : '';
    if (!slot) continue;
    if (slots.includes(slot)) { notify(`Two plates are ${slot} - pick another letter for one of them`); return; }
    slots.push(slot);
    colors[slot] = String((card.querySelector('.pp-name') || {}).value || '').trim();
  }
  colors.__slots = slots.filter(x => !/^Leaflet/.test(x));
  // The product's plates themselves (owner, 2026-11-24): No. of Colors / Plates and Inside Leaflet.
  const countEl = document.getElementById('pp-count'), leafEl = document.getElementById('pp-leaflet');
  if (leafEl) colors.__leaflet = !!leafEl.checked;
  // Plate size (owner, 2026-12-03) - sent every time: this save replaces the product's plate settings.
  const sizeEl = document.getElementById('pp-size');
  const sizeNow = sizeEl ? String(sizeEl.value || '').trim() : productPlateSizeOf(g.key);
  if (sizeNow) colors.__size = sizeNow;
  const count = countEl ? String(countEl.value || '').trim() : undefined;
  showSaving(true);
  try {
    if (typeof mode !== 'undefined' && mode === 'station' && stationOperator) await api('POST', `/api/station/products/${encodeURIComponent(g.key)}/plate-colors`, { name: g.name, colors, count, pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '' });
    else await api('PUT', `/api/products/${encodeURIComponent(g.key)}/plate-colors`, { name: g.name, colors, count });
    await loadProductsMaster();
    _productPlatesCache.delete(g.key);
    notify('Plates saved - a new job of this product starts with them');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
