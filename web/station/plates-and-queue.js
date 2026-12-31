// ── Plates at the CTP Station (owner, 2026-11-23) ─────────────────────
// Plates screen: pick a job at CTP -> its product's plates of the job's machine size: make them (one per colour,
// named), or use the old ones on a repeat job, or make a new set (artwork changed ...). Each new plate takes one
// blank plate of its size out of the Plate Store. Damaged Plate screen (its own): pick a plate in use -> remove it
// and make the new one. Everything lands in the Plate Register.
let stationPlatesJob = null, stationPlateRows = [], stationPlatesQ = '', stationPlatesSize = null, stationPlatesNewSet = false;
let stationPlatesActive = null, stationDamagedPick = null, stationDamagedQ = '';
const PLATE_CMYK = ['Cyan', 'Magenta', 'Yellow', 'Black'];
const PLATE_REASON_LABELS = { first: 'First set', forwarded: 'Job forwarded by CTP', 'before-app': 'Made before the app', destroyed: 'Set destroyed', remade: 'Made again', damaged: 'Damaged', scratched: 'Scratched', worn: 'Worn out', artwork: 'Artwork changed', lost: 'Lost', size: 'New machine size', other: 'Other' };
// The CTP station's sub-tabs at the top (owner, 2026-11-24): Jobs (the queue) · Plates · Damaged Plate.
// Each tab in its own colour, and a highlight that slides from the last tab to the new one - like the top bar
// (owner, 2026-11-24). Jobs · In Process · Use (the Plate Store) · Register · Inventory (the products).
const CTP_TABS = [
  // No icons on the tabs; Use is red like its button; Inventory is Products (owner, 2026-11-24).
  ['jobs', 'Jobs', 'stationPlatesBackToQueue()', '#7a1f1f'],
  ['process', 'In Process', 'stationOpenPlatesProcess()', '#0e7490'],
  // owner, 2026-12-22: Use -> Plates, Register -> Usage (only the plates used), Products -> Plates Inventory (each
  // product's plates in hand).
  ['store', 'Plates', "stationOpenPlateStore('store')", '#DC2626'],
  ['register', 'Usage', "stationOpenPlateStore('register')", '#b45309'],
  ['inventory', 'Plates Inventory', 'stationOpenPlatesInventory()', '#7c3aed'],
];
let _ctpTabInd = null;   // where the highlight was, so it slides from there
function stationCtpTabsHtml(active) {
  const on = CTP_TABS.find(t => t[0] === active) || CTP_TABS[0];
  return `<div class="ctp-tabs" data-active="${on[0]}">
      <span class="ctp-tab-ind" id="ctp-tab-ind" style="background:${on[3]};"></span>
      ${CTP_TABS.map(([id, label, click, color]) => `<button type="button" class="ctp-tab${id === on[0] ? ' is-on' : ''}" data-tab="${id}" onclick="${click}" style="--tab-c:${color};">${label}</button>`).join('')}
    </div>`;
}
// After a render: put the highlight where it was, then slide it to the open tab.
function stationCtpTabsSync() {
  const ind = document.getElementById('ctp-tab-ind');
  const box = ind && ind.parentElement;
  const btn = box && box.querySelector('.ctp-tab.is-on');
  if (!btn) return;
  const to = { left: btn.offsetLeft, width: btn.offsetWidth, top: btn.offsetTop, height: btn.offsetHeight };
  const put = r => { ind.style.left = r.left + 'px'; ind.style.width = r.width + 'px'; ind.style.top = r.top + 'px'; ind.style.height = r.height + 'px'; };
  // Start where the highlight was (a new render draws it fresh) - the first time, just put it on the open tab.
  ind.style.transition = 'none';
  put(_ctpTabInd || to);
  if (_ctpTabInd && _ctpTabInd.color) ind.style.background = _ctpTabInd.color;
  void ind.offsetWidth;
  ind.style.transition = '';
  put(to);
  box.classList.add('synced');
  ind.style.background = getComputedStyle(btn).getPropertyValue('--tab-c').trim() || ind.style.background;
  _ctpTabInd = { ...to, color: ind.style.background };
}
// Plate Store tab at the CTP Station: the app's Plate Store and Register - Add Plate, Edit, Stock In, Use, History,
// the Register with its filters - saved with the CTP's PIN.
function stationOpenPlateStore(tab) {
  plateStoreTab = tab || plateStoreTab || 'store';
  if (!plateRegFrom) { const t = localDateISO(); plateRegFrom = t.slice(0, 8) + '01'; plateRegTo = t; }
  stationView = 'plate-store';
  stationRender();
}
function stationPlateStoreHtml() {
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  const sub = (id, label) => `<button class="btn ${plateStoreTab === id ? 'btn-primary' : ''}" onclick="stationOpenPlateStore('${id}')">${label}</button>`;
  return `<div class="station-head">
      <div><div class="station-who">${who}${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}${stationOperator.machine ? ` <span class="station-mach">${esc(stationOperator.machine)}</span>` : ''}</div><div class="station-where">${esc(STAGES[0] || 'CTP')}</div></div>
      <button class="btn station-logout" onclick="stationLogout()">Sign out</button>
    </div>
    ${stationCtpTabsHtml(plateStoreTab === 'register' ? 'register' : 'store')}
    <div style="padding:10px 16px 30px;">
      <div id="plate-store-body" style="background:#fff;border:1px solid var(--border);border-radius:10px;padding:12px;">Loading…</div>
    </div>`;
}
function stationPlateStoreFill() {
  if (stationView !== 'plate-store') return;
  if (plateStoreTab === 'register') { if (plateRegRows) renderPlateRegister(); else loadPlateRegister(); }
  else renderPlateStore();
}
function stationPlatesHead(title, back) {
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  const active = stationView === 'plates-process' ? 'process' : stationView === 'plates-inventory' ? 'inventory' : stationView === 'plate-store' ? (plateStoreTab === 'register' ? 'register' : 'store') : 'plates';
  return `<div class="station-head">
      <div><div class="station-who">${who}${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}${stationOperator.machine ? ` <span class="station-mach">${esc(stationOperator.machine)}</span>` : ''}</div><div class="station-where">${esc(STAGES[0] || 'CTP')}</div></div>
      <button class="btn station-logout" onclick="stationLogout()">Sign out</button>
    </div>
    ${stationCtpTabsHtml(active)}
    ${back ? `<div style="padding:10px 16px 0;display:flex;align-items:center;gap:10px;"><button class="btn" onclick="${back}">Back</button><span style="font-weight:800;font-size:15px;">${title}</span></div>` : ''}`;
}
function stationOpenPlates() { stationView = 'plates'; stationPlatesJob = null; stationPlatesQ = ''; stationRender(); }
function stationPlatesBackToQueue() { stationView = 'queue'; stationRender(); }
function stationPlatesQueue() {
  return (jobs || []).filter(j => !isDone(j) && !isBlocked(j) && !isNewJob(j) && (j.stage_index || 0) === 0).reverse();
}
// "4" -> 4 plates, "4+1" -> 5.
function plateCountOf(colors) {
  const nums = String(colors || '').match(/\d+/g);
  return nums ? Math.min(16, nums.reduce((a, n) => a + (parseInt(n, 10) || 0), 0)) : 0;
}
async function stationPlatesPickJob(id) {
  try {
    const d = await api('GET', `/api/station/plates/job/${id}`);
    stationPlatesJob = d;
    stationPlatesSize = d.size_id || (d.sizes[0] && d.sizes[0].id) || null;
    stationPlatesNewSet = false;
    stationPlatesResetRows();
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
}
function stationPlatesResetRows() {
  const d = stationPlatesJob;
  const names = defaultPlateNames(d && d.colors, !!(d && d.leaflet));
  stationPlateRows = names.length ? names : PLATE_CMYK.slice();
}
function stationPlatesSetSize(v) { stationPlatesSize = parseInt(v, 10) || null; stationPlatesNewSet = false; stationRender(); }
function stationPlateRowSet(k, v) { stationPlateRows[k] = v; }
function stationPlateRowDel(k) { stationPlateRows.splice(k, 1); stationRender(); }
function stationPlateRowAdd(name) {
  const k = stationPlateRows.findIndex(x => !String(x || '').trim());
  if (name && k >= 0) stationPlateRows[k] = name; else stationPlateRows.push(name || '');
  stationRender();
}
function stationPlatesHtml() {
  const d = stationPlatesJob;
  if (!d) {
    const q = String(stationPlatesQ || '').trim();
    let list = stationPlatesQueue();
    if (q) list = (jobs || []).filter(j => stationJobMatches(j, q));
    const rows = list.length ? list.map(j => `<button class="station-job" onclick="stationPlatesPickJob(${j.id})">
        <div class="station-job-number"><div class="sj-id">#${j.id}</div></div>
        <div class="sj-main"><div class="sj-name">${esc(j.name)}</div><div class="sj-sub">${esc(j.client || '')}${j.machine ? ' · ' + esc(j.machine) : ''}</div></div>
        <div class="sj-go">›</div></button>`).join('') : `<div class="empty">${q ? 'No job matches.' : 'No job at CTP right now - search a job number.'}</div>`;
    return stationPlatesHead('', null)
      + stationSearchBarHtml('station-plates-search', stationPlatesQ, '\u{1F50D} Job no., name or item code\u2026', 'stationPlatesQ = this.value; stationRender(); refocusIfLost(\'station-plates-search\')', "stationPlatesQ = ''; stationRender()")
      + `<div class="station-queue">${rows}</div>`;
  }
  const sizeOpts = (d.sizes || []).map(z => `<option value="${z.id}" ${z.id === stationPlatesSize ? 'selected' : ''}>${esc(z.name)}${(z.machines || []).length ? ' (' + esc(z.machines.join(', ')) + ')' : ''}</option>`).join('');
  const inUse = (d.plates || []).filter(x => x.size_id === stationPlatesSize);
  const otherSizes = (d.plates || []).filter(x => x.size_id !== stationPlatesSize);
  const chip = (t, bg) => `<span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${bg || '#e0e7ff'};color:#1e3a8a;font-weight:800;font-size:14px;margin:3px;">${esc(t)}</span>`;
  const doneHtml = (d.done || []).length ? `<div style="margin:10px 0;padding:10px 12px;background:#f0fdf4;border:1px solid #86efac;border-radius:10px;font-size:14px;">
      <b style="color:#166534;">Done for this job:</b> ${d.done.map(e => `${e.action === 'made' ? 'Made' : e.action === 'reused' ? 'Used old' : 'Removed'} ${esc(e.color_name || '')}${e.size_name ? ' (' + esc(e.size_name) + ')' : ''}`).join(' &middot; ')}</div>` : '';
  const form = (reasonPick) => `
    <div style="margin-top:12px;padding:12px;border:2px solid #1e3a8a;border-radius:12px;background:#fff;">
      <div style="font-size:15px;font-weight:800;margin-bottom:6px;">${reasonPick ? 'New set of plates' : 'Make the plates'} &middot; one per colour</div>
      ${reasonPick ? `<div style="margin-bottom:8px;"><label style="font-weight:700;">Why a new set? </label><select id="st-plate-reason" style="font-size:15px;padding:6px 8px;">${['artwork', 'worn', 'damaged', 'size', 'other'].map(r => `<option value="${r}">${PLATE_REASON_LABELS[r]}</option>`).join('')}</select> <span style="font-size:12.5px;color:var(--text2);">the old ${inUse.length} are removed</span></div>` : ''}
      ${stationPlateRows.map((v, k) => `<div style="display:flex;gap:8px;align-items:center;margin:6px 0;">
        <span style="width:26px;font-weight:800;color:#1e3a8a;">${k + 1}.</span>
        <input type="text" value="${esc(v)}" placeholder="colour name (e.g. Pantone 485, Gold, Varnish)" oninput="stationPlateRowSet(${k}, this.value)" style="flex:1;font-size:16px;padding:9px 10px;border:1px solid var(--border);border-radius:8px;">
        <button class="btn" onclick="stationPlateRowDel(${k})" style="padding:8px 12px;">&times;</button></div>`).join('')}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
        ${PLATE_CMYK.map(c => `<button class="btn" onclick="stationPlateRowAdd('${c}')" style="padding:7px 12px;">${c}</button>`).join('')}
        <button class="btn" onclick="stationPlateRowAdd('')" style="padding:7px 12px;">+ Another colour</button>
      </div>
      <button class="btn bf-main" onclick="stationPlatesMake(${reasonPick ? 'true' : 'false'})" style="margin-top:12px;width:100%;padding:13px;font-size:17px;font-weight:800;">Save plates</button>
    </div>`;
  let body;
  if (!(d.sizes || []).length) body = '<div class="empty">No plate sizes in the Plate Store yet - the store keeper / admin adds them (Inventory &rarr; Plate Store).</div>';
  else if (inUse.length && !stationPlatesNewSet) body = `
    <div style="margin-top:10px;font-size:15px;font-weight:800;">This product's plates (${inUse.length}):</div>
    <div style="margin:4px 0 10px;">${inUse.map(x => chip(x.color_name)).join('')}</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      <button class="btn bf-stockin" onclick="stationPlatesReuse()" style="flex:1 1 220px;padding:14px;font-size:17px;font-weight:800;">Use these plates</button>
      <button class="btn" onclick="stationPlatesNewSet = true; stationPlatesResetRows(); stationRender();" style="flex:1 1 220px;padding:14px;font-size:16px;font-weight:700;">Make a new set</button>
    </div>
    <div style="font-size:12.5px;color:var(--text2);margin-top:6px;">One plate damaged? Use the <b>Damaged Plate</b> screen.</div>`;
  else body = (otherSizes.length && !inUse.length ? `<div style="margin-top:10px;padding:8px 12px;background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;font-size:13.5px;">This product has plates in another size (${[...new Set(otherSizes.map(x => x.size_name))].map(esc).join(', ')}) - this job needs this size, so make them.</div>` : '')
    + form(!!(inUse.length && stationPlatesNewSet));
  return stationPlatesHead('Pick another job', 'stationPlatesJob = null; stationRender();') + `
    <div style="padding:12px 16px;">
      <div style="font-size:18px;font-weight:800;">#${d.job.id} &middot; ${esc(d.job.name || '')}</div>
      <div style="font-size:13.5px;color:var(--text2);">${esc(d.job.client || '')}${d.job.machine ? ' &middot; machine ' + esc(d.job.machine) : ''}${d.colors ? ' &middot; colours ' + esc(d.colors) : ''}</div>
      ${doneHtml}
      ${(d.sizes || []).length ? `<div style="margin-top:10px;"><label style="font-weight:800;font-size:15px;">Plate size </label><select onchange="stationPlatesSetSize(this.value)" style="font-size:16px;padding:8px 10px;border-radius:8px;">${sizeOpts}</select>${d.size_id && d.size_id !== stationPlatesSize ? ' <span style="color:#b45309;font-weight:700;">(not this job\'s machine size)</span>' : ''}</div>` : ''}
      ${body}
    </div>`;
}
async function stationPlatesMake(newSet) {
  const d = stationPlatesJob;
  const names = stationPlateRows.map(x => String(x || '').trim()).filter(Boolean);
  if (!names.length) { notify('Name each plate'); return; }
  const reasonEl = document.getElementById('st-plate-reason');
  const otherSize = (d.plates || []).some(x => x.size_id !== stationPlatesSize);
  const reason = newSet ? (reasonEl ? reasonEl.value : 'artwork') : (otherSize ? 'size' : 'first');
  showSaving(true);
  try {
    const r = await api('POST', '/api/station/plates/make', { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '', job_id: d.job.id, size_id: stationPlatesSize, names, reason, replace_all: !!newSet });
    notify(`${r.made} plates saved${r.scrapped ? ' · old ' + r.scrapped + ' removed' : ''}${r.balance != null && r.balance < 0 ? ' · Plate Store shows minus - stock in missing' : ''}`);
    await stationPlatesPickJob(d.job.id);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function stationPlatesReuse() {
  const d = stationPlatesJob;
  showSaving(true);
  try {
    const r = await api('POST', '/api/station/plates/reuse', { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '', job_id: d.job.id, size_id: stationPlatesSize });
    notify(`Old plates used (${r.reused})`);
    await stationPlatesPickJob(d.job.id);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Damaged Plate screen
async function stationOpenDamagedPlates() {
  stationView = 'plates-damaged'; stationPlatesActive = null; stationDamagedPick = null; stationDamagedQ = '';
  stationRender();
  try { stationPlatesActive = await api('GET', '/api/station/plates/active'); } catch (e) { stationPlatesActive = []; notify('Error: ' + e.message); }
  if (stationView === 'plates-damaged') stationRender();
}
function stationDamagedPlatesHtml() {
  const head = stationPlatesHead('Pick another plate', stationDamagedPick ? 'stationDamagedPick = null; stationRender();' : null);
  if (stationPlatesActive == null) return head + '<div class="empty">Loading…</div>';
  if (stationDamagedPick) {
    const pl = stationPlatesActive.find(x => x.id === stationDamagedPick);
    if (!pl) { stationDamagedPick = null; return head; }
    return head + `<div style="padding:14px 16px;">
      <div style="font-size:18px;font-weight:800;">${esc(pl.color_name)} plate</div>
      <div style="font-size:14px;color:var(--text2);margin-bottom:12px;">${esc(pl.product_name || '')} &middot; ${esc(pl.size_name || '')}</div>
      <div style="margin:8px 0;"><label style="font-weight:800;">What happened? </label><select id="st-dmg-reason" style="font-size:16px;padding:8px;">${['damaged', 'scratched', 'worn', 'lost', 'artwork', 'other'].map(r => `<option value="${r}">${PLATE_REASON_LABELS[r]}</option>`).join('')}</select></div>
      <div style="margin:8px 0;"><label style="font-weight:800;">Job No. </label><input id="st-dmg-job" type="text" inputmode="numeric" placeholder="on which job (optional)" style="font-size:16px;padding:8px;width:220px;"></div>
      <label style="display:flex;gap:8px;align-items:center;font-size:15px;margin:10px 0;"><input type="checkbox" id="st-dmg-remake" checked style="width:20px;height:20px;"> Make the new ${esc(pl.color_name)} plate now (1 blank ${esc(pl.size_name || '')} plate out of the store)</label>
      <button class="btn bf-delete" onclick="stationDamagedSave()" style="width:100%;padding:14px;font-size:17px;font-weight:800;">Remove this plate</button>
    </div>`;
  }
  const q = String(stationDamagedQ || '').trim().toLowerCase();
  const byProduct = new Map();
  for (const x of stationPlatesActive) {
    if (q && !String(x.product_name || '').toLowerCase().includes(q)) continue;
    const k = x.product_key;
    if (!byProduct.has(k)) byProduct.set(k, { name: x.product_name, plates: [] });
    byProduct.get(k).plates.push(x);
  }
  const list = [...byProduct.values()].map(g => `<div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;margin:8px 0;background:#fff;">
      <div style="font-weight:800;font-size:15px;margin-bottom:4px;">${esc(g.name || '')}</div>
      <div>${g.plates.map(x => `<button class="btn" onclick="stationDamagedPick = ${x.id}; stationRender();" style="margin:3px;padding:8px 12px;font-weight:700;">${esc(x.color_name)} <span style="font-size:11px;color:var(--text2);">${esc(x.size_name || '')}</span></button>`).join('')}</div></div>`).join('');
  return head + stationSearchBarHtml('station-dmg-search', stationDamagedQ, '\u{1F50D} Product name\u2026', 'stationDamagedQ = this.value; stationRender(); refocusIfLost(\'station-dmg-search\')', "stationDamagedQ = ''; stationRender()")
    + `<div style="padding:0 16px 16px;">${list || '<div class="empty">No plates in use yet - they show here once made on the Plates screen.</div>'}</div>`;
}
async function stationDamagedSave() {
  const pl = (stationPlatesActive || []).find(x => x.id === stationDamagedPick);
  if (!pl) return;
  const reason = (document.getElementById('st-dmg-reason') || {}).value || 'damaged';
  const job = String((document.getElementById('st-dmg-job') || {}).value || '').trim();
  const remake = !!(document.getElementById('st-dmg-remake') || {}).checked;
  showSaving(true);
  try {
    await api('POST', '/api/station/plates/replace', { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '', plate_id: pl.id, reason, job_id: job || null, remake });
    notify(remake ? `${pl.color_name} plate replaced` : `${pl.color_name} plate removed`);
    await stationOpenDamagedPlates();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Station search, both the operator's queue and the manager's Search tab -
// the same rules as the Jobs tab search (owner, 2026-10-09): job name,
// company, job number ("350", "E-350", "e350") and item code (spaces
// ignored).
function stationJobMatches(j, query) {
  const t = String(query || '').trim().toLowerCase();
  if (!t) return false;
  const id = String(j.id);
  const idNeedle = t.replace(/^e[-\s]?/, '');
  if (id === idNeedle || (/^\d+$/.test(idNeedle) && id.includes(idNeedle))) return true;
  return searchMatch(`${j.name || ''} ${j.client || ''}`, t) || searchMatch(j.jobcode, t);
}
function stationQueueSearchInput(v) {
  stationQueueSearch = String(v || '');
  stationRender();
  stationQueueFocusSearch();
}
function stationQueueClearSearch() { stationQueueSearch = ''; stationRender(); }
// The Station's search bar (operator queue and Manager · All Stages): one
// box with a × to clear it.
function stationSearchBarHtml(id, value, placeholder, onInput, onClear) {
  return `
    <div class="station-search-bar">
      <input type="text" id="${id}" inputmode="search" autocomplete="off" value="${esc(value || '')}" placeholder="${esc(placeholder)}" oninput="${onInput}">
      ${String(value || '').trim() ? `<button type="button" class="station-search-clear" onclick="${onClear}" title="Clear the search">&times;</button>` : ''}
    </div>`;
}
// stationRender() replaces the whole screen, so the box has to be re-focused
// after every keystroke or the keypad closes on the first digit.
function stationQueueFocusSearch() { refocusIfLost('station-queue-search-input'); }   // the box now stays while typing (2026-12-03)

// Manager station screen — not scoped to a stage. Tabs across every
// production stage (shows every job currently sitting there, no
// finish/peek filtering — that's a machine-qualification concept that
// doesn't apply to a manager) plus a Search tab that looks across every
// job by number, name, or client.
let stationManagerTab = 0; // a STAGES index, or 'search'
let stationManagerSearch = '';
function stationManagerSetTab(t) {
  stationManagerTab = t;
  if (t === 'requests') stationLoadPapercut();
  stationManagerSearch = '';   // a stage button shows that stage's list
  stationRender();
}
function stationManagerClearSearch() { stationManagerSearch = ''; stationRender(); }
function stationManagerSearchInput(v) {
  stationManagerSearch = v;
  stationRender();
  refocusIfLost('station-mgr-search-input');
}
// Same stage-pill pipeline the Jobs tab shows on every job row (compact
// view, public/index.html ~4997), simplified: no partial-delivery/partial-
// ready/regressed nuance, no virtual Pending Stock pill — just plain
// done/active/pending state per stage, since that's the part the manager
// actually needs to read and act on at a glance. Delivered is rendered
// view-only (never clickable) — same rule the Station skip-to-stage picker
// already enforces elsewhere; it only flips via the real delivery flow.
function stationManagerPipelineHtml(j) {
  if (isNewJob(j) || j.issuance_status === 'ctp') return '';
  const si = j.stage_index || 0;
  return STAGES.map((s, i) => {
    const isLast = i === STAGES.length - 1;
    const cls = jobStagePillCls(j, i);   // painted as on the Jobs tab (owner, 2026-11-25)
    const pill = isLast
      ? `<span class="stage-pill ${cls}" style="cursor:default;">${SHORT[i]}</span>`
      : `<span class="stage-pill ${cls}" title="Move to ${esc(s)}" onclick="stationManagerMoveToStage(${j.id},${i})" style="cursor:pointer">${SHORT[i]}</span>`;
    return `${i>0?'<span class="arrow">›</span>':''}${pill}`;
  }).join('');
}
// The Dispatch Incharge's tile (owner, 2026-11-25): what the PM sees on the Jobs tab - DELIVERED / READY / IN PROCESS,
// PO Qty, PO No., Ready to Deliver Qty and the shipments so far - so he knows why a job is still at Ready. No prices.
function stationDiDetailsHtml(j) {
  const num = v => parseFloat(String(v || '').replace(/[^0-9.\-]/g, '')) || 0;
  const booked = num(j.qty);
  const shipped = totalDeliveredCartons(j) || num(j.delqty);
  const chip = (txt, bg) => `<span class="badge" style="background:${bg};color:#fff;font-weight:800;letter-spacing:0.04em;white-space:nowrap;">${txt}</span>`;
  let badges = '';
  const canWaste = (isSuperAdmin() || hasPerm('station_btn_waste_ready')) && stationIsDispatch();   // the Dispatch's (2026-12-23)
  if (shipped > 0) badges = (isPartialDelivery(j) ? partialDeliveredSignHtml(j) + ' ' : '') + partialSegmentsHtml(j, booked || num(j.cartonqty), shipped, canWaste ? { waste: `stationWasteReady(${j.id})` } : null);
  else if ((j.stage_index || 0) >= STAGES.length - 2) { const r = readyCartonsTotal(j); badges = chip(`READY TO DELIVER${r ? ' - ' + r.toLocaleString() : ''}`, '#16a34a'); }
  else if (isPartialReady(j)) badges = chip(`READY - ${earlyReadyTotal(j).toLocaleString()}`, '#16a34a');
  const p = j.particulars || {};
  const rc = String((p.delivered_cartons_qty || {}).quantity || '').trim() || (readyCartonsTotal(j) ? String(readyCartonsTotal(j)) : '');
  const rp = String((p.ready_packets_qty || {}).quantity || '').trim();
  const readyTxt = rp ? `${rc} | ${rp} Carton Shipper` : rc;
  const mil = (j.stock_group_name && typeof milTileShipmentFacts === 'function') ? milTileShipmentFacts(j) : null;
  const facts = [
    mil ? `<b>PO Qty:</b> ${mil.qtyLine} pcs` : (j.qty ? `<b>PO Qty:</b> ${esc(j.qty)} pcs` : ''),
    mil ? `<b>PO No.:</b> ${mil.poLine}` : (j.ref ? `<b>PO No.:</b> ${esc(j.ref)}` : ''),
    readyTxt ? `<b>Ready to Deliver Qty:</b> ${esc(readyTxt)}` : '',
  ].filter(Boolean);
  const list = Array.isArray(j.deliveries) ? j.deliveries : [];
  const ships = list.slice(-4).map(d => `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><b>${esc(d.date || '')}</b> &middot; ${esc(String(d.cartons || ''))} unit cartons${d.po_no ? ' &middot; PO ' + esc(d.po_no) : ''}${deliveryChallanText(d) ? ' &middot; Invoice ' + esc(deliveryChallanText(d)) : ''}</div>`).join('');
  // Wasted (owner, 2026-11-26): joined to READY - n LEFT (see partialSegmentsHtml's opts.waste).
  return (badges ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;">${badges}</div>` : '')
    + (facts.length ? `<div style="margin-top:5px;font-size:13px;display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--text);">${facts.map(f => `<span>${f}</span>`).join('')}</div>` : '')
    + (ships ? `<div style="margin-top:5px;padding:5px 8px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;font-size:12px;color:#14532d;">${list.length > 4 ? `<div style="color:var(--text2);">${list.length} shipments - the last 4:</div>` : ''}${ships}</div>` : '');
}
// Wasted (owner, 2026-11-26): how many of the Ready cartons left go to waste - all of them, or some (the rest stay in
// Ready). Wasting all: nothing more owed = Delivered, still short of the PO = stays Partial for the PM.
function stationWasteFacts(j) {
  const shipped = totalDeliveredCartons(j), left = Math.max(0, readyCartonsTotal(j) - shipped);
  const po = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  const band = (typeof jobTolBand === 'function' && !(j.stock_group_name || j.group_job_id) && !isShadeOnly(j)) ? jobTolBand(j) : null;
  const shortPo = po > 0 && shipped < po && !(band && shipped >= band.lo);
  return { shipped, left, po, shortPo };
}
function stationWasteReady(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || !stationOperator) return;
  const f = stationWasteFacts(j);
  if (!(f.left > 0)) { notify('This job has no Ready cartons left.'); return; }
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:480px;">
    <h2 style="color:#b91c1c;">Waste Ready &middot; #${j.id}</h2>
    <div style="color:var(--text2);margin-bottom:10px;">${esc(j.name || '')}</div>
    <div style="margin-bottom:10px;">Ready left: <b style="color:#166534;">${f.left.toLocaleString()}</b> cartons</div>
    <div class="dash-flbl">Qty to waste</div>
    <input type="number" id="waste-qty" class="filter" min="1" max="${f.left}" step="any" value="${f.left}" inputmode="numeric" oninput="stationWasteHint(${j.id})" style="width:160px;font-size:16px;font-weight:700;">
    <div id="waste-hint" style="margin-top:10px;font-size:13px;line-height:1.45;"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockout" style="font-weight:800;" onclick="stationWasteReadySave(${j.id})">Wasted</button></div>
  </div>`);
  stationWasteHint(id);
}
function stationWasteHint(id) {
  const j = jobs.find(x => x.id === id), el = document.getElementById('waste-hint');
  if (!j || !el) return;
  const f = stationWasteFacts(j);
  const q = parseFloat((document.getElementById('waste-qty') || {}).value) || 0;
  el.innerHTML = !(q > 0) ? '<span style="color:#b91c1c;">Type how many go to waste.</span>'
    : q > f.left + 1e-9 ? `<span style="color:#b91c1c;">Only ${f.left.toLocaleString()} are left in Ready.</span>`
    : q < f.left - 1e-9 ? `${q.toLocaleString()} go to waste; <b>${(f.left - q).toLocaleString()}</b> stay in Ready to ship.`
    : `All ${f.left.toLocaleString()} go to waste. ` + (f.shortPo ? `It is still ${(f.po - f.shipped).toLocaleString()} short of its PO, so it stays <b>Partial</b> - the PM finalizes it.` : 'Nothing more is owed on its PO, so the job goes to <b>Delivered</b>.');
}
async function stationWasteReadySave(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || !stationOperator) return;
  const f = stationWasteFacts(j);
  const q = parseFloat((document.getElementById('waste-qty') || {}).value) || 0;
  if (!(q > 0) || q > f.left + 1e-9) { stationWasteHint(id); return; }
  showSaving(true);
  try {
    const body = { pin: stationOperator.pin, qty: q };
    if (stationPerson && stationPerson.name) body.person_name = stationPerson.name;
    const updated = await api('POST', `/api/jobs/${id}/station-waste-ready`, body);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    closeModal();
    notify(updated && updated._complete ? `#${id}: ${q.toLocaleString()} wasted - Delivered`
      : (q < f.left ? `#${id}: ${q.toLocaleString()} wasted - ${(f.left - q).toLocaleString()} stay in Ready` : `#${id}: ${q.toLocaleString()} wasted - still Partial (short of the PO), the PM finalizes it`));
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Ready to Deliver station (owner, 2026-11-24): the job's stage pills; only Delivered can be tapped - it sends a job
// that is at Ready to Deliver on, the same as the station's own Done.
function stationReadyPipelineHtml(j) {
  const si = j.stage_index || 0, last = STAGES.length - 1;
  return STAGES.map((s, i) => {
    const cls = jobStagePillCls(j, i);   // painted as on the Jobs tab (owner, 2026-11-25)
    // Only once the PM has saved the delivery details (owner, 2026-11-25).
    const pmSaved = String(((j.delivery_draft && typeof j.delivery_draft === 'object') ? j.delivery_draft : {}).cartons ?? '').trim() !== '';
    const pill = i === last && si === last - 1 && pmSaved
      ? `<span class="stage-pill ${cls}" title="Send to Delivered" onclick="event.stopPropagation();stationSendDelivered(${j.id})" style="cursor:pointer;outline:2px dashed #16a34a;outline-offset:1px;">${SHORT[i]}</span>`
      : i === last && si === last - 1
        ? `<span class="stage-pill ${cls}" title="The PM has not saved the delivery details yet" style="cursor:not-allowed;opacity:.55;">${SHORT[i]}</span>`
        : `<span class="stage-pill ${cls}" style="cursor:default;">${SHORT[i]}</span>`;
    return `${i > 0 ? '<span class="arrow">›</span>' : ''}${pill}`;
  }).join('');
}
async function stationSendDelivered(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || !stationOperator) return;
  if (!await confirmDialog({ title: `Send #${id} to Delivered?`, message: `${j.name || ''}\nIt leaves Ready to Deliver.`, confirmText: 'Delivered' })) return;
  showSaving(true);
  try {
    const body = { pin: stationOperator.pin, particulars_patch: {}, advance: true };
    if (stationPerson && stationPerson.name) body.person_name = stationPerson.name;
    const updated = await api('POST', `/api/jobs/${id}/station-update`, body);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify(`#${id} sent to Delivered`);
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Record Delivery at the Dispatch station: the delivery fields the Production Manager sees (no invoicing), saved with the
// station's PIN. shade = the Shade Card Delivery box instead.
function stationOpenDeliver(id, shade) {
  const j = jobs.find(x => x.id === id);
  if (!j || !stationOperator) return;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:900px !important;">
    <h2>${shade ? '<span style="color:#be185d;">Shade Card Delivery</span>' : 'Record Delivery'} &middot; #${j.id} ${esc(j.name || '')}</h2>
    ${shade && hasTwoDeliveries(j) ? shadeDeliverySection(j, { stationDeliverMode: true }) : deliveriesSection(j, { stationDeliverMode: true })}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div></div>`);
  if (shade) prefillNextShadeCardDc();
}
async function recordDeliveryStation(jobId) {
  if (!stationOperator) return;
  const val = id => ((document.getElementById(id) || {}).value || '').trim();
  const cartons = val('deliv-cartons'), date = val('deliv-date');
  const cartonsN = parseFloat(cartons);
  if (!Number.isFinite(cartonsN) || cartonsN <= 0) { await alertDialog({ title: 'Enter delivery cartons', kind: 'warn' }); return; }
  if (!date) { await alertDialog({ title: 'Pick a delivery date', kind: 'warn' }); return; }
  // The server records the PM's saved details (read-only here); the date and the Invoice No. are his own.
  const body = { pin: stationOperator.pin, cartons, date, notes: val('deliv-notes'), po_no: val('deliv-po'), batch_no: val('deliv-batch'), cartons_packets: val('deliv-cartons-packets') };
  if (isShadeOnly(jobs.find(x => x.id === jobId))) body.kind = 'shade';
  if (stationPerson && stationPerson.name) body.person_name = stationPerson.name;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${jobId}/station-deliver`, body);
    jobs = jobs.map(x => x.id === jobId ? { ...x, ...updated } : x);
    closeModal();
    stationRender();
    notify('Delivery recorded' + deliveryPendingNote(jobs.find(x => x.id === jobId)));
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function stationManagerMoveToStage(id, target) {
  const j = jobs.find(x => x.id === id);
  if (!j || !stationOperator) return;
  if ((j.stage_index || 0) === target) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/manager-stage`, { pin: stationOperator.pin, stage_index: target });
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify(`Moved to ${STAGES[target]}`);
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Offcut re-issuance request pending on this job — job.paper_is_offcut is
// a server-computed field (see GET /api/jobs) rather than the usual
// isOffcutJob()/inventory lookup, because operator-role Station sessions
// never get the `inventory` array loaded client-side (403 there).
function stationManagerOffcutPending(j) { return !!j.paper_is_offcut && invPendingQueued(j); }
// Shade-card delivery eligibility — same rule the Jobs tab's yellow
// Record Delivery button uses (canRecordDelivery() dropped: the manager
// PIN is the authority here, verified server-side on manager-deliver).
function stationManagerCanDeliver(j) { return !!j.is_shade_card && (!isDone(j) || isShadePending(j)); }
function stationManagerJobRow(j) {
  const pipeline = stationManagerPipelineHtml(j);
  const issueBtn = stationManagerOffcutPending(j)
    ? `<button class="btn btn-sm bf-stockout" style="font-weight:700;" onclick="stationManagerIssueStock(${j.id})" title="Issue the pending Patti stock for this job">Issue Patti Stock</button>`
    : '';
  const deliverBtn = stationManagerCanDeliver(j)
    ? shadeDeliveryBtnHtml(j, `stationManagerOpenDeliver(${j.id})`)
    : '';
  const actionsRow = (issueBtn || deliverBtn)
    ? `<div style="flex-basis:100%;display:flex;gap:8px;flex-wrap:wrap;" onclick="event.stopPropagation()">${issueBtn}${deliverBtn}</div>`
    : '';
  return `
    <div class="station-job" style="cursor:default;flex-wrap:wrap;">
      <div class="station-job-number">
        <div class="sj-id">#${j.id}</div>
        ${(j.stock_group_name || j.group_job_id) ? '<span class="mil-sign">MIL</span>' : ''}
        ${j.is_shade_card ? '<span class="shade-card-sign">Shade Card</span>' : ''}
      </div>
      <div class="sj-main" style="cursor:pointer;" onclick="stationManagerOpenJobCard(${j.id})">
        <div class="sj-name">${esc(j.name)}${stationManagerOffcutPending(j) ? ' <span class="badge badge-more-stock">Stock Requested</span>' : ''}</div>
        <div class="sj-sub">${j.client?esc(j.client):''}${j.size?' · '+esc(j.size):''}</div>
      </div>
      <div class="sj-go" style="cursor:pointer;" onclick="stationManagerOpenJobCard(${j.id})">›</div>
      ${pipeline ? `<div class="pipeline" style="flex-basis:100%;flex-wrap:wrap;row-gap:6px;overflow:visible;" onclick="event.stopPropagation()">${pipeline}</div>` : ''}
      ${actionsRow}
    </div>`;
}
// One-tap offcut re-issuance from the Station manager queue — no split
// popup (offcut lines are single inventory rows in practice); issues the
// job's full pending need in one shot via the PIN-verified endpoint.
async function stationManagerIssueStock(id) {
  if (!stationOperator) return;
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  const ok = await confirmDialog({
    title: `Issue offcut stock for Job E-${id}?`,
    message: `"${j.name}" has a pending offcut re-issuance. This issues the full pending quantity from the offcut ledger.`,
    confirmText: 'Issue Stock',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/manager-issue-stock`, { pin: stationOperator.pin });
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify('Patti stock issued');
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Record Delivery from the Station queue — opens the same job card used
// everywhere else (jobForm, locked to Machine + Particulars + Deliveries
// via lockJobCardExceptMachineAndParticulars) and scrolls the Deliveries
// section into view, instead of a separate mini-form. That mini-form used
// to hardcode "Unit Cartons" + PO No. + Batch No., which is the wrong
// shape for a shade card (Copies, no PO/Batch) — the real job card's
// deliveries section already gets this right via deliveriesSection's
// isShadeCard handling, so there's no reason to keep a second, wrong copy
// of the form. Submission goes through recordDeliveryManager (PIN-verified
// manager-deliver endpoint), wired up by deliveriesSection's managerMode
// branch.
function stationManagerOpenDeliver(id) {
  stationManagerOpenJobCard(id);
  const grab = (tries = 0) => {
    const el = document.getElementById('shade-copies') || document.getElementById('deliv-cartons');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => { try { el.focus(); } catch(_) {} }, 250);
    } else if (tries < 20) {
      setTimeout(() => grab(tries + 1), 60);
    }
  };
  setTimeout(() => grab(), 120);
}
// Manager clicks a job (not a stage pill) — same job-card modal admin/PM
// gets from the Jobs tab, reused as-is (openEdit → jobForm) so it looks and
// behaves identically, just locked to view-only except Machine + Particulars.
function stationManagerOpenJobCard(id) {
  openEdit(id, { managerStationMode: true });
}
// Saves ONLY Machine + Particulars from the (mostly locked) job-card modal,
// PIN-verified — everything else on the form is locked client-side by
// lockJobCardExceptMachineAndParticulars() and ignored server-side by
// /api/jobs/:id/manager-update regardless of what this collects.
async function stationManagerSaveJobCard(id) {
  if (!stationOperator) return;
  const machEl = document.getElementById('f-machine');
  const body = { pin: stationOperator.pin, particulars: collectParticulars() };
  if (machEl) body.machine = machEl.value;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/manager-update`, body);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    notify('Saved');
    closeModal();
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
let _mgrReqLoading = false;
function stationManagerQueueHtml() {
  // Search bar under the stage buttons (owner, 2026-10-14 - it was a Search
  // tab): typing searches every job; a stage button shows that stage.
  if (stationManagerTab === 'search') stationManagerTab = 0;
  const q = String(stationManagerSearch || '').trim().toLowerCase();
  // Every offcut request, any stage and any paper (owner, 2026-10-31).
  if (stationPapercutRequests == null && !_mgrReqLoading) { _mgrReqLoading = true; stationLoadPapercut().finally(() => { _mgrReqLoading = false; }); }
  const reqTab = `<button class="btn btn-sm${!q && stationManagerTab==='requests'?' btn-primary':''}" style="font-weight:700;" onclick="stationManagerSetTab('requests')">Patti Requests${Array.isArray(stationPapercutRequests) ? ' (' + stationPapercutRequests.length + ')' : ''}</button>`;
  // QC runs a job from CTP to Ready to Deliver - no Delivered tab; a delivered job is not theirs (owner, 2026-11-24).
  if (stationManagerTab === STAGES.length - 1) stationManagerTab = 0;
  const tabs = reqTab + STAGES.slice(0, -1).map((s, i) => `<button class="btn btn-sm${!q && stationManagerTab===i?' btn-primary':''}" onclick="stationManagerSetTab(${i})">${esc(SHORT[i]||s)}</button>`).join('');
  const searchBar = stationSearchBarHtml('station-mgr-search-input', stationManagerSearch, '\u{1F50D} Search by job #, name, company or item code\u2026', 'stationManagerSearchInput(this.value)', 'stationManagerClearSearch()');
  let listHtml;
  if (q) {
    const results = jobs.filter(j => !isNewJob(j) && (j.stage_index || 0) < STAGES.length - 1 && stationJobMatches(j, q));
    listHtml = `<div class="station-queue">${results.length ? results.map(j => stationManagerJobRow(j)).join('') : `<div class="empty">No jobs match "${esc(stationManagerSearch)}" (delivered jobs are not shown here).</div>`}</div>`;
  } else if (stationManagerTab === 'requests') {
    listHtml = stationPapercutRequestsHtml();
  } else {
    const idx = stationManagerTab;
    const queue = jobs.filter(j => !isNewJob(j) && (j.stage_index || 0) === idx).reverse();
    listHtml = `<div class="station-queue">${queue.length ? queue.map(j => stationManagerJobRow(j)).join('') : `<div class="empty">Nothing at ${esc(STAGES[idx] || '')} right now.</div>`}</div>`;
  }
  return `
    <div class="station-head">
      <div><div class="station-who">${esc((stationPerson && stationPerson.name) || stationOperator.name)}${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}</div><div class="station-where">Manager &middot; All Stages</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;"><button class="btn" onclick="stationOpenQaOps()" style="font-weight:700;">Today's operators</button>${stationLcButton()}<button class="btn station-logout" onclick="stationLogout()">Sign out</button></div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;padding:10px 16px 0;">${tabs}</div>
    ${searchBar}
    ${listHtml}`;
}

function stationOpenJob(id) {
  // The Dispatch (owner, 2026-12-23): the Ready qty is written at the Ready to Deliver station - a job tapped here opens
  // its Record Delivery (a shade card only: its Shade Card Delivery).
  if (!stationWritesReady()) { const sj = jobs.find(x => x.id === id); stationOpenDeliver(id, !!(sj && isShadeOnly(sj))); return; }
  stationJobId = id;
  stationView = 'update';
  stationFinish = '';
  stationExtraOn = false;
  if (stationIsBoth()) stationOperator.stage_index = stationBothStageFor(jobs.find(x => x.id === id));
  // Printing + Inline Lacquer: the machine lacquers as it prints, so the tick starts on.
  if (stationLacquerMachine() && stationOperator.stage_index === 1) stationExtraOn = true;
  // Pasting / QC pick a carton type per Carton Shipper line - fresh list each job.
  if (stationOperator && (stationOperator.stage_index === 5 || stationOperator.stage_index === 6)) { stationCartonTypes = null; stationCartonTypesFailed = false; }
  stationRecBlobs = [];
  stationDraftValues = {};
  stationPrintMult = {};
  // Text notes count as read the moment they're on screen; voice notes
  // wait for an actual play (stationNoteHeard via onplay).
  stationNotes.filter(n => n.job_id === id && n.kind === 'text' && !n.heard_at)
    .forEach(n => stationNoteHeard(n.id));
  stationRender();
  // Start at the top so the ‹ Back button is in view (tablet / phone).
  const sm = document.getElementById('station-mode');
  if (sm) sm.scrollTop = 0;
  pageScrollTo(0);
}

function stationUpdateHtml() {
  const j = jobs.find(x => x.id === stationJobId);
  if (!j) { stationView = 'queue'; return stationQueueHtml(); }
  const stIdx = stationOperator.stage_index;
  const stageName = STAGES[stIdx] || ('Stage ' + stIdx);
  const nextName = stIdx === 1 && stationLacquerMachine() ? stationPrintNextName(j) : stIdx < STAGES.length - 1 ? STAGES[stIdx + 1] : null;
  const finish = stationActiveFinish(j);
  const fields = stIdx === 2 ? stationCoatingsFields(stationOperator, j, finish) : (STATION_STAGE_FIELDS[stIdx] || []);
  // Tablet view uses an on-screen number pad (readonly + onclick that
  // slides up the custom pad). Laptop view lets the user type natively
  // with their physical keyboard. Detection is one-shot per render so
  // operator could plug in a keyboard mid-shift if needed.
  const isTouch = stationIsTouchDevice();
  // Multi-pass field grid. Each "pass" is one day's slot (qty + waste
  // together if the stage has both). Initial pass count = max length
  // of any field's entries[], minimum 1. Operator clicks the red + at
  // the corner to add another pass for a different day.
  // At Coatings only this coating's entries show, and only this section's machines' (stationVisibleIdxs).
  // Admin / PM may delete any entry they see.
  const canDeleteEntry = isAdmin() || isProductionManager();
  const entriesOf = (f) => {
    const ent = j.particulars && j.particulars[f.key] && j.particulars[f.key].entries;
    return Array.isArray(ent) ? ent : null;
  };
  // Maps visible pass position → real index in the full entries[] array.
  const visibleIdxsOf = (f) => stationVisibleIdxs(j, f.key, stIdx, finish);
  const existingPassCount = stationSavedPasses(j, fields, stIdx, finish);
  if (stationJobPassKey !== j.id) {
    stationPassCount = Math.max(1, existingPassCount);
    stationJobPassKey = j.id;
    stationShipperLineCount = {};
    stationShipperOverride = {};
  } else if (stationPassCount < Math.max(1, existingPassCount)) {
    // After a save the entries[] may grow on the server; sync up so the
    // next render shows every persisted pass.
    stationPassCount = Math.max(1, existingPassCount);
  }
  // Printing sheets qty may be stored as "1200x3" (see parseQtyMult) — the
  // numeric input always shows just the base number; the "x3" lives in the
  // multiplier buttons instead. Every other field's raw qty passes through.
  const stripMult = (f, raw) => (f.key === 'printed_sheets_qty' && raw) ? String(parseQtyMult(raw).base) : raw;
  // Carton type ids saved on this pass's Carton Shipper lines ([] if none).
  const shipperSavedTypes = (f, passIdx) => {
    const ent = entriesOf(f);
    if (!ent) return [];
    const realIdx = visibleIdxsOf(f)[passIdx];
    const e = realIdx !== undefined ? ent[realIdx] : null;
    return e && Array.isArray(e.carton_types) ? e.carton_types : [];
  };
  const passValue = (f, passIdx) => {
    const part = j.particulars && j.particulars[f.key];
    if (!part) return '';
    const ent = entriesOf(f);
    if (ent) {
      const vis = visibleIdxsOf(f);
      const realIdx = vis[passIdx];
      return realIdx !== undefined ? stripMult(f, ent[realIdx].qty || '') : '';
    }
    if (passIdx === 0) return stripMult(f, part.quantity || '');
    return '';
  };
  // Multiplier already saved on this pass (from a prior save), read straight
  // off the raw printed_sheets_qty entry — undefined when this pass has no
  // saved entry yet (brand-new row) or the field isn't Printing.
  const savedMultOf = (passIdx) => {
    if (stIdx !== 1) return undefined;
    const sheetsField = fields.find(f => f.key === 'printed_sheets_qty');
    if (!sheetsField) return undefined;
    const ent = entriesOf(sheetsField);
    if (!ent) return undefined;
    const vis = visibleIdxsOf(sheetsField);
    const realIdx = vis[passIdx];
    if (realIdx === undefined || !ent[realIdx]) return undefined;
    const mult = parseQtyMult(ent[realIdx].qty).mult;
    return mult > 1 ? mult : undefined;
  };
  const passMeta = (passIdx) => {
    // First field with a meta (date / operator) labels the whole pass.
    for (const f of fields) {
      const ent = entriesOf(f);
      if (!ent) continue;
      const vis = visibleIdxsOf(f);
      const realIdx = vis[passIdx];
      if (realIdx !== undefined && ent[realIdx]) {
        const e = ent[realIdx];
        if (e.date || e.operator) return e;
      }
    }
    return null;
  };
  // Coatings UI setup. myDoable = the finishes STILL PENDING that this
  // machine's role can do. Once a coating is recorded (done) it drops out
  // of pendingForMe, so it disappears from this machine — exactly what the
  // floor wants: a UV machine stops seeing a job after UV is finished, and
  // an Emboss job only shows to the Emboss machine.
  const isCoatingsStage = stIdx === 2;
  const myFinishes = isCoatingsStage ? allowedFinishesForOperator(stationOperator) : null;
  const coatState = isCoatingsStage ? jobCoatingsState(j, myFinishes) : null;
  const myDoable = coatState ? coatState.pendingForMe.slice() : [];
  const coatingPickable = isCoatingsStage && myDoable.length > 0;
  const fieldHtml = fields.length ? Array.from({ length: stationPassCount }, (_, passIdx) => {
    const m = passMeta(passIdx);
    const isNewPass = !m && passIdx >= existingPassCount;
    const label = m && (m.date || m.operator)
      ? `${m.date ? esc(m.date) : ''}${m.date && m.operator ? ' &middot; ' : ''}${m.operator ? esc(m.operator) : ''}`
      : (isNewPass ? 'New entry &mdash; today' : '');
    const isLast = passIdx === stationPassCount - 1;
    // Reuse the existing "−" circle button (previously only shown on the
    // last pass to undo an accidental Add-pass) as the per-pass delete for
    // ALREADY-SAVED entries too. Visibility rule per pass:
    //   • Admin / PM: minus on every saved pass they can see, so they can
    //     fix any mis-typed row.
    //   • Machine operator: minus ONLY on saved passes stamped with THEIR
    //     own machine — so a person can undo their own entry, but the
    //     Emboss operator can't nuke the UV entry sitting next to it.
    //   • Last pass (unsaved local new-row): keeps the existing local
    //     decrement behaviour so hitting + and then − backs out the add.
    // The server enforces the same matrix (admin/PM cookie OR valid PIN
    // whose machine matches the entry's), so a browser-console POST can't
    // cheat.
    const savedPass = m && (m.date || m.operator);
    const entMachine = (m && m.machine) ? String(m.machine).trim().toLowerCase() : '';
    const myMachine = (stationOperator && stationOperator.machine) ? String(stationOperator.machine).trim().toLowerCase() : '';
    const opMatchesMachine = savedPass && !!entMachine && !!myMachine && entMachine === myMachine;
    const canDeleteThisPass = savedPass && (canDeleteEntry || opMatchesMachine);
    let realIdxForPass = null;
    let keysJsonForPass = '';
    let placesForPass = null;
    if (savedPass) {
      const firstFieldWithEntry = fields.find(f => {
        const vis = visibleIdxsOf(f);
        return vis && vis[passIdx] !== undefined;
      });
      if (firstFieldWithEntry) {
        realIdxForPass = visibleIdxsOf(firstFieldWithEntry)[passIdx];
        // Its place in each field's own list - a coating with no waste entered has one entry less there.
        const places = {};
        fields.forEach(f => {
          const vis = visibleIdxsOf(f);
          if (vis && vis[passIdx] !== undefined) places[f.key] = vis[passIdx];
        });
        keysJsonForPass = esc(JSON.stringify(places));
        placesForPass = places;
      }
    }
    const localMinusOnLast = isLast && !savedPass && stationPassCount > 1;
    // Mirror `allowMultiPass = stIdx !== 0` below — CTP (stage 0) is one-shot,
    // no minus at all.
    const showMinus = stIdx !== 0 && (canDeleteThisPass || localMinusOnLast);
    // Saved-pass minus posts to the server delete endpoint; unsaved-last
    // minus just decrements the local pass counter.
    const minusOnClick = (savedPass && realIdxForPass !== null)
      ? `stationDeleteEntry(${j.id}, '${keysJsonForPass}')`
      : 'stationRemovePass()';
    const minusTitle = savedPass ? 'Delete this saved entry' : 'Remove this pass';
    // Default CSS puts − at right:38px (beside the + on the last pass).
    // Non-last passes have no +, so pin − to the rightmost slot instead.
    const minusRightOverride = isLast ? '' : 'right:-8px;';
    const inputs = fields.map(f => {
      if (f.type === 'shipper') return '';   // drawn together below (shipperHtml)
      const cur = passValue(f, passIdx);
      const inputId = `sf-${f.key}-p${passIdx}`;
      // Filled from the product's plates (owner, 2026-11-24): CTP checks it - saving it here takes the mark off.
      const fromProduct = passIdx === 0 && !!(j.particulars && j.particulars[f.key] && j.particulars[f.key].from_product);
      const fromTag = fromProduct ? ' <span title="Filled from the product\'s plates - check it, then save" style="display:inline-block;margin-left:6px;padding:0 7px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:10.5px;font-weight:800;vertical-align:middle;">from the product · check</span>' : '';
      // Checkbox fields (e.g. Shade Card at CTP): render a big touchable
      // checkbox instead of the numeric input. Stored as 'Yes' / '' in
      // the same quantity slot so downstream code and the Job Card can
      // read it without a special case.
      if (f.type === 'checkbox') {
        if (passIdx > 0) return '';
        const draftChecked = stationDraftValues[inputId];
        const checked = (draftChecked !== undefined ? draftChecked : String(cur || '').trim().toLowerCase() === 'yes') ? 'checked' : '';
        return `
        <div class="station-field station-field--check">
          <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-weight:600;">
            <input type="checkbox" id="${inputId}" data-key="${esc(f.key)}" data-pass="${passIdx}" data-check="1" ${checked} style="width:22px;height:22px;">
            <span>${esc(f.label)}${fromTag}</span>
          </label>
        </div>`;
      }
      const tabletAttrs = `inputmode="none" readonly onclick="stationOpenPad('${inputId}', '${esc(f.label).replace(/'/g, "\\'")}')"`;
      const laptopAttrs = `inputmode="numeric" pattern="[0-9]*"`;
      const draftVal = stationDraftValues[inputId];
      const shownVal = draftVal !== undefined ? draftVal : cur;
      return `
        <div class="station-field">
          <label>${esc(f.label)}${fromTag}</label>
          <input type="text" ${isTouch ? tabletAttrs : laptopAttrs} class="numpad-target" id="${inputId}"
                 data-key="${esc(f.key)}" data-pass="${passIdx}"
                 value="${esc(shownVal)}" placeholder="0">
        </div>`;
    }).join('');
    // Carton Shipper + Loose Carton Shipper, side by side on their own row:
    // each is two boxes - qty in each carton x number of cartons - kept
    // together in a hidden field as "1600x20" (stationShipperSync).
    const shipperFields = fields.filter(f => f.type === 'shipper');
    const laptopAttrs = `inputmode="decimal"`;
    // Each field can hold several lines (its own +), saved "1600x20+1400x3".
    const shipperHtml = shipperFields.length ? `<div class="station-shipper-row">${shipperFields.map(f => {
      const inputId = `sf-${f.key}-p${passIdx}`;
      const cur = stationShipperOverride[inputId] !== undefined ? stationShipperOverride[inputId] : passValue(f, passIdx);
      const saved = shipperLines(cur);
      const count = stationShipperLineCount[inputId] !== undefined ? Math.max(1, stationShipperLineCount[inputId]) : Math.max(1, saved.length);
      const box = (k, suffix, ph, val, padLabel) => `<input type="text" ${isTouch ? `inputmode="none" readonly onclick="stationOpenPad('${inputId}-${suffix}${k}', '${padLabel}')"` : laptopAttrs} class="numpad-target station-shipper-in" id="${inputId}-${suffix}${k}" value="${esc(val)}" placeholder="${ph}" oninput="stationReadyAutoSum()">`;
      // Carton type per line (owner, 2026-10-14): picked from the Carton
      // Shippers types; the saved stock follows it. A Loose line starts on
      // the first Carton Shipper line's type until the operator changes it.
      const savedTypes = shipperSavedTypes(f, passIdx);
      const typeOf = (k) => {
        const d = stationDraftValues[`${inputId}-t${k}`];
        if (d !== undefined) return { v: String(d || ''), follow: false };
        if (savedTypes[k]) return { v: String(savedTypes[k]), follow: false };
        if (f.key === 'loose_shipper_qty') {
          const first = stationDraftValues[`sf-ready_packets_qty-p${passIdx}-t0`];
          const firstSaved = shipperSavedTypes({ key: 'ready_packets_qty' }, passIdx)[0];
          return { v: String(first !== undefined ? (first || '') : (firstSaved || '')), follow: true };
        }
        return { v: '', follow: false };
      };
      const lines = Array.from({ length: count }, (_, k) => {
        const s = saved[k];
        const dq = stationDraftValues[`${inputId}-q${k}`], dn = stationDraftValues[`${inputId}-n${k}`];
        const qv = dq !== undefined ? dq : (s && s.per ? String(s.per) : '');
        const nv = dn !== undefined ? dn : (s ? String(s.cartons || '') : '');
        const ty = typeOf(k);
        return `<div class="station-shipper-pair">${box(k, 'q', 'Qty', qv, f.label + ' - qty in each carton')}<span class="station-shipper-x">&times;</span>${box(k, 'n', 'Cartons', nv, f.label + ' - number of cartons')}${k > 0 ? `<button type="button" class="station-shipper-minus" onclick="stationShipperRemoveLine('${inputId}', ${k})" title="Remove this line">&minus;</button>` : ''}</div>
          ${stationCartonTypeSelectHtml(`${inputId}-t${k}`, ty.v, ty.follow, f.key === 'ready_packets_qty' && k === 0 ? passIdx : null)}`;
      }).join('');
      return `
        <div class="station-field station-field--shipper">
          <div class="station-shipper-head"><label>${esc(f.label)}</label><button type="button" class="station-shipper-plus" onclick="stationShipperAddLine('${inputId}')" title="Another ${esc(f.label)} line (a different qty in each carton)">+</button></div>
          ${lines}
          <div class="station-shipper-hint">qty in each &times; cartons</div>
          <input type="hidden" class="station-shipper-val" id="${inputId}" data-key="${esc(f.key)}" data-pass="${passIdx}" data-lines="${count}" value="${esc(cur)}">
        </div>`;
    }).join('')}</div>` : '';
    // Printing only: third column, "this qty was printed Nx" instead of the
    // operator adding N separate pass rows. Encoded into the saved qty
    // string as "1200x3" (see parseQtyMult) — the sheets input above always
    // shows the clean base number.
    const multHtml = stIdx === 1 ? (() => {
      const current = stationPrintMult[passIdx] !== undefined ? stationPrintMult[passIdx] : (savedMultOf(passIdx) || 1);
      const btns = [2, 3, 4, 5].map(n => `<button type="button" class="pm-mult-btn${current === n ? ' is-on' : ''}" onclick="stationSetPrintMult(${passIdx},${n},${current})">${n}x</button>`).join('');
      return `<div class="station-field"><label>Printed Nx</label><div class="pm-mult-group">${btns}</div></div>`;
    })() : '';
    // CTP stage is one-shot (checkbox + colors + plates) — no multi-day
    // passes make sense there, so we skip the "+" / "−" buttons.
    const allowMultiPass = stIdx !== 0;
    return `
      <div class="station-pass">
        ${label ? `<div class="station-pass-label">${label}</div>` : ''}
        ${stationOperator && stationOperator.viaJobCard && stIdx !== 0 ? stationWhenBoxHtml(passIdx, m, j, stIdx) : ''}
        ${stationOperator && stationOperator.viaJobCard && stIdx === 2 && placesForPass ? stationSameRunHtml(j, fields, placesForPass) : ''}
        <div class="station-field-grid station-field-grid--3up">
          ${inputs}${multHtml}${shipperHtml}
          ${isLast && allowMultiPass ? `<button type="button" class="station-pass-add" onclick="stationAddPass()" title="Add another day's entry">+</button>` : ''}
          ${showMinus && allowMultiPass ? `<button type="button" class="station-pass-remove" style="${minusRightOverride}" onclick="${minusOnClick}" title="${minusTitle}">&minus;</button>` : ''}
        </div>
      </div>`;
  }).join('') : '';

  // Coatings UI: at stage 2 the operator picks which pending finish they
  // did. Split into a "top" block (picker, shown above the numeric fields,
  // right under the job name) and a "tail" block (remaining-coatings hint,
  // shown after the fields). Coating Sheets Qty + Waste Sheets are ordinary
  // round-tripping fields in fieldHtml, side by side like Printing.
  const finishTopHtml = isCoatingsStage && stationOperator.viaJobCard
    ? (finish ? `<div class="station-hint" style="margin:10px 0;">Coating: <b>${esc(finish)}</b></div>` : '')
    : isCoatingsStage ? (() => {
    const doneBadges = coatState.done.map(d => `<span class="sa-pill sa-pill--done">✓ ${esc(d.kind)}${d.operator_name ? ' · ' + esc(withPersonCode(d.operator_name)) : ''}${d.machine ? ' · ' + esc(d.machine) : ''}${d.waste_sheets ? ' · ' + esc(d.waste_sheets) + ' waste' : ''}</span>`).join(' ');
    if (!coatState.planned.length) {
      return `<div class="station-hint" style="margin:10px 0;">This job has no coatings planned. Hit Done to move it forward.</div>`;
    }
    if (!myDoable.length) {
      const othersList = coatState.pending.map(c => `<span class="sj-finish-badge sj-finish-badge--other">${esc(c)}</span>`).join(' ');
      return `
        <div class="station-finish">
          ${coatState.done.length ? `<div class="sf-done-row" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">${doneBadges}</div>` : ''}
          <div class="station-hint" style="margin:10px 0;">No coatings here for your role.${othersList ? ' Pending for the other section: ' + othersList : ''}</div>
        </div>`;
    }
    // Only PENDING finishes for this machine are shown — a coating the
    // machine already recorded drops out, so it stops appearing here.
    // Multi-day (half today, half tomorrow) is handled by "Save numbers
    // (stay here)": the numbers persist via entries[] and the coating
    // stays pending until the operator clicks "Save — and send".
    const opts = myDoable.map(c => `
      <label class="sf-radio">
        <input type="radio" name="finish-kind" value="${esc(c)}" ${c === finish ? 'checked' : ''} onchange="stationPickFinish(this.value)">
        <span>${esc(c)}</span>
      </label>`).join('');
    // Machine is whatever the admin set on this operator's profile — no
    // editable field on the floor, just a small label so the operator can
    // confirm they're at the right station.
    const myMachine = (stationOperator && stationOperator.machine) || '';
    const machineLine = myMachine
      ? `<div class="station-hint" style="margin-bottom:8px;">Machine: <b>${esc(myMachine)}</b></div>`
      : '';
    return `
      <div class="station-finish">
        ${coatState.done.length ? `<div class="sf-done-row" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">${doneBadges}</div>` : ''}
        <div class="sf-label" style="font-weight:600;margin-bottom:6px;">Which coating did you just do?</div>
        <div class="sf-radios" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;">${opts}</div>
        ${machineLine}
      </div>`;
  })() : '';
  // Recording the picked (pending) finish drops it from the pending set,
  // so one coating clears on Save. Count what's LEFT afterwards — across
  // both sections — so the hint/button don't claim "last coating" while
  // e.g. Emboss is still owed by the other section's machine.
  const stillPendingAfter = coatingPickable ? Math.max(0, coatState.pending.length - 1) : 0;
  const finishTailHtml = coatingPickable && !stationOperator.viaJobCard ? (() => {
    const otherPending = coatState.pending.filter(c => !coatState.pendingForMe.includes(c));
    const othersList = otherPending.length
      ? `<div class="station-hint" style="margin-top:8px;">For the other section: ${otherPending.map(c => `<span class="sj-finish-badge sj-finish-badge--other">${esc(c)}</span>`).join(' ')}</div>`
      : '';
    const remainingMsg = stillPendingAfter > 0
      ? `<div class="station-hint" style="margin-top:6px;">After saving, this job stays at Coatings for ${stillPendingAfter} more coating${stillPendingAfter === 1 ? '' : 's'}.</div>`
      : `<div class="station-hint" style="margin-top:6px;">Last coating for this job — saving will send it to ${esc(nextName || '')}.</div>`;
    return `${remainingMsg}${othersList}`;
  })() : '';

  const hasWorkFields = fields.length > 0 || coatingPickable;
  const emptyHint = !hasWorkFields && !isCoatingsStage ? `<div class="station-hint" style="margin:10px 0;">No numbers to record at this stage — just confirm it's done.</div>` : '';
  const advanceLabel = coatingPickable
    ? (stillPendingAfter > 0
        ? `✓ Save this coating`
        : `✓ Save — and send to ${esc(nextName || '')}`)
    : (nextName ? `✓ Done — send to ${esc(nextName)}` : `✓ Mark Delivered`);

  // Incoming notes from ANY upstream station for THIS job. With the
  // forward-broadcast change, a note from CTP keeps showing all the way
  // through Delivered — so the source stage label is per-note rather than
  // a single "previous station" string.
  const inNotes = stationNotes.filter(n => n.job_id === j.id);
  const notesIn = inNotes.length ? `
    <div class="station-notes-in">
      ${inNotes.map(n => {
        const srcStage = STAGES[n.stage_index] || 'Earlier stage';
        return `
        <div class="sn-card">
          <div class="sn-from">${n.kind === 'voice' ? 'Voice' : 'Message'} from ${esc(srcStage)} &middot; ${esc(withPersonCode(n.operator_name || ''))} &middot; ${esc(fmtDMYT12(n.created_at))}</div>
          ${n.body ? `<div class="sn-body">${esc(n.body)}</div>` : ''}
          ${n.kind === 'voice' && n.audio
            ? `<audio controls preload="metadata" src="${n.audio}" onplay="stationNoteHeard(${n.id})"></audio>`
            : ''}
        </div>`;
      }).join('')}
    </div>` : '';

  // Add-note block — message broadcast to every downstream station up to
  // Delivered. The standalone "Send note" button is gone; whatever the
  // operator types / records here goes with the Done click below, so the
  // floor only has one "I'm finished, here's the heads-up" action.
  const addNote = nextName ? `
    <div class="station-addnote">
      <div class="station-addnote-head">
        <div class="station-addnote-title">Message for the next stations <span style="font-weight:400;color:var(--text2);font-size:12px;">(sent on Save or Done)</span></div>
        <button class="station-rec-btn" id="sn-rec-btn" onclick="stationRecToggle()">${micIconSvg()} Record voice</button>
      </div>
      ${isTouch
        ? `<textarea id="sn-text" data-job="${j.id}" rows="2" placeholder="Tap here to type a note (optional)…" readonly inputmode="none" class="qwerty-target" onclick="stationOpenQwerty('sn-text', 'Message for the next stations')">${esc(stationNoteDrafts[j.id] || '')}</textarea>`
        : `<textarea id="sn-text" data-job="${j.id}" rows="2" placeholder="Type a note (optional)…">${esc(stationNoteDrafts[j.id] || '')}</textarea>`}
      <div id="sn-preview"></div>
    </div>` : '';

  // Job info panel — what the operator actually needs (PO Qty, Carton
  // Qty, Paper, Size/GSM, Cutting Size, Sheets, Packets, Urgency), in
  // place of the old big machine animation. "—" for anything not set
  // rather than skipping the cell, so the grid doesn't reflow oddly.
  const infoVal = val => val ? esc(val) : '—';
  const jobPriority = normalizePriority(j.priority);
  const stationInfoGrid = `
    <div class="station-info-grid">
      <div class="station-info-item"><span class="sii-label">PO Qty</span><span class="sii-val">${infoVal(j.qty)}</span></div>
      <div class="station-info-item"><span class="sii-label">Printed UC Qty</span><span class="sii-val">${infoVal(j.cartonqty)}</span></div>
      <div class="station-info-item"><span class="sii-label">Paper</span><span class="sii-val">${infoVal(j.paper_resolved || j.paper)}</span></div>
      <div class="station-info-item"><span class="sii-label">Size / GSM</span><span class="sii-val">${infoVal(j.size)}</span></div>
      <div class="station-info-item"><span class="sii-label">Cutting Size</span><span class="sii-val">${infoVal((j.particulars||{}).cutting_size_gsm)}</span></div>
      <div class="station-info-item"><span class="sii-label">Sheets</span><span class="sii-val">${infoVal(j.sheets)}</span></div>
      <div class="station-info-item"><span class="sii-label">Packets</span><span class="sii-val">${infoVal(packetsDisplay(j))}</span></div>
      <div class="station-info-item"><span class="sii-label">Urgency</span><span class="sii-val${jobPriority==='Urgent'?' sii-urgent':''}">${infoVal(jobPriority)}</span></div>
      ${stationMachineCells(j, stIdx)}
    </div>`;
  return `
    <div class="station-head" style="justify-content:space-between;padding:4px 2px 8px;margin-bottom:6px;">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        ${(j.stock_group_name || j.group_job_id) ? '<div class="su-mil-banner">MIL</div>' : ''}
        ${j.is_shade_card ? '<div class="su-shade-banner">Shade Card</div>' : ''}
      </div>
      ${stationOperator.viaJobCard
        ? `<button class="btn station-logout" style="background:${backTone('brand')};border-color:${backTone('brand')};color:#fff;font-weight:700;" onclick="stationReturnToJobCard()">‹ Back to Job Card</button>`
        : `<button class="btn station-logout" onclick="stationBackToQueue()">‹ Back</button>`}
    </div>
    <div class="station-update">
      <div class="su-job">#${j.id} · ${esc(j.name)}</div>
      <div class="su-jobsub">${j.client?esc(j.client):''}${j.size?' · '+esc(j.size):''}</div>
      ${stationInfoGrid}
      ${notesIn}
      ${stIdx === 0 ? '<div id="st-ctp-diffs"></div>' : ''}
      ${finishTopHtml}
      ${fieldHtml}
      ${finishTailHtml}
      ${stIdx === 0 ? stationCtpJobProductHtml(j) : ''}
      ${stationBothTickHtml(j, stIdx)}
      ${emptyHint}
      <!-- Every action below writes to /station-update or /station-notes,
           so hide them from CEO (read-only role). Server-side rejects
           these endpoints for CEO too — .ceo-hide is UX; the server is
           the authoritative gate. See canProcessStation() on the server. -->
      <div class="station-actions-row ceo-hide">
        ${stationOperator.viaJobCard
          ? (fields.length ? `<button class="btn btn-primary station-primary" onclick="stationSubmit(false)">Save numbers</button>` : '')
          : stIdx === 6
          ? (fields.length ? `<button class="btn btn-primary station-primary" onclick="stationSubmit(false)">Save numbers (stay here)</button>` : '')
          : `<button class="btn ${!coatingPickable && !nextName ? 'bf-delivery' : 'bf-next'} station-primary" onclick="stationSubmit(true)">${advanceLabel}</button>
             ${fields.length ? `<button class="btn btn-primary station-secondary" onclick="stationSubmit(false)">Save numbers (stay here)</button>` : ''}
             ${stIdx < STAGES.length - 1 ? `<button class="btn station-skip" onclick="stationOpenSkip()">Skip to stage&hellip;</button>` : ''}`}
      </div>
      <div class="station-viewonly ceo-only-block" style="margin-top:14px;padding:12px 16px;background:#fef3c7;color:#78350f;border:1px solid #fcd34d;border-radius:10px;font-weight:600;font-size:14px;">
        View-only — your role can see the queue and numbers, but can't advance or save.
      </div>
      ${stationOperator.viaJobCard ? '' : `<div class="ceo-hide">${addNote}</div>`}
    </div>`;
}
function stationBackToQueue() {
  stationView = (stationOperator && stationOperator.is_manager) ? 'manager-queue' : 'queue';
  stationJobId = null;
  stationPassCount = 1; stationJobPassKey = null; stationDraftValues = {}; stationPrintMult = {};
  stationClosePad(); stationCloseQwerty(); stationRecAbort();
  // Refresh badges in the background — a note may have landed meanwhile.
  stationLoadNotes().then(() => { if (stationView === 'queue') stationRender(); });
  stationRender();
}

