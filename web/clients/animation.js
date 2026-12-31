// ── Project Animation (owner, 2026-10-21) ─────────────────────────
// The Clients tab's "Animation" sub-tab (Client View preview and the real
// client portal): a 3D view of the shop - Production building, Ready Stock
// building, 3 trucks - drawn by public/animation.js from the same
// client-filtered jobs the Jobs sub-tab lists. Loaded only when opened.
const CLIENT_ANIM_SRC = '/animation.js?v=70';
const CLIENT_ANIM_SHELLS = {
  'client-view': {
    bar: 'client-view-subtabs', jobs: 'client-view-jobs-pane', anim: 'client-view-anim',
    // The admin preview lists hidden jobs too (to tick them); the client
    // only ever sees the ones shown to them, so the animation does too.
    rows: () => clientViewCompany ? clientViewJobs.filter(j => j.stock_group_name ? j.stock_group_visible : j.client_visible) : null,
    company: () => clientViewCompany,
    reload: () => loadClientViewJobs(),
  },
  'client-portal': {
    bar: 'client-portal-subtabs', jobs: 'client-portal-jobs-pane', anim: 'client-portal-anim',
    rows: () => clientJobs,
    company: () => (currentUser && currentUser.client_company) || '',
    reload: () => loadClientJobs(),
  },
};
// The Factory tab: every job in the factory (owner, 2026-10-24).
// Each job carries its stage starts (owner, 2026-11-28): QA's line clearance start or the operator's Station entry -
// its stock waits in the white area until then and goes to that machine (see /api/factory/state).
CLIENT_ANIM_SHELLS.factory = {
  anim: 'factory-anim',
  rows: () => (Array.isArray(jobs) ? jobs : []).filter(j => j && !j.deleted_at)
    .map(j => _factoryState ? { ...j, _starts: (_factoryState.starts || {})[j.id] || [] } : j),
  company: () => '__factory__',
  reload: () => loadJobs().then(() => refreshClientAnim('factory')),
};
let _factoryState = null, _factoryStateAt = 0;
async function loadFactoryState() {
  if (_factoryState && Date.now() - _factoryStateAt < 50000) return _factoryState;
  try { _factoryState = await api('GET', '/api/factory/state'); _factoryStateAt = Date.now(); } catch (e) { /* keep the last one */ }
  return _factoryState;
}
const clientSubTab = { 'client-view': 'jobs', 'client-portal': 'jobs', factory: 'animation' };
const clientAnim = {};
let clientAnimScript = null;
let clientAnimTimer = null;
function loadClientAnimScript() {
  if (window.SAAnimation) return Promise.resolve();
  return clientAnimScript || (clientAnimScript = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = CLIENT_ANIM_SRC;
    s.onload = resolve;
    s.onerror = () => { clientAnimScript = null; s.remove(); reject(new Error('Could not load the animation.')); };
    document.head.appendChild(s);
  }));
}
function setClientSubTab(shell, tab) {
  const cfg = CLIENT_ANIM_SHELLS[shell];
  if (!cfg) return;
  clientSubTab[shell] = tab;
  document.querySelectorAll(`#${cfg.bar} .tab`).forEach(b => b.classList.toggle('active', b.dataset.sub === tab));
  // The job search means nothing to the 3D view, so the slim banner hides it there.
  const heroEl = document.getElementById(shell === 'client-view' ? 'client-view-hero' : 'client-portal-hero');
  if (heroEl) heroEl.classList.toggle('hero-anim', tab === 'animation');
  const jobsEl = document.getElementById(cfg.jobs), animEl = document.getElementById(cfg.anim);
  if (jobsEl) jobsEl.style.display = tab === 'animation' ? 'none' : '';
  if (animEl) animEl.style.display = tab === 'animation' ? '' : 'none';
  if (tab === 'animation') refreshClientAnim(shell);
  else if (clientAnim[shell]) clientAnim[shell].setActive(false);
  syncClientAnimTimer();
}
async function refreshClientAnim(shell) {
  const cfg = CLIENT_ANIM_SHELLS[shell];
  if (!cfg || clientSubTab[shell] !== 'animation') return;
  const host = document.getElementById(cfg.anim);
  if (!host) return;
  if (shell === 'factory') await loadFactoryState();
  // Each row also carries its Ready Qty and its Carton Shipper count - the
  // Ready Stock store shows that many cartons (owner, 2026-10-24).
  const rawRows = cfg.rows();
  const fullJob = j => (typeof jobs !== 'undefined' && Array.isArray(jobs) && jobs.find(x => x && x.id === j.id)) || j;   // the client rows can lack the Carton Shipper
  const milQtyOf = j => {
    if (!j.stock_group_name) return null;
    const g = j.group_job_id && typeof stockGroupById === 'function' ? stockGroupById(j.group_job_id) : null;
    return parseFloat(String((g && g.po_qty) || j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  };
  const rows = rawRows && rawRows.map(j => { const f = fullJob(j); return { ...j, _readyQty: readyCartonsTotal(f) || readyCartonsTotal(j), _shipperCartons: cartonsPacketsFor(f) || cartonsPacketsFor(j),
    _readyLeft: Math.max(0, (readyCartonsTotal(f) || 0) - (totalDeliveredCartons(f) || 0)), _milQty: milQtyOf(f) }; });
  if (!rows) {
    if (clientAnim[shell]) { clientAnim[shell].destroy(); delete clientAnim[shell]; }
    host.className = '';
    host.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">Pick a company above to see their animation.</div>`;
    return;
  }
  try { await loadClientAnimScript(); } catch (e) {
    host.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:#A32D2D;">${esc(e.message)} Check the internet connection, then press Refresh.</div>`;
    return;
  }
  if (clientSubTab[shell] !== 'animation') return;
  const company = cfg.company();
  let ctl = clientAnim[shell];
  if (ctl && ctl.company !== company) { ctl.destroy(); ctl = null; delete clientAnim[shell]; }
  // A client (and the admin's preview of one) sees only that client's jobs -
  // MIL jobs are Global's - with an empty inventory store and nameless people
  // (owner, 2026-10-26). Only the staff Factory tab gets the stock and names.
  const forClient = shell !== 'factory';
  if (!ctl) ctl = clientAnim[shell] = window.SAAnimation.mount(host, { jobs: rows, company, client: forClient, stock: forClient ? [] : animStockRows(),
    // The Factory tab: an admin can move a job a stage forward / back from its pop-up (owner, 2026-10-24).
    onStage: shell === 'factory' && canStageForward() ? factoryMoveStage : null,
    onJobCard: shell === 'factory' ? factoryJobCard : null,
    onJobOpen: id => factoryOpenJob(shell, id) });
  else { ctl.update(rows); if (ctl.setStock && !forClient) ctl.setStock(animStockRows()); }
  ctl.setActive(true);
  // The operators at their machines, with their names - staff only (owner, 2026-10-24).
  if (!forClient && !isClient() && ctl.setOperators) animCrewRows().then(list => { if (clientAnim[shell] === ctl) ctl.setOperators(list); });
}
// A job's pop-up in the 3D view, clicked (owner, 2026-10-26): the client (or
// the admin previewing him) goes to the Jobs sub-tab, to that job's line in
// the Summary; the staff Factory tab opens the job card.
function factoryOpenJob(shell, id) {
  if (shell === 'factory') { factoryJobCard(id); return; }
  setClientSubTab(shell, 'jobs');
  const rows = (CLIENT_ANIM_SHELLS[shell] && CLIENT_ANIM_SHELLS[shell].rows()) || [];
  const j = rows.find(x => x && x.id === id);
  setTimeout(() => {
    const box = document.getElementById(shell === 'client-view' ? 'client-view-summary' : 'client-portal-summary');
    let row = box && box.querySelector(`.cv-summary-row[data-job-id="${id}"]`);
    if (!row && box && j && j.stock_group_name) row = [...box.querySelectorAll('.cv-summary-row[data-group]')].find(r => r.dataset.group === j.stock_group_name);
    if (!row) { if (typeof scrollToClientTile === 'function') scrollToClientTile(id); return; }
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('cv-summary-flash');
    setTimeout(() => row.classList.remove('cv-summary-flash'), 2600);
  }, 80);
}

// Factory tab: a new job's tile opens its job card - the printed card, on
// screen (owner, 2026-10-24).
async function factoryJobCard(id) {
  let j = jobs.find(x => x.id === id);
  if (!j) return;
  j = (await jobsWithLogs([j]))?.[0];
  if (!j) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:9.2in;background:#fff;color:#000;">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <b style="font-size:16px;">Job card · E-${j.id}</b>
      <span>${canPrintJobCard() ? `<button class="btn btn-sm" onclick="printJobCard(${j.id})">Print</button> ` : ''}<button class="btn btn-sm" onclick="closeModal()">Close</button></span>
    </div>
    <div style="position:relative;width:8.5in;max-width:100%;overflow-x:auto;font-family:Arial,sans-serif;">${buildPrintCard(j)}</div>
  </div>`);
}

// Factory tab: click a stage in the 3D view's bottom bar to move the job
// there - the same move as the Jobs tab's pipeline, after a confirm
// (Delivered is recorded from the Jobs tab).
async function factoryMoveStage(id, target) {
  const j = jobs.find(x => x.id === id);
  if (!j) return;
  const cur = j.stage_index || 0;
  if (target === cur) return;
  if (target >= STAGES.length - 1) { notify('Record the delivery from the Jobs tab.'); return; }
  const ok = await confirmDialog({ title: `Move Job E-${id} to ${STAGES[target]}?`, message: `"${j.name}" moves from ${STAGES[cur]} to ${STAGES[target]}.`, confirmText: 'Move' });
  if (!ok) return;
  await moveToStage(id, target);
  refreshClientAnim('factory');
}
// Every operator with the station (machine) they work, for the 3D view - today's, as QA set them in Today's
// operators: the ones marked absent today stay off their machine (owner, 2026-11-28). Re-read every minute.
let _animCrew = null, _animCrewAt = 0;
async function animCrewRows() {
  if (_animCrew && Date.now() - _animCrewAt < 55000) return _animCrew;
  try {
    const [all, st] = await Promise.all([api('GET', '/api/operators/all-persons'), loadFactoryState()]);
    const present = (st && st.present) || null, assign = (st && st.assign) || {};
    const lc = s => String(s || '').trim().toLowerCase();
    _animCrew = (all || []).filter(o => {
      if (!present || !assign[o.machine]) return true;   // managers, QA / QC: not in Today's operators
      return (present[o.machine] || []).some(n => lc(n) === lc(o.name));
    });
    _animCrewAt = Date.now();
  } catch (e) { _animCrew = _animCrew || []; }
  return _animCrew;
}
// The inventory store in the 3D view shows the paper / board on hand. Only
// staff load the stock list - a client's portal never does - so there the
// store stands empty.
function animStockRows() {
  return (Array.isArray(inventory) ? inventory : []).filter(i => i && (Number(i.current_balance) || 0) > 0)
    .map(i => ({ type: i.paper_type, size: i.size, gsm: i.gsm, sheets: Number(i.current_balance), offcut: !!i.is_offcut,
      brand: i.brand || '', supplier: i.supplier || '', perPack: packetSize(i.paper_type), unit: packetUnitLabel(i.paper_type) }));
}
// While an Animation sub-tab is on screen, re-read the jobs every minute so
// pallets move and trucks leave without anyone pressing Refresh.
function syncClientAnimTimer() {
  const on = mode === 'factory' || (clientSubTab['client-view'] === 'animation' && mode === 'client-view') ||
             (clientSubTab['client-portal'] === 'animation' && isClient());
  if (on && !clientAnimTimer) {
    clientAnimTimer = setInterval(() => {
      if (document.hidden) return;
      if (mode === 'factory') { CLIENT_ANIM_SHELLS.factory.reload(); return; }
      if (isClient()) { if (clientSubTab['client-portal'] === 'animation') CLIENT_ANIM_SHELLS['client-portal'].reload(); }
      else if (mode === 'client-view' && clientSubTab['client-view'] === 'animation' && clientViewCompany) CLIENT_ANIM_SHELLS['client-view'].reload();
    }, 60000);
  } else if (!on && clientAnimTimer) {
    clearInterval(clientAnimTimer);
    clientAnimTimer = null;
  }
}

