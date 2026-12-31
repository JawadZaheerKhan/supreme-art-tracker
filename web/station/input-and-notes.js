// ── On-screen number pad (tablet kiosk) ──────────────────────
// Tapping a station field slides this pad up from the bottom of the
// screen. Digits type into the field directly; Done dismisses. Tapping
// a different field while the pad is open just retargets it.
let stationPadKey = null;   // the full DOM id of the field currently being edited

// Save whatever's currently typed into station-field inputs (id starts
// "sf-") so a re-render (from add/remove pass) doesn't wipe it. Skips
// nothing — every field id is unique per pass, so this naturally handles
// Coating Sheets Qty, Waste Sheets, and the CTP checkbox alike.
// Carton Shipper boxes -> their hidden "qty x cartons" field. A "+" typed on
// the pad adds up ("800+800" = 1600). Qty with no carton count = 1 carton;
// a count alone stays a plain count.
function stationShipperCombine(q, n) {
  const num = s => { const t = String(s || '').trim(); if (!t) return ''; const v = t.split('+').reduce((a, x) => a + (parseFloat(x) || 0), 0); return v ? String(+v.toFixed(3)) : ''; };
  const qq = num(q), nn = num(n);
  if (qq && nn) return `${qq}x${nn}`;
  if (qq) return `${qq}x1`;
  return nn;
}
// Ready to Deliver (owner, 2026-11-14): Ready Cartons Qty = every Carton Shipper + Loose Carton Shipper
// line, qty in each x cartons (200x3 + loose 100x1 = 700) - so a wrong count shows up. Still typeable by hand;
// the next shipper change sets it again. Pasting too (owner, 2026-12-24): its Pasted Cartons Qty is the same sum of
// its Carton Shipper + Loose Carton Shipper lines.
function stationReadyAutoSum() {
  document.querySelectorAll('input[id^="sf-delivered_cartons_qty-p"], input[id^="sf-pasted_cartons_qty-p"]').forEach(r => {
    const pass = r.dataset.pass;
    let total = 0, any = false;
    for (const key of ['ready_packets_qty', 'loose_shipper_qty']) {
      const h = document.getElementById(`sf-${key}-p${pass}`);
      if (!h) continue;
      const n = parseInt(h.dataset.lines, 10) || 1;
      for (let k = 0; k < n; k++) {
        const q = document.getElementById(`${h.id}-q${k}`), c = document.getElementById(`${h.id}-n${k}`);
        if (!q || !c) continue;
        const l = shipperParse(stationShipperCombine(q.value, c.value));   // a qty with no carton count = 1 carton
        if (l.per > 0 && l.cartons > 0) { total += l.per * l.cartons; any = true; }
      }
    }
    if (any) { r.value = String(+total.toFixed(3)); r.dataset.auto = '1'; }
    else if (r.dataset.auto === '1') { r.value = ''; r.dataset.auto = ''; }
  });
}
function stationShipperSync() {
  document.querySelectorAll('input.station-shipper-val').forEach(h => {
    const n = parseInt(h.dataset.lines, 10) || 1;
    const parts = [], types = [];
    let missing = false;
    for (let k = 0; k < n; k++) {
      const q = document.getElementById(`${h.id}-q${k}`), c = document.getElementById(`${h.id}-n${k}`);
      const t = document.getElementById(`${h.id}-t${k}`);
      if (q && c) {
        const v = stationShipperCombine(q.value, c.value);
        if (v) {
          parts.push(v);
          const id = t ? (parseInt(t.value, 10) || null) : null;
          types.push(id);
          if (!id) missing = true;
        }
        if (t) t.classList.toggle('is-missing', !!v && !(parseInt(t.value, 10) > 0) && t.dataset.check === '1');
      }
    }
    h.value = parts.join('+');
    // One carton type id per saved line, in the same order (see stationSubmit).
    h.dataset.types = JSON.stringify(types);
    h.dataset.missing = missing ? '1' : '';
  });
}
// ── Station carton types (owner, 2026-10-14) ──────────────────
// Each Carton Shipper / Loose line picks its carton type; saving makes the
// Carton Shippers stock follow (server: syncStationCartons).
let stationCartonTypes = null;       // [{id, name, size, ply, hidden}] - null until loaded
let stationCartonTypesLoading = false;
let stationCartonTypesFailed = false; // the list didn't load - no retry loop; retried on the next job opened
async function stationLoadCartonTypes() {
  if (stationCartonTypesLoading || stationCartonTypesFailed) return;
  stationCartonTypesLoading = true;
  // A failed load stays null (types unknown) - it used to become [] ("no
  // types"), and a save then wiped the job's saved types and gave its
  // cartons back to stock (2026-10-16 review).
  try { stationCartonTypes = await api('GET', '/api/station/carton-types'); }
  catch { stationCartonTypes = null; stationCartonTypesFailed = true; }
  stationCartonTypesLoading = false;
  if (stationView === 'update') { stationSnapshotDraft(); stationRender(); }
}
// The carton type boxes can be trusted: the list is loaded and every box is live.
function stationCartonTypesReady() {
  return Array.isArray(stationCartonTypes) && !document.querySelector('select.station-shipper-type[disabled]');
}
function stationCartonTypeText(t) { return [t.name, t.size, t.ply].filter(Boolean).join(' · '); }
// firstOfPass: set on the first Carton Shipper line, whose pick the Loose
// lines of the same pass follow (data-follow) until changed by hand.
function stationCartonTypeSelectHtml(id, value, follow, firstOfPass) {
  if (stationCartonTypes === null) {
    stationLoadCartonTypes();
    return `<select class="station-shipper-type" id="${id}" disabled><option value="">${stationCartonTypesFailed ? 'Carton types did not load - the saved type is kept' : 'Loading carton types…'}</option></select>`;
  }
  const list = stationCartonTypes.filter(t => !t.hidden || String(t.id) === String(value));
  if (!list.length) return `<div class="station-shipper-type-none">No carton types yet — add them in Carton Shippers</div>`;
  // Just the name in the narrow box (size / ply on hover).
  return `<select class="station-shipper-type" id="${id}" data-check="0"${follow ? ' data-follow="1"' : ''}${firstOfPass !== null ? ` data-first-of-pass="${firstOfPass}"` : ''} onchange="stationCartonTypeChanged(this)">
    <option value="">Carton type…</option>
    ${list.map(t => `<option value="${t.id}" title="${esc(stationCartonTypeText(t))}"${String(t.id) === String(value) ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}
  </select>`;
}
function stationCartonTypeChanged(el) {
  el.dataset.follow = '';
  el.classList.remove('is-missing');
  // The first Carton Shipper line: Loose lines still following it move too.
  if (el.dataset.firstOfPass !== undefined) {
    document.querySelectorAll(`select.station-shipper-type[data-follow="1"][id^="sf-loose_shipper_qty-p${el.dataset.firstOfPass}-t"]`)
      .forEach(s => { s.value = el.value; });
  }
}
// Shown after a save: carton types the Station took below zero, or a sync
// problem. Plain text - notify() shows text, not HTML.
function stationCartonNote(updated) {
  if (!updated) return '';
  if (updated.carton_error) return ` · ⚠ carton stock not updated (${updated.carton_error})`;
  const below = Array.isArray(updated.carton_warning) ? updated.carton_warning : [];
  return below.length ? ` · ⚠ below zero in carton stock: ${below.map(b => `${b.name} (${Number(b.balance).toLocaleString()})`).join(', ')}` : '';
}
// Lines shown per shipper field (by its field id), beyond what is saved.
let stationShipperLineCount = {};
function stationShipperAddLine(fieldId) {
  stationSnapshotDraft();
  const h = document.getElementById(fieldId);
  stationShipperLineCount[fieldId] = ((h && parseInt(h.dataset.lines, 10)) || 1) + 1;
  stationRender();
}
// Drop line k: the lines under it move up one (their typed values too).
function stationShipperRemoveLine(fieldId, k) {
  stationSnapshotDraft();
  const h = document.getElementById(fieldId);
  const n = (h && parseInt(h.dataset.lines, 10)) || 1;
  // Types move up with the numbers - only while the type boxes are live (a
  // loading box reads '' and would hide the saved types).
  const moveTypes = stationCartonTypesReady();
  for (let i = k; i < n - 1; i++) {
    for (const s of (moveTypes ? ['q', 'n', 't'] : ['q', 'n'])) {
      const next = document.getElementById(`${fieldId}-${s}${i + 1}`);
      stationDraftValues[`${fieldId}-${s}${i}`] = next ? next.value : '';
    }
  }
  delete stationDraftValues[`${fieldId}-q${n - 1}`]; delete stationDraftValues[`${fieldId}-n${n - 1}`]; delete stationDraftValues[`${fieldId}-t${n - 1}`];
  stationShipperLineCount[fieldId] = Math.max(1, n - 1);
  // A saved line removed: the field's saved value must not bring it back.
  if (h) {
    const parts = [];
    for (let i = 0; i < n - 1; i++) {
      const v = stationShipperCombine(stationDraftValues[`${fieldId}-q${i}`], stationDraftValues[`${fieldId}-n${i}`]);
      if (v) parts.push(v);
    }
    stationShipperOverride[fieldId] = parts.join('+');
  }
  stationRender();
  stationReadyAutoSum();
}
// After a line is removed, what the field holds until it is saved.
let stationShipperOverride = {};
function stationSnapshotDraft() {
  stationShipperSync();
  document.querySelectorAll('.station-update [id^="sf-"]').forEach(el => {
    if (el.dataset.follow === '1') return;   // a Loose type still following the first Carton Shipper line
    if (el.tagName === 'SELECT' && el.disabled) return;   // carton types still loading - nothing picked yet
    stationDraftValues[el.id] = el.type === 'checkbox' ? el.checked : el.value;
  });
}

// Add another empty pass row at the bottom of the field grid. Triggered
// by the red + button on the last pass. Pass count belongs to the
// active job, so opening a different job naturally resets it.
function stationAddPass() {
  stationSnapshotDraft();
  stationPassCount = (stationPassCount || 1) + 1;
  stationRender();
}

// Drop the last pass row — paired with stationAddPass for the accidental
// extra-click case. Only affects the in-page UI count; rows already
// saved on the server come back on the next render because the count
// is re-derived from existing entries[] in stationUpdateHtml.
function stationRemovePass() {
  stationSnapshotDraft();
  if (stationPassCount > 1) stationPassCount--;
  stationRender();
}

// Printing-only Nx multiplier button — clicking the already-selected value
// toggles it back off (plain single entry). `current` is what's actually
// on screen right now (may be a previously-SAVED multiplier, not just an
// in-session pick), so toggling off stores the explicit "1" sentinel
// rather than leaving stationPrintMult[passIdx] undefined — undefined
// means "not touched yet, fall back to the saved value" (see savedMultOf
// in stationUpdateHtml), which would otherwise make an explicit "turn it
// off" click silently do nothing on an already-saved multiplied pass.
// Snapshot first so re-rendering the panel doesn't wipe typed qty/waste.
// Entry date & time (owner, 2026-12-15): on a green-dot entry each pass shows the date and time it was entered, to
// correct when they are wrong. Left as they are, the entry keeps its own; a new pass left empty is now.
function stationWhenBoxHtml(passIdx, m, j, stIdx) {
  const pad = n => String(n).padStart(2, '0');
  const date = m && m.date ? String(m.date).slice(0, 10) : '';
  let time = '';
  const own = m && m.at ? new Date(m.at) : null;
  if (own && isFinite(own.getTime())) time = pad(own.getHours()) + ':' + pad(own.getMinutes());
  else if (m && !m.time_fixed && date && j && !Array.isArray(j.log)) {
    // The history isn't here yet: the time goes in once it is, unless the box was touched.
    loadJobLog(j.id).then(log => {
      const el = document.getElementById(`sf-when-t-p${passIdx}`);
      if (!el || stationJobId !== j.id || el.value || el.dataset.was) return;
      const t = (/id="sf-when-t-p\d+" value="[^"]*" data-was="([^"]*)"/.exec(stationWhenBoxHtml(passIdx, m, { ...j, log }, stIdx)) || [])[1];
      if (t) { el.value = t; el.dataset.was = t; }
    }).catch(() => { /* the day only */ });
  } else if (m && !m.time_fixed && date && j) {
    // An older entry: the time the job card shows for it (from the history).
    try {
      const log = jcStageLog(j).filter(l => l.stage === STAGES[stIdx] && !l.jobCard && (!m.machine || !l.machine || String(l.machine).trim().toLowerCase() === String(m.machine).trim().toLowerCase()));
      const d = new Date(date + 'T00:00');
      const hit = log.find(l => { const x = new Date(l.ms); return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth() && x.getDate() === d.getDate(); });
      if (hit) { const x = new Date(hit.ms); time = pad(x.getHours()) + ':' + pad(x.getMinutes()); }
    } catch (e) { /* the day only */ }
  }
  const st = 'padding:4px 6px;border:1px solid var(--border);border-radius:6px;font-size:13px;';
  // What was typed survives a redraw (+ pass etc.) - the form's draft.
  const dv = id => (typeof stationDraftValues !== 'undefined' && stationDraftValues[id] !== undefined ? stationDraftValues[id] : null);
  const dShown = dv(`sf-when-d-p${passIdx}`) ?? date, tShown = dv(`sf-when-t-p${passIdx}`) ?? time;
  return `<div class="station-when" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 6px;font-size:12px;color:var(--text2);">
    <span style="font-weight:700;color:#1e40af;">Entry date &amp; time</span>
    <input type="date" id="sf-when-d-p${passIdx}" value="${esc(dShown)}" data-was="${esc(date)}" style="${st}">
    <input type="time" id="sf-when-t-p${passIdx}" value="${esc(tShown)}" data-was="${esc(time)}" style="${st}">
    <span>${m ? 'keeps its own - change only if wrong' : 'empty = now'}</span></div>`;
}
// The changed boxes -> { key: { entryIndex: { date, at } } } for the server, by the same pass -> entry mapping as the
// numbers (passReal: the Coatings form's own). null: nothing changed.
function stationEntryTimesPatch(fields, patch, passReal) {
  const out = {};
  let n = 0, bad = '';
  for (let p = 0; p < (stationPassCount || 1); p++) {
    const d = document.getElementById(`sf-when-d-p${p}`), t = document.getElementById(`sf-when-t-p${p}`);
    if (!d || !d.value) continue;
    if (d.value === d.dataset.was && (!t || t.value === t.dataset.was)) continue;
    const at = t && t.value ? new Date(d.value + 'T' + t.value) : null;
    if (at && at.getTime() > Date.now() + 5 * 60000) { bad = 'The entry date & time can not be later than now.'; break; }
    for (const f of fields) {
      const v = patch[f.key];
      const vals = Array.isArray(v) ? v : (p === 0 && v != null ? [v] : []);
      const pr = passReal[f.key];
      const real = pr ? (p < pr.vis.length ? pr.vis[p] : pr.len + (p - pr.vis.length)) : p;
      if (!String(vals[real] == null ? '' : vals[real]).trim()) continue;
      (out[f.key] = out[f.key] || {})[real] = { date: d.value, at: at ? at.toISOString() : null };
      n++;
    }
  }
  if (bad) return { error: bad };
  return n ? out : null;
}
function stationSetPrintMult(passIdx, mult, current) {
  stationSnapshotDraft();
  stationPrintMult[passIdx] = (current === mult) ? 1 : mult;
  stationRender();
}

// Admin / PM only: delete one already-saved pass from a job's particulars.
// Called from the × next to a pass label. Confirms first (irreversible),
// then posts field keys + the real entries[] index; the server rebuilds
// derived quantity strings and refreshes the job. placesJson is a JSON
// string { field key: entries[] index } for this pass (usually 1-2 keys).
// A coating entry of a Die + coating (or Print + Lacquer) run, opened from the job card's dot (owner, 2026-12-29: "i
// have to fix this die+emboss entry to remove die from it"): the entry says so, and "Not with Die Cutting" takes the
// mark off - its sheets count under the coating again - and offers to delete that run's Die Cutting entry too.
function stationSameRunEntry(j, fields, places) {
  const k = fields[0] && fields[0].key;
  const row = k && j.particulars && j.particulars[k];
  const e = row && Array.isArray(row.entries) ? row.entries[places[k]] : null;
  if (!e || !(e.with_die || e.with_print)) return null;
  return { e, stage: e.with_die ? 'Die Cutting' : 'Printing' };
}
// The Die Cutting entry saved in the same run: same machine, same day, same sheets (the nearest in time if more).
function stationSameRunDieIdx(j, e) {
  const ent = j.particulars && j.particulars.die_cutting_sheets && Array.isArray(j.particulars.die_cutting_sheets.entries) ? j.particulars.die_cutting_sheets.entries : [];
  const mc = String(e.machine || '').trim().toLowerCase(), q = parseFloat(String(e.qty || '').replace(/,/g, ''));
  const at = e.at ? Date.parse(e.at) : NaN;
  let best = -1, bestGap = Infinity;
  ent.forEach((d, i) => {
    if (!d || String(d.machine || '').trim().toLowerCase() !== mc || (d.date || '') !== (e.date || '')) return;
    if (parseFloat(String(d.qty || '').replace(/,/g, '')) !== q) return;
    const gap = isFinite(at) && d.at ? Math.abs(Date.parse(d.at) - at) : 1e12;
    if (gap < bestGap) { best = i; bestGap = gap; }
  });
  return best;
}
function stationSameRunHtml(j, fields, places) {
  const r = stationSameRunEntry(j, fields, places);
  if (!r || !(isAdmin() || isProductionManager())) return '';
  return `<div class="ceo-hide" style="margin:8px 0;padding:10px 12px;border:2px solid #7c3aed;border-radius:10px;background:#f5f3ff;color:#2e1065;display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
      <div style="flex:1 1 280px;"><b>Done in the same run as ${r.stage}</b><div style="font-size:12.5px;">Its sheets count under ${r.stage} in the reports.</div></div>
      <button type="button" class="btn bf-no" onclick="stationSameRunOff(${j.id}, '${esc(JSON.stringify(places))}')">Not with ${r.stage} - take it off</button>
    </div>`;
}
async function stationSameRunOff(jobId, placesJson) {
  const j = jobs.find(x => x.id === jobId);
  let places; try { places = JSON.parse(placesJson); } catch { places = {}; }
  const fields = Object.keys(places).map(key => ({ key }));
  const r = j ? stationSameRunEntry(j, fields, places) : null;
  if (!r) return;
  const what = (stationOperator && stationOperator.finish) || 'coating';
  const day = r.e.date ? fmtDMY(r.e.date) : '';
  if (!(await confirmDialog({ title: `Take ${r.stage} off this ${what} entry?`,
    message: `The ${what} entry (${r.e.qty} sheets${day ? ', ' + day : ''}) stays. It will no longer be marked as done with ${r.stage}, so its sheets count under ${what} in the reports.`,
    confirmText: `Take ${r.stage} off`, cancelText: 'Cancel' }))) return;
  // The Die Cutting entry of that run: asked separately (a Print + Lacquer run's printing is real - never offered).
  let dieIdx = r.stage === 'Die Cutting' ? stationSameRunDieIdx(j, r.e) : -1;
  if (dieIdx >= 0) {
    const d = j.particulars.die_cutting_sheets.entries[dieIdx];
    if (!(await confirmDialog({ title: 'Delete its Die Cutting entry too?', danger: true,
      message: `Saved in the same run:\n\nDie Cutting · ${d.qty} sheets · ${d.machine || ''}${d.date ? ' · ' + fmtDMY(d.date) : ''}${d.operator ? ' · ' + d.operator : ''}\n\nDelete it if die cutting was not done in that run. Keep it if it was done.`,
      confirmText: 'Delete it too', cancelText: 'Keep it' }))) dieIdx = -1;
  }
  showSaving(true);
  try {
    let updated = await api('POST', `/api/jobs/${jobId}/particulars/same-run-off`, { places });
    let msg = `${r.stage} taken off`;
    if (dieIdx >= 0) {
      try {
        updated = await api('POST', `/api/jobs/${jobId}/particulars/delete-entry`, { idx: dieIdx, keys: ['die_cutting_sheets', 'die_cutting_waste'] });
        msg += ' · its Die Cutting entry deleted';
      } catch (e) { msg += ` · the Die Cutting entry was NOT deleted (${e.message}) - delete it from its own row`; }
    }
    if (updated && updated.id) { const i = jobs.findIndex(x => x.id === updated.id); if (i !== -1) jobs[i] = { ...jobs[i], ...updated }; }
    stationDraftValues = {}; stationShipperOverride = {}; stationPassCount = 1; stationJobPassKey = null; stationPrintMult = {};
    stationRender();
    notify(msg);
  } catch (e) { notify('Error: ' + (e.message || String(e))); }
  showSaving(false);
}
async function stationDeleteEntry(jobId, placesJson) {
  const isPrivileged = isAdmin() || isProductionManager();
  const stationPin   = stationOperator && stationOperator.pin;
  // Either admin/PM (auth cookie is enough) or a PIN'd operator whose
  // machine matches the entry (server verifies). No other caller has a
  // valid combination.
  if (!isPrivileged && !stationPin) return;
  let places;
  try { places = JSON.parse(placesJson); } catch { places = {}; }
  const idxs = [...new Set(Object.values(places))];
  if (!idxs.length) return;
  const ok = await confirmDialog({
    title: 'Delete this saved entry?',
    message: 'This removes the entry from the job’s history and the totals recalculate immediately. This cannot be undone from the app.',
    danger: true,
    confirmText: 'Delete',
  });
  if (!ok) return;
  try {
    let updated = null;
    for (const idx of idxs) {
      const body = { idx, keys: Object.keys(places).filter(k => places[k] === idx) };
      if (stationPin) body.pin = stationPin;
      updated = await api('POST', `/api/jobs/${jobId}/particulars/delete-entry`, body);
    }
    // Merge the updated job back into memory so the station re-render
    // picks up fresh entries[] without another full loadJobs round-trip.
    if (updated && updated.id) {
      const i = jobs.findIndex(j => j.id === updated.id);
      if (i !== -1) jobs[i] = updated;
    }
    // Draw from what is saved: kept values are per pass slot, so after a
    // pass is removed they would draw the deleted numbers onto the next pass
    // and the next Save would write them back (2026-10-16 review).
    stationDraftValues = {};
    stationShipperOverride = {};
    // Reset the pass counter so the render re-derives from entries[].
    stationPassCount = 1;
    stationJobPassKey = null;
    stationPrintMult = {};
    stationRender();
    notify('Entry deleted' + stationCartonNote(updated));
  } catch (e) {
    notify('Error: ' + (e.message || String(e)));
  }
}

function stationOpenPad(inputId, label) {
  // Dismiss the QWERTY if it was up — they share the bottom of the screen.
  stationCloseQwerty();
  // Back-compat: callers used to pass just the field key. If the value
  // doesn't start with 'sf-' assume it's a bare key and prefix it.
  stationPadKey = String(inputId).startsWith('sf-') ? inputId : ('sf-' + inputId);
  stationResetIdle();
  // Highlight the active field, clear highlight from the others.
  document.querySelectorAll('.numpad-target').forEach(i => i.classList.remove('numpad-active'));
  const input = document.getElementById(stationPadKey);
  if (input) input.classList.add('numpad-active');
  let pad = document.getElementById('station-numpad');
  if (!pad) {
    pad = document.createElement('div');
    pad.id = 'station-numpad';
    pad.className = 'station-numpad';
    document.getElementById('station-mode').appendChild(pad);
    document.getElementById('station-mode').classList.add('numpad-open');
  }
  const keys = ['1','2','3','4','5','6','7','8','9','back','0','plus','done'].map(k => {
    if (k === 'back') return `<button class="numpad-key numpad-fn" onclick="stationPadBack()">⌫</button>`;
    if (k === 'done') return `<button class="numpad-key numpad-done" onclick="stationPadDone()">Done</button>`;
    if (k === 'plus') return `<button class="numpad-key numpad-op" onclick="stationPadPress('+')">+</button>`;
    return `<button class="numpad-key" onclick="stationPadPress('${k}')">${k}</button>`;
  }).join('');
  // Live-value strip inside the numpad — mirrors the actual input value
  // so the operator can always see what they've typed, even when the
  // sheet slides up and covers the real input field below (was the whole
  // reason they had to hit Done just to peek at the value).
  const initialValue = input ? (input.value || '') : '';
  pad.innerHTML = `
    <div class="numpad-head">
      <span class="numpad-label">${esc(label || '')}</span>
      <button class="btn btn-sm" onclick="stationPadClear()">Clear</button>
    </div>
    <div class="numpad-value" id="numpad-value-display">${esc(initialValue) || '<span style="color:var(--text3);font-weight:500;">0</span>'}</div>
    <div class="numpad-grid">${keys}</div>`;
  // Scroll the field into view above the pad.
  if (input) setTimeout(() => input.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
}

function stationPadInput() { return stationPadKey ? document.getElementById(stationPadKey) : null; }
// Sync the numpad's live-value strip with the underlying input so what
// the operator sees on the numpad matches what will get submitted.
function stationPadSyncDisplay() {
  const disp = document.getElementById('numpad-value-display');
  const input = stationPadInput();
  if (!disp) return;
  const v = input ? (input.value || '') : '';
  disp.innerHTML = v ? esc(v) : '<span style="color:var(--text3);font-weight:500;">0</span>';
}
function stationPadPress(d) {
  const input = stationPadInput();
  if (!input) return;
  if (input.value.length >= 20) return;         // sanity cap — leaves room for sums like 5000+3000+2000
  input.value = input.value + d;
  stationPadSyncDisplay();
  stationResetIdle();
  stationPadShipperSum(input);
}
function stationPadBack()  { const i = stationPadInput(); if (i) i.value = i.value.slice(0, -1); stationPadSyncDisplay(); stationResetIdle(); stationPadShipperSum(i); }
function stationPadClear() { const i = stationPadInput(); if (i) i.value = ''; stationPadSyncDisplay(); stationResetIdle(); stationPadShipperSum(i); }
// A key on the pad is typing too (2026-12-24): what listens to the box hears it - at CTP the product's plates follow
// No. of Colors (on the tablet they did not, so the product was never marked changed and its plates were never saved).
function stationPadShipperSum(i) {
  if (!i) return;
  if (i.classList.contains('station-shipper-in')) stationReadyAutoSum();
  else i.dispatchEvent(new Event('input', { bubbles: true }));
}
function stationPadDone()  { stationClosePad(); }
function stationClosePad() {
  stationPadKey = null;
  const pad = document.getElementById('station-numpad');
  if (pad) pad.remove();
  const mode = document.getElementById('station-mode');
  if (mode) mode.classList.remove('numpad-open');
  document.querySelectorAll('.numpad-target').forEach(i => i.classList.remove('numpad-active'));
}

// ── On-screen QWERTY pad (tablet kiosk) ──────────────────────
// Mirrors the number-pad pattern: tapping a text field slides up a
// QWERTY layout. The pad always opens lower-case; Shift caps the next
// key OR caps-locks on double-tap. Space, Backspace, Return, Done.
// Closing the active field's QWERTY doesn't fire the form's submit —
// Done just dismisses the sheet.
let stationQwertyTargetId = null;
let stationQwertyShift = 0; // 0 = off, 1 = next-key, 2 = caps-lock

const QWERTY_ROWS = [
  ['q','w','e','r','t','y','u','i','o','p'],
  ['a','s','d','f','g','h','j','k','l'],
  ['z','x','c','v','b','n','m'],
];

function stationOpenQwerty(targetId, label) {
  // Close the numpad if it was open — they share screen real estate.
  stationClosePad();
  stationQwertyTargetId = targetId;
  stationQwertyShift = 0;
  stationResetIdle();
  document.querySelectorAll('.qwerty-target').forEach(i => i.classList.remove('qwerty-active'));
  const input = document.getElementById(targetId);
  if (input) input.classList.add('qwerty-active');
  let pad = document.getElementById('station-qwerty');
  if (!pad) {
    pad = document.createElement('div');
    pad.id = 'station-qwerty';
    pad.className = 'station-qwerty';
    document.getElementById('station-mode').appendChild(pad);
    document.getElementById('station-mode').classList.add('qwerty-open');
  }
  stationRenderQwerty(label || '');
  if (input) setTimeout(() => input.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
}

function stationRenderQwerty(label) {
  const pad = document.getElementById('station-qwerty');
  if (!pad) return;
  const shiftOn = stationQwertyShift > 0;
  const shiftLockClass = stationQwertyShift === 2 ? ' qwerty-on' : (stationQwertyShift === 1 ? ' qwerty-on' : '');
  const mkKey = (ch) => `<button class="qwerty-key" onclick="stationQwertyPress('${ch}')">${shiftOn ? ch.toUpperCase() : ch}</button>`;
  const row1 = QWERTY_ROWS[0].map(mkKey).join('');
  const row2 = QWERTY_ROWS[1].map(mkKey).join('');
  const row3Keys = QWERTY_ROWS[2].map(mkKey).join('');
  pad.innerHTML = `
    <div class="qwerty-head">
      <span class="qwerty-label">${esc(label)}</span>
      <button class="btn btn-sm" onclick="stationQwertyClear()">Clear</button>
    </div>
    <div class="qwerty-row">${row1}</div>
    <div class="qwerty-row">${row2}</div>
    <div class="qwerty-row">
      <button class="qwerty-key qwerty-fn qwerty-shift${shiftLockClass}" onclick="stationQwertyShiftPress()">&#8679;</button>
      ${row3Keys}
      <button class="qwerty-key qwerty-fn" onclick="stationQwertyBack()">&#9003;</button>
    </div>
    <div class="qwerty-row">
      <button class="qwerty-key qwerty-fn" onclick="stationQwertyPress(',')">,</button>
      <button class="qwerty-key qwerty-fn" onclick="stationQwertyPress('.')">.</button>
      <button class="qwerty-key qwerty-space" onclick="stationQwertyPress(' ')">space</button>
      <button class="qwerty-key qwerty-fn" onclick="stationQwertyEnter()">&#9166;</button>
      <button class="qwerty-key qwerty-done" onclick="stationCloseQwerty()">Done</button>
    </div>`;
}

function stationQwertyInput() { return stationQwertyTargetId ? document.getElementById(stationQwertyTargetId) : null; }

function stationQwertyPress(ch) {
  const input = stationQwertyInput();
  if (!input) return;
  const out = stationQwertyShift > 0 ? ch.toUpperCase() : ch;
  input.value = (input.value || '') + out;
  if (stationQwertyShift === 1) { stationQwertyShift = 0; stationRenderQwerty(''); }
  // Fire the input event so any oninput listeners (idle reset, autosize) run.
  input.dispatchEvent(new Event('input', { bubbles: true }));
  stationResetIdle();
}
function stationQwertyShiftPress() {
  // Tap once → cap next; tap again → caps lock; tap again → off.
  stationQwertyShift = (stationQwertyShift + 1) % 3;
  stationRenderQwerty('');
}
function stationQwertyBack() {
  const input = stationQwertyInput();
  if (!input) return;
  input.value = (input.value || '').slice(0, -1);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  stationResetIdle();
}
function stationQwertyEnter() {
  const input = stationQwertyInput();
  if (!input) return;
  input.value = (input.value || '') + '\n';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  stationResetIdle();
}
function stationQwertyClear() {
  const input = stationQwertyInput();
  if (input) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); }
  stationResetIdle();
}
function stationCloseQwerty() {
  stationQwertyTargetId = null;
  stationQwertyShift = 0;
  const pad = document.getElementById('station-qwerty');
  if (pad) pad.remove();
  const mode = document.getElementById('station-mode');
  if (mode) mode.classList.remove('qwerty-open');
  document.querySelectorAll('.qwerty-target').forEach(i => i.classList.remove('qwerty-active'));
}

// Crisp microphone glyph for the Record-voice button. An inline SVG renders
// the same on every tablet (some Androids fall back to colourless dingbats
// for the emoji mic, others render it tiny). class="rec-ico" picks up the
// 28×28 sizing + fill from the .station-rec-btn CSS.
function micIconSvg() {
  return `<svg class="rec-ico" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/>
  </svg>`;
}

// Stop-square glyph used while recording — solid square, ≥4mm high so a
// gloved finger sees it.
function stopIconSvg() {
  return `<svg class="rec-ico" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M6 6h12v12H6z"/>
  </svg>`;
}

// ── Station notes: voice recorder + send ────────────────────
// Tap to record, tap again to stop (hold-to-record is unreliable on
// tablets). 60s auto-stop. The finished clip previews inline so the
// operator can listen before sending; Send posts voice if recorded,
// otherwise the typed text.
async function stationRecToggle() {
  stationResetIdle();
  const btn = document.getElementById('sn-rec-btn');
  if (stationRec && stationRec.state === 'recording') { stationRec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Chrome/Android records webm+opus; Safari/iPad records mp4+aac.
    const mime = (window.MediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) ? 'audio/webm;codecs=opus'
               : (window.MediaRecorder && MediaRecorder.isTypeSupported('audio/mp4')) ? 'audio/mp4' : '';
    stationRec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    stationRecStart = Date.now();
    stationRec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    stationRec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      if (stationRecTimer) { clearTimeout(stationRecTimer); stationRecTimer = null; }
      const blob = new Blob(chunks, { type: stationRec.mimeType || 'audio/webm' });
      const startedAt = stationRecStart;
      stationRec = null;
      const reader = new FileReader();
      reader.onload = () => {
        // Append (not replace) — every tap of Record voice stacks another
        // clip in the queue. Send posts each as its own note.
        stationRecBlobs.push({
          dataUrl: reader.result,
          mime: blob.type,
          duration: Math.round((Date.now() - startedAt) / 1000),
        });
        stationRenderRecPreview();
        // If stationSubmit kicked the recorder to flush, resolve the
        // promise it's awaiting so it can read the freshly-pushed blob.
        if (stationRecFlushResolve) {
          const fn = stationRecFlushResolve;
          stationRecFlushResolve = null;
          fn();
        }
      };
      reader.readAsDataURL(blob);
    };
    stationRec.start();
    if (btn) { btn.classList.add('recording'); btn.innerHTML = stopIconSvg() + ' Stop recording'; }
    // Hard cap — keeps the base64 payload comfortably under the 3MB guard.
    stationRecTimer = setTimeout(() => { if (stationRec && stationRec.state === 'recording') stationRec.stop(); }, 60000);
  } catch (e) {
    notify('Microphone not available — check tablet permissions');
  }
}

// Render the queue of pending voice clips, with per-clip delete. Also drives
// the Record-button label: empty queue → "Record voice", one+ in queue →
// "Record another". Called whenever the queue changes.
function stationRenderRecPreview() {
  const prev = document.getElementById('sn-preview');
  if (prev) {
    prev.innerHTML = stationRecBlobs.length ? stationRecBlobs.map((clip, i) => `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
        <span style="font-size:13px;font-weight:700;color:var(--text2);min-width:22px;">${i + 1}.</span>
        <audio controls src="${clip.dataUrl}" style="flex:1;height:46px;"></audio>
        <button class="btn btn-sm bf-delete" onclick="stationRecRemove(${i})" title="Delete this clip">Delete</button>
      </div>`).join('') : '';
  }
  const b = document.getElementById('sn-rec-btn');
  if (b) {
    b.classList.remove('recording');
    b.innerHTML = micIconSvg() + ' ' + (stationRecBlobs.length ? 'Record another' : 'Record voice');
  }
}

function stationRecRemove(i) {
  stationRecBlobs.splice(i, 1);
  stationRenderRecPreview();
  stationResetIdle();
}

// Abort any in-flight recording (screen change / logout) without saving.
function stationRecAbort() {
  if (stationRecTimer) { clearTimeout(stationRecTimer); stationRecTimer = null; }
  if (stationRec && stationRec.state === 'recording') {
    stationRec.onstop = () => { stationRec = null; };
    try { stationRec.stop(); } catch {}
  }
  stationRec = null;
  stationRecBlobs = [];
}

// Fired by onplay of an incoming voice note (and used for text below) —
// flips the "new" badge off for the queue list.
function stationNoteHeard(noteId) {
  const n = stationNotes.find(x => x.id === noteId);
  if (n && !n.heard_at) {
    n.heard_at = new Date().toISOString();
    api('POST', `/api/station-notes/${noteId}/heard`).catch(() => {});
  }
}

// Open the Skip-to-stage chooser. Lists every downstream stage with a
// hint about how many intermediate stations the job will fly past. The
// modal closes itself before stationSubmit fires so the operator sees
// the toast instead of the chooser.
function stationOpenSkip() {
  const j = jobs.find(x => x.id === stationJobId);
  if (!j || !stationOperator) return;
  const stIdx = stationOperator.stage_index;
  // Delivered (last stage) is never a valid skip target from a station.
  // Operators can only advance up to Ready to Deliver; the delivery
  // stage flips only when a shipment hits the booked qty via the
  // Record Delivery flow (or admin finalize).
  const deliveredIdx = STAGES.length - 1;
  const opts = STAGES.map((s, i) => {
    if (i <= stIdx) return null;
    if (i === deliveredIdx) return null;
    const gap = i - stIdx - 1;
    const hint = gap === 0
      ? 'Next stage (same as Done)'
      : `Skip ${gap} stage${gap > 1 ? 's' : ''}`;
    return `<button class="station-skip-opt" onclick="stationSkipTo(${i})">
      <div><div class="skip-name">${esc(s)}</div><div class="skip-hint">${hint}</div></div>
      <div class="skip-arrow">&rsaquo;</div>
    </button>`;
  }).filter(Boolean).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>Skip to which stage?</h2>
    <p style="color:var(--text2);font-size:13px;margin:0 0 8px;line-height:1.4;">Any stages between here and the one you pick are marked done in the job's history with a 'Skipped' note. Use this when one machine handles two stages (e.g. Printing + Coatings) or when the job ships direct to Ready to Deliver.</p>
    <div class="station-skip-grid">${opts}</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
    </div>
  </div>`);
}

