// ── Production Planning (owner, 2026-12-16) ─────────────────────────────────────────────────────────────────────────
// The Production Planning form (PRD/QR/009-1) as a tab, like Design Tasks: the PM puts jobs on the plan by number (the
// P.O. No. comes from the job), the Required Date and the To Be Printed Date are typed, and each requirement is ticked
// with its date as it comes. Automatic: Board when the paper is in the store or issued, Plates for an old (repeat) job
// or once CTP is done. A printed job's row is green - marked late when it printed after its Required Date - and printed
// after its To Be Printed Date, that print date shows as the Revised Print Date. Server side: production-planning-routes.js.
// Uses the page's helpers (api, esc, fmtDMY, notify, openModal, jobs, inventoryAll, jobLeftPrintingMs...).
'use strict';

const PP_BRAND = '#9b2743';
const PP_REQS = [['shade', 'Shade Card'], ['board', 'Board'], ['plates', 'Plates'], ['die', 'Die'], ['coating', 'Coating Material']];
const pp = { rows: [], today: '', can: { edit: false, sign: false }, me: '', loaded: false, loading: false, err: '', timer: null, newRow: { jobno: '', required: '', toprint: '', remarks: '', reqs: {} } };
// Save what the PM typed into the green row, so a re-render keeps it.
function ppNewSet(k, v) { pp.newRow[k] = String(v == null ? '' : v); }
function ppNewClear() { pp.newRow = { jobno: '', required: '', toprint: '', remarks: '', reqs: {} }; }
function ppNewReqTick(k, on) {
  if (!pp.newRow.reqs) pp.newRow.reqs = {};
  const cur = pp.newRow.reqs[k] || {};
  if (on) pp.newRow.reqs[k] = { on: true, required: cur.required || '', done: cur.done || ppToday() };
  else pp.newRow.reqs[k] = { on: false, required: cur.required || '', done: '' };
  ppRender();
}
function ppNewReqSet(k, field, v) {
  if (!pp.newRow.reqs) pp.newRow.reqs = {};
  const cur = pp.newRow.reqs[k] || { on: false, required: '', done: '' };
  cur[field] = v || '';
  if (field === 'done' && v) cur.on = true;
  pp.newRow.reqs[k] = cur;
}

