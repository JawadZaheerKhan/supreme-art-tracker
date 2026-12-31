// ── Paper Cutting station ─────────────────────────────────────
// A machine PIN with the Paper Cutting role sees the pending offcut
// issuance requests (offcut main paper or offcut 2nd paper that CTP has
// forwarded to Pending Stock) and issues them with the blue Issue Stock
// button. The list is computed server-side — operator logins never get
// the inventory array.
function stationWorkStages() {
  return (stationOperator.stage_indices || [stationOperator.stage_index])
    .filter(i => Number.isInteger(i) && i >= 0);
}
// A machine that does Embellishment / Coating AND Die Cutting (owner, 2026-12-12): no pick between those two after the
// PIN - one queue with the jobs waiting at either, and each job's entry says which stage it is, with a tick for the
// other one when it was done in the same run (one Save writes both entries - no "Operator entry missing").
function stationDoesBoth() {
  if (!stationOperator || stationOperator.is_manager || stationOperator.viaJobCard) return false;
  const st = stationWorkStages();
  return st.includes(2) && st.includes(3);
}
function stationIsBoth() { return !!(stationOperator && stationOperator.both && stationDoesBoth()); }
// Nothing else to pick at sign-in (no other stage, Paper Cutting or QA): straight to the queue.
function stationBothOnlyChoice() {
  return stationDoesBoth() && stationWorkStages().every(i => i === 2 || i === 3) && !stationHasPapercut() && !stationHasQa();
}
// A printing machine with Inline Lacquer (owner, 2026-12-28): it prints and lacquers in one run. Its Printing entry has a
// "Coating too" tick (on by itself) for a job with Lacquer planned; one Save writes both entries. With no other stage it
// goes straight to Printing after the PIN.
function stationLacquerMachine() {
  if (!stationOperator || stationOperator.is_manager || stationOperator.viaJobCard) return false;
  const r = rolesOfOperator(stationOperator);
  return r.includes('lacquer') && r.includes('print');
}
function stationLacquerOnlyChoice() {
  return stationLacquerMachine() && stationWorkStages().every(i => i === 1 || i === 2) && !stationHasPapercut() && !stationHasQa()
    && !rolesOfOperator(stationOperator).some(r => r === 'coatings' || r === 'embellish');
}
// Where Done sends a job from such a machine's Printing: with the Lacquer ticked and nothing else to coat, past
// Coatings to Die Cutting.
function stationPrintNextName(j) {
  const x = stationExtraOn && stationBothExtra(j, 1);
  if (x && x.inline && !jobCoatingsState(j).pending.some(c => c !== 'Lacquer')) return STAGES[3];
  return STAGES[2];
}
// The Lacquer entries of a print + lacquer run mirror this machine's printed entries (a pass changed is changed on the
// Lacquer too, not added again): its with_print entries take the printed sheets in order, a new pass adds one.
function stationInlineLacquerList(job, key) {
  const p = (job && job.particulars) || {};
  const mc = (stationOperator && stationOperator.machine) || '';
  const pr = p.printed_sheets_qty && Array.isArray(p.printed_sheets_qty.entries) ? p.printed_sheets_qty.entries : [];
  const mine = pr.filter(e => e && (e.machine || '') === mc && String(e.qty || '').trim())
    .map(e => { const q = parseQtyMult(e.qty); return Number.isFinite(q.base) && q.base > 0 ? String(q.base) : String(e.qty).trim(); });
  const le = p[key] && Array.isArray(p[key].entries) ? p[key].entries : [];
  const out = le.map(e => String((e && e.qty) || ''));
  const slots = le.map((e, i) => (e && e.with_print && (e.machine || '') === mc ? i : -1)).filter(i => i >= 0);
  mine.forEach((q, k) => { if (k < slots.length) out[slots[k]] = q; else out.push(q); });
  return out;
}
function stationExtraToggle(on) {
  stationExtraOn = !!on;
  const j = jobs.find(x => x.id === stationJobId);
  const b = document.querySelector('.station-actions-row button[onclick="stationSubmit(true)"]');
  if (b && j && stationOperator && stationOperator.stage_index === 1 && stationLacquerMachine()) b.textContent = `✓ Done — send to ${stationPrintNextName(j)}`;
}
async function stationPickBoth() {
  if (!stationOperator) return;
  stationOperator.both = true;
  stationOperator.stage_index = 3;
  stationView = 'queue';
  await loadJobs();
  await stationLoadNotes();
  stationRender();
}
// Which of the two stages a job's entry is: Coating while it waits for a coating this machine does (or has none
// planned / all done and is still at Coating), else Die Cutting.
function stationBothStageFor(j) {
  if (!j || (j.stage_index || 0) > 2) return 3;
  const planned = Array.isArray(j.coatings) ? j.coatings.filter(Boolean) : [];
  if (!planned.length) return 2;
  const info = jobCoatingsState(j, allowedFinishesForOperator(stationOperator));
  return (info.pending.length === 0 || info.pendingForMe.length > 0) ? 2 : 3;
}
// The other stage's tick on a job's entry: Die Cutting on a Coating entry (not labels - they have no die cutting);
// Embellishment / Coating on a Die Cutting entry only while the job still waits for a coating this machine does.
let stationExtraOn = false;
function stationBothExtra(j, stIdx) {
  if (stIdx === 1 && j && stationLacquerMachine()) {   // Printing + Inline Lacquer
    if (!jobCoatingsState(j, new Set(['Lacquer'])).pendingForMe.includes('Lacquer')) return null;
    return { stage: 2, label: 'Coating', key: stationCoatingsFields(stationOperator, j, 'Lacquer')[0].key, finishes: ['Lacquer'], inline: true };
  }
  if (!stationIsBoth() || !j) return null;
  if (stIdx === 2) {
    if ((typeof saleReportTabFor === 'function' ? saleReportTabFor(j) : '') === 'labels') return null;
    return { stage: 3, label: 'Die Cutting', key: 'die_cutting_sheets' };
  }
  if (stIdx === 3) {
    const info = jobCoatingsState(j, allowedFinishesForOperator(stationOperator));
    if (!info.pendingForMe.length) return null;
    return { stage: 2, label: 'Embellishment / Coating', key: stationCoatingsFields(stationOperator, j)[0].key, finishes: info.pendingForMe };
  }
  return null;
}
function stationBothTickHtml(j, stIdx) {
  const x = stationBothExtra(j, stIdx);
  if (!x) return '';
  const cur = stIdx === 1 ? 'Printing' : stIdx === 2 ? 'Embellishment / Coating' : 'Die Cutting';
  const box = 'width:24px;height:24px;flex:0 0 auto;';
  const fin = x.finishes ? (x.finishes.length === 1
    ? `<input type="radio" name="both-extra-finish" value="${esc(x.finishes[0])}" checked style="display:none;"><span style="margin-left:32px;font-size:13px;">(${esc(x.finishes[0])})</span>`
    : `<div style="margin:6px 0 0 32px;display:flex;gap:12px;flex-wrap:wrap;">${x.finishes.map((f, i) => `<label style="display:flex;align-items:center;gap:6px;font-weight:600;"><input type="radio" name="both-extra-finish" value="${esc(f)}"${i === 0 ? ' checked' : ''} style="width:20px;height:20px;"> ${esc(f)}</label>`).join('')}</div>`) : '';
  return `<div class="ceo-hide" style="margin:10px 0;padding:10px 12px;border:2px solid #7c3aed;border-radius:10px;background:#f5f3ff;color:#2e1065;">
      <div style="font-weight:800;margin-bottom:8px;">Done on this machine in this run:</div>
      <label style="display:flex;align-items:center;gap:8px;font-weight:700;margin-bottom:8px;opacity:.85;"><input type="checkbox" checked disabled style="${box}"> ${cur}</label>
      <label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer;"><input type="checkbox" id="both-extra"${stationExtraOn ? ' checked' : ''} onchange="stationExtraToggle(this.checked)" style="${box}"> ${x.label} too</label>
      ${fin}
      <div style="font-size:12.5px;margin-top:6px;">Ticked: the same sheets go to ${x.label} as well, as its own entry. Waste stays on ${cur}.</div>
    </div>`;
}
function stationHasPapercut() {
  return !!(stationOperator && !stationOperator.is_manager
    && Array.isArray(stationOperator.roles) && stationOperator.roles.includes('papercut'));
}
// Called once the person is known. Paper Cutting only → its list; Paper
// Cutting plus production stages → the station picker (which offers both).
async function stationRoutePapercut() {
  const pc = stationHasPapercut(), qa = stationHasQa();
  if (!pc && !qa) return false;
  if (!stationWorkStages().length && !(pc && qa)) { if (qa) await stationOpenQa(); else await stationOpenPapercut(); return true; }
  stationView = 'stage-pick';
  stationRender();
  return true;
}
async function stationOpenPapercut() {
  stationView = 'papercut';
  stationPapercutTab = 'requests';
  stationPapercutRequests = null;
  stationRender();
  await stationLoadPapercut();
}
async function stationLoadPapercut() {
  try {
    stationPapercutRequests = await api('GET', '/api/station/offcut-requests');
  } catch (e) {
    stationPapercutRequests = [];
    notify('Could not load Patti requests: ' + e.message);
  }
  if (stationView === 'papercut' || stationView === 'manager-queue') stationRender();
}
function stationPapercutQty(n) {
  return Number.isInteger(n) ? n.toLocaleString() : (+(+n).toFixed(2)).toLocaleString();
}
function stationPapercutHtml() {
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  const whoUr = stationPerson && stationPerson.name_ur
    ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : '';
  const onInv = stationPapercutTab === 'inventory';
  const reqCount = Array.isArray(stationPapercutRequests) ? ` (${stationPapercutRequests.length})` : '';
  const tabBtn = (id, label) => `<button class="btn${stationPapercutTab === id ? ' btn-primary' : ''}" style="padding:9px 16px;font-size:14px;" onclick="stationSetPapercutTab('${id}')">${label}</button>`;
  return `
    <div class="station-head">
      <div><div class="station-who">${who}${personCodeTag(stationPerson && stationPerson.name)}${whoUr}</div><div class="station-where">Paper Cutting${stationOperator.machine ? ' &middot; ' + esc(stationOperator.machine) : ''}</div></div>
      <button class="btn station-logout" onclick="stationLogout()">Sign out</button>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px 0;">
      ${tabBtn('requests', 'Issue Requests' + reqCount)}
      ${tabBtn('inventory', 'Patti Inventory')}
      ${stationWorkStages().length ? `<button class="btn btn-sm" style="margin-left:auto;" onclick="stationView='stage-pick'; stationRender();">Switch station</button>` : ''}
    </div>
    ${onInv ? stationOffcutInventoryHtml() : stationPapercutRequestsHtml()}`;
}
function stationPapercutRequestsHtml() {
  const list = stationPapercutRequests;
  const rows = list == null
    ? '<div class="empty">Loading…</div>'
    : !list.length
      ? '<div class="empty">No Patti issuance pending right now.</div>'
      : list.map(r => {
          const enough = r.on_hand_sheets >= r.owed_sheets;
          const ps = r.packet_size || 1;
          const paper = [r.paper_type, r.size, r.gsm ? r.gsm + 'gsm' : ''].filter(Boolean).map(esc).join(' · ');
          const urgent = r.priority && normalizePriority(r.priority) === 'Urgent'
            ? '<span class="badge badge-urgent" style="margin-left:8px;">URGENT</span>' : '';
          const second = r.source === 'secondary' || r.source === 'third'
            ? `<span class="badge" style="background:rgba(22,163,74,0.35);color:#166534;margin-left:8px;font-weight:800;font-size:11px;letter-spacing:0.04em;padding:3px 8px;">${r.source === 'third' ? '3RD' : '2ND'} PAPER</span>` : '';
          // Top-up (some already issued, this is the remaining shortfall) vs
          // a fresh request (nothing issued yet) — light blue vs dark blue,
          // both border and button, so the two read differently at a glance.
          const topup = !!r.is_partial;
          const rowColor = topup ? '#67e8f9' : '#0891b2';
          const btnStyle = enough ? (topup ? OFFCUT_BTN_LIGHT_STYLE : OFFCUT_BTN_STYLE) : OFFCUT_BTN_DISABLED_STYLE;
          return `
          <div class="station-job" style="cursor:default;padding:10px 16px;gap:12px;border-left:4px solid ${rowColor};">
            <div class="station-job-number"><div class="sj-id">#${r.job_id}</div></div>
            <div class="sj-main" style="flex:1;min-width:0;">
              <div class="sj-name" style="font-size:16px;">${esc(r.name)}${second}${pendingTagBadge(r)}${topup ? OFFCUT_TOPUP_BADGE : ''}${urgent}</div>
              <div class="sj-sub" style="margin-top:1px;">${r.client ? esc(r.client) + ' · ' : ''}${paper}${r.brand ? ' · ' + esc(r.brand) : ''}
                · <b style="color:#155e75;">${stationPapercutQty(r.owed_packets)} ${esc(r.unit)} needed</b>
                · on hand <b style="color:${enough ? 'var(--green-text)' : '#A32D2D'};">${stationPapercutQty(r.on_hand_sheets / ps)} ${esc(r.unit)}</b></div>
            </div>
            <button class="btn" style="flex-shrink:0;padding:9px 16px;font-size:14px;white-space:nowrap;${btnStyle}" ${enough ? '' : 'disabled title="Not enough Patti on hand"'}
                    onclick="stationPapercutIssue(${r.job_id}, '${r.source === 'secondary' || r.source === 'third' ? r.source : 'primary'}')">${isPattiItem(r) ? 'Issue Patti Stock' : 'Issue Stock'}</button>
          </div>`;
        }).join('');
  return `
    <div style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;">
      <button class="btn btn-sm" onclick="stationLoadPapercut()">Refresh</button>
    </div>
    <div class="station-queue">${rows}</div>`;
}

