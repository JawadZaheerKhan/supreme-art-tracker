// ── Client View (admin preview) ──────────────────────────────
// Same card renderer as the real client portal, but the admin picks
// which company's view to preview from a dropdown. Data comes from
// /api/admin/client-view?company=X so the exact same server-side
// helper (buildClientJobsView) runs — admin and real client can
// never see different lists for the same company.
let clientViewCompany = '';
let clientViewJobs = [];
let clientViewFilter = '';

function onClientViewSearch(v) {
  clientViewFilter = v || '';
  renderClientViewList();
}

function renderClientViewList() {
  const company = clientViewCompany;
  const rows = filterClientJobs(clientViewJobs, clientViewFilter);
  const emptyForFilter = clientViewFilter && clientViewJobs.length > 0;
  renderClientSummary(rows, 'client-view-summary');
  renderClientJobCardsInto('client-view-list', rows, {
    emptyTitle: emptyForFilter
      ? 'No jobs match your search.'
      : `No jobs are visible to ${company} right now.`,
    emptyHint: emptyForFilter
      ? 'Try a different word from the job name, PO No., Batch No., or paper type.'
      : `Tick "Show to client" on a job for this company (and it must not be delivered more than 3 days ago).`,
    adminControls: true,
  });
}
// Toggle client_visible on a single job from within the admin Client
// View tile. Optimistic — the local list mutates immediately, then a
// reload confirms.
async function toggleClientVisible(id, value) {
  const local = clientViewJobs.find(x => x.id === id);
  if (local) local.client_visible = !!value;
  renderClientViewList();
  try {
    await api('POST', `/api/jobs/${id}/client-visible`, { value: !!value });
  } catch (e) {
    notify('Error: ' + e.message);
    // Revert local optimistic update.
    if (local) local.client_visible = !value;
    renderClientViewList();
  }
}

async function toggleGroupClientVisible(groupName, value) {
  const members = clientViewJobs.filter(j => j && j.stock_group_name === groupName);
  if (!members.length) return;
  // Snapshot for rollback.
  const snapshot = members.map(j => ({ id: j.id, sgv: j.stock_group_visible, cv: j.client_visible }));
  members.forEach(j => {
    j.stock_group_visible = !!value;
    // Turning group ON also exposes each member individually (matches server).
    if (value) j.client_visible = true;
  });
  renderClientViewList();
  try {
    await api('POST', '/api/groups/client-visible', { name: groupName, value: !!value });
  } catch (e) {
    notify('Error: ' + e.message);
    snapshot.forEach(s => {
      const m = members.find(j => j.id === s.id);
      if (m) { m.stock_group_visible = s.sgv; m.client_visible = s.cv; }
    });
    renderClientViewList();
  }
}

function renderClientViewHero() {
  renderClientHero('client-view-hero', {
    tools: ['client-view-subtabs', 'client-view-controls'],
    greetingName: clientViewCompany || 'preview',
    filterId: 'client-view-filter',
    filterValue: clientViewFilter,
    onInputHandler: 'onClientViewSearch',
  });
}

function enterClientView() {
  renderClientViewHero();
  // Populate the company dropdown with every distinct job.client value.
  const sel = document.getElementById('client-view-company');
  if (!sel) return;
  sel.innerHTML = `<option value="">— Pick company —</option>` + clientCompanyOptions(clientViewCompany);
  // Restore the last-picked company across setMode round-trips.
  if (clientViewCompany) {
    sel.value = clientViewCompany;
    loadClientViewJobs();
  } else {
    document.getElementById('client-view-list').innerHTML =
      `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">Pick a company above to preview their portal view.</div>`;
  }
}

async function loadClientViewJobs(showToast) {
  const sel = document.getElementById('client-view-company');
  const listEl = document.getElementById('client-view-list');
  if (!sel || !listEl) return;
  const company = (sel.value || '').trim();
  clientViewCompany = company;
  renderClientViewHero(); // greeting reflects the picked company
  if (!company) {
    listEl.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">Pick a company above to preview their portal view.</div>`;
    refreshClientAnim('client-view');
    return;
  }
  listEl.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:var(--text2);">Loading&hellip;</div>`;
  try {
    // Refresh stockGroups alongside the client-view fetch so the
    // Mil Products summary + group tile always read the group entity's
    // own po_qty rather than a stale cache from the initial page
    // load. Runs in parallel so Client View doesn't slow down.
    const [clientRes] = await Promise.all([
      api('GET', `/api/admin/client-view?company=${encodeURIComponent(company)}`),
      loadStockGroups(),
    ]);
    clientViewJobs = clientRes;
    renderClientViewList();
    refreshClientAnim('client-view');
    if (showToast) notify('Refreshed');
  } catch (e) {
    listEl.innerHTML = `<div class="empty" style="padding:32px;text-align:center;color:#A32D2D;">Could not load client view: ${esc(e.message || String(e))}</div>`;
  }
}

