// ── Station terminal (shop-floor kiosk) ──────────────────────
// Which production numbers each stage records. Keys match PARTICULARS_ROWS;
// the station writes the value into that row's `quantity` subfield.
const STATION_STAGE_FIELDS = {
  // CTP Plate Making: operator confirms shade card was made (checkbox),
  // and records the number of colors + plates. Job Card reads these
  // straight from particulars, same as any other stage.
  0: [
    { key: 'shade_card',   label: 'Shade Card', type: 'checkbox' },
    { key: 'no_shade_card', label: 'No Shade Card', type: 'checkbox' },   // owner, 2026-12-28
    { key: 'artworks_matter_approval', label: 'Artworks & Matter Approval', type: 'checkbox' },   // owner, 2026-12-28 - as the Shade Card
    { key: 'inside_leaflet', label: 'Inside Leaflet', type: 'checkbox' },
    { key: 'e_leaflet',    label: 'E-Leaflet', type: 'checkbox' },        // owner, 2026-12-28 - no plate
    { key: 'no_of_colors', label: 'No. of Colors' },
    { key: 'plates',       label: 'Plates' },
  ],
  1: [{ key: 'printed_sheets_qty', label: 'Printed Sheets Qty' }, { key: 'printed_waste_sheets', label: 'Printed Waste Sheets' }],
  // Stage 2 (Coatings): two round-tripping fields exactly like Printing —
  // sheets + waste — plus the per-coating picker built below. Both fields
  // use entries[] so they survive re-render, multi-pass "+", and reload.
  // uv_waste_sheets doubles as the job card's "Coating Waste Sheets" row.
  2: [{ key: 'coating_sheets_qty', label: 'Coating Sheets Qty' }, { key: 'uv_waste_sheets', label: 'Waste Sheets' }],
  3: [{ key: 'die_cutting_sheets', label: 'Die Cutting Sheets' }, { key: 'die_cutting_waste', label: 'Die Cutting Waste' }],
  4: [{ key: 'sorted_cartons_qty', label: 'Sorted Cartons Qty' }, { key: 'sorted_cartons_waste', label: 'Sorted Cartons Waste' }],
  // Pasting also gets ONE extra field — Cartons / Packets — writing into
  // ready_packets_qty (the SAME key Ready to Deliver / QC's Packets /
  // Cartons input uses), NOT into delivered_cartons_qty. Earlier version
  // of this mapped to delivered_cartons_qty which is Ready CARTONS Qty --
  // so the number a Pasting operator entered under "Packets / Cartons"
  // ended up in QC's Ready Cartons Qty column, off by an entire concept.
  // delivered_cartons_qty is still auto-filled from pasted_cartons_qty
  // when the job advances Pasting -> Ready (see server-side auto-copy).
  5: [
    { key: 'pasted_cartons_qty', label: 'Pasted Cartons Qty' },
    { key: 'pasting_waste_qty', label: 'Pasting Waste Qty' },
    { key: 'ready_packets_qty', label: 'Carton Shipper', type: 'shipper' },
    { key: 'loose_shipper_qty', label: 'Loose Carton Shipper', type: 'shipper' },
  ],
  // Ready to Deliver has TWO inputs — Ready Cartons Qty AND
  // Packets/Cartons. Both are saved to particulars separately; the
  // job card joins them for display as "<cartons> | <packets>" on
  // the "Ready to Delivery Qty" row.
  6: [
    { key: 'delivered_cartons_qty', label: 'Ready Cartons Qty' },
    { key: 'ready_packets_qty',     label: 'Carton Shipper', type: 'shipper' },
    { key: 'loose_shipper_qty',     label: 'Loose Carton Shipper', type: 'shipper' },
  ],
};
// Coatings (stage 2) fields are the coating's being entered (see stationActiveFinish): its section's sheets and waste
// rows, showing only its own entries. No coating to go by: the section of the machine's role.
function stationCoatingsFields(operator, job, finish) {
  const roles = rolesOfOperator(operator);
  const sec = coatSectionOf(finish) || COAT_SECTIONS[roles.includes('embellish') && !roles.includes('coatings') ? 1 : 0];
  const name = finish || coatSectionFinishes(job, sec).join(' + ') || sec.generic;
  return [
    { key: sec.sheets, label: `${name} Sheets Qty` },
    { key: sec.waste,  label: `${name} Waste Sheets` },
  ];
}
// The coating the Station form is on: the job card row's (green dot), the one picked under "Which coating", else the
// first still pending for this machine, else the only one of its role on the job ('' = none to go by).
let stationFinish = '';
function stationActiveFinish(j) {
  if (!stationOperator || stationOperator.stage_index !== 2 || !j) return '';
  if (stationOperator.viaJobCard) return stationOperator.finish || '';
  const mine = allowedFinishesForOperator(stationOperator);
  const doable = jobCoatingsState(j, mine).pendingForMe;
  if (doable.length) return doable.includes(stationFinish) ? stationFinish : doable[0];
  const planned = (Array.isArray(j.coatings) ? j.coatings : []).filter(c => mine.has(c));
  return planned.length === 1 ? planned[0] : '';
}
// The entries of a stage field this Station form shows, by their place in the saved list. At Coatings: the coating
// being entered, and only the machines of the same section (an entry with no machine shows to all; admin / PM see all).
// The form and its save both use this, so a hidden entry always goes back as it was.
function stationVisibleIdxs(j, key, stIdx, finish) {
  const row = j.particulars && j.particulars[key];
  const ent = row && row.entries;
  if (!Array.isArray(ent)) return null;
  const all = ent.map((e, i) => i);
  if (stIdx !== 2) return all;
  const sec = COAT_SECTIONS.find(x => x.sheets === key || x.waste === key);
  const of = finish && sec && coatSectionFinishes(j, sec).includes(finish) ? coatEntryFinishes(j, sec, key) : null;
  const bypass = isAdmin() || isProductionManager();
  const myRoles = new Set(rolesOfOperator(stationOperator));
  return all.filter(i => {
    if (of && of[i] !== finish) return false;
    const e = ent[i];
    if (bypass || !e || !e.machine || e.machine === (stationOperator.machine || '')) return true;
    const entryOp = findMachineForRoleCheck(e.machine);
    return !entryOp || rolesOfOperator(entryOp).some(r => myRoles.has(r));
  });
}
const stationSavedPasses = (j, fields, stIdx, finish) => Math.max(0, ...fields.map(f => (stationVisibleIdxs(j, f.key, stIdx, finish) || []).length));
// Another coating picked: its own entries show; numbers typed but not saved yet go along.
function stationPickFinish(finish) {
  const j = jobs.find(x => x.id === stationJobId);
  if (!j) return;
  const was = stationActiveFinish(j), from = stationCoatingsFields(stationOperator, j, was), to = stationCoatingsFields(stationOperator, j, finish);
  const n = stationSavedPasses(j, from, 2, was), at = stationSavedPasses(j, to, 2, finish);
  const typed = {};
  let extra = 0;
  from.forEach((f, x) => {
    for (let p = n; p < stationPassCount; p++) {
      const el = document.getElementById(`sf-${f.key}-p${p}`);
      if (el && el.value.trim()) { typed[`sf-${to[x].key}-p${at + p - n}`] = el.value; extra = Math.max(extra, p - n + 1); }
    }
  });
  const note = (document.getElementById('sn-text') || {}).value || '';
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // else its box is kept as it is (renderKeepingFocus)
  stationFinish = finish;
  stationDraftValues = typed;
  stationPassCount = Math.max(1, at + extra);
  stationJobPassKey = j.id;
  stationRender();
  const t = document.getElementById('sn-text');
  if (t && note) t.value = note;
}