// ── Paper Cutting · Offcut Inventory tab ──
// Every offcut item with its balance, a + Stock button per item, and a
// + Offcut Item button to create a new one. Writes are PIN-verified
// server-side (/api/station/offcut-items…).
function stationSetPapercutTab(tab) {
  stationPapercutTab = tab === 'inventory' ? 'inventory' : 'requests';
  stationRender();
  if (stationPapercutTab === 'inventory') stationLoadOffcutItems();
  else stationLoadPapercut();
}
async function stationLoadOffcutItems() {
  try {
    const data = await api('GET', '/api/station/offcut-items');
    stationOffcutItems = data.items || [];
    stationOffcutSuggestions = data.suggestions || {};
  } catch (e) {
    stationOffcutItems = [];
    notify('Could not load Patti inventory: ' + e.message);
  }
  if (stationView === 'papercut' && stationPapercutTab === 'inventory') stationRender();
}
function stationOffcutLabel(it) {
  return [it.paper_type, it.size, it.gsm ? it.gsm + 'gsm' : ''].filter(Boolean).join(' · ');
}
// Filters rows in place (no re-render) so the search box keeps focus.
function stationOffcutFilter(q) {
  stationOffcutSearch = q;
  const needle = String(q || '').trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('#station-offcut-list [data-search]').forEach(row => {
    const hit = !needle || searchMatch(row.dataset.search, needle);
    row.style.display = hit ? '' : 'none';
    if (hit) shown++;
  });
  const none = document.getElementById('station-offcut-nomatch');
  if (none) none.style.display = shown ? 'none' : '';
}
function stationOffcutInventoryHtml() {
  const list = stationOffcutItems;
  const needle = String(stationOffcutSearch || '').trim().toLowerCase();
  const rows = list == null
    ? '<div class="empty">Loading…</div>'
    : !list.length
      ? '<div class="empty">No Patti items yet. Use + Patti Item to add one.</div>'
      : list.map(it => {
          const bal = parseInt(it.current_balance, 10) || 0;
          const ps = packetSize(it.paper_type);
          const unit = packetUnitLabel(it.paper_type).toLowerCase();
          const search = [it.paper_type, it.size, it.gsm, it.brand, it.supplier].filter(Boolean).join(' ').toLowerCase();
          const hidden = needle && !searchMatch(search, needle);
          return `
          <div class="station-job" data-search="${esc(search)}" style="${hidden ? 'display:none;' : ''}cursor:default;padding:10px 16px;gap:12px;border-left:4px solid #0891b2;">
            <div class="sj-main" style="flex:1;min-width:0;">
              <div class="sj-name" style="font-size:16px;">${esc(stationOffcutLabel(it))}${pendingTagBadge(it)}</div>
              <div class="sj-sub" style="margin-top:1px;">${it.brand ? esc(it.brand) : '<i>no brand</i>'}${it.supplier ? ' · ' + esc(it.supplier) : ''}${it.cut_from_size ? ' · cut from ' + esc(it.cut_from_size) : ''}</div>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div style="font-size:16px;font-weight:800;color:${bal > 0 ? 'var(--green-text)' : '#A32D2D'};">${stationPapercutQty(ps ? bal / ps : bal)} ${esc(unit)}</div>
              <div style="font-size:11px;color:var(--text2);">${bal.toLocaleString()} sheets</div>
            </div>
            <button class="btn" style="flex-shrink:0;padding:9px 16px;font-size:14px;white-space:nowrap;${OFFCUT_BTN_STYLE}" onclick="stationOpenOffcutStockIn(${it.id})">+ Stock</button>
          </div>`;
        }).join('') + '<div class="empty" id="station-offcut-nomatch" style="display:none;">No offcut items match.</div>';
  return `
    <div style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;align-items:center;">
      <button class="btn" style="${OFFCUT_BTN_STYLE}padding:9px 16px;font-size:14px;" onclick="stationOpenAddOffcutItem()">+ Patti Item</button>
      <input type="text" placeholder="Search paper, size, gsm, brand…" value="${esc(stationOffcutSearch)}" oninput="stationOffcutFilter(this.value)"
             style="flex:1;min-width:180px;padding:9px 12px;border:1px solid var(--border);border-radius:8px;font-size:14px;">
      <button class="btn btn-sm" onclick="stationLoadOffcutItems()">Refresh</button>
    </div>
    <div class="station-queue" id="station-offcut-list">${rows}</div>`;
}
function stationOpenOffcutStockIn(id) {
  const it = (stationOffcutItems || []).find(x => x.id === id);
  if (!it) return;
  const ps = packetSize(it.paper_type);
  const unit = packetUnitLabel(it.paper_type);
  const bal = parseInt(it.current_balance, 10) || 0;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2 style="color:#92400e;">Add Patti Stock</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;"><b style="color:var(--text)">${esc(stationOffcutLabel(it))}${it.brand ? ' · ' + esc(it.brand) : ''}</b><br>Current: ${stationPapercutQty(ps ? bal / ps : bal)} ${unit.toLowerCase()} (${bal.toLocaleString()} sheets) · 1 ${unit.slice(0, -1).toLowerCase()} = ${ps} sheets</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Quantity — ${unit}</label>
        <input type="number" id="stock-packets" placeholder="0" min="0" step="any" inputmode="decimal" oninput="stockQtySync('packets', ${ps})"></div>
      <div class="form-group"><label class="form-label">Quantity — Sheets *</label>
        <input type="number" id="stock-qty" placeholder="0" min="1" inputmode="numeric" oninput="stockQtySync('sheets', ${ps})"></div>
    </div>
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="stock-notes" placeholder="e.g. Leftover from job E-605"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn" style="${OFFCUT_BTN_STYLE}" onclick="stationSaveOffcutStockIn(${it.id})">Add Stock</button>
    </div>
  </div>`);
  setTimeout(() => document.getElementById('stock-packets')?.focus(), 50);
}
async function stationSaveOffcutStockIn(id) {
  if (!stationOperator) return;
  const sheets = Math.round(parseFloat(document.getElementById('stock-qty').value));
  if (!Number.isFinite(sheets) || sheets <= 0) { await alertDialog({ title: 'Enter a quantity greater than zero', kind: 'warn' }); return; }
  showSaving(true);
  try {
    await api('POST', `/api/station/offcut-items/${id}/stock-in`, {
      pin: stationOperator.pin,
      sheets,
      notes: document.getElementById('stock-notes').value.trim(),
      person_name: (stationPerson && stationPerson.name) || '',
    });
    closeModal();
    notify(`+${sheets.toLocaleString()} sheets added to offcut`);
    await stationLoadOffcutItems();
    stationOffcutFilter(stationOffcutSearch);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
function stationOpenAddOffcutItem() {
  const sug = stationOffcutSuggestions || {};
  const types = [...new Set([...PAPER_TYPES, ...(sug.paper_types || [])])];
  const dl = (id, vals) => `<datalist id="${id}">${(vals || []).map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2 style="color:#92400e;">Add Patti Item</h2>
    <div style="margin:-4px 0 12px;padding:8px 12px;background:#cffafe;border:1px solid #67e8f9;border-radius:8px;font-size:12px;color:#155e75;">
      Adds a new offcut line to inventory. Use + Stock on an existing item to top it up instead.
    </div>
    ${dl('pc-sizes', sug.sizes)}${dl('pc-gsms', sug.gsms)}${dl('pc-brands', sug.brands)}${dl('pc-suppliers', sug.suppliers)}
    <div class="form-row">
      <div class="form-group"><label class="form-label">Paper Type *</label>
        <select id="pc-paper-type" onchange="stationOffcutOpeningSync()" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;font-size:14px;font-family:var(--font);">${types.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Brand</label><input type="text" id="pc-brand" list="pc-brands" placeholder="e.g. nivea"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Size (offcut) *</label><input type="text" id="pc-size" list="pc-sizes" placeholder="e.g. 20x15"></div>
      <div class="form-group"><label class="form-label">GSM</label><input type="text" id="pc-gsm" list="pc-gsms" inputmode="numeric" placeholder="e.g. 300"></div>
    </div>
    <div class="form-group"><label class="form-label">Supplier</label><input type="text" id="pc-supplier" list="pc-suppliers" placeholder="Optional"></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label" id="pc-opening-packets-label">Opening — Packets</label>
        <input type="number" id="pc-opening-packets" placeholder="0" min="0" step="any" inputmode="decimal" oninput="stationOffcutOpeningSync('packets')"></div>
      <div class="form-group"><label class="form-label">Opening — Sheets</label>
        <input type="number" id="pc-opening" placeholder="0" min="0" inputmode="numeric" oninput="stationOffcutOpeningSync('sheets')"></div>
    </div>
    <div class="form-group"><label class="form-label">Notes</label><input type="text" id="pc-notes" placeholder="e.g. Leftover from job E-605"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="stationSaveAddOffcutItem()">Add Patti</button>
    </div>
  </div>`);
  stationOffcutOpeningSync();
}
// Packets ⇄ sheets for the opening quantity; packet size follows the picked
// paper type (reams for ream papers).
function stationOffcutOpeningSync(source) {
  const type = document.getElementById('pc-paper-type')?.value || '';
  const ps = packetSize(type);
  const label = document.getElementById('pc-opening-packets-label');
  if (label) label.textContent = `Opening — ${packetUnitLabel(type)}`;
  const pk = document.getElementById('pc-opening-packets');
  const sh = document.getElementById('pc-opening');
  if (!pk || !sh) return;
  if (source === 'sheets') {
    const s = parseFloat(sh.value);
    pk.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  } else {
    const p = parseFloat(pk.value);
    sh.value = isNaN(p) ? '' : Math.round(p * ps);
  }
}
async function stationSaveAddOffcutItem() {
  if (!stationOperator) return;
  const val = (id) => (document.getElementById(id)?.value || '').trim();
  const data = {
    pin: stationOperator.pin,
    paper_type: val('pc-paper-type'),
    size: val('pc-size'),
    gsm: val('pc-gsm'),
    brand: val('pc-brand'),
    supplier: val('pc-supplier'),
    opening_sheets: Math.max(0, Math.round(parseFloat(val('pc-opening')) || 0)),
    notes: val('pc-notes'),
    person_name: (stationPerson && stationPerson.name) || '',
  };
  if (!data.paper_type) { await alertDialog({ title: 'Paper type is required', kind: 'warn' }); return; }
  if (!data.size) { await alertDialog({ title: 'Patti size is required', kind: 'warn' }); return; }
  showSaving(true);
  try {
    await api('POST', '/api/station/offcut-items', data);
    closeModal();
    notify('Patti item added');
    await stationLoadOffcutItems();
    stationOffcutFilter(stationOffcutSearch);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function stationPapercutIssue(jobId, source) {
  if (!stationOperator) return;
  const r = (stationPapercutRequests || []).find(x => x.job_id === jobId && x.source === source);
  if (!r) return;
  const paper = [r.paper_type, r.size, r.gsm ? r.gsm + 'gsm' : ''].filter(Boolean).join(' · ');
  const ok = await confirmDialog({
    title: `Issue offcut for Job E-${jobId}?`,
    message: `"${r.name}"${source === 'secondary' ? ' (2nd paper)' : source === 'third' ? ' (3rd paper)' : ''}\n\n${stationPapercutQty(r.owed_packets)} ${r.unit} of ${paper} offcut will be deducted from stock.`,
    confirmText: 'Issue Stock',
  });
  if (!ok) return;
  showSaving(true);
  try {
    // A line manager's PIN issues through its own route.
    const updated = await api('POST', `/api/jobs/${jobId}/${stationOperator.is_manager ? 'manager' : 'papercut'}-issue-stock`, {
      pin: stationOperator.pin,
      source,
      person_name: (stationPerson && stationPerson.name) || '',
    });
    const idx = jobs.findIndex(x => x.id === jobId);
    if (idx >= 0) jobs[idx] = { ...jobs[idx], ...updated };
    notify('Patti stock issued');
    await stationLoadPapercut();
  } catch (e) {
    notify('Error: ' + e.message);
  }
  showSaving(false);
}

// A big animated machine vignette for the operator's stage — so a worker who
// can't read still recognizes their station by the picture. Reuses the same
// stageMachineSVG built for the job cards.
function stationStageBanner(stageIndex) {
  return `<div class="station-machine stage-machine">
    ${stageMachineSVG(stageIndex, {})}
    <div class="sm-label">${esc(STAGES[stageIndex] || ('Stage ' + stageIndex))}</div>
  </div>`;
}

// Pull every note aimed at this station (written at our stage - 1, for jobs
// currently sitting with us). One request for the whole queue.
async function stationLoadNotes() {
  if (!stationOperator) { stationNotes = []; return; }
  try {
    stationNotes = await api('GET', `/api/station-notes/for-stage/${stationOperator.stage_index}`);
  } catch { stationNotes = []; }
}

// Production Office (Ready to Deliver) - the Ready tab (owner, 2026-11-24): the jobs that got Ready or Partial Ready
// and the office has not checked yet. Tap one: its Ready to Deliver screen, to write or check the Ready qty and save -
// that marks office_check (not the PM check - the PM's alone, owner 2026-11-25), so it leaves the list.
let stationReadyView = 'jobs';
function isOfficeChecked(j) {
  if (!pmCheckEligible(j)) return false;
  const c = j.office_check;
  if (!c || !c.at) return false;
  const n = Array.isArray(j.deliveries) ? j.deliveries.length : 0;
  return n <= (+c.n || 0) && totalDeliveredCartons(j) <= (+c.del || 0);   // a delivery after the check asks again
}
function stationReadyTabJobs() {
  // A job with a delivery recorded is off the list (owner, 2026-11-25: "when a job gets delivered the notification
  // should also get removed") - also one shipped within its tolerance that still sits at Ready.
  return (jobs || []).filter(j => j && !j.deleted_at && !isBlocked(j) && !isNewJob(j) && pmCheckEligible(j) && !isOfficeChecked(j)
      && !(Array.isArray(j.deliveries) && j.deliveries.length)
      && (isPartialReady(j) || readyNotiAt(j) >= READY_NOTI_SINCE))
    .sort((a, b) => (readyNotiAt(b) - readyNotiAt(a)) || (b.id - a.id));
}
// The Dispatch Incharge's tabs (owner, 2026-11-25): Ready to Deliver · Partial Delivered · Notification · MIL Report.
function stationIsMilJob(j) { return !!(j && (j.stock_group_name || j.group_job_id)); }
// His tabs' jobs: Ready to Deliver (waiting, nothing short shipped, not MIL) · Partial Delivered (not MIL) · MIL Jobs
// (the MIL jobs of both).
function stationDiTabSets(readyQueue) {
  const partial = stationPartialJobs();
  const seen = new Set(), mil = [];
  for (const j of [...readyQueue, ...partial]) if (stationIsMilJob(j) && !seen.has(j.id)) { seen.add(j.id); mil.push(j); }
  return {
    jobs: readyQueue.filter(j => !isPartialDelivery(j) && !stationIsMilJob(j)),
    partial: partial.filter(j => !stationIsMilJob(j)),
    'mil-jobs': mil,
    shade: stationShadeJobs(),
  };
}
// A search: the matches in his other tabs, one Go per tab (as the Jobs tab's searchElsewhereHtml).
function stationDiElsewhereHtml(sets, sq, here) {
  const hereIds = new Set(here.map(j => j.id));
  const names = { jobs: 'Ready to Deliver', partial: 'Partial Delivered', 'mil-jobs': 'MIL Jobs', shade: 'Shade Cards' };
  const btns = [];
  for (const k of ['jobs', 'partial', 'mil-jobs', 'shade']) {
    if (k === stationReadyView) continue;
    const hits = (sets[k] || []).filter(j => !hereIds.has(j.id) && stationJobMatches(j, sq));
    if (!hits.length) continue;
    const what = hits.length === 1 ? `#${hits[0].id} is in <b>${names[k]}</b>` : `${hits.length} in <b>${names[k]}</b>`;
    btns.push(`<button type="button" class="btn btn-sm" onclick="stationReadyView = '${k}'; stationRender()" style="font-weight:600;">${what} - Go</button>`);
  }
  if (!btns.length) return '';
  return `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;margin:0 16px 8px;background:#f8fafc;border:1px dashed #93c5fd;border-radius:8px;font-size:12.5px;color:var(--text2);">
      <span>${here.length ? 'Also found in:' : 'Not in this tab - found in:'}</span>${btns.join('')}</div>`;
}
// MIL Jobs tab: a tile per MIL group (its READY / IN PROCESS / DELIVERED, as the Jobs tab's group tile); View Jobs
// opens its jobs here, each the usual tile (Record Delivery, the pills). A search opens the groups it matched in.
const stationMilOpen = new Set();
function stationMilToggle(key) { if (stationMilOpen.has(key)) stationMilOpen.delete(key); else stationMilOpen.add(key); stationRender(); }
function stationMilGroupsHtml(list, rowOf, searching) {
  const groups = new Map();
  for (const j of list) { const k = j.stock_group_name || ('g' + j.group_job_id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); }
  return [...groups.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([k, mine]) => {
    const all = (jobs || []).filter(j => j && !j.deleted_at && (j.stock_group_name ? j.stock_group_name === mine[0].stock_group_name : j.group_job_id === mine[0].group_job_id));
    const stats = groupStats(all.length ? all : mine);
    const open = searching || stationMilOpen.has(k);
    const keyJs = esc(JSON.stringify(k));
    return `<div class="station-job" style="display:block;cursor:default;border-left-color:#7c3aed;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="mil-sign">MIL</span>
          <div style="flex:1;min-width:200px;"><div class="sj-name">${esc(mine[0].stock_group_name || mine[0].name || '')}</div>
            <div class="sj-sub">${esc(mine[0].client || '')} &middot; ${mine.length} job${mine.length === 1 ? '' : 's'} at Ready / partly delivered${all.length > mine.length ? ` &middot; ${all.length} in the MIL` : ''}</div>
            <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;">${groupStatChipsHtml(stats)}</div></div>
          <button type="button" class="btn btn-sm bf-main" onclick="stationMilToggle(${keyJs})" style="font-weight:700;">${open ? 'Hide Jobs' : 'View Jobs'} (${mine.length})</button>
        </div>
        ${open ? `<div style="margin-top:10px;padding-left:10px;border-left:3px solid #ddd6fe;">${mine.map(rowOf).join('')}</div>` : ''}
      </div>`;
  }).join('');
}
// Dispatch's Shade Cards tab (owner, 2026-12-22): every open shade card job at any stage, as its copies go out for
// approval before the job is Ready - the ones not delivered yet first.
function stationShadeJobs() {
  const sent = j => shadeDeliveriesOf(j).length ? 1 : 0;
  return (jobs || []).filter(j => j && j.is_shade_card && !j.deleted_at && (!isDone(j) || isShadePending(j)) && !isNewJob(j) && !isBlocked(j)).sort((a, b) => sent(a) - sent(b) || b.id - a.id);
}
function stationPartialJobs() {
  return (jobs || []).filter(j => j && !j.deleted_at && !isNewJob(j) && !isBlocked(j) && (isPartialDelivery(j) || (stationIsMilJob(j) && isCartonsLeft(j)))).sort((a, b) => b.id - a.id);
}
function stationReadyTabsHtml(active) {
  const n = stationReadyTabJobs().length, np = stationPartialJobs().filter(j => !stationIsMilJob(j)).length;
  const count = (k, bg) => k ? ` <span style="display:inline-block;min-width:18px;padding:0 6px;margin-left:4px;border-radius:999px;background:${bg};color:#fff;font-size:11px;line-height:18px;text-align:center;">${k}</span>` : '';
  // Order (owner, 2026-11-26): Notification · Ready to Deliver · Partial Delivered · MIL Jobs · MIL Report.
  const tabs = [['ready', 'Notification' + count(n, '#dc2626'), '#16a34a'], ['jobs', 'Ready to Deliver', '#7a1f1f'], ['partial', 'Partial Delivered' + count(np, '#f59e0b'), '#c2410c'], ['mil-jobs', 'MIL Jobs', '#7c3aed'], ['shade', 'Shade Cards', '#be185d']];
  if (stationCanMilReport()) tabs.push(['mil', 'MIL Report', '#6d28d9']);
  const on = tabs.find(t => t[0] === active) || tabs[0];
  return `<div class="ctp-tabs" data-active="${on[0]}">
      <span class="ctp-tab-ind" id="ctp-tab-ind" style="background:${on[2]};"></span>
      ${tabs.map(([id, label, color]) => `<button type="button" class="ctp-tab${id === on[0] ? ' is-on' : ''}" onclick="stationReadyView = '${id}'; stationRender()" style="--tab-c:${color};">${label}</button>`).join('')}
    </div>`;
}
// The MIL Jobs Report at the Dispatch Incharge's station (owner, 2026-11-25: as QA has the Line Clearance Log) - the
// Reports table, read only: no typing into it, no jump to the Jobs tab.
function stationCanMilReport() { return stationIsDispatch() && (isSuperAdmin() || hasPerm('station_btn_mil_report')); }
function stationMilButton() { return stationCanMilReport() ? `<button class="btn" onclick="stationOpenMilReport()" style="font-weight:700;">MIL Jobs Report</button>` : ''; }
function stationOpenMilReport() { _milReadOnly = true; stationView = 'mil-report'; stationRender(); }
function stationMilBack() { _milReadOnly = false; stationView = 'queue'; stationRender(); }
function stationMilReportHtml(tabbed) {
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  const clients = [...new Set((jobs || []).filter(j => j && j.stock_group_name).map(j => j.client).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  // As a tab (owner, 2026-11-25): the station's own head and the tabs, no Back.
  const head = tabbed
    ? `<div class="station-head">
      <div><div class="station-who">${who}${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}${stationOperator.machine ? ` <span class="station-mach">${esc(stationOperator.machine)}</span>` : ''}</div><div class="station-where">${esc(stationNameOf(stationOperator.stage_index))}</div></div>
      <button class="btn station-logout" onclick="stationLogout()">Sign out</button>
    </div>
    ${stationReadyTabsHtml('mil')}`
    : `<div class="station-head">
      <div><div class="station-who" style="font-size:20px;">${who}</div><div class="station-where" style="font-size:14px;">MIL Jobs Report</div></div>
      <div style="display:flex;gap:8px;"><button class="btn" onclick="stationMilBack()">Back</button><button class="btn station-logout" onclick="stationLogout()">Sign out</button></div>
    </div>`;
  return `${head}
    <div style="padding:8px 16px 30px;">
      <div style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
        <div><div class="dash-flbl">Search (Product / Code)</div><input class="filter" type="text" value="${esc(milRptState.q)}" placeholder="e.g. norbac or 120186" oninput="milRptState.q=this.value; renderJrMil();" style="min-width:200px;"></div>
        <div><div class="dash-flbl">Ready &amp; Shipped as on</div><input class="filter" type="date" value="${jrMilAsOf()}" max="${localDateISO()}" onchange="setJrMilAsOf(this.value)"></div>
        <div><div class="dash-flbl">Company</div><select class="filter" onchange="milRptState.client=this.value; renderJrMil();"><option value="">All companies</option>${clients.map(c => `<option value="${esc(c)}"${milRptState.client === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div><div class="dash-flbl">&nbsp;</div><button class="btn btn-sm" onclick="Object.assign(milRptState, { asOf: '', q: '', client: '' }); stationRender();">Reset filters</button></div>
        <div style="margin-left:auto;"><div class="dash-flbl">&nbsp;</div><button class="btn btn-sm" onclick="printJrMil()">Print</button></div>
      </div>
      <div id="mil-content" style="font-size:12px;"></div>
    </div>`;
}
function stationReadyListHtml() {
  const stIdx = stationOperator.stage_index;
  const list = stationReadyTabJobs();
  const writes = stationWritesReady();
  const rows = list.length ? list.map(j => {
    const partial = isPartialReady(j);
    const at = readyNotiAt(j);
    const tag = partial
      ? `<span class="sj-pending-badge" style="background:#fef3c7;color:#92400e;">Partial Ready &middot; ${earlyReadyTotal(j).toLocaleString()} at ${esc(STAGES[j.stage_index || 0] || '')}</span>`
      : `<span class="sj-pending-badge" style="background:#dcfce7;color:#166534;">Ready${at ? ' &middot; ' + esc(fmtDMYT12(new Date(at))) : ''}</span>`;
    // The Dispatch alone (owner, 2026-12-23): a heads-up - Seen takes it off the list; tapping opens Record Delivery.
    const seen = writes ? '' : `<span role="button" tabindex="0" class="btn btn-sm" onclick="event.stopPropagation();stationSeenReady(${j.id})" title="Seen - take it off the Notification list" style="font-weight:700;border-color:#16a34a;color:#166534;">&#10003; Seen</span>`;
    return `
    <button class="station-job" onclick="stationOpenJob(${j.id})" title="${writes ? 'Open its Ready to Deliver screen - write or check the Ready qty and save' : 'Open its Record Delivery'}">
      <div class="station-job-number"><div class="sj-id">#${j.id}</div>${(j.stock_group_name || j.group_job_id) ? '<span class="mil-sign">MIL</span>' : ''}</div>
      <div class="sj-main">
        <div class="sj-name">${esc(j.name)} ${tag}</div>
        <div class="sj-sub">${j.client ? esc(j.client) : ''}${j.size ? ' · ' + esc(j.size) : ''}</div>
      </div>
      ${seen}
      <div class="sj-go">›</div>
    </button>`;
  }).join('') : `<div class="empty">${writes ? 'Nothing to check - every Ready job is checked.' : 'No new Ready jobs.'}</div>`;
  return `
    <div class="station-head">
      <div><div class="station-who">${esc((stationPerson && stationPerson.name) || stationOperator.name)}${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}${stationOperator.machine ? ` <span class="station-mach">${esc(stationOperator.machine)}</span>` : ''}</div><div class="station-where">${esc(stationNameOf(stIdx))}</div></div>
      <button class="btn station-logout" onclick="stationLogout()">Sign out</button>
    </div>
    ${stationReadyTabsHtml('ready')}
    <div style="padding:8px 16px 0;font-size:12.5px;color:var(--text2);">${writes ? 'Jobs that got Ready or Partial Ready - open one, write or check its Ready qty and save.' : 'Jobs that got Ready or Partial Ready - press Seen to take one off the list (a delivery takes it off too).'}</div>
    <div class="station-queue">${rows}</div>`;
}
async function stationSeenReady(id) {
  if (!stationOperator) return;
  showSaving(true);
  try {
    const body = { pin: stationOperator.pin };
    if (stationPerson && stationPerson.name) body.person_name = stationPerson.name;
    const updated = await api('POST', `/api/jobs/${id}/station-seen`, body);
    jobs = jobs.map(x => x.id === id ? { ...x, ...updated } : x);
    stationRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

function stationQueueHtml() {
  const both = stationIsBoth();
  const stIdx = both ? 3 : stationOperator.stage_index;
  // Only the Dispatch has the tabs (owner, 2026-12-23); the Ready to Deliver station has the jobs at Ready.
  const dispatch = stIdx === STAGES.length - 2 && stationIsDispatch();
  if (dispatch && stationReadyView === 'ready') return stationReadyListHtml();
  if (dispatch && stationReadyView === 'mil' && stationCanMilReport()) return stationMilReportHtml(true);
  const stageName = both ? 'Embellishment / Coating or Die Cutting' : (stationNameOf(stIdx) || ('Stage ' + stIdx));
  const myFinishes = (stIdx === 2 || both) ? allowedFinishesForOperator(stationOperator) : null;
  // Jobs currently sitting at this operator's stage, ready to work — PLUS
  // jobs still officially sitting at an earlier stage once that earlier
  // stage already has some qty recorded (checked against whichever stage
  // sits immediately before this queue's own — see stageDoneQty()). That
  // lets each stage reveal ready work to the next one right away instead
  // of waiting for someone to formally advance the job: once Die Cutting
  // has logged some sheets, Sort already sees the job; once Sort has
  // logged some, Pasting sees it too, and so on — same idea as Pasting's
  // own partial-ready qty already revealing early to Ready to Deliver,
  // just generalized to every stage. The server enforces the identical
  // rule (see the peek block in /api/jobs/:id/station-update) so this is
  // purely what's shown here, never a way to bypass real scope.
  const stageQueue = (stIdx) => {
  let queue = jobs.filter(j => {
    if (isDone(j) || isBlocked(j) || isNewJob(j) || isInDesign(j)) return false;   // with Design: not CTP's yet (2026-12-03)
    const si = j.stage_index || 0;
    if (si === stIdx) return true;
    return si < stIdx && stageDoneQty(j, stIdx - 1) > 0;
  });
  if (stIdx === 2 && myFinishes && myFinishes.size) {
    // Show a job only while it has a PENDING finish this machine can do.
    // Once the machine records its coating, that finish drops out of
    // pendingForMe and the job disappears from this machine — a UV job
    // stops showing to the UV machine after UV is done, and an Emboss
    // job only ever shows to the Emboss machine.
    //
    // Exception: a job that's at Coatings with NO planned coatings at
    // all (typically because the PM manually moved it back from a later
    // stage) would otherwise be orphaned — no coatings machine picks it
    // up because no coating is pending. Show those to every coatings
    // operator so someone can move them onward.
    // Same treatment when planned coatings EXIST but every one has
    // already been recorded (info.pending empty): the job is stuck at
    // Coatings because nobody pressed "Done — send to Die Cutting",
    // and hiding it from every machine leaves it invisible until an
    // admin notices. Owner report: job E-130 had UV+Emboss both
    // recorded but was never advanced, and no operator could see it
    // in any queue to move it on.
    queue = queue.filter(j => {
      const plannedCount = Array.isArray(j.coatings) ? j.coatings.filter(Boolean).length : 0;
      if (plannedCount === 0) return true;
      const info = jobCoatingsState(j, myFinishes);
      if (info.pending.length === 0) return true;   // all recorded, needs advancing
      return info.pendingForMe.length > 0;
    });
  }
  return queue;
  };
  let queue = both
    ? (() => { const ids = new Set([...stageQueue(2), ...stageQueue(3)].map(j => j.id)); return jobs.filter(j => ids.has(j.id)); })()
    : stageQueue(stIdx);
  queue = queue.reverse();
  // Dispatch Incharge (owner, 2026-11-25): Ready to Deliver = the jobs waiting with nothing shipped short; Partial
  // Delivered = every partly delivered job (also one past Ready with cartons still owed).
  // MIL jobs have their own tab (owner, 2026-11-25).
  let diSets = null;
  if (dispatch) { diSets = stationDiTabSets(queue); queue = diSets[stationReadyView] || diSets.jobs; }
  const milView = !!diSets && stationReadyView === 'mil-jobs';
  // Job No. tab: the same queue, narrowed to one job number. Numbers only -
  // the operator is holding a printed job card and typing the number off it,
  // and a numeric keypad is far quicker on a tablet than a full keyboard.
  // Scope is unchanged: this searches what the operator can already work on,
  // so it cannot open a job their stage has no business in.
  // Search tab: the same queue, narrowed by job name, company, job number
  // or item code (stationJobMatches - same rules as the Jobs tab). Scope is
  // unchanged: it searches what the operator can already work on, so it
  // cannot open a job their stage has no business in.
  // Search bar (owner, 2026-10-14 - it was a separate Search tab): typing
  // narrows this queue; empty shows the whole queue.
  const sq = String(stationQueueSearch || '').trim();
  const searching = !!sq;
  if (searching) queue = queue.filter(j => stationJobMatches(j, sq));
  // A real job that is not in this queue would otherwise look like a broken
  // search, so say where it actually is. Read-only: no way in from here.
  const elsewhereAll = (searching && sq && !queue.length) ? jobs.filter(j => stationJobMatches(j, sq)) : [];
  const diElsewhere = (diSets && searching) ? stationDiElsewhereHtml(diSets, sq, queue) : '';
  const elsewhere = elsewhereAll.length === 1 ? elsewhereAll[0] : null;
  const emptyMsg = !searching
    ? (dispatch && stationReadyView === 'partial' ? 'No partly delivered jobs.' : milView ? 'No MIL jobs at Ready or partly delivered.' : diSets && stationReadyView === 'shade' ? 'No open shade card jobs.' : `Nothing waiting at ${esc(stageName)} right now.`)
    : !sq
      ? 'Type a job number, name or item code.'
      : elsewhere
        ? `Job #${elsewhere.id} \u2014 ${esc(elsewhere.name || '')} \u2014 is not in your queue. It is at ${esc(STAGES[elsewhere.stage_index || 0] || '')}.`
        : elsewhereAll.length
          ? `${elsewhereAll.length} jobs match "${esc(sq)}", none of them in your queue.`
          : `No job matches "${esc(sq)}" in your queue.`;
  const rowOf = j => {
    // Unheard notes get a loud badge so the operator opens that job first.
    const notes = stationNotes.filter(n => n.job_id === j.id);
    const unheard = notes.filter(n => !n.heard_at);
    const noteBadge = notes.length
      ? `<span class="sj-note-badge">${notes.some(n => n.kind === 'voice') ? 'Voice' : 'Message'} ${unheard.length ? unheard.length + ' new' : notes.length}</span>`
      : '';
    const pending = isPendingIssuance(j);
    const pendingBadge = pending ? `<span class="sj-pending-badge sj-pending-stock">&#8987; Pending Stock</span>` : '';
    // Peeked-forward job — officially still at an earlier stage, showing
    // here early because that earlier stage already has some qty done.
    // Without this, a job with nothing yet entered at MY stage would look
    // like a mistake sitting in my queue.
    const jSi = j.stage_index || 0;
    const peekBadge = jSi < stIdx && !(both && jSi === 2)
      ? `<span class="sj-pending-badge" title="Officially still at ${esc(STAGES[jSi] || 'an earlier stage')} — showing early because it already has some qty done there">&#8618; from ${esc(STAGES[jSi] || 'earlier')}</span>`
      : '';
    // At Coatings, show the pending coatings the OPERATOR can do (in solid
    // colour) plus any other pending coatings that belong to the other
    // section (dimmed) — so the floor knows the full picture.
    let finishBadges = '';
    if (stIdx === 2 || (both && jSi <= 2)) {
      const info = jobCoatingsState(j, myFinishes);
      const mine = new Set(info.pendingForMe);
      finishBadges = info.pending.map(c => {
        const cls = mine.has(c) ? 'sj-finish-badge' : 'sj-finish-badge sj-finish-badge--other';
        return `<span class="${cls}">${esc(c)}</span>`;
      }).join(' ');
    }
    // Ready to Deliver (Production Office, owner 2026-11-24): the stage pills - Delivered sends the job on - and
    // Record Delivery (the delivery fields only).
    const readyRow = dispatch && (isSuperAdmin() || hasPerm('station_btn_deliver'))
      ? `<div class="pipeline" style="flex-basis:100%;flex-wrap:wrap;row-gap:6px;overflow:visible;margin-top:8px;align-items:center;" onclick="event.stopPropagation()">${stationReadyPipelineHtml(j)}
          <span style="margin-left:auto;display:inline-flex;gap:8px;flex-wrap:wrap;">${shadeDeliveryBtnHtml(j, `stationOpenDeliver(${j.id}, true)`, 'span')}
          ${isShadeOnly(j) || !canDeliverNow(j) || (isDone(j) && !isCartonsLeft(j)) ? '' : `<span role="button" tabindex="0" class="btn btn-sm bf-delivery" style="font-weight:700;" onclick="event.stopPropagation();stationOpenDeliver(${j.id})" title="Record a delivery of this job">Record Delivery</span>`}</span></div>`
      : '';
    return `
    <button class="station-job${pending ? ' is-pending' : ''}" onclick="${diSets && stationReadyView === 'shade' && jSi < stIdx ? `stationOpenDeliver(${j.id}, true)` : `stationOpenJob(${j.id})`}"${readyRow ? ' style="flex-wrap:wrap;"' : ''}>
      <div class="station-job-number">
        <div class="sj-id">#${j.id}</div>
        ${(j.stock_group_name || j.group_job_id) ? '<span class="mil-sign">MIL</span>' : ''}
        ${j.is_shade_card ? '<span class="shade-card-sign">Shade Card</span>' : ''}
      </div>
      <div class="sj-main">
        <div class="sj-name">${esc(j.name)} ${pendingBadge}${peekBadge}${noteBadge}${dispatch ? diCheckHtml(j) + (isPmChecked(j) ? '<span class="pm-check is-on" style="cursor:default;" title="In Billing">Bill</span>' : '') : ''}</div>
        <div class="sj-sub">${j.client?esc(j.client):''}${j.size?' · '+esc(j.size):''}${j.sheets?' · '+esc(j.sheets)+' sheets':''}</div>
        ${finishBadges ? `<div class="sj-finishes" style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">${finishBadges}</div>` : ''}
        ${dispatch ? deliveryPendingBadgeHtml(j) + stationDiDetailsHtml(j) : stIdx === STAGES.length - 2 ? stationDiDetailsHtml(j) : ''}
      </div>
      <div class="sj-go">›</div>
      ${readyRow}
    </button>`;
  };
  const rows = queue.length ? (milView ? stationMilGroupsHtml(queue, rowOf, searching) : queue.map(rowOf).join('')) : `<div class="empty">${emptyMsg}</div>`;
  // Full keyboard (names and item codes have letters); big for a tablet.
  const searchBox = stationSearchBarHtml('station-queue-search-input', stationQueueSearch, '\u{1F50D} Search job no., name or item code\u2026', 'stationQueueSearchInput(this.value)', 'stationQueueClearSearch()');
  return `
    <div class="station-head">
      <div><div class="station-who">${esc((stationPerson && stationPerson.name) || stationOperator.name)}${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}${stationOperator.machine ? ` <span class="station-mach">${esc(stationOperator.machine)}</span>` : ''}</div><div class="station-where">${esc(stageName)}</div></div>
      <button class="btn station-logout" onclick="stationLogout()">Sign out</button>
    </div>
    ${stIdx === 0 ? stationCtpTabsHtml('jobs') : ''}
    ${dispatch ? stationReadyTabsHtml(['partial', 'mil-jobs', 'shade'].includes(stationReadyView) ? stationReadyView : 'jobs') : ''}
    ${searchBox}
    ${diElsewhere}
    <div class="station-queue">${rows}</div>`;
}
