// ── Design Tasks tab (owner, 2026-12-13) ──────────────────────────────────────────────────────────────────────────
// The Design Task Assignment form (PRD/DS/001) in the app. The PM assigns tasks to the designers from the Jobs list;
// each designer has their own to-do list and both lists show side by side. A task not finished today stays on the list
// the next day: the row says how many days it has been on the list and, once past its target date, how many days late
// it is (red). Owner, 2026-12-13 (second pass): one sub-tab per designer, the list is a table like the paper form,
// remarks typed straight into the row, a new task typed into the green row at the bottom, the Done tick moves it to
// History, a row click opens only its edit form. History lists every task with filters, and both the list and the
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
  loaded: false, loading: false, err: '', timer: null, tab: '', pinsOn: false, pinBuf: '',
  // The designer signed in with their PIN on the shared design login (owner, 2026-12-13), kept for this browser tab.
  who: (() => { try { return JSON.parse(sessionStorage.getItem('sa_dt_who') || 'null'); } catch (e) { return null; } })(),
  hist: { from: '', to: '', designer: '', status: '', q: '', rows: null, loading: false },
  // Sort by (owner, 2026-12-14): the PM's own order (drag the rows), or by date.
  sort: (() => { try { return localStorage.getItem('sa_dt_sort') || 'order'; } catch (e) { return 'order'; } })(),
};
const DT_SORTS = [['order', 'Priority (PM\'s order)'], ['target', 'Target date'], ['assigned', 'Assigned date'], ['late', 'Most late first']];