// Maps a production stage index to the particulars key holding how much
// qty has cleared that stage — mirrors STAGE_QTY_FIELD in server.js
// exactly. Stage 0 (CTP) is deliberately absent: plate-making is
// all-or-nothing, there's no partial qty to peek on.
const STAGE_QTY_FIELD = {
  1: 'printed_sheets_qty',
  2: 'coating_sheets_qty',
  3: 'die_cutting_sheets',
  4: 'sorted_cartons_qty',
  5: 'pasted_cartons_qty',
};
// Sums one stage's recorded qty for a job — entries[] (station
// submissions) if present, else the admin-edited pipe-joined quantity
// string. Same parsing pattern as pastedCartonsTotal()/readyCartonsTotal().
function stageDoneQty(j, stageIdx) {
  const key = STAGE_QTY_FIELD[stageIdx];
  if (!key || !j) return 0;
  const sumRow = (row) => {
    if (!row) return 0;
    if (Array.isArray(row.entries) && row.entries.length) {
      return row.entries.reduce((a, e) => a + parseQtyMult((e && e.qty) || '').total, 0);
    }
    return String(row.quantity || '').split('|').reduce((a, s) => a + parseQtyMult(s).total, 0);
  };
  const own = sumRow(j.particulars && j.particulars[key]);
  if (own > 0 || stageIdx !== 4) return own;
  // Sorting (stage 4) is done by hand — no automated counter yet, so
  // operators only ever log Sorted Cartons Waste, never a real Qty.
  // Without this, stageDoneQty() always read 0 for Sorting and Pasting
  // could never peek a job early no matter how much had actually been
  // sorted. Only used as a >0 "has some work happened here" gate (see
  // the peek check below), never displayed as a literal quantity, so
  // falling back to waste here doesn't misrepresent anything on screen.
  return sumRow(j.particulars && j.particulars.sorted_cartons_waste);
}

let stationOperator = null;   // the MACHINE (id, name=machine, pin, persons[], stage_indices, roles) once PIN-verified
let stationPerson   = null;   // picked person from stationOperator.persons — { name, name_ur }
let stationPersonPickView = 'own'; // 'own' = machine's own roster, 'custom' = roster from all machines
let stationCustomPersons = null;   // lazy-loaded list for the Custom picker — [{ name, name_ur, machine }]
// Multi-pass state — drives the per-day "+" button on numeric stage
// fields. stationPassCount is how many input rows to render for the
// current job; stationJobPassKey tracks which job that count belongs
// to so opening a different job resets to its own existing entries.
let stationPassCount = 1;
let stationJobPassKey = null;
// Unsaved keystrokes in station-field inputs (keyed by DOM id). Clicking
// "+ add pass" / "- remove pass" re-renders the whole panel from scratch,
// which would otherwise wipe anything the operator typed but hasn't saved
// yet (fields like Waste Sheets have no server-backed value to restore
// from). Snapshot before re-render, replay into the new markup after.
let stationDraftValues = {};
// Printing stage only: per-pass "this qty was printed Nx" multiplier
// (2/3/4/5). Keyed by passIdx; undefined/1 = plain single entry. Reset
// whenever the pass count/job resets, same lifecycle as stationDraftValues.
let stationPrintMult = {};
let stationPinBuf   = '';     // digits entered on the PIN pad
let stationView     = 'pin';  // 'pin' | 'queue' | 'update' | 'papercut' | 'qa' | ...
// Line Clearance (QA) screen state + the tablet's own access while a QC / QA PIN is in (owner, 2026-11-11).
let stationQa = null;          // the entry being typed
let stationQaRecent = null;    // latest saved entries
let stationQaMachines = [];    // machine names to pick from while typing
let stationQaCompanies = [];   // every company on a job card - QA picks a manual job's from it
let stationQaWaiting = null, _stationQaWaitKeys = null, _stationQaTimer = null;   // jobs waiting for line clearance (owner, 2026-11-13)
let stationQaOps = null, stationQaOpsEdit = null;                                  // today's operators
let _stationSavedPerms = null;
let stationJobId    = null;
let stationPapercutRequests = null; // Paper Cutting screen: pending offcut requests from /api/station/offcut-requests
let stationPapercutTab = 'requests';  // Paper Cutting screen tab: 'requests' | 'inventory'
let stationOffcutItems = null;         // Offcut Inventory tab: items from /api/station/offcut-items
let stationOffcutSuggestions = {};     // distinct paper types / sizes / gsms / brands / suppliers for the add form
let stationOffcutSearch = '';
let stationIdleTimer = null;
let stationNotes    = [];     // incoming notes for this station's queue (prev stage → us)
let stationRec      = null;   // active MediaRecorder while capturing a voice note
let stationRecTimer = null;   // 60s auto-stop
let stationRecBlobs = [];     // queued recordings awaiting send: [{ dataUrl, mime, duration }]
let stationRecStart = 0;
let stationRecFlushResolve = null; // promise resolver set by stationSubmit when
                                   // it needs to wait for an in-progress
                                   // recording's blob to land in the queue

