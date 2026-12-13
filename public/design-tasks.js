// ── Design Tasks tab (owner, 2026-12-13) ──────────────────────────────────────────────────────────────────────────
// The Design Task Assignment form (PRD/DS/001) in the app. The PM assigns tasks to the designers from the Jobs list;
// each designer has their own to-do list and both lists show side by side. A task not finished today stays on the list
// the next day: the card says how many days it has been carried and, once past its target date, how many days late it
// is (red). "Waiting on client" stops it from counting as late. Designers add their own tasks too, write notes, attach
// proofs; the PM can send a task back for changes. History lists every task with filters, and both the list and the
// history print in the paper form's layout. Server side: design-tasks-routes.js. Uses the page's helpers (api, esc,
// fmtDMY, openModal, closeModal, notify, confirmDialog, alertDialog, promptDialog, showSaving, jobs).
'use strict';

const DT_STATUS = [
  ['todo', 'To do', '#475569', '#f1f5f9'],
  ['in_progress', 'In progress', '#1d4ed8', '#dbeafe'],
  ['waiting_client', 'Waiting on client', '#7c3aed', '#ede9fe'],
  ['changes', 'Changes needed', '#c2410c', '#ffedd5'],
  ['done', 'Done', '#15803d', '#dcfce7'],
];
const DT_STATUS_MAP = Object.fromEntries(DT_STATUS.map(s => [s[0], { label: s[1], fg: s[2], bg: s[3] }]));
const DT_BY = [['client', 'Client'], ['pm', 'PM'], ['director', 'Director']];
const DT_BRAND = '#9b2743';

const dt = {
  view: (() => { try { return localStorage.getItem('sa_dt_view') === 'history' ? 'history' : 'board'; } catch (e) { return 'board'; } })(),
  designers: [], tasks: [], today: '', me: null, can: { assign: false, work: false },
  loaded: false, loading: false, err: '', timer: null,
  hist: { from: '', to: '', designer: '', status: '', q: '', rows: null, loading: false },
};