function ppToday() { return pp.today || localDateISO(); }
function ppDays(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5); }
function ppQ(v) { return esc(v).replace(/'/g, '&#39;'); }
// The job behind a row: the page's own (full) copy when it has it, else what the plan sent.
function ppJob(r) {
  if (!r || !r.job_id) return null;
  const j = typeof jobs !== 'undefined' && Array.isArray(jobs) ? jobs.find(x => x.id === r.job_id) : null;
  return j || r.job || null;
}
function ppIsoOf(ms) { return ms && isFinite(ms) ? localDateISO(new Date(ms)) : ''; }
// The job's PO Qty, shown under its P.O. No. - thousands grouped when it is a plain number (owner, 2026-12-18).
function ppPoQty(j) {
  if (!j || j.qty == null || j.qty === '') return '';
  const s = String(j.qty), n = parseFloat(s.replace(/[^0-9.\-]/g, ''));
  return (/^[0-9.\-\s,]+$/.test(s) && Number.isFinite(n)) ? n.toLocaleString() : s;
}
// Printed: the day the job left Printing (reached the stage after it).
function ppPrinted(r) {
  const j = ppJob(r);
  if (!j || typeof jobLeftPrintingMs !== 'function') return '';
  return ppIsoOf(jobLeftPrintingMs(j));
}
// The board is in the store: enough of the job's paper (its paper group) for what it still needs.
function ppBoardInStore(j) {
  if (!j || !j.inventory_item_id || typeof inventoryAll === 'undefined' || !Array.isArray(inventoryAll) || !inventoryAll.length) return false;
  const it = inventoryAll.find(x => x.id === j.inventory_item_id);
  if (!it || typeof paperGroupKey !== 'function') return false;
  const key = paperGroupKey(it);
  const have = inventoryAll.filter(x => x && !x.deleted_at && paperGroupKey(x) === key).reduce((a, x) => a + (+x.current_balance || 0), 0);
  const need = typeof jobDeductionSheetsClient === 'function' ? jobDeductionSheetsClient(j) : 0;
  return need > 0 && have >= need;
}
// A requirement on a row: { on, auto, required, done, note }. `required` is the day the PM needs it by; `done` is the
// day it arrived. Board ticks itself when the store keeper issues the job's paper; Plates when CTP processes the job.
// Everything else is ticked by hand. The PM's own tick (or an explicit untick stored as { on:false }) beats the auto
// - so a wrong auto tick can be taken off. Old rows may have `date` instead of `done`: treated the same (owner, 2026-12-17).
function ppReq(r, k) {
  const m = r.reqs && r.reqs[k] ? r.reqs[k] : null;
  const required = (m && (m.required || '')) || '';
  const manDone = m && (m.done || m.date || '') ? (m.done || m.date || '') : '';
  // Explicit override: stored off beats the auto. The PM's required date is kept either way.
  if (m && m.on === false) return { on: false, auto: false, required, done: '', note: '' };
  if (m && m.on) return { on: true, auto: false, required, done: manDone, note: '' };
  const j = ppJob(r);
  if (k === 'board' && j) {
    // Paper issued by the store keeper (a part-issued job still waits for the rest), or the job is past Printing.
    const partial = typeof isPartialIssuance === 'function' && j.particulars && isPartialIssuance(j);
    const issued = (j.issuance_status === 'issued' && !partial) || (j.stage_index || 0) > 1 || !!ppPrinted(r);
    if (issued) return { on: true, auto: true, required, done: j.issued_at ? ppIsoOf(Date.parse(j.issued_at)) : '', note: 'issued' };
  }
  if (k === 'plates' && j) {
    const s0 = j.stages && j.stages[0];
    if (s0 && s0.status === 'done') return { on: true, auto: true, required, done: s0.at ? ppIsoOf(Date.parse(s0.at)) : (typeof parseStageTime === 'function' ? ppIsoOf(parseStageTime(s0.time)) : ''), note: 'CTP done' };
  }
  return { on: false, auto: false, required, done: '', note: '' };
}
// How a row stands: printed (green), late (printed after the Required Date), overdue (not printed, past it).
function ppState(r) {
  const printed = ppPrinted(r);
  const late = printed && r.required_date && printed > r.required_date ? ppDays(r.required_date, printed) : 0;
  const overdue = !printed && r.required_date && ppToday() > r.required_date ? ppDays(r.required_date, ppToday()) : 0;
  // Printed after the To Be Printed Date: that day is the Revised Print Date.
  const revised = printed && r.to_print_date && printed > r.to_print_date ? printed : (r.revised_date || '');
  return { printed, late, overdue, revised, revisedAuto: !!(printed && r.to_print_date && printed > r.to_print_date) };
}

async function ppLoad() {
  if (pp.loading) return;
  pp.loading = true;
  try {
    const d = await api('GET', '/api/production-plan');
    pp.rows = d.rows || []; pp.today = d.today || pp.today; pp.can = d.can || pp.can; pp.me = d.me || '';
    pp.loaded = true; pp.err = '';
  } catch (e) { pp.err = e.message || 'Could not load the plan'; }
  pp.loading = false;
}
async function enterProductionPlanning() {
  ppRender();
  // The board ticks read the store's stock: load it once if the page has not yet.
  if (typeof inventoryAll !== 'undefined' && Array.isArray(inventoryAll) && !inventoryAll.length && typeof loadInventory === 'function') {
    try { await loadInventory(); } catch (e) { /* the issued tick still works */ }
  }
  await ppLoad();
  ppRender();
  ppAlertDue();
  clearInterval(pp.timer);
  pp.timer = setInterval(async () => {
    if (typeof mode !== 'undefined' && mode !== 'production-planning') { clearInterval(pp.timer); pp.timer = null; return; }
    if (document.hidden || document.querySelector('#modal-root .overlay') || ppTyping()) return;
    await ppLoad(); if (mode === 'production-planning') { ppRender(); ppAlertDue(); }
  }, 60000);
}
// Pop a notification for each requirement whose "needed by" date is tomorrow or today and the box is still unticked.
// Once-per-day per requirement: the key carries today's date so a new day opens the alerts again (owner, 2026-12-17).
function ppAlertDue() {
  if (typeof notify !== 'function' || !pp.rows || !pp.rows.length) return;
  pp.shown = pp.shown || new Set();
  for (const r of pp.rows) {
    for (const [k, label] of PP_REQS) {
      const q = ppReq(r, k);
      if (q.on || !q.required) continue;
      const due = ppReqDue(q.required);
      if (!due) continue;
      const key = ppToday() + ':' + r.id + ':' + k + ':' + due;
      if (pp.shown.has(key)) continue;
      pp.shown.add(key);
      try { notify(`⚠ ${label} for ${r.job_no} is needed ${due} (${fmtDMY(q.required)})`); } catch (e) { /* notify may be unavailable */ }
    }
  }
}
function ppTyping() {
  const el = document.getElementById('production-planning-mode');
  if (!el) return false;
  const a = document.activeElement;
  if (a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return [...el.querySelectorAll('[id^="pp-n-"]')].some(x => x.type !== 'hidden' && String(x.value || '').trim());
}

// ── the tab ──
function ppRender() {
  const el = document.getElementById('production-planning-mode');
  if (!el) return;
  const head = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:4px 0 12px;">
      <div style="font-size:20px;font-weight:800;color:${PP_BRAND};">&#128197; Production Planning</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button class="btn" style="font-weight:700;border-color:${PP_BRAND};color:${PP_BRAND};background:#fff;" onclick="ppPrint()" title="Print the plan in the Production Planning form layout">&#128424; Print Form</button>
        <button class="btn" onclick="ppPrint(true)" title="The blank paper form">Blank Form</button>
        ${pp.can.edit ? `<button class="btn btn-primary" onclick="ppGoAdd()">+ Add Job</button>` : ''}
      </div>
    </div>`;
  let body;
  if (pp.err && !pp.loaded) body = `<div class="empty" style="padding:30px;">${esc(pp.err)} <button class="btn btn-sm" onclick="enterProductionPlanning()">Retry</button></div>`;
  else if (!pp.loaded) body = `<div class="empty" style="padding:30px;">Loading the plan…</div>`;
  else body = ppBoardHtml();
  const keep = [...el.querySelectorAll('[id^="pp-n-"]')].filter(x => 'value' in x).map(x => ({ id: x.id, v: x.value }));
  const act = document.activeElement && el.contains(document.activeElement) ? document.activeElement : null;
  const focusId = act && act.id ? act.id : '';
  el.innerHTML = head + body;
  if (pp.keepNew !== false) for (const k of keep) { const x = document.getElementById(k.id); if (x && k.v !== '' && x.value !== k.v) x.value = k.v; }
  pp.keepNew = true;
  if (focusId) { const x = document.getElementById(focusId); if (x && el.contains(x)) x.focus(); }
}
function ppGoAdd() {
  setTimeout(() => { const el = document.getElementById('pp-n-jobno'); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus(); } }, 60);
}
// Two dates on each requirement: Required (when the PM needs it) and Done (when it arrived). The required date is
// editable even before the tick, so a notification can fire the day before and the day of (owner, 2026-12-17).
function ppReqDateRow(label, val, cls, onInput, due) {
  const dueTag = due ? ` <span style="font-weight:800;color:${due === 'today' ? '#b91c1c' : '#b45309'};">${due === 'today' ? 'today' : 'tomorrow'}</span>` : '';
  if (onInput) {
    return `<div style="display:flex;gap:2px;align-items:center;margin-top:2px;line-height:1;">
      <span style="font-size:9.5px;font-weight:700;color:${cls};flex:0 0 auto;">${label}</span>
      <input type="date" value="${esc(val || '')}" ${onInput} style="flex:1;min-width:0;border:1px solid var(--border);background:#fff;font-size:10.5px;padding:1px 2px;border-radius:4px;">
    </div>${dueTag ? `<div style="font-size:9.5px;line-height:1.1;">${dueTag}</div>` : ''}`;
  }
  return `<div style="font-size:10px;color:var(--text2);line-height:1.1;margin-top:1px;">${label} ${val ? fmtDMY(val) : '—'}${dueTag}</div>`;
}
function ppReqCell(r, k, can) {
  const q = ppReq(r, k);
  const box = can
    ? `<input type="checkbox" ${q.on ? 'checked' : ''} onchange="ppTick(${r.id}, '${k}', this)" title="${q.auto ? 'Ticked by the app (' + esc(q.note) + ') - you can take it off' : ''}" style="width:19px;height:19px;cursor:pointer;accent-color:#16a34a;">`
    : `<span style="display:inline-flex;width:17px;height:17px;border:1.5px solid #94a3b8;border-radius:3px;align-items:center;justify-content:center;font-size:12px;font-weight:900;color:#16a34a;">${q.on ? '&#10003;' : ''}</span>`;
  const note = q.on && q.auto ? `<div style="font-size:10px;color:#166534;line-height:1.1;margin-top:1px;">${esc(q.note)}</div>` : '';
  const due = !q.on && q.required ? ppReqDue(q.required) : '';
  const reqRow = ppReqDateRow('Req', q.required, '#b45309',
    can ? `onchange="ppSetReqDate(${r.id}, '${k}', this.value, 'required')"` : '', due);
  const doneRow = q.on ? ppReqDateRow('Done', q.done, '#15803d',
    can ? `onchange="ppSetReqDate(${r.id}, '${k}', this.value, 'done')"` : '', '') : '';
  return `<div style="text-align:center;">${box}${note}${reqRow}${doneRow}</div>`;
}
// The green add row's checkbox for a requirement: ticks (with their dates) before the row is on the plan, saved with Add.
function ppNewReqCell(k) {
  const m = pp.newRow.reqs && pp.newRow.reqs[k] ? pp.newRow.reqs[k] : null;
  const on = !!(m && m.on);
  const required = m && m.required ? m.required : '';
  const done = m && m.done ? m.done : '';
  const reqRow = ppReqDateRow('Req', required, '#b45309', `onchange="ppNewReqSet('${k}', 'required', this.value)"`, '');
  const doneRow = on ? ppReqDateRow('Done', done, '#15803d', `onchange="ppNewReqSet('${k}', 'done', this.value)"`, '') : '';
  return `<div style="text-align:center;">
    <input type="checkbox" ${on ? 'checked' : ''} onchange="ppNewReqTick('${k}', this.checked)" style="width:19px;height:19px;cursor:pointer;accent-color:#16a34a;">
    ${reqRow}${doneRow}
  </div>`;
}
// Is a required date today or tomorrow? → so the page can call it out.
function ppReqDue(d) {
  if (!d) return '';
  const t = ppToday();
  if (d === t) return 'today';
  const tom = ppIsoOf(Date.parse(t + 'T00:00:00Z') + 864e5);
  if (d === tom) return 'tomorrow';
  return '';
}
function ppDateInput(r, field, val, extra) {
  return `<input type="date" value="${esc(val || '')}" onchange="ppSetField(${r.id}, '${field}', this)" style="width:100%;min-width:0;border:1px solid var(--border);border-radius:6px;padding:4px 2px;font-size:12px;background:#fff;${extra || ''}">`;
}
function ppBoardHtml() {
  const can = pp.can.edit;
  const rows = pp.rows.slice();
  const th = 'padding:7px 4px;border:1px solid var(--border);font-size:11.5px;color:' + PP_BRAND + ';background:#fff7f8;text-align:center;overflow-wrap:anywhere;';
  const td = 'padding:5px;border:1px solid var(--border);font-size:13px;vertical-align:middle;overflow-wrap:anywhere;word-break:break-word;';
  const drag = can && rows.length > 1;
  const body = rows.map((r, i) => {
    const s = ppState(r);
    const bg = s.printed ? '#dcfce7' : s.overdue ? '#fef2f2' : '#fff';   // printed: green (late is marked on the row)
    const dragAttrs = drag ? ` draggable="true" ondragstart="ppDragStart(event, ${r.id})" ondragover="ppDragOver(event, ${r.id})" ondragend="ppDragEnd()" onmousedown="this.draggable=!event.target.closest('textarea,input,button,select')"` : '';
    const arrows = drag ? `<div style="display:flex;flex-direction:column;align-items:center;margin-top:2px;">
        ${i > 0 ? `<button type="button" title="Move up" onclick="ppMove(${r.id}, -1)" style="border:none;background:none;cursor:pointer;color:var(--text3);font-size:10px;line-height:1;padding:1px;">&#9650;</button>` : ''}
        ${i < rows.length - 1 ? `<button type="button" title="Move down" onclick="ppMove(${r.id}, 1)" style="border:none;background:none;cursor:pointer;color:var(--text3);font-size:10px;line-height:1;padding:1px;">&#9660;</button>` : ''}</div>` : '';
    const j = ppJob(r);
    const po = j && j.ref != null ? j.ref : r.po_no;
    const name = j && j.name ? j.name : r.job_name;
    const qty = ppPoQty(j);
    const status = s.printed
      ? `<div style="margin-top:3px;font-size:11px;font-weight:800;color:${s.late ? '#b91c1c' : '#15803d'};">&#10003; Printed ${fmtDMY(s.printed)}${s.late ? `<br><span style="background:#dc2626;color:#fff;border-radius:999px;padding:0 6px;">LATE ${s.late} day${s.late === 1 ? '' : 's'}</span>` : ''}</div>`
      : s.overdue ? `<div style="margin-top:3px;font-size:11px;font-weight:800;color:#b91c1c;">${s.overdue} day${s.overdue === 1 ? '' : 's'} past required</div>` : '';
    const jobCell = `${r.job_id ? `<a href="#" onclick="event.preventDefault();ppOpenJob(${r.job_id})" style="font-weight:800;color:inherit;">${esc(r.job_no)}</a>` : `<b>${esc(r.job_no)}</b>`}${name ? `<div style="font-size:11.5px;color:var(--text2);line-height:1.25;">${esc(name)}</div>` : ''}${status}`;
    const sign = r.lm_name
      ? `<div style="font-size:12px;font-weight:700;">${esc(r.lm_name)}</div><div style="font-size:10.5px;color:var(--text3);">${r.lm_at ? fmtDMYT12(r.lm_at) : ''}</div>${pp.can.sign || can ? `<button class="btn btn-sm" title="Take the sign off" onclick="ppUnsign(${r.id})" style="padding:0 6px;min-width:0;font-size:11px;margin-top:2px;">&times;</button>` : ''}`
      : (pp.can.sign ? `<button class="btn btn-sm" onclick="ppSign(${r.id})" style="padding:4px 8px;min-width:0;">&#9998; Sign</button>` : '');
    const revised = s.revisedAuto
      ? `<div title="Printed after the To Be Printed Date" style="font-weight:800;color:#b91c1c;">${fmtDMY(s.revised)}</div><div style="font-size:10.5px;color:var(--text3);">printed</div>`
      : (can ? ppDateInput(r, 'revised_date', r.revised_date) : fmtDMY(r.revised_date));
    return `<tr id="pp-row-${r.id}" data-pid="${r.id}"${dragAttrs} style="background:${bg};${drag ? 'cursor:grab;' : ''}">
      <td style="${td}text-align:center;font-weight:800;font-size:14px;">${i + 1}${arrows}</td>
      <td style="${td}">${jobCell}</td>
      <td style="${td}text-align:center;">${esc(po || '')}${qty ? `<div style="font-size:11px;color:var(--text2);line-height:1.2;margin-top:2px;">${esc(qty)}</div>` : ''}</td>
      <td style="${td}text-align:center;${s.late || s.overdue ? 'color:#b91c1c;font-weight:700;' : ''}">${can ? ppDateInput(r, 'required_date', r.required_date, s.late || s.overdue ? 'color:#b91c1c;font-weight:700;' : '') : fmtDMY(r.required_date)}</td>
      ${PP_REQS.map(([k]) => `<td style="${td}">${ppReqCell(r, k, can)}</td>`).join('')}
      <td style="${td}text-align:center;">${can ? ppDateInput(r, 'to_print_date', r.to_print_date) : fmtDMY(r.to_print_date)}</td>
      <td style="${td}text-align:center;">${revised}</td>
      <td style="${td}text-align:center;">${sign}</td>
      <td style="${td}">${can
        ? `<textarea rows="${Math.min(4, Math.max(1, Math.ceil(String(r.remarks || '').length / 20)))}" maxlength="500" placeholder="Remarks…" onchange="ppSetField(${r.id}, 'remarks', this)" style="width:100%;min-height:30px;resize:vertical;border:1px solid transparent;background:transparent;border-radius:6px;padding:4px 6px;font:inherit;font-size:12.5px;" onfocus="this.style.borderColor='var(--border)';this.style.background='#fff';" onblur="this.style.borderColor='transparent';this.style.background='transparent';">${esc(r.remarks)}</textarea>`
        : `<span style="font-size:12.5px;white-space:pre-wrap;">${esc(r.remarks)}</span>`}</td>
      ${can ? `<td style="${td}text-align:center;"><button class="btn btn-sm" title="Take it off the plan" onclick="ppRemove(${r.id})" style="color:#b91c1c;padding:2px 7px;min-width:0;">&times;</button></td>` : ''}
    </tr>`;
  }).join('');
  const inp = 'width:100%;min-width:0;padding:6px 5px;border:1px solid var(--border);border-radius:6px;font:inherit;font-size:13px;background:#fff;';
  const enter = `onkeydown="if(event.key==='Enter'){event.preventDefault();ppAddRow();}"`;
  const nv = k => ppQ(pp.newRow[k] || '');
  const nj = ppJobFromText(pp.newRow.jobno);
  const addRow = can ? `<tr style="background:#f0fdf4;">
      <td style="${td}text-align:center;font-weight:800;color:#15803d;">+</td>
      <td style="${td}"><input id="pp-n-jobno" list="pp-jobs-dl" placeholder="E-1234" autocomplete="off" value="${nv('jobno')}" oninput="ppNewSet('jobno', this.value); ppJobTyped();" onchange="ppNewSet('jobno', this.value); ppJobTyped();" ${enter} style="${inp}"><div id="pp-n-jobhint" style="font-size:11px;color:${nj ? '#15803d' : 'var(--text2)'};margin-top:2px;">${nj ? '&#10003; ' + esc(nj.name || '') : (pp.newRow.jobno.trim() ? 'Not a job in the app' : '')}</div></td>
      <td style="${td}text-align:center;font-size:12.5px;" id="pp-n-po">${nj ? esc(nj.ref || '—') + (ppPoQty(nj) ? `<div style="font-size:11px;color:var(--text2);line-height:1.2;margin-top:2px;">${esc(ppPoQty(nj))}</div>` : '') : ''}</td>
      <td style="${td}"><input type="date" id="pp-n-required" value="${nv('required')}" oninput="ppNewSet('required', this.value)" onchange="ppNewSet('required', this.value)" ${enter} style="${inp}padding:5px 2px;font-size:12px;"></td>
      ${PP_REQS.map(([k]) => `<td style="${td}">${ppNewReqCell(k)}</td>`).join('')}
      <td style="${td}"><input type="date" id="pp-n-toprint" value="${nv('toprint')}" oninput="ppNewSet('toprint', this.value)" onchange="ppNewSet('toprint', this.value)" ${enter} style="${inp}padding:5px 2px;font-size:12px;"></td>
      <td style="${td}"></td><td style="${td}"></td>
      <td style="${td}"><input id="pp-n-remarks" placeholder="Remarks" maxlength="500" value="${nv('remarks')}" oninput="ppNewSet('remarks', this.value)" onchange="ppNewSet('remarks', this.value)" ${enter} style="${inp}"></td>
      <td style="${td}text-align:center;"><button class="btn btn-sm btn-primary" onclick="ppAddRow()" style="padding:5px 6px;min-width:0;">Add</button></td>
    </tr>` : '';
  const cols = ['3.5%', '11%', '7%', '8%', '6.5%', '6.5%', '6.5%', '6.5%', '6.5%', '8%', '8%', '8%', '', ...(can ? ['3.5%'] : [])];
  const table = (rows.length || can) ? `<datalist id="pp-jobs-dl">${can ? ppJobOptions() : ''}</datalist><div style="overflow-x:auto;border-radius:10px;"><table style="width:100%;min-width:1100px;table-layout:fixed;border-collapse:collapse;background:#fff;">
      <colgroup>${cols.map(w => `<col${w ? ` style="width:${w}"` : ''}>`).join('')}</colgroup>
      <thead><tr><th style="${th}" rowspan="2">#</th><th style="${th}" rowspan="2">Job No.</th><th style="${th}" rowspan="2">P.O. No.</th><th style="${th}" rowspan="2">Required Date</th>
        <th style="${th}" colspan="5">Job Requirements — &#10003; when available</th>
        <th style="${th}" rowspan="2">To Be Printed Date</th><th style="${th}" rowspan="2">Revised Print Date</th><th style="${th}" rowspan="2">Line Manager Sign</th><th style="${th}" rowspan="2">Remarks</th>${can ? `<th style="${th}" rowspan="2"></th>` : ''}</tr>
        <tr>${PP_REQS.map(x => `<th style="${th}">${x[1]}</th>`).join('')}</tr></thead>
      <tbody id="pp-body">${body}${addRow}</tbody></table></div>${rows.length ? '' : `<div style="padding:10px;color:var(--text3);font-size:13px;">Nothing on the plan yet. Type a job number in the green row.</div>`}`
    : `<div class="empty" style="padding:30px;background:#fff;border:1px solid var(--border);border-radius:10px;">Nothing on the plan yet.</div>`;
  return `<div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Type the job number and its <b>P.O. No.</b> comes from the job. <b>Board</b> ticks itself when the paper is in the store or issued; <b>Plates</b> for an old (repeat) job or once CTP is done; tick the rest as they come. A printed job's row turns <b style="color:#15803d;">green</b> (<b style="color:#b91c1c;">LATE</b> when printed after the Required Date). Printed after the To Be Printed Date, that day shows as the <b>Revised Print Date</b>.${drag ? ' Drag a row up or down (or use &#9650;&#9660;) to change the order.' : ''}</div>
    ${table}`;
}
function ppJobOptions() {
  const on = new Set(pp.rows.map(r => r.job_id).filter(Boolean));
  // A job past stock issuance and already in Printing (or beyond) needs no planning: leave it out of the list.
  const inPrinting = j => (j.stage_index || 0) >= 1 || (typeof jobLeftPrintingMs === 'function' && jobLeftPrintingMs(j));
  const list = (typeof jobs !== 'undefined' && Array.isArray(jobs) ? jobs : []).filter(j => j && j.id && !j.deleted_at && !on.has(j.id) && !inPrinting(j))
    .slice().sort((a, b) => b.id - a.id).slice(0, 2000);
  return list.map(j => `<option value="E-${j.id}">${esc(j.name || '')}${j.client ? ' · ' + esc(j.client) : ''}</option>`).join('');
}
function ppJobFromText(v) {
  const m = String(v || '').trim().match(/^(?:E-?\s*)?(\d+)$/i);
  const id = m ? parseInt(m[1], 10) : 0;
  return id && typeof jobs !== 'undefined' ? jobs.find(x => x.id === id) || null : null;
}
function ppJobInPrinting(j) { return !!j && ((j.stage_index || 0) >= 1 || (typeof jobLeftPrintingMs === 'function' && jobLeftPrintingMs(j))); }
// The job number typed: its P.O. No. and name show at once. A job already in Printing is called out.
function ppJobTyped() {
  const v = (document.getElementById('pp-n-jobno') || {}).value || '';
  const j = ppJobFromText(v);
  const hint = document.getElementById('pp-n-jobhint'), po = document.getElementById('pp-n-po');
  if (hint) {
    if (!j) hint.innerHTML = String(v).trim() ? 'Not a job in the app' : '';
    else if (ppJobInPrinting(j)) hint.innerHTML = `<span style="color:#b91c1c;">&#9888; ${esc(j.name || '')} is already in Printing - not for the plan</span>`;
    else hint.innerHTML = `<span style="color:#15803d;">&#10003; ${esc(j.name || '')}</span>`;
  }
  if (po) po.innerHTML = j ? esc(j.ref || '—') + (ppPoQty(j) ? `<div style="font-size:11px;color:var(--text2);line-height:1.2;margin-top:2px;">${esc(ppPoQty(j))}</div>` : '') : '';
}
async function ppAddRow() {
  const b = pp.newRow;
  const j = ppJobFromText(b.jobno);
  if (!j) { notify('Type a job number from the app'); const el = document.getElementById('pp-n-jobno'); if (el) el.focus(); return; }
  if (pp.rows.some(r => r.job_id === j.id)) { notify(`E-${j.id} is on the plan already`); return; }
  if (ppJobInPrinting(j)) { notify(`E-${j.id} is already in Printing - it does not need planning`); return; }
  showSaving(true);
  try {
    const reqs = {};
    for (const [k] of PP_REQS) {
      const m = b.reqs && b.reqs[k]; if (!m) continue;
      // Even an untick-but-required-date-only row goes on, so the alert still fires.
      if (m.on || m.required) reqs[k] = { on: !!m.on, required: m.required || '', done: m.on ? (m.done || ppToday()) : '' };
    }
    const row = await api('POST', '/api/production-plan', { job_id: j.id, required_date: b.required, to_print_date: b.toprint, remarks: b.remarks, reqs });
    pp.rows.push(row);
    notify(`E-${j.id} on the plan`);
    ppNewClear();
    if (mode === 'production-planning') { ppRender(); const el = document.getElementById('pp-n-jobno'); if (el) el.focus(); }
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function ppPut(id, body) {
  const r = pp.rows.find(x => x.id === id);
  try {
    const row = await api('PUT', `/api/production-plan/${id}`, body);
    if (r) Object.assign(r, row);
    return true;
  } catch (e) { notify('Error: ' + e.message); return false; }
  finally { if (mode === 'production-planning') ppRender(); }
}
function ppSetField(id, field, el) { ppPut(id, { [field]: String(el.value || '').trim() }); }
function ppTick(id, k, el) { ppPut(id, { req: { key: k, on: !!el.checked, done: el.checked ? ppToday() : '' } }); }
function ppSetReqDate(id, k, v, which) {
  const r = pp.rows.find(x => x.id === id); if (!r) return;
  const cur = r.reqs && r.reqs[k] ? r.reqs[k] : null;
  const on = !!(cur && cur.on);
  const body = { req: { key: k, on: on || which === 'done' && !!v } };
  if (which === 'required') body.req.required = v || '';
  else { body.req.done = v || ''; body.req.on = true; }
  ppPut(id, body);
}
async function ppSign(id) {
  const r = pp.rows.find(x => x.id === id); if (!r) return;
  const name = await promptDialog({ title: `Line Manager sign · ${r.job_no}`, message: 'Your name', defaultValue: pp.me || '', confirmText: 'Sign' });
  if (name == null || !String(name).trim()) return;
  try { Object.assign(r, await api('POST', `/api/production-plan/${id}/sign`, { name: String(name).trim() })); notify('Signed'); }
  catch (e) { notify('Error: ' + e.message); }
  if (mode === 'production-planning') ppRender();
}
async function ppUnsign(id) {
  const r = pp.rows.find(x => x.id === id); if (!r) return;
  if (!(await confirmDialog({ title: 'Take the sign off?', message: `${r.lm_name}'s sign on ${r.job_no} comes off.`, confirmText: 'Take off', danger: true }))) return;
  try { Object.assign(r, await api('DELETE', `/api/production-plan/${id}/sign`)); }
  catch (e) { notify('Error: ' + e.message); }
  if (mode === 'production-planning') ppRender();
}
async function ppRemove(id) {
  const r = pp.rows.find(x => x.id === id); if (!r) return;
  if (!(await confirmDialog({ title: `Take ${r.job_no} off the plan?`, message: 'The row is gone - the plan keeps no history.', confirmText: 'Take off', danger: true }))) return;
  try { await api('DELETE', `/api/production-plan/${id}`); pp.rows = pp.rows.filter(x => x.id !== id); notify(`${r.job_no} taken off the plan`); }
  catch (e) { notify('Error: ' + e.message); }
  if (mode === 'production-planning') ppRender();
}
function ppOpenJob(id) {
  if (typeof openEdit === 'function' && typeof jobs !== 'undefined' && jobs.some(j => j.id === id)) openEdit(id);
  else notify(`E-${id} - open it from the Jobs tab`);
}
// The order: drag a row, or ▲▼ - saved at once. The top row is printed first.
let ppDragId = null;
function ppDragStart(ev, id) {
  ppDragId = id;
  ev.dataTransfer.effectAllowed = 'move';
  try { ev.dataTransfer.setData('text/plain', String(id)); } catch (e) { /* old browsers */ }
  setTimeout(() => { const tr = document.getElementById('pp-row-' + id); if (tr) tr.style.opacity = '0.4'; }, 0);
}
function ppDragOver(ev, id) {
  if (ppDragId == null || ppDragId === id) return;
  ev.preventDefault();
  const tr = document.getElementById('pp-row-' + id), src = document.getElementById('pp-row-' + ppDragId);
  if (!tr || !src) return;
  const r = tr.getBoundingClientRect();
  const after = ev.clientY > r.top + r.height / 2;
  if (after ? tr.nextElementSibling !== src : tr.previousElementSibling !== src) tr.parentNode.insertBefore(src, after ? tr.nextElementSibling : tr);
}
async function ppDragEnd() {
  const id = ppDragId; ppDragId = null;
  const src = document.getElementById('pp-row-' + id);
  if (src) src.style.opacity = '';
  const ids = [...document.querySelectorAll('#pp-body tr[data-pid]')].map(tr => parseInt(tr.dataset.pid, 10));
  if (!id || ids.join() === pp.rows.map(r => r.id).join()) return;
  await ppSaveOrder(ids);
}
async function ppMove(id, dir) {
  const ids = pp.rows.map(r => r.id);
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await ppSaveOrder(ids);
}
async function ppSaveOrder(ids) {
  const byId = new Map(pp.rows.map(r => [r.id, r]));
  pp.rows = ids.map(x => byId.get(x)).filter(Boolean);
  pp.rows.forEach((r, i) => { r.sort_order = i + 1; });
  ppRender();
  try { await api('PUT', '/api/production-plan-order', { ids }); }
  catch (e) { notify('Error: ' + e.message); await ppLoad(); ppRender(); }
}

// ── the paper form: 10 rows a page, like PRD/QR/009-1 ──
function ppFormPageHtml(rows, pageNo, pageCount, blank) {
  const box = on => `<span class="cb">${on ? '&#10003;' : ''}</span>`;
  const body = [];
  for (let i = 0; i < 10; i++) {
    const r = rows[i];
    const n = (pageNo - 1) * 10 + i + 1;
    if (!r) { body.push(`<tr><td class="n">${n}</td><td></td><td></td><td></td>${PP_REQS.map(() => `<td class="rq">${box(false)}<div class="dl">Date</div></td>`).join('')}<td></td><td></td><td></td><td></td></tr>`); continue; }
    const s = ppState(r), j = ppJob(r);
    const po = j && j.ref != null ? j.ref : r.po_no;
    const name = j && j.name ? j.name : r.job_name;
    const notes = [];
    if (s.printed) notes.push(`Printed ${fmtDMY(s.printed)}${s.late ? ` - LATE ${s.late}d` : ''}`);
    if (r.remarks) notes.push(esc(r.remarks));
    body.push(`<tr><td class="n">${n}</td>
      <td><b>${esc(r.job_no)}</b>${name ? `<div class="sm">${esc(name)}</div>` : ''}</td><td class="c">${esc(po || '')}${ppPoQty(j) ? `<div class="sm">${esc(ppPoQty(j))}</div>` : ''}</td><td class="c${s.late || s.overdue ? ' red b' : ''}">${fmtDMY(r.required_date)}</td>
      ${PP_REQS.map(([k]) => { const q = ppReq(r, k); return `<td class="rq">${box(q.on)}<div class="dl">${q.on && q.done ? fmtDMY(q.done) : 'Date'}</div></td>`; }).join('')}
      <td class="c">${fmtDMY(r.to_print_date)}</td><td class="c${s.revisedAuto ? ' red b' : ''}">${fmtDMY(s.revised)}</td>
      <td class="c sm">${esc(r.lm_name || '')}</td><td class="rm">${notes.join('; ')}</td></tr>`);
  }
  return `<section class="page">
    <div class="hdr"><div class="co">SUPREME ART PRIVATE LIMITED</div><div class="ttl">Production Planning</div><div class="doc">Doc No: PRD/QR/009-1${pageCount > 1 ? ` &nbsp;·&nbsp; Page ${pageNo}/${pageCount}` : ''}</div></div>
    <div class="meta"><div><b>Date</b> <span class="line">${blank ? '' : esc(fmtDMY(ppToday()))}</span></div><div><b>Production Manager (Name &amp; Sign)</b> <span class="line"></span></div><div><b>Line Manager (Name &amp; Sign)</b> <span class="line"></span></div></div>
    <table><colgroup><col style="width:3%"><col style="width:9.5%"><col style="width:8.5%"><col style="width:7.5%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:7.5%"><col></colgroup>
      <thead><tr><th rowspan="2">#</th><th rowspan="2">Job No.</th><th rowspan="2">P.O. No.</th><th rowspan="2">Required Date</th><th colspan="5" class="grp">Job Requirements — &#10003; when available</th><th rowspan="2">To Be Printed Date</th><th rowspan="2">Revised Print Date</th><th rowspan="2">Line Manager Sign</th><th rowspan="2">Remarks</th></tr>
        <tr>${PP_REQS.map(x => `<th>${x[1]}</th>`).join('')}</tr></thead>
      <tbody>${body.join('')}</tbody></table>
  </section>`;
}
function ppPrint(blank) {
  const rows = blank ? [] : pp.rows.slice();
  const n = Math.max(1, Math.ceil(rows.length / 10));
  const sections = [];
  for (let i = 0; i < n; i++) sections.push(ppFormPageHtml(rows.slice(i * 10, i * 10 + 10), i + 1, n, blank));
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Production Planning</title><style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #111; }
    .page { width: 281mm; height: 192mm; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
    .page:last-child { page-break-after: auto; break-after: auto; }
    .hdr { display: flex; align-items: center; justify-content: space-between; border: 1.2px solid #111; padding: 2.5mm 4mm; }
    .co { font-weight: 700; font-size: 10pt; width: 33%; } .ttl { font-weight: 700; font-size: 15pt; color: ${PP_BRAND}; text-align: center; width: 34%; } .doc { font-weight: 700; font-size: 8.5pt; width: 33%; text-align: right; }
    .meta { display: flex; justify-content: space-between; gap: 6mm; padding: 3mm 1mm 2mm; font-size: 10pt; }
    .meta > div { display: flex; align-items: flex-end; gap: 2mm; flex: 1; } .meta .line { flex: 1; border-bottom: 1px solid #111; min-height: 4.5mm; padding: 0 1mm; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; flex: 1; }
    th { color: ${PP_BRAND}; font-size: 8.5pt; border: 1px solid #111; padding: 1mm; } th.grp { color: #111; font-size: 7.5pt; }
    td { border: 1px solid #111; font-size: 8.5pt; padding: 0.6mm 1.2mm; height: 14.5mm; overflow: hidden; word-wrap: break-word; }
    td.n { text-align: center; font-weight: 700; font-size: 10pt; } td.c { text-align: center; } .b { font-weight: 700; } .red { color: #b91c1c; }
    .sm { font-size: 7pt; line-height: 1.2; } td.rm { font-size: 7.5pt; line-height: 1.2; }
    td.rq { text-align: center; vertical-align: middle; } td.rq .dl { font-size: 6.5pt; color: #555; border-bottom: 1px dashed #777; margin: 1mm 2mm 0; }
    .cb { display: inline-block; width: 4mm; height: 4mm; border: 1px solid #111; text-align: center; line-height: 3.8mm; font-size: 9pt; font-weight: 900; }
  </style></head><body>${sections.join('')}</body></html>`;
  const old = document.getElementById('pp-print-frame'); if (old) old.remove();
  if (/Android|iPhone|iPad/i.test(navigator.userAgent || '')) {
    const w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(html.replace('</body>', '<script>setTimeout(function(){window.print();},400);<\/script></body>')); w.document.close(); return; }
  }
  const fr = document.createElement('iframe');
  fr.id = 'pp-print-frame';
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr);
  const d = fr.contentWindow.document;
  d.open(); d.write(html); d.close();
  setTimeout(() => {
    try { fr.contentWindow.focus(); fr.contentWindow.print(); }
    catch (e) { alertDialog({ title: 'Could not print', message: e.message, kind: 'warn' }); }
  }, 250);
}