// Which tab the operator's own queue screen is on, and what they have typed
// there. Cleared by stationLogout with the rest of the station state.
let stationQueueTab = 'queue';      // 'queue' | 'search'
let stationQueueSearch = '';

function enterStation() {
  stationLogout(true);  // always start fresh at the PIN pad
}

// ── Job-card Operator Entry (the green/yellow dot) ───────────
// Set while the user is at the Station because they clicked a particulars
// row's dot on a Job Card. Holds the way back; the Station shows a
// "Back to Job Card" button instead of its queue navigation.
let stationJobCardReturn = null;
async function openStationEntryFromJob(jobId, key) {
  if (!hasPerm('job_btn_operator_entry')) return;
  // A QC / QA PIN signed in at the tablet (owner, 2026-11-30): its own column allowed the dot (its access is the one
  // swapped in) - the server checks that PIN, and the QC / QA stays signed in when the entry is done.
  const kindOp = (stationOperator && _stationSavedPerms && stationOperator.pin && !stationOperator.viaJobCard) ? stationOperator : null;
  const kindBack = kindOp ? { op: kindOp, person: stationPerson } : null;
  const stageName = PARTICULARS_STAGE_MAP[key];
  const stageIdx = STAGES.indexOf(stageName);
  if (stageIdx < 0) return;
  // The row's recorded machine (first when pipe-joined) steers which
  // machine the entry acts as; coatings vs embellish is disambiguated by
  // role since both share stage 2.
  const nameEl = document.getElementById(`p-${key}-name`);
  const machineName = nameEl ? String(nameEl.value || '').split('|')[0].trim() : '';
  const coatSec = COAT_SECTIONS.find(x => x.sheets === coatRowBase(key) || x.waste === coatRowBase(key));
  const preferRole = coatSec ? coatSec.role : '';
  // The row's own coating (owner, 2026-12-23): its entries only, and a new one is saved as that coating.
  const coatFins = coatSec ? coatSectionFinishes(jobs.find(x => x.id === jobId), coatSec) : [];
  const rowFinish = COAT_ROW_INFO[key] ? COAT_ROW_INFO[key].finish : (coatFins.length === 1 ? coatFins[0] : '');
  showSaving(true);
  try {
    const machine = await api('POST', '/api/station/job-card-context',
      { stage_index: stageIdx, machine_name: machineName, prefer_role: preferRole, ...(kindOp ? { qa_pin: kindOp.pin } : {}) });
    const stages = (machine.stage_indices && machine.stage_indices.length) ? machine.stage_indices : [machine.stage_index];
    closeModal();
    setMode('station');                     // enterStation() wipes to the PIN pad first
    stationOperator = { ...machine, pin: null, viaJobCard: true, stage_indices: stages, machine: machine.name, stage_index: stageIdx, finish: rowFinish, qaPin: kindOp ? kindOp.pin : null };
    stationPerson = kindBack ? { name: (kindBack.person && kindBack.person.name) || kindBack.op.name } : { name: (currentUser && (currentUser.name || currentUser.email)) || 'App user' };
    stationJobCardReturn = { jobId, kindBack };
    document.body.classList.add('station-jobcard-entry');
    stationOpenJob(jobId);
  } catch (e) {
    notify(e.message || 'Could not open the station entry');
  }
  showSaving(false);
}
function stationReturnToJobCard() {
  const back = stationJobCardReturn;
  stationLogout(true);                      // clears the entry session + body class
  if (!back) return;
  // The QC / QA who tapped the dot is signed in again, with their access (owner, 2026-11-30).
  if (back.kindBack) {
    stationOperator = back.kindBack.op; stationPerson = back.kindBack.person;
    stationView = stationOpsHome();
    stationApplyKindPerms(back.kindBack.op);
    _stationLastActive = Date.now(); stationResetIdle();
  }
  setMode('jobs');
  setTimeout(() => openEdit(back.jobId), 50);
}

