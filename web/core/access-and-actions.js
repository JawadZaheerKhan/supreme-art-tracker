// ── Auth state ────────────────────────────────────────────────
// Roles: 'admin' (full), 'production_manager' (jobs+station write),
// 'store_manager' (inventory+imports write), 'operator' (station only),
// 'ceo' (read-only). The server enforces the same matrix on every endpoint.
let currentUser = null;
// This session's own effective role permissions — { job_write: 'yes',
// user_view: 'view', inventory_reverse: '30-day', ... } — fetched once
// at boot (see loadEffectivePermissions, called from both init() and
// onGoogleCredential()) and read via hasPerm()/permLevel() instead of a
// hardcoded role list, so a Super Admin's Access Register edit takes
// effect without a redeploy. Empty object is a safe default (permLevel
// treats a missing key as 'no').
let _rolePerms = {};
async function loadEffectivePermissions() {
  try { _rolePerms = await api('GET', '/api/role-permissions/effective'); }
  catch (e) { _rolePerms = {}; }
}
// level ordering mirrors the server's permLevelAtLeast exactly — 'no'
// and 'hidden' both fail every check above rank 0; 'view' passes a
// 'view' check but not a 'yes' one. '30-day' (inventory_reverse only)
// isn't in this order — callers that care about it read permLevel()
// directly and compare the string, same as the server's reverseTierFor.
// An Edit / Hidden button (owner, 2026-11-11) never has View: an old View reads as Hidden.
function permLevel(key) {
  const l = (_rolePerms && _rolePerms[key]) || 'no';
  return l === 'view' && accIsActionRow(key) ? 'hidden' : l;
}
function accIsActionRow(key) {
  try { return /^action/.test(ACC_ROW_TYPE[key] || ''); } catch (e) { return false; }   // before the register lists load
}
// The stage strip is seen whole by anyone with Stage forwarding or Stage moves at View or more - the raw register
// level (Stage moves is an action row, whose View otherwise counts as Hidden).
function stageStripVisible() {
  const raw = k => (_rolePerms && _rolePerms[k]) || 'no';
  return ['job_btn_stage_forward', 'job_btn_stage_moves'].some(k => ['view', 'yes', '30-day'].includes(raw(k)));
}
function hasPerm(key, min = 'yes') {
  const order = { no: 0, hidden: 0, view: 1, yes: 2 };
  return (order[permLevel(key)] ?? 0) >= (order[min] ?? 2);
}
// Multi-role: a user can hold SEVERAL roles at once (e.g. CEO + Admin).
// hasRole() checks raw membership; capability helpers (can*) grant access
// when ANY held role allows it — highest privilege wins. The persona
// helpers (isCeo / isOperator / isStoreManager) answer "should the UI
// treat this person as X?" and are only true when no higher role is held,
// so a CEO+Admin sees the full admin UI, not the read-only CEO view.
function myRoles() {
  if (!currentUser) return [];
  const raw = Array.isArray(currentUser.roles) && currentUser.roles.length
    ? currentUser.roles : [currentUser.role];
  const alias = { user: 'production_manager', stock: 'store_manager' };
  return raw.map(r => alias[r] || r);
}
function hasRole(r) { return myRoles().includes(r); }
function isAdmin()             { return hasRole('admin'); }
// Super Admin — above Admin. Its gates check isSuperAdmin(), never isAdmin().
function isSuperAdmin()        { return hasRole('super_admin'); }
function isProductionManager() { return hasRole('production_manager'); }
// Persona: store manager WITHOUT a higher jobs-side role — drives the
// landing tab and the "not for store manager" blocks.
function isStoreManager()      { return hasRole('store_manager') && !isAdmin() && !isProductionManager(); }
// Persona: pure read-only CEO (no write role). Drives all the .ceo-hide
// gating — a CEO who is ALSO admin/manager gets the full UI.
function isCeo()               { return hasRole('ceo') && !isAdmin() && !isProductionManager() && !hasRole('store_manager') && !hasRole('finance'); }
// Persona: finance-only account. View-only across the app EXCEPT for the
// delivery ledger, which they own. Blocked from Station, Users, Client
// View, and Stickers — they see the tab labels but a friendly message
// replaces the content.
function isFinance()           { return hasRole('finance') && !isAdmin() && !isProductionManager() && !hasRole('store_manager'); }
// Persona: operator-only account — locked to the Station view.
function isOperator()          { return hasRole('operator') && !isAdmin() && !isProductionManager() && !hasRole('store_manager') && !hasRole('ceo'); }
// Client role is mutually exclusive with internal roles (enforced server-side
// in parseRolesInput). Presence of 'client' means the user is external and
// gets routed to the client portal instead of the main app.
function isClient()            { return hasRole('client'); }
// Per-area write capability. These read from _rolePerms (fetched once at
// boot from GET /api/role-permissions/effective, see loadEffectivePermissions())
// instead of a hardcoded role list, so a Super Admin's edit in the Access
// Register takes effect without a code change. Server enforces the same
// role_permissions table independently — see canWriteJobs(user) etc. in
// server.js — so these client checks are convenience/UI-dimming, not the
// actual security boundary, exactly as before this was made editable.
// Access Register wiring: every capability below reads its own per-button row (job_btn_* /
// inv_btn_* / user_btn_*). The server enforces the same rows; these only decide what the UI shows.
// canWriteJobs()/canWriteInventory() mean "holds Edit on ANY row of that group" so existing
// write-area styling keeps working; each button then checks its own row.
const JOB_WRITE_ROWS = ['job_btn_edit', 'job_btn_link', 'job_btn_block', 'job_btn_duplicate', 'job_btn_create_mil', 'job_btn_new_job', 'job_btn_stage_forward'];
const INV_WRITE_ROWS = ['inv_btn_stock_in', 'inv_btn_stock_out', 'inv_btn_offcut_issuance', 'inv_btn_edit', 'inv_btn_delete', 'inv_btn_add_offcut', 'inv_btn_add_patti', 'inv_btn_add_paper', 'inv_btn_add_import'];
function canWriteJobs()      { return isSuperAdmin() || JOB_WRITE_ROWS.some(k => hasPerm(k)); }
function canEditJob()        { return isSuperAdmin() || hasPerm('job_btn_edit'); }
function canLinkJob()        { return isSuperAdmin() || hasPerm('job_btn_link'); }
function canBlockJob()       { return isSuperAdmin() || hasPerm('job_btn_block'); }
function canDuplicateJob()   { return isSuperAdmin() || hasPerm('job_btn_duplicate'); }
function canCreateMil()      { return isSuperAdmin() || hasPerm('job_btn_create_mil'); }
function canNewJob()         { return isSuperAdmin() || hasPerm('job_btn_new_job'); }
function canStageForward()   { return isSuperAdmin() || hasPerm('job_btn_stage_forward'); }
// CTP / Pending Stock / Delivered moves - its own row (owner, 2026-10-26).
function canStageMoves()     { return isSuperAdmin() || hasPerm('job_btn_stage_moves'); }
function canAddPaper()       { return isSuperAdmin() || hasPerm('inv_btn_add_paper'); }
// Delivery ledger — admin, PM, or finance by default. Finance is the only
// role that can write only this narrow slice of the job while being
// otherwise read-only. Every delivery button / form uses this instead of
// canWriteJobs.
function canRecordDelivery() { return isSuperAdmin() || hasPerm('job_btn_record_delivery'); }
// Filling the Record Delivery form is a lesser right than pressing the button:
// finance types the invoicing detail, the PM records the shipment later. Anyone
// who can record can obviously also type into the form.
function canFillDeliveryDetails() {
  return isSuperAdmin() || hasPerm('job_btn_delivery_details') || canRecordDelivery();
}
function canWriteInventory() { return isSuperAdmin() || INV_WRITE_ROWS.some(k => hasPerm(k)); }
// Station is a PIN-gated shop-floor terminal. CEO gets in like everyone
// else with a PIN and sees the whole queue + update screens for that
// station — but every WRITE control inside is tagged .ceo-hide so they
// can only look, never process. Admin / PM / operator get full write
// access as before. NOTE: station_write's OWN dynamic state (see
// canProcessStationClient below) only really affects the server-side
// enforcement if edited away from its default — the .ceo-hide-based
// dimming here is not yet wired to it, so an edit to station_write in
// the Access Register changes real access before it changes what the
// Station UI visually dims. Fails safe (server still rejects), just not
// visually perfect yet.
function canRunStation()     { return isSuperAdmin() || hasPerm('station_access', 'view'); }
// Mirrors server's canProcessStation(user) — not yet wired into Station's
// own CSS dimming (see the note on canRunStation above), but available for
// any write-path that wants to ask "can I actually process, not just view."
function canProcessStationClient() { return isSuperAdmin() || hasPerm('station_write'); }
// Operator roster management (Users tab → Floor Operators section).
// Admin and production manager can add / edit / remove operators by default.
function canManageOperators() { return isSuperAdmin() || hasPerm('user_btn_operators'); }
// Generic legacy helper — kept so widely-used .ceo-hide elements + existing
// call sites don't need to change. Reads as "is this user allowed to mutate
// anything at all" (anyone holding at least one write-capable role). Now
// derived from the same two dynamic checks it always meant, instead of an
// independently hardcoded role list, so it can't drift from them.
function canWrite() { return canWriteJobs() || canWriteInventory(); }
// Anyone who can write inventory can issue stock. CEO + operator are blocked
// unless they also hold a write role. Same underlying capability as
// canWriteInventory() — kept as its own name for readability at call sites.
function canIssueStock() { return isSuperAdmin() || hasPerm('inv_btn_stock_out'); }
// Offcut-based jobs were meant to be hand-managed by the production side
// (admin + PM) too, not just the store keeper — but both offcut and
// fresh issuance actually go through the same POST /api/jobs/:id/issue-stock
// route, gated server-side by requireInventoryWriter (canWriteInventory).
// Kept as its own name for readability, but now literally the same check
// so it can never drift from it the way it used to (PM used to see this
// button and get a 403 with no warning).
function canIssueOffcutStock() { return isSuperAdmin() || hasPerm('inv_btn_offcut_issuance'); }
// Offcut issuance buttons/badges — one blue shared by Pending Stock and the
// Station's Paper Cutting screen.
const OFFCUT_BTN_STYLE = 'background:var(--bf-stockout);border-color:var(--bf-stockout-border);color:var(--bf-stockout-text);font-weight:700;';   // button family: Stock out (issuing)
// Same blue, see-through — offcut on hand is zero or short of what's needed.
const OFFCUT_BTN_DISABLED_STYLE = 'background:var(--bf-stockout);border-color:var(--bf-stockout-border);color:var(--bf-stockout-text);opacity:0.35;font-weight:700;cursor:not-allowed;box-shadow:none;';
const OFFCUT_PENDING_BADGE = '<span class="badge" style="background:#cffafe;color:#155e75;border:1px solid #67e8f9;margin-left:8px;font-weight:800;font-size:11px;letter-spacing:0.04em;padding:2px 8px;">OFFCUT</span>';
// Lighter/transparent blue — a TOP-UP: some of this offcut side was already
// issued and this covers only the remaining shortfall. Used instead of the
// solid OFFCUT_BTN_STYLE (a fresh request, nothing issued yet) on both
// Pending Stock's "Issue More" and the Station's Paper Cutting list, so the
// two cases read differently at a glance.
const OFFCUT_BTN_LIGHT_STYLE = 'background:rgba(220,38,38,0.12);border-color:rgba(220,38,38,0.45);color:#991b1b;font-weight:700;';   // button family: Stock out, light
// Patti (owner, 2026-12-12): Patti papers carry PATTI (amber), not OFFCUT.
const PATTI_PENDING_BADGE = '<span class="badge" style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;margin-left:8px;font-weight:800;font-size:11px;letter-spacing:0.04em;padding:2px 8px;">PATTI</span>';
const pendingTagBadge = (x) => isPattiItem(x) ? PATTI_PENDING_BADGE : OFFCUT_PENDING_BADGE;
const OFFCUT_TOPUP_BADGE = '<span class="badge" style="background:#cffafe;color:#155e75;border:1px solid #67e8f9;margin-left:8px;font-weight:800;font-size:11px;letter-spacing:0.04em;padding:2px 8px;">&#8593; TOP-UP</span>';
// A job counts as offcut-based when its linked inventory item is an
// offcut row. Used to swap the Issue Stock button to offcut blue on the
// Pending Stock queue.
function isOffcutJob(j) {
  if (!j || !j.inventory_item_id) return false;
  const it = inventoryAll.find(x => x.id === j.inventory_item_id);
  return !!(it && it.is_offcut);
}
// Print job card — admin / production manager / CEO by default. Store
// manager and operator don't print job cards. Display-only — there's no
// independent server enforcement of who can print (see the Access
// Register's note on this row), so editing it changes who SEES the
// button, not a real security boundary.
function canPrintJobCard() { return isSuperAdmin() || hasPerm('job_btn_print'); }
// Pretty label for the role pill / dropdowns. Falls back to the raw value for
// forward-compatibility.
function roleLabel(role) {
  return ({
    super_admin: 'Super Admin',
    admin: 'Admin',
    ceo: 'CEO',
    production_manager: 'Production Manager',
    store_manager: 'Store Manager',
    finance: 'Finance',
    operator: 'Operator',
    operator_qc: 'Operator - QC',
    operator_qa: 'Operator - QA',
    procurement: 'Procurement',
    design: 'Design',
    gate_admin: 'Gate Admin',
    client: 'Client',
    // Legacy role names that may still appear on un-migrated user rows.
    user: 'Production Manager',
    stock: 'Store Manager',
  })[role] || role;
}
// Freshly-created jobs land in status 'new' — they only surface in the
// dedicated New Jobs tab. Production Manager (or Admin) clicks Process
// to CTP on the card, which flips the status to 'pending' so the store
// keeper's Pending Stock queue picks it up.
function isNewJob(j) { return j && j.issuance_status === 'new'; }
// CTP queue — job has been processed out of New Jobs but not yet through
// plate-making. Sits between New Jobs and Pending Stock. Only the CTP
// station operator (or a PM using the Process to Printing button on the
// CTP tab card) advances it to 'pending'.
function isCtpQueue(j) { return j && j.issuance_status === 'ctp'; }
// Design before CTP (owner, 2026-12-03): a Design changed job goes to Design first - out of New Jobs, not in CTP's
// queue and not in the Store's Pending Stock until Design sends it on (design.status 'done').
function isInDesign(j) { return !!(j && j.design && typeof j.design === 'object' && j.design.status === 'in'); }
const JOB_TYPE_LABELS = { new_product: 'New product', design_change: 'Artwork changed', repeat: 'Repeat' };
function isDesignJob(j) { return !!(j && (j.job_type === 'design_change' || (j.design && typeof j.design === 'object' && j.design.status))); }
function canDesign() { return isSuperAdmin() || hasPerm('job_btn_design', 'yes'); }
// New and Design in front of the stage strip (owner, 2026-12-22: "i cant make it go back to new jobs or design"):
// New = the New Jobs list, Design = with Design. Click one to send the job back there. Pills, or the dot ribbon's dots.
function preStageStates(j) {
  const inD = isInDesign(j), isN = isNewJob(j) && !inD;
  const dSt = j && j.design && typeof j.design === 'object' ? j.design.status : '';
  return { newSt: isN ? 'active' : 'done', designSt: inD ? 'active' : (dSt === 'done' ? 'done' : 'skip') };
}
function preStagePillsHtml(j) {
  const s = preStageStates(j);
  const cls = st => st === 'active' ? (isBlocked(j) ? 's-blocked' : 's-active') : st === 'done' ? 's-done' : 's-pending';
  return `<span class="stage-pill ${cls(s.newSt)}" title="New Jobs - send back to New Jobs" onclick="moveJobToNew(${j.id})" style="cursor:pointer">New</span>`
    + `<span class="arrow">›</span><span class="stage-pill ${cls(s.designSt)}" title="${s.designSt === 'skip' ? 'Design (this job did not go to Design) - send to Design' : 'Design - send back to Design'}" onclick="moveJobToDesign(${j.id})" style="cursor:pointer">Design</span>`;   // the CTP pill brings its own arrow
}
function preStageDotsHtml(j) {
  const s = preStageStates(j);
  const cls = st => st === 'active' ? (isBlocked(j) ? 'rib-blocked' : 'rib-current') : st === 'done' ? 'rib-done' : 'rib-future';
  return `<button class="rib-dot ${cls(s.newSt)}" title="New Jobs - send back to New Jobs" onclick="moveJobToNew(${j.id})"></button>`
    + `<button class="rib-dot ${cls(s.designSt)}" title="Design - send ${s.designSt === 'skip' ? '' : 'back '}to Design" onclick="moveJobToDesign(${j.id})"></button>`;
}
function designBadgeHtml(j) { return `<span class="badge" style="background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;font-weight:800;letter-spacing:.04em;" title="With Design - artwork changed; CTP gets it when Design sends it on">DESIGN</span>`; }
// A New Job's button: Process to CTP, or Process to Design for a Design changed job; a job with Design: Design (opens
// the changes) for Design, else nothing.
function newJobActionBtnHtml(j, cls) {
  const sky = 'background:var(--bf-next);border-color:var(--bf-next-border);color:var(--bf-next-text);font-weight:700;';   // Next step family
  if (isInDesign(j)) return canDesign() ? `<button class="${cls}" style="${sky}" onclick="event.stopPropagation(); openDesignModal(${j.id})" title="${j.job_type === 'design_change' ? 'Write the artwork changes, sign' : 'Check the artwork, tick it verified'}, and send it to CTP">Send to CTP</button>` : '';
  if (!isNewJob(j) || !seeBtn('job_btn_stage_moves')) return '';
  // Both on every New Job (owner, 2026-12-22: "here should be two buttons process to design . process to ctp"): a New
  // product / Artwork changed job may go straight to CTP, a Repeat / Shade Card to Design to verify.
  return `<button class="${cls}" style="${sky}" onclick="event.stopPropagation(); processJobToCtp(${j.id}, 'design')" title="Design checks the artwork (writes the changes for Artwork changed), signs, and sends it to CTP.">Process to Design</button>`
    + `<button class="${cls}" style="${sky}" onclick="event.stopPropagation(); processJobToCtp(${j.id}, 'ctp')" title="${jobTypeGoesToDesign(j.job_type) ? 'Straight to the CTP queue, without Design. ' : ''}The CTP operator picks it up and makes plates.">Process to CTP</button>`;
}
// A CTP-queue job whose MAIN paper has not been issued yet. It shows in
// two queues at once: the CTP tab (plates being made) and the store
// keeper's Pending Stock (paper can be issued in parallel). The moment
// stock is issued the tile disappears, and when CTP finishes the job goes
// straight to Printing instead of Pending Stock (server routes by
// issued_items). issuedPrimarySheets is the same record the server reads.
function ctpAwaitingStock(j) { return isCtpQueue(j) && issuedPrimarySheets(j) <= 0; }