async function stationSkipTo(target) {
  closeModal();
  await stationSubmit(true, target);
}

// The boxes of this stage still empty on the screen (owner, 2026-12-28). CTP: Shade Card or No Shade Card, Artworks &
// Matter Approval, No. of Colors and Plates (the leaflets are not needed). Other stages: every number box but the Loose
// Carton Shipper (a job may have none).
function stationEmptyFields(fields, stIdx) {
  const filled = key => [...document.querySelectorAll(`[id^="sf-${key}-p"]`)].some(el => el.type === 'checkbox' ? el.checked : String(el.value || '').trim() !== '');
  if (stIdx === 0) {
    const gaps = [];
    if (!filled('shade_card') && !filled('no_shade_card')) gaps.push('Shade Card or No Shade Card');
    if (!filled('artworks_matter_approval')) gaps.push('Artworks & Matter Approval');
    if (!filled('no_of_colors')) gaps.push('No. of Colors');
    if (!filled('plates')) gaps.push('Plates');
    return gaps;
  }
  return (fields || []).filter(f => f.type !== 'checkbox' && f.key !== 'loose_shipper_qty' && document.querySelector(`[id^="sf-${f.key}-p"]`) && !filled(f.key)).map(f => f.label);
}
async function stationSubmit(advance, skipTo) {
  const j = jobs.find(x => x.id === stationJobId);
  if (!j || !stationOperator) return;
  const stIdx = stationOperator.stage_index;
  const finish = stationActiveFinish(j);
  const fields = stIdx === 2 ? stationCoatingsFields(stationOperator, j, finish) : (STATION_STAGE_FIELDS[stIdx] || []);
  stationShipperSync();
  const patch = {};
  // Decide whether to use the legacy single-string payload or the new
  // array-of-passes payload. If the job already has entries[] for any
  // field OR the operator added an extra pass via the + button, send
  // arrays so the server preserves per-day attribution.
  const anyExisting = fields.some(f =>
    Array.isArray(j.particulars && j.particulars[f.key] && j.particulars[f.key].entries)
    && j.particulars[f.key].entries.length > 0);
  // Coatings ALWAYS uses the array/entries payload — even a single pass —
  // so every value is stamped with this operator's machine. Without the
  // stamp, the UV machine's Coating Sheets Qty would leak onto the Emboss
  // machine's screen (both sections share stage 2 and the same fields).
  const useMulti = anyExisting || (stationPassCount && stationPassCount > 1) || stIdx === 2;
  const passReal = {};   // Coatings: on-screen pass -> its entry (the entry date & time box uses it)
  fields.forEach(f => {
    if (f.type === 'checkbox') {
      // Checkbox is single-pass, single-value. 'Yes' when checked so it
      // shows up on the Job Card exactly like a manual entry would.
      const el = document.getElementById(`sf-${f.key}-p0`);
      patch[f.key] = el && el.checked ? 'Yes' : '';
      return;
    }
    if (useMulti) {
      const passInputs = Array
        .from(document.querySelectorAll(`input[data-key="${CSS.escape(f.key)}"]`))
        .sort((a, b) => Number(a.dataset.pass) - Number(b.dataset.pass));
      if (!passInputs.length) return;
      const values = passInputs.map(el => (el.value || '').trim());
      const ent = j.particulars && j.particulars[f.key] && j.particulars[f.key].entries;
      if (stIdx === 2 && Array.isArray(ent) && ent.length) {
        // Coatings: the on-screen pass rows are only THIS machine's
        // entries — the other section's rows are hidden. Rebuild the
        // FULL array: keep hidden entries' values at their real
        // indexes, replace visible ones with the inputs, append any
        // brand-new passes at the end. Sending just the visible values
        // would overwrite the Emboss operator's numbers with ours.
        const visIdxs = stationVisibleIdxs(j, f.key, stIdx, finish);
        passReal[f.key] = { vis: visIdxs, len: ent.length };
        const full = ent.map(e => String((e && e.qty) || ''));
        values.forEach((v, k) => {
          if (k < visIdxs.length) full[visIdxs[k]] = v;
          else full.push(v);
        });
        // Trim trailing blanks (unused "+" slots) — safe because
        // appended slots are always at the end of the array.
        while (full.length > ent.length && full[full.length - 1] === '') full.pop();
        patch[f.key] = full;
        return;
      }
      // Drop trailing blank passes so the operator can add a + slot,
      // not use it, and still save without creating an empty entry.
      while (values.length && values[values.length - 1] === '') values.pop();
      // Even when every pass is empty we still send the (empty) array —
      // otherwise the operator cannot clear a previously-saved number.
      patch[f.key] = values;
    } else {
      const el = document.getElementById(`sf-${f.key}-p0`) || document.getElementById('sf-' + f.key);
      // Always send the value (including empty string) so clearing works.
      if (el) patch[f.key] = (el.value || '').trim();
    }
  });
  // Carton type per Carton Shipper line, one list per pass in the same order
  // as the lines (owner, 2026-10-14). Every line with cartons needs its type.
  const cartonTypesPatch = {};
  let cartonTypeMissing = false;
  // Types still loading / not loaded: send none - the server keeps each
  // line's saved type, so nothing is wrongly given back to stock.
  if (stationCartonTypesReady()) fields.filter(f => f.type === 'shipper' && f.key in patch).forEach(f => {
    const hs = Array.from(document.querySelectorAll(`input.station-shipper-val[data-key="${CSS.escape(f.key)}"]`))
      .sort((a, b) => Number(a.dataset.pass) - Number(b.dataset.pass));
    const per = hs.map(h => { try { return JSON.parse(h.dataset.types || '[]'); } catch { return []; } });
    if (hs.some(h => h.dataset.missing === '1')) cartonTypeMissing = true;
    cartonTypesPatch[f.key] = Array.isArray(patch[f.key]) ? per.slice(0, patch[f.key].length) : [per[0] || []];
  });
  // Super Admin may save lines without a type (owner, 2026-10-15 - e.g.
  // fixing an old job's numbers from the job card), and so may a line manager
  // on the Station (owner, 2026-11-10), and so may anyone who came in by a
  // Job Card's green dot (Operator Entry, owner, 2026-11-10); such a line
  // simply moves no carton stock. Everyone else picks the type.
  const lineManager = !!(stationOperator && (stationOperator.is_manager || stationOperator.viaJobCard));
  if (cartonTypeMissing && !isSuperAdmin() && !lineManager && (stationCartonTypes || []).some(t => !t.hidden)) {
    document.querySelectorAll('select.station-shipper-type').forEach(s => { s.dataset.check = '1'; });
    stationShipperSync();
    await alertDialog({ title: 'Pick the carton type', message: 'Every Carton Shipper and Loose Carton Shipper line with cartons needs its carton type (the box under it).', kind: 'warn' });
    return;
  }
  // Printing only: fold the per-pass Nx multiplier into the qty string
  // ("1200" -> "1200x3") before it's sent — the input itself only ever
  // holds the base number (see passValue's stripMult in stationUpdateHtml).
  // Falls back to whatever multiplier this pass was already saved with
  // when the operator didn't touch the buttons this save (e.g. editing
  // just the waste number on an already-"x3" pass shouldn't drop the x3).
  if (stIdx === 1 && 'printed_sheets_qty' in patch) {
    const savedMultForPass = (passIdx) => {
      const ent = j.particulars && j.particulars.printed_sheets_qty && j.particulars.printed_sheets_qty.entries;
      return (Array.isArray(ent) && ent[passIdx]) ? parseQtyMult(ent[passIdx].qty).mult : 1;
    };
    const encode = (val, passIdx) => {
      const v = String(val == null ? '' : val).trim();
      if (!v) return v;
      const chosen = stationPrintMult[passIdx] !== undefined ? stationPrintMult[passIdx] : savedMultForPass(passIdx);
      return chosen > 1 ? `${v}x${chosen}` : v;
    };
    patch.printed_sheets_qty = Array.isArray(patch.printed_sheets_qty)
      ? patch.printed_sheets_qty.map((v, i) => encode(v, i))
      : encode(patch.printed_sheets_qty, 0);
  }
  // At Coatings (2) the operator picks which planned coating they just
  // did. Only validated client-side when there are picks for THIS operator
  // — if the operator has nothing pickable (other section's work only),
  // pressing the button just advances or moves the job along.
  // Coatings: the picked finish is only RECORDED (marked done, added to
  // the coatings_done badges, advances the job) when the operator clicks
  // the primary "Save — and send" button (advance = true). "Save numbers
  // (stay here)" (advance = false) just persists the sheets + waste
  // entries and leaves the coating pending — that's the multi-day flow
  // (half today, half tomorrow). The waste number for the badge is read
  // from the live (last) Waste Sheets pass, now a normal round-tripping
  // field (uv_waste_sheets) rather than a bespoke input.
  let finishKind = '', finishMachine = '';
  if (stIdx === 2 && advance) {
    const myFinishes = allowedFinishesForOperator(stationOperator);
    const info = jobCoatingsState(j, myFinishes);
    if (info.pendingForMe.length > 0) {
      const picked = document.querySelector('input[name="finish-kind"]:checked');
      if (!picked) { notify('Pick which coating you did'); return; }
      finishKind = picked.value;
      finishMachine = (stationOperator && stationOperator.machine) || '';
    }
  }
  // If the operator hit Save / Done while still holding the recorder
  // open, the in-progress blob hasn't been pushed into stationRecBlobs
  // yet (MediaRecorder.onstop + FileReader chain is async). Stop it now
  // and await the flush so the queued read below picks the clip up.
  if (stationRec && stationRec.state === 'recording') {
    await new Promise((resolve) => {
      stationRecFlushResolve = resolve;
      try { stationRec.stop(); } catch { resolve(); }
      // Fallback in case onstop never fires (browser quirk) — don't
      // hang the Save button forever.
      setTimeout(() => { if (stationRecFlushResolve === resolve) { stationRecFlushResolve = null; resolve(); } }, 2500);
    });
  }
  // Flush any pending text + voice notes BEFORE the numbers POST so they
  // land at the current stage_index. Both Save (stay here) and Done
  // broadcast the notes forward — Save then re-renders the form so the
  // operator gets a clean textarea, Done moves them off the screen.
  // The other stage ticked (a machine that does both): the same sheets - the last sheets box filled - as its own entry.
  const bothX = stationExtraOn ? stationBothExtra(j, stIdx) : null;
  let bothQty = '', bothFinish = '';
  if (bothX) {
    const k = fields[0] && fields[0].key;
    const re = new RegExp('^sf-' + k + '-p(\\d+)$');
    const ins = Array.from(document.querySelectorAll(`[id^="sf-${k}-p"]`)).filter(el => re.test(el.id))
      .sort((a, b) => +a.id.match(re)[1] - +b.id.match(re)[1]);
    bothQty = ins.map(el => String(el.value || '').trim()).filter(Boolean).pop() || '';
    if (!bothQty) { notify(`Enter the sheets first - the same sheets go to ${bothX.label}`); return; }
    if (bothX.inline) { const pq = parseQtyMult(bothQty); if (Number.isFinite(pq.base) && pq.base > 0) bothQty = String(pq.base); }   // "1200x3": lacquered once
    if (bothX.finishes) {
      const r = document.querySelector('input[name="both-extra-finish"]:checked'); bothFinish = r ? r.value : bothX.finishes[0];
      bothX.key = stationCoatingsFields(stationOperator, j, bothFinish)[0].key;
    }
  }
  // CTP: the product's plates are saved only by their own Save (owner, 2026-12-22: "it should not save it directly. it
  // should ask for save or cancel") - a change not saved or cancelled yet holds this Save until it is.
  if (stationCtpProductPending()) {
    const bar = ptTile(0).querySelector('[data-pt-save]');
    if (bar) bar.scrollIntoView({ block: 'center', behavior: 'smooth' });
    await alertDialog({ title: 'The product changed', message: 'Press Save (put it on the product) or Cancel (leave the product as it was) on the product block first.', kind: 'warn' });
    return;
  }
  // CTP forwards only with its details written (owner, 2026-12-28: all but the leaflets) - else the alarm and it stays.
  // Another stage: a box left empty sounds the alarm and asks before the job moves on.
  if (advance && !stationOperator.viaJobCard) {
    const gaps = stationEmptyFields(fields, stIdx);
    if (gaps.length && stIdx === 0) {
      extraAlarm();
      await alertDialog({ kind: 'warn', title: 'Fill the CTP details first', message: `Not written yet:\n\n• ${gaps.join('\n• ')}\n\nThe job moves on to Printing only once these are filled.` });
      return;
    }
    if (gaps.length) {
      if (stIdx !== 4) extraAlarm();   // Sorting: asked, but no alarm (owner, 2026-12-29)
      if (!(await confirmDialog({ title: `Empty: ${gaps.join(', ')}`, danger: true,
        message: `Nothing is written in ${gaps.join(', ')} for E-${j.id}.\n\nGo back and write it (0 if there was none), or forward the job as it is.`,
        confirmText: 'Forward anyway', cancelText: 'Go back and fill it' }))) return;
    }
  }
  // Leaving CTP with other details than its product (owner, 2026-12-23): shown, and asked.
  if (stIdx === 0 && advance && !(await ctpForwardDiffsOk(j, stationCtpNow()))) return;
  const pendingText  = (document.getElementById('sn-text') || {}).value?.trim() || '';
  const pendingClips = stationRecBlobs.slice();
  showSaving(true);
  try {
    const noteWho = stationPerson && stationPerson.name ? stationPerson.name : undefined;
    if (pendingText && !stationOperator.viaJobCard) {
      await api('POST', `/api/jobs/${j.id}/station-notes`, {
        pin: stationOperator.pin, kind: 'text', body: pendingText, person_name: noteWho,
      });
      // Sent: not kept for the next redraw.
      delete stationNoteDrafts[j.id];
      const snSent = document.getElementById('sn-text'); if (snSent) snSent.value = '';
    }
    for (const clip of (stationOperator.viaJobCard ? [] : pendingClips)) {
      await api('POST', `/api/jobs/${j.id}/station-notes`, {
        pin: stationOperator.pin, kind: 'voice', body: '',
        audio: clip.dataUrl, mime: clip.mime, duration_s: clip.duration, person_name: noteWho,
      });
    }
    stationRecBlobs = [];
    const stationBody = stationOperator.viaJobCard
      ? { via_job_card: true, machine_name: stationOperator.machine, stage_index: stationOperator.stage_index, particulars_patch: patch, advance: false, ...(stationOperator.qaPin ? { qa_pin: stationOperator.qaPin } : {}) }
      : { pin: stationOperator.pin, particulars_patch: patch, advance };
    if (stationPerson && stationPerson.name) stationBody.person_name = stationPerson.name;
    if (finish) stationBody.entry_finish = finish;   // new entries are marked with their coating
    if (stationOperator.viaJobCard) {
      const et = stationEntryTimesPatch(fields, patch, passReal);
      if (et && et.error) { showSaving(false); notify(et.error); return; }
      if (et) stationBody.entry_times = et;
    }
    if (Object.keys(cartonTypesPatch).length) stationBody.carton_types_patch = cartonTypesPatch;
    if (Number.isInteger(skipTo)) stationBody.skip_to = skipTo;
    if (finishKind) {
      stationBody.finish_kind = finishKind;
      stationBody.finish_machine = finishMachine;
    }
    if (stationIsBoth()) stationBody.work_stage = stIdx;
    // Die + coating in one run: the coating half is marked, so the production reports count the sheets once, under
    // Die Cutting, with "also done at the same time" (owner, 2026-12-12).
    if (bothX && bothQty && stIdx === 2) stationBody.with_die = true;
    let updated = await api('POST', `/api/jobs/${j.id}/station-update`, stationBody);
    jobs = jobs.map(x => x.id === j.id ? { ...x, ...updated } : x);
    if (stIdx === 0 && advance) await loadProductsMaster();   // the product took this job's details
    let bothMsg = '';
    if (bothX && bothQty) {
      // The other stage's entry: its sheets so far + this run. Die Cutting moves the job on only when this Save sent it
      // to Die Cutting; a coating entry for a job already past Coating is numbers only (the server holds it there).
      const prevE = ((updated && updated.particulars) || j.particulars || {})[bothX.key] || {};
      const had = Array.isArray(prevE.entries) && prevE.entries.length ? prevE.entries.map(e => String((e && e.qty) || ''))
        : (String(prevE.quantity || '').trim() ? String(prevE.quantity).split('|').map(x => x.trim()) : []);
      // Printing + Inline Lacquer: on Done the job is at Coating now - the Lacquer is recorded and the job moves on when
      // nothing else is pending; on Save numbers (still at Printing) the sheets only.
      const inl = !!bothX.inline, atCoat = !!advance && !!updated && updated.stage_index === 2;
      const lacq = inl ? stationInlineLacquerList(updated && updated.particulars ? updated : j, bothX.key) : null;
      const xb = { pin: stationOperator.pin, particulars_patch: { [bothX.key]: lacq || [...had, bothQty] }, work_stage: bothX.stage,
        ...(bothX.stage === 2 ? (inl ? { with_print: true } : { with_die: true }) : {}),
        advance: inl ? atCoat : (bothX.stage === 3 && !!advance && !!updated && updated.stage_index === 3) };
      if (stationPerson && stationPerson.name) xb.person_name = stationPerson.name;
      if (bothFinish && inl && !atCoat) xb.entry_finish = bothFinish;
      else if (bothFinish) { xb.finish_kind = bothFinish; xb.finish_machine = (stationOperator && stationOperator.machine) || ''; }
      try {
        const u2 = await api('POST', `/api/jobs/${j.id}/station-update`, xb);
        updated = { ...updated, ...u2 };
        jobs = jobs.map(x => x.id === j.id ? { ...x, ...u2 } : x);
        bothMsg += ` · ${bothX.label} entered too`;
      } catch (e) { bothMsg += ` · ${bothX.label} NOT entered (${e.message}) - enter it on its own`; }
    }
    stationExtraOn = stIdx === 1 && stationLacquerMachine();   // Printing + Inline Lacquer: ticked again for the next pass
    const sent = (pendingText ? 1 : 0) + pendingClips.length;
    const sentTxt = (sent ? ` · ${sent} note${sent === 1 ? '' : 's'} sent` : '') + stationCartonNote(updated) + bothMsg;
    if (advance) {
      // When skipping, name the target stage in the toast so the operator
      // sees their pick actually landed (e.g. 'Sent to Die Cutting').
      const targetName = updated && Number.isFinite(updated.stage_index) ? (STAGES[updated.stage_index] || '') : '';
      const movedTo = Number.isInteger(skipTo) && targetName ? ` to ${targetName}` : '';
      // Coatings still incomplete: server kept stage_index where it was, so
      // say what was recorded + how many remain instead of pretending the
      // job moved on.
      if (finishKind && updated && updated.stage_index === stIdx) {
        const info = jobCoatingsState({ ...j, ...updated });
        notify(`${finishKind} recorded · ${info.pending.length} coating${info.pending.length === 1 ? '' : 's'} still pending${sentTxt}`);
      } else {
        notify(`Job advanced${movedTo}${sentTxt}`);
      }
      stationBackToQueue();
    } else {
      notify(`Numbers saved${sentTxt}`);
      stationClosePad();
      // Owner report: doing two same-day saves of 600 + 600 didn't add
      // up in the reports. Root cause was a UX trap — after a save, the
      // render still showed just the one pass row with the value that
      // was just saved. Typing a new number in that row on the second
      // save would OVERWRITE the previous entry (same slot, preserved
      // date), so the day's total = last save only.
      // Fix: after any save-only, bump the pass counter by 1 so the
      // render opens a fresh empty pass row underneath the just-saved
      // one. Bump is relative to the current in-view pass count
      // (which already reflects the operator's own visible passes at
      // coatings), NOT to the total entries[] length — using total
      // would flood an Emboss operator's view with empty rows once
      // hidden UV entries piled up.
      // Not at CTP (2026-12-24): it is one entry - a second, empty row there showed the boxes twice, took the product's
      // colours, and made the product block look changed, so Done waited for Save / Cancel on the product again.
      if (stIdx !== 0) stationPassCount = stationPassCount + 1;
      stationShipperOverride = {};   // saved now - the field holds it
      // Kept-while-redrawing values are saved now too. Left in place they
      // would redraw over the saved numbers (e.g. boxes kept empty when the
      // carton types finished loading) and the next save would blank them.
      stationDraftValues = {};
      // Only refetch notes if the operator actually sent something — Save
      // without a note doesn't change the inbound list, so we save a round-
      // trip and re-render straight from local state.
      if (stationOperator && sent > 0) {
        stationLoadNotes().then(() => stationRender());
      } else {
        stationRender();
      }
    }
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Roles held by a listed user — multi-role aware with legacy fallbacks.
function userRolesOf(u) {
  const raw = Array.isArray(u.roles) && u.roles.length ? u.roles : [u.role];
  const alias = { user: 'production_manager', stock: 'store_manager' };
  return raw.map(r => alias[r] || r);
}
// Super Admin should only be seen by Super Admins — everywhere else in the
// Users tab (CEO's read-only badge, any other role display) it's filtered
// out even for accounts that actually hold it, so the role stays invisible
// to anyone who isn't one themselves.
function visibleRolesOf(u) {
  const roles = userRolesOf(u);
  return isSuperAdmin() ? roles : roles.filter(r => r !== 'super_admin');
}
// Distinct client-company names from every job in memory. Used by the
// Users tab's inline company dropdown for client-role users, and by the
// invite dialog. Trimmed + case-preserving distinct-by-lowercase so
// "Fenbro" and "fenbro" collapse but the original casing shows.
function clientCompanyOptions(current) {
  const seen = new Map(); // lowercase -> original
  (jobs || []).forEach(j => {
    const name = String(j.client || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  });
  const cur = String(current || '').trim();
  if (cur && !seen.has(cur.toLowerCase())) seen.set(cur.toLowerCase(), cur);
  const opts = [...seen.values()].sort((a, b) => a.localeCompare(b));
  return opts.map(n => `<option value="${esc(n)}" ${cur && cur.toLowerCase() === n.toLowerCase() ? 'selected' : ''}>${esc(n)}</option>`).join('');
}
function renderUsersTab() {
  renderUsersSubtabs();
  const inviteBtn = document.getElementById('invite-user-btn');
  if (inviteBtn) inviteBtn.style.display = hasPerm('user_btn_invite', 'view') ? '' : 'none';   // View = shown but disabled (see applyBtnAccess)
  const stats = {
    total: usersList.length,
    admins: usersList.filter(u => userRolesOf(u).includes('admin')).length,
    managers:  usersList.filter(u => userRolesOf(u).includes('production_manager')).length,
    store:     usersList.filter(u => userRolesOf(u).includes('store_manager')).length,
    operators: usersList.filter(u => userRolesOf(u).includes('operator')).length,
  };
  document.getElementById('users-stats-row').innerHTML = `
    <div class="stat"><div class="stat-label">Total Users</div><div class="stat-value">${stats.total}</div></div>
    <div class="stat"><div class="stat-label">Admins</div><div class="stat-value">${stats.admins}</div></div>
    <div class="stat"><div class="stat-label">Prod. Managers</div><div class="stat-value">${stats.managers}</div></div>
    <div class="stat"><div class="stat-label">Store Managers</div><div class="stat-value">${stats.store}</div></div>
    <div class="stat"><div class="stat-label">Operators</div><div class="stat-value">${stats.operators}</div></div>
  `;
  document.getElementById('users-list').innerHTML = usersList.map(u => {
    const last = u.last_login_at ? fmtDMYT12(u.last_login_at) : 'never';
    const isMe = currentUser && u.id === currentUser.id;
    const sessCount = u.active_sessions || 0;
    const shown = u.display_name || u.name || u.email || '';
    const canSessions = hasPerm('user_btn_sessions', 'view'), canEdit = seeBtn('user_btn_change_role');
    // Where the Sessions button (with its count) is not shown, the count is said in words.
    const devices = canSessions ? '' : ` · ${sessCount ? `${sessCount} device${sessCount === 1 ? '' : 's'} signed in` : 'No devices signed in'}`;
    return `
    <div class="inv-card">
      ${u.picture ? `<img class="user-pic" src="${esc(u.picture)}" alt="">` : `<span class="user-pic" aria-hidden="true">${esc(shown.trim().charAt(0).toUpperCase())}</span>`}
      <div class="inv-main">
        <div class="inv-name">${esc(shown)}${u.display_name && u.name && u.display_name !== u.name ? ` <span style="font-weight:400;color:var(--text2);font-size:12px;">(Google: ${esc(u.name)})</span>` : ''}${isMe?' <span class="inv-badge" style="background:#dbeafe;color:#1e40af;">You</span>':''}${u.blocked_at?' <span class="badge badge-blocked">Blocked</span>':''}</div>
        <div class="inv-sub">${esc(u.email)}</div>
        <div class="inv-sub">Last login: ${last}${devices}${u.invited_by_email?' · Invited by '+esc(u.invited_by_email):''}</div>
      </div>
      <div class="user-roles">
        ${visibleRolesOf(u).map(r => `<span class="user-role-tag">${esc(roleLabel(r))}${r === 'client' && u.client_company ? ': ' + esc(u.client_company) : ''}</span>`).join('')}
      </div>
      <div class="inv-actions">
        ${canEdit ? `<button class="btn btn-sm" data-acc="user_btn_change_role" onclick="openUserEdit(${u.id})" title="Name and roles">Edit</button>` : ''}
        ${canSessions ? `<button class="btn btn-sm" onclick="openUserSessions(${u.id})">Sessions${sessCount?' ('+sessCount+')':''}</button>` : ''}
        <details class="row-menu">
          <summary class="btn btn-sm" title="More" aria-label="More actions for ${esc(shown)}">&#8943;</summary>
          <div class="row-menu-list">
            ${hasPerm('user_btn_activity', 'view') ? `<button onclick="openUserActivity(${u.id})">Activity</button>` : ''}
            ${(isMe || !hasPerm('user_btn_block', 'view')) ? '' : `<button onclick="toggleUserBlock(${u.id}, ${!u.blocked_at})">${u.blocked_at ? 'Unblock' : 'Block'}</button>`}
            ${(isMe || !hasPerm('user_btn_remove', 'view')) ? '' : `<button class="is-danger" onclick="removeUser(${u.id})">Remove</button>`}
          </div>
        </details>
      </div>
    </div>`;
  }).join('') || (usersLoadFailed
    ? `<div class="empty" style="color:#b91c1c;">The users did not load (${esc(usersLoadErrors[0] || 'error')}). <button class="btn btn-sm" style="margin-left:8px;" onclick="loadUsersAndAudit()">Retry</button></div>`
    : '<div class="empty">No users yet.</div>');

  // Recent activity feed — type + date filtered, see auditFeedState above.
  const filterBarEl = document.getElementById('audit-filter-bar');
  if (filterBarEl) filterBarEl.innerHTML = auditFeedFilterBarHtml();
  document.getElementById('audit-list').innerHTML = renderAuditFeed(auditFiltered(auditList));
}

// Super Admin-only sub-tab switcher for the Users page: "Team" (the
// existing Authorized Users content), "Operators" (Floor Operators PIN
// roster) and "Activity Log" (Recent Activity) — those last two used to be
// stacked underneath Team and are now their own tabs so a Super Admin can
// jump straight to either — and "Access Register" (see
// renderAccessRegisterHtml()). Anyone below Super Admin never sees this
// bar at all: their Users tab still shows Team + Operators + Activity all
// stacked together exactly as it always did (see setUsersSubTab below).
let usersSubTab = 'team';
// Name a login (owner, 2026-12-15): shown in place of its email wherever an entry says who did it.
function renderUsersSubtabs() {
  const bar = document.getElementById('users-subtabs');
  if (!bar) return;
  if (!isSuperAdmin()) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    setUsersSubTab('team');
    return;
  }
  bar.style.display = 'flex';
  bar.innerHTML = `
    <button class="tab ${usersSubTab === 'team' ? 'active' : ''}" onclick="setUsersSubTab('team')">Team</button>
    <button class="tab ${usersSubTab === 'operators' ? 'active' : ''}" onclick="setUsersSubTab('operators')">Employees</button>
    <button class="tab ${usersSubTab === 'activity' ? 'active' : ''}" onclick="setUsersSubTab('activity')">Activity Log</button>
    <button class="tab ${usersSubTab === 'access-register' ? 'active' : ''}" onclick="setUsersSubTab('access-register')">Access Register</button>
  `;
}
// Live matrix backing the Access Register's editable rows — { groups:
// [{key,label}], roles: [editable role codes], matrix: {key: {role: level}} }
// fetched from GET /api/role-permissions (Super Admin only) and kept in
// sync locally after each edit so re-rendering doesn't need a re-fetch.
let _roleMatrixData = null;
async function setUsersSubTab(tab) {
  usersSubTab = tab;
  const teamEl = document.getElementById('users-team-section');
  const opsEl  = document.getElementById('users-operators-section');
  const actEl  = document.getElementById('users-activity-section');
  const accEl  = document.getElementById('users-access-register-section');
  if (!teamEl || !opsEl || !actEl || !accEl) return;
  if (!isSuperAdmin()) {
    // No subtab bar for anyone but Super Admin — keep the original flat
    // page everyone else has always had: Team + Operators + Activity all
    // stacked together, Access Register never shown.
    teamEl.style.display = hasPerm('user_team_tab_access', 'view') ? '' : 'none';
    opsEl.style.display  = hasPerm('user_btn_operators', 'view') ? '' : 'none';
    actEl.style.display  = hasPerm('user_activitylog_tab_access', 'view') ? '' : 'none';
    accEl.style.display = 'none';
    return;
  }
  teamEl.style.display = tab === 'team'           ? '' : 'none';
  opsEl.style.display  = tab === 'operators'       ? '' : 'none';
  actEl.style.display  = tab === 'activity'        ? '' : 'none';
  accEl.style.display  = tab === 'access-register' ? '' : 'none';
  if (tab === 'access-register' && !accEl.dataset.rendered) {
    accEl.innerHTML = '<div class="empty">Loading…</div>';
    try {
      _roleMatrixData = await api('GET', '/api/role-permissions');
      accEl.innerHTML = renderAccessRegisterHtml(_roleMatrixData);
      accEl.dataset.rendered = '1';
    } catch (e) {
      accEl.innerHTML = 'Error: ' + e.message;
    }
  }
  const bar = document.getElementById('users-subtabs');
  if (bar) {
    [...bar.querySelectorAll('.tab')].forEach(b => b.classList.remove('active'));
    const idx = ['team','operators','activity','access-register'].indexOf(tab);
    if (bar.children[idx]) bar.children[idx].classList.add('active');
  }
}
// Access Register v2 — rebuilt from scratch per request. Structure is now
// one tab per app module (Jobs/Inventory/Reports/Station/Users/Client
// View) instead of one long flat list. Only Jobs has real rows so far —
// the rest show a placeholder until they're built the same way. Client
// role is deliberately NOT part of this system at all (unchanged from
// before — see roleHasPermission's hard client block server-side and the
// separate External Portal behavior).
//
// Two row types, each with its own click-to-cycle:
//   'tab'    — whole-module visibility. 2 states: View / Hidden.
//   'button' — one control within a module. 3 states: Edit (full access) /
//              View (visible but disabled) / Hidden (not shown at all).
// Both states are enforced server-side regardless of what the client shows
// (once wired up — see the comment on the new *_btn_* keys in server.js:
// they're live in the register now but not yet read by any gate).
