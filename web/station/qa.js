// ── QC / QA access at the Station (owner, 2026-11-11) ──────────
// A QC or QA PIN brings its own Operator column from the Access Register (sent with the PIN check);
// it holds while that PIN is signed in, and the tablet's own access comes back on sign out.
// The PIN adds to what the signed-in account has, never takes from it (owner, 2026-12-28: a Super Admin who tried a
// QC PIN found Users > Employees empty - the QC's column had replaced their own access on every tab for 5 minutes).
// Each row: the higher of the two.
const PERM_RANK = { no: 0, hidden: 0, view: 1, '30-day': 1.5, yes: 2 };
function stationApplyKindPerms(machine) {
  if (!machine || !machine.perms) return;
  if (!_stationSavedPerms) _stationSavedPerms = _rolePerms;
  const own = _stationSavedPerms || {}, merged = { ...own };
  for (const [k, v] of Object.entries(machine.perms)) if ((PERM_RANK[v] ?? 0) > (PERM_RANK[own[k]] ?? 0)) merged[k] = v;
  _rolePerms = merged;
  stationPermsChanged();
}
function stationRestorePerms() {
  if (_stationSavedPerms) { _rolePerms = _stationSavedPerms; _stationSavedPerms = null; stationPermsChanged(); }
}
// The access changed (a QC / QA PIN in or out): the top tabs, the Reports cards and the buttons follow it at once;
// a tab the restored access does not allow sends the tablet back to the Station (owner, 2026-11-25).
function stationPermsChanged() {
  try { syncTopTabs(); } catch (e) { /* the tabs follow on the next sign-in */ }
  try { applyReportsAccess(); } catch (e) { /* ditto */ }
  // (Buttons follow the access each time they are drawn - applyBtnAccess only hides, so it is not run over the page.)
  try { if (typeof mode !== 'undefined' && mode !== 'station' && !tabAllowed(mode)) setMode('station'); } catch (e) { /* stay */ }
}