// Sheets already issued against the MAIN paper. issued_items rows are tagged
// with their source; rows from before that tagging existed are primary.
function issuedPrimarySheets(j) {
  const rows = (j && Array.isArray(j.issued_items)) ? j.issued_items : [];
  return rows.reduce((a, x) => a + ((x && x.source !== 'secondary' && x.source !== 'third') ? (parseFloat(x.sheets) || 0) : 0), 0);
}
// partial_pending_sheets is a SNAPSHOT: it was worked out when the last
// issuance ran and is never revisited, so it goes stale the moment the job's
// paper requirement changes. Adding a 2nd paper afterwards is exactly that -
// E-489 had 46,350 of 54,500 sheets issued (8,150 owed), then 40 packets were
// moved onto an offcut 2nd paper, leaving 50,500 on the main paper and 4,150
// genuinely owed - but the card kept asking for the old 8,150.
//
// So what is really owed is the requirement as it stands now, less what has
// already been issued - in either direction, since a requirement can be raised
// as easily as lowered. The marker is only a fallback, for a job with no
// issuance recorded against it (rows predating that tracking, or a paper that
// is not in the loaded inventory): there, recomputing would read "issued 0"
// and ask for the whole job again, so the marker stands.
function partialPendingSheets(j) {
  const raw = j && j.particulars && parseInt(j.particulars.partial_pending_sheets, 10);
  const marker = Number.isFinite(raw) && raw > 0 ? raw : 0;
  if (!marker) return 0;
  if (j.particulars.paper_waived) return j.particulars.paper_waived.main_owed_sheets === undefined ? 0 : marker;   // processed without paper (Admin): only what was raised since
  const rows = (j && Array.isArray(j.issued_items)) ? j.issued_items : [];
  if (!rows.length) return marker;                // nothing recorded to reckon from
  const need = jobFreshNeedSheets(j);
  if (!need) return marker;                       // paper not loaded - cannot recompute
  return Math.max(0, need - issuedPrimarySheets(j));
}
function isPartialIssuance(j) { return j && (j.issuance_status === 'issued' || j.issuance_status === 'ctp') && partialPendingSheets(j) > 0; }
// True when the 2nd paper was silently auto-consumed on CTP forward — the
// old offcut behaviour. Those legacy jobs owe nothing on the 2nd paper.
function secondaryInPreConsumed(j, key = 'secondary_paper') {
  const p = (j && j.particulars) || {};
  const sec = p[key];
  const pre = p.offcut_pre_consumed;
  return !!(sec && sec.inventory_item_id && pre && Array.isArray(pre.items)
    && pre.items.some(it => it && it.item_id === sec.inventory_item_id));
}
// 2nd-paper pending — sheets still owed on the secondary source, fresh or
// offcut. It's its own request in Pending Stock (offcut ones can also be
// issued by a Paper Cutting PIN at the Station), raised once CTP forwards
// the job. Mirrors secondaryOwedSheets() server-side.
// key: 'secondary_paper' (2nd paper) or 'third_paper' (3rd paper, same rules).
function secondaryPendingSheets(j, key = 'secondary_paper') {
  const sec = j && j.particulars && j.particulars[key];
  if (!sec || !sec.inventory_item_id) return 0;
  // A job in the CTP queue is issuable early - its 1st paper already is
  // (ctpAwaitingStock), so its 2nd / 3rd paper must be too, or only the 1st
  // shows in Stock Out and Pending Stock (E-1847, 2026-12-11). The server
  // keeps the job at CTP when a 2nd / 3rd paper is issued there.
  if (j.issuance_status !== 'pending' && j.issuance_status !== 'issued' && !isCtpQueue(j)) return 0;
  if (secondaryInPreConsumed(j, key)) return 0;
  const packets = parseFloat(sec.packets);
  if (!Number.isFinite(packets) || packets <= 0) return 0;
  const item = inventoryAll.find(x => x.id === sec.inventory_item_id);
  if (!item) return 0;
  const ps = packetSize(item.paper_type);
  const needSheets = Math.round(packets * ps);
  const issued = parseInt(sec.issued_sheets, 10) || 0;
  // What "process without paper" let off stays let off; paper added since is owed (owner, 2026-11-02).
  const pw = j.particulars.paper_waived;
  const wv = pw && pw[key === 'third_paper' ? 'third_owed_sheets' : 'second_owed_sheets'];
  const waived = !pw ? 0 : (wv === undefined ? Infinity : (parseFloat(wv) || 0));
  return Math.max(0, needSheets - issued - waived);
}
function thirdPendingSheets(j) { return secondaryPendingSheets(j, 'third_paper'); }
function hasSecondaryPending(j) { return secondaryPendingSheets(j) > 0 || thirdPendingSheets(j) > 0; }
// A job is "in the Pending Stock queue" if it either was never issued OR
// only some of its needed sheets have been issued so far. Partial jobs
// stay visible in the queue so the store keeper knows to keep topping up,
// even though the shop floor can already start processing them.
function isPendingIssuance(j) { return j && (j.issuance_status === 'pending' || ctpAwaitingStock(j) || isPartialIssuance(j) || hasSecondaryPending(j)); }
// In the Pending Stock queue (owner, 2026-11-26: low issuance ignored on the Jobs tab still sat in Pending Stock): a
// job there only for its low issuance leaves once that low issuance was ignored (a new shortfall brings it back);
// one waiting for another reason (not issued yet, CTP awaiting stock, a 2nd / 3rd paper owed) stays.
function invPendingQueued(j) {
  if (!isPendingIssuance(j)) return false;
  if (j.issuance_status === 'pending' || ctpAwaitingStock(j) || hasSecondaryPending(j)) return true;
  return !lowIssueIgnored(j);
}