// ── small helpers ──
function dtToday() { return dt.today || localDateISO(); }
function dtDays(a, b) {
  if (!a || !b) return 0;
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}
function dtPlural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }
// How a task stands on a given day: carried days, late days, done.
function dtState(t, day) {
  const d = day || dtToday();
  const done = t.status === 'done' && t.completed_date && t.completed_date <= d;
  const ref = done ? t.completed_date : d;
  const carried = done ? 0 : Math.max(0, dtDays(t.assigned_date, d));
  const taken = done ? Math.max(0, dtDays(t.assigned_date, t.completed_date)) : null;
  const late = t.target_date ? Math.max(0, dtDays(t.target_date, ref)) : 0;
  const waiting = !done && t.status === 'waiting_client';
  return { done, carried, taken, late, waiting, red: !done && !waiting && late > 0 };
}
function dtJobNo(t) { return t.job_no || (t.job_id ? 'E-' + t.job_id : ''); }
function dtDesignerName(id) { const d = dt.designers.find(x => Number(x.id) === Number(id)); return d ? d.name : ''; }
function dtCanEdit(t) { return dt.can.assign || (dt.can.work && Number(t.designer_id) === Number(dt.me)); }
function dtIsDesigner() { return dt.can.work && dt.designers.some(d => Number(d.id) === Number(dt.me)); }
function dtQ(v) { return esc(v).replace(/'/g, '&#39;'); }

// ── loading ──
async function dtLoad(force) {
  if (dt.loading) return;
  dt.loading = true;
  try {
    const [d, t] = await Promise.all([
      (!dt.designers.length || force) ? api('GET', '/api/design-tasks/designers') : null,
      api('GET', '/api/design-tasks'),
    ]);
    if (d) { dt.designers = d.designers || []; dt.me = d.me; dt.can = d.can || dt.can; dt.today = d.today || dt.today; }
    dt.tasks = t.tasks || []; dt.today = t.today || dt.today;
    dt.loaded = true; dt.err = '';
  } catch (e) { dt.err = e.message || 'Could not load the tasks'; }
  dt.loading = false;
}
async function enterDesignTasks() {
  dtRender();
  await dtLoad(true);
  if (dt.view === 'history') await dtLoadHistory();
  dtRender();
  clearInterval(dt.timer);
  // Both designers work at once: the lists refresh every minute while the tab is open (not while a window is open).
  dt.timer = setInterval(async () => {
    if (typeof mode !== 'undefined' && mode !== 'design-tasks') { clearInterval(dt.timer); dt.timer = null; return; }
    if (document.hidden || document.querySelector('#modal-root .overlay') || dt.view !== 'board') return;
    await dtLoad(); if (mode === 'design-tasks' && dt.view === 'board') dtRender();
  }, 60000);
}
function dtSetView(v) {
  dt.view = v;
  try { localStorage.setItem('sa_dt_view', v); } catch (e) { /* private mode */ }
  dtRender();
  if (v === 'history' && !dt.hist.rows) dtLoadHistory().then(dtRender);
}

// ── the tab ──
function dtRender() {
  const el = document.getElementById('design-tasks-mode');
  if (!el) return;
  const sub = [['board', '&#128203; Task Lists'], ['history', '&#128344; History']].map(([k, l]) =>
    `<button type="button" class="tab${dt.view === k ? ' active' : ''}" onclick="dtSetView('${k}')">${l}</button>`).join('');
  const addBtn = dt.can.assign ? `<button class="btn btn-primary" onclick="dtOpenNew()">+ Assign Task</button>`
    : (dtIsDesigner() ? `<button class="btn btn-primary" onclick="dtOpenNew()">+ Add Task</button>` : '');
  const head = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:4px 0 12px;">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <div style="font-size:20px;font-weight:800;color:${DT_BRAND};">&#127912; Design Tasks</div>
        <div class="tabs" style="margin:0;">${sub}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn" style="font-weight:700;border-color:${DT_BRAND};color:${DT_BRAND};background:#fff;" onclick="${dt.view === 'history' ? 'dtPrintHistory()' : 'dtOpenPrint()'}" title="Print in the Design Task Assignment form layout">&#128424; Print Form</button>
        <button class="btn" onclick="printDesignForm()" title="The blank paper form">Blank Form</button>
        ${dt.can.assign ? `<button class="btn" onclick="dtOpenDesigners()" title="Who is on the designers' lists - add a designer">&#128101; Designers (${dt.designers.length})</button>` : ''}
        ${addBtn}
      </div>
    </div>`;
  let body;
  if (dt.err && !dt.loaded) body = `<div class="empty" style="padding:30px;">${esc(dt.err)} <button class="btn btn-sm" onclick="enterDesignTasks()">Retry</button></div>`;
  else if (!dt.loaded) body = `<div class="empty" style="padding:30px;">Loading tasks…</div>`;
  else body = dt.view === 'history' ? dtHistoryHtml() : dtBoardHtml();
  el.innerHTML = head + body;
}

// Order on a list: changes needed and urgent first, then late, then by target date, then oldest first.
function dtSortOpen(a, b) {
  const sa = dtState(a), sb = dtState(b);
  const rank = (t, s) => (t.status === 'changes' ? 0 : 4) + (t.priority === 'urgent' ? 0 : 2) + (s.red ? 0 : 1);
  return rank(a, sa) - rank(b, sb) || (a.target_date || '9999').localeCompare(b.target_date || '9999')
    || a.assigned_date.localeCompare(b.assigned_date) || a.id - b.id;
}
function dtBoardHtml() {
  const today = dtToday();
  if (!dt.designers.length) return `<div class="empty" style="padding:30px;">No designers yet.${dtCanAddDesigner() ? ` <button class="btn btn-primary btn-sm" onclick="dtAddDesigner()">+ Add Designer</button>` : ' Ask the admin to add them in Users with the <b>Design</b> role.'}</div>`;
  // Mine first for a designer.
  const ds = [...dt.designers].sort((a, b) => (Number(b.id) === Number(dt.me)) - (Number(a.id) === Number(dt.me)));
  const known = new Set(ds.map(d => Number(d.id)));
  const orphans = dt.tasks.filter(t => !known.has(Number(t.designer_id)) && t.status !== 'done');
  const cols = ds.map(d => {
    const mine = dt.tasks.filter(t => Number(t.designer_id) === Number(d.id));
    const open = mine.filter(t => t.status !== 'done').sort(dtSortOpen);
    const doneToday = mine.filter(t => t.status === 'done' && t.completed_date === today);
    const late = open.filter(t => dtState(t).red).length;
    const carried = open.filter(t => dtState(t).carried > 0).length;
    const you = Number(d.id) === Number(dt.me);
    return `<div style="border:1px solid var(--border);border-radius:12px;background:#fafafa;padding:10px;min-width:0;${you ? `box-shadow:0 0 0 2px ${DT_BRAND}33;` : ''}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          ${d.picture ? `<img src="${esc(d.picture)}" alt="" style="width:30px;height:30px;border-radius:50%;" referrerpolicy="no-referrer">` : `<div style="width:30px;height:30px;border-radius:50%;background:${DT_BRAND};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;">${esc((d.name || '?')[0].toUpperCase())}</div>`}
          <div style="min-width:0;"><div style="font-weight:800;font-size:15px;">${esc(d.name)}${you ? ' <span style="font-size:11px;color:' + DT_BRAND + ';">(You)</span>' : ''}</div>
            <div style="font-size:11.5px;color:var(--text2);">${dtPlural(open.length, 'task')} open${carried ? ` · ${carried} carried` : ''}${doneToday.length ? ` · ${doneToday.length} done today` : ''}</div></div>
        </div>
        ${late ? `<span style="background:#fee2e2;color:#b91c1c;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:800;white-space:nowrap;">${late} late</span>` : ''}
      </div>
      ${dt.can.assign ? `<button class="btn btn-sm" style="width:100%;margin-bottom:8px;border-style:dashed;" onclick="dtOpenNew(${d.id})">+ Assign to ${esc(d.name.split(' ')[0])}</button>` : (you && dt.can.work ? `<button class="btn btn-sm" style="width:100%;margin-bottom:8px;border-style:dashed;" onclick="dtOpenNew()">+ Add a task to my list</button>` : '')}
      ${open.length ? open.map(dtCardHtml).join('') : `<div style="padding:16px;text-align:center;color:var(--text3);font-size:13px;">Nothing open &#127881;</div>`}
      ${doneToday.length ? `<div style="margin-top:10px;font-size:11px;font-weight:800;color:#15803d;text-transform:uppercase;letter-spacing:.04em;">Done today (${doneToday.length})</div>${doneToday.map(dtCardHtml).join('')}` : ''}
    </div>`;
  }).join('');
  const legend = `<div style="font-size:12px;color:var(--text2);margin-bottom:10px;">Tasks not finished stay on the list the next day. <b>Carried</b> = days since it was assigned. <b style="color:#b91c1c;">Late</b> = days past the target date (red). <b style="color:#7c3aed;">Waiting on client</b> never counts as late.</div>`;
  return legend + `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;align-items:start;">${cols}</div>`
    + (orphans.length ? `<div style="margin-top:14px;"><div style="font-weight:800;margin-bottom:6px;">Not on a designer's list (${orphans.length})</div><div style="font-size:12px;color:var(--text2);margin-bottom:6px;">The designer no longer has the Design role. Open a task to move it.</div>${orphans.map(dtCardHtml).join('')}</div>` : '');
}
function dtStatusPill(s) {
  const m = DT_STATUS_MAP[s] || DT_STATUS_MAP.todo;
  return `<span style="background:${m.bg};color:${m.fg};border-radius:999px;padding:2px 8px;font-size:11.5px;font-weight:700;white-space:nowrap;">${m.label}</span>`;
}
function dtBadges(t, day) {
  const s = dtState(t, day), out = [];
  if (t.priority === 'urgent') out.push(`<span style="background:#b91c1c;color:#fff;border-radius:4px;padding:1px 6px;font-size:11px;font-weight:800;">URGENT</span>`);
  if (s.carried > 0) out.push(`<span style="background:#fef3c7;color:#92400e;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;" title="Assigned ${fmtDMY(t.assigned_date)} - still open">Carried ${dtPlural(s.carried, 'day')}</span>`);
  if (s.late > 0 && !s.done) out.push(s.waiting
    ? `<span style="background:#ede9fe;color:#6d28d9;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;" title="Past the target date while waiting on the client">${dtPlural(s.late, 'day')} past target (client)</span>`
    : `<span style="background:#fee2e2;color:#b91c1c;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:800;" title="Target ${fmtDMY(t.target_date)}">Late ${dtPlural(s.late, 'day')}</span>`);
  if (s.done && s.late > 0) out.push(`<span style="background:#fee2e2;color:#b91c1c;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;">Done ${dtPlural(s.late, 'day')} late</span>`);
  if (t.sent_back > 0) out.push(`<span style="background:#ffedd5;color:#c2410c;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;">Sent back ${t.sent_back}&times;</span>`);
  return out.join(' ');
}
function dtCardHtml(t) {
  const s = dtState(t);
  const can = dtCanEdit(t);
  const by = (DT_BY.find(b => b[0] === t.assigned_by) || [, ''])[1];
  const border = s.red ? '#ef4444' : t.status === 'changes' ? '#f97316' : t.priority === 'urgent' && !s.done ? '#b91c1c' : 'var(--border)';
  const statusSel = can && !s.done
    ? `<select onclick="event.stopPropagation()" onchange="dtSetStatus(${t.id}, this.value)" style="font-size:12px;padding:2px 4px;border-radius:6px;border:1px solid var(--border);">${DT_STATUS.map(([k, l]) => `<option value="${k}"${k === t.status ? ' selected' : ''}>${l}</option>`).join('')}</select>`
    : dtStatusPill(t.status);
  return `<div onclick="dtOpenTask(${t.id})" style="cursor:pointer;background:#fff;border:1px solid ${border};${s.red ? 'border-left:5px solid #ef4444;' : ''}border-radius:10px;padding:9px 10px;margin-bottom:8px;${s.done ? 'opacity:.75;' : ''}">
    <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start;">
      <div style="min-width:0;">
        <div style="font-weight:800;font-size:14px;${s.done ? 'text-decoration:line-through;' : ''}">${esc(dtJobNo(t)) || '<span style="color:var(--text3);">No job no.</span>'}${t.job_name ? ` <span style="font-weight:600;">${esc(t.job_name)}</span>` : ''}</div>
        <div style="font-size:12px;color:var(--text2);">${esc(t.company || '')}${by ? `${t.company ? ' · ' : ''}by ${by}` : ''}${t.target_date ? ` · target <b style="color:${s.red ? '#b91c1c' : 'inherit'};">${fmtDMY(t.target_date)}</b>` : ''}</div>
      </div>
      <div style="display:flex;gap:4px;align-items:center;">${statusSel}
        ${can && !s.done ? `<button class="btn btn-sm" title="Mark done" onclick="event.stopPropagation(); dtSetStatus(${t.id}, 'done')" style="padding:2px 8px;color:#15803d;border-color:#86efac;font-weight:800;">&#10003;</button>` : ''}</div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;align-items:center;">${dtBadges(t)}
      ${t.notes_n ? `<span style="font-size:11.5px;color:var(--text2);">&#128172; ${t.notes_n}</span>` : ''}
      ${t.files_n ? `<span style="font-size:11.5px;color:var(--text2);">&#128206; ${t.files_n}</span>` : ''}
      ${s.done && t.completed_date !== dtToday() ? `<span style="font-size:11.5px;color:#15803d;">Done ${fmtDMY(t.completed_date)}</span>` : ''}
    </div>
    ${t.remarks ? `<div style="font-size:12px;margin-top:5px;color:#334155;white-space:pre-wrap;">${esc(t.remarks)}</div>` : ''}
  </div>`;
}
async function dtSetStatus(id, status) {
  const t = dt.tasks.find(x => x.id === id) || (dt.hist.rows || []).find(x => x.id === id);
  if (!t || t.status === status) return;
  showSaving(true);
  try {
    const row = await api('PUT', `/api/design-tasks/${id}`, { status });
    Object.assign(t, row);
    notify(status === 'done' ? 'Marked done' : 'Status: ' + DT_STATUS_MAP[status].label);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
  if (mode === 'design-tasks') dtRender();
}

// ── Designers: the users holding the Design role (owner, 2026-12-13: kept in Users, added from here too) ──
function dtCanAddDesigner() { return typeof isSuperAdmin === 'function' && (isSuperAdmin() || hasPerm('user_btn_invite')); }
function dtAddDesigner() { if (typeof openInviteUser === 'function') openInviteUser(['design']); }
function dtOpenDesigners() {
  const canAdd = dtCanAddDesigner();
  const canUsers = typeof tabAllowed === 'function' && tabAllowed('users');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:480px;">
    <h2>&#128101; Designers</h2>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">A designer is a user with the <b>Design</b> role. Each one signs in with their <b>own</b> Google account and gets their own list here. Their name comes from that Google account.</div>
    ${dt.designers.length ? dt.designers.map(d => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);">
        ${d.picture ? `<img src="${esc(d.picture)}" alt="" style="width:26px;height:26px;border-radius:50%;" referrerpolicy="no-referrer">` : `<div style="width:26px;height:26px;border-radius:50%;background:${DT_BRAND};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;">${esc((d.name || '?')[0].toUpperCase())}</div>`}
        <b>${esc(d.name)}</b></div>`).join('') : '<div style="color:var(--text3);font-size:13px;">No designers yet.</div>'}
    <div style="font-size:12px;color:var(--text2);margin-top:10px;">To take someone off the list, untick <b>Design</b> on their card in Users. Their old tasks stay in History.</div>
    <div class="modal-actions" style="flex-wrap:wrap;">
      ${canUsers ? `<button class="btn" style="margin-right:auto;" onclick="closeModal(); setMode('users')">Open Users</button>` : ''}
      <button class="btn" onclick="closeModal()">Close</button>
      ${canAdd ? `<button class="btn btn-primary" onclick="dtAddDesigner()">+ Add Designer</button>` : ''}
    </div>
  </div>`);
}
function dtDesignerPicked(sel) { if (sel.value === '__add') { sel.value = ''; dtAddDesigner(); } }

// ── new task / edit form ──
function dtJobOptions() {
  const list = (typeof jobs !== 'undefined' && Array.isArray(jobs) ? jobs : []).filter(j => j && j.id && !j.deleted_at)
    .slice().sort((a, b) => b.id - a.id).slice(0, 2000);
  return list.map(j => `<option value="E-${j.id}">${esc(j.name || '')}${j.client ? ' · ' + esc(j.client) : ''}</option>`).join('');
}
// The job typed or picked: E-1234 / 1234 -> that job's name and company.
function dtJobPicked() {
  const v = String((document.getElementById('dt-f-jobno') || {}).value || '').trim();
  const m = v.match(/^(?:E-?\s*)?(\d+)$/i);
  const id = m ? parseInt(m[1], 10) : 0;
  const j = id && typeof jobs !== 'undefined' ? jobs.find(x => x.id === id) : null;
  const hint = document.getElementById('dt-f-jobhint');
  if (j) {
    document.getElementById('dt-f-jobno').value = 'E-' + j.id;
    document.getElementById('dt-f-jobname').value = j.name || '';
    document.getElementById('dt-f-company').value = j.client || '';
    document.getElementById('dt-f-jobid').value = j.id;
    if (hint) hint.innerHTML = `<span style="color:#15803d;">&#10003; Job E-${j.id} found</span>`;
  } else {
    document.getElementById('dt-f-jobid').value = '';
    if (hint) hint.innerHTML = v ? 'Not a job in the app - type the job name and company.' : '';
  }
}
function dtFormHtml(t, opts) {
  const pm = dt.can.assign;
  const full = opts.isNew || pm || Number(t.created_by_id) === Number(dt.me);
  const dis = full ? '' : ' disabled';
  const radio = (name, val, label, cur) => `<label style="display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-size:13px;cursor:pointer;"><input type="radio" name="${name}" value="${val}"${cur === val ? ' checked' : ''}${dis}> ${label}</label>`;
  const designerSel = pm
    ? `<div class="form-group"><label class="form-label">Designer *</label><select id="dt-f-designer" onchange="dtDesignerPicked(this)" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;background:#fff;font-size:14px;"><option value="">Pick the designer…</option>${dt.designers.map(d => `<option value="${d.id}"${Number(d.id) === Number(t.designer_id) ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}${dtCanAddDesigner() ? '<option value="__add">+ Add a designer…</option>' : ''}</select></div>`
    : `<div class="form-group"><label class="form-label">Designer</label><div style="padding:6px 0;font-weight:700;">${esc(t.designer_name || dtDesignerName(dt.me) || 'Me')}</div></div>`;
  return `
    <datalist id="dt-jobs-dl">${full ? dtJobOptions() : ''}</datalist>
    <input type="hidden" id="dt-f-jobid" value="${t.job_id || ''}">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 12px;">
      <div class="form-group"><label class="form-label">Job No.</label><input type="text" id="dt-f-jobno" list="dt-jobs-dl" value="${esc(dtJobNo(t))}" placeholder="E-1234 - pick or type" onchange="dtJobPicked()" autocomplete="off"${dis}>
        <div id="dt-f-jobhint" style="font-size:11.5px;color:var(--text2);margin-top:2px;"></div></div>
      ${designerSel}
      <div class="form-group"><label class="form-label">Job Name *</label><input type="text" id="dt-f-jobname" value="${esc(t.job_name || '')}" maxlength="200"${dis}></div>
      <div class="form-group"><label class="form-label">Company</label><input type="text" id="dt-f-company" value="${esc(t.company || '')}" maxlength="120"${dis}></div>
      <div class="form-group"><label class="form-label">Assigned By</label><div>${DT_BY.map(([k, l]) => radio('dt-f-by', k, l, t.assigned_by || (pm ? 'pm' : 'client'))).join('')}</div></div>
      <div class="form-group"><label class="form-label">Priority</label><div>${radio('dt-f-pri', 'normal', 'Normal', t.priority || 'normal')}${radio('dt-f-pri', 'urgent', '<b style="color:#b91c1c;">URGENT</b>', t.priority || 'normal')}</div></div>
      <div class="form-group"><label class="form-label">Assigned Date</label><input type="date" id="dt-f-assigned" value="${esc(t.assigned_date || dtToday())}"${pm ? '' : ' disabled'}></div>
      <div class="form-group"><label class="form-label">Target Date</label><input type="date" id="dt-f-target" value="${esc(t.target_date || '')}"${dis}></div>
    </div>
    <div class="form-group"><label class="form-label">Remarks</label><textarea id="dt-f-remarks" rows="2" maxlength="500" style="width:100%;">${esc(t.remarks || '')}</textarea></div>`;
}
function dtReadForm() {
  const v = id => String((document.getElementById(id) || {}).value || '').trim();
  const r = name => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
  const out = {
    job_id: parseInt(v('dt-f-jobid'), 10) || null, job_no: v('dt-f-jobno'), job_name: v('dt-f-jobname'), company: v('dt-f-company'),
    assigned_by: r('dt-f-by'), priority: r('dt-f-pri'), assigned_date: v('dt-f-assigned'), target_date: v('dt-f-target'), remarks: v('dt-f-remarks'),
  };
  if (document.getElementById('dt-f-designer')) out.designer_id = parseInt(v('dt-f-designer'), 10) || null;
  return out;
}
function dtOpenNew(designerId) {
  const t = { designer_id: designerId || (dt.can.assign ? '' : dt.me), assigned_date: dtToday() };
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <h2>${dt.can.assign ? '+ Assign a design task' : '+ Add a task to my list'}</h2>
    ${dtFormHtml(t, { isNew: true })}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="dtSaveNew(false)">${dt.can.assign ? 'Assign' : 'Add'}</button>${dt.can.assign ? '<button class="btn" onclick="dtSaveNew(true)" title="Save and start the next task for the same designer">Assign &amp; next</button>' : ''}</div>
  </div>`);
  setTimeout(() => { const el = document.getElementById('dt-f-jobno'); if (el) el.focus(); }, 50);
}
async function dtSaveNew(again) {
  const b = dtReadForm();
  if (dt.can.assign && !b.designer_id) { await alertDialog({ title: 'Pick the designer', kind: 'warn' }); return; }
  if (!b.job_no && !b.job_name) { await alertDialog({ title: 'Pick a job', message: 'Pick the Job No. from the list, or type the job name.', kind: 'warn' }); return; }
  showSaving(true);
  try {
    await api('POST', '/api/design-tasks', b);
    notify(dt.can.assign ? 'Task assigned' : 'Task added');
    await dtLoad();
    if (again) dtOpenNew(b.designer_id); else closeModal();
    if (mode === 'design-tasks') dtRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── one task: details, notes, files ──
let dtOpenId = null;
async function dtOpenTask(id) {
  dtOpenId = id;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:760px;"><div class="empty" style="padding:30px;">Loading…</div></div>`);
  let d;
  try { d = await api('GET', `/api/design-tasks/${id}`); }
  catch (e) { closeModal(); notify('Error: ' + e.message); return; }
  if (dtOpenId !== id) return;
  const t = d.task, can = d.can_edit, pm = d.can_assign;
  const s = dtState(t);
  const canNote = dt.can.assign || dt.can.work;
  const ownAdded = Number(t.created_by_id) === Number(dt.me) && Number(t.designer_id) === Number(dt.me);
  const files = (d.files || []).map(f => `<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border);font-size:13px;">
      ${/^image\//.test(f.mime) ? `<a href="/api/design-tasks/files/${f.id}" target="_blank" rel="noopener"><img src="/api/design-tasks/files/${f.id}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--border);"></a>` : '<span style="font-size:20px;">&#128196;</span>'}
      <a href="/api/design-tasks/files/${f.id}" target="_blank" rel="noopener" style="flex:1;min-width:0;word-break:break-all;">${esc(f.name)}</a>
      <span style="color:var(--text3);font-size:11px;white-space:nowrap;">${Math.max(1, Math.round(f.size / 1024))} KB · ${esc(f.by_name || '')}</span>
      ${can ? `<button class="btn btn-sm" title="Remove" style="color:#b91c1c;" onclick="dtDeleteFile(${f.id}, ${t.id})">&times;</button>` : ''}</div>`).join('');
  const notes = (d.notes || []).slice().reverse().map(n => {
    const style = n.kind === 'sendback' ? 'background:#fff7ed;border-left:3px solid #f97316;' : n.kind === 'note' ? 'background:#f8fafc;' : '';
    const label = n.kind === 'sendback' ? '<b style="color:#c2410c;">Sent back for changes:</b> ' : '';
    return `<div style="padding:6px 8px;margin-bottom:4px;border-radius:6px;${style}font-size:${n.kind === 'note' || n.kind === 'sendback' ? '13px' : '12px'};${n.kind === 'status' || n.kind === 'file' ? 'color:var(--text2);' : ''}">
      ${label}<span style="white-space:pre-wrap;">${esc(n.text)}</span>
      <div style="font-size:11px;color:var(--text3);">${esc(n.by_name || '')} · ${typeof fmtDMYT12 === 'function' ? fmtDMYT12(n.created_at) : fmtDMY(n.created_at)}</div></div>`;
  }).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:760px;">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
      <h2 style="margin-bottom:4px;">${esc(dtJobNo(t))} ${esc(t.job_name || '')}</h2>
      <div>${dtStatusPill(t.status)}</div>
    </div>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:8px;">${esc(t.designer_name)} · assigned ${fmtDMY(t.assigned_date)} by ${esc(t.created_by || '')}${s.done ? ` · done ${fmtDMY(t.completed_date)} (${dtPlural(s.taken, 'day')})` : ''}</div>
    <div style="margin-bottom:10px;display:flex;gap:4px;flex-wrap:wrap;">${dtBadges(t)}</div>
    ${can ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">${DT_STATUS.map(([k, l, fg, bg]) => `<button class="btn btn-sm" onclick="dtSetStatusInModal(${t.id}, '${k}')" style="${k === t.status ? `background:${bg};color:${fg};border-color:${fg};font-weight:800;` : ''}">${k === 'done' ? '&#10003; ' : ''}${l}</button>`).join('')}</div>` : ''}
    <details ${can ? '' : 'open'} style="margin-bottom:10px;border:1px solid var(--border);border-radius:8px;padding:6px 10px;">
      <summary style="cursor:pointer;font-weight:700;font-size:13px;">Task details${can ? ' - edit' : ''}</summary>
      <div style="margin-top:8px;">${dtFormHtml(t, { isNew: false })}
        ${can ? `<div style="display:flex;gap:8px;justify-content:flex-end;"><button class="btn btn-primary btn-sm" onclick="dtSaveEdit(${t.id})">Save changes</button></div>` : ''}</div>
    </details>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;">
      <div>
        <div style="font-weight:800;font-size:13px;margin-bottom:6px;">&#128172; Notes &amp; activity</div>
        ${canNote ? `<div style="display:flex;gap:6px;margin-bottom:8px;"><textarea id="dt-note" rows="2" placeholder="Write a note…" style="flex:1;"></textarea><button class="btn btn-primary btn-sm" onclick="dtAddNote(${t.id})">Add</button></div>` : ''}
        <div style="max-height:300px;overflow:auto;">${notes || '<div style="color:var(--text3);font-size:12px;">No notes yet.</div>'}</div>
      </div>
      <div>
        <div style="font-weight:800;font-size:13px;margin-bottom:6px;">&#128206; Files &amp; proofs</div>
        ${can ? `<label class="btn btn-sm" style="display:inline-block;margin-bottom:6px;cursor:pointer;">+ Attach file<input type="file" accept="image/*,application/pdf" style="display:none;" onchange="dtUploadFile(${t.id}, this)"></label> <span style="font-size:11px;color:var(--text3);">Image or PDF, up to 3 MB</span>` : ''}
        ${files || '<div style="color:var(--text3);font-size:12px;">No files.</div>'}
      </div>
    </div>
    <div class="modal-actions" style="flex-wrap:wrap;">
      ${pm || ownAdded ? `<button class="btn" style="color:#b91c1c;margin-right:auto;" onclick="dtDeleteTask(${t.id})">Remove task</button>` : ''}
      ${pm ? `<button class="btn" style="border-color:#f97316;color:#c2410c;font-weight:700;" onclick="dtSendBack(${t.id})">&#8617; Send back for changes</button>` : ''}
      <button class="btn" onclick="dtCloseTask()">Close</button>
    </div>
  </div>`);
}
function dtCloseTask() { dtOpenId = null; closeModal(); if (mode === 'design-tasks') dtRender(); }
async function dtAfterChange(id) { await dtLoad(); if (dt.view === 'history') await dtLoadHistory(); if (dtOpenId === id) await dtOpenTask(id); }
async function dtSetStatusInModal(id, status) {
  showSaving(true);
  try { await api('PUT', `/api/design-tasks/${id}`, { status }); notify('Status: ' + DT_STATUS_MAP[status].label); await dtAfterChange(id); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtSaveEdit(id) {
  const b = dtReadForm();
  showSaving(true);
  try { await api('PUT', `/api/design-tasks/${id}`, b); notify('Saved'); await dtAfterChange(id); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtAddNote(id) {
  const el = document.getElementById('dt-note');
  const text = String((el || {}).value || '').trim();
  if (!text) return;
  showSaving(true);
  try { await api('POST', `/api/design-tasks/${id}/notes`, { text }); await dtAfterChange(id); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtSendBack(id) {
  const reason = await promptDialog({ title: 'Send back for changes', message: 'What needs to change? The designer sees this on the task.', placeholder: 'e.g. Change the batch no. position', confirmText: 'Send back' });
  if (reason == null) { dtOpenTask(id); return; }
  if (!String(reason).trim()) { await alertDialog({ title: 'Write what needs to change', kind: 'warn' }); dtOpenTask(id); return; }
  showSaving(true);
  try { await api('POST', `/api/design-tasks/${id}/send-back`, { reason: String(reason).trim() }); notify('Sent back to the designer'); await dtAfterChange(id); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtDeleteTask(id) {
  if (!(await confirmDialog({ title: 'Remove this task?', message: 'It leaves the lists and the history. The Activity Log keeps a record.', danger: true, confirmText: 'Remove' }))) { dtOpenTask(id); return; }
  showSaving(true);
  try { await api('DELETE', `/api/design-tasks/${id}`); notify('Task removed'); dtOpenId = null; closeModal(); await dtLoad(); if (dt.view === 'history') await dtLoadHistory(); dtRender(); }
  catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtDeleteFile(fid, taskId) {
  if (!(await confirmDialog({ title: 'Remove this file?', danger: true, confirmText: 'Remove' }))) { dtOpenTask(taskId); return; }
  try { await api('DELETE', `/api/design-tasks/files/${fid}`); await dtAfterChange(taskId); }
  catch (e) { notify('Error: ' + e.message); }
}
// A photo is made smaller before it is sent (max 1800 px, JPEG); a PDF goes as it is, up to 3 MB.
function dtShrinkImage(file) {
  return new Promise((resolve) => {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size < 600 * 1024) return resolve(null);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}
async function dtUploadFile(id, input) {
  const file = input.files && input.files[0];
  if (!file) return;
  showSaving(true);
  try {
    let data = await dtShrinkImage(file), mime = file.type || 'application/octet-stream', name = file.name;
    if (data) { mime = 'image/jpeg'; name = name.replace(/\.\w+$/, '') + '.jpg'; }
    else {
      if (file.size > 3 * 1024 * 1024) throw new Error('The file is over 3 MB. Send a smaller copy.');
      data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(file); });
    }
    await api('POST', `/api/design-tasks/${id}/files`, { name, mime, data });
    notify('File attached');
    await dtAfterChange(id);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── History ──
function dtMonthStart() { const t = dtToday(); return t.slice(0, 8) + '01'; }
async function dtLoadHistory() {
  const h = dt.hist;
  if (!h.from) h.from = dtMonthStart();
  if (!h.to) h.to = dtToday();
  h.loading = true;
  try {
    const q = new URLSearchParams({ from: h.from, to: h.to });
    const r = await api('GET', '/api/design-tasks?' + q.toString());
    h.rows = r.tasks || [];
  } catch (e) { h.rows = []; notify('Error: ' + e.message); }
  h.loading = false;
}
function dtHistFiltered() {
  const h = dt.hist, q = h.q.trim().toLowerCase();
  return (h.rows || []).filter(t => {
    if (h.designer && String(t.designer_id) !== String(h.designer)) return false;
    const s = dtState(t, h.to > dtToday() ? dtToday() : h.to);
    if (h.status === 'done' && !s.done) return false;
    if (h.status === 'open' && s.done) return false;
    if (h.status === 'late' && !(s.late > 0 && !s.waiting)) return false;
    if (h.status === 'urgent' && t.priority !== 'urgent') return false;
    if (q && ![dtJobNo(t), t.job_name, t.company, t.remarks].some(x => String(x || '').toLowerCase().includes(q))) return false;
    return true;
  });
}
function dtSetHist(k, v) {
  dt.hist[k] = v;
  if (k === 'from' || k === 'to') { dtLoadHistory().then(dtRender); return; }
  dtRender();
  if (k === 'q') { const el = document.getElementById('dt-h-q'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
}
function dtHistoryHtml() {
  const h = dt.hist;
  if (!h.rows) return `<div class="empty" style="padding:30px;">Loading history…</div>`;
  const end = h.to > dtToday() ? dtToday() : h.to;
  const rows = dtHistFiltered().sort((a, b) => b.assigned_date.localeCompare(a.assigned_date) || b.id - a.id);
  // Per designer: how many, done, on time, late, open, average days taken.
  const ds = h.designer ? dt.designers.filter(d => String(d.id) === String(h.designer)) : dt.designers;
  const sum = ds.map(d => {
    const mine = rows.filter(t => Number(t.designer_id) === Number(d.id));
    const st = mine.map(t => dtState(t, end));
    const done = st.filter(s => s.done), late = done.filter(s => s.late > 0);
    const avg = done.length ? (done.reduce((a, s) => a + s.taken, 0) / done.length) : 0;
    const openLate = st.filter(s => !s.done && s.red).length;
    return `<div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:#fff;min-width:220px;flex:1;">
      <div style="font-weight:800;">${esc(d.name)}</div>
      <div style="font-size:12.5px;margin-top:4px;line-height:1.6;">${dtPlural(mine.length, 'task')} · <b style="color:#15803d;">${done.length} done</b> (${done.length - late.length} on time, <span style="color:#b91c1c;">${late.length} late</span>)<br>
        ${mine.length - done.length} still open${openLate ? ` · <b style="color:#b91c1c;">${openLate} late</b>` : ''} · avg ${avg ? avg.toFixed(1) : '0'} days to finish</div></div>`;
  }).join('');
  const td = 'padding:6px 8px;border-bottom:1px solid var(--border);font-size:12.5px;vertical-align:top;';
  const th = 'padding:6px 8px;border-bottom:2px solid var(--border);font-size:11.5px;text-align:left;white-space:nowrap;background:#f8fafc;position:sticky;top:0;';
  const table = rows.length ? `<div style="overflow:auto;max-height:65vh;border:1px solid var(--border);border-radius:10px;background:#fff;"><table style="width:100%;border-collapse:collapse;">
    <thead><tr>${['Assigned', 'Job No.', 'Job Name', 'Company', 'Designer', 'By', 'Priority', 'Target', 'Completed', 'Days taken', 'Late', 'Status', 'Remarks'].map(x => `<th style="${th}">${x}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(t => {
      const s = dtState(t, end);
      return `<tr onclick="dtOpenTask(${t.id})" style="cursor:pointer;${s.red ? 'background:#fef2f2;' : ''}">
        <td style="${td}white-space:nowrap;">${fmtDMY(t.assigned_date)}</td>
        <td style="${td}white-space:nowrap;font-weight:700;">${esc(dtJobNo(t))}</td>
        <td style="${td}">${esc(t.job_name)}</td>
        <td style="${td}">${esc(t.company)}</td>
        <td style="${td}white-space:nowrap;">${esc(t.designer_name)}</td>
        <td style="${td}">${(DT_BY.find(b => b[0] === t.assigned_by) || [, ''])[1]}</td>
        <td style="${td}">${t.priority === 'urgent' ? '<b style="color:#b91c1c;">URGENT</b>' : ''}</td>
        <td style="${td}white-space:nowrap;">${fmtDMY(t.target_date)}</td>
        <td style="${td}white-space:nowrap;">${s.done ? fmtDMY(t.completed_date) : ''}</td>
        <td style="${td}text-align:center;">${s.done ? s.taken : `<span style="color:#92400e;">${s.carried} (open)</span>`}</td>
        <td style="${td}text-align:center;${s.late && !s.waiting ? 'color:#b91c1c;font-weight:800;' : ''}">${s.late ? s.late + (s.waiting ? ' (client)' : '') : ''}</td>
        <td style="${td}">${dtStatusPill(s.done ? 'done' : (t.status === 'done' ? 'in_progress' : t.status))}${t.sent_back ? ` <span style="font-size:11px;color:#c2410c;">sent back ${t.sent_back}&times;</span>` : ''}</td>
        <td style="${td}">${esc(t.remarks)}</td></tr>`;
    }).join('')}</tbody></table></div>` : `<div class="empty" style="padding:30px;">No tasks in this period.</div>`;
  const sel = (k, opts) => `<select class="filter" onchange="dtSetHist('${k}', this.value)">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(h[k]) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="toolbar" style="flex-wrap:wrap;gap:8px;margin-bottom:10px;">
      ${sel('designer', [['', 'Both designers'], ...dt.designers.map(d => [String(d.id), esc(d.name)])])}
      <span style="display:inline-flex;gap:6px;align-items:center;"><input type="date" class="filter" value="${esc(h.from)}" onchange="dtSetHist('from', this.value)" style="padding:6px;"><span style="color:var(--text2);font-size:12px;">to</span><input type="date" class="filter" value="${esc(h.to)}" onchange="dtSetHist('to', this.value)" style="padding:6px;"></span>
      ${sel('status', [['', 'All tasks'], ['done', 'Done'], ['open', 'Not done'], ['late', 'Late'], ['urgent', 'Urgent']])}
      <div class="search-wrap"><input type="text" id="dt-h-q" placeholder="Search job, company, remarks…" value="${esc(h.q)}" oninput="clearTimeout(window._dtQ); const v=this.value; window._dtQ=setTimeout(()=>dtSetHist('q', v), 300);"><span class="search-icon">&#128269;</span></div>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Every task that was on a designer's list between ${fmtDMY(h.from)} and ${fmtDMY(h.to)}. Late = days past the target date (to the day it was done, or to today if still open).</div>
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px;">${sum}</div>
    ${table}`;
}

// ── Print in the paper form's layout (PRD/DS/001, A4 landscape, 15 rows a page) ──
function dtOpenPrint() {
  const ds = dt.designers;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2>&#128424; Print the task form</h2>
    <div class="form-group"><label class="form-label">Date</label><input type="date" id="dt-p-date" value="${esc(dtToday())}"></div>
    <div class="form-group"><label class="form-label">Designer</label><select id="dt-p-designer"><option value="">Both designers (one page each)</option>${ds.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select></div>
    <div style="font-size:12px;color:var(--text2);">Prints every task on the designer's list that day: the ones still open (carried over, with how many days late in Remarks) and the ones finished that day, ticked Done.</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="dtPrintDay()">Print</button></div>
  </div>`);
}
async function dtPrintDay() {
  const day = (document.getElementById('dt-p-date') || {}).value || dtToday();
  const who = (document.getElementById('dt-p-designer') || {}).value || '';
  showSaving(true);
  let tasks;
  try { tasks = (await api('GET', '/api/design-tasks?' + new URLSearchParams({ from: day, to: day }).toString())).tasks || []; }
  catch (e) { showSaving(false); notify('Error: ' + e.message); return; }
  showSaving(false);
  closeModal();
  const ds = who ? dt.designers.filter(d => String(d.id) === who) : dt.designers;
  const pages = ds.map(d => ({
    designer: d.name, dateText: fmtDMY(day), day,
    rows: tasks.filter(t => Number(t.designer_id) === Number(d.id)).sort((a, b) => (dtState(a, day).done - dtState(b, day).done) || dtSortOpen(a, b)),
  }));
  dtPrintPages(pages);
}
function dtPrintHistory() {
  const h = dt.hist;
  if (!h.rows) { notify('Loading - try again in a moment'); return; }
  const rows = dtHistFiltered().sort((a, b) => a.assigned_date.localeCompare(b.assigned_date) || a.id - b.id);
  const end = h.to > dtToday() ? dtToday() : h.to;
  const ds = h.designer ? dt.designers.filter(d => String(d.id) === String(h.designer)) : dt.designers;
  const pages = ds.map(d => ({
    designer: d.name, dateText: h.from === h.to ? fmtDMY(h.from) : `${fmtDMY(h.from)} – ${fmtDMY(h.to)}`, day: end,
    rows: rows.filter(t => Number(t.designer_id) === Number(d.id)),
  })).filter(p => p.rows.length || ds.length === 1);
  if (!pages.length) { notify('No tasks to print'); return; }
  dtPrintPages(pages);
}
function dtFormPageHtml(p, rows, pageNo, pageCount) {
  const box = on => `<span class="cb">${on ? '&#10003;' : ''}</span>`;
  const body = [];
  for (let i = 0; i < 15; i++) {
    const t = rows[i];
    if (!t) { body.push(`<tr><td class="n">${(pageNo - 1) * 15 + i + 1}</td><td></td><td></td><td></td><td class="by"><div>${box(false)} Client &nbsp; ${box(false)} PM</div><div>${box(false)} Director</div></td><td></td><td></td><td></td><td class="c">${box(false)}</td><td></td></tr>`); continue; }
    const s = dtState(t, p.day);
    const notes = [];
    if (!s.done && s.carried > 0) notes.push(`Carried ${dtPlural(s.carried, 'day')}`);
    if (s.late > 0) notes.push(s.waiting ? `${s.late}d past target (client)` : (s.done ? `Done ${s.late}d late` : `LATE ${dtPlural(s.late, 'day')}`));
    if (!s.done && t.status === 'waiting_client') notes.push('Waiting on client');
    if (!s.done && t.status === 'changes') notes.push('Changes needed');
    if (t.remarks) notes.push(esc(t.remarks));
    body.push(`<tr><td class="n">${(pageNo - 1) * 15 + i + 1}</td>
      <td class="b">${esc(dtJobNo(t))}</td><td>${esc(t.job_name)}</td><td>${esc(t.company)}</td>
      <td class="by"><div>${box(t.assigned_by === 'client')} Client &nbsp; ${box(t.assigned_by === 'pm')} PM</div><div>${box(t.assigned_by === 'director')} Director</div></td>
      <td class="c b red">${t.priority === 'urgent' ? 'URGENT' : ''}</td>
      <td class="c">${fmtDMY(t.target_date)}</td><td class="c">${s.done ? fmtDMY(t.completed_date) : ''}</td>
      <td class="c">${box(s.done)}</td><td class="rm">${notes.join('; ')}</td></tr>`);
  }
  return `<section class="page">
    <div class="hdr"><div class="co">SUPREME ART PRIVATE LIMITED</div><div class="ttl">Design Task Assignment</div><div class="doc">Doc No: PRD/DS/001${pageCount > 1 ? ` &nbsp;·&nbsp; Page ${pageNo}/${pageCount}` : ''}</div></div>
    <div class="meta"><div><b>Assigned Date</b> <span class="line">${esc(p.dateText)}</span></div><div><b>Designer Name</b> <span class="line">${esc(p.designer)}</span></div><div><b>Production Manager</b> <span class="line"></span></div></div>
    <table><colgroup><col style="width:3%"><col style="width:9%"><col style="width:20%"><col style="width:12%"><col style="width:11%"><col style="width:7%"><col style="width:7%"><col style="width:8%"><col style="width:4.5%"><col></colgroup>
      <thead><tr><th>#</th><th>Job No.</th><th>Job Name</th><th>Company</th><th>Assigned By</th><th>Priority</th><th>Target Date</th><th>Completed Date</th><th>Done</th><th>Remarks</th></tr></thead>
      <tbody>${body.join('')}</tbody></table>
    <div class="foot"><div class="legend"><b class="red">Priority:</b> PM writes <b>URGENT</b> for urgent jobs; blank = normal.<br><b class="red">Assigned By:</b> tick who gave the job. <b class="red">Done:</b> tick &#9744; when completed.</div>
      <div class="sign">Production Manager Sign <span class="line"></span></div><div class="sign">Designer Sign <span class="line"></span></div></div>
  </section>`;
}
function dtPrintPages(pages) {
  const sections = [];
  for (const p of pages) {
    const n = Math.max(1, Math.ceil(p.rows.length / 15));
    for (let i = 0; i < n; i++) sections.push(dtFormPageHtml(p, p.rows.slice(i * 15, i * 15 + 15), i + 1, n));
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Design Task Assignment</title><style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #111; }
    .page { width: 281mm; height: 192mm; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
    .page:last-child { page-break-after: auto; break-after: auto; }
    .hdr { display: flex; align-items: center; justify-content: space-between; border: 1.2px solid #111; padding: 2.5mm 4mm; }
    .co { font-weight: 700; font-size: 10pt; width: 33%; } .ttl { font-weight: 700; font-size: 15pt; color: ${DT_BRAND}; text-align: center; width: 34%; } .doc { font-weight: 700; font-size: 8.5pt; width: 33%; text-align: right; }
    .meta { display: flex; justify-content: space-between; gap: 6mm; padding: 3mm 1mm 2mm; font-size: 10pt; }
    .meta > div { display: flex; align-items: flex-end; gap: 2mm; flex: 1; } .meta .line { flex: 1; border-bottom: 1px solid #111; min-height: 4.5mm; padding: 0 1mm; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; flex: 1; }
    th { color: ${DT_BRAND}; font-size: 8.5pt; border: 1px solid #111; padding: 1mm; height: 9mm; }
    td { border: 1px solid #111; font-size: 8.5pt; padding: 0.6mm 1.2mm; height: 9.4mm; overflow: hidden; word-wrap: break-word; }
    td.n { text-align: center; font-weight: 700; } td.c { text-align: center; } td.b { font-weight: 700; } .red { color: ${DT_BRAND}; }
    td.by { font-size: 7.5pt; font-weight: 700; line-height: 1.25; } td.rm { font-size: 7.5pt; line-height: 1.2; }
    .cb { display: inline-block; width: 3mm; height: 3mm; border: 1px solid #111; vertical-align: -0.4mm; text-align: center; line-height: 2.8mm; font-size: 7pt; font-weight: 900; }
    td.c .cb { width: 3.6mm; height: 3.6mm; line-height: 3.4mm; font-size: 9pt; }
    .foot { display: flex; gap: 3mm; margin-top: 2.5mm; font-size: 7.5pt; }
    .foot > div { border: 1px solid #111; padding: 1.5mm 2.5mm; } .legend { flex: 1.6; line-height: 1.5; }
    .sign { flex: 1; display: flex; align-items: flex-end; gap: 2mm; font-weight: 700; font-size: 8.5pt; } .sign .line { flex: 1; border-bottom: 1px solid #111; height: 4mm; }
  </style></head><body>${sections.join('')}</body></html>`;
  const old = document.getElementById('dt-print-frame'); if (old) old.remove();
  // Phones / tablets: a new tab with the form, printed from there.
  if (/Android|iPhone|iPad/i.test(navigator.userAgent || '')) {
    const w = window.open('', '_blank');
    if (w) { w.document.open(); w.document.write(html.replace('</body>', '<script>setTimeout(function(){window.print();},400);<\/script></body>')); w.document.close(); return; }
  }
  const fr = document.createElement('iframe');
  fr.id = 'dt-print-frame';
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr);
  const d = fr.contentWindow.document;
  d.open(); d.write(html); d.close();
  setTimeout(() => {
    try { fr.contentWindow.focus(); fr.contentWindow.print(); }
    catch (e) { alertDialog({ title: 'Could not print', message: e.message, kind: 'warn' }); }
  }, 250);
}