// ── small helpers ──
function dtToday() { return dt.today || localDateISO(); }
function dtDays(a, b) {
  if (!a || !b) return 0;
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}
// Working days (owner, 2026-12-15: "our time starts from 8-5 ... when pm add it after 5 so it says 1 day delay after a
// day"): a task added after 5 pm counts from the next working morning; Sundays and the app's Days off never count.
const DT_DAY_END_MIN = 17 * 60;
function dtAddDay(iso) { return new Date(Date.parse(iso + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10); }
function dtIsOff(iso) {
  const n = Math.floor(Date.parse(iso + 'T00:00:00Z') / 864e5);
  return typeof isOffDayN === 'function' ? isOffDayN(n) : new Date(n * 864e5).getUTCDay() === 0;
}
// The time the task was added - only when it was added on its Assigned date (the PM may have changed the date).
function dtAddedAt(t) {
  const c = t && t.created_at ? new Date(t.created_at) : null;
  return c && !isNaN(c) ? c : null;
}
// The first working day the task counts from.
function dtStart(t) {
  let s = t.assigned_date;
  if (!s) return s;
  const c = dtAddedAt(t);
  if (c && localDateISO(c) === s && c.getHours() * 60 + c.getMinutes() >= DT_DAY_END_MIN) s = dtAddDay(s);
  for (let i = 0; i < 60 && dtIsOff(s); i++) s = dtAddDay(s);
  return s;
}
// Working days after a, up to and including b.
function dtWorkDays(a, b) {
  if (!a || !b || b <= a) return 0;
  let n = 0;
  for (let d = dtAddDay(a), i = 0; d <= b && i < 4000; d = dtAddDay(d), i++) if (!dtIsOff(d)) n++;
  return n;
}
// The Assigned cell: the date, and under it the time the task was added.
function dtAssignedCell(t) {
  const c = dtAddedAt(t);
  const tm = !c ? '' : localDateISO(c) === t.assigned_date ? fmtTime12(c) : 'added ' + fmtDMY(localDateISO(c)) + ' ' + fmtTime12(c);
  return fmtDMY(t.assigned_date) + (tm ? `<div style="font-size:11px;color:var(--text3);line-height:1.3;">${tm}</div>` : '');
}
function dtPlural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }
// How a task stands on a given day: carried days, late days, done.
function dtState(t, day) {
  const d = day || dtToday();
  const done = t.status === 'done' && t.completed_date && t.completed_date <= d;
  const ref = done ? t.completed_date : d;
  const start = dtStart(t);
  const carried = done ? 0 : dtWorkDays(start, d);
  const taken = done ? dtWorkDays(start, t.completed_date) : null;
  const late = t.target_date ? Math.max(0, dtDays(t.target_date, ref)) : 0;
  const waiting = !done && t.status === 'waiting_client';
  return { done, carried, taken, late, waiting, red: !done && !waiting && late > 0 };
}
// Owner, 2026-12-14: Job No. and Job Name are one "Job" column; the freed column is the task's Description.
function dtJobCell(t) { return `<b style="white-space:nowrap;">${esc(dtJobNo(t))}</b>${t.job_name ? `<div style="font-size:12px;color:var(--text2);line-height:1.3;">${esc(t.job_name)}</div>` : ''}`; }
function dtJobNo(t) { return t.job_no || (t.job_id ? 'E-' + t.job_id : ''); }
function dtDesignerName(id) { const d = dt.designers.find(x => Number(x.id) === Number(id)); return d ? d.name : ''; }
// The designers share one login (owner, 2026-12-13). Once the PM gives them PINs, the app asks "who are you" on that
// login; the designer then changes only their own list and can still look at the other lists.
function dtMineId() { return dt.who ? String(dt.who.id) : ''; }
function dtCanWorkOn(designerId) {
  if (dt.can.assign) return true;
  if (!dt.can.work) return false;
  return dt.who ? String(designerId) === dtMineId() : !dt.pinsOn;
}
function dtCanEdit(t) { return !!t && dtCanWorkOn(t.designer_id); }
function dtIsDesigner() { return dt.can.work; }
// Owner, 2026-12-13: a designer signed in with their PIN sees only their own list.
function dtVisible() { return dt.who && !dt.can.assign ? dt.designers.filter(d => String(d.id) === dtMineId()) : dt.designers; }
function dtNeedPin() { return !dt.can.assign && dt.can.work && dt.pinsOn && !dt.who; }
// Task changes from the designers' login carry the PIN; the server checks it.
async function dtApi(method, url, body) {
  const pin = !dt.can.assign && dt.who ? dt.who.pin : '';
  if (pin && (method === 'GET' || method === 'DELETE')) url += (url.includes('?') ? '&' : '?') + 'designer_pin=' + encodeURIComponent(pin);
  else if (pin) body = { ...(body || {}), designer_pin: pin };
  try { return await api(method, url, body); }
  catch (e) {
    if (/designer PIN/i.test(e.message || '')) { dtSignOut(true); }
    throw e;
  }
}
function dtSetWho(w) {
  dt.who = w;
  try { if (w) sessionStorage.setItem('sa_dt_who', JSON.stringify(w)); else sessionStorage.removeItem('sa_dt_who'); } catch (e) { /* private mode */ }
}
function dtSignOut(quiet) {
  dtSetWho(null); dt.pinBuf = ''; dt.tasks = []; dt.hist.rows = null;
  if (!quiet) notify('Signed out - enter a PIN');
  if (typeof mode !== 'undefined' && mode === 'design-tasks') dtRender();
}
function dtPinPadHtml(shake) {
  const dots = [0, 1, 2].map(i => `<span class="pin-dot ${i < dt.pinBuf.length ? 'filled' : ''}"></span>`).join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'enter'].map(k =>
    k === 'clear' ? `<button class="pin-key pin-fn" onclick="dtPinBack()">&#9003;</button>`
      : k === 'enter' ? `<button class="pin-key pin-fn" onclick="dtPinSubmit()">&#8629;</button>`
        : `<button class="pin-key" onclick="dtPinPress('${k}')">${k}</button>`).join('');
  return `<div class="station-pin${shake ? ' shake' : ''}" style="display:flex;flex-direction:column;align-items:center;gap:14px;padding:30px 10px;">
      <div style="font-size:20px;font-weight:800;color:${DT_BRAND};">&#127912; Who is working?</div>
      <div style="color:var(--text2);font-size:14px;">Enter your 3-digit designer PIN to open your task list</div>
      <div class="pin-dots">${dots}</div>
      <div class="pin-grid">${keys}</div>
    </div>`;
}
function dtPinPress(k) {
  if (dt.pinBuf.length >= 3) return;
  dt.pinBuf += k; dtRender();
  if (dt.pinBuf.length === 3) setTimeout(dtPinSubmit, 120);
}
function dtPinBack() { dt.pinBuf = dt.pinBuf.slice(0, -1); dtRender(); }
async function dtPinSubmit() {
  if (dt.pinBuf.length !== 3) return;
  const pin = dt.pinBuf;
  try {
    const d = await api('POST', '/api/design-tasks/designers/verify', { pin });
    dtSetWho({ id: d.id, name: d.name, pin });
    dt.pinBuf = ''; dt.tab = String(d.id);
    try { localStorage.setItem('sa_dt_tab', dt.tab); } catch (e) { /* private mode */ }
    notify(`Welcome, ${d.name}`);
    dt.hist.rows = null; dt.hist.designer = '';
    dtRender();
    await dtLoad(); if (dt.view === 'history') await dtLoadHistory();
    if (mode === 'design-tasks') dtRender();
  } catch (e) {
    dt.pinBuf = '';
    const el = document.getElementById('design-tasks-mode');
    dtRender(); if (el) { const p = el.querySelector('.station-pin'); if (p) p.classList.add('shake'); }
    notify(e.message || 'PIN not recognised');
  }
}
document.addEventListener('keydown', e => {
  if (typeof mode === 'undefined' || mode !== 'design-tasks' || !dtNeedPin()) return;
  if (document.querySelector('#modal-root .overlay')) return;
  if (/^[0-9]$/.test(e.key)) { dtPinPress(e.key); e.preventDefault(); }
  else if (e.key === 'Backspace') { dtPinBack(); e.preventDefault(); }
  else if (e.key === 'Enter') { dtPinSubmit(); e.preventDefault(); }
});
function dtQ(v) { return esc(v).replace(/'/g, '&#39;'); }

// ── loading ──
async function dtLoad(force) {
  if (dt.loading) return;
  dt.loading = true;
  try {
    if (typeof ensureOffDays === 'function') await ensureOffDays();   // Sundays and Days off do not count as delay
    const [d, t] = await Promise.all([
      (!dt.designers.length || force) ? api('GET', '/api/design-tasks/designers') : null,
      dtApi('GET', '/api/design-tasks'),
    ]);
    if (d) {
      dt.designers = d.designers || []; dt.me = d.me; dt.can = d.can || dt.can; dt.today = d.today || dt.today; dt.pinsOn = !!d.pins_on;
      // One PIN (owner, 2026-12-22): the designer who entered their own PIN on the login is this designer - no pad.
      if (d.me_designer) dtSetWho({ id: d.me_designer.id, name: d.me_designer.name, pin: '', viaPerson: true });
      else if (dt.who && dt.who.viaPerson) dtSetWho(null);
      // The signed-in designer was removed, or the PINs were all cleared: forget them.
      if (dt.who && !dt.who.viaPerson && (dt.can.assign || !dt.pinsOn || !dt.designers.some(x => String(x.id) === dtMineId()))) dtSetWho(null);
    }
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
    if (document.hidden || document.querySelector('#modal-root .overlay') || dt.view !== 'board' || dtTyping()) return;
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
  const addBtn = dt.can.assign ? `<button class="btn btn-primary" onclick="dtGoAdd()">+ Assign Task</button>`
    : (dtIsDesigner() && !dtNeedPin() ? `<button class="btn btn-primary" onclick="dtGoAdd(true)">+ Add Task</button>` : '');
  const whoChip = dt.who && !dt.can.assign ? `<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:#fff;border:1px solid var(--border);font-size:13px;">&#128100; <b>${esc(dt.who.name)}</b>${dt.who.viaPerson ? '' : ` <button class="btn btn-sm" onclick="dtSignOut()" title="Another designer: enter their PIN">Switch</button>`}</span>` : '';
  const head = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:4px 0 12px;">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <div style="font-size:20px;font-weight:800;color:${DT_BRAND};">&#127912; Design Tasks</div>
        <div class="tabs" style="margin:0;">${sub}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        ${whoChip}
        <button class="btn" style="font-weight:700;border-color:${DT_BRAND};color:${DT_BRAND};background:#fff;" onclick="${dt.view === 'history' ? 'dtPrintHistory()' : 'dtOpenPrint()'}" title="Print in the Design Task Assignment form layout">&#128424; Print Form</button>
        <button class="btn" onclick="printDesignForm()" title="The blank paper form">Blank Form</button>
        ${dt.can.assign ? `<button class="btn" onclick="dtOpenDesigners()" title="Who is on the designers' lists - add a designer">&#128101; Designers (${dt.designers.length})</button>` : ''}
        ${addBtn}
      </div>
    </div>`;
  let body;
  if (dt.err && !dt.loaded) body = `<div class="empty" style="padding:30px;">${esc(dt.err)} <button class="btn btn-sm" onclick="enterDesignTasks()">Retry</button></div>`;
  else if (!dt.loaded) body = `<div class="empty" style="padding:30px;">Loading tasks…</div>`;
  else if (dtNeedPin()) body = dtPinPadHtml();
  else body = dt.view === 'history' ? dtHistoryHtml() : dtBoardHtml();
  // Owner, 2026-12-14: what was typed in the green row vanished when the list redrew (the minute refresh, the load
  // right after the tab opens) - keep it, and the cursor, across a redraw. dtAddRow empties the row on purpose.
  const keep = dt.keepNew === false ? [] : [...el.querySelectorAll('[id^="dt-n-"]')].filter(x => 'value' in x).map(x => ({ id: x.id, v: x.value }));
  const act = document.activeElement && el.contains(document.activeElement) ? document.activeElement : null;
  const focusId = act && act.id ? act.id : '';
  let sel = null; try { if (act && act.selectionStart != null) sel = [act.selectionStart, act.selectionEnd]; } catch (e) { /* date / select */ }
  dt.keepNew = true;
  el.innerHTML = head + body;
  for (const k of keep) { const x = document.getElementById(k.id); if (x && k.v !== '' && x.value !== k.v) x.value = k.v; }
  if (focusId) { const x = document.getElementById(focusId); if (x && el.contains(x)) { x.focus(); if (sel) try { x.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not text */ } } }
}
// Something is being typed on the tab - the minute refresh waits.
function dtTyping() {
  const el = document.getElementById('design-tasks-mode');
  if (!el) return false;
  const a = document.activeElement;
  if (a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return [...el.querySelectorAll('[id^="dt-n-"]')].some(x => x.type !== 'hidden' && x.tagName !== 'SELECT' && String(x.value || '').trim());
}

// Order on a list (owner, 2026-12-14): the PM's priority order - the top row is the first priority. The PM drags
// rows up or down to change it. "Sort by" can show the list by date instead (just a view; the order stays).
function dtByOrder(a, b) {
  const x = a.sort_order == null ? 1e9 : a.sort_order, y = b.sort_order == null ? 1e9 : b.sort_order;
  return x - y || a.assigned_date.localeCompare(b.assigned_date) || a.id - b.id;
}
function dtSortOpen(a, b) {
  const k = dt.sort;
  if (k === 'target') return (a.target_date || '9999').localeCompare(b.target_date || '9999') || dtByOrder(a, b);
  if (k === 'assigned') return a.assigned_date.localeCompare(b.assigned_date) || dtByOrder(a, b);
  if (k === 'late') { const la = dtState(a).late, lb = dtState(b).late; return lb - la || (a.target_date || '9999').localeCompare(b.target_date || '9999') || dtByOrder(a, b); }
  return dtByOrder(a, b);
}
function dtSetSort(v) {
  dt.sort = DT_SORTS.some(s => s[0] === v) ? v : 'order';
  try { localStorage.setItem('sa_dt_sort', dt.sort); } catch (e) { /* private mode */ }
  dtRender();
}
// Drag a row up or down to change the order (the PM, on "Priority" sort). Saved at once.
let dtDragId = null;
function dtDragStart(ev, id) {
  dtDragId = id;
  ev.dataTransfer.effectAllowed = 'move';
  try { ev.dataTransfer.setData('text/plain', String(id)); } catch (e) { /* old browsers */ }
  setTimeout(() => { const tr = document.getElementById('dt-row-' + id); if (tr) tr.style.opacity = '0.4'; }, 0);
}
function dtDragOver(ev, id) {
  if (dtDragId == null || dtDragId === id) return;
  ev.preventDefault();
  const tr = document.getElementById('dt-row-' + id), src = document.getElementById('dt-row-' + dtDragId);
  if (!tr || !src) return;
  const r = tr.getBoundingClientRect();
  const after = ev.clientY > r.top + r.height / 2;
  if (after ? tr.nextElementSibling !== src : tr.previousElementSibling !== src) tr.parentNode.insertBefore(src, after ? tr.nextElementSibling : tr);
}
async function dtDragEnd() {
  const id = dtDragId; dtDragId = null;
  const src = document.getElementById('dt-row-' + id);
  if (src) src.style.opacity = '';
  const ids = [...document.querySelectorAll('#dt-board-body tr[data-tid]')].map(tr => parseInt(tr.dataset.tid, 10));
  const mine = dt.tasks.filter(t => String(t.designer_id) === String(dtCurrentDesigner()) && t.status !== 'done').sort(dtByOrder).map(t => t.id);
  if (!id || ids.join() === mine.join()) return;
  await dtSaveOrder(ids);
}
// The ▲▼ buttons do the same, for a phone or a tablet.
async function dtMove(id, dir) {
  const ids = [...document.querySelectorAll('#dt-board-body tr[data-tid]')].map(tr => parseInt(tr.dataset.tid, 10));
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await dtSaveOrder(ids);
}
async function dtSaveOrder(ids) {
  ids.forEach((tid, i) => { const t = dt.tasks.find(x => x.id === tid); if (t) t.sort_order = i + 1; });
  dtRender();
  try { await api('PUT', '/api/design-tasks/order', { designer_id: dtCurrentDesigner(), ids }); }
  catch (e) { notify('Error: ' + e.message); await dtLoad(); dtRender(); }
}
// Which designer's list is open (owner, 2026-12-13: one sub-tab per designer). A designer starts on their own.
function dtCurrentDesigner() {
  const ids = dtVisible().map(d => String(d.id));
  if (dt.tab && ids.includes(String(dt.tab))) return String(dt.tab);
  let saved = ''; try { saved = localStorage.getItem('sa_dt_tab') || ''; } catch (e) { /* private mode */ }
  dt.tab = ids.includes(saved) ? saved : (ids[0] || '');
  return dt.tab;
}
// + Assign Task / + Add Task: to the green row of the list (a designer: their own list).
function dtGoAdd(own) {
  if (dt.who && !dt.can.assign) { dt.tab = dtMineId(); try { localStorage.setItem('sa_dt_tab', dt.tab); } catch (e) { /* private mode */ } }
  if (dt.view !== 'board') dtSetView('board'); else dtRender();
  setTimeout(() => { const el = document.getElementById('dt-n-jobno'); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus(); } }, 60);
}
function dtSetTab(id) {
  dt.tab = String(id);
  try { localStorage.setItem('sa_dt_tab', dt.tab); } catch (e) { /* private mode */ }
  dtRender();
}
// The task list: one sub-tab per designer, the open tasks as a table like the paper form. Remarks are typed straight
// into the row; the tick marks it done and it moves to History.
function dtBoardHtml() {
  if (!dt.designers.length) return `<div class="empty" style="padding:30px;">No designers yet.${dtCanAddDesigner() ? ` <button class="btn btn-primary btn-sm" onclick="dtAddDesigner()">+ Add Designer</button>` : ' Ask the PM to add the designers\' names.'}</div>`;
  const cur = dtCurrentDesigner();
  const openOf = id => dt.tasks.filter(t => String(t.designer_id) === String(id) && t.status !== 'done');
  const tabs = dtVisible().map(d => {
    const open = openOf(d.id), late = open.filter(t => dtState(t).red).length;
    return `<button type="button" class="tab${String(d.id) === cur ? ' active' : ''}" onclick="dtSetTab('${d.id}')">${esc(d.name)} <span style="font-size:11px;opacity:.8;">${open.length}</span>${late ? ` <span style="background:#dc2626;color:#fff;border-radius:999px;padding:0 6px;font-size:10.5px;font-weight:800;">${late} late</span>` : ''}</button>`;
  }).join('');
  const d = dt.designers.find(x => String(x.id) === cur);
  const rows = openOf(cur).sort(dtSortOpen);
  const canAdd = dtCanWorkOn(cur);
  const addBtn = '';
  const th = 'padding:8px 6px;border:1px solid var(--border);font-size:11.5px;color:' + DT_BRAND + ';background:#fff7f8;text-align:center;overflow-wrap:anywhere;';
  // Owner, 2026-12-14: the table fits the screen - fixed column widths, long text wraps, no sideways scroll.
  const td = 'padding:6px;border:1px solid var(--border);font-size:13px;vertical-align:middle;overflow-wrap:anywhere;word-break:break-word;';
  const drag = dt.can.assign && dt.sort === 'order' && rows.length > 1;
  const body = rows.map((t, i) => {
    const s = dtState(t), can = dtCanEdit(t);
    const by = (DT_BY.find(b => b[0] === t.assigned_by) || [, ''])[1];
    const delay = [s.carried > 0 ? `<span style="color:#92400e;">${dtPlural(s.carried, 'day')}</span>` : '<span style="color:var(--text3);">today</span>',
      s.late > 0 ? `<b style="color:#dc2626;">Late ${dtPlural(s.late, 'day')}</b>` : ''].filter(Boolean).join('<br>');
    // Owner, 2026-12-14: the Sr. No. is the priority - 1 is done first. The PM drags a row to move it.
    const dragAttrs = drag ? ` draggable="true" ondragstart="dtDragStart(event, ${t.id})" ondragover="dtDragOver(event, ${t.id})" ondragend="dtDragEnd()" onmousedown="this.draggable=!event.target.closest('textarea,input,button,select')"` : '';
    const arrows = drag ? `<div style="display:flex;flex-direction:column;align-items:center;gap:0;margin-top:2px;" onclick="event.stopPropagation()">
        ${i > 0 ? `<button type="button" title="Move up" onclick="dtMove(${t.id}, -1)" style="border:none;background:none;cursor:pointer;color:var(--text3);font-size:10px;line-height:1;padding:1px;">&#9650;</button>` : ''}
        ${i < rows.length - 1 ? `<button type="button" title="Move down" onclick="dtMove(${t.id}, 1)" style="border:none;background:none;cursor:pointer;color:var(--text3);font-size:10px;line-height:1;padding:1px;">&#9660;</button>` : ''}</div>` : '';
    return `<tr id="dt-row-${t.id}" data-tid="${t.id}"${dragAttrs} onclick="dtOpenTask(${t.id})" style="cursor:${drag ? 'grab' : 'pointer'};${s.red ? 'background:#fef2f2;' : 'background:#fff;'}">
      <td style="${td}text-align:center;font-weight:800;font-size:14px;${dt.sort === 'order' && i === 0 ? 'color:' + DT_BRAND + ';' : ''}">${i + 1}${arrows}</td>
      <td style="${td}">${dtJobCell(t)}</td>
      <td style="${td}white-space:pre-wrap;">${esc(t.description)}</td>
      <td style="${td}">${esc(t.company)}</td>
      <td style="${td}text-align:center;">${by}</td>
      <td style="${td}text-align:center;white-space:nowrap;">${dtAssignedCell(t)}</td>
      <td style="${td}text-align:center;white-space:nowrap;${s.red ? 'color:#dc2626;font-weight:700;' : ''}">${fmtDMY(t.target_date)}</td>
      <td style="${td}text-align:center;font-size:12px;">${delay}</td>
      <td style="${td}" onclick="event.stopPropagation()">${can
        ? `<textarea rows="${Math.min(4, Math.max(1, Math.ceil(String(t.remarks || '').length / 22)))}" maxlength="500" placeholder="Remarks…" onchange="dtSaveRemarks(${t.id}, this)" style="width:100%;min-height:30px;resize:vertical;border:1px solid transparent;background:transparent;border-radius:6px;padding:4px 6px;font:inherit;font-size:12.5px;" onfocus="this.style.borderColor='var(--border)';this.style.background='#fff';" onblur="this.style.borderColor='transparent';this.style.background='transparent';">${esc(t.remarks)}</textarea>`
        : `<span style="font-size:12.5px;white-space:pre-wrap;">${esc(t.remarks)}</span>`}</td>
      <td style="${td}text-align:center;" onclick="event.stopPropagation()">${can
        ? `<input type="checkbox" title="Done - moves it to History" onchange="dtTick(${t.id}, this)" style="width:20px;height:20px;cursor:pointer;accent-color:#16a34a;">`
        : '<span style="display:inline-block;width:16px;height:16px;border:1.5px solid #94a3b8;border-radius:3px;"></span>'}</td>
    </tr>`;
  }).join('');
  // The new-task row at the bottom (owner, 2026-12-13: "adding a task should be like the table").
  const inp = 'width:100%;min-width:0;padding:6px 5px;border:1px solid var(--border);border-radius:6px;font:inherit;font-size:13px;background:#fff;';
  const enter = `onkeydown="if(event.key==='Enter'){event.preventDefault();dtAddRow();}"`;
  const addRow = canAdd ? `<tr style="background:#f0fdf4;">
      <td style="${td}text-align:center;font-weight:800;color:#15803d;">+</td>
      <td style="${td}"><input type="hidden" id="dt-n-jobid"><input id="dt-n-jobno" list="dt-jobs-dl" placeholder="E-1234" autocomplete="off" onchange="dtJobPicked('dt-n')" oninput="dtJobInput(event, 'dt-n')" onkeydown="if(event.key==='Enter'){event.preventDefault();dtJobPicked('dt-n');const d=document.getElementById('dt-n-desc');if(d)d.focus();}" style="${inp}"><div id="dt-n-jobhint" style="display:none;"></div><input id="dt-n-jobname" placeholder="Job name" maxlength="200" ${enter} style="${inp}margin-top:4px;font-size:12px;"></td>
      <td style="${td}"><input id="dt-n-desc" placeholder="Description" maxlength="500" ${enter} style="${inp}"></td>
      <td style="${td}"><input id="dt-n-company" placeholder="Company" maxlength="120" ${enter} style="${inp}"></td>
      <td style="${td}"><select id="dt-n-by" style="${inp}padding:6px 2px;">${DT_BY.map(([k, l]) => `<option value="${k}"${k === (dt.can.assign ? 'pm' : 'client') ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
      <td style="${td}text-align:center;white-space:nowrap;color:var(--text2);">${fmtDMY(dtToday())}</td>
      <td style="${td}"><input type="date" id="dt-n-target" ${enter} style="${inp}padding:5px 2px;font-size:12px;"></td>
      <td style="${td}"></td>
      <td style="${td}"><input id="dt-n-remarks" placeholder="Remarks" maxlength="500" ${enter} style="${inp}"></td>
      <td style="${td}text-align:center;"><button class="btn btn-sm btn-primary" onclick="dtAddRow()" style="padding:5px 6px;min-width:0;">Add</button></td>
    </tr>` : '';
  const table = (rows.length || canAdd) ? `<datalist id="dt-jobs-dl">${canAdd ? dtJobOptions() : ''}</datalist><div style="overflow-x:auto;border-radius:10px;"><table style="width:100%;min-width:760px;table-layout:fixed;border-collapse:collapse;background:#fff;">
      <colgroup><col style="width:4%"><col style="width:14%"><col style="width:20%"><col style="width:12%"><col style="width:7%"><col style="width:7.5%"><col style="width:8.5%"><col style="width:7.5%"><col style="width:14%"><col style="width:5.5%"></colgroup>
      <thead><tr>${['Sr.', 'Job', 'Description', 'Company', 'Assigned By', 'Assigned', 'Target Date', 'Delay', 'Remarks', 'Done'].map(h => `<th style="${th}">${h}</th>`).join('')}</tr></thead>
      <tbody id="dt-board-body">${body}${addRow}</tbody></table></div>${rows.length ? '' : `<div style="padding:10px;color:var(--text3);font-size:13px;">No open tasks for ${esc(d.name)}. Type a new one in the green row.</div>`}`
    : `<div class="empty" style="padding:30px;background:#fff;border:1px solid var(--border);border-radius:10px;">No open tasks for ${esc(d.name)} &#127881;</div>`;
  const sortSel = `<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--text2);">Sort by
      <select class="filter" onchange="dtSetSort(this.value)" style="padding:6px 8px;">${DT_SORTS.map(([k, l]) => `<option value="${k}"${dt.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:10px;">
      <div class="tabs" style="margin:0;">${tabs}</div>${sortSel}${addBtn}</div>
    ${dt.who && !canAdd ? `<div style="font-size:12.5px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:6px 10px;margin-bottom:8px;">You are looking at ${esc(d.name)}'s list. Only ${esc(d.name)} or the PM can change it.</div>` : ''}
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Not done today? It stays here tomorrow. <b>Delay</b> = days on the list; <b style="color:#dc2626;">Late</b> = days past the target date. Tick <b>Done</b> and the task moves to History. Click a row to edit it.${dt.sort === 'order' ? ` <b>Sr.</b> = priority: 1 is done first.${drag ? ' Drag a row up or down (or use &#9650;&#9660;) to change the order.' : ''}` : ` Sorted by ${DT_SORTS.find(x => x[0] === dt.sort)[1].toLowerCase()} - pick <b>Priority</b> to see the PM's order${dt.can.assign ? ' and drag rows' : ''}.`}</div>
    ${table}`;
}
// The green row's Add: a task on the open designer's list, then the row is empty again for the next one.
async function dtAddRow() {
  const v = id => String((document.getElementById(id) || {}).value || '').trim();
  const b = { job_id: parseInt(v('dt-n-jobid'), 10) || null, job_no: v('dt-n-jobno'), job_name: v('dt-n-jobname'), company: v('dt-n-company'), description: v('dt-n-desc'),
    assigned_by: v('dt-n-by'), target_date: v('dt-n-target'), remarks: v('dt-n-remarks') };
  b.designer_id = Number(dtCurrentDesigner());
  // Owner, 2026-12-14: the job is optional; a task needs a job or a description.
  if (!b.job_no && !b.job_name && !b.description) { notify('Type a job or a description first'); const el = document.getElementById('dt-n-desc'); if (el) el.focus(); return; }
  showSaving(true);
  try {
    await dtApi('POST', '/api/design-tasks', b);
    notify('Task added');
    await dtLoad();
    dt.keepNew = false;   // the green row starts empty for the next task
    if (mode === 'design-tasks') { dtRender(); const el = document.getElementById('dt-n-jobno'); if (el) el.focus(); }
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtSaveRemarks(id, el) {
  const t = dt.tasks.find(x => x.id === id);
  const v = String(el.value || '').trim();
  if (!t || v === (t.remarks || '')) return;
  try { const row = await dtApi('PUT', `/api/design-tasks/${id}`, { remarks: v }); Object.assign(t, row); notify('Remarks saved'); }
  catch (e) { notify('Error: ' + e.message); el.value = t.remarks || ''; }
}
async function dtTick(id, el) {
  const t = dt.tasks.find(x => x.id === id);
  if (!t) return;
  el.disabled = true;
  showSaving(true);
  try {
    const row = await dtApi('PUT', `/api/design-tasks/${id}`, { status: 'done' });
    Object.assign(t, row);
    notify(`${dtJobNo(t) || 'Task'} done - moved to History`);
    dt.hist.rows = null;
  } catch (e) { notify('Error: ' + e.message); el.checked = false; el.disabled = false; }
  showSaving(false);
  if (mode === 'design-tasks') dtRender();
}

// ── Designers: a names list the PM keeps (owner, 2026-12-13: the two designers share one login) ──
function dtCanAddDesigner() { return !!dt.can.assign; }
function dtAddDesigner() { dtOpenDesigners(true); }
function dtOpenDesigners(focusAdd) {
  const can = dtCanAddDesigner();
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px;">
    <h2>&#128101; Designers</h2>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">Each name gets its own tab with its own task list. This is the same list as <b>Users &gt; Employees</b> (job Designer): a designer added here is an employee too, and an employee made a Designer there shows here. Each signs in with their own 4-digit PIN, set in Users &gt; Employees.</div>
    ${dt.designers.length ? dt.designers.map(d => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);">
        <div style="width:26px;height:26px;border-radius:50%;background:${DT_BRAND};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;flex:none;">${esc((d.name || '?')[0].toUpperCase())}</div>
        ${can ? `<input type="text" value="${esc(d.name)}" maxlength="60" onchange="dtRenameDesigner(${d.id}, this)" style="flex:1;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-weight:700;">
          ${d.employee ? `<span style="font-size:11px;color:var(--text2);white-space:nowrap;" title="Their PIN, code and app login are in Users > Employees">Employee</span>`
            : `<input type="text" inputmode="numeric" maxlength="3" placeholder="PIN" title="3-digit PIN (an older designer, not in Users > Employees)"  value="${esc(d.pin || '')}" onchange="dtSetPin(${d.id}, this)" style="width:62px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;text-align:center;letter-spacing:2px;">`}
          <button class="btn btn-sm" title="Take off the list" style="color:#b91c1c;" onclick="dtRemoveDesigner(${d.id})">&times;</button>` : `<b>${esc(d.name)}</b>`}</div>`).join('') : '<div style="color:var(--text3);font-size:13px;">No designers yet.</div>'}
    ${can ? `<div style="display:flex;gap:6px;margin-top:12px;"><input type="text" id="dt-new-designer" maxlength="60" placeholder="Designer's name" onkeydown="if(event.key==='Enter'){event.preventDefault();dtSaveDesigner();}" style="flex:1;padding:8px 10px;border:1px solid var(--border);border-radius:6px;"><button class="btn btn-primary" onclick="dtSaveDesigner()">+ Add</button></div>
      <div style="font-size:11.5px;color:var(--text3);margin-top:6px;">Change a name and click away to save it - it changes in Users &gt; Employees and on all their tasks too. A Designer employee comes off this list when their job is changed (or they are removed) in Users &gt; Employees; their done tasks stay in History.</div>` : ''}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
  if (focusAdd) setTimeout(() => { const el = document.getElementById('dt-new-designer'); if (el) el.focus(); }, 50);
}
async function dtSaveDesigner() {
  const el = document.getElementById('dt-new-designer');
  const name = String((el || {}).value || '').trim();
  if (!name) { if (el) el.focus(); return; }
  try {
    const pin = String((document.getElementById('dt-new-pin') || {}).value || '').trim();
    if (pin && !/^\d{3}$/.test(pin)) { notify('The PIN is 3 digits'); return; }
    const d = await api('POST', '/api/design-tasks/designers', { name, pin });
    notify(`${d.name} added`);
    await dtLoad(true); dt.tab = String(d.id);
    dtOpenDesigners(true); if (mode === 'design-tasks') dtRender();
  } catch (e) { notify('Error: ' + e.message); }
}
async function dtSetPin(id, el) {
  const pin = String(el.value || '').trim();
  if (pin && !/^\d{3}$/.test(pin)) { notify('The PIN is 3 digits'); el.focus(); return; }
  try { await api('PUT', `/api/design-tasks/designers/${id}`, { pin }); notify(pin ? 'PIN saved' : 'PIN cleared'); await dtLoad(true); if (mode === 'design-tasks') dtRender(); }
  catch (e) { notify('Error: ' + e.message); }
}
async function dtRenameDesigner(id, el) {
  const name = String(el.value || '').trim();
  if (!name) return;
  try { await api('PUT', `/api/design-tasks/designers/${id}`, { name }); notify('Name saved'); dt.hist.rows = null; await dtLoad(true); if (dt.view === 'history') await dtLoadHistory(); if (mode === 'design-tasks') dtRender(); }
  catch (e) { notify('Error: ' + e.message); }
}
async function dtRemoveDesigner(id) {
  const d = dt.designers.find(x => x.id === id); if (!d) return;
  if (!(await confirmDialog({ title: `Take ${d.name} off the list?`, message: 'Their tab goes. Their done tasks stay in History.', danger: true, confirmText: 'Remove' }))) { dtOpenDesigners(); return; }
  try { await api('DELETE', `/api/design-tasks/designers/${id}`); notify(`${d.name} removed`); await dtLoad(true); dtOpenDesigners(); if (mode === 'design-tasks') dtRender(); }
  catch (e) { await alertDialog({ title: 'Not removed', message: e.message, kind: 'warn' }); dtOpenDesigners(); }
}
function dtDesignerPicked(sel) { if (sel.value === '__add') { sel.value = ''; dtAddDesigner(); } }

// ── new task / edit form ──
function dtJobOptions() {
  const list = (typeof jobs !== 'undefined' && Array.isArray(jobs) ? jobs : []).filter(j => j && j.id && !j.deleted_at)
    .slice().sort((a, b) => b.id - a.id).slice(0, 2000);
  return list.map(j => `<option value="E-${j.id}">${esc(j.name || '')}${j.client ? ' · ' + esc(j.client) : ''}</option>`).join('');
}
// A job picked from the list (Chrome sends no inputType for it, others "insertReplacementText"), or a full number
// pasted: fill its name and company at once. Typing digit by digit waits for the box to be left (onchange).
function dtJobInput(ev, px) {
  const t = ev && ev.inputType;
  if (!t || t === 'insertReplacementText' || t === 'insertFromPaste') dtJobPicked(px);
}
// The job typed or picked: E-1234 / 1234 -> that job's name and company.
function dtJobPicked(px = 'dt-f') {
  const v = String((document.getElementById(px + '-jobno') || {}).value || '').trim();
  const m = v.match(/^(?:E-?\s*)?(\d+)$/i);
  const id = m ? parseInt(m[1], 10) : 0;
  const j = id && typeof jobs !== 'undefined' ? jobs.find(x => x.id === id) : null;
  const hint = document.getElementById(px + '-jobhint');
  if (j) {
    document.getElementById(px + '-jobno').value = 'E-' + j.id;
    document.getElementById(px + '-jobname').value = j.name || '';
    document.getElementById(px + '-company').value = j.client || '';
    document.getElementById(px + '-jobid').value = j.id;
    if (hint) hint.innerHTML = `<span style="color:#15803d;">&#10003; Job E-${j.id} found</span>`;
  } else {
    document.getElementById(px + '-jobid').value = '';
    if (hint) hint.innerHTML = v ? 'Not a job in the app - type the job name and company.' : '';
  }
}
function dtFormHtml(t, opts) {
  const pm = dt.can.assign;
  // The job, dates, description change only on a new task or if YOU added this one (Super Admin too). So a designer
  // cannot change a PM's task, the PM cannot change a designer's one - the same gate the server enforces.
  const canFields = opts.canFields !== undefined ? opts.canFields : (opts.isNew || !!(t && dt.me != null && Number(t.created_by_id) === Number(dt.me)));
  const full = canFields;
  const dis = full ? '' : ' disabled';
  const radio = (name, val, label, cur) => `<label style="display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-size:13px;cursor:pointer;"><input type="radio" name="${name}" value="${val}"${cur === val ? ' checked' : ''}${dis}> ${label}</label>`;
  const designerSel = (pm || (dt.can.work && !dt.who))
    ? `<div class="form-group"><label class="form-label">Designer *</label><select id="dt-f-designer" onchange="dtDesignerPicked(this)" style="width:100%;padding:9px 10px;border:1px solid var(--border);border-radius:8px;background:#fff;font-size:14px;"><option value="">Pick the designer…</option>${dt.designers.map(d => `<option value="${d.id}"${Number(d.id) === Number(t.designer_id) ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}${dtCanAddDesigner() ? '<option value="__add">+ Add a designer…</option>' : ''}</select></div>`
    : `<div class="form-group"><label class="form-label">Designer</label><div style="padding:6px 0;font-weight:700;">${esc(dtDesignerName(t.designer_id) || t.designer_name || '')}</div></div>`;
  return `
    <datalist id="dt-jobs-dl-m">${full ? dtJobOptions() : ''}</datalist>
    <input type="hidden" id="dt-f-jobid" value="${t.job_id || ''}">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 12px;">
      <div class="form-group"><label class="form-label">Job No.</label><input type="text" id="dt-f-jobno" list="dt-jobs-dl-m" value="${esc(dtJobNo(t))}" placeholder="E-1234 - pick or type" onchange="dtJobPicked()" oninput="dtJobInput(event, 'dt-f')" autocomplete="off"${dis}>
        <div id="dt-f-jobhint" style="font-size:11.5px;color:var(--text2);margin-top:2px;"></div></div>
      ${designerSel}
      <div class="form-group"><label class="form-label">Job Name</label><input type="text" id="dt-f-jobname" value="${esc(t.job_name || '')}" maxlength="200"${dis}></div>
      <div class="form-group"><label class="form-label">Company</label><input type="text" id="dt-f-company" value="${esc(t.company || '')}" maxlength="120"${dis}></div>
      <div class="form-group"><label class="form-label">Assigned By</label><div>${DT_BY.map(([k, l]) => radio('dt-f-by', k, l, t.assigned_by || (pm ? 'pm' : 'client'))).join('')}</div></div>
      <div class="form-group"><label class="form-label">Assigned Date</label><input type="date" id="dt-f-assigned" value="${esc(t.assigned_date || dtToday())}"${full ? '' : ' disabled'}></div>
      <div class="form-group"><label class="form-label">Target Date</label><input type="date" id="dt-f-target" value="${esc(t.target_date || '')}"${dis}></div>
    </div>
    <div class="form-group"><label class="form-label">Description</label><textarea id="dt-f-desc" rows="2" maxlength="500" style="width:100%;"${dis}>${esc(t.description || '')}</textarea></div>
    <div class="form-group"><label class="form-label">Remarks</label><textarea id="dt-f-remarks" rows="2" maxlength="500" style="width:100%;">${esc(t.remarks || '')}</textarea></div>`;
}
function dtReadForm() {
  const v = id => String((document.getElementById(id) || {}).value || '').trim();
  const r = name => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
  const out = {
    job_id: parseInt(v('dt-f-jobid'), 10) || null, job_no: v('dt-f-jobno'), job_name: v('dt-f-jobname'), company: v('dt-f-company'), description: v('dt-f-desc'),
    assigned_by: r('dt-f-by'), assigned_date: v('dt-f-assigned'), target_date: v('dt-f-target'), remarks: v('dt-f-remarks'),
  };
  if (document.getElementById('dt-f-designer')) out.designer_id = parseInt(v('dt-f-designer'), 10) || null;
  return out;
}
function dtOpenNew(designerId) {
  const t = { designer_id: designerId || Number(dt.tab) || '', assigned_date: dtToday() };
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
  if (!b.job_no && !b.job_name && !b.description) { await alertDialog({ title: 'Nothing to add', message: 'Type a job or a description.', kind: 'warn' }); return; }
  showSaving(true);
  try {
    await dtApi('POST', '/api/design-tasks', b);
    notify(dt.can.assign ? 'Task assigned' : 'Task added');
    await dtLoad();
    if (again) dtOpenNew(b.designer_id); else closeModal();
    if (mode === 'design-tasks') dtRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── a row clicked: just the task's edit form (owner, 2026-12-13) ──
function dtFindTask(id) { return dt.tasks.find(x => x.id === id) || (dt.hist.rows || []).find(x => x.id === id); }
function dtOpenTask(id) {
  const t = dtFindTask(id);
  if (!t) return;
  const can = dtCanEdit(t);
  // Only the person who added the task may change its job / dates / description or remove it. The server enforces
  // the same gate - a designer trying to change a PM's task gets a 403 (owner, 2026-12-21).
  const canFields = !!(t && dt.me != null && Number(t.created_by_id) === Number(dt.me));
  const addedByOther = can && !canFields && t.created_by;
  const done = t.status === 'done';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <h2>${can ? '&#9998; Edit task' : 'Task'} <span style="font-size:13px;color:var(--text2);font-weight:600;">${esc(dtDesignerName(t.designer_id) || t.designer_name)}</span></h2>
    ${addedByOther ? `<div style="margin:0 0 10px;padding:6px 10px;border-radius:7px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:12px;">Added by <b>${esc(t.created_by)}</b> - only they can change the job / dates / description or remove it. You can still change the status and remarks.</div>` : ''}
    ${dtFormHtml(t, { isNew: false, canFields })}
    ${can ? `<label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;margin:4px 0 6px;cursor:pointer;"><input type="checkbox" id="dt-f-done"${done ? ' checked' : ''} style="width:18px;height:18px;accent-color:#16a34a;"> Done${done ? ` <span style="font-weight:400;color:var(--text2);font-size:12.5px;">(${fmtDMY(t.completed_date)} - untick to put it back on the list)</span>` : ''}</label>` : ''}
    <div class="modal-actions" style="flex-wrap:wrap;">
      ${canFields ? `<button class="btn" style="color:#b91c1c;margin-right:auto;" onclick="dtDeleteTask(${t.id})">Remove</button>` : ''}
      <button class="btn" onclick="closeModal()">${can ? 'Cancel' : 'Close'}</button>
      ${can ? `<button class="btn btn-primary" onclick="dtSaveEdit(${t.id})">Save</button>` : ''}
    </div>
  </div>`);
}
async function dtSaveEdit(id) {
  const t = dtFindTask(id);
  const b = dtReadForm();
  const doneEl = document.getElementById('dt-f-done');
  if (doneEl && t) {
    if (doneEl.checked && t.status !== 'done') b.status = 'done';
    if (!doneEl.checked && t.status === 'done') b.status = 'todo';
  }
  showSaving(true);
  try {
    await dtApi('PUT', `/api/design-tasks/${id}`, b);
    closeModal(); notify(b.status === 'done' ? 'Done - moved to History' : b.status === 'todo' ? 'Back on the list' : 'Saved');
    await dtLoad(); if (dt.view === 'history') await dtLoadHistory(); else dt.hist.rows = null;
    if (mode === 'design-tasks') dtRender();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function dtDeleteTask(id) {
  if (!(await confirmDialog({ title: 'Remove this task?', message: 'It leaves the list and the history. The Activity Log keeps a record.', danger: true, confirmText: 'Remove' }))) { dtOpenTask(id); return; }
  showSaving(true);
  try { await dtApi('DELETE', `/api/design-tasks/${id}`); notify('Task removed'); closeModal(); await dtLoad(); if (dt.view === 'history') await dtLoadHistory(); dtRender(); }
  catch (e) { notify('Error: ' + e.message); }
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
    const r = await dtApi('GET', '/api/design-tasks?' + q.toString());
    h.rows = r.tasks || [];
  } catch (e) { h.rows = []; notify('Error: ' + e.message); }
  h.loading = false;
}
function dtHistFiltered() {
  const h = dt.hist, q = h.q.trim().toLowerCase();
  return (h.rows || []).filter(t => {
    if (String(t.designer_id) !== dtCurrentDesigner()) return false;   // owner, 2026-12-13: one tab per designer
    const s = dtState(t, h.to > dtToday() ? dtToday() : h.to);
    if (h.status === 'done' && !s.done) return false;
    if (h.status === 'open' && s.done) return false;
    if (h.status === 'late' && !(s.late > 0 && !s.waiting)) return false;
    if (h.status === 'urgent' && t.priority !== 'urgent') return false;
    if (q && ![dtJobNo(t), t.job_name, t.description, t.company, t.remarks].some(x => String(x || '').toLowerCase().includes(q))) return false;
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
  if (!dt.designers.length) return `<div class="empty" style="padding:30px;">No designers yet.</div>`;
  const cur = dtCurrentDesigner();
  const ds = dtVisible().filter(d => String(d.id) === cur);
  const tabs = dtVisible().map(d => `<button type="button" class="tab${String(d.id) === cur ? ' active' : ''}" onclick="dtSetTab('${d.id}')">${esc(d.name)}</button>`).join('');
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
  const td = 'padding:6px 8px;border-bottom:1px solid var(--border);font-size:12.5px;vertical-align:top;overflow-wrap:anywhere;word-break:break-word;';
  const th = 'padding:6px 8px;border-bottom:2px solid var(--border);font-size:11.5px;text-align:left;overflow-wrap:anywhere;background:#f8fafc;position:sticky;top:0;';
  const table = rows.length ? `<div style="overflow-y:auto;overflow-x:auto;max-height:65vh;border:1px solid var(--border);border-radius:10px;background:#fff;"><table style="width:100%;min-width:760px;table-layout:fixed;border-collapse:collapse;">
    <colgroup><col style="width:7.5%"><col style="width:14%"><col style="width:19%"><col style="width:11.5%"><col style="width:5.5%"><col style="width:7.5%"><col style="width:7.5%"><col style="width:6%"><col style="width:4.5%"><col style="width:5.5%"><col></colgroup>
    <thead><tr>${['Assigned', 'Job', 'Description', 'Company', 'By', 'Target', 'Completed', 'Days taken', 'Late', 'Status', 'Remarks'].map(x => `<th style="${th}">${x}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(t => {
      const s = dtState(t, end);
      return `<tr onclick="dtOpenTask(${t.id})" style="cursor:pointer;${s.red ? 'background:#fef2f2;' : ''}">
        <td style="${td}white-space:nowrap;">${dtAssignedCell(t)}</td>
        <td style="${td}">${dtJobCell(t)}</td>
        <td style="${td}white-space:pre-wrap;">${esc(t.description)}</td>
        <td style="${td}">${esc(t.company)}</td>
        <td style="${td}">${(DT_BY.find(b => b[0] === t.assigned_by) || [, ''])[1]}</td>
        <td style="${td}white-space:nowrap;">${fmtDMY(t.target_date)}</td>
        <td style="${td}white-space:nowrap;">${s.done ? fmtDMY(t.completed_date) : ''}</td>
        <td style="${td}text-align:center;">${s.done ? s.taken : `<span style="color:#92400e;">${s.carried} (open)</span>`}</td>
        <td style="${td}text-align:center;${s.late && !s.waiting ? 'color:#b91c1c;font-weight:800;' : ''}">${s.late ? s.late + (s.waiting ? ' (client)' : '') : ''}</td>
        <td style="${td}">${s.done ? '<span style="background:#dcfce7;color:#15803d;border-radius:999px;padding:2px 8px;font-size:11.5px;font-weight:700;">Done</span>' : '<span style="background:#f1f5f9;color:#475569;border-radius:999px;padding:2px 8px;font-size:11.5px;font-weight:700;">Open</span>'}</td>
        <td style="${td}">${esc(t.remarks)}</td></tr>`;
    }).join('')}</tbody></table></div>` : `<div class="empty" style="padding:30px;">No tasks in this period.</div>`;
  const sel = (k, opts) => `<select class="filter" onchange="dtSetHist('${k}', this.value)">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(h[k]) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="tabs" style="margin:0 0 10px;">${tabs}</div>
    <div class="toolbar" style="flex-wrap:wrap;gap:8px;margin-bottom:10px;">
      <span style="display:inline-flex;gap:6px;align-items:center;"><input type="date" class="filter" value="${esc(h.from)}" onchange="dtSetHist('from', this.value)" style="padding:6px;"><span style="color:var(--text2);font-size:12px;">to</span><input type="date" class="filter" value="${esc(h.to)}" onchange="dtSetHist('to', this.value)" style="padding:6px;"></span>
      ${sel('status', [['', 'All tasks'], ['done', 'Done'], ['open', 'Not done'], ['late', 'Late']])}
      <div class="search-wrap"><input type="text" id="dt-h-q" placeholder="Search job, description, company, remarks…" value="${esc(h.q)}" oninput="clearTimeout(window._dtQ); const v=this.value; window._dtQ=setTimeout(()=>dtSetHist('q', v), 300);"><span class="search-icon">&#128269;</span></div>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Every task that was on ${esc(ds[0] ? ds[0].name : '')}'s list between ${fmtDMY(h.from)} and ${fmtDMY(h.to)}. Late = days past the target date (to the day it was done, or to today if still open).</div>
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px;">${sum}</div>
    ${table}`;
}

// ── Print in the paper form's layout (PRD/DS/001, A4 landscape, 15 rows a page) ──
function dtOpenPrint() {
  const ds = dtVisible();
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2>&#128424; Print the task form</h2>
    <div class="form-group"><label class="form-label">Date</label><input type="date" id="dt-p-date" value="${esc(dtToday())}"></div>
    <div class="form-group"><label class="form-label">Designer</label><select id="dt-p-designer"><option value="">Both designers (one page each)</option>${ds.map(d => `<option value="${d.id}"${String(d.id) === dtCurrentDesigner() ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>
    <div style="font-size:12px;color:var(--text2);">Prints every task on the designer's list that day: the ones still open (carried over, with how many days late in Remarks) and the ones finished that day, ticked Done.</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="dtPrintDay()">Print</button></div>
  </div>`);
}
async function dtPrintDay() {
  const day = (document.getElementById('dt-p-date') || {}).value || dtToday();
  const who = (document.getElementById('dt-p-designer') || {}).value || '';
  showSaving(true);
  let tasks;
  try { tasks = (await dtApi('GET', '/api/design-tasks?' + new URLSearchParams({ from: day, to: day }).toString())).tasks || []; }
  catch (e) { showSaving(false); notify('Error: ' + e.message); return; }
  showSaving(false);
  closeModal();
  const ds = who ? dtVisible().filter(d => String(d.id) === who) : dtVisible();
  const pages = ds.map(d => ({
    designer: d.name, dateText: fmtDMY(day), day,
    rows: tasks.filter(t => Number(t.designer_id) === Number(d.id)).sort((a, b) => (dtState(a, day).done - dtState(b, day).done) || dtByOrder(a, b)),
  }));
  dtPrintPages(pages);
}
function dtPrintHistory() {
  const h = dt.hist;
  if (!h.rows) { notify('Loading - try again in a moment'); return; }
  const rows = dtHistFiltered().sort((a, b) => a.assigned_date.localeCompare(b.assigned_date) || a.id - b.id);
  const end = h.to > dtToday() ? dtToday() : h.to;
  const ds = dtVisible().filter(d => String(d.id) === dtCurrentDesigner());
  const pages = ds.map(d => ({
    designer: d.name, dateText: h.from === h.to ? fmtDMY(h.from) : `${fmtDMY(h.from)} – ${fmtDMY(h.to)}`, day: end, history: true,
    rows: rows.filter(t => Number(t.designer_id) === Number(d.id)),
  })).filter(p => p.rows.length || ds.length === 1);
  if (!pages.length) { notify('No tasks to print'); return; }
  dtPrintPages(pages);
}
function dtFormPageHtml(p, rows, pageNo, pageCount) {
  // Priority = the task's place in the PM's order among the open tasks (1 = do first).
  const rank = new Map(p.history ? [] : p.rows.filter(t => !dtState(t, p.day).done && t.sort_order != null).sort(dtByOrder).map((t, i) => [t.id, i + 1]));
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
      <td><b>${esc(dtJobNo(t))}</b>${t.job_name ? `<br>${esc(t.job_name)}` : ''}</td><td>${esc(t.description)}</td><td>${esc(t.company)}</td>
      <td class="by"><div>${box(t.assigned_by === 'client')} Client &nbsp; ${box(t.assigned_by === 'pm')} PM</div><div>${box(t.assigned_by === 'director')} Director</div></td>
      <td class="c b red">${rank.get(t.id) || ''}</td>
      <td class="c">${fmtDMY(t.target_date)}</td><td class="c">${s.done ? fmtDMY(t.completed_date) : ''}</td>
      <td class="c">${box(s.done)}</td><td class="rm">${notes.join('; ')}</td></tr>`);
  }
  return `<section class="page">
    <div class="hdr"><div class="co">SUPREME ART PRIVATE LIMITED</div><div class="ttl">Design Task Assignment</div><div class="doc">Doc No: PRD/DS/001${pageCount > 1 ? ` &nbsp;·&nbsp; Page ${pageNo}/${pageCount}` : ''}</div></div>
    <div class="meta"><div><b>Assigned Date</b> <span class="line">${esc(p.dateText)}</span></div><div><b>Designer Name</b> <span class="line">${esc(p.designer)}</span></div><div><b>Production Manager</b> <span class="line"></span></div></div>
    <table><colgroup><col style="width:3%"><col style="width:15%"><col style="width:16%"><col style="width:10%"><col style="width:11%"><col style="width:7%"><col style="width:7%"><col style="width:8%"><col style="width:4.5%"><col></colgroup>
      <thead><tr><th>#</th><th>Job</th><th>Description</th><th>Company</th><th>Assigned By</th><th>Priority</th><th>Target Date</th><th>Completed Date</th><th>Done</th><th>Remarks</th></tr></thead>
      <tbody>${body.join('')}</tbody></table>
    <div class="foot"><div class="legend"><b class="red">Priority:</b> 1 = do first, then 2, 3…<br><b class="red">Assigned By:</b> tick who gave the job. <b class="red">Done:</b> tick &#9744; when completed.</div>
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