// ── Process without paper (Admin only - owner, 2026-10-05) ──────────
// A job waiting for paper - Pending Stock, part-issued, or 2nd paper still
// owed - can be sent into production with no stock issued. The server
// stamps particulars.paper_waived; nothing is deducted. Not offered at CTP
// (plates first - the job then comes to Pending Stock) or once waived.
function canProcessWithoutPaper(j, min) {   // min 'view': may the button be drawn
  if (!j || !(isSuperAdmin() || hasPerm('job_btn_process_without_paper', min || 'yes'))) return false;
  if (j.particulars && j.particulars.paper_waived) return false;
  if (j.issuance_status === 'pending') return true;
  return j.issuance_status === 'issued' && (partialPendingSheets(j) > 0 || secondaryPendingSheets(j) > 0 || thirdPendingSheets(j) > 0);
}
function processWithoutPaperBtnHtml(j) {
  if (!canProcessWithoutPaper(j, 'view')) return '';
  return `<button class="btn btn-sm bf-next" style="font-weight:700;" onclick="event.stopPropagation(); processWithoutPaper(${j.id})" title="Admin only - start this job without issuing any paper. Nothing is deducted from stock.">Process without paper</button>`;
}
// The small mark on a job that was processed without paper.
function paperWaivedBadgeHtml(j) {
  const w = j && j.particulars && j.particulars.paper_waived;
  if (!w) return '';
  const when = w.at ? fmtDMY(localDateISO(new Date(w.at))) : '';
  return `<span class="badge" title="Processed without paper${w.by_name ? ' by ' + esc(w.by_name) : ''}${when ? ' on ' + when : ''} - no stock was issued" style="background:#ffedd5;color:#9a3412;font-weight:800;letter-spacing:0.04em;">NO PAPER</span>`;
}
async function processWithoutPaper(id) {
  const j = jobs.find(x => x.id === id);
  if (!j || !canProcessWithoutPaper(j)) return;
  const main = j.issuance_status === 'pending' ? 'all of its paper' : (partialPendingSheets(j) > 0 ? `the ${partialPendingSheets(j).toLocaleString()} sheets still owed` : '');
  const second = secondaryPendingSheets(j) > 0 ? `${secondaryPendingSheets(j).toLocaleString()} sheets of its 2nd paper` : '';
  const third = thirdPendingSheets(j) > 0 ? `${thirdPendingSheets(j).toLocaleString()} sheets of its 3rd paper` : '';
  const owed = [main, second, third].filter(Boolean).join(' and ');
  const ok = await confirmDialog({
    title: `Process Job E-${id} without paper?`,
    message: `${j.name || ''}\n\nThe job goes into production (Printing) WITHOUT issuing any paper${owed ? ' - ' + owed + ' will not be issued' : ''}. Nothing is deducted from stock and it leaves the Pending Stock queue.\n\nThis is written in the job's History. If paper should be issued later, send the job back to Pending Stock.`,
    confirmText: 'Process without paper',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const updated = await api('POST', `/api/jobs/${id}/process-without-paper`);
    const ix = jobs.findIndex(x => x.id === id);
    if (ix >= 0) jobs[ix] = updated;
    render();
    notify(`Job E-${id} processed without paper`);
  } catch (e) {
    notify('Error: ' + e.message);
  }
  showSaving(false);
}

// Packets top-up helpers. An issued job may have extra packets requested
// after issuance; each entry lives in particulars.packets_topups with a
// status of pending/approved/rejected. Original packets stay in
// particulars.quantity_of_packets — approved top-ups add to it visually.
function packetTopups(j)          { const arr = (j && j.particulars && j.particulars.packets_topups) || []; return Array.isArray(arr) ? arr : []; }
// Over-issuance pending decision — set by the server when the store
// keeper issues more sheets than the job needed. PM picks Use / Offcut
// / Send Back from a banner on the job tile (see decideOverIssue).
function overIssuePending(j)      { return j && j.particulars && j.particulars.over_issue_pending; }
function hasOverIssuePending(j)   { return !!overIssuePending(j); }
// Yellow warning banner shown on the job tile when a PM decision is
// still owed on an over-issuance. Everyone in the app sees the banner
// (CEO, store keeper, finance, operators, admin, PM) so it's clear a
// decision is pending — but only admin / PM see the action buttons.
// Everyone else sees a "waiting for PM" line. Never rendered on the
// external client portal (leaked internal ledger detail).
function overIssueBannerHtml(j) {
  const p = overIssuePending(j);
  if (!p) return '';
  const pkts = p.total_packets;
  const pktsStr = (typeof pkts === 'number')
    ? (Number.isInteger(pkts) ? pkts.toString() : pkts.toFixed(2))
    : String(pkts || '');
  const unit = p.unit || 'packets';
  const challan = p.challan_no ? ` · challan ${esc(p.challan_no)}` : '';
  const canDecide = seeBtn('job_btn_over_issue');
  // Ignore: Super Admin only, in the Super Admin black (owner, 2026-10-13).
  const ignoreBtn = seeBtn('job_btn_over_issue_ignore')
    ? `<button class="btn btn-sm bf-normal" style="font-weight:700;" data-acc="job_btn_over_issue_ignore" onclick="decideOverIssue(${j.id}, 'ignore')" title="Super Admin: clear this without moving any stock or adding to the job - e.g. the offcut was already entered by hand.">Ignore</button>`
    : '';
  const actions = (canDecide || ignoreBtn)
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">${canDecide ? `
        <button class="btn btn-sm bf-stockin" style="font-weight:700;" data-acc="job_btn_over_issue" onclick="decideOverIssue(${j.id}, 'use')" title="The extras become part of this job's paper - added to its packets. No stock moves: the sheets already went out to this job.">Use in job</button>
        <button class="btn btn-sm bf-next" style="font-weight:700;" data-acc="job_btn_over_issue" onclick="decideOverIssue(${j.id}, 'offcut')" title="The extras go to the Offcut queue tagged OFFCUT - the store accepts them (Stock In), or the PM issues them to another job.">Send as Offcut</button>
        <button class="btn btn-sm bf-next" style="font-weight:700;" data-acc="job_btn_over_issue" onclick="decideOverIssue(${j.id}, 'return')" title="The extras go to the Offcut / Returns queue as a return - the store accepts them back into the same paper (Returns report), or the PM issues them to another job.">Send to Store</button>
        ` : ''}${ignoreBtn}
      </div>`
    : `<div style="font-size:11px;color:#9f1239;font-style:italic;">Waiting for Admin / Production Manager to decide (Use in job · Send as Offcut · Send to Store).</div>`;
  return `<div class="over-issue-banner" style="background:#ffe4e6;border:1px solid #fda4af;border-radius:8px;padding:8px 10px;font-size:12px;color:#9f1239;margin:6px 0;">
    <div style="font-weight:700;margin-bottom:6px;">&#9888; Over-issued <b>${esc(pktsStr)} ${esc(unit)}</b>${challan} — pending decision:</div>
    ${(p.reason === 'packets-lowered' || p.reason === 'found-in-check') && p.issued_sheets != null
      ? `<div style="margin:-2px 0 6px;font-size:11.5px;">Quantity of Packets was lowered after the paper went out: <b>${Number(p.issued_sheets).toLocaleString()}</b> sheets were issued, the job now needs <b>${Number(p.needed_sheets).toLocaleString()}</b>. <i>Send as Offcut</i> or <i>Send to Store</i> sends the extra to the Offcut queue.</div>`
      : ''}
    ${actions}
  </div>`;
}
// Yellow "low-issuance" banner shown on the job tile when the store
// keeper issued less than the job needed (partial). Same visual style
// as overIssueBannerHtml so the two related states — low or over —
// share one banner language on the tile. Owner ask: make the leftover
// count more prominent than the small "Requires More Stock" pill.
function partialIssueBannerHtml(j) {
  const remaining = (typeof partialPendingSheets === 'function') ? partialPendingSheets(j) : 0;
  if (!remaining || remaining <= 0) return '';
  const invIt = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const ps    = invIt ? packetSize(invIt.paper_type) : 100;
  const unit  = invIt ? packetUnitLabel(invIt.paper_type).toLowerCase() : 'packets';
  const pkts  = ps ? (remaining / ps) : 0;
  const pktsStr = Number.isInteger(pkts) ? String(pkts) : (+pkts.toFixed(2)).toString();
  // No Issue More button on the job tile — the action lives on the
  // Pending Stock queue where the store keeper works. Owner ask: keep
  // this banner informational only, redirecting the eye to Pending
  // Stock instead of offering a duplicate action from Jobs.
  return `<div class="partial-issue-banner" style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:8px 10px;font-size:12px;color:#78350f;margin:6px 0;">
    <div style="font-weight:700;">&#9888; Low issuance &mdash; still needs <b>${pktsStr} ${unit}</b> (${remaining.toLocaleString()} sheets). Store keeper can Issue More from Pending Stock.</div>
  </div>`;
}
// Low issuance as a small chip under the tile's buttons (owner, 2026-11-18) - the full text on hover.
function lowIssueSheets(j) { try { return (typeof partialPendingSheets === 'function' ? partialPendingSheets(j) : 0) || 0; } catch (e) { return 0; } }
// Ignored on the tile (owner, 2026-11-19): for the shortfall it had then - a new shortfall shows again.
function lowIssueIgnored(j) {
  const g = j && j.warn_ignored && j.warn_ignored.low_issue;
  return !!g && String(g.sig) === String(lowIssueSheets(j));
}
function lowIssueActive(j) { return lowIssueSheets(j) > 0 && !lowIssueIgnored(j); }
function lowIssueText(j) {
  const remaining = lowIssueSheets(j);
  const invIt = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const ps = invIt ? packetSize(invIt.paper_type) : 100;
  const unit = invIt ? packetUnitLabel(invIt.paper_type).toLowerCase() : 'packets';
  return { pkts: ps ? +(remaining / ps).toFixed(2) : 0, unit, remaining };
}
function openLowIssue(id) {
  const j = (jobs || []).find(x => x && x.id === id);
  if (!j || !(lowIssueSheets(j) > 0)) return;
  const t = lowIssueText(j);
  const can = isSuperAdmin() || hasPerm('job_btn_low_issue_ignore');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:380px;">
    <div style="font-weight:800;color:#92400e;font-size:15px;margin-bottom:2px;">&#9888; Low issuance</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">E-${j.id} &middot; ${esc(j.name || '')}</div>
    <div style="font-size:14px;line-height:1.45;padding:8px 10px;background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;">This job still needs <b>${t.pkts} ${esc(t.unit)}</b> (${t.remaining.toLocaleString()} sheets). Store keeper can Issue More from Pending Stock.</div>
    <div class="modal-actions">
      ${seeBtn('job_btn_low_issue_ignore') ? `<button class="btn" data-acc="job_btn_low_issue_ignore" ${can ? '' : 'disabled'} onclick="ignoreLowIssue(${j.id})" title="Hide this sign - it comes back if the shortfall changes">Ignore</button>` : ''}
      <button class="btn btn-primary" onclick="closeModal()">OK</button>
    </div>
  </div>`);
}
async function ignoreLowIssue(id) {
  const j = (jobs || []).find(x => x && x.id === id);
  if (!j) { closeModal(); return; }
  const t = lowIssueText(j);
  try {
    const upd = await api('POST', `/api/jobs/${id}/warning-ignore`, { rule: 'low_issue', sig: String(t.remaining), label: `Low issuance: still needs ${t.pkts} ${t.unit} (${t.remaining} sheets)` });
    const i = jobs.findIndex(y => y && y.id === id);
    if (i >= 0 && upd) jobs[i] = { ...jobs[i], ...upd };
    notify('Low issuance ignored');
  } catch (e) { notify('Error: ' + e.message); return; }
  closeModal();
  renderJobs();
}
function lowIssueChipHtml(j) {
  const remaining = lowIssueSheets(j);
  if (!(remaining > 0) || lowIssueIgnored(j)) return '';
  const invIt = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const ps = invIt ? packetSize(invIt.paper_type) : 100;
  const unit = invIt ? packetUnitLabel(invIt.paper_type).toLowerCase() : 'packets';
  const pkts = ps ? +(remaining / ps).toFixed(2) : 0;
  return `<button type="button" class="li-chip" onclick="event.stopPropagation(); openLowIssue(${j.id})" title="Low issuance - still needs ${pkts} ${unit} (${remaining.toLocaleString()} sheets). Click for Ignore.">Low issuance &middot; ${pkts} ${unit}</button>`;
}
// Job warnings (owner, 2026-11-18): six checks, each its own small red sign; click = the reason + Ignore.
// Jobs still running, and delivered ones for 30 days after delivery. Not shade cards.
const JW_SVG = '<svg viewBox="0 0 24 22" width="17" height="15" aria-hidden="true"><path d="M12 1.6 L22.8 20.4 H1.2 Z" fill="#fff" stroke="#e10600" stroke-width="2.6" stroke-linejoin="round"/><rect x="10.8" y="7" width="2.4" height="7.6" rx="1.2" fill="#111"/><circle cx="12" cy="17.4" r="1.45" fill="#111"/></svg>';
// Only jobs created from 19 Nov 2026 - not the old data (owner, 2026-11-18). Not shade cards.
const JOB_WARN_SINCE = Date.parse('2026-11-19T00:00:00+05:00');
function jobWarnInScope(j) {
  if (!j || j.deleted_at || isProofJob(j)) return false;
  if (j.stock_group_name || j.group_job_id) return true;   // MIL jobs: every one, old ones too (owner, 2026-11-20)
  const c = Date.parse(j.created_at || '');
  return isFinite(c) && c >= JOB_WARN_SINCE;
}
// Delivered but no Ready qty (owner, 2026-11-20): every OPEN job, whatever its date - not only jobs from 19 Nov.
// A delivery went out and nobody wrote how many were made (MIL E-419 / E-420 stayed partial against their unit cartons).
function jobWarnDeliveredNoReady(j) {
  if (!j || j.deleted_at || isProofJob(j) || isDone(j)) return null;
  const del = totalDeliveredCartons(j) || 0;
  if (!(del > 0) || readyCartonsTotal(j) > 0) return null;
  return { key: 'deliv_no_ready', tag: 'READY', title: 'Delivered, but no Ready qty',
    text: `${del.toLocaleString()} cartons were delivered, but Ready to Delivery Qty is empty. Write the Ready qty on the job card (green arrow).`, sig: String(del) };
}
// The warnings the job's figures show right now.
function jobWarnDetect(j) {
  const anyDate = jobWarnDeliveredNoReady(j);
  if (!jobWarnInScope(j)) return anyDate ? [anyDate] : [];
  const num = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  const rowSum = r => !r ? 0 : (Array.isArray(r.entries) && r.entries.length ? r.entries.reduce((x, e) => x + num(e && e.qty), 0) : String(r.quantity || '').split('|').reduce((x, v) => x + num(v), 0));
  const f = n => (+(+n).toFixed(2)).toLocaleString();
  const si = j.stage_index || 0;
  const po = num(j.qty), uc = num(j.cartonqty), sheets = num(j.sheets);
  const ready = readyCartonsTotal(j) || 0;
  const mil = !!(j.stock_group_name || j.group_job_id);
  const isLabel = (typeof saleReportTabFor === 'function' ? saleReportTabFor(j) : '') === 'labels';
  const out = [];
  // 1 - Printed UC below the PO qty (not MIL sub jobs - their PO is the group's)
  if (!mil && po > 0 && uc > 0 && uc < po) out.push({ key: 'uc_po', tag: 'UC<PO', title: 'Printed UC less than PO',
    text: `Printed UC is ${f(uc)}, PO qty is ${f(po)}. That is ${f(po - uc)} short.`, sig: uc + '|' + po });
  // 2 - wastage in minus, said as what it is (owner, 2026-12-28: "the wording should change. its confusing"): Ready /
  // delivered more than the printed UC - that many UC extra over the printed UC.
  let w = null; try { w = jobShipmentFigures(j).jobWastageAll; } catch (e) { w = null; }
  if (w !== null && isFinite(w) && w < 0) out.push({ key: 'neg_waste', tag: 'UC+', title: 'Extra over printed UC',
    text: `Ready / delivered is ${f(-w)} UC more than the printed UC${uc > 0 ? ' (' + f(uc) + ')' : ''}. Check the Printed UC Qty and the Ready qty.`, sig: String(Math.round(w)) });
  // 3 - printed sheets + printed waste below the job's sheets
  const printed = stageDoneQty(j, 1), pWaste = rowSum((j.particulars || {}).printed_waste_sheets);
  if (si > 1 && printed > 0 && sheets > 0 && printed + pWaste < sheets) out.push({ key: 'print_sheets', tag: 'SHEETS', title: 'Printed sheets less than job sheets',
    text: `Printing entered ${f(printed)} sheets + ${f(pWaste)} waste = ${f(printed + pWaste)}. The job has ${f(sheets)} sheets.`, sig: printed + '|' + pWaste + '|' + sheets });
  // 4 - Ready to Delivery Qty empty once the job is at Ready
  if (si >= 6 && !(ready > 0)) out.push({ key: 'ready_empty', tag: 'READY', title: 'Ready qty empty',
    text: 'Ready to Delivery Qty is empty on the job card.', sig: '0' });
  // 5 - Ready more than printed UC (not again when "Extra over printed UC" above already says it)
  if (ready > 0 && uc > 0 && ready > uc && !out.some(x => x.key === 'neg_waste')) out.push({ key: 'ready_uc', tag: 'R>UC', title: 'Ready more than printed UC',
    text: `Ready qty is ${f(ready)}, more than printed UC ${f(uc)}.`, sig: ready + '|' + uc });
  // 6 - a stage the job went past with no operator entry. Labels: printed / coated, then straight to Ready - no
  // Die Cutting, Sorting or Pasting. Coatings: one entry for each coating on the job (none planned = nothing to enter).
  // A stage skipped on purpose doesn't count.
  const missing = [];
  for (const st of [1, 2, 3, 4, 5]) {
    if (!(si > st)) continue;
    if (isLabel && st >= 3) continue;
    if (/^skipped/i.test(String((j.stages && j.stages[st] && j.stages[st].notes) || ''))) continue;
    if (st === 2) {
      const planned = Array.isArray(j.coatings) ? j.coatings.filter(Boolean) : [];
      if (!planned.length) continue;
      let pend = planned;
      try { pend = jobCoatingsState(j).pending; } catch (e) { pend = planned; }
      // Sheets entered for it on the job card (or its green dot) are its entry too (owner, 2026-12-23).
      pend = pend.filter(c => {
        const sec = coatSectionOf(c);
        return !(sec && coatEntriesOf((j.particulars || {})[sec.sheets]).some(e => e && e.finish === c && parseQtyMult(e.qty || '').total > 0));
      });
      if (pend.length) missing.push(pend.length === planned.length && planned.length === 1 ? STAGES[2] + ' (' + planned[0] + ')' : STAGES[2] + ' (' + pend.join(', ') + ')');
      continue;
    }
    if (!(stageDoneQty(j, st) > 0)) missing.push(STAGES[st]);
  }
  if (missing.length) out.push({ key: 'no_entry', tag: 'ENTRY', title: 'Operator entry missing',
    text: `No operator entry for ${missing.join(', ')}.`, sig: missing.join(',') });
  if (anyDate && !out.some(x => x.key === 'ready_empty')) out.push(anyDate);   // one READY sign, not two
  return out;
}
// What the tile shows: the warnings the job's figures show right now. Once the figures are put right the sign goes off
// by itself (owner, 2026-11-23 - it used to stay until someone pressed Ignore). Ignored = hidden for the figures it had.
function jobWarnings(j) {
  if (!jobWarnInScope(j) && !jobWarnDeliveredNoReady(j)) return [];
  const ign = (j.warn_ignored && typeof j.warn_ignored === 'object') ? j.warn_ignored : {};
  const raised = (j.warn_raised && typeof j.warn_raised === 'object') ? j.warn_raised : {};
  const isIgn = (k, sig) => ign[k] && String(ign[k].sig) === String(sig);
  const now = jobWarnDetect(j).filter(x => !isIgn(x.key, x.sig));
  jobWarnSave(j, now, raised);
  return now.map(x => ({ ...x, at: raised[x.key] && String(raised[x.key].sig) === String(x.sig) ? raised[x.key].at : null }));
}
// Saves each new warning on the job once (it stays until ignored).
const _jobWarnSent = new Set();
function jobWarnSave(j, now, raised) {
  const fresh = now.filter(x => !(raised[x.key] && String(raised[x.key].sig) === String(x.sig)) && !_jobWarnSent.has(j.id + ':' + x.key + ':' + x.sig));
  if (!fresh.length) return;
  fresh.forEach(x => _jobWarnSent.add(j.id + ':' + x.key + ':' + x.sig));
  setTimeout(async () => {
    try {
      const r = await api('POST', `/api/jobs/${j.id}/warning-raise`, { warnings: fresh.map(x => ({ rule: x.key, sig: x.sig, tag: x.tag, title: x.title, text: x.text })) });
      const i = (jobs || []).findIndex(y => y && y.id === j.id);
      if (i >= 0 && r && r.warn_raised) jobs[i] = { ...jobs[i], warn_raised: r.warn_raised };   // no redraw - what shows is the same
    } catch (e) { fresh.forEach(x => _jobWarnSent.delete(j.id + ':' + x.key + ':' + x.sig)); }
  }, 0);
}
// Missing quantity check (owner, 2026-12-14). What the job should have made from what was issued:
//   expected = (issued sheets - printing, coating, embellishment and die cutting waste sheets) x ups
//              - sorting and pasting waste (cartons)
//   missing  = expected - Ready qty (or delivered, if more).
// E-1425: (4,000 - 110 - 5 - 2) x 8 - (300 + 10) = 30,754 expected; 30,350 ready = 404 missing, about 50 sheets.
// Issued sheets = the job card's Sheets Qty plus approved top-ups. Shown once the job is at Ready or later.
function jobMissingQty(j) {
  if (!j || j.deleted_at || isProofJob(j)) return null;
  if ((j.stage_index || 0) < 6) return null;
  const num = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  const ups = parseFloat(j.ups) || 0, cardSheets = num(j.sheets);
  if (!(ups > 0) || !(cardSheets > 0)) return null;
  const good = Math.max(readyCartonsTotal(j) || 0, totalDeliveredCartons(j) || 0);
  if (!(good > 0)) return null;
  let topupSheets = 0;
  try {
    const pk = num((j.particulars || {}).quantity_of_packets);
    const add = packetTopupsApproved(j).reduce((a, t) => a + num(t.qty), 0);
    if (pk > 0 && add > 0) topupSheets = Math.round(cardSheets / pk * add);
  } catch (e) { topupSheets = 0; }
  const p = j.particulars || {};
  const rowSum = r => !r ? 0 : (Array.isArray(r.entries) && r.entries.length ? r.entries.reduce((x, e) => x + num(e && e.qty), 0) : String(r.quantity || '').split('|').reduce((x, v) => x + num(v), 0));
  const w = {
    print: rowSum(p.printed_waste_sheets), coat: rowSum(p.uv_waste_sheets), emb: rowSum(p[EMBELLISH_WASTE_KEY]),
    die: rowSum(p.die_cutting_waste), sort: rowSum(p.sorted_cartons_waste), paste: rowSum(p.pasting_waste_qty),
  };
  const issued = cardSheets + topupSheets;
  const wasteSheets = w.print + w.coat + w.emb + w.die;
  const wasteUnits = w.sort + w.paste;
  const expected = (issued - wasteSheets) * ups - wasteUnits;
  const missing = expected - good;
  return { ups, cardSheets, topupSheets, issued, w, wasteSheets, wasteUnits, expected, good,
    ready: readyCartonsTotal(j) || 0, delivered: totalDeliveredCartons(j) || 0,
    missing, missingSheets: missing / ups, state: missing >= ups ? 'miss' : (missing <= -ups ? 'extra' : 'ok') };
}
// Unrecorded / missing qty with the sheets it comes to (owner, 2026-12-14): "200 (25 sheets)" - sheets = UPs / ups.
function mqSheetsTxt(sh) {
  const a = Math.abs(+sh || 0);
  if (!a) return '';
  return ` (${(a >= 10 ? Math.round(a) : +a.toFixed(1)).toLocaleString()} sheet${a === 1 ? '' : 's'})`;
}
function missingQtyChipHtml(j) {
  let m = null; try { m = jobMissingQty(j); } catch (e) { m = null; }
  if (!m) return '';
  const n = v => Math.round(v).toLocaleString();
  const sh = Math.abs(m.missingSheets);
  const shTxt = (sh >= 10 ? Math.round(sh) : +sh.toFixed(1)).toLocaleString();
  // Against the paper (owner, 2026-12-28): what the issued sheets can make after the recorded wastage - not the printed UC.
  const txt = m.state === 'miss' ? `Missing ${n(m.missing)} &middot; ~${shTxt} sheets`
    : m.state === 'extra' ? `Extra ${n(-m.missing)} over paper &middot; ~${shTxt} sheets` : '&#10003; Qty matches';
  return `<button type="button" class="mq-chip mq-${m.state}" onclick="event.stopPropagation(); openMissingQty(${j.id})" title="The issued sheets, less the recorded wastage, can make ${n(m.expected)}; Ready / delivered is ${n(m.good)}. Click for the working.">${txt}</button>`;
}
function openMissingQty(id) {
  const j = (jobs || []).find(x => x && x.id === id);
  const m = j && jobMissingQty(j);
  if (!m) return;
  const n = v => (+(+v).toFixed(2)).toLocaleString();
  const row = (a, b, st) => `<tr><td style="padding:3px 8px 3px 0;${st || ''}">${a}</td><td style="padding:3px 0;text-align:right;white-space:nowrap;${st || ''}">${b}</td></tr>`;
  const head = m.state === 'miss' ? ['#991b1b', `${n(m.missing)} missing (about ${n(+m.missingSheets.toFixed(1))} sheets)`]
    : m.state === 'extra' ? ['#78350f', `${n(-m.missing)} more than the paper can make (about ${n(+(-m.missingSheets).toFixed(1))} sheets) - the printed sheets or some wastage may be written too high`]
    : ['#166534', 'Ready / delivered matches the record (within one sheet)'];
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <div style="font-weight:800;font-size:15px;">Quantity check</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">E-${j.id} &middot; ${esc(j.name || '')}</div>
    <table style="width:100%;font-size:13.5px;border-collapse:collapse;">
      ${row('Issued sheets' + (m.topupSheets ? ` <span style="color:var(--text2);font-size:12px;">(${n(m.cardSheets)} + ${n(m.topupSheets)} topped up)</span>` : ''), n(m.issued), 'font-weight:700;')}
      ${row('&minus; Printing waste', n(m.w.print))}
      ${row('&minus; Coating waste', n(m.w.coat))}
      ${m.w.emb ? row('&minus; Embellishment waste', n(m.w.emb)) : ''}
      ${row('&minus; Die cutting waste', n(m.w.die))}
      ${row('= Good sheets', n(m.issued - m.wasteSheets), 'font-weight:700;border-top:1px solid var(--border);')}
      ${row('&times; Ups', n(m.ups))}
      ${row('= Cartons from sheets', n((m.issued - m.wasteSheets) * m.ups), 'font-weight:700;border-top:1px solid var(--border);')}
      ${row('&minus; Sorting waste', n(m.w.sort))}
      ${row('&minus; Pasting waste', n(m.w.paste))}
      ${row('= Expected', n(m.expected), 'font-weight:800;border-top:1px solid var(--border);')}
      ${row(m.delivered > m.ready ? 'Delivered' : 'Ready to Delivery Qty', n(m.good), 'font-weight:800;')}
    </table>
    <div style="margin-top:10px;padding:8px 10px;border-radius:8px;font-weight:800;color:${head[0]};background:${m.state === 'miss' ? '#fef2f2' : m.state === 'extra' ? '#fffbeb' : '#f0fdf4'};">${head[1]}</div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal(); openEdit(${j.id})">Open job card</button>
      <button class="btn btn-primary" onclick="closeModal()">OK</button>
    </div>
  </div>`);
}
function jobChipsHtml(j) {
  const warns = jobWarnings(j);
  const chips = lowIssueChipHtml(j) + missingQtyChipHtml(j) + warns.map(x => `<button type="button" class="jw-chip" onclick="event.stopPropagation(); openJobWarning(${j.id}, '${x.key}')" title="${esc(x.title)} - click for the reason">${JW_SVG}<span>${esc(x.tag)}</span></button>`).join('');
  return chips ? `<div class="job-chips">${chips}</div>` : '';
}
// MIL group tile (owner, 2026-11-20): one sign per job of the group that has a problem - "E-797 · ENTRY". Click =
// that job's reason (or the list, when it has more than one).
function groupChipsHtml(groupJobs) {
  const chips = (groupJobs || []).map(j => {
    let warns = [];
    try { warns = jobWarnings(j); } catch (e) { warns = []; }
    if (!warns.length) return '';
    const tags = [...new Set(warns.map(x => x.tag))].join(' · ');
    const click = warns.length === 1 ? `openJobWarning(${j.id}, '${warns[0].key}')` : `openGroupJobWarnings(${j.id})`;
    return `<button type="button" class="jw-chip jw-chip-grp" onclick="event.stopPropagation(); ${click}" title="E-${j.id}: ${esc(warns.map(x => x.title).join(', '))} - click for the reason">${JW_SVG}<span>E-${j.id} · ${esc(tags)}</span></button>`;
  }).join('');
  return chips ? `<div class="job-chips">${chips}</div>` : '';
}
function openGroupJobWarnings(id) {
  const j = (jobs || []).find(x => x && x.id === id);
  const warns = j ? jobWarnings(j) : [];
  if (!warns.length) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">${JW_SVG.replace('width="17" height="15"', 'width="34" height="30"')}<div><div style="font-weight:800;color:#e10600;font-size:15px;">${warns.length} problems on this job</div><div style="font-size:12px;color:var(--text2);">E-${j.id} &middot; ${esc(j.name || '')}</div></div></div>
    <div style="display:flex;flex-direction:column;gap:6px;">${warns.map(x => `<button type="button" class="row-hover-red" onclick="closeModal(); openJobWarning(${j.id}, '${x.key}')" style="text-align:left;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:8px 10px;cursor:pointer;font-family:inherit;font-size:13px;"><b style="color:#e10600;">${esc(x.tag)}</b> &middot; ${esc(x.title)}<div style="font-size:12px;color:var(--text2);margin-top:2px;">${esc(x.text)}</div></button>`).join('')}</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal(); openEdit(${j.id})">Open job card</button><button class="btn btn-primary" onclick="closeModal()">OK</button></div>
  </div>`);
}
function openJobWarning(id, key) {
  const j = (jobs || []).find(x => x && x.id === id);
  const x = j && jobWarnings(j).find(w => w.key === key);
  if (!x) return;
  const canIgnore = isSuperAdmin() || hasPerm('job_btn_warning_ignore');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:380px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">${JW_SVG.replace('width="17" height="15"', 'width="34" height="30"')}<div><div style="font-weight:800;color:#e10600;font-size:15px;">${esc(x.title)}</div><div style="font-size:12px;color:var(--text2);">E-${j.id} &middot; ${esc(j.name || '')}</div></div></div>
    <div style="font-size:14px;line-height:1.45;padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">${esc(x.text)}</div>
    ${x.at ? `<div style="font-size:11.5px;color:var(--text2);margin-top:4px;">Found on ${esc(fmtDMYT12(x.at))}</div>` : ''}
    <div class="modal-actions">
      ${seeBtn('job_btn_warning_ignore') ? `<button class="btn" data-acc="job_btn_warning_ignore" ${canIgnore ? '' : 'disabled'} onclick="ignoreJobWarning(${j.id}, '${x.key}')" title="Hide this warning on this job, with a reason (it goes on the job card's Comments) - it comes back if the figures change">Ignore</button>` : ''}
      <button class="btn" onclick="closeModal(); openEdit(${j.id})">Open job card</button>
      <button class="btn btn-primary" onclick="closeModal()">OK</button>
    </div>
  </div>`);
}
async function ignoreJobWarning(id, key) {
  const j = (jobs || []).find(x => x && x.id === id);
  const x = j && jobWarnings(j).find(w => w.key === key);
  if (!x) { closeModal(); return; }
  // Only with a reason - it goes on the job card's Comments (owner, 2026-12-28). Empty: asked again; Cancel: not ignored.
  closeModal();
  let reason = '', msg = `${x.title}: ${x.text}\n\nWhy is this warning OK on E-${id}? It is added to the job card's Comments.`;
  for (;;) {
    const r = await promptDialog({ title: 'Reason to ignore', message: msg, placeholder: 'e.g. Extra cartons from the last run - checked by PM', confirmText: 'Ignore', cancelText: 'Cancel' });
    if (r === null || r === undefined) return;
    reason = String(r).replace(/\s+/g, ' ').trim();
    if (reason.length >= 3) break;
    msg = `Write the reason - the warning can not be ignored without one.\n\n${x.title}: ${x.text}`;
  }
  try {
    const upd = await api('POST', `/api/jobs/${id}/warning-ignore`, { rule: key, sig: x.sig, label: x.title + ': ' + x.text, title: x.title, reason });
    const i = jobs.findIndex(y => y && y.id === id);
    if (i >= 0 && upd) jobs[i] = { ...jobs[i], ...upd };
    notify('Warning ignored - the reason is on the job card');
  } catch (e) { notify('Error: ' + e.message); return; }
  renderJobs();
  try { renderWarnNoti(); } catch (e) { /* the Warnings panel follows */ }
}
// A top-up's paper (owner, 2026-10-31): t.paper names the 2nd / 3rd paper; none = the main paper.
const TOPUP_ORD = { secondary_paper: '2nd', third_paper: '3rd' };
function topupItem(j, t) {
  const ref = t && t.paper ? (j.particulars || {})[t.paper] : j;
  const id = ref && ref.inventory_item_id;
  return id ? inventoryAll.find(i => i.id === id) || null : null;
}
function topupOrd(t) { return t && t.paper ? TOPUP_ORD[t.paper] + ' paper' : '1st paper'; }
function packetTopupsPending(j)   { return packetTopups(j).filter(t => t.status === 'pending'); }
// Approved top-ups still shown apart - one in the packets already (in_packets, owner 2026-11-26: 774 + 90 = 864 in the
// box) is not added again anywhere.
function packetTopupsApproved(j)  { return packetTopups(j).filter(t => t.status === 'approved' && !t.in_packets); }
// The job card's green "with top-up" lines: per paper, the box's figure plus its approved top-ups - "864 packets
// (774 + 90 topped up)" and the same for its sheets. Nothing when no top-up was approved.
function jcTopupTotals(j, p1, s1, p2, s2, p3, s3) {
  const by = { '': 0, secondary_paper: 0, third_paper: 0 };
  for (const t of packetTopupsApproved(j)) { const k = t.paper || ''; if (k in by) by[k] += parseFloat(t.qty) || 0; }
  const papers = [['', p1, s1, '1st'], ['secondary_paper', p2, s2, '2nd'], ['third_paper', p3, s3, '3rd']].filter(x => by[x[0]] > 0);
  if (!papers.length) return { packets: '', sheets: '' };
  const many = papers.length > 1 || by.secondary_paper > 0 || by.third_paper > 0;
  const n = v => (+(+v).toFixed(2)).toLocaleString();
  const line = t => `<div style="color:#166534;font-weight:800;font-size:13px;margin-top:3px;">${t}</div>`;
  const pk = [], sh = [];
  for (const [k, p, sv, ord] of papers) {
    const add = by[k], lead = many ? ord + ': ' : '';
    pk.push(line(`${lead}${n(p + add)} packets <span style="font-weight:600;font-size:11.5px;">(${n(p)} + ${n(add)} topped up)</span>`));
    if (p > 0 && sv > 0) { const addSh = Math.round(sv / p * add); sh.push(line(`${lead}${n(sv + addSh)} <span style="font-weight:600;font-size:11.5px;">(+${n(addSh)} topped up)</span>`)); }
  }
  return { packets: pk.join(''), sheets: sh.join('') };
}
function hasPendingPacketTopup(j) { return packetTopupsPending(j).length > 0; }
// Packets display for UI: original + approved1 + approved2 ... (same "+"
// convention as the 2nd-paper primary+secondary split). Returns just the
// original if no approved top-ups. Non-numeric parts are tolerated
// (returned verbatim) so hand-typed values like "10+5" don't crash.
function packetsDisplay(j) {
  const base = (j && j.particulars && j.particulars.quantity_of_packets) || '';
  const parts = [String(base).trim()].filter(Boolean);
  packetTopupsApproved(j).forEach(t => parts.push(String(t.qty)));
  return parts.length ? parts.join(' + ') : '';
}

