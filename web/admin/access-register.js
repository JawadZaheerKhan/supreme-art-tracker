let _accRegTab = 'jobs';
const ACC_REG_TABS = [
  ['jobs', 'Jobs'],
  ['design-tasks', 'Design Tasks'],
  ['production-planning', 'Production Planning'],
  ['po-register', 'PO Register'],
  ['dashboard', 'Dashboard'],
  ['products', 'Products'],
  ['inventory', 'Inventory'],
  ['store', 'Store'],
  ['reports', 'Reports'],
  ['station', 'Station'],
  ['users', 'Users'],
  ['client-view', 'Client View'],
];
// Keys + order for the Jobs tab, matching the exact button list given:
// Edit, History, Link Job, Print, Block, Delete, Create Mil Job, New Job,
// Stage forwarding, Record Delivery, Delete Delivery — with the tab's own
// view/hidden row first. Labels come from the server (matrixData.groups),
// same single-source-of-truth pattern as before; this list only fixes
// order + row type.
const ACC_JOBS_TAB_ROWS = [
  { key: 'job_tab_access',          type: 'tab' },
  { key: 'job_btn_edit',            type: 'button' },
  { key: 'job_btn_history',         type: 'button' },
  { key: 'job_btn_history_reverse', type: 'action' },
  { key: 'job_btn_link',            type: 'action' },
  { key: 'job_btn_print',           type: 'action' },
  { key: 'job_btn_block',           type: 'action' },
  { key: 'job_btn_delete',          type: 'action' },
  { key: 'job_btn_duplicate',       type: 'action' },
  { key: 'job_btn_company_settings', type: 'button' },
  { key: 'job_btn_create_mil',      type: 'action' },
  { key: 'job_btn_new_job',         type: 'action' },
  { key: 'job_btn_stage_forward',   type: 'button' },
  { key: 'job_btn_stage_moves',     type: 'action' },
  { key: 'job_btn_design',          type: 'action' },   // Design before CTP (owner, 2026-12-03)
  { key: 'job_btn_process_without_paper', type: 'action' },
  { key: 'job_btn_extra_packets',   type: 'action' },
  { key: 'job_btn_over_issue',      type: 'action' },
  { key: 'job_btn_over_issue_ignore', type: 'action' },
  { key: 'job_btn_paper_to_offcut', type: 'action' },
  { key: 'job_btn_offcut_queue_issue', type: 'action' },
  { key: 'job_btn_record_delivery', type: 'action' },
  { key: 'job_btn_pm_check', type: 'action' },
  { key: 'job_btn_gate_pass', type: 'action' },
  { key: 'job_btn_warning_ignore', type: 'action' },
  { key: 'job_btn_low_issue_ignore', type: 'action' },
  { key: 'job_btn_delivery_details', type: 'button' },
  { key: 'job_btn_operator_entry',  type: 'action' },
  { key: 'job_btn_particulars',     type: 'edit-view' },
  { key: 'job_btn_delete_delivery', type: 'action' },
  { key: 'job_btn_stickers',        type: 'button' },
  { key: 'job_btn_pricing',         type: 'button' },
];
// Inventory tab — Imports lives inside here too (per request), as its own
// tab-level view/hidden row right under Inventory's own. 'button-30day' is
// a third row type: same 3 states as 'button' plus an extra 30-DAY tier
// between Edit and View (mirrors the old inventory_reverse group's tier).
const ACC_INVENTORY_TAB_ROWS = [
  { key: 'inventory_tab_access',    type: 'tab' },
  { key: 'imports_tab_access',      type: 'tab' },
  { key: 'inv_btn_stock_in',        type: 'action' },
  { key: 'inv_btn_stock_out',       type: 'action' },
  { key: 'inv_btn_offcut_issuance', type: 'action' },
  { key: 'inv_btn_history',         type: 'button' },
  { key: 'inv_btn_edit',            type: 'action' },
  { key: 'inv_btn_delete',          type: 'action' },
  { key: 'inv_btn_offcut_queue_accept', type: 'action' },
  { key: 'inv_btn_add_patti', type: 'action' },
  { key: 'inv_btn_add_paper',       type: 'action' },
  { key: 'inv_btn_add_import',      type: 'action' },
  { key: 'inv_btn_reverse',         type: 'action-30day' },
  { key: 'inv_btn_edit_paper',      type: 'action' },
  { key: 'inv_btn_rename_paper',    type: 'action' },
  { key: 'inv_btn_dismiss_pending', type: 'action' },
  { key: 'inv_btn_batches',         type: 'button' },
  { key: 'inv_btn_print_sticker',   type: 'action' },
  { key: 'inv_btn_brands',          type: 'button' },
];
// Reports tab — every row is 2-state (view/hidden). Reports are read-only,
// so there's no "edit" tier to give any of them.
const ACC_REPORTS_TAB_ROWS = [
  { key: 'reports_tab_access',              type: 'tab' },
  { key: 'rpt_stock_in',                    type: 'tab' },
  { key: 'rpt_stock_out',                   type: 'tab' },
  { key: 'rpt_stock_summary',               type: 'tab' },
  { key: 'rpt_current_balance',             type: 'tab' },
  { key: 'rpt_offcut_consumption',          type: 'tab' },
  { key: 'rpt_manual_job_card_consumption', type: 'tab' },
  { key: 'rpt_returns',                     type: 'tab' },
  { key: 'rpt_btn_delete_history',     type: 'action' },
  { key: 'rpt_btn_delete_consumption', type: 'action' },
  { key: 'rpt_jobs_report',                 type: 'tab' },
  { key: 'rpt_mil_products',                type: 'tab' },
  { key: 'rpt_production_report',           type: 'tab' },
  { key: 'rpt_pm_checked',                  type: 'tab' },
  { key: 'rpt_job_number_register',         type: 'tab' },
  { key: 'rpt_dispatch_register',           type: 'tab' },
  { key: 'rpt_gate_pass_register',          type: 'tab' },
  { key: 'gate_pass_btn_return',            type: 'action' },
  { key: 'rpt_job_number_reuse',            type: 'action' },
  { key: 'rpt_daily_production_report',     type: 'tab' },
  { key: 'rpt_jobs_archive',                type: 'tab' },
  { key: 'rpt_imports_archive',             type: 'tab' },
  { key: 'rpt_sale_report',                 type: 'tab' },
  { key: 'rpt_sale_report_totals',          type: 'tab' },
  { key: 'rpt_sale_report_company',         type: 'button' },
  { key: 'rpt_sale_report_bill',            type: 'button' },
  { key: 'rpt_party_ledger',                type: 'tab' },
  { key: 'rpt_party_ledger_entry',          type: 'action' },
  { key: 'rpt_chart_accounts',              type: 'tab' },
  { key: 'rpt_chart_accounts_edit',         type: 'action' },
  { key: 'rpt_cost_report',                 type: 'tab' },
  { key: 'rpt_cost_settings',               type: 'button' },
  { key: 'rpt_line_clearance',              type: 'tab' },
  { key: 'rpt_line_clearance_edit',         type: 'action' },
  { key: 'rpt_line_clearance_delete',       type: 'action' },
  { key: 'rpt_line_clearance_warn_ignore',  type: 'action' },
  { key: 'qa_btn_waiting_ignore',           type: 'action' },
  { key: 'rpt_days_off',                    type: 'action' },
];
// Products tab (Product Rate), merged in from the Finance app.
const ACC_PRODUCTS_TAB_ROWS = [
  { key: 'products_tab_access',  type: 'tab' },
  { key: 'products_btn_rate',    type: 'button' },
  { key: 'products_btn_revenue', type: 'button' },
  { key: 'products_btn_specials', type: 'button' },
  { key: 'products_btn_name',    type: 'action' },
  { key: 'products_btn_new',     type: 'action' },
  { key: 'plate_btn_destroy_set', type: 'action' },   // Plate sets: Destroy a set on a product (owner, 2026-12-23)
  { key: 'die_btn_edit',         type: 'action' },   // Dies (owner, 2026-12-03)
];
// Station tab: one View/Hidden row for the whole tab.
const ACC_STATION_TAB_ROWS = [
  { key: 'station_access', type: 'tab' },
  { key: 'station_btn_deliver', type: 'action' },   // Ready to Deliver: Delivered pill + Record Delivery (owner, 2026-11-24)
  { key: 'station_btn_mil_report', type: 'action' },   // Ready to Deliver: the MIL Jobs Report, read only (owner, 2026-11-25)
  { key: 'station_btn_lc_form', type: 'action' },   // QA: Print the blank Line Clearance form (owner, 2026-11-25)
  { key: 'station_btn_waste_ready', type: 'action' },   // Ready to Deliver: Wasted - the Ready left goes to waste (owner, 2026-11-26)
];
// Users tab. user_accessregister_tab_access is special-cased in
// accGroupRow: every role except super_admin renders as a locked HIDDEN
// cell for that one row, no matter what's saved — the Access Register
// must stay Super-Admin-only, full stop.
const ACC_USERS_TAB_ROWS = [
  { key: 'user_tab_access',                type: 'tab' },
  { key: 'user_team_tab_access',           type: 'tab' },
  { key: 'user_btn_activity',              type: 'button' },
  { key: 'user_btn_sessions',              type: 'button' },
  { key: 'user_btn_change_role',           type: 'action' },
  { key: 'user_btn_block',                 type: 'button' },
  { key: 'user_btn_remove',                type: 'button' },
  { key: 'user_btn_invite',                type: 'button' },
  { key: 'user_btn_operators',             type: 'button' },
  { key: 'user_activitylog_tab_access',    type: 'tab' },
  { key: 'user_accessregister_tab_access', type: 'tab' },
];
// Client View tab: one View/Hidden row for the whole tab. The gate itself
// (client_view_preview) was already live on both sides — this only puts it
// in the register so it can be changed without editing code.
// Carton Shippers tab (owner, 2026-10-14) - hidden for every role until
// turned on here, except Procurement.
// (Carton Shippers are a Store category now - their rows are in the Store tab, owner 2026-11-24.)
const ACC_CARTON_TAB_ROWS = [];
// Plate Store tab (owner, 2026-11-24) - not shown any more: plates are Store items and the CTP Station works by its
// PIN; its Delete row is in the Store tab (ACC_STORE_TAB_ROWS).
const ACC_PLATES_TAB_ROWS = [
  { key: 'inv_btn_plate_store', type: 'button' },
  { key: 'plate_btn_add',       type: 'action' },
  { key: 'plate_btn_stock_in',  type: 'action' },
  { key: 'plate_btn_pickup',    type: 'action' },
];
// Store tab (moved from the ERP, owner 2026-11-24): one row per grant the ERP's store had.
const ACC_STORE_TAB_ROWS = [
  { key: 'store_tab_access',         type: 'tab' },
  { key: 'store_sec_consumables',    type: 'tab' },
  { key: 'store_sec_machinery',      type: 'tab' },
  { key: 'store_btn_edit',           type: 'action' },
  { key: 'store_btn_stock_in',       type: 'action' },
  { key: 'store_btn_stock_out',      type: 'action' },
  { key: 'store_btn_reverse',        type: 'action' },
  { key: 'store_btn_delete_history', type: 'action' },
  { key: 'store_btn_part_delete',    type: 'action' },
  { key: 'store_btn_reconcile',      type: 'action' },
  { key: 'store_btn_settings',       type: 'action' },
  { key: 'store_btn_orders',         type: 'action' },
  { key: 'carton_tab_access',        type: 'tab' },      // Carton Shippers in the Store (owner, 2026-11-24)
  { key: 'carton_btn_types',         type: 'action' },
  { key: 'carton_btn_stock_in',      type: 'action' },
  { key: 'carton_btn_issue',         type: 'action' },
  { key: 'carton_btn_reverse',       type: 'action-30day' },
  { key: 'plate_btn_use',            type: 'action' },   // CTCP plates: Use from the Store (owner, 2026-11-24)
  { key: 'plate_btn_delete',         type: 'action' },   // CTP Station plates: Delete an entry (owner, 2026-11-24)
];
const ACC_DASHBOARD_TAB_ROWS = [
  { key: 'dashboard_tab_access', type: 'tab' },
  { key: 'dash_btn_ignore_warning', type: 'action' },
];
// Design Tasks (owner, 2026-12-13).
const ACC_PO_REGISTER_TAB_ROWS = [
  { key: 'po_register_tab_access', type: 'tab' },
  { key: 'po_register_edit',       type: 'action' },
];
// Production Planning (owner, 2026-12-16).
const ACC_PROD_PLAN_TAB_ROWS = [
  { key: 'prod_plan_tab_access', type: 'tab' },
  { key: 'prod_plan_edit',       type: 'action' },
  { key: 'prod_plan_lm_sign',    type: 'action' },
];
const ACC_DESIGN_TASKS_TAB_ROWS = [
  { key: 'design_tasks_tab_access', type: 'tab' },
  { key: 'design_tasks_assign',     type: 'action' },
  { key: 'design_tasks_work',       type: 'action' },
];
const ACC_CLIENT_VIEW_TAB_ROWS = [
  { key: 'client_view_preview', type: 'tab' },
];
// Rows for every built tab, keyed by tab id. Add an entry here (and a
// matching ROLE_PERMISSION_DEFAULTS block server-side) when a new tab
// gets built — everything else (rendering, click-to-cycle, tab switcher)
// already works generically off this map.
const ACC_TAB_ROWS = { dashboard: ACC_DASHBOARD_TAB_ROWS, jobs: ACC_JOBS_TAB_ROWS, 'design-tasks': ACC_DESIGN_TASKS_TAB_ROWS, 'production-planning': ACC_PROD_PLAN_TAB_ROWS, 'po-register': ACC_PO_REGISTER_TAB_ROWS, products: ACC_PRODUCTS_TAB_ROWS, station: ACC_STATION_TAB_ROWS, inventory: ACC_INVENTORY_TAB_ROWS, 'carton-shippers': ACC_CARTON_TAB_ROWS, plates: ACC_PLATES_TAB_ROWS, store: ACC_STORE_TAB_ROWS, reports: ACC_REPORTS_TAB_ROWS, users: ACC_USERS_TAB_ROWS, 'client-view': ACC_CLIENT_VIEW_TAB_ROWS };
// key -> row type, flattened across every built tab. Used by
// cycleRolePermission to pick the 2-state or 3-state cycle for a click.
const ACC_ROW_TYPE = Object.fromEntries(Object.values(ACC_TAB_ROWS).flat().map(r => [r.key, r.type]));