// ── Line Clearance (QA Incharge) station (owner, 2026-11-11) ───
// QA types everything himself: machine, previous job, new job; ticks the
// machine's check points (the paper log's, word for word). Saved with Line
// Cleared Y when every point is ticked, N otherwise.
// The Line Clearance report at the Station (owner, 2026-11-12): a QC / QA PIN whose own Operator column has View.
let _stationLcBack = 'qa';
function stationCanLcReport() { const p = stationOperator && stationOperator.perms; return !!(p && ['view', 'yes'].includes(p.rpt_line_clearance)); }
function stationLcButton() { return stationCanLcReport() ? `<button class="btn" onclick="stationOpenLcReport()" style="font-weight:700;">Line Clearance Log</button>` : ''; }
function stationOpenLcReport() {
  _stationLcBack = stationView;
  if (!lcState.from) { lcState.from = lcState.to = localDateISO(); }   // opens on today (owner, 2026-11-13)
  stationView = 'lc-report';
  stationLoadLcReport();
}
async function stationLoadLcReport() {
  lcState.rows = null;
  stationRender();
  try { lcState.rows = await api('POST', '/api/station/line-clearance-report', { pin: stationOperator.pin, from: lcState.from, to: lcState.to }); }
  catch (e) { lcState.rows = []; notify('Could not load the Line Clearance Log: ' + e.message); }
  if (stationView === 'lc-report') { stationRender(); lcFlashHighlight(document); }
}
// The saved row: scroll to it, the highlight fades after a while (the report and the Station).
function lcFlashHighlight(root) {
  if (!lcState.highlight || !root) return;
  const row = root.querySelector(`tr[data-lc-id="${lcState.highlight}"], tr[data-lc-pair="${lcState.highlight}"]`);
  if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const id = lcState.highlight;
  setTimeout(() => { if (lcState.highlight === id) { lcState.highlight = null; root.querySelectorAll('tr.lc-hl').forEach(r => r.classList.remove('lc-hl')); } }, 6000);
}
function stationLcBackTo() { stationView = _stationLcBack || 'qa'; stationRender(); }
function stationLcReportHtml() {
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  return `<div class="station-head">
      <div><div class="station-who" style="font-size:20px;">${who}</div><div class="station-where" style="font-size:14px;">Line Clearance Log</div></div>
      <div style="display:flex;gap:8px;"><button class="btn" onclick="stationLcBackTo()">Back</button><button class="btn station-logout" onclick="stationLogout()">Sign out</button></div>
    </div>
    <div style="padding:4px 4px 30px;">${lcToolbarHtml()}<div id="lc-rep-body">${lcState.rows == null ? '<div class="empty">Loading…</div>' : lcBodyHtml()}</div></div>`;
}
function stationHasQa() { return !!(stationOperator && stationOperator.kind === 'qa'); }
function stationQaNowTime() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function stationQaBlank() {
  return { entry_date: localDateISO(), entry_time: stationQaNowTime(), start_time: stationQaNowTime(), form: '', sections: [], machine: '',
    qc_cleared: false, prev_job: '', prev_company: '', waste: '', new_job: '', new_company: '', points: {}, remarks: '' };
}
async function stationOpenQa() {
  stationView = 'qa';
  if (!stationQa) stationQa = stationQaBlank();
  stationRender();
  stationQaLoadRecent();
  stationQaLoadWaiting();
  if (!_stationQaTimer) _stationQaTimer = setInterval(() => { if (stationHasQa() && ['qa', 'qa-pending', 'qa-ops', 'lc-report'].includes(stationView)) stationQaLoadWaiting(); }, 30000);
  if (!stationQaCompanies.length) {
    api('GET', '/api/station/companies').then(list => {
      stationQaCompanies = Array.isArray(list) ? list : [];
      if (stationView === 'qa') stationRender();   // the company dropdowns fill (what was typed is in stationQa)
    }).catch(() => {});
  }
  if (!stationQaMachines.length) {
    api('GET', '/api/operators/all-persons').then(list => {
      const byName = new Map();
      // Machines only - QC / QA (and old Manager PINs) are people, not machines (owner, 2026-11-11).
      for (const x of list || []) if (x.machine && !x.manager && !x.kind && lcSectionsForRoles(x.roles)) byName.set(x.machine, { roles: x.roles || [], code: x.machine_code || '' });
      stationQaMachines = [...byName.entries()].map(([name, v]) => ({ name, roles: v.roles, code: v.code }))
        .sort((a, b) => (!a.code - !b.code) || (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }) || a.name.localeCompare(b.name));
      if (stationView === 'qa') stationRender();
    }).catch(() => {});
  }
}
async function stationQaLoadRecent() {
  try { stationQaRecent = await api('POST', '/api/station/line-clearance/recent', { pin: stationOperator.pin }); }
  catch (e) { stationQaRecent = []; }
  const el = document.getElementById('lc-recent');
  if (el && stationView === 'qa') el.innerHTML = stationQaRecentHtml();
}
// ── Waiting for line clearance (owner, 2026-11-13) ──
async function stationQaLoadWaiting() {
  if (!stationHasQa()) return;
  let list;
  try { list = await api('POST', '/api/station/qa-waiting', { pin: stationOperator.pin }); } catch (e) { return; }
  list = Array.isArray(list) ? list : [];
  const keys = new Set(list.map(w => w.machine + '|' + w.job_id));
  if (_stationQaWaitKeys && [...keys].some(k => !_stationQaWaitKeys.has(k))) stationBeep();
  _stationQaWaitKeys = keys;
  stationQaWaiting = list;
  const el = document.getElementById('lc-waiting');
  if (el && stationView === 'qa-pending') el.outerHTML = stationQaWaitingHtml();
  document.querySelectorAll('.station-pending-btn').forEach(b => { b.outerHTML = stationPendingButton(); });
}
// The yellow Pending tab in the QA header, with how many jobs wait (owner, 2026-11-13).
function stationPendingButton() {
  if (!stationHasQa()) return '';
  const n = (stationQaWaiting || []).length;
  return `<button class="btn station-pending-btn" onclick="stationOpenPending()">Pending <span class="station-pending-n${n ? '' : ' is-zero'}">${stationQaWaiting == null ? '…' : n}</span></button>`;
}
function stationOpenPending() {
  stationView = 'qa-pending';
  stationRender();
  stationQaLoadWaiting();
}
function stationQaPendingHtml() {
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  return `<div class="station-head">
      <div><div class="station-who" style="font-size:20px;">${who}</div><div class="station-where" style="font-size:14px;">&#9203; Pending - waiting for line clearance</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;"><button class="btn" onclick="stationView='qa'; stationRender();">Back</button><button class="btn station-logout" onclick="stationLogout()">Sign out</button></div>
    </div>
    <div class="lc-wrap">${stationQaWaitingHtml()}</div>`;
}
function stationBeep() {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = new C(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.25); setTimeout(() => ctx.close(), 600);
  } catch (e) { /* no sound - the list still shows it */ }
}
function stationQaWaitingHtml() {
  const list = stationQaWaiting || [];
  if (!list.length) return `<div id="lc-waiting" class="lc-card lc-waiting is-empty"><h3>Waiting for line clearance <span class="lc-wait-n is-zero">0</span>
    <span style="font-weight:500;font-size:12px;color:var(--text2);">- ${stationQaWaiting == null ? 'checking…' : 'no job waiting. A job shows here when an operator moves it on from his machine.'}</span></h3></div>`;
  const hm = at => { const d = String(at).slice(0, 10), t = hm12(String(at).slice(11, 16)); return (d === localDateISO() ? '' : fmtDMY(d).slice(0, 5) + ' ') + t; };
  const canIgn = !!(stationOperator && stationOperator.perms && stationOperator.perms.qa_btn_waiting_ignore === 'yes');
  return `<div id="lc-waiting" class="lc-card lc-waiting">
    <h3>Waiting for line clearance <span class="lc-wait-n">${list.length}</span> <span style="font-weight:500;font-size:12px;color:var(--text2);">- tap one to fill it in</span></h3>
    <div class="lc-wait-list">${list.map((w, i) => `<button type="button" class="lc-wait" onclick="stationQaFromWaiting(${i})">
      <span class="lc-wait-top"><span class="lc-wait-job"><b>E-${w.job_id}</b> ${esc(w.job_name)}</span><span class="lc-wait-m"><b>${esc(w.machine)}</b>${w.machine_code ? `<span class="lc-wait-code">${esc(w.machine_code)}</span>` : ''}</span></span>
      ${w.company ? `<small>${esc(w.company)}</small>` : ''}
      <small class="lc-wait-who">${esc(withPersonCode(w.operator))} &middot; done ${esc(hm(w.at))}</small>
      ${canIgn ? `<span role="button" class="lc-wait-ign" data-acc="qa_btn_waiting_ignore" onclick="event.stopPropagation(); stationQaIgnoreWaiting(${i})" title="Take this job off the list without a line clearance entry">Ignore</span>` : ''}
    </button>`).join('')}</div></div>`;
}
// Ignore (owner, 2026-11-19): QA takes a job off the list - it comes back only if the job comes off that machine again.
async function stationQaIgnoreWaiting(i) {
  const w = (stationQaWaiting || [])[i];
  if (!w || !stationOperator) return;
  if (!confirm(`Ignore E-${w.job_id} on ${w.machine}?
It goes off the Waiting list without a line clearance entry.`)) return;
  try {
    await api('POST', '/api/station/qa-waiting/ignore', { pin: stationOperator.pin, machine: w.machine, job_id: w.job_id, at: w.at, person_name: (stationPerson && stationPerson.name) || '' });
    notify(`E-${w.job_id} ignored`);
  } catch (e) { notify('Could not ignore: ' + e.message); return; }
  await stationQaLoadWaiting();
}
function stationQaFromWaiting(i) {
  const w = (stationQaWaiting || [])[i];
  if (!w) return;
  stationView = 'qa';
  if (!stationQa) stationQa = stationQaBlank();
  stationQa.prev_job = String(w.job_id);
  stationQa.prev_company = w.company || '';
  stationQaMachine(w.machine);   // picks the machine + its sections, then redraws
  setTimeout(() => { const el = document.querySelector('#station-root .lc-wrap .lc-card'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
}
// ── Today's operators (owner, 2026-11-13): who works on which machine today ──
// Where Back from Today's operators goes: QA's screen, or QC's (owner, 2026-11-16).
function stationOpsHome() { return stationOperator && stationOperator.is_manager ? 'manager-queue' : 'qa'; }
async function stationOpenQaOps() {
  stationView = 'qa-ops';
  _opsSaveState = '';
  stationQaOps = null;
  stationRender();
  try { stationQaOps = await api('POST', '/api/station/machine-ops', { pin: stationOperator.pin }); }
  catch (e) { notify('Could not load the machines: ' + e.message); stationView = stationOpsHome(); stationRender(); return; }
  // Each machine's operators as Users -> Operators has them (owner, 2026-11-16) - one list for both.
  stationQaOpsEdit = {};
  for (const m of stationQaOps.machines) stationQaOpsEdit[m.name] = [...m.persons];
  stationRender();
}
// QC only marks present / absent (owner, 2026-12-23); the QA Incharge also moves, adds and takes off.
function opsCanMove() { return !(stationQaOps && stationQaOps.can_move === false); }
function stationQaOpsRemove(machine, person) {
  if (!opsCanMove()) return;
  stationQaOpsEdit[machine] = (stationQaOpsEdit[machine] || []).filter(x => x !== person);
  stationResetIdle();
  stationRender();
  stationQaOpsAutoSave();
}
function stationQaOpsMove(from, to, person) {
  if (!to || from === to || !opsCanMove()) return;
  stationQaOpsEdit[from] = (stationQaOpsEdit[from] || []).filter(x => x !== person);
  const l = stationQaOpsEdit[to] || (stationQaOpsEdit[to] = []);
  if (!l.includes(person)) l.push(person);
  stationResetIdle();
  stationRender();
  stationQaOpsAutoSave();
}
// Drag a name onto another machine - pointer events, so a finger on a tablet / phone works as well as a mouse.
let _opsDrag = null;
function opsChipDown(ev, machine, person) {
  if (ev.target.closest('.lc-ops-del') || (ev.button != null && ev.button > 0)) return;
  _opsDrag = { machine, person, chip: ev.currentTarget, x0: ev.clientX, y0: ev.clientY, ghost: null };
  document.addEventListener('pointermove', opsDragMove, { passive: false });
  document.addEventListener('pointerup', opsDragEnd);
  document.addEventListener('pointercancel', opsDragEnd);
}
function opsRowAt(x, y) { const el = document.elementFromPoint(x, y); return el && el.closest('.lc-ops-row'); }
function opsDragMove(ev) {
  const d = _opsDrag;
  if (!d) return;
  if (!d.ghost) {
    if (!opsCanMove()) return;   // QC: no dragging - a tap still marks absent / present
    if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 6) return;
    d.ghost = d.chip.cloneNode(true);
    d.ghost.classList.add('lc-ops-ghost');
    document.body.appendChild(d.ghost);
    d.chip.classList.add('is-dragging');
  }
  ev.preventDefault();
  d.ghost.style.left = (ev.clientX + 6) + 'px';
  d.ghost.style.top = (ev.clientY - 18) + 'px';
  d.ghost.style.display = 'none';
  const row = opsRowAt(ev.clientX, ev.clientY);
  d.ghost.style.display = '';
  document.querySelectorAll('.lc-ops-row.is-drop').forEach(r => { if (r !== row) r.classList.remove('is-drop'); });
  if (row && row.dataset.machine !== d.machine) row.classList.add('is-drop');
  if (ev.clientY < 70) window.scrollBy(0, -14); else if (ev.clientY > window.innerHeight - 70) window.scrollBy(0, 14);
}
function opsDragEnd(ev) {
  document.removeEventListener('pointermove', opsDragMove);
  document.removeEventListener('pointerup', opsDragEnd);
  document.removeEventListener('pointercancel', opsDragEnd);
  const d = _opsDrag;
  _opsDrag = null;
  document.querySelectorAll('.lc-ops-row.is-drop').forEach(r => r.classList.remove('is-drop'));
  if (d && !d.ghost && ev.type === 'pointerup' && !(ev.target && ev.target.closest && ev.target.closest('.lc-ops-del'))) { stationQaOpsToggleAbsent(d.machine, d.person); return; }
  if (!d || !d.ghost) return;
  d.ghost.remove();
  d.chip.classList.remove('is-dragging');
  if (ev.type !== 'pointerup') return;
  const row = opsRowAt(ev.clientX, ev.clientY);
  if (row) stationQaOpsMove(d.machine, row.dataset.machine, d.person);
}
// Absent today (owner, 2026-11-19): tap a name - the green goes, and that machine's entries today don't credit him.
function opsIsAbsent(machine, person) { return ((stationQaOps && stationQaOps.absent && stationQaOps.absent[machine]) || []).some(n => String(n).toLowerCase() === String(person).toLowerCase()); }
async function stationQaOpsToggleAbsent(machine, person) {
  if (!stationQaOps) return;
  const was = opsIsAbsent(machine, person);
  const ab = stationQaOps.absent || (stationQaOps.absent = {});
  ab[machine] = was ? (ab[machine] || []).filter(n => String(n).toLowerCase() !== String(person).toLowerCase()) : [...(ab[machine] || []), person];
  stationResetIdle();
  stationRender();
  stationQaOpsSetState('saving');
  try {
    const r = await api('POST', '/api/station/machine-ops/absent', { pin: stationOperator.pin, machine, person, absent: !was, person_name: (stationPerson && stationPerson.name) || '' });
    if (r && r.absent) stationQaOps.absent = r.absent;
    stationQaOpsSetState('saved');
    notify(was ? `${person} is back - present on ${machine} today` : `${person} marked absent on ${machine} today`);
  } catch (e) {
    ab[machine] = was ? [...(ab[machine] || []), person] : (ab[machine] || []).filter(n => n !== person);
    stationQaOpsSetState('error'); notify('Could not save: ' + e.message);
  }
  stationRender();
}
function stationQaOpsAdd(machine, sel) {
  const p = sel.value; sel.value = '';
  if (!p || !opsCanMove()) return;
  // On this machine only (owner, 2026-12-28: "when QA sets an operator he gets on both machines, which is wrong") -
  // he comes off the machine he was on, as when his name is dragged.
  for (const k of Object.keys(stationQaOpsEdit)) if (k !== machine) stationQaOpsEdit[k] = stationQaOpsEdit[k].filter(x => x !== p);
  const l = stationQaOpsEdit[machine] || (stationQaOpsEdit[machine] = []);
  if (!l.includes(p)) l.push(p);
  stationRender();
  stationQaOpsAutoSave();
}
// Every change saves by itself (owner, 2026-11-14) - a short wait so quick taps go as one save; the latest wins.
let _opsSaveTimer = null, _opsSaveState = '';   // '' | 'saving' | 'saved' | 'error'
function stationQaOpsAutoSave() {
  clearTimeout(_opsSaveTimer);
  stationQaOpsSetState('saving');
  _opsSaveTimer = setTimeout(async () => {
    const snap = JSON.parse(JSON.stringify(stationQaOpsEdit || {}));
    try {
      await api('POST', '/api/station/machine-ops/save', { pin: stationOperator.pin, assign: snap, person_name: (stationPerson && stationPerson.name) || '' });
      if (stationQaOps) { stationQaOps.from = stationQaOps.date; stationQaOps.assign = snap; }
      if (!_opsSaveTimer || JSON.stringify(snap) === JSON.stringify(stationQaOpsEdit || {})) stationQaOpsSetState('saved');
    } catch (e) { stationQaOpsSetState('error'); notify('Could not save today\'s operators: ' + e.message); }
  }, 700);
}
function stationQaOpsSetState(st) {
  _opsSaveState = st;
  const el = document.getElementById('lc-ops-saved');
  if (el) el.outerHTML = stationQaOpsStateHtml();
}
function stationQaOpsStateHtml() {
  const t = { saving: ['is-saving', 'Saving…'], saved: ['is-saved', '&#10003; Saved'], error: ['is-error', '&#9888; Not saved - try again'] }[_opsSaveState];
  return `<span id="lc-ops-saved" class="lc-ops-saved ${t ? t[0] : ''}">${t ? t[1] : 'Changes save by themselves'}</span>`;
}
function stationQaOpsHtml() {
  const d = stationQaOps;
  const head = `<div class="station-head">
      <div><div class="station-who" style="font-size:20px;">Today's operators ${stationQaOpsStateHtml()}</div><div class="station-where" style="font-size:14px;">${esc(fmtDMY(localDateISO()))} &middot; who works on which machine</div></div>
      <div style="display:flex;gap:8px;"><button class="btn" onclick="stationView=stationOpsHome(); stationRender();">Back</button><button class="btn station-logout" onclick="stationLogout()">Sign out</button></div>
    </div>`;
  if (!d || !stationQaOpsEdit) return head + '<div class="empty">Loading…</div>';
  const mv = opsCanMove();
  const note = mv
    ? `<div class="lc-ops-note">The same operators as Users &rarr; Operators - a change here changes them there too. Tap a name = absent today (the green goes - no credit for that machine today; tap again = present). Drag a name onto another machine to move them, to take one off, + someone else to add. Every change saves by itself.</div>`
    : `<div class="lc-ops-note">Tap a name = absent today (the green goes - no credit for that machine today; tap again = present). It saves by itself. Moving someone to another machine is done by the QA Incharge or in Users &rarr; Employees.</div>`;
  const machines = [...d.machines].sort((a, b) => (!a.code - !b.code) || (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }) || a.name.localeCompare(b.name));
  const rows = machines.map(m => {
    const on = stationQaOpsEdit[m.name] || [];
    const others = d.people.filter(p => !on.includes(p));
    const M = esc(JSON.stringify(m.name));
    return `<div class="lc-ops-row${on.length ? '' : ' is-empty'}" data-machine="${esc(m.name)}">
      <div class="lc-ops-m">${m.code ? `<span class="lc-ops-code">${esc(m.code)}</span>` : ''}<b>${esc(m.name)}</b></div>
      <div class="lc-ops-p">${on.map(p => `<span class="lc-ops-chip is-on${opsIsAbsent(m.name, p) ? ' is-absent' : ''}" onpointerdown="opsChipDown(event, ${M}, ${esc(JSON.stringify(p))})" title="${opsIsAbsent(m.name, p) ? 'Absent today - tap to mark present' : mv ? 'Tap = absent today (no credit) · drag onto another machine to move' : 'Tap = absent today (no credit)'}"><span class="lc-ops-name">${esc(p)}${personCodeTag(p)}</span>${opsIsAbsent(m.name, p) ? '<span class="lc-ops-absent-tag">absent</span>' : ''}${mv ? `<button type="button" class="lc-ops-del bf-delete" title="Take off this machine" onclick="stationQaOpsRemove(${M}, ${esc(JSON.stringify(p))})">Remove</button>` : ''}</span>`).join('')}
        ${on.length ? '' : '<span class="lc-ops-none">nobody</span>'}
        ${mv && others.length ? `<select class="lc-ops-add" onchange="stationQaOpsAdd(${M}, this)"><option value="">+ someone else</option>${others.map(p => `<option value="${esc(p)}">${esc(withPersonCode(p))}</option>`).join('')}</select>` : ''}</div>
    </div>`;
  }).join('');
  return head + `<div class="lc-wrap">${note}<div class="lc-card lc-ops">${rows}</div></div>`;
}
function stationQaSet(field, value) { if (stationQa) stationQa[field] = value; stationResetIdle(); }
// Special jobs (not in the app) always start with 4 (owner, 2026-11-11) - their company is typed.
function lcIsSpecialJob(v) { const m = String(v || '').match(/\d+/); return !!(m && m[0].startsWith('4')); }
// Typing a job number fills its company from the job card (QA can still change it).
const _lcJobTimers = {};
function stationQaJob(which, value) {
  stationQaSet(which + '_job', value);
  clearTimeout(_lcJobTimers[which]);
  const hint = document.getElementById('lc-' + which + '-hint');
  if (hint) hint.textContent = lcIsSpecialJob(value) ? 'manual job - pick the company' : '';
  if (!String(value).trim() || lcIsSpecialJob(value)) return;
  _lcJobTimers[which] = setTimeout(async () => {
    try {
      const mq = which === 'prev' && stationQa && stationQa.machine ? '&machine=' + encodeURIComponent(stationQa.machine) : '';
      const r = await api('GET', '/api/station/job-company?job=' + encodeURIComponent(value) + mq);
      if (!stationQa || stationQa[which + '_job'] !== value) return;   // typed on since
      const el = document.getElementById('lc-' + which + '-company');
      if (r && r.found) { stationQa[which + '_company'] = r.client; if (el) el.innerHTML = lcCompanyOptions(r.client); if (hint) hint.textContent = ''; }
      else if (hint) hint.textContent = 'not in the app - pick the company';
      if (which === 'prev' && r && r.found) stationQaSectionFromStage(r.stage);
      if (which === 'prev' && r && r.found && r.entry === false) stationQaNoEntryAlarm(value);
    } catch (e) { /* offline: QA types it */ }
  }, 450);
}
// The finished (previous) job has no entry from this machine's operator (owner, 2026-12-28): the alarm, and QA is told.
const _qaNoEntryAlarmed = new Set();
function stationQaNoEntryAlarm(job) {
  const q = stationQa;
  if (!q || !q.machine) return;
  const k = String(job).trim() + '|' + q.machine;
  if (_qaNoEntryAlarmed.has(k)) return;
  _qaNoEntryAlarmed.add(k);
  extraAlarm();
  alertDialog({ kind: 'warn', title: `No entry on ${lcJobNo(job)} from ${q.machine}`,
    message: `The operator of ${q.machine} has not written his figures for ${lcJobNo(job)}. Ask him to make his entry at the Station.` });
}
// Picking the machine ticks its sections (from its roles); they can still be changed.
// The machine picker (owner, 2026-11-13): code · machine name in red · what it does. A list of its own,
// since a dropdown cannot colour part of a line (and tablets ignore option colours).
let stationMpickOpen = false;
function stationMpickLabel(m) {
  const does = (lcSectionsForRoles(m.roles) || { sections: [] }).sections.join(' & ');
  return `${m.code ? `<span class="lc-mp-code">${esc(m.code)}</span> · ` : ''}<b class="lc-mp-name">${esc(m.name)}</b>${does ? ` <span class="lc-mp-does">- ${esc(does)}</span>` : ''}`;
}
function stationMpickHtml(list, cur) {
  const sel = list.find(m => m.name === cur);
  return `<div class="lc-mpick">
    <button type="button" class="lc-mpick-btn" onclick="event.stopPropagation(); stationMpickOpen = !stationMpickOpen; stationRender();">${sel ? stationMpickLabel(sel) : '<span class="lc-mp-none">- Pick the machine -</span>'}<span class="lc-mp-caret">&#9662;</span></button>
    ${stationMpickOpen ? `<div class="lc-mpick-list" onclick="event.stopPropagation()">${list.map(m => `<button type="button" class="lc-mpick-opt${m.name === cur ? ' is-on' : ''}" onclick="stationMpickOpen = false; stationQaMachine(${esc(JSON.stringify(m.name))})">${stationMpickLabel(m)}</button>`).join('')}</div>` : ''}
  </div>`;
}
document.addEventListener('click', () => { if (stationMpickOpen && typeof stationView !== 'undefined' && stationView === 'qa') { stationMpickOpen = false; stationRender(); } });
function stationQaMachine(name) {
  const q = stationQa;
  q.machine = name;
  const m = stationQaMachines.find(x => x.name === name);
  q.machine_code = (m && m.code) || '';
  const hit = m && lcSectionsForRoles(m.roles);
  // A machine that does both Die Cutting and Coating (owner, 2026-12-15): nothing is picked for QA - the tie used to
  // fall to Coating, and an entry with no previous job was saved as Coating by itself. QA taps Die, Coating or both
  // (or the previous job's own entry on this machine picks it); Save asks for the section until then.
  if (hit && stationQaSecOptions(m).length > 1) { q.form = ''; q.sections = []; q.points = {}; }
  else if (hit) { q.form = hit.form; q.sections = hit.sections; q.points = {}; }
  q.extra = null; q.extraPoints = {};
  q.section_note = '';
  stationRender();
  // A previous job already typed: a die + embellishment machine takes the section from what it did there, and any
  // machine checks the operator's entry on it.
  if (q.prev_job && !lcIsSpecialJob(q.prev_job)) stationQaJob('prev', q.prev_job);
}
// A machine that does work of both forms (Die Cutting and Embellishment / Coating): its choices [form, section].
function stationQaSecOptions(m) {
  const hits = ((m && m.roles) || []).map(r => LC_ROLE_SECTION[r]).filter(Boolean).filter(h => h[1] !== undefined);
  const out = [];
  for (const h of hits) if (!out.some(o => o[0] === h[0] && o[1] === h[1])) out.push(h);
  return new Set(out.map(o => o[0])).size > 1 ? out : [];
}
const lcSecLabel = n => n === 'Coating' ? 'Embellishment / Coating' : n;
// A machine that does both (owner, 2026-12-01): QA may pick both - Embellishment / Coating (form A) and Die Cutting
// (form B). The second form's sections and ticks are kept apart (q.extra / q.extraPoints) and saved as an entry of
// their own, the same machine, times and jobs - the paper log has two forms.
function stationQaPicks(q) {
  return [...(q.sections || []).map(n => [q.form, n]), ...(q.extra ? q.extra.sections.map(n => [q.extra.form, n]) : [])];
}
function stationQaToggleSection(form, name) {
  const q = stationQa;
  if (!q) return;
  const picks = stationQaPicks(q);
  const i = picks.findIndex(p => p[0] === form && p[1] === name);
  if (i >= 0) picks.splice(i, 1); else picks.push([form, name]);
  const main = picks.length ? picks[0][0] : '';
  if (main !== q.form) {   // the main form changed: its ticks follow it
    const wasExtra = q.extra && q.extra.form === main;
    const keep = q.points;
    q.points = wasExtra ? (q.extraPoints || {}) : {};
    q.extraPoints = q.form && picks.some(p => p[0] === q.form) ? keep : {};
  }
  q.form = main;
  q.sections = picks.filter(p => p[0] === main).map(p => p[1]);
  const other = picks.filter(p => p[0] !== main);
  q.extra = other.length ? { form: other[0][0], sections: other.map(p => p[1]) } : null;
  if (!q.extra) q.extraPoints = {};
  q.section_note = '';
  stationRender();
}
function stationQaTickExtra(n, on, el) {
  stationQa.extraPoints = stationQa.extraPoints || {};
  stationQa.extraPoints[n] = !!on;
  const row = el && el.closest('.lc-pt');
  if (row) row.classList.toggle('is-on', !!on);
  stationResetIdle();
}
function stationQaPickSection(form, name, note) {
  const q = stationQa;
  if (!q) return;
  q.extra = null; q.extraPoints = {};
  if (!(q.form === form && q.sections.length === 1 && q.sections[0] === name)) { q.form = form; q.sections = [name]; q.points = {}; }
  q.section_note = note || '';
  const act = document.activeElement && document.activeElement.id;
  stationRender();
  if (act && document.activeElement && document.activeElement.id === act) return;   // the box stayed (2026-12-03)
  if (act) { const el = document.getElementById(act); if (el && el.focus) { el.focus(); try { const n = el.value.length; el.setSelectionRange(n, n); } catch (e) { /* not a text box */ } } }
}
// The previous job's latest entry on this machine says what it did there: Die Cutting or Embellishment. Points
// QA already ticked for another section are left alone.
function stationQaSectionFromStage(stage) {
  const q = stationQa;
  if (!q || !stage) return;
  const opts = stationQaSecOptions(stationQaMachines.find(x => x.name === q.machine));
  if (opts.length < 2) return;
  const want = /die/i.test(stage) ? 'Die Cutting' : /coat|embellish/i.test(stage) ? 'Coating' : '';
  const o = opts.find(x => x[1] === want);
  if (!o) return;
  const ticked = Object.values(q.points || {}).some(Boolean);
  if (ticked && !(q.form === o[0] && q.sections.includes(o[1]))) return;
  stationQaPickSection(o[0], o[1], `from ${lcJobNo(q.prev_job)}'s entry on this machine`);
}
function stationQaSection(form, name) {
  const q = stationQa;
  if (q.form !== form) { q.form = form; q.sections = [name]; q.points = {}; }
  else q.sections = q.sections.includes(name) ? q.sections.filter(x => x !== name) : [...q.sections, name];
  if (!q.sections.length) q.form = '';
  stationRender();
}
function stationQaTick(n, on, el) {
  stationQa.points[n] = !!on;
  const row = el && el.closest('.lc-pt');
  if (row) row.classList.toggle('is-on', !!on);
  stationResetIdle();
}
// The printed Line Clearance form (owner, 2026-11-25): the blank paper form, job card size (A4 landscape) - QA prints
// it from his station. A laptop prints it straight away; an Android tablet cannot print a PDF inside the page, so
// there it opens the form to print from the PDF viewer.
const LC_FORM_PDF = '/forms/line-clearance-form.pdf?v=2';   // the new form with Completion / Starting Time (owner, 2026-11-28)
function stationLcFormButton() {
  return (isSuperAdmin() || hasPerm('station_btn_lc_form')) ? `<button class="btn" onclick="stationPrintLcForm()" style="font-weight:700;" title="Print the blank Line Clearance form (job card size)">Print LC Form</button>` : '';
}
function stationPrintLcForm() {
  if (/Android|iPhone|iPad/i.test(navigator.userAgent || '')) { window.open(LC_FORM_PDF, '_blank'); return; }
  let fr = document.getElementById('lc-form-print-frame');
  if (fr) fr.remove();
  fr = document.createElement('iframe');
  fr.id = 'lc-form-print-frame';
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  fr.onload = () => {
    setTimeout(() => {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); }
      catch (e) { window.open(LC_FORM_PDF, '_blank'); }   // the browser would not print it from here - open it instead
    }, 300);
  };
  fr.src = LC_FORM_PDF;
  document.body.appendChild(fr);
}
function stationQaHtml() {
  const q = stationQa || stationQaBlank();
  const who = esc((stationPerson && stationPerson.name) || stationOperator.name);
  const whoUr = stationPerson && stationPerson.name_ur ? ` <span class="urdu station-who-ur" dir="rtl" lang="ur">${esc(stationPerson.name_ur)}</span>` : '';
  const field = (key, label, ur, opts = '') => `<div class="lc-field"><label>${label} <span class="urdu" dir="rtl" lang="ur">${ur}</span></label>
    <input type="text" value="${esc(q[key] || '')}" oninput="stationQaSet('${key}', this.value)" ${opts}></div>`;
  const machineOpts = stationQaMachines.some(m => m.name === q.machine) || !q.machine ? stationQaMachines : [{ name: q.machine }, ...stationQaMachines];
  const f = LC_FORMS[q.form];
  const points = f ? '<div class="lc-pts">' + f.sections.filter(x => q.sections.includes(x.name)).map(x => `
    <div class="lc-sec-title" style="background:${x.color};">${esc(x.name)} <span class="urdu" dir="rtl" lang="ur">${x.ur}</span></div>
    ${x.points.map(([n, en, ur]) => `<label class="lc-pt ${q.points[n] ? 'is-on' : ''}">
      <input type="checkbox" ${q.points[n] ? 'checked' : ''} onchange="stationQaTick(${n}, this.checked, this)">
      <span class="lc-n">${n}</span><span class="lc-t">${esc(en)}<span class="urdu" dir="rtl" lang="ur">${ur}</span></span></label>`).join('')}`).join('')
    // The other form's sections, picked too (a machine that does both): their own ticks, saved as their own entry.
    + (q.extra && LC_FORMS[q.extra.form] ? LC_FORMS[q.extra.form].sections.filter(x => q.extra.sections.includes(x.name)).map(x => `
    <div class="lc-sec-title" style="background:${x.color};">${esc(x.name)} <span class="urdu" dir="rtl" lang="ur">${x.ur}</span></div>
    ${x.points.map(([n, en, ur]) => `<label class="lc-pt ${(q.extraPoints || {})[n] ? 'is-on' : ''}">
      <input type="checkbox" ${(q.extraPoints || {})[n] ? 'checked' : ''} onchange="stationQaTickExtra(${n}, this.checked, this)">
      <span class="lc-n">${n}</span><span class="lc-t">${esc(en)}<span class="urdu" dir="rtl" lang="ur">${ur}</span></span></label>`).join('')}`).join('') : '') + '</div>'
    : '<div style="color:var(--text2);font-size:13px;">Pick the machine - its check points show here.</div>';
  const others = stationWorkStages().length || stationHasPapercut();
  return `
    <div class="station-head">
      <div><div class="station-who" style="font-size:20px;">${who}${whoUr}</div><div class="station-where" style="font-size:14px;">&#10003; Line Clearance &middot; QA</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">${stationPendingButton()}<button class="btn" onclick="stationOpenQaOps()" style="font-weight:700;">Today's operators</button>${stationLcButton()}${stationLcFormButton()}<button class="btn station-logout" onclick="stationLogout()">Sign out</button></div>
    </div>
    ${others ? `<div style="padding:0 4px 8px;"><button class="btn btn-sm" onclick="stationView='stage-pick'; stationRender();">Switch station</button></div>` : ''}
    <div class="lc-wrap">
      <div class="lc-card">
        <h3>Machine &amp; jobs</h3>
        <div class="lc-form-row">
          <div class="lc-field"><label>Machine <span class="urdu" dir="rtl" lang="ur">مشین</span>${[...q.sections, ...(q.extra ? q.extra.sections : [])].map(n => ` <span class="lc-sec-tag">${esc(n)}</span>`).join('')}</label>
            ${stationMpickHtml(machineOpts, q.machine)}
            ${(() => {
              const opts = stationQaSecOptions(stationQaMachines.find(x => x.name === q.machine));
              if (opts.length < 2) return '';
              const picks = stationQaPicks(q);
              return `<div class="lc-secpick">${opts.map(o => `<button type="button" class="lc-secpick-btn${picks.some(p => p[0] === o[0] && p[1] === o[1]) ? ' is-on' : ''}" onclick="stationQaToggleSection('${o[0]}', ${esc(JSON.stringify(o[1]))})">${esc(lcSecLabel(o[1]))}</button>`).join('')}
                <span class="lc-secpick-note">${q.section_note ? esc(q.section_note) : 'this machine does both - tap one or both'}</span></div>`;
            })()}</div>
          <div class="lc-field"><label>Date <span class="urdu" dir="rtl" lang="ur">تاریخ</span></label><input type="date" value="${esc(q.entry_date)}" onchange="stationQaSet('entry_date', this.value)"></div>
        </div>
        <div class="lc-form-row">
          <div class="lc-field"><label>Completion Time <span class="urdu" dir="rtl" lang="ur">اختتامی وقت</span></label><input type="time" value="${esc(q.entry_time)}" onchange="stationQaSet('entry_time', this.value)"></div>
          ${lcJobFields(q, 'prev', 'Previous Job No.', 'پچھلی جاب نمبر', 'Previous Company')}
        </div>
        <div class="lc-form-row">
          <div class="lc-field"><label>Starting Time <span style="font-weight:500;">(new job)</span> <span class="urdu" dir="rtl" lang="ur">آغاز کا وقت</span></label><input type="time" value="${esc(q.start_time || '')}" onchange="stationQaSet('start_time', this.value)"></div>
          ${lcJobFields(q, 'new', 'New Job No.', 'نئی جاب نمبر', 'New Company')}
        </div>
        <div class="lc-form-row">
          <div class="lc-field"><label>Waste <span style="font-weight:500;">(prev. job)</span> <span class="urdu" dir="rtl" lang="ur">ویسٹ</span></label>
            <input type="number" inputmode="numeric" min="0" step="any" value="${esc(q.waste == null ? '' : String(q.waste))}" oninput="stationQaSet('waste', this.value)"></div>
          <div class="lc-field"><label>QC <span class="urdu" dir="rtl" lang="ur">کیو سی</span></label>
            <label class="lc-qc ${q.qc_cleared ? 'is-on' : ''}"><input type="checkbox" ${q.qc_cleared ? 'checked' : ''} onchange="stationQaSet('qc_cleared', this.checked); this.closest('.lc-qc').classList.toggle('is-on', this.checked)"> Cleared by the Line Manager</label></div>
        </div>
        ${q.machine ? `<div class="lc-form-checks">
        <h3>Check points <span style="font-weight:500;font-size:12px;color:var(--text2);">- tick each one that is OK</span></h3>
        ${points}
        </div>` : ''}
        <div class="lc-form-row">
          <div class="lc-field"><label>Remarks <span class="urdu" dir="rtl" lang="ur">ریمارکس</span></label>
            <input type="text" value="${esc(q.remarks || '')}" oninput="stationQaSet('remarks', this.value)"></div>
        </div>
        <datalist id="lc-companies">${stationQaCompanies.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      </div>
      <button class="btn lc-save" onclick="stationQaSave(this)">Save Line Clearance</button>
      <div class="lc-card"><h3>Latest entries</h3><div id="lc-recent">${stationQaRecentHtml()}</div></div>
    </div>`;
}
// A job number box + its company box (filled from the job card; typed for a special job).
function lcJobFields(q, which, label, ur, coLabel) {
  // Number pad on a tablet (owner, 2026-11-12); company = a dropdown of the job-card companies.
  return `<div class="lc-field"><label>${label} <span class="urdu" dir="rtl" lang="ur">${ur}</span></label>
      <input type="text" id="lc-${which}-job" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${esc(q[which + '_job'] || '')}" oninput="stationQaJob('${which}', this.value)"></div>
    <div class="lc-field"><label>${coLabel} <span id="lc-${which}-hint" class="lc-hint">${lcIsSpecialJob(q[which + '_job']) ? 'manual job - pick the company' : ''}</span></label>
      <select id="lc-${which}-company" onchange="stationQaCompany('${which}', this)">${lcCompanyOptions(q[which + '_company'])}</select></div>`;
}
function lcCompanyOptions(cur) {
  const list = stationQaCompanies.slice();
  if (cur && !list.includes(cur)) list.unshift(cur);
  return `<option value="">- Pick the company -</option>${list.map(c => `<option value="${esc(c)}" ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__other">+ Other (type it)…</option>`;
}
async function stationQaCompany(which, sel) {
  if (sel.value === '__other') {
    const v = await promptDialog({ title: 'Company name', message: 'Type the company - for a job that is not in the list.', placeholder: 'Company', confirmText: 'Use it' });
    const name = String(v || '').trim();
    stationQaSet(which + '_company', name || (stationQa && stationQa[which + '_company']) || '');
    sel.innerHTML = lcCompanyOptions(stationQa[which + '_company']);
    return;
  }
  stationQaSet(which + '_company', sel.value);
}
function stationQaRecentHtml() {
  if (stationQaRecent == null) return '<div class="empty">Loading…</div>';
  if (!stationQaRecent.length) return '<div style="color:var(--text2);">Nothing saved yet.</div>';
  return stationQaRecent.map(e => {
    const miss = lcMissing(e);
    return `<div class="lc-entry ${e.cleared ? 'ok' : 'no'}">
      <b>${esc(fmtDMY(e.entry_date))} ${esc(hm12(e.entry_time))}</b> &middot; ${esc(e.machine)} &middot; ${esc((e.sections || []).join(', '))}<br>
      Job ${esc(lcJobNo(e.prev_job))}${e.prev_company ? ' (' + esc(e.prev_company) + ')' : ''}${e.waste != null ? ` (waste ${esc(lcWaste(e.waste))})` : ''} &rarr; ${esc(lcJobNo(e.new_job))}${lcStartTime(e) ? ` (starts ${esc(lcStartShown(e))})` : ''} &middot; Line Cleared: ${e.cleared ? '<b class="lc-y">Y</b>' : `<b class="lc-x">N</b> (not ticked: ${miss.join(', ')})`} &middot; Line Manager: ${e.qc_cleared ? '<b class="lc-y">&#10003;</b>' : '<b class="lc-x">&#10007;</b>'}
      ${e.remarks ? `<br><span style="color:var(--text2);">${esc(e.remarks)}</span>` : ''}</div>`;
  }).join('');
}
async function stationQaSave(btn) {
  const q = stationQa;
  if (!q) return;
  if (!q.entry_date) { notify('Enter the date'); return; }
  if (!String(q.machine).trim()) { notify('Enter the machine name'); return; }
  // New Job can be filled in later (owner, 2026-11-14); Previous Job can be left empty (owner, 2026-11-30) - one of them is needed.
  if (!String(q.prev_job).trim() && !String(q.new_job).trim()) { notify('Enter the previous job or the new job'); return; }
  if (!q.form || !q.sections.length) { notify('Pick the section'); return; }
  if (String(q.waste).trim() !== '' && !(+q.waste >= 0)) { notify('Waste must be a number'); return; }
  const nums = lcPointNums(q.form, q.sections);
  const points = {};
  for (const n of nums) points[n] = !!q.points[n];
  if (btn) btn.disabled = true;
  try {
    const qaName = (stationPerson && stationPerson.name) || stationOperator.name;
    const row = await api('POST', '/api/station/line-clearance', { ...q, points, pin: stationOperator.pin, qa_name: qaName });
    // Both picked on a machine that does both (owner, 2026-12-01): the other form's entry too - the same machine, times
    // and jobs, its own sections and ticks; the waste is counted once (on the first).
    let row2 = null;
    if (q.extra && q.extra.sections.length) {
      const pts2 = {};
      for (const n of lcPointNums(q.extra.form, q.extra.sections)) pts2[n] = !!(q.extraPoints || {})[n];
      row2 = await api('POST', '/api/station/line-clearance', { ...q, form: q.extra.form, sections: q.extra.sections, points: pts2, waste: '', pin: stationOperator.pin, qa_name: qaName });
    }
    const say = r => r.cleared ? 'Line Cleared: Y' : `Line Cleared: N (not ticked: ${lcMissing(r).join(', ')})`;
    notify(row2 ? `Saved both - ${(row.sections || []).join(', ')}: ${say(row)} · ${(row2.sections || []).join(', ')}: ${say(row2)}` : 'Saved - ' + say(row));
    stationQa = { ...stationQaBlank(), entry_date: q.entry_date };
    stationQaRecent = [...(row2 ? [row2] : []), row, ...(stationQaRecent || [])].slice(0, 30);
    stationQaWaiting = (stationQaWaiting || []).filter(w => !(String(w.machine).toLowerCase() === String(row.machine).toLowerCase() && String(w.job_id) === String(row.prev_job).replace(/\D/g, '')));
    if (_stationQaWaitKeys) _stationQaWaitKeys = new Set(stationQaWaiting.map(w => w.machine + '|' + w.job_id));
    stationRender();
    stationQaLoadWaiting();
    const root = document.getElementById('station-root');
    if (root) root.scrollIntoView({ block: 'start' });
  } catch (e) {
    notify('Error: ' + e.message);
    if (btn) btn.disabled = false;
  }
}