// Reset the inactivity timer — after 90s of no interaction, log the operator
// out so the next person must re-enter their PIN.
function stationResetIdle() {
  if (stationIdleTimer) clearTimeout(stationIdleTimer);
  // A job-card entry is the signed-in app user, not a shared tablet —
  // no 90s PIN-pad kick-out.
  if (!stationOperator || stationOperator.viaJobCard) return;
  stationIdleTimer = setTimeout(() => { if (mode === 'station') stationLogout(); else if (_stationSavedPerms) stationAwayCheck(); }, 90000);
}
// A QC / QA PIN that went to another tab (e.g. Stickers, owner 2026-11-25) keeps its access while it is used there;
// 5 minutes with no tap or key and it is signed out - the tablet's own access comes back, never left to the next one.
let _stationLastActive = Date.now();
// Any tap or key at the Station counts - in a pop-up too (owner, 2026-12-01: the CTP filling a plate Use window was signed
// out after 90 s underneath it - only taps on the station screen itself reset the timer - and Save then said "Not allowed").
if (typeof document !== 'undefined') ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => {
  _stationLastActive = Date.now();
  if (typeof mode !== 'undefined' && mode === 'station' && stationOperator) stationResetIdle();
}, true));
function stationAwayCheck() {
  if (!stationOperator || !_stationSavedPerms) return;
  if (mode === 'station') { stationResetIdle(); return; }
  if (Date.now() - _stationLastActive > 5 * 60000) { stationLogout(); return; }
  stationIdleTimer = setTimeout(stationAwayCheck, 30000);
}

function stationLogout(silent) {
  stationRestorePerms();
  if (_stationQaTimer) { clearInterval(_stationQaTimer); _stationQaTimer = null; }
  stationQaWaiting = null; _stationQaWaitKeys = null; stationQaOps = null; stationQaOpsEdit = null;
  stationQa = null; stationQaRecent = null;
  stationJobCardReturn = null;
  document.body.classList.remove('station-jobcard-entry');
  stationOperator = null;
  stationPerson = null;
  stationPersonPickView = 'own';
  stationCustomPersons = null;
  stationPinBuf = '';
  stationView = 'pin';
  stationQueueTab = 'queue';
  stationQueueSearch = '';
  stationJobId = null;
  stationPapercutRequests = null;
  stationPapercutTab = 'requests';
  stationOffcutItems = null;
  stationOffcutSearch = '';
  stationPassCount = 1;
  stationJobPassKey = null;
  stationPrintMult = {};
  stationNotes = [];
  stationNoteDrafts = {};
  stationManagerTab = 0;
  stationManagerSearch = '';
  stationClosePad();
  stationCloseQwerty();
  stationRecAbort();
  if (stationIdleTimer) { clearTimeout(stationIdleTimer); stationIdleTimer = null; }
  mgrOpsList = null;
  mgrOpsSyncTab();
  if (mode === 'mgr-operators' || mode === 'mgr-dp') setMode('station');
  if (mode === 'station') stationRender();
  if (!silent) notify('Signed out of station');
}