function setAccRegTab(tab) {
  _accRegTab = tab;
  const accEl = document.getElementById('users-access-register-section');
  if (accEl && _roleMatrixData) accEl.innerHTML = renderAccessRegisterHtml(_roleMatrixData);
}

const ACC_LEVEL_LABEL = { yes: 'EDIT', view: 'VIEW', hidden: 'HIDDEN', no: 'HIDDEN', '30-day': '30-DAY' };
function nextAccLevelTab(current)    { return (current === 'view' || current === 'yes') ? 'hidden' : 'view'; }
function nextAccLevelButton(current) {
  const order = ['yes', 'view', 'hidden'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length] || order[0];
}
// 'edit-view': a row with just EDIT / VIEW (e.g. Particulars - always seen).
function nextAccLevelEditView(current) { return current === 'yes' ? 'view' : 'yes'; }
// 'action': a button that is only EDIT / HIDDEN (owner, 2026-11-11); 'action-30day' adds 30-DAY.
function nextAccLevelAction(current) { return current === 'yes' ? 'hidden' : 'yes'; }
function nextAccLevelAction30(current) { return current === 'yes' ? '30-day' : current === '30-day' ? 'hidden' : 'yes'; }
function nextAccLevelButton30(current) {
  const order = ['yes', '30-day', 'view', 'hidden'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length] || order[0];
}
// Click a cell to cycle it. Confirms nothing — a fast click-to-cycle needs
// to actually be fast, and it's reversible (click again to cycle back).
// PUTs immediately, updates the local matrix copy, and re-renders in
// place. Other currently-signed-in sessions of the affected role pick
// this up next time they load the app (their _rolePerms is fetched once
// at boot), not instantly — there's no push mechanism to already-open tabs.
// The sides of each row type's toggle, left to right (owner, 2026-11-11).
const ACC_TOGGLE_OPTS = {
  tab: [['view', 'View'], ['hidden', 'Hide']],
  'edit-view': [['yes', 'Edit'], ['view', 'View']],
  button: [['yes', 'Edit'], ['view', 'View'], ['hidden', 'Hide']],
  'button-30day': [['yes', 'Edit'], ['30-day', '30d'], ['view', 'View'], ['hidden', 'Hide']],
  action: [['yes', 'Edit'], ['hidden', 'Hide']],
  'action-30day': [['yes', 'Edit'], ['30-day', '30d'], ['hidden', 'Hide']],
};
const ACC_WORD = { yes: 'Edit', view: 'View', '30-day': '30 days', hidden: 'Hide' };
const accPickClass = level => 'acc-pick' + (level === 'yes' ? ' is-edit' : '');
// One cell: just the current word. Locked = plain text, otherwise a dropdown that looks like text.
function accPickHtml(key, role, rowType, level, locked) {
  const opts = ACC_TOGGLE_OPTS[rowType] || ACC_TOGGLE_OPTS.button;
  const now = opts.some(o => o[0] === level) ? level : opts[opts.length - 1][0];
  if (locked) return `<span class="${accPickClass(now)}">${ACC_WORD[now]}</span>`;
  const def = ((_roleMatrixData && _roleMatrixData.groups) || []).find(g => g.key === key);
  return `<select class="${accPickClass(now)}" aria-label="${esc(accColLabel(role))}: ${esc(def ? def.label.split(' — ')[0] : key)}" onchange="setRolePermission('${key}','${role}',this.value,this)">${opts.map(([v]) =>
    `<option value="${v}" ${v === now ? 'selected' : ''}>${ACC_WORD[v]}</option>`).join('')}</select>`;
}
// A word was picked: the cell waits (faded) while it saves; a failed save puts the old word back.
async function setRolePermission(key, role, next, pick) {
  if (!_roleMatrixData) return;
  const groupDef = _roleMatrixData.groups.find(g => g.key === key);
  if (!groupDef) return;
  const redraw = () => { const el = document.getElementById('users-access-register-section'); if (el) el.innerHTML = renderAccessRegisterHtml(_roleMatrixData); };
  if (pick) { pick.disabled = true; pick.blur(); }   // blur: the arrow keys must not change it again
  showSaving(true);
  try {
    await api('PUT', '/api/role-permissions', { key, role, level: next });
    if (!_roleMatrixData.matrix[key]) _roleMatrixData.matrix[key] = {};
    _roleMatrixData.matrix[key][role] = next;
    applyBtnAccess(document.body);   // black / not black follows the change
    if (!pick || String(role).startsWith('person:')) redraw();
    else { pick.className = accPickClass(next); pick.disabled = false; }
    notify(`${accColLabel(role)}: ${groupDef.label} → ${ACC_LEVEL_LABEL[next] || next.toUpperCase()}`);
  } catch (e) {
    notify('Error: ' + e.message);
    redraw();
  }
  showSaving(false);
}
async function cycleRolePermission(key, role) {
  if (!_roleMatrixData) return;
  const groupDef = _roleMatrixData.groups.find(g => g.key === key);
  if (!groupDef) return;
  const rowType = ACC_ROW_TYPE[key] || 'button';
  const current = (_roleMatrixData.matrix[key] && _roleMatrixData.matrix[key][role]) || 'hidden';
  const next = rowType === 'tab' ? nextAccLevelTab(current) : rowType === 'button-30day' ? nextAccLevelButton30(current) : rowType === 'edit-view' ? nextAccLevelEditView(current)
    : rowType === 'action' ? nextAccLevelAction(current) : rowType === 'action-30day' ? nextAccLevelAction30(current) : nextAccLevelButton(current);
  return setRolePermission(key, role, next);
}

