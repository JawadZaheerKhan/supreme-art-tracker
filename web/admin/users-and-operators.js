// ── Users tab ────────────────────────────────────────────────
let usersList = [];
let auditList = [];
let usersLoadErrors = [], usersLoadFailed = false;   // a part of the Users tab that did not load (Retry)

// Recent Activity feed filters — type (matches the action-tag badge, e.g.
// "job" catches job.create/job.stage/…) and a date period, same today/
// week/month/custom pattern as the Stock Report. Defaults to a much higher
// cap than the old fixed limit=50 so "All time" actually shows the history
// instead of just the last few entries.
let auditFeedState = { type: '', period: 'all', from: '', to: '', limit: 500, entityId: '', q: '' };
// Granular action buckets - each option matches `action LIKE '<prefix>.%'`, so Design Tasks catches design_task.create,
// design_task.update, …; Store catches every store.consumables.txn.*, and so on (owner, 2026-12-21).
const AUDIT_TYPE_OPTS = [
  ['', 'All Types'],
  ['job', 'Jobs'],
  ['design_task', 'Design Tasks'],
  ['inventory', 'Inventory'],
  ['offcut_queue', 'Offcut / Returns queue'],
  ['store', 'Store (consumables, cartons)'],
  ['carton', 'Cartons'],
  ['line_clearance', 'Line Clearance'],
  ['station', 'Station'],
  ['production_plan', 'Production Planning'],
  ['po_entry', 'PO Register'],
  ['plate_stock', 'Plate Stock'],
  ['plate_size', 'Plate Sizes'],
  ['plates', 'Plates'],
  ['die', 'Dies'],
  ['product', 'Products'],
  ['product_rate', 'Product Rates'],
  ['product_alias', 'Product Aliases'],
  ['company_settings', 'Company Settings'],
  ['cost_setting', 'Cost Settings'],
  ['party_receipt', 'Party Receipts'],
  ['party_opening', 'Party Opening'],
  ['chart_account', 'Chart of Accounts'],
  ['waste_board_sales', 'Waste Board Sales'],
  ['role_permission', 'Role Permissions'],
  ['report_warning', 'Report Warnings'],
  ['production', 'Daily Production'],
  ['settings', 'Settings'],
  ['user', 'Users'],
  ['operator', 'Operators'],
  ['group', 'Groups'],
  ['import', 'Imports'],
  ['transfer_note', 'Transfer Notes'],
  ['trash', 'Trash'],
];
function auditFeedDateRange() {
  const now = new Date();
  const iso = localDateISO;
  const period = auditFeedState.period;
  if (period === 'today') { const t = iso(now); return { from: t, to: t }; }
  if (period === 'week') {
    const day = now.getDay() === 0 ? 6 : now.getDay() - 1;
    const monday = new Date(now); monday.setDate(now.getDate() - day);
    return { from: iso(monday), to: iso(now) };
  }
  if (period === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: iso(first), to: iso(now) };
  }
  if (period === 'custom') return { from: auditFeedState.from, to: auditFeedState.to };
  return { from: '', to: '' }; // 'all'
}
function auditFeedQueryParams() {
  const { from, to } = auditFeedDateRange();
  const qs = new URLSearchParams();
  qs.set('limit', String(auditFeedState.limit));
  if (auditFeedState.type) qs.set('type', auditFeedState.type);
  // A job number narrows the feed to that ONE job's whole history, including
  // jobs that no longer exist - the point of an audit log. Dates are ignored
  // for it on purpose: you are asking what became of E-666, not what happened
  // this week.
  if (auditFeedState.entityId) qs.set('entity_id', auditFeedState.entityId);
  if (from) qs.set('from', from);
  if (to)   qs.set('to', to);
  return qs.toString();
}
function auditFeedFilterBarHtml() {
  const typeOpts = AUDIT_TYPE_OPTS.map(([v, lbl]) => `<option value="${v}" ${auditFeedState.type === v ? 'selected' : ''}>${esc(lbl)}</option>`).join('');
  return `
  <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:10px;">
    <div>
      <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Job No.</div>
      <input class="filter" id="audit-entity" style="width:120px;" value="${esc(auditFeedState.entityId || '')}" placeholder="e.g. 666"
             oninput="setAuditFeedEntity(this.value)" title="Show everything ever recorded for one job number, including jobs that have since been deleted">
    </div>
    <div>
      <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Type</div>
      <select class="filter" id="audit-type" onchange="setAuditFeedType(this.value)">${typeOpts}</select>
    </div>
    <div>
      <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Period</div>
      <select class="filter" id="audit-period" onchange="setAuditFeedPeriod(this.value)">
        <option value="all" ${auditFeedState.period === 'all' ? 'selected' : ''}>All time</option>
        <option value="today" ${auditFeedState.period === 'today' ? 'selected' : ''}>Today</option>
        <option value="week" ${auditFeedState.period === 'week' ? 'selected' : ''}>This Week</option>
        <option value="month" ${auditFeedState.period === 'month' ? 'selected' : ''}>This Month</option>
        <option value="custom" ${auditFeedState.period === 'custom' ? 'selected' : ''}>Custom range…</option>
      </select>
    </div>
    <div id="audit-custom" style="display:${auditFeedState.period === 'custom' ? 'flex' : 'none'};align-items:flex-end;gap:8px;">
      <div>
        <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">From</div>
        <input class="filter" type="date" id="audit-from" value="${esc(auditFeedState.from)}" onchange="setAuditFeedCustom()">
      </div>
      <div>
        <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">To</div>
        <input class="filter" type="date" id="audit-to" value="${esc(auditFeedState.to)}" onchange="setAuditFeedCustom()">
      </div>
    </div>
    <div style="flex:1;min-width:200px;">
      <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Search</div>
      <input class="filter" id="audit-q" style="width:100%;" value="${esc(auditFeedState.q || '')}" placeholder="who did it, or any word from the line…"
             oninput="setAuditFeedQuery(this.value)" title="Searches the loaded entries - try a name, a job no., or part of what was done">
    </div>
  </div>`;
}
// Re-fetches just the activity feed (not the whole Users tab) so tweaking a
// filter doesn't also reload Authorized Users / Floor Operators.
async function refreshAuditFeed() {
  const list = document.getElementById('audit-list');
  if (!list) return;
  list.innerHTML = 'Loading…';
  try {
    auditList = await api('GET', `/api/audit?${auditFeedQueryParams()}`);
    list.innerHTML = renderAuditFeed(auditFiltered(auditList));
  } catch (e) {
    list.innerHTML = 'Error: ' + e.message;
  }
}
// Search box filter (owner, 2026-12-21): every word must appear in the row's action, summary or the user.
function auditFiltered(rows) {
  const q = String(auditFeedState.q || '').trim().toLowerCase();
  if (!q || !Array.isArray(rows)) return rows || [];
  const words = q.split(/\s+/).filter(Boolean);
  return rows.filter(a => {
    const hay = [a.action, a.summary, a.actor_name, a.user_email, a.entity_type, a.entity_id].filter(Boolean).join(' ').toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
let _auditEntityTimer = null;
function setAuditFeedEntity(v) {
  // "E-666", "e666" and "666" all mean job 666, same as the Jobs search.
  auditFeedState.entityId = String(v || '').trim().toLowerCase().replace(/^e[-\s]?/, '');
  clearTimeout(_auditEntityTimer);
  _auditEntityTimer = setTimeout(refreshAuditFeed, 250);
}
function setAuditFeedType(v) { auditFeedState.type = v; refreshAuditFeed(); }
let _auditQTimer = null;
function setAuditFeedQuery(v) {
  auditFeedState.q = v;
  clearTimeout(_auditQTimer);
  _auditQTimer = setTimeout(() => {
    const list = document.getElementById('audit-list');
    if (list) list.innerHTML = renderAuditFeed(auditFiltered(auditList));
  }, 100);
}
function setAuditFeedPeriod(v) {
  auditFeedState.period = v;
  const box = document.getElementById('audit-custom');
  if (box) box.style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') refreshAuditFeed();
}
function setAuditFeedCustom() {
  auditFeedState.from = document.getElementById('audit-from').value;
  auditFeedState.to   = document.getElementById('audit-to').value;
  if (auditFeedState.from && auditFeedState.to) refreshAuditFeed();
}

let operatorsList = [];
// Lightweight name+roles roster (no PIN, no persons) — loaded for EVERY
// signed-in station user (not just admin/PM/CEO, unlike operatorsList via
// ensureOperatorsLoaded), so entryVisible/entryVisibleForSubmit can always
// tell whether a saved Coatings entry belongs to the current machine's own
// section or a different one, instead of defaulting to "don't recognize
// it, so treat it as mine" — which is what let one machine's station save
// silently overwrite another machine's numbers on a shared job.
let machineRoster = [];
async function loadMachineRoster() {
  try { machineRoster = await api('GET', '/api/operators/roster'); }
  catch { machineRoster = []; }
}
// Shared by entryVisible/entryVisibleForSubmit — operatorsList (the full
// roster, admin/PM/CEO only) wins when it's loaded since it's always
// fresher; machineRoster (everyone) is the fallback so the role check
// still works for a plain operator login.
function findMachineForRoleCheck(name) {
  const list = (operatorsList && operatorsList.length) ? operatorsList : machineRoster;
  return list.find(o => o.name === name);
}
async function loadUsersAndAudit() {
  try {
    // PM only sees the Floor Operators section — skip the Authorized
    // Users + Recent Activity fetches entirely so the page is faster
    // and we don't paint data nobody will see.
    const wantsUsers = hasPerm('user_team_tab_access', 'view');
    const wantsAudit = hasPerm('user_activitylog_tab_access', 'view');
    const reqs = [];
    if (wantsUsers) reqs.push(api('GET', '/api/users'));
    if (wantsAudit) reqs.push(api('GET', `/api/audit?${auditFeedQueryParams()}`));
    // Operators roster: admin (write), PM (write). CEO was included here
    // too (meant to be read-only), but the server route (requireOperatorAdmin)
    // has only ever accepted admin/PM — CEO's request 403'd, which failed
    // this WHOLE Promise.all and silently broke the rest of the Users tab
    // (Authorized Users + Recent Activity) for any CEO account. Matching
    // the server's real behavior: CEO no longer requests this at all.
    const wantsOperators = hasPerm('user_btn_operators', 'view');
    if (wantsOperators) reqs.push(api('GET', '/api/operators'), api('GET', '/api/floor-people').catch(() => []));
    // Each part on its own (owner, 2026-11-18: one request failing showed "No users yet" for the whole tab) -
    // a part that fails keeps what it had and says so, with Retry.
    const results = await Promise.all(reqs.map(p => p.then(v => ({ ok: true, v }), e => ({ ok: false, e }))));
    let i = 0;
    const take = (cur, empty) => { const r = results[i++]; if (!r.ok) { usersLoadErrors.push(r.e && r.e.message || 'error'); return cur && cur.length ? cur : empty; } return r.v || empty; };
    usersLoadErrors = [];
    usersLoadFailed = false;
    if (wantsUsers) { const before = usersLoadErrors.length; usersList = take(usersList, []); usersLoadFailed = usersLoadErrors.length > before && !usersList.length; } else usersList = [];
    auditList = wantsAudit ? take(auditList, []) : [];
    operatorsList = wantsOperators ? take(operatorsList, []) : [];
    floorPeople = wantsOperators ? take(floorPeople, []) : [];
    if (usersLoadErrors.length) notify('Some of the Users tab did not load: ' + usersLoadErrors[0] + ' - press Retry or refresh');
    renderUsersTab();
    renderOperators();
    renderFloorPeople();
  } catch (e) {
    notify('Error loading users: ' + e.message);
  }
}

// ── Floor operators management (admin) ───────────────────────
// Search + a filter per kind of work, on both lists (owner, 2026-11-02).
const opsFilter = { q: '', role: '' };
// A QA Incharge has no roles to tick - it is its own filter, not "No role" (owner, 2026-12-23).
function opsRoleIds(machine) { return machine.kind === 'qa' ? ['qa'] : (machine.is_manager || machine.kind === 'qc') ? ['manager'] : rolesOfOperator(machine); }
function opsPersonMachines(person) {
  const n = String(person.name || '').trim().toLowerCase();
  return operatorsList.filter(o => o.active !== false && (Array.isArray(o.persons) ? o.persons : []).some(x => x && String(x.name || '').trim().toLowerCase() === n));
}
// Three kinds of Station entry (owner, 2026-12-23): a real machine; a station with entries but no machine (Sorting,
// Ready to Deliver, Dispatch, QC, QA); and a job with no entries (Breaking - named in Line Clearance -, Loader,
// Driver). Worked out from what the entry does: any machine role makes it a machine - Paper Cutting too (owner:
// "Cutting 1 and 2 are machines").
const OPS_STATION_ROLES = new Set(['break', 'storage', 'dispatch']);
// Two groups (owner, 2026-12-23): Machines, and No machine - the Sorting and Breaking tables, Dispatch, QC, QA.
// Driver / Loader is only a Job (nothing reads those entries), so Works on leaves them out.
const OPS_GROUPS = ['Machines', 'No machine', 'Job only'];
const OPS_GROUP_NOTE = { Machines: 'a machine - its operators make the entries', 'No machine': 'Sorting and Breaking tables, Dispatch, QC, QA',
  'Job only': 'Driver / Loader - the Job says it; remove these once everyone has the right Job' };
function opsGroupOf(o) {
  if (o.is_manager || o.kind === 'qa' || o.kind === 'qc') return 'No machine';
  const roles = rolesOfOperator(o);
  if (roles.length && roles.every(r => r === 'driver' || r === 'loader')) return 'Job only';
  if (roles.length && roles.every(r => OPS_STATION_ROLES.has(r) || (roleById(r) || {}).info)) return 'No machine';
  return 'Machines';
}
function opsMachineHay(o) {
  return [o.name, ...(Array.isArray(o.persons) ? o.persons : []).flatMap(x => [x && x.name, x && x.name_ur])].filter(Boolean).join(' ');
}
// Employees (owner, 2026-12-22): each person has a code (typed by the owner), a job, the stations they work on and -
// for one who uses the app - a login and a personal PIN (a login two people share asks for the PIN).
// CEO / Director too (owner, 2026-12-23): the same words as the logins' roles, so everyone is one employee.
// Sorting / Breaking / Dispatch Incharge too (owner, 2026-12-23): the Job says what they do, Works on says where.
const EMPLOYEE_JOBS = [['ceo', 'CEO'], ['director', 'Director'], ['operator', 'Operator'], ['sorting', 'Sorting'], ['breaking', 'Breaking'],
  ['dispatch_incharge', 'Dispatch Incharge'], ['designer', 'Designer'], ['finance', 'Finance'], ['admin', 'Admin'], ['hr', 'HR'],
  ['production_manager', 'Production Manager'], ['procurement', 'Procurement'], ['qc', 'QC'], ['qa', 'QA'], ['store_keeper', 'Store Keeper'], ['cook', 'Cook'],
  ['gate_keeper', 'Gate Keeper'], ['loader', 'Loader'], ['driver', 'Driver'], ['other', 'Other']];
const employeeJobLabel = j => (EMPLOYEE_JOBS.find(x => x[0] === j) || [, 'Operator'])[1];
function opsPersonHay(person) {
  return [person.name, person.name_ur, person.code, employeeJobLabel(person.job_role), person.login_email, person.login_name, ...opsPersonMachines(person).map(o => o.name)].filter(Boolean).join(' ');
}
function opsRowRoles(row) {
  return opsSubTab === 'people' ? opsPersonMachines(row).flatMap(opsRoleIds) : opsRoleIds(row);
}
// The Employees chips: one per job, then App login / No app login.
function opsPersonMatchesChip(p, id) {
  if (id.startsWith('job:')) return (p.job_role || 'operator') === id.slice(4);
  if (id === 'login:yes') return !!p.login_user_id;
  if (id === 'login:no') return !p.login_user_id;
  if (id === 'none') return !opsPersonMachines(p).length;
  return true;
}
function opsVisibleRows() {
  const rows = opsSubTab === 'people' ? floorPeople : operatorsList;
  const q = opsFilter.q.trim();
  return rows.filter(r => {
    if (q && !searchMatch(opsSubTab === 'people' ? opsPersonHay(r) : opsMachineHay(r), q)) return false;
    if (opsSubTab === 'people') return !opsFilter.role || opsPersonMatchesChip(r, opsFilter.role);
    if (opsFilter.role === 'none') return !opsRowRoles(r).length;
    return !opsFilter.role || opsRowRoles(r).includes(opsFilter.role);
  });
}
function renderOpsFilterChips() {
  const el = document.getElementById('ops-filter-chips');
  if (!el) return;
  if (!hasPerm('user_btn_operators', 'view') && !_opsMgrActive) { el.innerHTML = ''; return; }   // no "All (0)" - the list says why
  const rows = opsSubTab === 'people' ? floorPeople : operatorsList;
  const q = opsFilter.q.trim();
  const found = rows.filter(r => !q || searchMatch(opsSubTab === 'people' ? opsPersonHay(r) : opsMachineHay(r), q));
  const chip = (id, label, n) => `<button class="tab${opsFilter.role === id ? ' active' : ''}" onclick="setOpsRole('${id}')">${esc(label)} (${n})</button>`;
  if (opsSubTab === 'people') {
    const n = id => found.filter(p => opsPersonMatchesChip(p, id)).length;
    el.innerHTML = chip('', 'All', found.length)
      + EMPLOYEE_JOBS.filter(([id]) => n('job:' + id) || opsFilter.role === 'job:' + id).map(([id, label]) => chip('job:' + id, label, n('job:' + id))).join('')
      + (_opsMgrActive ? '' : chip('login:yes', 'App login', n('login:yes')) + chip('login:no', 'No app login', n('login:no')));
    return;
  }
  const count = id => found.filter(r => opsRowRoles(r).includes(id)).length;
  const none = found.filter(r => !opsRowRoles(r).length).length;
  el.innerHTML = chip('', 'All', found.length)
    + ROLES.map(r => chip(r.id, r.label, count(r.id))).join('')
    + chip('manager', 'QC', count('manager'))
    + (count('qa') ? chip('qa', 'QA Incharge', count('qa')) : '')
    + (none ? chip('none', 'No role', none) : '');
}
function renderOpsLists() { renderOpsFilterChips(); if (opsSubTab === 'people') renderFloorPeople(); else renderOperators(); }
function setOpsSearch(v) { opsFilter.q = String(v || ''); renderOpsLists(); }
function setOpsRole(id) { opsFilter.role = id; renderOpsLists(); }
function opsNoMatchHtml() { return '<div class="empty">Nobody matches this search or filter.</div>'; }
function opsNoAccessHtml() {
  return '<div class="empty">' + (_stationSavedPerms ? 'A Station PIN is signed in on this screen with its own access - sign it out at the Station, then come back.'
    : 'Your access does not include Employees (Access Register: Operators).') + '</div>';
}
function renderOperators() {
  renderOpsFilterChips();
  const el = document.getElementById('operators-list');
  if (!el) return;
  // Visible to admin and production_manager only — the server route this
  // list comes from (requireOperatorAdmin) has never accepted CEO, so
  // showing an empty "No operators yet" state to CEO would be misleading
  // (see loadUsersAndAudit()'s wantsOperators, which no longer fetches
  // this for CEO at all).
  if (!hasPerm('user_btn_operators', 'view') && !_opsMgrActive) { el.innerHTML = opsNoAccessHtml(); return; }
  if (!operatorsList.length) {
    el.innerHTML = '<div class="empty">No operators yet. Add one so floor staff can log in at the Station terminal.</div>';
    return;
  }
  const shownOps = opsSubTab === 'machines' ? opsVisibleRows() : operatorsList;
  if (!shownOps.length) { el.innerHTML = opsNoMatchHtml(); return; }
  // In three groups (owner, 2026-12-23): Machines, Stations, No entries - each under its own heading.
  el.innerHTML = OPS_GROUPS.map(g => [g, shownOps.filter(o => opsGroupOf(o) === g)]).filter(([, list]) => list.length).map(([g, list]) =>
    `<div style="font-size:12px;font-weight:800;color:var(--text2);text-transform:uppercase;letter-spacing:.05em;margin:14px 2px 6px;">${g} (${list.length}) <span style="font-weight:400;text-transform:none;letter-spacing:0;color:var(--text3);">— ${OPS_GROUP_NOTE[g]}</span></div>`
    + list.map(opsMachineCardHtml).join('')).join('');
}
function opsMachineCardHtml(o) {
  {   // (the card as it was drawn inline before)
    const persons = Array.isArray(o.persons) ? o.persons : [];
    const peopleStr = persons.length
      ? persons.map(p => esc(withPersonCode(p.name || ''))).join(', ')
      : '<span style="color:var(--text3);">No operators yet</span>';
    return `
    <div class="inv-card${o.active===false?' is-done':''}">
      <div class="inv-main">
        <div class="inv-name">${esc(o.name || '(unnamed machine)')}${o.kind==='qa'?' <span class="inv-badge" style="background:#ecfeff;color:#155e75;">QA Incharge</span>':(o.kind==='qc'||o.is_manager)?' <span class="inv-badge" style="background:#f5f3ff;color:#5b21b6;">QC</span>':''}${o.active===false?' <span class="inv-badge" style="background:var(--bg2);color:var(--text2);">inactive</span>':''}</div>
        <div class="inv-sub">${o.machine_code ? `<b>${esc(o.machine_code)}</b> · ` : ''}${o.is_manager ? 'All stages' : (esc(operatorStageNames(o)) || (o.kind === 'qa' ? 'Line Clearance' : ''))} · ${_opsMgrActive ? '' : (o.pin ? 'PIN ' + esc(o.pin) : 'No PIN (info only)') + ' · '}${persons.length} operator${persons.length === 1 ? '' : 's'}: ${peopleStr}</div>
      </div>
      <div class="inv-actions">
        ${_opsMgrActive
          ? (o.is_manager ? '' : `<button class="btn btn-sm" onclick="mgrOpsEditMachine(${o.id})">Edit</button>`)
          : `<button class="btn btn-sm ceo-hide" onclick="openOperatorModal(${o.id})">Edit</button>
        <button class="btn btn-sm btn-danger ceo-hide" onclick="removeOperator(${o.id})">Remove</button>`}
      </div>
    </div>`;
  }
}

// ── Floor operators: the people (owner, 2026-10-24) ──────────
// Machines (PINs) and Operators (the people) are two views of the
// Operators sub-tab; a machine picks its people from this list.
let floorPeople = [];
let opsSubTab = 'people';
function setOpsSubTab(t) {
  opsSubTab = t === 'people' ? 'people' : 'machines';
  const m = document.getElementById('operators-list'), pp = document.getElementById('floor-people-list'), b = document.getElementById('ops-add-btn');
  if (m) m.style.display = opsSubTab === 'machines' ? '' : 'none';
  if (pp) pp.style.display = opsSubTab === 'people' ? '' : 'none';
  if (b) b.textContent = opsSubTab === 'people' ? '+ Add Employee' : '+ Add Machine';
  document.querySelectorAll('#ops-subtabs .tab').forEach(x => x.classList.toggle('active', x.dataset.opsTab === opsSubTab));
  opsFilter.role = '';   // the two lists have different counts; the search stays
  if (typeof opsSyncAddBtn === 'function') opsSyncAddBtn();
  renderOpsLists();
}
function opsAddClick() { if (opsSubTab === 'people') openFloorPersonModal(); else openOperatorModal(); }
// The machines a person is on.
function machinesOfPerson(name) {
  const n = String(name || '').trim().toLowerCase();
  return operatorsList.filter(o => o.active !== false && (Array.isArray(o.persons) ? o.persons : []).some(p => p && String(p.name || '').trim().toLowerCase() === n)).map(o => o.name);
}
function renderFloorPeople() {
  if (opsSubTab === 'people') renderOpsFilterChips();
  const el = document.getElementById('floor-people-list');
  if (!el) return;
  // Never a blank list (owner, 2026-12-28): say why.
  if (!hasPerm('user_btn_operators', 'view') && !_opsMgrActive) { el.innerHTML = opsNoAccessHtml(); return; }
  if (!floorPeople.length) { el.innerHTML = '<div class="empty">No employees yet. Add one with + Add Employee.</div>'; return; }
  // A code just added or changed here shows beside the name everywhere at once.
  personCodesByName = new Map(floorPeople.filter(x => x && x.name && x.code).map(x => [String(x.name).trim().toLowerCase(), String(x.code).trim()]));
  const shownPeople = opsVisibleRows();
  if (!shownPeople.length) { el.innerHTML = opsNoMatchHtml(); return; }
  const badge = (txt, bg, fg) => ` <span class="inv-badge" style="background:${bg};color:${fg};">${esc(txt)}</span>`;
  el.innerHTML = shownPeople.map(p => {
    const on = machinesOfPerson(p.name);
    const job = p.job_role || 'operator';
    const sharedN = p.login_user_id ? floorPeople.filter(x => x.login_user_id === p.login_user_id).length : 0;
    const loginTxt = _opsMgrActive ? '' : p.login_user_id
      ? ` · App login: <b>${esc(p.login_name || p.login_email || '')}</b>${p.login_name && p.login_email ? ` <span style="color:var(--text3);">${esc(p.login_email)}</span>` : ''}${sharedN > 1 ? ` · shared by ${sharedN} · ${p.has_pin ? 'PIN set' : '<b style="color:#b91c1c;">no PIN yet</b>'}` : ''}${Array.isArray(p.app_roles) && p.app_roles.length ? ` · Role: <b>${esc(p.app_roles.map(roleLabel).join(', '))}</b>` : ''}`
      : ' · <span style="color:var(--text3);">No app login</span>';
    return `
    <div class="inv-card">
      <div class="inv-main">
        <div class="inv-name">${esc(p.name)}${p.name_ur ? ` <span class="urdu" dir="rtl" lang="ur" style="font-weight:400;color:var(--text2);">${esc(p.name_ur)}</span>` : ''}${p.code ? badge(p.code, '#fef3c7', '#92400e') : ''}${badge(employeeJobLabel(job), '#eef2ff', '#3730a3')}</div>
        <div class="inv-sub">${on.length ? 'On: ' + esc(on.join(', ')) : `<span style="color:var(--text3);">${job === 'operator' ? 'Not on any machine' : 'No station'}</span>`}${loginTxt}</div>
      </div>
      <div class="inv-actions">
        ${_opsMgrActive
          ? `<button class="btn btn-sm" onclick="openFloorPersonModal(${p.id})">Edit</button>
        <button class="btn btn-sm btn-danger" onclick="removeFloorPerson(${p.id})">Remove</button>`
          : `<button class="btn btn-sm ceo-hide" onclick="openFloorPersonModal(${p.id})">Edit</button>
        <button class="btn btn-sm btn-danger ceo-hide" onclick="removeFloorPerson(${p.id})">Remove</button>`}
      </div>
    </div>`;
  }).join('');
}
// The logins an employee can be put on (Admin only), fetched once.
let employeeLogins = null;
const canSetEmployeeLogin = () => isSuperAdmin() || isAdmin();
// The roles a person on a shared login can have of their own (owner, 2026-12-30) - the server's list, less Client.
const FP_APP_ROLES = ['super_admin', 'admin', 'production_manager', 'store_manager', 'finance', 'ceo', 'procurement', 'design', 'gate_admin'];
async function openFloorPersonModal(id) {
  const p = id ? floorPeople.find(x => x.id === id) : null;
  const full = !_opsMgrActive;   // the QC's Manager PIN screen only adds / renames
  const withLogin = full && canSetEmployeeLogin();
  if (withLogin && !employeeLogins) employeeLogins = await api('GET', '/api/floor-people/logins').catch(() => []);
  const job = (p && p.job_role) || 'operator';
  // Every Station entry, grouped: Machines, No machine. Driver / Loader entries are left out - the Job says it.
  const onIds = new Set(p ? opsPersonMachines(p).map(o => o.id) : []);
  const stations = operatorsList.filter(o => o.active !== false);
  const groups = OPS_GROUPS.filter(g => g !== 'Job only').map(g => [g, stations.filter(o => opsGroupOf(o) === g)]).filter(([, list]) => list.length);
  const stationsHtml = groups.map(([g, list]) => `<div style="font-size:11px;font-weight:700;color:var(--text2);text-transform:uppercase;letter-spacing:.04em;margin:8px 0 4px;">${g} <span style="font-weight:400;text-transform:none;letter-spacing:0;color:var(--text3);">— ${OPS_GROUP_NOTE[g]}</span></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:4px 10px;">${list.map(o => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
      <input type="checkbox" class="fp-station" value="${o.id}" ${onIds.has(o.id) ? 'checked' : ''} style="width:15px;height:15px;"> ${esc(o.name)}${o.machine_code ? ` <span style="color:var(--text3);font-size:11px;">${esc(o.machine_code)}</span>` : ''}</label>`).join('')}</div>`).join('');
  const loginOpts = ['<option value="">— No app login (unregistered) —</option>'].concat((employeeLogins || []).map(u => {
    const n = floorPeople.filter(x => x.login_user_id === u.id && (!p || x.id !== p.id)).length;
    return `<option value="${u.id}" ${p && p.login_user_id === u.id ? 'selected' : ''}>${esc(u.name ? u.name + ' — ' + u.email : u.email)}${n ? ` (${n} other${n === 1 ? '' : 's'} on it)` : ''}</option>`;
  })).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <h2>${p ? 'Edit' : 'Add'} ${full ? 'Employee' : 'Operator'}</h2>
    <div class="form-group op-person-row">
      <label class="form-label">Name</label>
      <input type="text" class="op-person-name" id="fp-name" placeholder="Name (Roman, e.g. Bilal)" value="${esc((p && p.name) || '')}">
      <label class="form-label" style="margin-top:10px;">Urdu name <span style="font-weight:400;color:var(--text2);">(optional)</span></label>
      <div style="display:flex;gap:8px;">
        <input type="text" class="op-person-name-ur urdu" id="fp-name-ur" dir="rtl" lang="ur" placeholder="نام (اردو، اختیاری)" value="${esc((p && p.name_ur) || '')}" style="flex:1;">
        <button type="button" class="btn btn-sm" title="Suggest Urdu spelling from the Roman name" onclick="suggestUrduFromRow(this)">Urdu</button>
      </div>
      ${p && machinesOfPerson(p.name).length ? `<div style="font-size:12px;color:var(--text2);margin-top:8px;">A new name shows on ${esc(machinesOfPerson(p.name).join(', '))} too.</div>` : ''}
    </div>
    ${full ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
      <div class="form-group"><label class="form-label">Employee code</label>
        <input type="text" id="fp-code" placeholder="e.g. SAPL/..." value="${esc((p && p.code) || '')}" autocomplete="off"></div>
      <div class="form-group"><label class="form-label">Job <span style="font-weight:400;color:var(--text2);" title="One list: a Designer here is on the Design Tasks designers list, and one added there is here">(Designer = on Design Tasks too)</span></label>
        <select id="fp-job">${EMPLOYEE_JOBS.map(([v, l]) => `<option value="${v}" ${v === job ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>
    <div class="form-group">
      <label class="form-label">Works on <span style="font-weight:400;color:var(--text2);">— the machines / stations this person is on (QC and QA pick their station here)</span></label>
      <div style="max-height:240px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:4px 10px 10px;">${stationsHtml || '<div style="color:var(--text3);font-size:13px;padding:6px 0;">No machines yet - add them under Machines.</div>'}</div>
    </div>` : ''}
    ${withLogin ? `<div class="form-group" style="border-top:1px solid var(--border);padding-top:12px;">
      <label class="form-label">App login <span style="font-weight:400;color:var(--text2);">— the email this person signs in with; two people can share one</span></label>
      <select id="fp-login">${loginOpts}</select>
      <label class="form-label" style="margin-top:10px;">Personal PIN <span style="font-weight:400;color:var(--text2);">— 4 digits; asked after sign-in when the login is shared - each person on a login has their own</span></label>
      ${p && p.has_pin && isSuperAdmin() ? `<div style="margin-bottom:6px;font-size:13px;">Current PIN: ${p.pin ? `<b id="fp-pin-now" data-pin="${esc(p.pin)}" style="font-size:16px;letter-spacing:.2em;">••••</b> <button type="button" class="btn btn-sm" onclick="const b = document.getElementById('fp-pin-now'); const on = b.textContent === '••••'; b.textContent = on ? b.dataset.pin : '••••'; this.textContent = on ? 'Hide' : 'Show';">Show</button>` : '<span style="color:var(--text2);">set before PINs could be shown - it shows once this person enters it, or type a new one</span>'}</div>` : ''}
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <input type="password" id="fp-pin" inputmode="numeric" maxlength="4" autocomplete="new-password" placeholder="${p && p.has_pin ? 'PIN set - type a new one to change' : '4 digits'}" style="max-width:230px;">
        ${p && p.has_pin ? '<label style="display:flex;align-items:center;gap:5px;font-size:13px;cursor:pointer;"><input type="checkbox" id="fp-clear-pin"> Clear the PIN</label>' : ''}
      </div>
      <label class="form-label" style="margin-top:10px;">App role <span style="font-weight:400;color:var(--text2);">— on a shared login, what this person may do once they enter their PIN (e.g. one Procurement, one Store Manager). None ticked = the login's own roles</span></label>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:4px 10px;">${FP_APP_ROLES.filter(r => r !== 'super_admin' || isSuperAdmin()).map(r => `<label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;">
        <input type="checkbox" class="fp-role" value="${r}" ${p && Array.isArray(p.app_roles) && p.app_roles.includes(r) ? 'checked' : ''} style="width:15px;height:15px;"> ${esc(roleLabel(r))}</label>`).join('')}</div>
    </div>` : ''}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveFloorPerson(${p ? p.id : 'null'})">Save</button>
    </div>
  </div>`);
  setTimeout(() => document.getElementById('fp-name')?.focus(), 30);
}
async function saveFloorPerson(id) {
  const name = (document.getElementById('fp-name')?.value || '').trim();
  const name_ur = (document.getElementById('fp-name-ur')?.value || '').trim();
  if (!name) { notify('Name is required'); return; }
  const body = { name, name_ur };
  if (document.getElementById('fp-job')) {
    body.code = (document.getElementById('fp-code')?.value || '').trim();
    body.job_role = document.getElementById('fp-job').value;
    // A Driver / Loader entry is not shown in Works on (owner, 2026-12-23) - the person stays on it as they are, so a
    // save never tries to take them off one (the only one on 'loader' could not be saved).
    const p0 = id ? floorPeople.find(x => x.id === id) : null;
    const hiddenOn = p0 ? opsPersonMachines(p0).filter(o => opsGroupOf(o) === 'Job only').map(o => o.id) : [];
    body.machine_ids = [...new Set([...document.querySelectorAll('.fp-station:checked')].map(x => Number(x.value)).concat(hiddenOn))];
  }
  if (document.getElementById('fp-login')) {
    body.login_user_id = document.getElementById('fp-login').value ? Number(document.getElementById('fp-login').value) : null;
    const pin = (document.getElementById('fp-pin')?.value || '').trim();
    if (pin && !/^\d{4}$/.test(pin)) { notify('The PIN must be 4 digits'); return; }
    if (pin) body.pin = pin;
    if (document.getElementById('fp-clear-pin')?.checked) body.clear_pin = true;
    body.app_roles = [...document.querySelectorAll('.fp-role:checked')].map(x => x.value);
    // A Super Admin role a plain Admin cannot see stays as it is.
    const p1 = id ? floorPeople.find(x => x.id === id) : null;
    if (!isSuperAdmin() && p1 && Array.isArray(p1.app_roles) && p1.app_roles.includes('super_admin')) body.app_roles.push('super_admin');
  }
  showSaving(true);
  try {
    if (id) await api('PUT', `/api/floor-people/${id}`, body);
    else await api('POST', '/api/floor-people', body);
    if (_opsMgrActive) { await mgrOpsLoad(); closeModal(); notify('Operator saved'); showSaving(false); return; }
    const [people, ops] = await Promise.all([api('GET', '/api/floor-people'), api('GET', '/api/operators')]);
    floorPeople = people; operatorsList = ops;
    renderOpsLists();
    closeModal(); notify('Employee saved');
  } catch (e) {
    notify('Error: ' + e.message);
    // A part may have saved (e.g. the stations refused after the rest) - show what the server has now.
    if (id && !_opsMgrActive) Promise.all([api('GET', '/api/floor-people'), api('GET', '/api/operators')]).then(([pp, oo]) => { floorPeople = pp; operatorsList = oo; renderOpsLists(); }).catch(() => {});
  }
  showSaving(false);
}
async function removeFloorPerson(id) {
  const p = floorPeople.find(x => x.id === id);
  if (!p) return;
  const on = machinesOfPerson(p.name);
  if (on.length) { notify(`${p.name} is on ${on.join(', ')} - take him off the machine first`); return; }
  const ok = await confirmDialog({ title: `Remove ${p.name}?`, message: 'He comes off the operators list.', danger: true, confirmText: 'Remove' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/floor-people/${id}`);
    floorPeople = floorPeople.filter(x => x.id !== id);
    renderFloorPeople(); notify('Operator removed');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// A machine's operator row: pick from the list (a name already on the
// machine but not on the list still shows, so nothing is lost).
function personPickRowHtml(p) {
  const cur = String((p && p.name) || '').trim(), lc = cur.toLowerCase();
  const known = floorPeople.some(x => x.name.toLowerCase() === lc);
  const opts = ['<option value="">— Pick an operator —</option>']
    .concat(cur && !known ? [`<option value="${esc(cur)}" data-ur="${esc((p && p.name_ur) || '')}" selected>${esc(cur)}</option>`] : [])
    .concat(floorPeople.map(x => `<option value="${esc(x.name)}" data-ur="${esc(x.name_ur || '')}"${x.name.toLowerCase() === lc ? ' selected' : ''}>${esc(x.name)}${x.name_ur ? ' · ' + esc(x.name_ur) : ''}</option>`));
  return `
    <div class="op-person-row" style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;">
      <select class="op-person-pick">${opts.join('')}</select>
      <button type="button" class="btn btn-sm btn-danger" onclick="this.closest('.op-person-row').remove()">&times;</button>
    </div>`;
}

// Pretty-print an operator's assigned roles for the list view.
function operatorStageNames(o) {
  const ids = rolesOfOperator(o);
  return ids.map(id => (roleById(id) || {}).label || id).join(', ');
}

function openOperatorModal(id) {
  const o = id ? operatorsList.find(x => x.id === id) : null;
  const assigned = o ? rolesOfOperator(o) : [];
  const kind = (o && o.kind) || (o && o.is_manager ? 'qc' : '');   // a Manager PIN is QC now
  const isManager = kind === 'qc';
  const k = OP_KIND_TEXT[kind];
  // Driver / Loader is only a Job now (owner, 2026-12-23): not offered here; an old entry that has it still shows it,
  // with a note to set the Job in Employees and remove the entry.
  const jobOnly = r => r.id === 'driver' || r.id === 'loader';
  const oldJobOnly = ROLES.filter(r => jobOnly(r) && assigned.includes(r.id));
  const boxes = ROLES.filter(r => !jobOnly(r) || assigned.includes(r.id)).map(r => {
    const hint = r.finishes ? ` <span style="font-weight:400;color:var(--text2);font-size:12px;">(${r.finishes.join(', ')})</span>` : r.info ? ' <span style="font-weight:400;color:var(--text2);font-size:12px;">(info only)</span>' : '';
    return `
      <label class="op-stage-chk" style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;cursor:pointer;">
        <input type="checkbox" class="op-role-cb" value="${esc(r.id)}" ${assigned.includes(r.id) ? 'checked' : ''}>
        <span>${esc(r.label)}${hint}</span>
      </label>`;
  }).join('');
  const startingPersons = (o && Array.isArray(o.persons) && o.persons.length) ? o.persons : [{ name: '', name_ur: '' }];
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2 id="op-modal-title">${o ? 'Edit' : 'Add'} ${k.title}</h2>
    <div class="form-group">
      <label class="form-label">Type</label>
      <div class="op-kind-pick">
        ${Object.entries(OP_KIND_TEXT).map(([v, t]) => `<label class="op-kind-opt ${kind === v ? 'is-on' : ''}">
          <input type="radio" name="op-kind" value="${v}" ${kind === v ? 'checked' : ''} onchange="opKindChanged(this)">
          <span><b>${t.label}</b><span class="op-kind-hint">${t.hint}</span></span></label>`).join('')}
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label" id="op-name-label">${k.nameLabel}</label>
        <input type="text" id="op-name" value="${o?esc(o.name||''):''}" placeholder="e.g. SM-52, Heidelberg #2"></div>
      <div class="form-group"><label class="form-label">3-digit PIN <span style="font-weight:400;color:var(--text2);font-size:12px;">(not needed for Breaking only)</span></label>
        <input type="text" id="op-pin" inputmode="numeric" maxlength="3" value="${o?esc(o.pin):''}" placeholder="e.g. 123" style="max-width:160px;" oninput="opPinTyped()"></div>
    </div>
    <div class="form-group" id="op-code-group" style="${kind ? 'display:none;' : ''}">
      <label class="form-label">Machine ID <span style="font-weight:400;color:var(--text2);font-size:12px;">(SAPL/PR/ + the PIN - change it if needed)</span></label>
      <input type="text" id="op-code" maxlength="40" value="${esc((o && o.machine_code) || (o && o.pin && !kind ? 'SAPL/PR/' + o.pin : ''))}" placeholder="SAPL/PR/005" style="max-width:220px;"
        data-auto="${!(o && o.machine_code) || (o && o.machine_code === 'SAPL/PR/' + o.pin) ? '1' : ''}" oninput="this.dataset.auto = ''">
    </div>
    <div class="form-group" id="op-roles-group" style="${kind ? 'display:none;' : ''}">
      <label class="form-label">Roles <span style="font-weight:400;color:var(--text2);">(tick all this machine handles)</span></label>
      <div id="op-roles" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px;">${boxes}</div>
      ${oldJobOnly.length ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#fef3c7;border:1px solid #f59e0b;color:#92400e;font-size:13px;">${oldJobOnly.map(r => r.label).join(' / ')} is only a Job now: set <b>Job = ${oldJobOnly.map(r => r.label).join(' / ')}</b> on each person in <b>Employees</b>, then <b>Remove</b> this entry - it is not needed any more.</div>` : ''}
    </div>
    <div class="form-group">
      <label class="form-label" id="op-persons-label">${k.persons} <span style="font-weight:400;color:var(--text2);">(after PIN, they pick themselves from this list)</span></label>
      <div id="op-persons" style="display:flex;flex-direction:column;gap:6px;">
        ${startingPersons.map(p => personPickRowHtml(p)).join('')}
      </div>
      <button type="button" class="btn btn-sm" style="margin-top:8px;" onclick="addPersonRow()" id="op-add-person">+ Add ${k.person}</button>
      <div style="font-size:12px;color:var(--text2);margin-top:6px;">Not in the list? Add them under <b>Employees</b> first.</div>
    </div>
    ${o ? `<div class="form-group"><label class="form-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="op-active" ${o.active!==false?'checked':''}> Active</label></div>` : ''}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveOperator(${o?o.id:'null'})">Save</button>
    </div>
  </div>`);
}
// The three kinds of entry (owner, 2026-11-11). Only a Machine ticks roles: QC sees every stage
// (what the line manager's Manager PIN was), QA opens the Line Clearance screen.
const OP_KIND_TEXT = {
  '': { label: 'Machine', hint: 'Operators on a machine - tick the roles it handles', title: 'Machine', nameLabel: 'Machine Name', persons: 'Operators on this Machine', person: 'operator' },
  qc: { label: 'QC', hint: 'Sees every stage and can change the Machine field - no roles to tick', title: 'QC', nameLabel: 'QC Station Name', persons: 'QC people using this PIN', person: 'QC person' },
  qa: { label: 'QA Incharge', hint: 'Opens the Line Clearance screen - no roles to tick', title: 'QA Incharge', nameLabel: 'QA Station Name', persons: 'QA people using this PIN', person: 'QA person' },
};
// The Machine ID follows the PIN (SAPL/PR/ + PIN) until it is typed over.
function opPinTyped() {
  const code = document.getElementById('op-code'), pin = (document.getElementById('op-pin') || {}).value || '';
  if (code && code.dataset.auto) code.value = pin.trim() ? 'SAPL/PR/' + pin.trim() : '';
}
function opKindValue() { const r = document.querySelector('input[name="op-kind"]:checked'); return r ? r.value : ''; }
// Switching the type: roles only for a Machine; the labels follow.
function opKindChanged(el) {
  const kind = opKindValue();
  const k = OP_KIND_TEXT[kind];
  document.querySelectorAll('.op-kind-opt').forEach(l => l.classList.toggle('is-on', !!l.querySelector('input:checked')));
  const rolesGroup = document.getElementById('op-roles-group');
  if (rolesGroup) rolesGroup.style.display = kind ? 'none' : '';
  const codeGroup = document.getElementById('op-code-group');
  if (codeGroup) codeGroup.style.display = kind ? 'none' : '';
  const nameLabel = document.getElementById('op-name-label');
  if (nameLabel) nameLabel.textContent = k.nameLabel;
  const personsLabel = document.getElementById('op-persons-label');
  if (personsLabel) personsLabel.firstChild.textContent = k.persons + ' ';
  const addBtn = document.getElementById('op-add-person');
  if (addBtn) addBtn.textContent = '+ Add ' + k.person;
  const title = document.getElementById('op-modal-title');
  if (title) title.textContent = title.textContent.replace(/^(Edit|Add) .*/, (m, v) => v + ' ' + k.title);
}

function personRowHtml(p, i) {
  return `
    <div class="op-person-row" style="display:grid;grid-template-columns:1fr 1fr auto auto;gap:8px;align-items:center;">
      <input type="text" class="op-person-name" placeholder="Name (Roman, e.g. Bilal)" value="${esc((p && p.name) || '')}">
      <input type="text" class="op-person-name-ur urdu" dir="rtl" lang="ur" placeholder="نام (اردو، اختیاری)" value="${esc((p && p.name_ur) || '')}">
      <button type="button" class="btn btn-sm" title="Suggest Urdu spelling from the Roman name" onclick="suggestUrduFromRow(this)">Urdu</button>
      <button type="button" class="btn btn-sm btn-danger" onclick="this.closest('.op-person-row').remove()">&times;</button>
    </div>`;
}
function addPersonRow() {
  const wrap = document.getElementById('op-persons');
  if (!wrap) return;
  wrap.insertAdjacentHTML('beforeend', personPickRowHtml({ name: '', name_ur: '' }));
}

// Best-guess Roman → Urdu transliteration. Names are messy: same Roman
// spelling can map to multiple Urdu spellings (Mohammad/Muhammad both →
// محمد), and a generic char map produces nonsense for many names. So we
// keep a curated lookup of common Pakistani first names; anything not in
// the lookup falls back to a simple letter map the admin can fix.
const URDU_NAME_LOOKUP = {
  'muhammad': 'محمد', 'mohammad': 'محمد', 'muhammed': 'محمد',
  'ahmed': 'احمد', 'ahmad': 'احمد',
  'ali': 'علی', 'aly': 'علی',
  'hassan': 'حسن', 'hasan': 'حسن',
  'hussain': 'حسین', 'hussein': 'حسین', 'husain': 'حسین',
  'bilal': 'بلال',
  'umar': 'عمر', 'omar': 'عمر',
  'usman': 'عثمان', 'osman': 'عثمان',
  'imran': 'عمران',
  'haider': 'حیدر', 'hyder': 'حیدر',
  'haidar': 'حیدر',
  'kashif': 'کاشف',
  'shahzad': 'شہزاد', 'shahzaad': 'شہزاد',
  'shehryar': 'شہریار', 'sheheryar': 'شہریار', 'sheryar': 'شہریار',
  'wajid': 'واجد',
  'waqar': 'وقار',
  'zulfiqar': 'ذوالفقار', 'zulfikar': 'ذوالفقار',
  'amin': 'امین', 'ameen': 'امین',
  'gul': 'گل',
  'rashid': 'راشد',
  'mumtaz': 'ممتاز',
  'obaid': 'عبید', 'ubaid': 'عبید',
  'hamza': 'حمزہ', 'hamzah': 'حمزہ',
  'asif': 'آصف',
  'arif': 'عارف',
  'sajid': 'ساجد',
  'shahid': 'شاہد',
  'khalid': 'خالد', 'khaled': 'خالد',
  'rizwan': 'رضوان',
  'fahad': 'فہد',
  'faisal': 'فیصل', 'faysal': 'فیصل',
  'naveed': 'نوید',
  'yasir': 'یاسر',
  'tariq': 'طارق',
  'qasim': 'قاسم',
  'salman': 'سلمان',
  'saleem': 'سلیم', 'salim': 'سلیم',
  'ibrahim': 'ابراہیم',
  'ismail': 'اسماعیل',
  'yusuf': 'یوسف', 'yousuf': 'یوسف',
  'abdul': 'عبد', 'abdullah': 'عبد اللہ',
  'rahman': 'رحمان', 'rahim': 'رحیم',
  'kareem': 'کریم', 'karim': 'کریم',
  'jamil': 'جمیل', 'jameel': 'جمیل',
  'noor': 'نور',
  'aslam': 'اسلم',
  'akram': 'اکرم',
  'asghar': 'اصغر',
  'akbar': 'اکبر',
  'amjad': 'امجد',
  'pervez': 'پرویز', 'pervaiz': 'پرویز',
  'zubair': 'زبیر',
  'irfan': 'عرفان',
  'farooq': 'فاروق', 'faruq': 'فاروق',
  'nadeem': 'ندیم',
  'majid': 'ماجد',
  'kamran': 'کامران',
  'adnan': 'عدنان',
  'iqbal': 'اقبال',
  'aftab': 'آفتاب',
  'akhtar': 'اختر',
  'anwar': 'انور',
  'azhar': 'اظہر',
  'babar': 'بابر',
  'bashir': 'بشیر',
  'fawad': 'فواد',
  'ghulam': 'غلام',
  'idrees': 'ادریس',
  'javed': 'جاوید', 'javid': 'جاوید',
  'liaqat': 'لیاقت',
  'mahmood': 'محمود', 'mehmood': 'محمود',
  'maqsood': 'مقصود',
  'masood': 'مسعود',
  'nasir': 'ناصر',
  'naseer': 'نصیر',
  'rauf': 'رؤف',
  'razzaq': 'رزاق',
  'sadiq': 'صادق',
  'siddique': 'صدیق',
  'sultan': 'سلطان',
  'tahir': 'طاہر',
  'younas': 'یونس', 'younis': 'یونس', 'younus': 'یونس',
  'zaheer': 'ظہیر',
  'zafar': 'ظفر',
  'zia': 'ضیا',
};
// Fallback char map — rough but better than blank. Used for any name not
// in the curated lookup. Admin should glance over the suggestion.
const URDU_CHAR_MAP = {
  'a': 'ا', 'b': 'ب', 'p': 'پ', 't': 'ت', 'j': 'ج',
  'h': 'ہ', 'd': 'د', 'r': 'ر', 'z': 'ز', 's': 'س',
  'f': 'ف', 'q': 'ق', 'k': 'ک', 'g': 'گ', 'l': 'ل',
  'm': 'م', 'n': 'ن', 'w': 'و', 'y': 'ی', 'v': 'و',
  'e': 'ی', 'i': 'ی', 'o': 'و', 'u': 'و', 'c': 'ک', 'x': 'کس',
};
function transliterateUrdu(roman) {
  const r = String(roman || '').trim();
  if (!r) return '';
  // Multi-word: transliterate each token, join with U+200C zero-width
  // non-joiner so word boundaries don't fuse in Nastaliq.
  const words = r.split(/\s+/).filter(Boolean);
  return words.map(w => {
    const key = w.toLowerCase().replace(/[^a-z]/g, '');
    if (URDU_NAME_LOOKUP[key]) return URDU_NAME_LOOKUP[key];
    // Rough char-by-char fallback. Strip digraphs that the map can't
    // capture cleanly (sh, ch, kh, gh) into their nearest single letter.
    const lower = key
      .replace(/sh/g, 'ش~')
      .replace(/ch/g, 'چ~')
      .replace(/kh/g, 'خ~')
      .replace(/gh/g, 'غ~');
    return lower.split('').map(ch => {
      if (ch === '~') return '';   // marker consumed above
      if (/[شچخغ]/.test(ch)) return ch;
      return URDU_CHAR_MAP[ch] || '';
    }).join('');
  }).join(' ');
}
function suggestUrduFromRow(btn) {
  const row = btn.closest('.op-person-row');
  if (!row) return;
  const roman = row.querySelector('.op-person-name').value || '';
  if (!roman.trim()) { notify('Type the Roman name first'); return; }
  const ur = row.querySelector('.op-person-name-ur');
  if (!ur) return;
  ur.value = transliterateUrdu(roman);
}
async function saveOperator(id) {
  const name = document.getElementById('op-name').value.trim();
  const pin = document.getElementById('op-pin').value.trim();
  const kind = opKindValue();
  const isManager = kind === 'qc';   // QC is what the Manager PIN was
  // QC → every role (server sets it); QA → none; a Machine → the ticked ones.
  const roles = isManager ? ROLES.filter(r => !r.info).map(r => r.id) : kind === 'qa' ? [] : Array.from(document.querySelectorAll('.op-role-cb:checked')).map(cb => cb.value);
  const seen = new Set();
  const persons = Array.from(document.querySelectorAll('#op-persons .op-person-pick')).map(sel => {
    const opt = sel.selectedOptions[0];
    return { name: sel.value.trim(), name_ur: (opt && opt.dataset.ur) || '' };
  }).filter(p => p.name && !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase()));
  const activeEl = document.getElementById('op-active');
  if (!name) { notify(OP_KIND_TEXT[kind].nameLabel + ' is required'); return; }
  const infoOnly = !isManager && infoOnlyRoles(roles);   // Breaking / Driver / Loader only: no PIN needed
  if (!(infoOnly && pin === '') && !/^\d{3}$/.test(pin)) { notify('PIN must be exactly 3 digits'); return; }
  if (!roles.length && kind !== 'qa') { notify('Select at least one role'); return; }   // QA Incharge needs none
  if (!persons.length) { notify('Add at least one ' + OP_KIND_TEXT[kind].person); return; }
  const body = { name, pin, roles, persons, is_manager: isManager, kind, machine_code: kind ? '' : ((document.getElementById('op-code') || {}).value || '').trim() };
  if (activeEl) body.active = activeEl.checked;
  showSaving(true);
  try {
    if (id) await api('PUT', `/api/operators/${id}`, body);
    else await api('POST', '/api/operators', body);
    const ops = await api('GET', '/api/operators');
    operatorsList = ops;
    floorPeople = await api('GET', '/api/floor-people').catch(() => floorPeople);
    renderFloorPeople();
    // Refresh the Job Card's Machine dropdown source — adding a new
    // printing-role machine should surface it there immediately.
    loadPrintingMachines();
    renderOperators();
    closeModal(); notify('Operator saved');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function removeOperator(id) {
  const o = operatorsList.find(x => x.id === id);
  if (!o) return;
  const ok = await confirmDialog({
    title: `Remove ${o.name}?`,
    message: "They'll no longer be able to sign in at the Station terminal.",
    danger: true,
    confirmText: 'Remove',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/operators/${id}`);
    operatorsList = operatorsList.filter(x => x.id !== id);
    renderOperators(); notify('Operator removed');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