// ── Operators tab for the line manager (owner, 2026-10-24) ──────────
// Shows once the Manager PIN is in at the Station; every machine's operators
// can be renamed, added or removed (machines, PINs and roles stay with admin
// / PM). Log Out signs the PIN out and the tab hides again.
let mgrOpsList = null;
function mgrOpsUnlocked() {
  try { return !!(stationOperator && stationOperator.is_manager && stationOperator.pin); } catch (e) { return false; }
}
function mgrOpsSyncTab() {
  // The Operators tab is gone for the QC PIN (owner, 2026-12-23): QC only marks present / absent in Today's operators.
  const b = document.getElementById('mode-mgr-operators-btn');
  if (b) b.style.display = 'none';
  const d = document.getElementById('mode-mgr-dp-btn');
  if (d) d.style.display = mgrOpsUnlocked() ? '' : 'none';
  if (typeof syncFlowingTabIndicator === 'function') requestAnimationFrame(() => syncFlowingTabIndicator('mode-switch'));
}
async function mgrOpsLoad() {
  const el = document.getElementById('mgr-ops-root');
  if (!el) return;
  if (!mgrOpsUnlocked()) { el.innerHTML = '<div class="empty">Enter the QC PIN at the Station to manage operators.</div>'; return; }
  if (!mgrOpsList) el.innerHTML = '<div class="empty">Loading…</div>';
  try {
    mgrOpsList = await api('POST', '/api/operators/manager-roster', { pin: stationOperator.pin });
    floorPeople = await api('GET', '/api/floor-people').catch(() => floorPeople);
    mgrOpsRender();
  } catch (e) {
    el.innerHTML = `<div class="empty">Error: ${esc(e.message)}</div>`;
  }
}
// The same screen as Users > Operators (owner, 2026-11-02): the section itself moves
// in here, so search, filters and lists are one and the same. On his screen no PINs,
// and machines only take their operators.
let _opsMgrActive = false, _opsSectionHome = null;
function opsSectionGoHome() {
  const sec = document.getElementById('users-operators-section');
  if (!_opsMgrActive || !sec || !_opsSectionHome) return;
  _opsSectionHome.parent.insertBefore(sec, _opsSectionHome.next);
  sec.style.display = 'none';
  _opsMgrActive = false;
  const addBtn = document.getElementById('ops-add-btn');
  if (addBtn) addBtn.style.display = '';
}
function mgrOpsRender() {
  const el = document.getElementById('mgr-ops-root');
  if (!el || !mgrOpsList) return;
  const who = (stationPerson && stationPerson.name) || (stationOperator && stationOperator.name) || 'Manager';
  const sec = document.getElementById('users-operators-section');
  if (!sec) return;
  if (!_opsMgrActive) _opsSectionHome = { parent: sec.parentNode, next: sec.nextSibling };
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
      <div style="color:var(--text2);font-size:13px;">Signed in with the QC PIN as <b>${esc(who)}</b></div>
      <button class="btn btn-danger" onclick="mgrOpsLogout()">Log Out</button>
    </div>
    <div id="mgr-ops-slot"></div>`;
  document.getElementById('mgr-ops-slot').appendChild(sec);
  sec.style.display = '';
  _opsMgrActive = true;
  operatorsList = mgrOpsList;
  opsSyncAddBtn();
  renderOpsLists();
}
function opsSyncAddBtn() {
  const addBtn = document.getElementById('ops-add-btn');
  if (addBtn) addBtn.style.display = (_opsMgrActive && opsSubTab !== 'people') ? 'none' : '';   // machines stay with admin
}
function mgrOpsEditMachine(id) {
  const o = (mgrOpsList || []).find(x => x.id === id);
  if (!o) return;
  const persons = Array.isArray(o.persons) && o.persons.length ? o.persons : [{ name: '', name_ur: '' }];
  openModal(`<div class="modal" onclick="event.stopPropagation()" data-op-id="${o.id}">
    <h2>${esc(o.name || '(unnamed machine)')}</h2>
    <div class="mgr-op-persons" style="display:flex;flex-direction:column;gap:8px;margin:10px 0;">${persons.map((p, i) => personRowHtml(p, i)).join('')}</div>
    <button class="btn btn-sm" onclick="mgrOpsAddRow(${o.id})">+ Add Operator</button>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="mgrOpsSave(${o.id}, this)">Save</button>
    </div>
  </div>`);
}
function mgrOpsAddRow(id) {
  const wrap = document.querySelector(`[data-op-id="${id}"] .mgr-op-persons`);
  if (!wrap) return;
  wrap.insertAdjacentHTML('beforeend', personRowHtml({ name: '', name_ur: '' }, wrap.children.length));
  const rows = wrap.querySelectorAll('.op-person-name');
  if (rows.length) rows[rows.length - 1].focus();
}
async function mgrOpsSave(id, btn) {
  if (!mgrOpsUnlocked()) { notify('Enter the QC PIN at the Station first'); return; }
  const card = document.querySelector(`[data-op-id="${id}"]`);
  if (!card) return;
  const persons = [...card.querySelectorAll('.op-person-row')].map(row => ({
    name: row.querySelector('.op-person-name').value.trim(),
    name_ur: row.querySelector('.op-person-name-ur').value.trim(),
  })).filter(p => p.name);
  if (!persons.length) { notify('Add at least one operator on this machine'); return; }
  if (btn) btn.disabled = true;
  try {
    const row = await api('PUT', `/api/operators/${id}/manager-persons`, { pin: stationOperator.pin, persons, person: stationPerson && stationPerson.name });
    const k = mgrOpsList.findIndex(o => o.id === id);
    if (k >= 0) mgrOpsList[k] = { ...mgrOpsList[k], ...row };
    closeModal();
    await mgrOpsLoad();
    notify(`Saved the operators on ${row.name}`);
  } catch (e) {
    notify(e.message || 'Could not save');
    if (btn) btn.disabled = false;
  }
}
function mgrOpsLogout() { stationLogout(); }

// True on tablets / phones (coarse pointer), false on a laptop / desktop
// with a mouse. Drives whether the station inputs are readonly+on-screen-
// pad (touch) or accept native keyboard typing (laptop).
function stationIsTouchDevice() {
  return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

// Redraw a screen without touching the box being typed in (owner, 2026-12-03: at the CTP Station "the keyboard is
// getting glitches, can't type continuously"). Rebuilding the whole screen on every key also rebuilt the search box,
// so the tablet keyboard lost it mid-word - letters dropped, suggestions reset. Now, while a text box inside it has
// the focus, everything around that box is replaced and the box itself stays. Anything that does not line up the same
// way (another screen) is drawn whole as before. prep: run on the new HTML first (e.g. moving the Station tabs).
function renderKeepingFocus(container, html, prep) {
  const a = document.activeElement;
  const typing = a && container && container.contains(a) && a.id && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file|range|color)$/i.test(a.type || '')));
  if (typing) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    if (prep) prep(tmp);
    const twin = tmp.querySelector('#' + (window.CSS && CSS.escape ? CSS.escape(a.id) : a.id));
    // At each level, the child holding the box (old) and the one holding its twin (new). Their places may differ (a
    // clear × that comes and goes beside the box) - everything before and after is simply replaced.
    const branch = (kids, target) => { for (let i = 0; i < kids.length; i++) if (kids[i] === target || (kids[i].contains && kids[i].contains(target))) return i; return -1; };
    // Same layout down to the box? (checked first, so nothing is half swapped)
    const fits = (o, n) => {
      if (o === a) return n === twin;
      const bo = branch(o.childNodes, a), bn = branch(n.childNodes, twin);
      if (bo < 0 || bn < 0) return false;
      return o.childNodes[bo].nodeName === n.childNodes[bn].nodeName && fits(o.childNodes[bo], n.childNodes[bn]);
    };
    const swap = (o, n) => {
      if (o === a) return;
      const oc = [...o.childNodes], nc = [...n.childNodes];
      const bo = branch(oc, a), bn = branch(nc, twin);
      const ob = oc[bo], nb = nc[bn];
      // keep the branch, bring its attributes up to date
      if (ob !== a && ob.nodeType === 1) { for (const at of [...ob.attributes]) if (!nb.hasAttribute(at.name)) ob.removeAttribute(at.name); for (const at of [...nb.attributes]) if (ob.getAttribute(at.name) !== at.value) ob.setAttribute(at.name, at.value); }
      oc.forEach((x, i) => { if (i !== bo) o.removeChild(x); });
      nc.slice(0, bn).forEach(x => o.insertBefore(x, ob));
      const after = ob.nextSibling;
      nc.slice(bn + 1).forEach(x => o.insertBefore(x, after));
      swap(ob, nb);
    };
    if (twin && twin.tagName === a.tagName && fits(container, tmp)) {
      if (twin.placeholder !== a.placeholder) a.placeholder = twin.placeholder;
      swap(container, tmp);
      return true;
    }
  }
  container.innerHTML = html;
  if (prep) prep(container);
  return false;
}
// Put the focus back in a box only if it was lost - focusing (and moving the caret) on a box already in use broke the
// tablet keyboard's word in progress.
function refocusIfLost(id) {
  const e = document.getElementById(id);
  if (!e || document.activeElement === e) return;
  e.focus();
  try { const n = e.value.length; e.setSelectionRange(n, n); } catch (x) { /* some keyboards refuse */ }
}
function stationScreenHtml() {
  if (stationView === 'person-pick') return stationPersonPickHtml();
  if (stationView === 'stage-pick') return stationStagePickHtml();
  if (stationView === 'update' && stationJobId != null) return stationUpdateHtml();
  if (stationView === 'manager-queue') return stationManagerQueueHtml();
  if (stationView === 'papercut') return stationPapercutHtml();
  if (stationView === 'qa') return stationQaHtml();
  if (stationView === 'lc-report') return stationLcReportHtml();
  if (stationView === 'qa-ops') return stationQaOpsHtml();
  if (stationView === 'qa-pending') return stationQaPendingHtml();
  if (stationView === 'plates') return stationPlatesHtml();
  if (stationView === 'plates-damaged') return stationDamagedPlatesHtml();
  if (stationView === 'plate-store') return stationPlateStoreHtml();
  if (stationView === 'plates-process') return stationPlatesProcessHtml();
  if (stationView === 'ctp-products') return stationCtpProductsHtml();
  if (stationView === 'plates-inventory') return stationPlatesInventoryHtml();
  return stationQueueHtml();
}
// The message typed for the next stations, per job, until it is sent (2026-12-24): a redraw of the job screen - the
// product's Save / Cancel at CTP, Save numbers - wiped it, so Done went without it.
let stationNoteDrafts = {};
function stationRender() {
  const root = document.getElementById('station-root');
  if (!root) return;
  const snBox = document.getElementById('sn-text');
  if (snBox && snBox.dataset.job) stationNoteDrafts[snBox.dataset.job] = snBox.value;
  // The MIL report is read only only at the Station (its MIL Report tab, or the old full-screen view).
  _milReadOnly = stationView === 'mil-report' || (stationView === 'queue' && stationReadyView === 'mil' && !!stationOperator && stationOperator.stage_index === STAGES.length - 2);
  if (!stationOperator) { root.innerHTML = stationPinPadHtml(); return; }
  stationResetIdle();
  if (stationView === 'mil-report') { root.innerHTML = stationMilReportHtml(); setTimeout(renderJrMil, 0); return; }
  renderKeepingFocus(root, stationScreenHtml(), stationTabsIntoHead);
  if (stationRecBlobs.length && document.getElementById('sn-preview')) stationRenderRecPreview();   // the voice clips waiting to go
  if (stationView === 'plate-store') setTimeout(stationPlateStoreFill, 0);
  if (document.getElementById('ctp-tab-ind')) setTimeout(stationCtpTabsSync, 0);   // slide the CTP tab highlight
  if (document.getElementById('mil-content')) setTimeout(renderJrMil, 0);          // the Dispatch Incharge's MIL Report tab
}

// A station's tabs (CTP, Dispatch Incharge) go up into its head, just before Sign out (owner, 2026-11-26).
function stationTabsIntoHead(root) {
  const head = root && root.querySelector(':scope > .station-head'), tabs = root && root.querySelector(':scope > .ctp-tabs');
  if (!head || !tabs || !head.lastElementChild) return;
  head.classList.add('has-tabs');
  // Tabs and Sign out as one group: side by side, wrapping under the name together on a narrow screen.
  const grp = document.createElement('div');
  grp.className = 'station-head-tabs';
  const last = head.lastElementChild;
  head.insertBefore(grp, last);
  grp.appendChild(tabs);
  grp.appendChild(last);
}
// Once-on-load keydown listener so a laptop user can type the PIN on
// their physical keyboard. Digits append, Backspace clears the last
// dot, Enter submits. Only active when the station tab is showing AND
// no operator is signed in yet (the PIN pad is the screen with focus).
if (typeof window !== 'undefined' && !window._stationPinKbdInstalled) {
  window._stationPinKbdInstalled = true;
  document.addEventListener('keydown', (e) => {
    if (typeof mode === 'undefined' || mode !== 'station') return;
    if (typeof stationOperator !== 'undefined' && stationOperator) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Don't fight a focused input — let the user type freely if anything
    // accidentally has focus.
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (/^[0-9]$/.test(e.key))  { stationPinPress(e.key); e.preventDefault(); }
    else if (e.key === 'Backspace') { stationPinClear(); e.preventDefault(); }
    else if (e.key === 'Enter')     { stationPinSubmit(); e.preventDefault(); }
  });
}

function stationPinPadHtml() {
  const dots = [0,1,2].map(i => `<span class="pin-dot ${i < stationPinBuf.length ? 'filled' : ''}"></span>`).join('');
  const keys = ['1','2','3','4','5','6','7','8','9','clear','0','enter'].map(k => {
    if (k === 'clear') return `<button class="pin-key pin-fn" onclick="stationPinClear()">⌫</button>`;
    if (k === 'enter') return `<button class="pin-key pin-fn" onclick="stationPinSubmit()">↵</button>`;
    return `<button class="pin-key" onclick="stationPinPress('${k}')">${k}</button>`;
  }).join('');
  return `
    <div class="station-pin">
      <div class="station-title">Station Terminal</div>
      <div class="station-hint">Enter your 3-digit PIN to begin</div>
      <div class="pin-dots">${dots}</div>
      <div class="pin-grid">${keys}</div>
    </div>`;
}
function stationPinPress(d) {
  if (stationPinBuf.length >= 3) return;
  stationPinBuf += d;
  stationRender();
  if (stationPinBuf.length === 3) setTimeout(stationPinSubmit, 120);
}
function stationPinClear() { stationPinBuf = stationPinBuf.slice(0, -1); stationRender(); }
async function stationPinSubmit() {
  if (stationPinBuf.length !== 3) return;
  const pin = stationPinBuf;
  try {
    const machine = await api('POST', '/api/operators/verify', { pin });
    const stages = (machine.stage_indices && machine.stage_indices.length) ? machine.stage_indices : [machine.stage_index];
    const persons = Array.isArray(machine.persons) ? machine.persons : [];
    // Bind the machine to stationOperator (name = machine name; persons[] is
    // the people on this machine). Person + stage get picked next.
    stationOperator = { ...machine, pin, stage_indices: stages, machine: machine.name };
    stationApplyKindPerms(machine);   // QC / QA: their own Operator column
    stationPerson = persons.length === 1 ? persons[0] : null;
    mgrOpsSyncTab();
    if (!stationPerson) { stationView = 'person-pick'; stationRender(); return; }
    // Manager PIN — skip the single-stage pick entirely, land on the
    // all-stages/search screen instead.
    if (stationOperator.is_manager) {
      stationView = 'manager-queue';
      await loadJobsForStation();
      stationRender();
      return;
    }
    if (await stationRoutePapercut()) return;
    if (stationBothOnlyChoice()) { stationOperator.both = true; stationOperator.stage_index = 3; }
  else if (stationLacquerOnlyChoice()) stationOperator.stage_index = 1;
    else if (stages.length > 1) { stationView = 'stage-pick'; stationRender(); return; }
    else stationOperator.stage_index = stages[0];
    stationView = 'queue';
    await loadJobsForStation();
    stationRender();
    // Notes are nice-to-have for queue badges, not blocking — fetch them
    // after the queue is on screen and re-render once they land.
    stationLoadNotes().then(() => { if (stationView === 'queue') stationRender(); });
  } catch (e) {
    stationPinBuf = '';
    const root = document.getElementById('station-root');
    if (root) { root.innerHTML = stationPinPadHtml(); root.querySelector('.station-pin')?.classList.add('shake'); }
    notify(e.message || 'PIN not recognized');
  }
}

// After PIN: pick which person on this machine is signing in. Single-person
// machines skip this step and go straight to the stage picker (or queue).
async function stationPickPerson(idx) {
  if (!stationOperator) return;
  const persons = Array.isArray(stationOperator.persons) ? stationOperator.persons : [];
  const p = persons[idx];
  if (!p) return;
  stationPerson = p;
  if (stationOperator.is_manager) {
    stationView = 'manager-queue';
    await loadJobsForStation();
    stationRender();
    return;
  }
  if (await stationRoutePapercut()) return;
  const stages = stationOperator.stage_indices || [stationOperator.stage_index];
  if (stationBothOnlyChoice()) { stationOperator.both = true; stationOperator.stage_index = 3; }
  else if (stationLacquerOnlyChoice()) stationOperator.stage_index = 1;
  else if (stages.length > 1) { stationView = 'stage-pick'; stationRender(); return; }
  else stationOperator.stage_index = stages[0];
  stationView = 'queue';
  await loadJobs();
  await stationLoadNotes();
  stationRender();
}

function stationPersonPickHtml() {
  // 'custom' view replaces the regular machine list with every active
  // operator across all machines, for when someone is filling in on a
  // machine that isn't theirs.
  if (stationPersonPickView === 'custom') return stationCustomPersonPickHtml();
  const persons = Array.isArray(stationOperator.persons) ? stationOperator.persons : [];
  const buttons = persons.map((p, i) => `
    <button class="station-job" onclick="stationPickPerson(${i})" style="text-align:left;">
      <div class="sj-id">${i + 1}</div>
      <div class="sj-main">
        <div class="sj-name">${esc(p.name || '')}${personCodeTag(p.name)}${p.name_ur ? ` <span class="urdu" dir="rtl" lang="ur" style="margin-left:8px;font-weight:600;">${esc(p.name_ur)}</span>` : ''}</div>
      </div>
    </button>`).join('');
  return `<div class="station-shell">
    <div class="station-topbar">
      <div class="station-who"><span class="station-mach">${esc(stationOperator.machine || stationOperator.name || '')}</span></div>
      <button class="btn btn-sm" onclick="stationLogout()">Sign out</button>
    </div>
    <div style="padding:18px;">
      <h2 style="margin:0 0 12px 0;">Who is signing in?</h2>
      <div style="display:grid;gap:10px;">${buttons}</div>
      <button class="station-custom-btn" onclick="stationOpenCustomPersonPicker()">Custom · someone else</button>
    </div>
  </div>`;
}

function stationCustomPersonPickHtml() {
  const list = stationCustomPersons || [];
  const rows = list.length
    ? list.map((p, i) => `
        <button class="station-job" onclick="stationPickCustomPerson(${i})" style="text-align:left;">
          <div class="sj-id">${i + 1}</div>
          <div class="sj-main">
            <div class="sj-name">${esc(p.name || '')}${personCodeTag(p.name)}${p.name_ur ? ` <span class="urdu" dir="rtl" lang="ur" style="margin-left:8px;font-weight:600;">${esc(p.name_ur)}</span>` : ''}</div>
            <div class="sj-sub">usually at ${esc(p.machine || '—')}</div>
          </div>
        </button>`).join('')
    : `<div class="empty">Loading…</div>`;
  return `<div class="station-shell">
    <div class="station-topbar">
      <div class="station-who"><span class="station-mach">${esc(stationOperator.machine || stationOperator.name || '')}</span></div>
      <button class="btn btn-sm" onclick="stationLogout()">Sign out</button>
    </div>
    <div style="padding:18px;">
      <h2 style="margin:0 0 12px 0;">Pick any operator</h2>
      <div style="display:grid;gap:10px;">${rows}</div>
      <button class="btn btn-sm" style="margin-top:14px;" onclick="stationBackToOwnPersons()">‹ Back</button>
    </div>
  </div>`;
}

async function stationOpenCustomPersonPicker() {
  stationPersonPickView = 'custom';
  stationRender();
  try {
    // One line per person (owner, 2026-11-14) - someone on 3 machines is listed once, with all 3.
    const byName = new Map();
    for (const x of (await api('GET', '/api/operators/all-persons')) || []) {
      const k = String(x.name || '').trim().toLowerCase();
      if (!k) continue;
      const hit = byName.get(k);
      if (!hit) byName.set(k, { ...x, machines: x.machine ? [x.machine] : [] });
      else { if (x.machine && !hit.machines.includes(x.machine)) hit.machines.push(x.machine); if (!hit.name_ur && x.name_ur) hit.name_ur = x.name_ur; }
    }
    stationCustomPersons = [...byName.values()].map(x => ({ ...x, machine: x.machines.join(', ') }));
  } catch (e) {
    stationCustomPersons = [];
    notify('Could not load operators: ' + e.message);
  }
  if (stationView === 'person-pick' && stationPersonPickView === 'custom') stationRender();
}

function stationBackToOwnPersons() {
  stationPersonPickView = 'own';
  stationRender();
}

async function stationPickCustomPerson(idx) {
  if (!stationOperator) return;
  const p = (stationCustomPersons || [])[idx];
  if (!p) return;
  stationPerson = { name: p.name, name_ur: p.name_ur || '' };
  stationPersonPickView = 'own';
  if (await stationRoutePapercut()) return;
  const stages = stationOperator.stage_indices || [stationOperator.stage_index];
  if (stationBothOnlyChoice()) { stationOperator.both = true; stationOperator.stage_index = 3; }
  else if (stationLacquerOnlyChoice()) stationOperator.stage_index = 1;
  else if (stages.length > 1) { stationView = 'stage-pick'; stationRender(); return; }
  else stationOperator.stage_index = stages[0];
  stationView = 'queue';
  await loadJobsForStation();
  stationRender();
  stationLoadNotes().then(() => { if (stationView === 'queue') stationRender(); });
}

// Multi-section operator picks which station they're working at this shift.
// Sets stationOperator.stage_index, then continues into the queue exactly
// like a single-section operator.
async function stationPickStage(idx) {
  if (!stationOperator) return;
  stationOperator.both = false;
  stationOperator.stage_index = idx;
  stationView = 'queue';
  await loadJobs();
  await stationLoadNotes();
  stationRender();
}

function stationStagePickHtml() {
  const both = stationDoesBoth();
  const stages = stationWorkStages().filter(i => !(both && (i === 2 || i === 3)));
  const bothBtn = both ? `
    <button class="station-job" onclick="stationPickBoth()" style="text-align:left;">
      <div class="sj-id">3</div>
      <div class="sj-main"><div class="sj-name">Embellishment / Coating + Die Cutting</div><div class="sj-sub">Jobs of both - tick both on a job done in one run</div></div>
    </button>` : '';
  const buttons = bothBtn + stages.map(i => `
    <button class="station-job" onclick="stationPickStage(${i})" style="text-align:left;">
      <div class="sj-id">${i + 1}</div>
      <div class="sj-main"><div class="sj-name">${esc(STAGES[i] || ('Stage ' + i))}</div></div>
    </button>`).join('') + (stationHasPapercut() ? `
    <button class="station-job" onclick="stationOpenPapercut()" style="text-align:left;">
            <div class="sj-main"><div class="sj-name">Paper Cutting</div><div class="sj-sub">Pending offcut issuance</div></div>
    </button>` : '') + (stationHasQa() ? `
    <button class="station-job" onclick="stationOpenQa()" style="text-align:left;">
      <div class="sj-main"><div class="sj-name">Line Clearance (QA)</div><div class="sj-sub">Previous job, new job and the machine's check points</div></div>
    </button>` : '');
  return `<div class="station-shell">
    <div class="station-topbar">
      <div class="station-who">Hi, <b>${esc((stationPerson && stationPerson.name) || stationOperator.name)}</b>${personCodeTag(stationPerson && stationPerson.name)}${stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : ''}${stationOperator.machine ? ` <span class="station-mach">${esc(stationOperator.machine)}</span>` : ''}</div>
      <button class="btn btn-sm" onclick="stationLogout()">Sign out</button>
    </div>
    <div style="padding:18px;">
      <h2 style="margin:0 0 12px 0;">Which station are you at right now?</h2>
      <div style="display:grid;gap:10px;">${buttons}</div>
    </div>
  </div>`;
}