// Column order for every row — Super Admin and Client stay locked (Super
// Admin always has full access; Client is never part of this system at
// all — see roleHasPermission's hard client block server-side).
const COLUMN_ROLES = ['super_admin', 'admin', 'ceo', 'production_manager', 'store_manager', 'finance', 'operator', 'operator_qc', 'operator_qa', 'procurement', 'design', 'client'];   // no Gate Admin (owner, 2026-11-11)
// Rows where every role except Super Admin is force-locked to HIDDEN,
// no matter what's saved in the DB — currently just the Access Register
// row itself, so no role can ever grant itself (or another role) a way
// to view or edit the register other than Super Admin.
const ACC_SUPER_ADMIN_ONLY_ROWS = new Set(['user_accessregister_tab_access']);
// Per-person columns (owner, 2026-12-22): each employee on a shared login (Users > Employees) has their own column.
// A cell not set for them follows the login's roles (shown faded); picking a side sets it for that person only.
const ACC_RANK = { no: 0, hidden: 0, view: 1, '30-day': 1.5, yes: 2 };
function accPeople(matrixData) { return (matrixData && Array.isArray(matrixData.people)) ? matrixData.people : []; }
function accInheritedLevel(group, roles, key) {
  const rs = Array.isArray(roles) ? roles : [];
  if (rs.includes('super_admin')) return 'yes';
  if (key === 'inv_btn_reverse' && rs.includes('admin')) return 'yes';
  let best = 'hidden';
  for (const r of rs) { const l = group[r] || 'hidden'; if ((ACC_RANK[l] || 0) > (ACC_RANK[best] || 0)) best = l; }
  return best;
}
function accColLabel(role) {
  const m = /^person:(\d+)$/.exec(String(role || ''));
  if (!m) return roleLabel(role);
  const p = accPeople(_roleMatrixData).find(x => String(x.id) === m[1]);
  return p ? p.name : 'Employee';
}
async function resetPersonAccess(id) {
  const p = accPeople(_roleMatrixData).find(x => String(x.id) === String(id));
  if (!p) return;
  const ok = await confirmDialog({ title: `${p.name}: back to the login's access?`, message: `Every row you set for ${p.name} goes back to what the ${p.login_name || p.login_email} login has.`, confirmText: 'Reset' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/role-permissions/person/${p.id}`);
    const role = 'person:' + p.id;
    Object.values(_roleMatrixData.matrix || {}).forEach(g => { if (g) delete g[role]; });
    const el = document.getElementById('users-access-register-section');
    if (el) el.innerHTML = renderAccessRegisterHtml(_roleMatrixData);
    notify(`${p.name}: same access as the login again`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
function accGroupRow(matrixData, key, rowType) {
  const def = (matrixData.groups || []).find(g => g.key === key);
  // Labels that bundle in other buttons' scope (e.g. "Edit button — also
  // covers Add Special Color, ...") split onto their own smaller sub-line
  // instead of one long unwrapped string, so the row label column stays a
  // fixed width and doesn't push the role columns off-screen.
  const rawLabel = def ? def.label : key;
  const sepIdx = rawLabel.indexOf(' — ');
  const label = sepIdx === -1
    ? esc(rawLabel)
    : `${esc(rawLabel.slice(0, sepIdx))}<span class="acc-rowlabel-sub">${esc(rawLabel.slice(sepIdx + 3))}</span>`;
  const group = (matrixData.matrix && matrixData.matrix[key]) || {};
  const people = accPeople(matrixData);
  const cols = [...COLUMN_ROLES.slice(0, -1), ...people.map(p => 'person:' + p.id), COLUMN_ROLES[COLUMN_ROLES.length - 1]];
  const cells = cols.map(role => {
    if (role === 'super_admin') return `<td class="acc-cell acc-cell-tg" title="Super Admin always has this">${accPickHtml(key, role, rowType, rowType === 'tab' ? 'view' : 'yes', true)}</td>`;
    if (role === 'client') return `<td class="acc-cell acc-cell-tg" title="Client is not part of this system — see the Client View portal's own separate access">${accPickHtml(key, role, rowType, 'hidden', true)}</td>`;
    if (ACC_SUPER_ADMIN_ONLY_ROWS.has(key)) return `<td class="acc-cell acc-cell-tg" title="Access Register is Super Admin only — this can't be changed">${accPickHtml(key, role, rowType, 'hidden', true)}</td>`;
    const person = role.startsWith('person:') ? people.find(p => 'person:' + p.id === role) : null;
    const own = person ? group[role] : null;
    let level = person ? (own || accInheritedLevel(group, person.roles, key)) : (group[role] || 'hidden');
    if (person) {
      if (rowType === 'tab' && level === 'yes') level = 'view';
      if (rowType === 'edit-view' && level !== 'yes') level = 'view';
      if (/^action/.test(rowType) && level === 'view') level = 'hidden';
      if (!/30day/.test(rowType) && level === '30-day') level = 'view';
      return `<td class="acc-cell acc-cell-tg ${own ? 'acc-own' : 'acc-inherit'}" title="${own ? `Set for ${esc(person.name)} only` : `Same as the ${esc(person.login_name || person.login_email)} login - pick a side to change it for ${esc(person.name)} only`}">${accPickHtml(key, role, rowType, level, false)}</td>`;
    }
    if (rowType === 'tab' && level === 'yes') level = 'view';   // older 'yes' rows (e.g. station_access) mean the tab is visible
    if (rowType === 'edit-view' && level !== 'yes') level = 'view';   // EDIT / VIEW only - never hidden
    if (/^action/.test(rowType) && level === 'view') level = 'hidden';   // EDIT / HIDDEN only - never view
    return `<td class="acc-cell acc-cell-tg">${accPickHtml(key, role, rowType, level, false)}</td>`;
  });
  // What the row is: a button, a report page, or a tab / page.
  const kind = (rowType === 'button' || rowType === 'button-30day' || rowType === 'action' || rowType === 'action-30day') ? 'button'
    : rowType === 'tab' ? (/^rpt_/.test(key) ? 'report' : 'tab') : '';
  const tag = kind ? `<span class="acc-tag acc-tag-${kind}">${kind}</span>` : '';
  return `<tr class="acc-group-row"><th class="acc-rowlabel">${tag}${label}</th>${cells.join('')}</tr>`;
}

function renderAccessRegisterHtml(matrixData) {
  const tabsBar = ACC_REG_TABS.map(([k, l]) => `<button class="tab ${_accRegTab === k ? 'active' : ''}" onclick="setAccRegTab('${k}')">${l}</button>`).join('');
  const rowDefs = ACC_TAB_ROWS[_accRegTab];
  const body = rowDefs
    ? `<div class="acc-tablewrap">
        <table class="acc-table acc-table-tg" style="min-width:${190 + (COLUMN_ROLES.length + accPeople(matrixData).length) * 72}px;">
          <thead>
            <tr>
              <th>Capability</th>
              <th>Super<br>Admin</th>
              <th>Admin</th>
              <th>CEO</th>
              <th>Production<br>Manager</th>
              <th>Store<br>Manager</th>
              <th>Finance</th>
              <th title="Machine operators (each one's Type is set under Users > Employees)">Operator</th>
              <th title="Operators of the type QC">QC</th>
              <th title="Operators of the type QA">QA</th>
              <th>Procure-<br>ment</th>
              <th>Design</th>
              ${accPeople(matrixData).map(p => `<th class="acc-person-th" title="${esc(p.name)} on the ${esc(p.login_name || p.login_email)} login (their own PIN). Faded = same as the login; a side you pick is for ${esc(p.name)} only.">${esc(p.name)}${p.code ? `<br><span style="font-weight:600;opacity:.75;">${esc(p.code)}</span>` : ''}<br><button type="button" class="acc-person-reset" onclick="resetPersonAccess(${p.id})" title="Back to the login's access">reset</button></th>`).join('')}
              <th>Client</th>
            </tr>
          </thead>
          <tbody>${rowDefs.map(r => accGroupRow(matrixData, r.key, r.type)).join('')}</tbody>
        </table>
      </div>`
    : `<div class="empty" style="padding:32px;text-align:center;">This section hasn't been rebuilt yet.</div>`;

  return `
  <div class="acc-reg-legend">
    <span><b>Edit</b> = can use it</span>
    <span>View = can see, can't change (on a tab's own row: the tab is shown)</span>
    <span>30 days = the last 30 days only</span>
    <span>Hide = not shown</span>
    <span class="acc-key-grey">Grey = fixed. A person gets what their role allows (Users &gt; Employees &gt; App role)</span>
    <span>Click a word to change it.</span>
  </div>

  <div class="tabs" style="margin:12px 0 16px;">${tabsBar}</div>
  ${body}
  `;
}

// preset: roles ticked to start with (Design Tasks' + Add Designer opens it with ['design'], owner 2026-12-13).
function openInviteUser(preset) {
  const pre = Array.isArray(preset) && preset.length ? preset : null;
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>${pre && pre.includes('design') ? 'Add a Designer' : 'Invite User'}</h2>
    ${pre && pre.includes('design') ? '<div style="font-size:12.5px;color:var(--text2);margin:-4px 0 10px;">Type the designer\'s own Gmail. They sign in with it, and their name comes from that Google account. Their task list shows on Design Tasks straight away.</div>' : ''}
    <div class="form-group"><label class="form-label">Email *</label><input type="email" id="invite-email" placeholder="someone@gmail.com"></div>
    <div class="form-group"><label class="form-label">Roles <span style="font-weight:400;color:var(--text2);">(pick one or more — access combines)</span></label>
      <div id="invite-roles" style="display:flex;flex-direction:column;gap:6px;">
        ${(isSuperAdmin() ? [['super_admin','Super Admin',false]] : []).concat([['production_manager','Production Manager',true],['store_manager','Store Manager',false],['finance','Finance (view-only + delivery ledger)',false],['operator','Operator (Station only)',false],['ceo','CEO (view-only)',false],['procurement','Procurement (Carton Shippers only)',false],['design','Design (a designer: own list on Design Tasks; adds products and their details - no rates)',false],['admin','Admin',false],['client','Client (external — sees only the portal)',false]]).map(([r,lbl,def]) => `
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;">
            <input type="checkbox" value="${r}" ${(pre ? pre.includes(r) : def)?'checked':''} onchange="onInviteRolesChanged()"> ${lbl}
          </label>`).join('')}
      </div>
    </div>
    <div class="form-group" id="invite-company-wrap" style="display:none;">
      <label class="form-label">Client company *</label>
      <select id="invite-company" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:#fff;">
        <option value="">— Pick company —</option>
        ${clientCompanyOptions('')}
      </select>
      <div style="font-size:12px;color:var(--text2);margin-top:4px;">Client accounts see ONLY jobs whose Company field matches this exact value.</div>
    </div>
    <div style="font-size:12px;color:var(--text2);">They'll be able to sign in with this exact email via Google. If their Google account uses a different address, invite that one instead.</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveInvite()">Send Invite</button>
    </div>
  </div>`);
}
function onInviteRolesChanged() {
  const roles = [...document.querySelectorAll('#invite-roles input[type="checkbox"]:checked')].map(cb => cb.value);
  const wrap = document.getElementById('invite-company-wrap');
  if (!wrap) return;
  wrap.style.display = roles.includes('client') ? '' : 'none';
}
async function saveInvite() {
  const email = document.getElementById('invite-email').value.trim();
  const roles = [...document.querySelectorAll('#invite-roles input[type="checkbox"]:checked')].map(cb => cb.value);
  if (!email) { await alertDialog({ title: 'Email is required', kind: 'warn' }); return; }
  if (!roles.length) { await alertDialog({ title: 'Pick at least one role', kind: 'warn' }); return; }
  const payload = { email, roles };
  if (roles.includes('client')) {
    const company = (document.getElementById('invite-company') || {}).value || '';
    if (!company.trim()) { await alertDialog({ title: 'Pick a company for the client', kind: 'warn' }); return; }
    payload.client_company = company.trim();
  }
  showSaving(true);
  try {
    await api('POST', '/api/users', payload);
    try { await loadUsersAndAudit(); } catch (e) { /* the Users tab redraws when opened */ }
    closeModal(); notify(roles.includes('design') ? 'Designer added' : 'User invited');
    if (mode === 'design-tasks' && typeof enterDesignTasks === 'function') enterDesignTasks();
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Users > Team > Edit: the name and the roles. Nothing changes before Save (a tick on the list used to save at once).
let _userEdit = null;   // what the window opened with, so Save sends only what was changed
function openUserEdit(id) {
  const u = (usersList || []).find(x => x.id === id);
  if (!u) return;
  const has = userRolesOf(u), isMe = currentUser && u.id === currentUser.id;
  const all = (isSuperAdmin() ? [['super_admin','Super Admin']] : []).concat([['admin','Admin'],['production_manager','Prod. Manager'],['store_manager','Store Manager'],['finance','Finance'],['ceo','CEO'],['procurement','Procurement'],['design','Design'],['operator','Operator'],['client','Client']]);
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Edit ${esc(u.display_name || u.name || u.email)}</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;">${esc(u.email)}</div>
    <div class="form-group">
      <label class="form-label" for="user-edit-name">Name <span style="font-weight:400;color:var(--text2);text-transform:none;letter-spacing:0;">shown wherever an entry says who did it. Empty = the Google name</span></label>
      <input type="text" id="user-edit-name" value="${esc(u.display_name || u.name || '')}">
    </div>
    <div class="form-label">Roles <span style="font-weight:400;color:var(--text2);text-transform:none;letter-spacing:0;">access from every ticked role is added together</span></div>
    <div id="user-edit-roles" class="user-roles-grid" onchange="onUserEditChanged()">
      ${all.map(([r, lbl]) => `<label><input type="checkbox" value="${r}" ${has.includes(r) ? 'checked' : ''} ${isMe && (r === 'admin' || r === 'super_admin') ? 'disabled title="You cannot change this on your own account"' : ''}> ${lbl}</label>`).join('')}
    </div>
    <div class="form-group" id="user-edit-company-wrap" style="margin-top:12px;${has.includes('client') ? '' : 'display:none;'}">
      <label class="form-label" for="user-edit-company">Client company *</label>
      <select id="user-edit-company" onchange="onUserEditChanged()"><option value="">— Pick company —</option>${clientCompanyOptions(u.client_company)}</select>
    </div>
    <div id="user-edit-error" role="alert" style="color:var(--red-text);font-size:13px;margin-top:10px;"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" id="user-edit-save" onclick="saveUserEdit(${u.id})">Save</button>
    </div>
  </div>`);
  _userEdit = userEditValues();
}
function userEditValues() {
  const roles = [...document.querySelectorAll('#user-edit-roles input:checked')].map(cb => cb.value);
  return { name: document.getElementById('user-edit-name').value.trim(), roles, client_company: roles.includes('client') ? document.getElementById('user-edit-company').value : '' };
}
function onUserEditChanged() {
  document.getElementById('user-edit-company-wrap').style.display = userEditValues().roles.includes('client') ? '' : 'none';
  document.getElementById('user-edit-error').textContent = '';
}
async function saveUserEdit(id) {
  const v = userEditValues(), was = _userEdit, err = document.getElementById('user-edit-error'), btn = document.getElementById('user-edit-save');
  const newName = v.name !== was.name;
  const newRoles = v.roles.join() !== was.roles.join() || v.client_company !== was.client_company;
  if (!newName && !newRoles) { closeModal(); return; }
  if (newRoles && !v.roles.length) { err.textContent = 'Tick at least one role.'; return; }
  // A client login without a company would sign in and see nothing.
  if (newRoles && v.roles.includes('client') && !v.client_company) { err.textContent = 'Pick the client company.'; return; }
  btn.disabled = true; btn.textContent = 'Saving...';
  showSaving(true);
  let nameSaved = false;
  try {
    if (newName) { await api('PUT', `/api/users/${id}/display-name`, { name: v.name }); nameSaved = true; was.name = v.name; }
    if (newRoles) await api('PUT', `/api/users/${id}`, { roles: v.roles, client_company: v.client_company });
    if (btn.isConnected) closeModal();
    notify(newName && newRoles ? 'Name and roles saved' : newName ? 'Name saved' : 'Roles updated');
  } catch (e) {   // the window stays open with everything as it was typed
    const msg = (nameSaved ? 'The name was saved, but the roles were not: ' : 'Not saved: ') + e.message;
    if (btn.isConnected) { err.textContent = msg; btn.disabled = false; btn.textContent = 'Save'; }
    else notify(msg);
  }
  if (nameSaved) await loadUserNames();
  await loadUsersAndAudit();
  showSaving(false);
}
async function removeUser(id) {
  const ok = await confirmDialog({
    title: 'Remove this user?',
    message: 'They will no longer be able to sign in.',
    danger: true,
    confirmText: 'Remove',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/users/${id}`);
    await loadUsersAndAudit();
    notify('User removed');
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function openUserActivity(userId) {
  const u = usersList.find(x => x.id === userId);
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Activity · ${esc(u ? (u.name || u.email) : 'User')}</h2>
    <div id="user-audit-content" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div class="modal-actions"><button class="btn bf-normal" onclick="closeModal()">Close</button></div>
  </div>`);
  try {
    const rows = await api('GET', `/api/audit?user_id=${userId}&limit=200`);
    document.getElementById('user-audit-content').innerHTML = renderAuditFeed(rows);
  } catch(e) {
    document.getElementById('user-audit-content').innerHTML = 'Error: ' + e.message;
  }
}

// Which computer/phone is currently signed in under this account, so an
// admin can log out one specific device without touching the others.
async function openUserSessions(userId) {
  const u = usersList.find(x => x.id === userId);
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()">
    <h2>Sessions · ${esc(u ? (u.name || u.email) : 'User')}</h2>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Signed in as ${esc(u ? u.email : '')}. "Log out" ends that device's session immediately — no need to wait for it to expire.</div>
    <div id="user-sessions-content" style="font-size:13px;color:var(--text2);">Loading…</div>
    <div class="modal-actions"><button class="btn bf-normal" onclick="closeModal()">Close</button></div>
  </div>`);
  await renderUserSessionsContent(userId);
}
async function renderUserSessionsContent(userId) {
  const el = document.getElementById('user-sessions-content');
  if (!el) return;
  try {
    const rows = await api('GET', `/api/users/${userId}/sessions`);
    const active = rows.filter(r => !r.revoked_at);
    el.innerHTML = active.length
      ? `<table class="ledger-table"><tr><th>Device</th><th>Signed in</th><th>Last active</th><th></th></tr>${active.map(s => `
          <tr>
            <td>${esc(s.device)}${s.is_current?' <span class="inv-badge" style="background:#dbeafe;color:#1e40af;">This device</span>':''}</td>
            <td>${fmtDMYT12(s.created_at)}</td>
            <td>${fmtDMYT12(s.last_seen_at)}</td>
            <td><button class="btn btn-sm btn-danger" onclick="revokeUserSession(${userId}, ${s.id})">Log out</button></td>
          </tr>`).join('')}</table>`
      : '<div class="empty">No devices currently signed in.</div>';
  } catch(e) {
    el.innerHTML = 'Error: ' + e.message;
  }
}
async function revokeUserSession(userId, sessionId) {
  showSaving(true);
  try {
    await api('POST', `/api/users/${userId}/sessions/${sessionId}/revoke`);
    await renderUserSessionsContent(userId);
    await loadUsersAndAudit();
    notify('Device logged out');
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function toggleUserBlock(userId, blocking) {
  const u = usersList.find(x => x.id === userId);
  const ok = await confirmDialog({
    title: blocking ? `Block ${u ? (u.name || u.email) : 'this user'}?` : `Unblock ${u ? (u.name || u.email) : 'this user'}?`,
    message: blocking
      ? 'They will be signed out of every device right now and cannot sign back in until unblocked.'
      : 'They will be able to sign in again. Any devices they were logged out of will need to sign in fresh.',
    danger: blocking,
    confirmText: blocking ? 'Block' : 'Unblock',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('POST', `/api/users/${userId}/${blocking ? 'block' : 'unblock'}`);
    await loadUsersAndAudit();
    notify(blocking ? 'User blocked — all devices logged out' : 'User unblocked');
  } catch(e) { notify('Error: ' + e.message); }
  showSaving(false);
}