function showLogin(errorMsg) {
  document.getElementById('login-screen').style.display = 'flex';
  document.querySelector('.topbar').style.display = 'none';
  document.getElementById('jobs-mode').style.display = 'none';
  document.getElementById('inventory-mode').style.display = 'none';
  document.getElementById('users-mode').style.display = 'none';
  const clientMode = document.getElementById('client-mode');
  if (clientMode) clientMode.style.display = 'none';
  document.body.classList.remove('role-client');
  const err = document.getElementById('login-error');
  if (errorMsg) { err.textContent = errorMsg; err.style.display = 'block'; }
  else { err.style.display = 'none'; }
  setupGoogleSignIn();
}
function hideLogin() {
  document.getElementById('login-screen').style.display = 'none';
  document.querySelector('.topbar').style.display = 'flex';
}
// Client portal shell — hide every internal mode div, keep the topbar
// visible (CSS hides the mode-switch buttons for role-client), show
// the client-mode div and body class. Called after sign-in when the
// user's role is 'client'; NOT called otherwise.
function showClientPortal() {
  document.getElementById('login-screen').style.display = 'none';
  document.querySelector('.topbar').style.display = 'flex';
  const modes = ['jobs-mode','inventory-mode','stickers-mode','users-mode','station-mode'];
  modes.forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
  const cm = document.getElementById('client-mode');
  if (cm) cm.style.display = 'block';
  document.body.classList.add('role-client');
  renderClientHero('client-portal-hero', {
    tools: ['client-portal-subtabs'],
    filterId: 'client-portal-filter',
    filterValue: clientPortalFilter,
    onInputHandler: 'onClientPortalSearch',
  });
  // A client lands on the 3D Factory (owner, 2026-10-26).
  if (!showClientPortal.landed) { showClientPortal.landed = true; setClientSubTab('client-portal', 'animation'); }
}
// Inject the "not for your role" placeholder into each finance-blocked
// mode div (once, idempotent). CSS toggles between the message and the
// real content based on body.role-finance. Non-finance users never see
// these overlays because the .role-block-msg class stays display:none.
function ensureRoleBlockMessages() {
  const blocked = [
    { id: 'station-mode', title: 'Station is view-only for your role',
      sub: 'The shop-floor terminal is limited to production users. Your role can view records and reports in Jobs, Inventory, and Reports. Ask an administrator if you need station access.' },
    { id: 'users-mode', title: 'User management is not available for your role',
      sub: 'Managing users, roles, and the activity log is limited to administrators. Ask an administrator if you need edit access.' },
    { id: 'client-view-mode', title: 'Client View is not available for your role',
      sub: 'The client-facing preview is limited to admin, production manager, and CEO roles. Ask an administrator if you need access.' },
    { id: 'stickers-mode', title: 'Stickers is not available for your role',
      sub: 'Job card stickers are printed by production users. Ask an administrator if you need access.' },
  ];
  for (const b of blocked) {
    const el = document.getElementById(b.id);
    if (!el || el.querySelector(':scope > .role-block-msg')) continue;
    const msg = document.createElement('div');
    msg.className = 'role-block-msg';
    msg.innerHTML = `<div class="rbm-title">${b.title}</div>
                     <div class="rbm-sub">${b.sub}</div>`;
    el.insertBefore(msg, el.firstChild);
  }
}
// Top-bar tabs and the Access Register row that governs each. A tab the user
// isn't allowed is HIDDEN outright (not greyed out) and can't be reached via
// setMode() either. Super Admin always sees everything, so the register itself
// can never lock the owner out.
// Reports landing cards and sidebar items carry data-rpt="rpt_key|other_key": shown
// when the user's Access Register level for ANY of those rows is View (or Super
// Admin). Hidden rows are removed from the page, not greyed out.
function rptAllowed(spec) {
  return isSuperAdmin() || String(spec || '').split('|').some(k => hasPerm(k, 'view'));
}
function applyReportsAccess() {
  document.querySelectorAll('#reports-mode [data-rpt]').forEach(el => {
    el.style.display = rptAllowed(el.dataset.rpt) ? '' : 'none';
  });
  // Archive card keeps its legacy trash_view gate too, and needs at least one archive row.
  const trashBtn = document.getElementById('trash-card-btn');
  if (trashBtn) trashBtn.style.display = (hasPerm('trash_view', 'view') && rptAllowed('rpt_jobs_archive|rpt_imports_archive|rpt_manual_job_card_consumption')) ? 'flex' : 'none';
}
// First sidebar entry of a report group the user can actually see (CSS-hidden ones such as
// the Super-Admin-only Manual report are skipped too).
function firstVisibleReportPane(groupId, fallback) {
  const items = [...document.querySelectorAll('#' + groupId + ' .rsb-item[data-rt]')];
  const hit = items.find(b => getComputedStyle(b).display !== 'none');
  return hit ? hit.dataset.rt : fallback;
}
// Buttons are found by the function their onclick calls. [row, minLevel]: below minLevel the
// button is disabled (row = View) or removed (row = Hidden). 'view' = the action is read-only
// (History, Print, opening the card), so View is enough for it to work.
const BTN_FN_ROWS = {
  ceoDashIgnoreWarning: ['dash_btn_ignore_warning', 'yes'], ceoDashUnignoreWarning: ['dash_btn_ignore_warning', 'yes'],
  openInvBrands: ['inv_btn_brands', 'view'], invBrandsGoToItem: ['inv_btn_brands', 'view'], invRenameValue: ['inv_btn_brands', 'yes'], invSetItemValue: ['inv_btn_brands', 'yes'],
  setSrBillOnly: ['rpt_sale_report_bill', 'view'],
  openCompanyTolerances: ['job_btn_company_settings', 'view'], deleteCompanyTol: ['job_btn_company_settings', 'yes'],
  openRenameProductModal: ['products_btn_name', 'yes'],
  // Jobs
  openEdit: ['job_btn_edit', 'view'], openGroupEdit: ['job_btn_edit', 'view'], openAddToGroupModal: ['job_btn_edit', 'yes'], removeJobFromGroup: ['job_btn_edit', 'yes'], openPacketsTopup: ['job_btn_extra_packets', 'yes'],
  openAdd: ['job_btn_new_job', 'yes'], deleteStockGroup: ['job_btn_edit', 'yes'], openAddExistingToGroupModal: ['job_btn_edit', 'yes'],
  openStationEntryFromJob: ['job_btn_operator_entry', 'yes'], reuseJobNumber: ['rpt_job_number_reuse', 'yes'],
  approvePacketsTopup: ['inv_btn_stock_out', 'yes'], rejectPacketsTopup: ['inv_btn_stock_out', 'yes'], issueStock: ['inv_btn_stock_out', 'yes'], dismissPendingStock: ['inv_btn_dismiss_pending', 'yes'],
  bulkDeleteJobsReport: ['rpt_btn_delete_history', 'yes'], bulkDeleteStockMovement: ['rpt_btn_delete_history', 'yes'], bulkDeleteImports: ['rpt_btn_delete_history', 'yes'],
  deleteOffcutConsumptionRows: ['rpt_btn_delete_consumption', 'yes'], deleteManualConsumptionRows: ['rpt_btn_delete_consumption', 'yes'], deleteSelectedManualConsumption: ['rpt_btn_delete_consumption', 'yes'],
  openCartonTypeModal: ['carton_btn_types', 'yes'], openCartonBulkIn: ['carton_btn_stock_in', 'yes'], openCartonStockIn: ['carton_btn_stock_in', 'yes'], openCartonBulkOut: ['carton_btn_issue', 'yes'], openCartonIssue: ['carton_btn_issue', 'yes'],
  openHistory: ['job_btn_history', 'view'],
  openLinkJobPicker: ['job_btn_link', 'yes'], unlinkJob: ['job_btn_link', 'yes'],
  printJobCard: ['job_btn_print', 'yes'], printSelectedJobs: ['job_btn_print', 'yes'],
  openLcEdit: ['rpt_line_clearance_edit', 'yes'], deleteLcEntry: ['rpt_line_clearance_delete', 'yes'],
  toggleBlock: ['job_btn_block', 'yes'],
  deleteJob: ['job_btn_delete', 'yes'],
  openDuplicateJob: ['job_btn_duplicate', 'yes'], duplicateGroupIntoJob: ['job_btn_duplicate', 'yes'], createNextJobInGroup: ['job_btn_duplicate', 'yes'],
  openCreateGroupPicker: ['job_btn_create_mil', 'yes'], openCreateGroupModal: ['job_btn_create_mil', 'yes'],
  processJobToCtp: ['job_btn_stage_moves', 'yes'], processJobFromCtp: ['job_btn_stage_moves', 'yes'], finalizeAsDelivered: ['job_btn_stage_moves', 'yes'],
  moveJobToCtp: ['job_btn_stage_moves', 'yes'], moveJobToPendingStock: ['job_btn_stage_moves', 'yes'], moveToStage: ['job_btn_stage_forward', 'yes'],
  moveJobToNew: ['job_btn_stage_moves', 'yes'], moveJobToDesign: ['job_btn_stage_moves', 'yes'], stagePillNotYet: ['job_btn_stage_forward', 'yes'],
  moveToReadyAndEdit: ['job_btn_stage_forward', 'yes'], moveToDeliveredAndEdit: ['job_btn_stage_forward', 'yes'],   // both go through moveToStage
  openEditWithDelivery: ['job_btn_record_delivery', 'yes'], openDeliverLinkedModal: ['job_btn_record_delivery', 'yes'], openDeliverGroupModal: ['job_btn_record_delivery', 'yes'],
  removeDelivery: ['job_btn_delete_delivery', 'yes'],
  undoFinalizeDelivery: ['job_btn_stage_moves', 'yes'], processWithoutPaper: ['job_btn_process_without_paper', 'yes'], reverseJobHistory: ['job_btn_history_reverse', 'yes'],
  // Inventory
  openInvHistory: ['inv_btn_history', 'view'], openInvHistoryAt: ['inv_btn_history', 'view'],
  openInvBatches: ['inv_btn_batches', 'view'], openInvSticker: ['inv_btn_print_sticker', 'yes'], openInvStickerTx: ['inv_btn_print_sticker', 'yes'],
  openInvEdit: ['inv_btn_edit', 'yes'], invBalanceAdjust: ['inv_btn_edit', 'yes'],
  deleteInvItem: ['inv_btn_delete', 'yes'],
  openInvAddStock: ['inv_btn_stock_in', 'yes'], openBulkStockIn: ['inv_btn_stock_in', 'yes'], receiveImport: ['inv_btn_stock_in', 'yes'], bulkReceiveImports: ['inv_btn_stock_in', 'yes'],
  openInvRemoveStock: ['inv_btn_stock_out', 'yes'], openBulkStockOut: ['inv_btn_stock_out', 'yes'],
  openInvAdd: ['inv_btn_add_paper', 'yes'],
  openImportAdd: ['inv_btn_add_import', 'yes'], editImport: ['inv_btn_add_import', 'yes'], cancelImport: ['inv_btn_add_import', 'yes'], bulkCancelImports: ['inv_btn_add_import', 'yes'],
  // Forms
  // Users
  openInviteUser: ['user_btn_invite', 'yes'], toggleUserBlock: ['user_btn_block', 'yes'], removeUser: ['user_btn_remove', 'yes'],
  openUserActivity: ['user_btn_activity', 'view'], openUserSessions: ['user_btn_sessions', 'view'], revokeUserSession: ['user_btn_sessions', 'yes'],
  openOperatorModal: ['user_btn_operators', 'yes'], removeOperator: ['user_btn_operators', 'yes'],
};
const _btnDecision = new Map();
function btnDecision(onclickAttr) {
  if (_btnDecision.has(onclickAttr)) return _btnDecision.get(onclickAttr);
  let hit = null, m; const re = /([A-Za-z_$][\w$]*)\s*\(/g;
  while ((m = re.exec(onclickAttr))) { if (BTN_FN_ROWS[m[1]]) { hit = BTN_FN_ROWS[m[1]]; break; } }
  _btnDecision.set(onclickAttr, hit);
  return hit;
}
// The Access Register on screen, automatically (owner, 2026-10-26). Any
// control tied to a register row - its onclick function in BTN_FN_ROWS, or a
// data-acc="row_key" attribute (data-acc="super_admin" for a Super Admin-only
// control) - is hidden at Hidden, greyed out and stopped at View, and, for the
// Super Admin, drawn black when no other role has it (from the register, so it
// follows every change made there). A new button only needs drawing with
// seeBtn(row) - View or Edit - and its function in BTN_FN_ROWS (or data-acc).
function seeBtn(key) { return isSuperAdmin() || hasPerm(key, 'view'); }
const ACC_NEED = { no: 0, hidden: 0, view: 1, yes: 2, '30-day': 2 };
function accOthersHave(key, need) {
  if (!_roleMatrixData) return true;   // not loaded yet: not black
  const m = (_roleMatrixData.matrix || {})[key] || {};
  return (_roleMatrixData.roles || []).some(r => (ACC_NEED[m[r]] || 0) >= (ACC_NEED[need] || 2));
}
function accDecision(el) {
  const a = el.dataset && el.dataset.acc;
  if (a) return [a, el.dataset.accNeed || 'yes'];
  const oc = el.getAttribute && el.getAttribute('onclick');
  return oc ? btnDecision(oc) : null;
}
function applyBtnAccess(root) {
  if (!root) return;
  const els = [];
  if (root.matches && root.matches('[onclick],[data-acc]')) els.push(root);
  if (root.querySelectorAll) els.push(...root.querySelectorAll('[onclick],[data-acc]'));
  const sa = isSuperAdmin();
  for (const el of els) {
    const d = accDecision(el);
    if (!d) continue;
    if (sa) {   // Super Admin: black when it's his alone
      const only = d[0] === 'super_admin' || !accOthersHave(d[0], d[1]);
      el.classList.toggle('acc-sa-only', only && !el.closest('#users-mode'));   // the Users page keeps its plain buttons (Jawad, 2026-12-28)
      if (only && !el.dataset.saTip) { el.dataset.saTip = '1'; el.title = (el.title ? el.title + ' \u2014 ' : '') + 'Super Admin only'; }
      continue;
    }
    if (d[0] === 'super_admin') { el.style.display = 'none'; continue; }
    let lvl = permLevel(d[0]);
    // The stage strip shows whole (owner, 2026-12-22: "if anyone has stage pile view access so he should be able to
    // view it totally not half"): whoever can see it (Stage forwarding or Stage moves at View or more) sees every
    // step - one whose own row is Hidden is only locked, like View.
    if ((lvl === 'hidden' || lvl === 'no') && el.classList && (el.classList.contains('stage-pill') || el.classList.contains('rib-dot'))
      && stageStripVisible()) lvl = 'view';
    if (lvl === 'hidden' || lvl === 'no') { el.style.display = 'none'; }
    else if (d[1] === 'yes' && lvl === 'view') {
      el.disabled = true; el.classList.add('acc-view'); el.title = 'View only \u2014 no edit access';
      if (!/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el.style.pointerEvents = 'none';   // a span / step can't be "disabled"
    }
  }
}
let _btnObserver = null;
// Phones (owner, 2026-11-05): report and History tables become one card per row - each cell
// gets its column's name (data-label) and the table the m-cards class. A table whose header
// does not line up with its rows (merged header cells across two rows) keeps its scroll.
const MOBILE_CARD_TABLES = '.reports-content table, #ledger-content table, .carton-table';
function isPhoneWidth() { return typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches && document.body.dataset.mode !== 'station'; }
function mobileTableCards(root) {
  if (!isPhoneWidth() || !root || !root.querySelectorAll) return;
  const tables = root.matches && root.matches(MOBILE_CARD_TABLES) ? [root] : [...root.querySelectorAll(MOBILE_CARD_TABLES)];
  for (const t of tables) {
    if (t.classList.contains('dp-table') || t.closest('#bulk-table, #bulkout-table, .jc-form, #jobs-group')) continue;
    const headRows = t.tHead ? [...t.tHead.rows] : [];
    if (headRows.length !== 1) continue;
    const labels = [];
    for (const th of headRows[0].cells) {
      const text = th.textContent.replace(/[\u25BC\u25B2]/g, '').replace(/\s+/g, ' ').trim();
      for (let k = 0; k < (th.colSpan || 1); k++) labels.push(text);
    }
    if (labels.length < 3) continue;
    for (const body of t.tBodies) for (const tr of body.rows) {
      const cells = [...tr.cells];
      const span = cells.reduce((a, c) => a + (c.colSpan || 1), 0);
      if (span !== labels.length || cells.some(c => (c.colSpan || 1) > 1)) { tr.classList.add('m-full'); continue; }
      cells.forEach((c, i) => {
        c.dataset.label = labels[i] || '';
        if (/notes|name|item|paper|description|reason|company/i.test(labels[i] || '') && String(c.textContent || '').length > 24) c.classList.add('m-wide');
      });
    }
    t.classList.add('m-cards');
  }
}
let _mcObserver = null;
function startMobileTableCards() {
  if (_mcObserver || typeof MutationObserver === 'undefined') return;
  mobileTableCards(document.body);
  _mcObserver = new MutationObserver(muts => {
    if (!isPhoneWidth()) return;
    for (const mu of muts) for (const n of mu.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'TR' || n.tagName === 'TBODY') { const t = n.closest('table'); if (t) mobileTableCards(t); }
      else if (n.tagName === 'TABLE' || (n.querySelector && n.querySelector('table'))) mobileTableCards(n);
    }
  });
  _mcObserver.observe(document.body, { childList: true, subtree: true });
}
function startBtnAccess() {
  if (_btnObserver || typeof MutationObserver === 'undefined') return;
  // The Super Admin needs the whole register to know what is his alone.
  if (isSuperAdmin() && !_roleMatrixData) api('GET', '/api/role-permissions').then(d => { _roleMatrixData = d; applyBtnAccess(document.body); }).catch(() => {});
  applyBtnAccess(document.body);
  _btnObserver = new MutationObserver(muts => {
    for (const mu of muts) for (const n of mu.addedNodes) if (n.nodeType === 1) applyBtnAccess(n);
  });
  _btnObserver.observe(document.body, { childList: true, subtree: true });
}
// The top-bar tabs, each by its Access Register row. Run at sign-in, and again when a QC / QA PIN at the Station
// brings its own Operator column and when it signs out (owner, 2026-11-25: QA given the Stickers tab did not see it -
// the tabs were only worked out once, at sign-in).
function syncTopTabs() {
  const showTab = (id, m) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = false;
    el.classList.remove('mode-btn-locked');
    el.removeAttribute('title');
    el.style.display = tabAllowed(m) ? '' : 'none';
  };
  showTab('mode-jobs-btn', 'jobs');
  showTab('mode-dashboard-btn', 'dashboard');
  showTab('mode-design-tasks-btn', 'design-tasks');
  showTab('mode-production-planning-btn', 'production-planning');
  showTab('mode-po-register-btn', 'po-register');
  showTab('mode-products-btn', 'products');
  showTab('mode-inventory-btn', 'inventory');
  showTab('mode-store-btn', 'store');
  showTab('mode-reports-btn', 'reports');
  showTab('mode-stickers-btn', 'stickers');
  showTab('mode-station-btn', 'station');
  showTab('mode-users-btn', 'users');
  showTab('mode-client-view-btn', 'client-view');
  showTab('mode-factory-btn', 'factory');
  showTab('mode-mgr-operators-btn', 'mgr-operators');
  showTab('mode-mgr-dp-btn', 'mgr-dp');
  if (typeof syncFlowingTabIndicator === 'function') requestAnimationFrame(() => syncFlowingTabIndicator('mode-switch'));
}
function tabAllowed(m) {
  if (m === 'mgr-operators' || m === 'mgr-dp') return mgrOpsUnlocked();   // only while a Manager PIN is in, even for Super Admin
  if (isSuperAdmin()) return true;
  switch (m) {
    case 'jobs':        return hasPerm('job_tab_access', 'view');
    case 'products':    return hasPerm('products_tab_access', 'view');
    case 'design-tasks': return hasPerm('design_tasks_tab_access', 'view') && typeof enterDesignTasks === 'function';
    case 'production-planning': return hasPerm('prod_plan_tab_access', 'view') && typeof enterProductionPlanning === 'function';
    // The PM Register is in it now (owner, 2026-12-22): whoever had that report sees the tab too.
    case 'po-register': return (hasPerm('po_register_tab_access', 'view') || hasPerm('rpt_pm_checked', 'view')) && typeof enterPoRegister === 'function';
    case 'inventory':   return hasPerm('inventory_tab_access', 'view');
    case 'reports':     return hasPerm('reports_tab_access', 'view');
    case 'stickers':    return hasPerm('job_btn_stickers', 'view');
    case 'station':     return hasPerm('station_access', 'view');
    case 'users':       return hasPerm('user_tab_access', 'view');
    case 'client-view': return hasPerm('client_view_preview', 'view');
    case 'factory':     return hasRole('ceo');   // the 3D factory view: Super Admin and the CEO (owner, 2026-10-24 / 2026-10-26)
    case 'dashboard':   return hasPerm('dashboard_tab_access', 'view');
    case 'carton-shippers': return false;   // in the Store now (category Carton Shippers, owner 2026-11-24)
    case 'plates':      return false;   // no Plate Store tab: plates are Store items, the CTP Station keeps its screens (owner, 2026-11-24)
    case 'store':       return hasPerm('store_tab_access', 'view') && (hasPerm('store_sec_consumables', 'view') || hasPerm('store_sec_machinery', 'view'));   // Store (moved from the ERP, 2026-11-24)
    case 'mgr-operators': return mgrOpsUnlocked();
    default:            return true;
  }
}
const TAB_ORDER = ['jobs', 'design-tasks', 'production-planning', 'po-register', 'dashboard', 'products', 'inventory', 'carton-shippers', 'plates', 'store', 'reports', 'stickers', 'station', 'users', 'client-view'];
function firstAllowedTab() { return TAB_ORDER.find(tabAllowed) || 'jobs'; }
