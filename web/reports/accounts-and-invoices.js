// ── Chart of Accounts ────────────────────────────────────────────
// The accounts system's coded account tree (1 Assets > 12 Current Assets >
// 121 Bank Account > 12104 MBL (K) 8188 ...). Groups marked Cash / Bank feed
// the Receipt Voucher's "Received into" list; the Party Ledger group holds
// one account per customer, linked to its Company Settings company so the
// voucher prints the party's code.
const chartState = { rows: [], usage: {}, q: '', showInactive: false, error: '', period: 'month', from: '', to: '', received: {} };
const CHART_KIND_LABELS = { asset: 'Asset', liability: 'Liability', equity: 'Equity', income: 'Income', expense: 'Expense' };
const CHART_ROLE_LABELS = { cash: 'Cash — receipts go in', bank: 'Bank — receipts go in', party: 'Party Ledger — customers', tax: 'Tax deducted — receipt vouchers' };
function chartCanEdit() { return hasPerm('rpt_chart_accounts_edit', 'yes'); }
function chartCodeCmp(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true }); }
async function loadChartAccounts() {
  try {
    const { from, to } = periodToDateRange(chartState.period, chartState.from, chartState.to);
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const d = await api('GET', '/api/chart-accounts' + (qs.toString() ? '?' + qs.toString() : ''));
    chartState.rows = d.accounts || [];
    chartState.usage = d.usage || {};
    chartState.received = d.received || {};
    chartState.error = '';
  } catch (e) { chartState.error = e.message; }
}
function setChartPeriod(v) { chartState.period = v; loadChartAccounts().then(renderChartAccounts); }
function setChartCustom() {
  chartState.from = (document.getElementById('coa-from') || {}).value || '';
  chartState.to   = (document.getElementById('coa-to')   || {}).value || '';
  loadChartAccounts().then(renderChartAccounts);
}
// Received total for an account: its own figure, or for a group the sum of
// every receiving account under it (codes under a group start with its code).
function chartReceivedFor(r) {
  const rec = chartState.received || {};
  if (!r.is_group) return rec[r.code] ? rec[r.code].total : 0;
  return chartState.rows.filter(x => !x.is_group && x.code.startsWith(r.code) && x.code !== r.code)
    .reduce((a, x) => a + (rec[x.code] ? rec[x.code].total : 0), 0);
}
function chartIsReceiving(r) {
  if (!r.is_group) return ['cash', 'bank'].includes(chartRoleOf(r.parent_code));
  return chartState.rows.some(x => !x.is_group && x.code.startsWith(r.code) && x.code !== r.code && ['cash', 'bank'].includes(chartRoleOf(x.parent_code)));
}
function openChartAccounts() {
  const pane = document.getElementById('rt-chart-accounts');
  if (!pane) return;
  pane.innerHTML = `<div style="font-size:13px;color:var(--text2);padding:18px 0;">Loading the chart of accounts…</div>`;
  loadChartAccounts().then(renderChartAccounts);
}
// Depth-first, code order, with each account's depth.
function chartTree(rows) {
  const byCode = new Map(rows.map(r => [r.code, r]));
  const kids = new Map();
  const roots = [];
  for (const r of rows) {
    if (r.parent_code && byCode.has(r.parent_code)) {
      if (!kids.has(r.parent_code)) kids.set(r.parent_code, []);
      kids.get(r.parent_code).push(r);
    } else roots.push(r);
  }
  const out = [];
  const walk = (r, depth) => {
    out.push({ ...r, depth });
    (kids.get(r.code) || []).sort((a, b) => chartCodeCmp(a.code, b.code)).forEach(c => walk(c, depth + 1));
  };
  roots.sort((a, b) => chartCodeCmp(a.code, b.code)).forEach(r => walk(r, 0));
  return out;
}
// Nearest group role at or above a code.
function chartRoleOf(code) {
  const byCode = new Map(chartState.rows.map(r => [r.code, r]));
  let cur = code ? byCode.get(code) : null;
  for (let g = 0; cur && g < 30; g++) {
    if (cur.is_group && cur.role) return cur.role;
    cur = cur.parent_code ? byCode.get(cur.parent_code) : null;
  }
  return '';
}
// The next free code under a group: last child + 1, or the group's code
// plus "1" (short codes) / "01" (3+ digits) for its first child - the
// pattern the chart already follows (12 > 121, 121 > 12101).
function chartNextCode(parentCode, extraTaken) {
  const taken = new Set(chartState.rows.map(r => r.code).concat(extraTaken || []));
  const kids = chartState.rows.filter(r => r.parent_code === parentCode).map(r => r.code)
    .concat((extraTaken || []).filter(c => c.startsWith(parentCode || '')));
  let next;
  if (kids.length) {
    const last = kids.sort(chartCodeCmp).pop();
    next = String(BigInt(last) + 1n);
  } else {
    next = parentCode ? parentCode + (parentCode.length >= 3 ? '01' : '1') : '1';
  }
  while (taken.has(next)) next = String(BigInt(next) + 1n);
  return next;
}
function chartCompaniesUnlinked() {
  const linked = new Set(chartState.rows.filter(r => r.company).map(r => String(r.company).trim().toLowerCase()));
  return (typeof companySettings !== 'undefined' ? companySettings : [])
    .map(c => String(c.company || '').trim()).filter(Boolean)
    .filter(c => !linked.has(c.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
}
function setChartQ(v) { chartState.q = String(v || ''); renderChartAccountsTable(); }
function setChartInactive(v) { chartState.showInactive = !!v; renderChartAccountsTable(); }
function renderChartAccounts() {
  const pane = document.getElementById('rt-chart-accounts');
  if (!pane) return;
  const canEdit = chartCanEdit();
  if (chartState.error) { pane.innerHTML = `<div class="empty">Could not load the chart of accounts: ${esc(chartState.error)}</div>`; return; }
  const unlinked = chartCompaniesUnlinked();
  const partyGroups = chartState.rows.filter(r => r.is_group && r.role === 'party');
  pane.innerHTML = `
    ${canEdit && unlinked.length && partyGroups.length ? `<div style="background:#fef3c7;border:1px solid #fde68a;border-radius:var(--radius);padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
      <span style="font-size:13px;"><b>${unlinked.length}</b> compan${unlinked.length === 1 ? 'y in Company Settings has' : 'ies in Company Settings have'} no party account code yet.</span>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="openChartLinkCompaniesModal()">Give them codes…</button>
    </div>` : ''}
    <div style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div><div class="dash-flbl">Search</div><input class="filter" type="text" value="${esc(chartState.q)}" placeholder="Code, name or company" oninput="setChartQ(this.value)" style="min-width:240px;"></div>
      <div title="Received = net money in through receipt vouchers in the period (tax deducted never reaches the bank). Payments and transfers are not in the app, so this is not the bank balance."><div class="dash-flbl">Received — period</div><select class="filter" onchange="setChartPeriod(this.value)">${reportPeriodOptions(chartState.period)}</select></div>
      <div style="display:${chartState.period === 'custom' ? 'flex' : 'none'};gap:10px;">
        <div><div class="dash-flbl">From</div><input class="filter" type="date" id="coa-from" value="${esc(chartState.from)}" onchange="setChartCustom()"></div>
        <div><div class="dash-flbl">To</div><input class="filter" type="date" id="coa-to" value="${esc(chartState.to)}" onchange="setChartCustom()"></div>
      </div>
      <label class="whole-toggle tg tg-red ${chartState.showInactive ? 'is-on' : ''}"><input class="jr-mil-toggle-input" type="checkbox" ${chartState.showInactive ? 'checked' : ''} onchange="this.parentNode.classList.toggle('is-on', this.checked); setChartInactive(this.checked)"><span class="whole-toggle-text">Show inactive</span></label>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">
        ${canEdit ? `<button class="btn btn-sm btn-primary" onclick="openChartAccountModal(0)">+ Account</button>` : ''}
        <button class="btn btn-sm" onclick="exportChartAccounts()">Excel</button>
      </div>
    </div>
    <div id="chart-table"></div>`;
  renderChartAccountsTable();
}
function renderChartAccountsTable() {
  const el = document.getElementById('chart-table');
  if (!el) return;
  const canEdit = chartCanEdit();
  const q = chartState.q.trim().toLowerCase();
  let tree = chartTree(chartState.rows);
  if (!chartState.showInactive) tree = tree.filter(r => r.active !== false);
  if (q) tree = tree.filter(r => searchMatch([r.code, r.name, r.company].filter(Boolean).join(' '), q));
  if (!tree.length) { el.innerHTML = `<div class="empty">${q ? 'No account matches that search.' : 'No accounts yet.'}</div>`; return; }
  const th = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  el.innerHTML = `<div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
    <thead><tr style="background:var(--bg2);"><th ${th}>Code</th><th ${th}>Account</th><th ${th}>Type</th><th ${th}>Used for</th><th ${th.replace('text-align:left', 'text-align:right')} title="Net receipts in the chosen period">Received</th><th ${th}>Status</th></tr></thead>
    <tbody>${tree.map(r => {
      const used = chartState.usage[r.code] || 0;
      const roleTxt = r.is_group
        ? (r.role ? `<span style="background:#dbeafe;color:#1e40af;font-size:11px;font-weight:700;padding:1px 8px;border-radius:999px;">${esc(CHART_ROLE_LABELS[r.role] || r.role)}</span>` : '')
        : (r.company ? `Customer: <b>${esc(r.company)}</b>` : (['cash', 'bank'].includes(chartRoleOf(r.parent_code)) ? `Receipts${used ? ` &middot; ${used} voucher${used === 1 ? '' : 's'}` : ''}` : (chartRoleOf(r.parent_code) === 'tax' ? 'Tax deducted on receipt vouchers (Debit)' : '')));
      const click = canEdit ? ` onclick="openChartAccountModal(${r.id})" title="Edit this account" style="cursor:pointer;border-bottom:1px solid var(--border);${r.active === false ? 'opacity:0.55;' : ''}"` : ` style="border-bottom:1px solid var(--border);${r.active === false ? 'opacity:0.55;' : ''}"`;
      return `<tr class="${canEdit ? 'row-hover-red cv-summary-row' : ''}"${click}>
        <td style="padding:7px 10px;font-family:monospace;font-weight:${r.is_group ? 800 : 600};white-space:nowrap;padding-left:${10 + r.depth * 18}px;">${esc(r.code)}</td>
        <td style="padding:7px 10px;${r.is_group ? 'font-weight:800;' : ''}padding-left:${10 + r.depth * 18}px;">${r.is_group ? '&#9662; ' : ''}${esc(r.name)}</td>
        <td style="padding:7px 10px;color:var(--text2);">${esc(CHART_KIND_LABELS[r.kind] || r.kind || '')}</td>
        <td style="padding:7px 10px;">${roleTxt}</td>
        <td style="padding:7px 10px;text-align:right;white-space:nowrap;${r.is_group ? 'font-weight:800;' : 'font-weight:600;'}">${chartIsReceiving(r) ? (chartReceivedFor(r) ? (+chartReceivedFor(r)).toLocaleString(undefined, { maximumFractionDigits: 2 }) : '&mdash;') : ''}</td>
        <td style="padding:7px 10px;">${r.active === false ? '<span style="color:#991b1b;font-weight:700;">Inactive</span>' : 'Active'}</td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}
function openChartAccountModal(id, presetParent) {
  if (!chartCanEdit()) return;
  const r = id ? chartState.rows.find(x => x.id === id) : null;
  const groups = chartState.rows.filter(x => x.is_group && (!r || x.id !== r.id)).sort((a, b) => chartCodeCmp(a.code, b.code));
  const parent = r ? (r.parent_code || '') : (presetParent || '');
  const used = r ? (chartState.usage[r.code] || 0) : 0;
  const kids = r ? chartState.rows.filter(x => x.parent_code === r.code).length : 0;
  const isGroup = r ? !!r.is_group : false;
  const companies = (typeof companySettings !== 'undefined' ? companySettings : []).map(c => String(c.company || '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b));
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:540px;">
    <h2>${r ? 'Edit Account' : 'New Account'}</h2>
    ${r && (used || kids) ? `<div style="font-size:12px;color:var(--text2);margin:-4px 0 10px;">${used ? `Used by ${used} receipt voucher${used === 1 ? '' : 's'}. ` : ''}${kids ? `Has ${kids} sub-account${kids === 1 ? '' : 's'}. ` : ''}Its code is locked.</div>` : ''}
    <div class="form-group"><label class="form-label">Under (group)</label>
      <select id="coa-parent" onchange="chartParentChanged()">
        <option value="">— top level —</option>
        ${groups.map(g => `<option value="${esc(g.code)}"${g.code === parent ? ' selected' : ''}>${esc(g.code)} &nbsp; ${esc(g.name)}</option>`).join('')}
      </select></div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Code *</label>
        <div style="display:flex;gap:6px;"><input type="text" id="coa-code" value="${esc(r ? r.code : '')}" placeholder="e.g. 12201" inputmode="numeric" ${r && (used || kids) ? 'disabled' : ''} style="flex:1;">
        ${r && (used || kids) ? '' : `<button type="button" class="btn btn-sm" onclick="chartFillNextCode()" title="Next free code under the chosen group">Next free</button>`}</div></div>
      <div class="form-group"><label class="form-label">Account name *</label><input type="text" id="coa-name" value="${esc(r ? r.name : '')}" placeholder="e.g. Stanley Pharmaceuticals (Pvt) Ltd"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Kind</label>
        <label style="display:flex;align-items:center;gap:8px;font-weight:400;cursor:pointer;margin-top:6px;"><input type="checkbox" id="coa-group" ${isGroup ? 'checked' : ''} onchange="chartGroupToggled()" style="width:auto;"> A group (holds other accounts)</label></div>
      <div class="form-group"><label class="form-label">Type</label>
        <select id="coa-kind">${Object.entries(CHART_KIND_LABELS).map(([k, l]) => `<option value="${k}"${(r ? r.kind : 'asset') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
    </div>
    <div id="coa-role-wrap" class="form-group" style="display:${isGroup ? '' : 'none'};"><label class="form-label">This group is used for</label>
      <select id="coa-role"><option value="">Nothing special</option>
        ${Object.entries(CHART_ROLE_LABELS).map(([k, l]) => `<option value="${k}"${r && r.role === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
    <div id="coa-company-wrap" class="form-group" style="display:${isGroup ? 'none' : ''};"><label class="form-label">Linked customer <span style="font-weight:400;color:var(--text2);">(for a party account)</span></label>
      <select id="coa-company"><option value="">— none —</option>
        ${companies.map(c => `<option value="${esc(c)}"${r && r.company && r.company.toLowerCase() === c.toLowerCase() ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    ${r ? `<label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin-bottom:6px;"><input type="checkbox" id="coa-active" ${r.active !== false ? 'checked' : ''} style="width:auto;"> Active (inactive accounts leave the pick lists but keep their history)</label>` : ''}
    <div class="modal-actions">
      ${r && !used && !kids ? `<button class="btn btn-danger" style="margin-right:auto;" onclick="deleteChartAccount(${r.id})">Delete</button>` : ''}
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveChartAccount(${r ? r.id : 0})">Save</button>
    </div>
  </div>`);
  if (!r && parent) chartFillNextCode();
}
function chartGroupToggled() {
  const g = (document.getElementById('coa-group') || {}).checked;
  const rw = document.getElementById('coa-role-wrap');
  const cw = document.getElementById('coa-company-wrap');
  if (rw) rw.style.display = g ? '' : 'none';
  if (cw) cw.style.display = g ? 'none' : '';
}
function chartParentChanged() {
  const p = (document.getElementById('coa-parent') || {}).value || '';
  const parent = chartState.rows.find(x => x.code === p);
  const kind = document.getElementById('coa-kind');
  if (parent && kind) kind.value = parent.kind || 'asset';
  const code = document.getElementById('coa-code');
  if (code && !code.disabled && (!code.value || !code.value.startsWith(p))) chartFillNextCode();
}
function chartFillNextCode() {
  const p = (document.getElementById('coa-parent') || {}).value || '';
  const code = document.getElementById('coa-code');
  if (code && !code.disabled) code.value = chartNextCode(p);
}
async function saveChartAccount(id) {
  const val = (x) => ((document.getElementById(x) || {}).value || '').trim();
  const isGroup = !!(document.getElementById('coa-group') || {}).checked;
  const activeEl = document.getElementById('coa-active');
  const body = { parent_code: val('coa-parent'), code: val('coa-code'), name: val('coa-name'), is_group: isGroup,
    kind: val('coa-kind'), role: isGroup ? val('coa-role') : '', company: isGroup ? '' : val('coa-company'),
    active: activeEl ? activeEl.checked : true };
  if (!/^\d{1,12}$/.test(body.code)) { await alertDialog({ title: 'Code must be digits only', message: 'e.g. 12104', kind: 'warn' }); return; }
  if (!body.name) { await alertDialog({ title: 'Enter the account name', kind: 'warn' }); return; }
  showSaving(true);
  try {
    if (id) await api('PUT', `/api/chart-accounts/${id}`, body);
    else    await api('POST', '/api/chart-accounts', body);
    await loadChartAccounts();
    closeModal();
    renderChartAccounts();
    notify('Saved');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteChartAccount(id) {
  const r = chartState.rows.find(x => x.id === id);
  const ok = await confirmDialog({ title: `Delete ${r ? r.code + ' ' + r.name : 'this account'}?`, message: 'It is removed from the chart. (Accounts that vouchers use can only be made inactive.)', danger: true, confirmText: 'Delete' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/chart-accounts/${id}`);
    await loadChartAccounts();
    closeModal();
    renderChartAccounts();
    notify('Account deleted');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// One click: every Company Settings company without a code gets the next
// free code under the chosen Party Ledger group, named as the company.
function openChartLinkCompaniesModal() {
  const unlinked = chartCompaniesUnlinked();
  const groups = chartState.rows.filter(r => r.is_group && r.role === 'party').sort((a, b) => chartCodeCmp(a.code, b.code));
  if (!groups.length) { notify('Mark a group as "Party Ledger — customers" first.'); return; }
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:520px;">
    <h2>Give customers their codes</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:10px;">Each ticked company gets the next free code under the group, named as in Company Settings. You can change any code afterwards (until a voucher uses it).</div>
    <div class="form-group"><label class="form-label">Under</label>
      <select id="coa-link-group">${groups.map(g => `<option value="${esc(g.code)}">${esc(g.code)} &nbsp; ${esc(g.name)}</option>`).join('')}</select></div>
    <div style="max-height:45vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:6px 8px;">
      ${unlinked.map((c, i) => `<label style="display:flex;align-items:center;gap:8px;padding:5px 2px;font-size:13px;cursor:pointer;"><input type="checkbox" class="coa-link-co" data-i="${i}" checked style="width:auto;"> ${esc(c)}</label>`).join('')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveChartLinkCompanies()">Create codes</button>
    </div>
  </div>`);
}
async function saveChartLinkCompanies() {
  const unlinked = chartCompaniesUnlinked();
  const group = ((document.getElementById('coa-link-group') || {}).value || '').trim();
  const picked = [...document.querySelectorAll('.coa-link-co')].filter(x => x.checked).map(x => unlinked[+x.dataset.i]).filter(Boolean);
  if (!group || !picked.length) { closeModal(); return; }
  const parent = chartState.rows.find(r => r.code === group);
  showSaving(true);
  let made = 0, failed = 0;
  const takenNow = [];
  for (const company of picked) {
    const code = chartNextCode(group, takenNow);
    try {
      await api('POST', '/api/chart-accounts', { parent_code: group, code, name: company, is_group: false, kind: (parent && parent.kind) || 'asset', company });
      takenNow.push(code);
      made++;
    } catch (e) { console.error('Could not create', company, e); failed++; }
  }
  await loadChartAccounts();
  closeModal();
  renderChartAccounts();
  showSaving(false);
  notify(`${made} customer code${made === 1 ? '' : 's'} created${failed ? ` · ${failed} failed` : ''}`);
}
async function exportChartAccounts() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const tree = chartTree(chartState.rows);
  if (!tree.length) { notify('Nothing to export.'); return; }
  const header = ['Code', 'Account', 'Group?', 'Type', 'Used for', 'Linked customer', 'Status'];
  const aoa = reportExcelAoa(header);
  tree.forEach(r => aoa.push([/^[1-9]\d{0,14}$/.test(r.code) ? Number(r.code) : r.code, '  '.repeat(r.depth) + r.name, r.is_group ? 'Group' : '',
    CHART_KIND_LABELS[r.kind] || r.kind || '', r.role ? (CHART_ROLE_LABELS[r.role] || r.role) : '', r.company || '', r.active === false ? 'Inactive' : 'Active']));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, { title: 'CHART OF ACCOUNTS', scope: `${tree.length} accounts`, dateText: `Date: ${fmtDMY(localDateISO())}` });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Chart of Accounts');
  XLSX.writeFile(wb, `supreme-art-chart-of-accounts-${localDateISO()}.xlsx`);
  notify('Exported!');
}

function openSaleReportPage() {
  if (!hasPerm('rpt_sale_report', 'view')) { notify('Sale Report is not available for your role.'); return; }
  openReportsGroup('sale-report-group');
  setReportsTab('sale-report');
}
function openSaleReport() {
  const pane = document.getElementById('rt-sale-report');
  if (!pane) return;
  const lastStageIdx = STAGES.length - 1;
  const scopeJobs = jobs.filter(j => (j.stage_index || 0) === lastStageIdx || (Array.isArray(j.deliveries) && j.deliveries.length));
  const clients = [...new Set(scopeJobs.map(j => j.client).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  pane.innerHTML = `
    ${plReturnBarHtml()}
    <div class="jr-bars">
    <div class="jr-bar">
      <div class="jr-f jr-f--bare jr-f--search">
        <div class="dash-flbl">Search</div>
        <div class="search-wrap">
          <input type="text" id="sr-q" value="${esc(saleReportState.q)}" placeholder="Search job no., name, PO no. or invoice no…" oninput="setSrQ(this.value)" title="Job no. (59 or E-59), job name, PO No. or Invoice No.">
          <span class="search-icon">&#128269;</span>
        </div>
      </div>
      <div class="jr-f jr-f--bare" title="Company">
        <div class="dash-flbl">Company</div>
        <select class="filter" id="sr-client" onchange="setSrClient(this.value)">
          <option value="">All companies</option>
          ${clients.map(c => `<option value="${esc(c)}"${saleReportState.client===c?' selected':''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      ${dateFilterToolbarHtml('sr', saleReportState.dateRange, saleReportState.dfrom, saleReportState.dto, 'setSrDateRange', 'setSrDateCustom', true)}
      <div class="jr-f jr-f--bare" title="Sort by">
        <div class="dash-flbl">Sort by</div>
        <div style="display:flex;gap:6px;align-items:center;">
        <select class="filter" id="sr-sort-by" onchange="setSrSortBy(this.value)">
          <option value="id"${saleReportState.sortBy==='id'?' selected':''}>Job ID</option>
          <option value="name"${saleReportState.sortBy==='name'?' selected':''}>Job Name</option>
          <option value="delivered"${saleReportState.sortBy==='delivered'?' selected':''}>Delivered Date</option>
          <option value="invoice"${saleReportState.sortBy==='invoice'?' selected':''}>Invoice No.</option>
          <option value="client"${saleReportState.sortBy==='client'?' selected':''}>Company</option>
          <option value="deliveredQty"${saleReportState.sortBy==='deliveredQty'?' selected':''}>Delivered UC Qty</option>
          <option value="amount"${saleReportState.sortBy==='amount'?' selected':''}>Rate w/ Sale Tax</option>
        </select>
        <button class="btn btn-sm" id="sr-sort-dir" onclick="toggleSrSortDir()" title="Toggle ascending/descending">${saleReportState.sortDir === 'asc' ? 'Asc' : 'Desc'}</button>
        </div>
      </div>
      <div class="jr-push" style="display:flex;gap:8px;">
        <button class="btn btn-sm sale-company-only" onclick="openCompanySettings()" title="Set NTN and Destination per company — feeds this report's Company/Destination/NTN columns">Company Settings</button>
      </div>
    </div>
    <div class="jr-bar">
      <div id="sr-tabs" style="display:flex;flex-wrap:wrap;gap:8px;">
        ${SALE_REPORT_TABS.map(t => `<button class="btn btn-sm sr-tab-btn${saleReportState.tab === t.key ? ' is-on' : ''}" onclick="setSrTab('${t.key}')">${esc(t.label)}</button>`).join('')}
      </div>
      <label class="whole-toggle tg tg-purple ${saleReportState.milOnly?'is-on':''}">
        <input class="jr-mil-toggle-input" type="checkbox" id="sr-mil-only" ${saleReportState.milOnly ? 'checked' : ''} onchange="setSrMilOnly(this.checked)">
        <span class="whole-toggle-text">MIL Products only</span>
      </label>
      ${seeBtn('rpt_sale_report_bill') ? (() => { const n = srBillCount(); return `<button type="button" class="whole-toggle tg tg-red ${saleReportState.billOnly ? 'is-on' : ''}" id="sr-bill-btn" data-acc="rpt_sale_report_bill" data-acc-need="view" onclick="setSrBillOnly(!saleReportState.billOnly)" title="Deliveries still missing their Invoice No., E-FBR No., MSI No., PO No. or Rate - fill them in the boxes on each row; a row leaves this list once it is complete"><span class="whole-toggle-text">Bill${n ? ' (' + n + ')' : ''}</span></button>`; })() : ''}
      <div id="sr-chips-slot" class="jr-chips"></div>
      <div class="jr-push" style="display:flex;gap:8px;align-items:center;">
        <span id="sr-count" class="jr-count"></span>
        <button class="btn btn-sm" onclick="resetReportFilters('sale')" title="Clear every filter and search, including the column filters">Reset filters</button>
        <button class="btn btn-sm" onclick="openSaleReportExportModal()">Excel</button>
        <button class="btn btn-sm" onclick="openSaleReportExportModal('details')" title="Your DETAILS workbook's layout - BOX, Label, Leaflets, Waste of board - with its formulas in the calculated columns, so rows pasted into it keep calculating">DETAILS</button>
        <button class="btn btn-sm" onclick="printSaleReport()">Print</button>
      </div>
    </div>
    </div>
    <div id="sr-content" style="font-size:12px;"></div>
  `;
  if (saleReportState.tab === SALE_REPORT_WASTE_TAB && !__wasteBoardLoaded) {
    __wasteBoardLoaded = true;
    loadWasteBoardSales().then(() => { if (document.getElementById('sr-content')) renderSaleReport(); });
  }
  renderSaleReport();
}
function _persistSr() { persistFilters('sale-report', saleReportState); }
function setSrTab(v) {
  saleReportState.tab = v;
  document.querySelectorAll('#sr-tabs .sr-tab-btn').forEach((b, i) =>
    b.classList.toggle('is-on', SALE_REPORT_TABS[i] && SALE_REPORT_TABS[i].key === v));
  _persistSr();
  // The hand-entered Waste of Board rows are only fetched when that tab is
  // first opened — every other tab reads jobs already in memory.
  if (v === SALE_REPORT_WASTE_TAB && !__wasteBoardLoaded) {
    __wasteBoardLoaded = true;
    loadWasteBoardSales().then(() => { if (saleReportState.tab === SALE_REPORT_WASTE_TAB) renderSaleReport(); });
  }
  renderSaleReport();
}
function setSrDateRange(v) {
  saleReportState.dateRange = v;
  const custom = document.getElementById('sr-date-custom');
  if (custom) custom.style.display = v === 'custom' ? 'inline-flex' : 'none';
  if (v !== 'custom') { saleReportState.dfrom = ''; saleReportState.dto = ''; }
  _persistSr(); renderSaleReport();
}
function setSrDateCustom() {
  saleReportState.dfrom = (document.getElementById('sr-dfrom') || {}).value || '';
  saleReportState.dto   = (document.getElementById('sr-dto')   || {}).value || '';
  _persistSr(); renderSaleReport();
}
let _srQTimer = null;
function setSrQ(v) {
  saleReportState.q = v;
  _persistSr();
  clearTimeout(_srQTimer);
  _srQTimer = setTimeout(renderSaleReport, 200);
}
function setSrClient(v) { saleReportState.client = v; _persistSr(); renderSaleReport(); }
function setSrSortBy(v) { saleReportState.sortBy = v; _persistSr(); renderSaleReport(); }
function toggleSrSortDir() {
  saleReportState.sortDir = saleReportState.sortDir === 'asc' ? 'desc' : 'asc';
  const btn = document.getElementById('sr-sort-dir');
  if (btn) btn.innerHTML = saleReportState.sortDir === 'asc' ? 'Asc' : 'Desc';
  _persistSr(); renderSaleReport();
}
function setSrMilOnly(v) {
  saleReportState.milOnly = !!v;
  document.getElementById('sr-mil-only')?.closest('.whole-toggle')?.classList.toggle('is-on', !!v);
  _persistSr(); renderSaleReport();
}

// Bill (owner, 2026-11-05): the details a delivery still needs before Finance can bill
// it - the PM records the delivery, Finance fills the rest from the Sale Report.
const SR_BILL_FIELDS = [['notes', 'Invoice No.'], ['fbr_no', 'E-FBR No.'], ['msi_no', 'MSI No.'], ['po_no', 'PO No.'], ['rate', 'Rate']];
function srBillMissing(j, d) {
  if (!j || !d || isShadeShipment(j, d)) return [];
  const has = { notes: deliveryChallanText(d), fbr_no: d.fbr_no, msi_no: d.msi_no, po_no: d.po_no || j.ref, rate: shipmentPricing(j, d).rate };
  return SR_BILL_FIELDS.filter(([k]) => has[k] === null || has[k] === undefined || String(has[k]).trim() === '').map(([, label]) => label);
}
function srBillCount() {
  let n = 0;
  for (const j of jobs) if (!j.deleted_at && !isShadeOnly(j) && Array.isArray(j.deliveries)) for (const d of j.deliveries) if (srBillMissing(j, d).length) n++;
  return n;
}
function setSrBillOnly(v) {
  saleReportState.billOnly = !!v;
  _persistSr();
  openSaleReport();
}
// Build the rows — same shape/filters as buildJobsReportRows() (delivered
// stage OR any recorded shipment, date range against the Delivered stage
// timestamp), plus E-FBR No. (joined per shipment like Invoice No.) and
// pricing: Rate/Unit from effectiveRate(), Sale Tax % from job.tax_pct
// (defaults 18), and the two Amount columns computed against this job's
// shipped cartons — "Rate w/o Sale Tax" / "Rate w/ Sale Tax" are really
// the net/gross line totals, which is what makes them summable in the
// totals row below.
// One row per DELIVERY ENTRY (not per job) — MSI No./Invoice No./E-FBR No.
// only make sense as editable fields when a row maps unambiguously to one
// shipment. Includes every job with at least one recorded delivery,
// regardless of current stage — "all jobs whose delivery is recorded",
// not just fully-Delivered ones. Job-level figures (Wastage, Ready Qty,
// Packets, Paper, Machine, Coatings, PO Qty, Rate/Tax, Company/
// Destination/NTN) repeat identically across a job's several shipment
// rows; only Cartons/Rate w/o & w/ Sale Tax are per-shipment amounts.
// tabOverride lets the Excel export build each tab's rows without disturbing
// the tab the user is looking at.
// Per-delivery Unit Carton Qty, Wastage and Packets for one job: the ONE
// calculation the Sale Report AND the Jobs Report use, so their columns and
// totals agree (owner, 2026-10-01 - they used to count UC and packets
// differently). Per delivery, like the Sale Report always did:
//   Unit Carton Qty - what the delivery shipped; the LAST delivery of a fully
//     delivered job absorbs the remainder, so the rows add up to the job's
//     real UC (E-146: 6,000 and 7,500 plain, last row 25,200 - 13,500 =
//     11,700). A UC typed into the Sale Report wins.
//   Wastage - one figure, on the last delivery, once it is KNOWN:
//     closed normal job (PO fully delivered, or Finalized): printed -
//       delivered - its leftover good cartons are wastage, not Ready;
//     partly-delivered job still open: printed - QC Ready, once production
//       is finished (the leftover can still ship);
//     MIL: printed - Ready, once every delivery is done.
//     A typed wastage wins, and the last row carries what is left of the
//     real figure after the typed ones.
//   Packets - packets ISSUED for the row's UC (UC / ups / cut pieces /
//     packet size); Labels and Leaflets are shown in SHEETS of the sheet size.
function jobShipmentFigures(j) {
  const deliveriesList = Array.isArray(j.deliveries) ? j.deliveries : [];
  let packets = 0;
  const pktFromForm = parseFloat(j.particulars && j.particulars.quantity_of_packets);
  if (Number.isFinite(pktFromForm) && pktFromForm > 0) {
    packets = pktFromForm;
  } else {
    const sheets = parseFloat(j.sheets) || 0;
    const ps     = jobPacketSizeForReports(j, jobPaperTypeForReports(j, j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null));
    if (sheets && ps) packets = sheets / ps;
  }
  const cartonQtyNum   = parseFloat(j.cartonqty);
  const isMilJob       = !!j.stock_group_name;
  const deliveredTotal = totalDeliveredCartons(j) || 0;
  // The "good output" wastage is measured against: QC's Ready qty, else
  // Pasting's, else (neither ever entered) what was delivered.
  const recordedReady  = earlyReadyTotal(j) || 0;
  const readyTotalAll  = recordedReady || deliveredTotal;
  const productionDone = (j.stage_index || 0) >= 6;
  // A job the PM FINALIZED as delivered (remainder waived) is finished too.
  const finalized      = !!(j.stages && j.stages[7] && j.stages[7].finalized);
  // A CLOSED normal job (owner, 2026-10-01): its PO is fully delivered, or
  // it was Finalized. Its leftover good cartons will never ship, so they
  // are wastage, not Ready: wastage = printed (UC) - delivered, and its
  // Ready is 0. A partly-delivered job still open keeps printed - QC Ready
  // (the leftover can still ship). MIL jobs keep their own rule.
  const booked         = parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0;
  const closedNormal   = !isMilJob && deliveredTotal > 0 && (finalized || (booked > 0 && deliveredTotal >= booked));
  const allDelivered   = closedNormal || (finalized && deliveredTotal > 0)
    || (recordedReady > 0
        ? (deliveredTotal >= recordedReady && (isMilJob || productionDone))
        : ((j.stage_index || 0) >= 7 && deliveredTotal > 0));
  const wastageKnown   = closedNormal || (readyTotalAll > 0 && (recordedReady > 0 ? (isMilJob ? allDelivered : productionDone) : allDelivered));
  const jobWastageAll  = (wastageKnown && Number.isFinite(cartonQtyNum))
    ? (cartonQtyNum - (closedNormal ? deliveredTotal : readyTotalAll)) : null;
  const invItem   = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
  const ptype     = jobPaperTypeForReports(j, invItem);
  const upsNum    = parseFloat(j.ups);
  const psJob     = jobPacketSizeForReports(j, ptype);
  const cutPieces = jobCutPieces(j);
  const pkPerUnit = (upsNum > 0 && psJob > 0) ? 1 / (upsNum * psJob * cutPieces) : 0;
  const sheetUnit = ['labels', 'leaflets'].includes(saleReportTabFor(j)) && psJob > 0;
  // Labels / Leaflets: the Sheets figure is the job card's own Sheets field
  // (owner, 2026-10-06) - shared out over the shipments by their UC - not a
  // figure worked back from the UC. Calculated only when the card has none.
  const jobCardSheets = parseFloat(String(j.sheets || '').replace(/[^0-9.]/g, ''));
  const sheetCut      = String((j.particulars && j.particulars.sheet_cut) || '1/1');
  const ovNum = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);
  const ucBase = deliveriesList.map(d => { const o = ovNum(d && d.uc_qty); return o !== null ? o : (parseFloat(d && d.cartons) || 0); });
  // A shipment's own wastage: typed, else - when its UC is typed (or set
  // from Packets) - that UC minus what it delivered (owner, 2026-10-02).
  // null = not known per shipment (the job's last shipment takes the rest).
  const wastageTypedArr = deliveriesList.map(d => {
    const w = ovNum(d && d.wastage_qty);
    if (w !== null) return w;
    const u = ovNum(d && d.uc_qty);
    return u !== null ? u - (parseFloat(d && d.cartons) || 0) : null;
  });
  const rows = deliveriesList.map((d, idx) => {
    const cartons = parseFloat(d && d.cartons) || 0;
    const isLastDelivery = idx === deliveriesList.length - 1;
    const othersUc = ucBase.reduce((a, v, k) => a + (k === idx ? 0 : v), 0);
    const ucCalc = (isLastDelivery && allDelivered && Number.isFinite(cartonQtyNum)) ? cartonQtyNum - othersUc : cartons;
    const typedWastageOthers = wastageTypedArr.reduce((a, v, k) => a + (k === idx || v === null ? 0 : v), 0);
    const ucTyped = ovNum(d && d.uc_qty);
    const wTyped  = ovNum(d && d.wastage_qty);
    const wastageCalc = ucTyped !== null
      ? ucTyped - cartons
      : ((isLastDelivery && jobWastageAll !== null) ? jobWastageAll - typedWastageOthers : null);
    const cartonQty = ucTyped !== null ? ucTyped : ucCalc;
    // No ups / packet size on file: share the job's own packet count out by
    // the row's UC instead of showing 0.
    // Normal jobs (owner, 2026-11-10): the job card's packets, shared over the deliveries by UC -
    // one delivery is the job card's figure. MIL jobs: worked out from the UC (ups x packet size).
    const rowPackets = (!isMilJob && packets > 0 && Number.isFinite(cartonQtyNum) && cartonQtyNum > 0)
      ? packets * cartonQty / cartonQtyNum
      : pkPerUnit > 0
        ? cartonQty * pkPerUnit
        : ((packets > 0 && Number.isFinite(cartonQtyNum) && cartonQtyNum > 0) ? packets * cartonQty / cartonQtyNum : 0);
    // Sheets = PRINTED (cut) pieces, the same unit as the job card's Sheets
    // Qty (its Packets = Sheets / (packet size x cut)).
    let rowSheets = rowPackets * psJob * cutPieces;
    const fromJobCard = sheetUnit && jobCardSheets > 0;
    if (fromJobCard) {
      const share = (Number.isFinite(cartonQtyNum) && cartonQtyNum > 0) ? cartonQty / cartonQtyNum
        : (deliveriesList.length === 1 ? 1 : (deliveredTotal > 0 ? cartons / deliveredTotal : 0));
      rowSheets = jobCardSheets * share;
    }
    return {
      cartons, cartonQty, ucTyped: ucTyped !== null, ucCalc,
      wastage: wTyped !== null ? wTyped : wastageCalc, wastageTyped: wTyped !== null, wastageCalc,
      packets: rowPackets,
      packetsShown: sheetUnit ? rowSheets : rowPackets, packetsUnit: sheetUnit ? 'sheets' : 'packets',
      // Sheet rows: the packets those sheets make (pieces / (packet size x
      // cut) - as the job card works it out), and the cut, shown beside the
      // sheets for reference ("2,852 sheets (1.43 pkts · 1/4)").
      sheetsPackets: sheetUnit ? rowSheets / (psJob * cutPieces) : null, sheetCut: sheetUnit ? sheetCut : null, sheetsFromJobCard: fromJobCard,
    };
  });
  // Labels / Leaflets: the packets the WHOLE job was issued - the job card's
  // Sheets as packets, else worked out from its UC.
  const sheetsTotalPackets = !sheetUnit ? null
    : (jobCardSheets > 0 ? jobCardSheets / (psJob * cutPieces)
      : ((pkPerUnit > 0 && Number.isFinite(cartonQtyNum) && cartonQtyNum > 0) ? cartonQtyNum * pkPerUnit : null));
  return { isMilJob, cartonQtyNum, allDelivered, closed: closedNormal, deliveredTotal, jobWastageAll, packets, pkPerUnit, psJob, upsNum, sheetUnit, sheetsTotalPackets, cutPieces, rows };
}
// Packets cell text shared by both reports: plain packets, or for Labels /
// Leaflets the sheets with their packets alongside for reference
// ("4,200 sheets (42 pkts)").
// Sale Report sheet rows: the reference beside the sheets - their packets
// and the job's cut ("1.43 pkts · 1/4"; owner, 2026-10-06).
function saleSheetsRefText(r, fmt) {
  const pk = (r.sheetsPackets !== null && r.sheetsPackets !== undefined) ? r.sheetsPackets : r.packets;
  return `${fmt(pk)} pkts${r.sheetCut ? ' &middot; ' + esc(r.sheetCut) : ''}`;
}
function shipmentPacketsText(packets, unit, sheets, fmt) {
  if (unit === 'sheets') return `${fmt(sheets)} sheets (${fmt(packets)} pkts)`;
  return fmt(packets);
}
// A shipment's Unit Carton Qty with the job's own printed total beside it
// ("300,000 / 1,350,000"), both reports (owner, 2026-10-01). The total is
// left off when the row already IS the whole job. small = the screen's
// muted second figure; otherwise plain text (print).
function ucWithJobTotal(uc, jobTotal, fmt, small) {
  const a = parseFloat(String(uc ?? '').replace(/[^0-9.\-]/g, ''));
  const t = parseFloat(String(jobTotal ?? '').replace(/[^0-9.\-]/g, ''));
  const shown = Number.isFinite(a) ? fmt(a) : (uc ?? '');
  if (!Number.isFinite(a) || !(t > 0) || Math.abs(t - a) < 0.5) return shown;
  return small
    ? `${shown} <span style="font-size:10.5px;color:var(--text2);white-space:nowrap;">/ ${fmt(t)}</span>`
    : `${shown} / ${fmt(t)}`;
}
function buildSaleReportRows(tabOverride) {
  const { client, dateRange, dfrom, dto, q, sortBy, sortDir, challanSearch, milOnly, billOnly } = saleReportState;
  const tab = tabOverride || saleReportState.tab || 'all';
  // Waste of Board isn't a view of the jobs at all — it's its own hand-entered
  // ledger, so screen, print and Excel all read those rows instead.
  if (tab === SALE_REPORT_WASTE_TAB) return wasteBoardRows;
  const qNorm  = String(q || '').trim().toLowerCase();
  const qId    = qNorm.replace(/^e-?/, '');
  const qIsNum = /^\d+$/.test(qId);
  const challanSearchNorm = String(challanSearch || '').trim().toLowerCase();
  const bounds = resolveDateFilterBounds(dateRange, dfrom, dto);
  const linkSetOf = jobLinkSetResolver(jobs);
  const out = [];
  for (const j of jobs) {
    if (isShadeOnly(j)) continue; // Shade cards don't get invoiced like Sale Report's other jobs — Hamza's call 2026-09-18.
    const deliveriesList = Array.isArray(j.deliveries) ? j.deliveries : [];
    if (!deliveriesList.length) continue;
    if (client && j.client !== client) continue;
    if (milOnly && !j.stock_group_name) continue;
    if (tab !== 'all' && saleReportTabFor(j) !== tab) continue;
    // The searches (job no./name, PO, invoice) no longer DROP a job here -
    // they flag its rows. Dropping it first meant searching E-374 threw
    // away its linked partner E-455 before the two could merge into their
    // shared-invoice row. See the search pass after the loop.
    // One search box: the job no. or name finds all its deliveries, a PO / Invoice No. the deliveries carrying it.
    const jobHit = !qNorm || (qIsNum && String(j.id) === qId) || searchMatch(j.name, qNorm);
    // Unit Carton Qty, Wastage and Packets per delivery come from
    // jobShipmentFigures() - the same calculation the Jobs Report uses, so
    // the two reports agree. PO Qty stays the job's own on normal rows; MIL
    // rows write their delivery there.
    const F = jobShipmentFigures(j);
    const { isMilJob, cartonQtyNum, allDelivered } = F;
    const readyQty = 0;   // never rides in the Wastage column any more
    const pkMiss = jrJobCardFigures(j, F).miss;   // the job card's packets do not match the UC delivered
    const invItem = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
    const paperTypesArr = j.particulars && Array.isArray(j.particulars.paper_types) ? j.particulars.paper_types : [];
    // Sheet size and gsm are four separate columns — the combined "20x30 230"
    // to read at a glance, then length, width and gsm on their own so they can
    // be filtered and arithmetic'd in Excel. Paper type sits on its own column
    // further along, next to Plates.
    const paperTypeVal = invItem
      ? (invItem.paper_type || '')
      : (paperTypesArr.length ? paperTypesArr.join(', ') : (j.paper || ''));
    const sizeStr   = String((invItem ? invItem.size : j.size) || '').trim();
    const gsmRaw    = invItem ? invItem.gsm : j.gsm;
    const sheetGsm  = (gsmRaw === null || gsmRaw === undefined || gsmRaw === '') ? '' : String(gsmRaw).trim();
    // Sheet Size stays the PAPER's sheet ("25x30 270"); Length and Width
    // show the job's CUTTING size (25 / 14 for a 25x14 cut) when one is set
    // on the job card, falling back to the paper's dimensions otherwise.
    // Weights are untouched: the Packets column counts RAW sheets, so
    // Packet/KG keeps the raw sheet's weight.
    const cutDim    = parseSizeInches(normalizeCuttingSize((j.particulars || {}).cutting_size_gsm));
    const sheetDim  = cutDim || parseSizeInches(sizeStr);
    const sheetL    = sheetDim ? sheetDim.w : '';
    const sheetW    = sheetDim ? sheetDim.h : '';
    const sheetSize = (sizeStr + (sheetGsm ? ' ' + sheetGsm : '')).trim();
    // The paper's own sheet (not the cut) - the DETAILS-sheet export writes
    // KGS/PKT from it, as the owner's workbook does (=23*36*80/3100).
    const paperDim  = parseSizeInches(sizeStr);
    const part         = j.particulars || {};
    const platesVal    = String((part.plates && part.plates.quantity) || '').trim();
    const upsVal       = String(j.ups == null ? '' : j.ups).trim();
    // In the Sale Report only, the Ready Qty counts as wastage too: (wastage + ready) in UPS pieces -> sheets -> packets -> kg. sheets = (wastage + ready) / ups; packets = sheets / sheets-per-packet;
    // kg = packets x one packet's weight (packWeightKg: cards size x gsm / 15500, papers / 3100 - same as Stock Summary).
    // Packets Issued Weight = packets consumed x the same packet weight.
    const ptype        = j.paper_resolved || j.paper || (invItem && invItem.paper_type) || '';
    const upsNum       = parseFloat(j.ups);
    // One packet's weight (packWeightKg weighs packetSize(ptype) sheets),
    // scaled to the packet size this report counts in (F.psJob) - else a
    // label job with no paper type on file, counted in 500-sheet reams, was
    // weighed as a 100-sheet packet: 5x too light (owner, 2026-10-07).
    const packKgBase   = packWeightKg(ptype, invItem ? invItem.size : j.size, invItem ? invItem.gsm : j.gsm);
    const packKg       = (packKgBase !== null && F.psJob > 0 && packetSize(ptype) > 0) ? packKgBase * F.psJob / packetSize(ptype) : packKgBase;
    // (The whole kg chain is computed per shipment row below.)
    // Raw packets per Unit Carton: UC ÷ ups = printed (cut) sheets, ÷ cut
    // pieces = raw sheets, ÷ packet size = packets. The SAME factor turns
    // wastage into packets/kg - it used to skip the cut, doubling the
    // wastage weight of every 1/2-cut job.
    const psJob       = F.psJob;
    const pkPerUnit   = F.pkPerUnit;
    const packUnit       = psJob === 500 ? 'reams' : 'packets';   // 500-sheet reams (papers) or 100-sheet packets (cards)
    // Labels and Leaflets are counted in SHEETS, not packets (owner): the
    // Packets column shows sheets of the Sheet Size for them (packets x
    // sheets per packet). The weight columns are unaffected.
    const sheetUnit      = F.sheetUnit;
    const coatingsVal  = Array.isArray(j.coatings) ? j.coatings.join(', ') : '';
    // Excel-style column filters (Paper/Machine/Coatings/Rate) — an empty
    // array for a column means "no filter, show everything". Coatings is
    // the odd one out: a job carries SEVERAL coatings, so the picker lists
    // them individually (UV, Lamination, Emboss…) and a job matches when it
    // has ANY of the picked ones, rather than matching the whole joined
    // "Spot UV, Lacquer, Emboss" string as one option.
    const cf = saleReportState.colFilters;
    if ((cf.sheetSize || []).length && !cf.sheetSize.includes(sheetSize))   continue;
    if ((cf.paperType || []).length && !cf.paperType.includes(paperTypeVal)) continue;
    if (cf.ups.length      && !cf.ups.includes(upsVal))          continue;
    if (cf.plates.length   && !cf.plates.includes(platesVal))    continue;
    if (cf.coatings.length) {
      const own = splitCoatings(j.coatings);
      if (!own.some(c => cf.coatings.includes(c))) continue;
    }
    // Company/NTN/Destination all come from Company Settings, including the
    // full registered name — the job card's shorter one is only the lookup key.
    const cs = resolveCompanySettings(j.client);
    const companyName = (cs && cs.company) || j.client || '';
    // Carton Shipper: each shipment's own (owner, 2026-10-08). An older job
    // reads the way its delivery cards show it (see deliveryShipper), so the
    // total is the rows added up (owner, 2026-10-15).
    const cpPerRow = true;
    deliveriesList.forEach((d, idx) => {
      if (isShadeShipment(j, d)) return;   // its shade card copies are not a sale
      const cartonsPackets = deliveryShipper(j, idx).value || 0;
      const poNo    = (d && d.po_no    ? String(d.po_no).trim()    : '') || (j.ref || '');
      const batchNo = (d && d.batch_no ? String(d.batch_no).trim() : '') || (j.bno || '');
      const fbrNo   = (d && d.fbr_no ? String(d.fbr_no).trim() : '');
      const msiNo   = (d && d.msi_no ? String(d.msi_no).trim() : '');
      const invoice = deliveryChallanText(d);
      const rowHit = (jobHit || reportRefHit([poNo, invoice], qNorm))
        && (!challanSearchNorm || searchMatch(invoice, challanSearchNorm));
      const refMs = deliveryEntryMs(d);
      const refMsOk = isFinite(refMs) ? refMs : null;
      if (bounds) {
        if (refMsOk === null) return;
        if (bounds.from !== null && refMsOk < bounds.from) return;
        if (bounds.to   !== null && refMsOk > bounds.to)   return;
      }
      const { rate, tax: taxPct, override: rateOverride } = shipmentPricing(j, d);
      if (cf.rate.length && !cf.rate.includes(rate !== null ? fmtRate(rate) : '')) return;
      // Bill on: only the deliveries still missing their invoicing details.
      if (billOnly && !srBillMissing(j, d).length) return;
      const cartons = parseFloat(d && d.cartons) || 0;
      // This delivery's UC / Wastage / Packets (jobShipmentFigures): the
      // issued weight and wastage kg below derive from them.
      const fig = F.rows[idx];
      const rowCartonQty = fig.cartonQty;
      const rowWastage   = fig.wastage;
      const rowPackets   = fig.packets;
      // Labels / Leaflets: the packets of the Sheets column (job card).
      const rowIssuedPackets = F.sheetUnit ? (fig.sheetsPackets || 0) : rowPackets;
      const rowIssuedKg = (rowIssuedPackets > 0 && packKg !== null) ? rowIssuedPackets * packKg : null;
      // Wastage Sheets = printed sheets (wastage ÷ ups). Wastage Weight is
      // those sheets weighed at the SHEET SIZE's Packet/KG, divided by the cut
      // (owner's rule, E-586: 316.7 ÷ 100 × 14.63 = 46.34 kg):
      //   Wastage Weight = Wastage Sheets ÷ cut ÷ sheets-per-packet × Packet/KG.
      const rowWastagePrinted = (rowWastage !== null && upsNum > 0) ? rowWastage / upsNum : null;
      // Labels / Leaflets: Wastage Sheets in WHOLE sheets - the printed
      // pieces divided by the cut (10.3 at 1/4 = 2.575; owner, 2026-10-06).
      // Wastage Weight is the owner's formula (2026-10-07):
      //   Wastage Sheets / 500 x Packet/KG / cut
      // (E-637: 148.125 / 500 x 14.6903 / 2 = 2.176 kg).
      // Boxes (owner, 2026-12-14): Wastage Sheets stays the printed (cut)
      // sheets, but they are weighed as RAW sheets - divided by the cut -
      // the same way Packets Issued counts them (E-1409, 1/4 cut: 31.25%, not 125%).
      const rowWastageSheets  = (rowWastagePrinted !== null && F.sheetUnit) ? rowWastagePrinted / F.cutPieces : rowWastagePrinted;
      const rowWastagePackets = (rowWastageSheets !== null && psJob > 0) ? rowWastageSheets / (F.cutPieces || 1) / psJob : null;
      const rowWastageKg      = (rowWastagePackets !== null && packKg !== null) ? rowWastagePackets * packKg : null;
      // Wastage KGs % = Wastage Weight x 100 / this row's Packets Issued
      // Weight - always the same row's figures, box / labels / leaflets alike
      // (owner, 2026-10-08; it used to divide the last shipment's whole-job
      // wastage by the whole job's issued weight).
      const rowWastageKgPct   = (rowWastageKg !== null && rowIssuedKg !== null && rowIssuedKg > 0) ? rowWastageKg * 100 / rowIssuedKg : null;
      // 2nd / 3rd paper (owner, 2026-11-10): the papers split FIFO over the deliveries (jobPaperFifo).
      // Wastage Sheets stays the total worked out above and is shared over the papers by their raw
      // sheets; each share is weighed at that paper's kg a packet.
      const extrasSR = jrExtraPapers(j);
      const fifoSR = jobPaperFifo(j, F, packKg);
      let paperParts = null, pkAll = rowPackets, pkShownAll = fig.packetsShown, issuedAll = rowIssuedKg, wkAll = rowWastageKg, wkPctAll = rowWastageKgPct;
      let packetsView = +rowIssuedPackets || 0;   // the Packets column: packets, every paper
      if (fifoSR) {
        const parts = fifoSR.forRow(idx);
        const raw = parts.map(x => x.packets * (x.ps || 100)), rawAll = raw.reduce((a2, v) => a2 + v, 0);
        const ws = rowWastageSheets;
        paperParts = parts.map((x, i) => {
          const share = rawAll > 0 ? raw[i] / rawAll : 0, wsP = ws === null ? null : ws * share;
          return { label: x.label, offcut: x.offcut, packets: x.packets, pkView: x.packets, shown: F.sheetUnit ? x.amt : x.packets, issuedKg: x.kg, wastageSheets: wsP,
            wastageKg: i === 0 ? (rowWastageKg === null ? null : rowWastageKg * share) : ((wsP !== null && x.packKg != null && x.ps > 0) ? wsP / x.ps * x.packKg : null) };
        });
        pkAll = fifoSum(paperParts, 'packets');
        pkShownAll = F.sheetUnit ? fifoSum(paperParts, 'shown') : pkAll;
        issuedAll = fifoSum(paperParts, 'issuedKg');
        wkAll = fifoSum(paperParts, 'wastageKg');
        wkPctAll = (wkAll !== null && issuedAll !== null && issuedAll > 0) ? wkAll * 100 / issuedAll : null;
        packetsView = pkAll || 0;
      }
      // Typing the packets (sheets) sets the Printed UC Qty: per UC from the job card for a normal
      // job or a 2 / 3-paper job; MIL jobs from ups x packet size (x cut).
      const jobSheetsSR = parseFloat(String(j.sheets || '').replace(/[^0-9.]/g, '')) || 0;
      const pkPerUcRow = fifoSR ? fifoSR.perUc
        : (!isMilJob && cartonQtyNum > 0 && F.packets > 0)
          ? (fig.packetsUnit === 'sheets' ? (jobSheetsSR > 0 ? jobSheetsSR : F.packets * F.psJob * (F.cutPieces || 1)) / cartonQtyNum : F.packets / cartonQtyNum)
          : fig.packetsUnit === 'sheets'
            ? ((fig.sheetsFromJobCard && cartonQtyNum > 0) ? jobSheetsSR / cartonQtyNum : (F.pkPerUnit > 0 ? F.pkPerUnit * F.psJob * (F.cutPieces || 1) : 0))
            : (F.pkPerUnit > 0 ? F.pkPerUnit : 0);
      const amountExTax  = rate !== null ? rate * cartons : null;
      const amountIncTax = amountExTax !== null ? amountExTax * (1 + taxPct / 100) : null;
      // The tax VALUE itself - 18% of a 2,000 base is Rs 360. The report
      // shows this figure; the % is just how it was computed.
      const taxAmt       = amountExTax !== null ? amountExTax * (taxPct / 100) : null;
      out.push({
        id: j.id, idDisplay: 'E-' + j.id, deliveryIndex: idx, name: j.name || '',
        linkGroup: linkSetOf(j.id), searchHit: rowHit,
        deliveredAt: (d && d.date) ? fmtDMY(d.date) : '', deliveredAtRaw: refMsOk, client: companyName,
        poNo, batchNo, fbrNo, msiNo, challan: invoice,
        // A MIL delivery IS its own PO: the row's PO Qty is what that
        // delivery shipped (owner spec) - normal jobs keep the job's PO Qty.
        poQty: isMilJob ? cartons : (j.qty || ''), cartonQty: rowCartonQty, cartons, cartonsPackets, cpPerRow,
        ucJob: Number.isFinite(cartonQtyNum) ? cartonQtyNum : null,   // the job's printed total, shown beside the row's share
        wastage: rowWastage, readyQty, packets: pkAll, mainPackets: rowPackets, milPerRow: isMilJob, paperParts, packetsView, extraPapers: extrasSR,
        packetsShown: pkShownAll, packetsUnit: fig.packetsUnit,
        sheetsPackets: fig.sheetsPackets, sheetCut: fig.sheetCut, sheetsFromJobCard: fig.sheetsFromJobCard,
        // Packets (or sheets) per Unit Carton - lets the Packets box set the UC.
        pkPerUc: pkPerUcRow,
        pkOver: (() => { const o = jobPacketsOver(j, F, fifoSR); return o ? o.at(idx) : null; })(),
        ucTyped: fig.ucTyped, ucCalc: fig.ucCalc, wastageTyped: fig.wastageTyped, wastageCalc: fig.wastageCalc,
        sheetSize, sheetL, sheetW, sheetGsm, paperType: paperTypeVal,
        paperL: paperDim ? paperDim.w : '', paperW: paperDim ? paperDim.h : '', cutPieces: F.cutPieces || 1, psJob,
        ups: upsVal, plates: platesVal,
        wastageSheets: rowWastageSheets, wastagePackets: rowWastagePackets, wastageKg: wkAll, wastageKgPct: wkPctAll, issuedKg: issuedAll, packKg, packUnit,
        coatings: coatingsVal,
        isShadeCard: isShadeOnly(j), isPartial: isMilJobRow(j) ? !!milShortPo(j, (d && d.po_no) || j.ref) : isPartialCartons(j),
        // Said in red words, as in the Jobs Report (owner, 2026-12-27; a partial delivery was a yellow row). Above / Below
        // tolerance is about everything delivered, so it sits on the job's last delivery; Late is this delivery's own date.
        ...(idx === deliveriesList.length - 1 ? jrDeliveredState(j, F) : { delivState: '', delivTip: '' }),
        isLate: !!(d && d.date && j.deadline) && String(d.date).slice(0, 10) > String(j.deadline).slice(0, 10),
        pkMiss,
        rate, taxPct, taxAmt, rateOverride, amountExTax, amountIncTax,
        destination: (cs && cs.destination) || '', ntn: (cs && cs.ntn) || '',
      });
    });
  }
  // Search pass: rows that matched, plus their linked partners' rows so a
  // shared-invoice pair can still merge; after the merge only rows holding
  // at least one matching job stay (a merged row ORs the flag).
  const hitSets = new Set(out.filter(r => r.searchHit && r.linkGroup).map(r => r.linkGroup));
  const merged = mergeLinkedShipmentRows(out.filter(r => r.searchHit || (r.linkGroup && hitSets.has(r.linkGroup))))
    .filter(r => r.searchHit);
  out.length = 0;
  out.push(...merged.filter(saleReportRowPassesNewFilters));
  // Sort by whichever field the "Sort by" dropdown picked, ascending or
  // descending per the toggle. Rows with no comparable value (e.g. no
  // parseable Delivered date) sort to the end either direction.
  const dir = sortDir === 'desc' ? -1 : 1;
  const keyFor = (r) => {
    switch (sortBy) {
      case 'name':         return String(r.name || '').toLowerCase();
      case 'client':       return String(r.client || '').toLowerCase();
      case 'delivered':    return r.deliveredAtRaw;
      case 'invoice':      return String(r.challan || '').trim();
      case 'deliveredQty': return +r.cartons || 0;
      case 'amount':       return r.amountIncTax;
      case 'id': default:  return r.id;
    }
  };
  out.sort((a, b) => {
    const ka = keyFor(a), kb = keyFor(b);
    const aNil = ka === null || ka === undefined || ka === '';
    const bNil = kb === null || kb === undefined || kb === '';
    if (aNil && bNil) return 0;
    if (aNil) return 1;
    if (bNil) return -1;
    // numeric: "822" sorts before "1131", as numbers should.
    if (typeof ka === 'string') return dir * ka.localeCompare(kb, undefined, { numeric: true });
    return dir * (ka - kb);
  });
  return out;
}
// ── Linked jobs on one invoice read as one shipment ──────────────
// Jobs that went out together on one DC are one line on that DC, so they are
// one line here. Two conditions, both required: the jobs are in the same link
// set, AND the shipments carry the same invoice number. Same invoice without
// a link is a coincidence - two separate jobs that happened to share a number
// - and stays two rows, by explicit instruction.
//
// It is worked out here, at read time, rather than when the delivery is
// recorded. That is what makes the late case work: ship first, type the
// invoice numbers in afterwards, and the rows join themselves the moment the
// two numbers match.
//
// Quantities add up. Everything else shows once if the members agree and
// space-separated if they do not ("290 320"), so a difference is never
// hidden. The job name is the exception: the newest job's name is used, since
// slight wording changes between reprints are not worth printing twice.
const SALE_MERGE_ADDITIVE = [
  'cartons', 'cartonQty', 'poQty', 'cartonsPackets', 'wastage', 'readyQty', 'packetsView',
  'wastageSheets', 'wastageKg', 'issuedKg', 'amountExTax', 'taxAmt', 'amountIncTax',
  // Per-delivery now, so they add like the rest - left out, two jobs'
  // packets were joined as text ("10 12.5") and the cell read NaN.
  'packets', 'wastagePackets', 'packetsShown', 'sheetsPackets',
  // Linked jobs on one invoice: their printed totals add up too.
  'ucJob',
];
const SALE_REPORT_MERGE = { additive: SALE_MERGE_ADDITIVE, perUnit: true };
// Linked jobs, as sets. A job can say it is linked three ways: the link set
// number (link_group_id), the partner field the "Linked with E-x" chip reads
// (linked_job_id), and each delivery recorded through Deliver Linked Jobs
// (deliveries[].linked_job_id). The reports used to read only the first, so
// jobs whose chip said "linked" could still sit on two rows. All three join
// jobs into one set here; returns jobId -> set key (null when on its own).
function jobLinkSetResolver(list) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    parent.set(x, r);
    return r;
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) { if (ra < rb) parent.set(rb, ra); else parent.set(ra, rb); }
  };
  for (const j of (list || [])) {
    if (!j || !j.id) continue;
    const me = 'j' + j.id;
    find(me);
    if (j.link_group_id) union(me, 'g' + j.link_group_id);
    if (j.linked_job_id) union(me, 'j' + j.linked_job_id);
    for (const d of (Array.isArray(j.deliveries) ? j.deliveries : [])) {
      if (d && d.linked_job_id) union(me, 'j' + d.linked_job_id);
    }
  }
  // A set is only a set with two or more jobs in it.
  const size = new Map();
  for (const k of parent.keys()) if (k[0] === 'j') { const r = find(k); size.set(r, (size.get(r) || 0) + 1); }
  return (id) => {
    const k = 'j' + id;
    if (!parent.has(k)) return null;
    const r = find(k);
    return (size.get(r) || 0) >= 2 ? r : null;
  };
}
// Invoice numbers compared by their letters and digits only, so "INV-1131",
// "inv 1131" and "Inv.1131" are one invoice - same "names, not the spaces"
// rule as Company Settings.
function invoiceMatchKey(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
function mergeLinkedShipmentRows(rows, cfg) {
  const conf = cfg || SALE_REPORT_MERGE;
  const groups = new Map();
  const order = [];
  for (const r of rows) {
    const inv = invoiceMatchKey(r.challan);
    // No link set, or no invoice number yet: nothing to merge against.
    const key = (r.linkGroup && inv) ? 'g' + r.linkGroup + '|' + inv : null;
    if (!key) { order.push({ single: r }); continue; }
    if (!groups.has(key)) { const g = { key, rows: [] }; groups.set(key, g); order.push({ group: g }); }
    groups.get(key).rows.push(r);
  }
  return order.map(entry => entry.single ? entry.single : mergeShipmentGroup(entry.group.rows, conf));
}
function mergeShipmentGroup(rows, conf) {
  if (rows.length === 1) return rows[0];
  const additive = (conf && conf.additive) || SALE_MERGE_ADDITIVE;
  // Newest job first for the name; everything else reads in job order.
  const byId = [...rows].sort((a, b) => a.id - b.id);
  const newest = byId[byId.length - 1];
  const out = { ...byId[0] };
  const num = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const parts = {};
  for (const key of additive) {
    const vals = byId.map(r => r[key]);
    // A column every member left blank stays blank rather than becoming 0.
    if (vals.every(v => v === null || v === undefined || v === '')) { out[key] = vals[0]; continue; }
    out[key] = vals.reduce((a, v) => a + num(v), 0);
    parts[key] = vals.map(v => (v === null || v === undefined || v === '') ? 0 : num(v));
  }
  // Per-unit figures are not quantities: adding the weight of one packet
  // twice, or two percentages, would both be nonsense.
  //   Packet/KG - one figure when the papers match, both when they differ.
  //   Wastage KGs % - recomputed from the merged weights, the same way the
  //   report's own Total row does it.
  if (conf && conf.perUnit) {
    const packKgs = byId.map(r => r.packKg).filter(v => v !== null && v !== undefined);
    const samePackKg = packKgs.length && packKgs.every(v => Math.abs(v - packKgs[0]) < 0.0001);
    out.packKg = packKgs.length ? packKgs[0] : null;
    if (packKgs.length && !samePackKg) parts.packKg = packKgs.slice();
    out.wastageKgPct = (out.issuedKg > 0 && out.wastageKg !== null && out.wastageKg !== undefined)
      ? (out.wastageKg * 100 / out.issuedKg)
      : null;
  }
  // Everything else: once when they agree, space-separated when they differ.
  const SKIP = new Set([...additive, 'packKg', 'wastageKgPct', 'name', 'id',
                        'deliveredAtRaw', 'deliveryIndex', 'linkGroup',
                        'createdAtRaw', 'shipments', 'shipmentIndex', 'shipmentOfJob']);
  for (const key of Object.keys(byId[0])) {
    if (SKIP.has(key)) continue;
    const seen = [];
    for (const r of byId) {
      const v = r[key];
      if (typeof v === 'boolean') { if (!seen.length) seen.push(v); else seen[0] = seen[0] || v; continue; }
      const str = (v === null || v === undefined) ? '' : String(v);
      if (str !== '' && !seen.includes(str)) seen.push(str);
    }
    if (typeof byId[0][key] === 'boolean') { out[key] = seen[0] === true; continue; }
    out[key] = seen.length <= 1 ? (seen[0] === undefined ? byId[0][key] : seen[0]) : seen.join(' ');
  }
  out.name = newest.name || byId[0].name || '';
  out.batchNo = [...new Set(byId.map(r => String(r.batchNo || '').trim()).filter(Boolean))].join(' ');
  out.id = newest.id;                 // sorting and "open the job card" use the newest
  out.idDisplay = byId.map(r => 'E-' + r.id).join(' ');
  out.deliveredAtRaw = Math.max(...byId.map(r => r.deliveredAtRaw || 0));
  // Jobs Report only: keep the newest created date and every shipment behind
  // the row, so its own sorting and footer still work.
  if ('createdAtRaw' in byId[0]) {
    out.createdAtRaw = byId.reduce((acc, r) => (!acc || (r.createdAtRaw && r.createdAtRaw > acc)) ? r.createdAtRaw : acc, null);
    out.createdAt = newest.createdAt;
  }
  if (Array.isArray(byId[0].shipments)) out.shipments = [].concat(...byId.map(r => r.shipments || []));
  out._merged = byId.map(r => r.id);
  out._parts = parts;
  if (conf === JOBS_REPORT_MERGE) out._jobRows = jrJobRows(byId);
  return out;
}

// ── Excel-style column filters (Paper/Machine/Coatings/Rate) ──────
// Options always come from the FULL, unfiltered job set — not from
// whatever the other filters currently narrow things to — so a column's
// own picker never loses an option just because another filter is active
// (a simpler, non-cascading version of Excel's autofilter).
// A job's coatings, one per entry — `j.coatings` is an array, but an entry
// can itself be a comma-joined string, so split those too. This is what
// makes the Coatings filter list "UV", "Lamination", "Emboss" separately
// instead of every combination a job happens to carry.
// Sale Report product tabs. Box gathers every boxed product — syrup and
// suspension bottles, tablets, capsules, and plain unit cartons; the other
// three map straight onto detectProductType()'s categories. A product that
// matches none of them (e.g. Sachet) has no tab of its own and is only
// reachable from All, so picking a tab never silently loses rows.
// 'waste' is not a product at all: it's a blank template for board sold as
// waste, which has its own columns and no job rows behind it.
const SALE_REPORT_TABS = [
  { key: 'all',      label: 'All' },
  { key: 'box',      label: 'Box' },
  { key: 'labels',   label: 'Labels' },
  { key: 'leaflets', label: 'Leaflets' },
  { key: 'waste',    label: 'Waste of Board' },
];
const SALE_REPORT_WASTE_TAB = 'waste';
// Leaflets and labels are the only products named as such; everything else
// printed here is a box, whether the name says so (syrup, tab/tablet,
// cap/capsule, uc/unit carton) or carries no product word at all. So only
// those two are matched, and Box is what's left over.
// Order matters: "Tablet Leaflet" is a leaflet, not a box.
const SALE_REPORT_TAB_WORDS = [
  ['leaflets', ['leaf', 'leaflet', 'leaflets']],
  ['labels',   ['label', 'labels', 'sticker', 'stickers']],
];
function saleReportTabFor(job) {
  const tokens = String((job && job.name) || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const [tab, words] of SALE_REPORT_TAB_WORDS)
    if (tokens.some(t => words.includes(t))) return tab;
  return 'box';
}
function splitCoatings(coatings) {
  if (!Array.isArray(coatings)) return [];
  return [...new Set(coatings
    .flatMap(c => String(c == null ? '' : c).split(','))
    .map(c => c.trim())
    .filter(Boolean))];
}
// One place that turns a report ROW into the string a column filter deals
// in - the dropdown options and the row matching both read it, so they can
// never disagree.
function saleReportColValue(field, r) {
  const num = (v) => (v === '' || v === null || v === undefined) ? ''
    : (Number.isInteger(+v) ? (+v).toLocaleString() : (+v).toFixed(2));
  switch (field) {
    case 'sheetSize':   return String(r.sheetSize || '');
    case 'paperType':   return String(r.paperType || '');
    case 'ups':         return String(r.ups ?? '').trim();
    case 'plates':      return String(r.plates ?? '').trim();
    case 'rate':        return r.rate !== null && r.rate !== undefined ? fmtRate(r.rate) : '';
    case 'sheetL':      return String(r.sheetL ?? '').trim();
    case 'sheetW':      return String(r.sheetW ?? '').trim();
    case 'sheetGsm':    return String(r.sheetGsm ?? '').trim();
    case 'packets':     return num(r.packetsShown !== undefined ? r.packetsShown : r.packets);
    case 'client':      return String(r.client || '').trim();
    case 'ntn':         return String(r.ntn || '').trim();
    case 'destination': return String(r.destination || '').trim();
    default:            return '';
  }
}
// Dropdown options come from the rows THEMSELVES, with this one column's
// own filter lifted (Excel's rule) - so per-shipment figures like Packets
// list exactly the values on screen.
function saleReportColumnOptions(field) {
  const saved = saleReportState.colFilters[field] || [];
  saleReportState.colFilters[field] = [];
  let rows = [];
  try { rows = buildSaleReportRows(); } finally { saleReportState.colFilters[field] = saved; }
  const set = new Set();
  for (const r of rows) {
    if (field === 'coatings') {
      String(r.coatings || '').split(',').map(x => x.trim()).filter(Boolean).forEach(c => set.add(c));
      continue;
    }
    const v = saleReportColValue(field, r);
    if (v) set.add(v);
  }
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
const SALE_REPORT_COL_LABELS = { sheetSize: 'Sheet Size', paperType: 'Paper Type', ups: 'UPS', coatings: 'Coatings', plates: 'Plates', rate: 'Rate per UC',
  sheetL: 'Length', sheetW: 'Width', sheetGsm: 'GSM', packets: 'Packets', client: 'Company', ntn: 'NTN', destination: 'Destination' };
// Search-only columns: clicking their green arrow opens a single search
// box, no dropdown - these hold near-unique values (dates, invoice and PO
// numbers, names) where a checkbox list would be as long as the report.
const SALE_COL_SEARCH_FIELDS = {
  delivered: { label: 'Delivery Date',     get: r => r.deliveredAt },
  invoice:   { label: 'Invoice No.',       get: r => r.challan },
  msi:       { label: 'MSI No.',           get: r => r.msiNo },
  job:       { label: 'Job Card No.',      get: r => r.idDisplay || ('E-' + r.id) },
  po:        { label: 'PO No.',            get: r => r.poNo },
  fbr:       { label: 'E-FBR Invoice No.', get: r => r.fbrNo },
  name:      { label: 'Job Name',          get: r => r.name },
};
const SALE_COL_DROPDOWN_NEW = ['sheetL', 'sheetW', 'sheetGsm', 'packets', 'client', 'ntn', 'destination'];
function saleReportRowPassesNewFilters(r) {
  const cf = saleReportState.colFilters || {};
  const cs = saleReportState.colSearch || {};
  for (const f of SALE_COL_DROPDOWN_NEW) {
    const picks = cf[f] || [];
    if (picks.length && !picks.includes(saleReportColValue(f, r))) return false;
  }
  for (const [f, def] of Object.entries(SALE_COL_SEARCH_FIELDS)) {
    if (Array.isArray(cs[f])) { if (cs[f].length && !cs[f].includes(String(def.get(r) ?? '').trim())) return false; continue; }
    const q = String(cs[f] || '').trim().toLowerCase();
    if (q && !searchMatch(def.get(r), q)) return false;
  }
  return true;
}
// Small Excel-style filter triangle next to a header's text — always
// green so the column reads as filterable at a glance, and bolder/darker
// while a filter is actually on.
function saleReportColHeaderHtml(field, label) {
  const active = (saleReportState.colFilters[field] || []).length > 0;
  return `${esc(label)} <button type="button" onclick="event.stopPropagation(); saleReportColFilterModal('${field}')" title="Filter ${esc(label)}" style="background:none;border:none;cursor:pointer;padding:0 0 0 2px;font-size:${active ? '16px' : '14px'};line-height:1;vertical-align:middle;color:${active ? '#166534' : '#22c55e'};font-weight:${active ? '900' : '700'};">&#9660;</button>`;
}
// Same green triangle for a search-only column - opens the search box.
function saleReportColSearchHeaderHtml(field, label) {
  const active = String((saleReportState.colSearch || {})[field] || '').trim() !== '';
  const sorted = saleReportState.sortBy === field
    ? ` <span title="Sorted ${saleReportState.sortDir === 'desc' ? 'largest to smallest' : 'smallest to largest'}" style="color:#166534;font-weight:900;">${saleReportState.sortDir === 'desc' ? '&#8595;' : '&#8593;'}</span>` : '';
  return `${esc(label)}${sorted} <button type="button" onclick="event.stopPropagation(); saleReportColSearchModal('${field}')" title="Search ${esc(label)}" style="background:none;border:none;cursor:pointer;padding:0 0 0 2px;font-size:${active ? '16px' : '14px'};line-height:1;vertical-align:middle;color:${active ? '#166534' : '#22c55e'};font-weight:${active ? '900' : '700'};">&#9660;</button>`;
}
function saleReportColSearchModal(field) {
  colSearchPickerModal('sale', field);
}
// Excel-style search for the near-unique columns (Invoice, PO, dates, job
// no., name...): as you type, the values that REALLY exist in that column
// drop down, and clicking one filters to it. Type something that is not
// there ("900") and nothing drops down - it cannot be applied, so the
// report can never be filtered into an empty table by a typo.
// Values come from the rows with this column's own search lifted (the same
// Excel rule the dropdown columns follow).
let _colSearchCtx = null;
function colSearchPickerModal(kind, field) {
  const isSale = kind === 'sale';
  const st   = isSale ? saleReportState : jobsReportState;
  const def  = (isSale ? SALE_COL_SEARCH_FIELDS : JR_COL_SEARCH_FIELDS)[field];
  if (!def) return;
  if (!st.colSearch) st.colSearch = {};
  const saved = st.colSearch[field];
  delete st.colSearch[field];
  let rows = [];
  try { rows = isSale ? buildSaleReportRows() : buildJobsReportRows(); }
  finally { if (saved !== undefined) st.colSearch[field] = saved; }
  const values = [...new Set(rows.map(r => String(def.get(r) ?? '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  _colSearchCtx = { kind, field, values, shown: [], picked: Array.isArray(saved) ? saved.filter(v => values.includes(v)) : [] };
  const cur = Array.isArray(saved) ? '' : String(saved || '');
  // Invoice No. (Sale Report) also sorts, so an export comes out in invoice order.
  const canSort = isSale && field === 'invoice';
  const sortOn = canSort && saleReportState.sortBy === 'invoice' ? saleReportState.sortDir : '';
  const sortRow = canSort ? `<div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
      <button type="button" class="btn btn-sm${sortOn === 'asc' ? ' btn-primary' : ''}" onclick="srSortByColumn('invoice', 'asc')">Smallest to largest</button>
      <button type="button" class="btn btn-sm${sortOn === 'desc' ? ' btn-primary' : ''}" onclick="srSortByColumn('invoice', 'desc')">Largest to smallest</button>
    </div>` : '';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2 style="margin:0 0 10px;font-size:16px;">Search: ${esc(def.label)}</h2>
    ${sortRow}
    <input type="text" id="srcs-input" value="${esc(cur)}" autocomplete="off" placeholder="Type part of the ${esc(def.label)}..." oninput="colSearchSuggest()" onkeydown="if (event.key === 'Enter') colSearchPickerApply()" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font-size:14px;">
    <div id="srcs-picked" style="margin-top:6px;"></div>
    <div id="srcs-list" style="max-height:45vh;overflow-y:auto;margin-top:6px;"></div>
    <div id="srcs-none" style="display:none;color:#991b1b;font-size:12.5px;padding:8px 2px;"></div>
    <div class="modal-actions">
      <button class="btn" onclick="colSearchPickerSet('')">Clear</button>
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" id="srcs-apply" onclick="colSearchPickerApply()" title="Filter to every value containing what you typed">Apply</button>
    </div>
  </div>`);
  colSearchSuggest();
  const el = document.getElementById('srcs-input');
  if (el) { el.focus(); el.select(); }
}
// Sort the Sale Report by a column from its header filter; re-opens the
// report so the toolbar's Sort by / Asc-Desc show the same choice.
function srSortByColumn(field, dir) {
  saleReportState.sortBy = field;
  saleReportState.sortDir = dir === 'desc' ? 'desc' : 'asc';
  closeModal();
  openSaleReport();
}
function colSearchSuggest() {
  const ctx = _colSearchCtx;
  const el = document.getElementById('srcs-input');
  const list = document.getElementById('srcs-list');
  const none = document.getElementById('srcs-none');
  const apply = document.getElementById('srcs-apply');
  if (!ctx || !el || !list) return;
  const q = el.value.trim().toLowerCase();
  // Nothing typed: no list (the column can hold hundreds of values).
  const hits = q ? ctx.values.filter(v => searchMatch(v, q)) : [];
  ctx.shown = hits.slice(0, 60);
  const mark = (v) => {
    const i = v.toLowerCase().indexOf(q);
    return i < 0 ? esc(v) : esc(v.slice(0, i)) + '<b style="color:#166534;">' + esc(v.slice(i, i + q.length)) + '</b>' + esc(v.slice(i + q.length));
  };
  // Tick boxes (owner, 2026-11-18): tick several - they stay ticked while you search for the next one.
  const picked = ctx.picked || [];
  const pk = document.getElementById('srcs-picked');
  if (pk) pk.innerHTML = picked.length ? `<div style="font-size:11px;font-weight:700;color:#166534;margin-bottom:3px;">Ticked (${picked.length})</div><div style="display:flex;flex-wrap:wrap;gap:4px;">${picked.map((v, i) => `<span style="display:inline-flex;align-items:center;gap:4px;background:#dcfce7;border:1px solid #22c55e;border-radius:12px;padding:1px 4px 1px 9px;font-size:12px;">${esc(v)}<button type="button" onclick="colSearchUntick(${i})" title="Untick" style="border:0;background:none;cursor:pointer;color:#166534;font-weight:900;padding:0 3px;">&times;</button></span>`).join('')}</div>` : '';
  list.innerHTML = ctx.shown.length
    ? `<div style="border:1px solid var(--border);border-radius:8px;padding:4px;">${ctx.shown.map((v, i) =>
        `<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:5px;cursor:pointer;font-size:13px;${picked.includes(v) ? 'background:#bbf7d0;' : ''}"><input type="checkbox" ${picked.includes(v) ? 'checked' : ''} onchange="colSearchTick(${i}, this.checked)"> <span>${mark(v)}</span></label>`).join('')}
        ${hits.length > ctx.shown.length ? `<div style="padding:6px 8px;font-size:11.5px;color:var(--text2);">+ ${hits.length - ctx.shown.length} more — keep typing to narrow</div>` : ''}</div>`
    : '';
  if (none) {
    none.style.display = (q && !hits.length) ? '' : 'none';
    none.textContent = (q && !hits.length) ? 'Nothing in this column matches "' + el.value.trim() + '".' : '';
  }
  // A search that matches nothing cannot be applied (unless something is ticked).
  if (apply) { apply.disabled = !!(q && !hits.length) && !picked.length; apply.textContent = picked.length ? `Apply (${picked.length} ticked)` : 'Apply'; }
}
function colSearchTick(i, on) {
  const ctx = _colSearchCtx;
  if (!ctx || ctx.shown[i] === undefined) return;
  const v = ctx.shown[i];
  ctx.picked = (ctx.picked || []).filter(x => x !== v);
  if (on) ctx.picked.push(v);
  colSearchSuggest();
}
function colSearchUntick(i) {
  const ctx = _colSearchCtx;
  if (!ctx || !ctx.picked) return;
  ctx.picked.splice(i, 1);
  colSearchSuggest();
}
function colSearchPickerPick(i) {
  const ctx = _colSearchCtx;
  if (!ctx || ctx.shown[i] === undefined) return;
  colSearchPickerSet(ctx.shown[i]);
}
function colSearchPickerApply() {
  const ctx = _colSearchCtx;
  const el = document.getElementById('srcs-input');
  if (!ctx || !el) return;
  if ((ctx.picked || []).length) { colSearchPickerSet(ctx.picked.slice()); return; }   // the ticked values
  const q = el.value.trim();
  if (q && !ctx.values.some(v => searchMatch(v, q))) return;   // nothing there - stay put
  colSearchPickerSet(q);
}
function colSearchPickerSet(v) {
  const ctx = _colSearchCtx;
  if (!ctx) return;
  if (ctx.kind === 'sale') srColSearchApply(ctx.field, v);
  else jrColSearchApply(ctx.field, v);
}
function srColSearchApply(field, forced) {
  const el = document.getElementById('srcs-input');
  const v = forced !== undefined ? forced : (el ? el.value : '');
  if (!saleReportState.colSearch) saleReportState.colSearch = {};
  saleReportState.colSearch[field] = Array.isArray(v) ? v : String(v || '').trim();
  closeModal();
  renderSaleReport();
}
// Excel-style checkbox row — green background while checked, same "this
// one's selected" signal as a spreadsheet's own filter picker.
function _srcfRowHtml(o, checked) {
  return `<label class="srcf-opt-row" data-text="${esc(o.toLowerCase())}" style="display:flex;align-items:center;gap:8px;padding:5px 6px;font-size:13px;border-radius:5px;cursor:pointer;${checked ? 'background:#bbf7d0;' : ''}">
    <input type="checkbox" class="srcf-opt" value="${esc(o)}" ${checked ? 'checked' : ''} onchange="srColFilterOptChanged(this)">
    ${esc(o)}
  </label>`;
}
function saleReportColFilterModal(field) {
  const options = saleReportColumnOptions(field);
  const selected = saleReportState.colFilters[field] || [];
  const label = SALE_REPORT_COL_LABELS[field] || field;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2 style="margin:0 0 10px;font-size:16px;">Filter: ${esc(label)}</h2>
    ${options.length ? `
      <input type="text" id="srcf-search" placeholder="Search ${esc(label)}..." oninput="srColFilterSearch(this.value)" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;margin-bottom:8px;font-size:13px;">
      <div style="max-height:50vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px;">
        <label style="display:flex;align-items:center;gap:8px;padding:4px 0 6px;font-weight:700;border-bottom:1px solid var(--border);margin-bottom:4px;">
          <input type="checkbox" id="srcf-all" ${options.length && selected.length === options.length ? 'checked' : ''} onchange="srColFilterToggleAll(this.checked)"> (Select All)
        </label>
        <div id="srcf-list">${options.map(o => _srcfRowHtml(o, selected.includes(o))).join('')}</div>
        <div id="srcf-noresults" style="display:none;color:var(--text3);font-style:italic;padding:8px 0;">No matches.</div>
      </div>` : `<div style="color:var(--text3);font-style:italic;padding:12px 0;">No values to filter yet.</div>`}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="srColFilterApply('${field}')">Apply</button>
    </div>
  </div>`);
}
function srColFilterSearch(q) {
  const term = String(q || '').trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll('.srcf-opt-row').forEach(row => {
    const match = !term || searchMatch(row.dataset.text, term);
    row.style.display = match ? '' : 'none';
    if (match) visible++;
  });
  const none = document.getElementById('srcf-noresults');
  if (none) none.style.display = visible ? 'none' : '';
}
function srColFilterToggleAll(checked) {
  // Only touches rows the search box is currently showing, same as
  // Excel's own "search + select all" combo.
  document.querySelectorAll('.srcf-opt-row').forEach(row => {
    if (row.style.display === 'none') return;
    const cb = row.querySelector('.srcf-opt');
    cb.checked = checked;
    row.style.background = checked ? '#bbf7d0' : '';
  });
}
function srColFilterOptChanged(cb) {
  const row = cb.closest('.srcf-opt-row');
  if (row) row.style.background = cb.checked ? '#bbf7d0' : '';
  const all = [...document.querySelectorAll('.srcf-opt')];
  const allEl = document.getElementById('srcf-all');
  if (allEl) allEl.checked = all.every(el => el.checked);
}
function srColFilterApply(field) {
  const all = [...document.querySelectorAll('.srcf-opt')];
  const checked = all.filter(el => el.checked).map(el => el.value);
  // The boxes mean literally "show me these". Picking none — or picking
  // every one, which comes to the same thing — is no filter at all.
  saleReportState.colFilters[field] = (checked.length === all.length) ? [] : checked;
  closeModal();
  renderSaleReport();
}
// Waste of Board: board sold as waste isn't a job, so this tab is a blank
// sheet to fill in by hand after export. It carries its own columns — note
// the two fixed tax rates instead of the usual editable Sale Tax %.
// Each entry maps to a finance.waste_board_sales column; `key` is that column
// name, so a cell edit patches exactly the field it sits under.
// The fourth value is the cell width, matching the widths the other tabs give
// their equivalent columns — without it the table stretches these 14 columns
// across the full width, where the other tabs have 34 to fill it with.
const SALE_REPORT_WASTE_FIELDS = [
  ['entry_date',     'Date',                  false, 90],
  ['invoice_no',     'Invoice No.',           false, 90],
  ['msi_no',         'MSI No.',               false, 85],
  ['fbr_no',         'E-FBR Invoice No.',     false, 105],
  ['job_name',       'Job Name',              false, 150],
  ['qty',            'Delivered Qty',         true,  90],
  ['rate',           'Rate per UC',           true,  85],
  ['amount_ex_tax',  'Amount Excl. Tax',      true,  100],
  ['tax18',          'Sale Tax 18%',          true,  90],
  ['tax4',           'Sale Tax 4%',           true,  90],
  ['amount_inc_tax', 'Amount Incl. Sale Tax', true,  110],
  ['company',        'Company',               false, 120],
  ['ntn',            'NTN',                   false, 100],
  ['destination',    'Destination',           false, 110],
];
// Excel wants REAL numbers in number columns: thousands commas stripped,
// no words tacked on ("(PARTIAL)", "copies", "+ ready"). A value that is not
// a clean number (e.g. a merged row's "25 20") stays as it reads.
function xlNum(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : '';
  const t = String(v).replace(/,/g, '').trim();
  if (t === '') return '';
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : String(v).trim();
}
// Reference numbers (Invoice / PO / MSI / E-FBR): a number when it IS a
// plain number Excel can hold exactly (up to 15 digits, no leading zero,
// which a number would drop); anything else stays text.
function xlRef(v) {
  const t = String(v == null ? '' : v).trim();
  return /^[1-9]\d{0,14}$/.test(t) ? Number(t) : t;
}
function saleReportWasteCols() {
  return SALE_REPORT_WASTE_FIELDS.map(([key, label, right, width]) => ({
    key, label, right: !!right, width,
    cell: r => esc(r[key] || ''),
    xl: r => right ? xlNum(r[key]) : (['invoice_no', 'msi_no', 'fbr_no'].includes(key) ? xlRef(r[key]) : (r[key] || '')),
    pr: r => esc(r[key] || ''),
  }));
}
// The Sale Report's columns, in display order. Screen, Excel and print all read this one
// list, so they can never drift apart. cell = screen HTML, xl = Excel value, pr = print HTML.
// total: which totals figure sits under the column (screen totals row, shown with the totals permission).
function saleReportCols(tabOverride) {
  // Figures keep up to 3 decimals (owner, 2026-10-07: 2.58345 -> 2.583, not
  // 2.6) on screen, print and Excel; money stays at fmtRate's 2.
  const srNum = n => (+n).toLocaleString(undefined, { maximumFractionDigits: 3 });
  const srXl  = n => +(+n).toFixed(3);
  const fmt = n => !n && n !== 0 ? '' : srNum(n);
  // A merged row shows what each job contributed - "24,000 + 105,700" - so
  // whoever reads the screen can see where the figure came from. The export
  // and the print-out get the single total instead: a spreadsheet has to be
  // able to add the column up, and "24,000 + 105,700" is text, not a number.
  // Returns null when the row is not merged, so each cell falls through to
  // its normal rendering.
  const partsOf = (r, key, fmtOne) => {
    const p = r && r._parts && r._parts[key];
    return (p && p.length > 1) ? p.map(fmtOne).join(' + ') : null;
  };
  const dash = '\u2014';
  const d1 = srNum, d2 = srNum;   // were 1 and 2 decimals
  const sheetsText = r => r.wastageSheets === null || r.wastageSheets === undefined ? '' : d1(r.wastageSheets);
  // A job with a 2nd / 3rd paper: each paper's figure under the total - offcut cyan, else green.
  const partsLine = (r, k, f, sep) => (r.paperParts && !r._merged)
    ? `<div style="font-size:10.5px;font-weight:600;white-space:nowrap;">${r.paperParts.map(x => `<span style="color:${x.offcut ? '#0891b2' : '#15803d'};">${x.label} ${x[k] === null || x[k] === undefined ? '—' : f(x[k])}</span>`).join(sep || ' · ')}</div>` : '';
  // The 2nd / 3rd paper under the main one (Sheet Size / Paper Type) - offcut cyan, else green.
  const extraLines = (r, f) => (Array.isArray(r.extraPapers) && r.extraPapers.length && !r._merged)
    ? r.extraPapers.map(e => `<div style="font-size:10.5px;font-weight:600;white-space:nowrap;color:${e.offcut ? '#0891b2' : '#15803d'};">${e.label}: ${esc(f(e))}</div>`).join('') : '';
  const nameWithBatch = r => String(r.name || '') + (r.batchNo ? ' — ' + r.batchNo : '');
  const tab = tabOverride || saleReportState.tab || 'all';
  if (tab === SALE_REPORT_WASTE_TAB) return saleReportWasteCols();
  return [
    { key: 'delivered', label: 'Delivery Date', search: 'delivered', cell: r => esc(r.deliveredAt) + jrLateHtml(r), xl: r => r.deliveredAt, pr: r => esc(r.deliveredAt) + jrLateHtml(r) },
    { key: 'invoice', label: 'Invoice No.', search: 'invoice', cell: (r, c) => c.editCell(r, 'notes', r.challan, 90), xl: r => xlRef(r.challan), pr: r => esc(r.challan || '') },
    { key: 'msi', label: 'MSI No.', search: 'msi', cell: (r, c) => c.editCell(r, 'msi_no', r.msiNo, 90), xl: r => xlRef(r.msiNo), pr: r => esc(r.msiNo || '') },
    { key: 'job', label: 'Job Card No.', search: 'job',
      cell: r => (r._merged && r._merged.length > 1)
        ? r._merged.map(mid => `<span onclick="event.stopPropagation(); openEdit(${mid})" title="Open Job E-${mid}" style="cursor:pointer;font-weight:600;text-decoration:underline;text-underline-offset:2px;">E-${mid}</span>`).join(' ')
        : esc(r.idDisplay),
      xl: r => r.idDisplay, pr: r => esc(r.idDisplay) },
    { key: 'po', label: 'PO No.', search: 'po', cell: (r, c) => c.editCell(r, 'po_no', r.poNo, 90), xl: r => xlRef(r.poNo), pr: r => esc(r.poNo) },
    { key: 'fbr', label: 'E-FBR Invoice No.', search: 'fbr', cell: (r, c) => c.editCell(r, 'fbr_no', r.fbrNo, 100), xl: r => xlRef(r.fbrNo), pr: r => esc(r.fbrNo || '') },
    // Batch No. has no column of its own — it reads as part of the job name.
    { key: 'name', label: 'Job Name', search: 'name',
      cell: r => esc(nameWithBatch(r)) + (r.isShadeCard ? ' <span style="display:inline-block;background:#fce7f3;color:#9d174d;font-weight:800;font-size:9px;letter-spacing:0.04em;text-transform:uppercase;padding:1px 6px;border-radius:999px;vertical-align:middle;">Shade Card</span>' : ''),
      xl: r => r.isShadeCard ? nameWithBatch(r) + ' (Shade Card)' : nameWithBatch(r),
      pr: r => esc(nameWithBatch(r)) + (r.isShadeCard ? ' <b>(Shade Card)</b>' : '') },
    { key: 'cartons', label: 'Delivered UC Qty', right: true, total: 'cartons',
      cell: r => `<span title="${esc(r.delivTip || '')}">${partsOf(r, 'cartons', v => (+v).toLocaleString()) || r.cartons.toLocaleString()}${jrNotesHtml(jrDelivNotes(r))}</span>`,
      // A plain number - no "(PARTIAL)" / "copies" words, so Excel can add it up.
      xl: r => xlNum(r.cartons),
      pr: r => r.cartons.toLocaleString() + ((r.isShadeCard && r.cartons) ? ' copies' : '') + jrNotesHtml(jrDelivNotes(r)) },
    { key: 'sheetSize', label: 'Sheet Size', filter: 'sheetSize', cell: r => esc(r.sheetSize) + extraLines(r, e => [e.size, e.gsm].filter(Boolean).join(' ') || '—'), xl: r => r.sheetSize, pr: r => esc(r.sheetSize) },
    { key: 'sheetL', label: 'Length', right: true, filter: 'sheetL', cell: r => esc(String(r.sheetL)), xl: r => xlNum(r.sheetL), pr: r => esc(String(r.sheetL)) },
    { key: 'sheetW', label: 'Width', right: true, filter: 'sheetW', cell: r => esc(String(r.sheetW)), xl: r => xlNum(r.sheetW), pr: r => esc(String(r.sheetW)) },
    { key: 'sheetGsm', label: 'GSM', right: true, filter: 'sheetGsm', cell: r => esc(r.sheetGsm), xl: r => xlNum(r.sheetGsm), pr: r => esc(r.sheetGsm) },
    // Labels / Leaflets show SHEETS here, everything else packets. The header
    // follows the tab; on All, sheet rows carry a small "sheets" tag.
    // Boxes: packets. Labels / Leaflets: sheets (the job card's), no packets beside them
    // (owner, 2026-11-10). A 2nd / 3rd paper: the total, and each paper below it ("1st 16 + 2nd 5").
    // A box row with one paper keeps its typing box (packets set the shipment's UC).
    { key: 'packets', label: (tab === 'labels' || tab === 'leaflets') ? 'Sheets' : (tab === 'all' ? 'Packets / Sheets' : 'Packets'),
      right: true, total: 'packetsView', filter: 'packets',
      cell: (r, c) => {
        const r3 = v => Math.round((+v || 0) * 1000) / 1000, r2 = v => fmt(Math.round(v * 100) / 100);
        const canType = c && c.packetsCell && !r._merged && r.pkPerUc > 0;
        const mark = r.pkMiss ? warnMarkHtml(r.pkMiss) : r._merged ? '' : pkOverMarkHtml(r.pkOver);
        const miss = r.pkMiss ? jrNotesHtml(['Unmatched']) : '';
        const box = tail => `<div style="display:flex;align-items:center;justify-content:flex-end;gap:5px;white-space:nowrap;">${mark}${c.packetsCell(r)}${tail}</div>`;
        if (r.packetsUnit === 'sheets') return (canType
          ? box(' <span style="font-size:11px;color:var(--text2);">sheets</span>') + partsLine(r, 'shown', r2, ' + ')
          : `${mark}${fmt(r3(r.packetsShown))} sheets` + partsLine(r, 'shown', r2, ' + ')) + miss;
        if (r.paperParts && !r._merged) return (canType ? box('') : mark + fmt(r3(r.packetsView))) + partsLine(r, 'pkView', r2, ' + ') + miss;
        return (canType ? box('') : mark + fmt(r3(r.packetsView))) + miss;
      },
      totalCell: t => [t.packetsView ? fmt(Math.round(t.packetsView * 1000) / 1000) + (t.sheetsView ? ' pkts' : '') : '',
        t.sheetsView ? fmt(Math.round(t.sheetsView * 1000) / 1000) + ' sheets' : ''].filter(Boolean).join(' + '),
      xl: r => { const v = r.packetsUnit === 'sheets' ? r.packetsShown : r.packetsView; return v ? srXl(v) : ''; },
      pr: r => (r.packetsUnit === 'sheets' ? fmt(Math.round((+r.packetsShown || 0) * 1000) / 1000) + (tab === 'all' ? ' sheets' : '') : fmt(Math.round((+r.packetsView || 0) * 1000) / 1000)) + (r.pkMiss ? jrNotesHtml(['Unmatched']) : '') },
    { key: 'ups', label: 'UPS', right: true, filter: 'ups', cell: r => esc(r.ups), xl: r => xlNum(r.ups), pr: r => esc(r.ups) },
    { key: 'cartonQty', label: 'Printed UC Qty', right: true, total: 'cartonQty',
      // The row's share, with the job's printed total beside it when they
      // differ ("300,000 / 1,350,000") - the typing box stays as it was.
      cell: (r, c) => (c && c.qtyCell && !r._merged)
        ? `<div style="display:flex;align-items:center;justify-content:flex-end;gap:5px;white-space:nowrap;">${c.qtyCell(r, 'uc_qty', r.cartonQty, r.ucTyped, r.ucCalc)}${ucWithJobTotal(r.cartonQty, r.ucJob, fmt, true).replace(/^[^<]*/, '')}</div>`
        : (partsOf(r, 'cartonQty', v => (+v).toLocaleString()) || ucWithJobTotal(r.cartonQty, r.ucJob, fmt, true)),
      xl: r => xlNum(r.cartonQty), pr: r => ucWithJobTotal(r.cartonQty, r.ucJob, fmt, false) },
    { key: 'poQty', label: 'PO Qty', right: true, total: 'poQty', cell: r => partsOf(r, 'poQty', v => (+v).toLocaleString()) || esc(r.poQty), xl: r => xlNum(r.poQty), pr: r => esc(r.poQty) },
    { key: 'plates', label: 'Plates', filter: 'plates', cell: r => esc(r.plates), xl: r => xlNum(r.plates), pr: r => esc(r.plates) },
    { key: 'paperType', label: 'Paper Type', filter: 'paperType', cell: r => esc(r.paperType) + extraLines(r, e => e.type || '—'), xl: r => r.paperType, pr: r => esc(r.paperType) },
    { key: 'coatings', label: 'Coatings', filter: 'coatings', cell: r => esc(r.coatings), xl: r => r.coatings, pr: r => esc(r.coatings) },
    { key: 'cartonsPackets', label: 'Carton Shipper', right: true, total: 'cartonsPackets',
      cell: r => partsOf(r, 'cartonsPackets', v => (+v).toLocaleString()) || (r.cartonsPackets > 0 ? r.cartonsPackets.toLocaleString() : '&mdash;'), xl: r => r.cartonsPackets > 0 ? r.cartonsPackets : '', pr: r => r.cartonsPackets > 0 ? r.cartonsPackets.toLocaleString() : dash },
    // Weight of ONE packet: sheet length x width x gsm / 15500 (packWeightKg),
    // the same figure Wastage Weight and Packets Issued Weight are built from.
    { key: 'packetKg', label: 'Packet/KG', right: true,
      cell: r => partsOf(r, 'packKg', v => d2(v)) || (r.packKg === null || r.packKg === undefined ? '&mdash;' : d2(r.packKg)), xl: r => r.packKg === null || r.packKg === undefined ? '' : srXl(r.packKg), pr: r => r.packKg === null || r.packKg === undefined ? dash : d2(r.packKg) },
    // Wastage and Ready share one cell, kept as two numbers: "20 + 430" - the green one is the Ready Qty (produced, not yet shipped).
    { key: 'wastage', label: 'Wastage UPS', right: true, total: 'wastage',
      cell: (r, c) => (c && c.qtyCell && !r._merged) ? c.qtyCell(r, 'wastage_qty', r.wastage, r.wastageTyped, r.wastageCalc)
        : (partsOf(r, 'wastage', v => fmt(v)) || (r.wastage === null ? '&mdash;' : fmt(r.wastage))) + (r.readyQty > 0 ? ' + <span style="color:#166534;font-weight:700;">' + fmt(r.readyQty) + '</span>' : ''),
      totalCell: t => fmt(t.wastage) + (t.readyQty > 0 ? ' + <span style="color:#166534;font-weight:700;">' + fmt(t.readyQty) + '</span>' : ''),
      xl: r => xlNum(r.wastage),
      pr: r => (r.wastage === null ? dash : fmt(r.wastage)) + (r.readyQty > 0 ? ' + <span style="color:#166534;font-weight:bold;">' + fmt(r.readyQty) + '</span>' : '') },
    { key: 'wastageSheets', label: 'Wastage Sheets', right: true,
      cell: r => partsOf(r, 'wastageSheets', v => d1(v)) || (sheetsText(r) + partsLine(r, 'wastageSheets', d1)), totalCell: t => t.wastageSheets ? d1(t.wastageSheets) : '',
      xl: r => r.wastageSheets === null || r.wastageSheets === undefined ? '' : srXl(r.wastageSheets), pr: r => sheetsText(r) },
    { key: 'wastageKg', label: 'Wastage Weight (kg)', right: true,
      cell: r => partsOf(r, 'wastageKg', v => d2(v)) || ((r.wastageKg === null ? '&mdash;' : d2(r.wastageKg)) + partsLine(r, 'wastageKg', d2)), totalCell: t => t.wastageKg ? d2(t.wastageKg) : '', xl: r => r.wastageKg === null ? '' : srXl(r.wastageKg), pr: r => r.wastageKg === null ? dash : d2(r.wastageKg) },
    // Wastage weight as a share of the paper issued: wastage kg x 100 / issued kg.
    // The total is the ratio of the two column totals, not a sum of percentages.
    { key: 'wastageKgPct', label: 'Wastage KGs %', right: true,
      cell: r => r.wastageKgPct === null || r.wastageKgPct === undefined ? '&mdash;' : d2(r.wastageKgPct) + '%',
      totalCell: t => t.issuedKg > 0 ? d2(t.wastageKg * 100 / t.issuedKg) + '%' : '',
      xl: r => r.wastageKgPct === null || r.wastageKgPct === undefined ? '' : srXl(r.wastageKgPct),
      pr: r => r.wastageKgPct === null || r.wastageKgPct === undefined ? dash : d2(r.wastageKgPct) + '%' },
    { key: 'issuedKg', label: 'Packets Issued Weight (kg)', right: true,
      cell: r => partsOf(r, 'issuedKg', v => d2(v)) || ((r.issuedKg === null ? '&mdash;' : d2(r.issuedKg)) + partsLine(r, 'issuedKg', d2)), totalCell: t => t.issuedKg ? d2(t.issuedKg) : '', xl: r => r.issuedKg === null ? '' : srXl(r.issuedKg), pr: r => r.issuedKg === null ? dash : d2(r.issuedKg) },
    { key: 'rate', label: 'Rate per UC', right: true, filter: 'rate', cell: (r, c) => c.rateCell(r), xl: r => xlNum(r.rate), pr: r => r.rate !== null ? fmtRate(r.rate) : dash },
    { key: 'exTax', label: 'Rate Excl. Tax', right: true, total: 'amountExTax', totalPrint: true,
      cell: r => partsOf(r, 'amountExTax', v => fmtRate(v)) || (r.amountExTax !== null ? fmtRate(r.amountExTax) : '&mdash;'), xl: r => r.amountExTax === null ? '' : +r.amountExTax.toFixed(2), pr: r => r.amountExTax !== null ? fmtRate(r.amountExTax) : dash },
    { key: 'taxPct', label: 'Sale Tax', right: true, total: 'taxAmt', totalPrint: true,
      cell: (r, c) => c.taxCell(r),
      xl: r => r.taxAmt === null || r.taxAmt === undefined ? '' : +r.taxAmt.toFixed(2),
      pr: r => r.taxAmt === null || r.taxAmt === undefined ? dash : fmtRate(r.taxAmt) },
    { key: 'incTax', label: 'Rate Incl. Tax', right: true, total: 'amountIncTax', totalPrint: true,
      cell: r => partsOf(r, 'amountIncTax', v => fmtRate(v)) || (r.amountIncTax !== null ? fmtRate(r.amountIncTax) : '&mdash;'), xl: r => r.amountIncTax === null ? '' : +r.amountIncTax.toFixed(2), pr: r => r.amountIncTax !== null ? fmtRate(r.amountIncTax) : dash },
    { key: 'client', label: 'Company', filter: 'client', cell: r => esc(r.client), xl: r => r.client, pr: r => esc(r.client) },
    { key: 'ntn', label: 'NTN', filter: 'ntn', cell: r => esc(r.ntn), xl: r => r.ntn, pr: r => esc(r.ntn) },
    { key: 'destination', label: 'Destination', filter: 'destination', cell: r => esc(r.destination), xl: r => r.destination, pr: r => esc(r.destination) },
  ];
}
function renderSaleReport() {
  const rows = buildSaleReportRows();
  const el = document.getElementById('sr-content');
  if (!el) return;
  // The "Filters on" chips and the count sit in the filters' second row, as in the Jobs Report.
  const chipSlot = document.getElementById('sr-chips-slot'), countSlot = document.getElementById('sr-count');
  const onJobs = saleReportState.tab !== SALE_REPORT_WASTE_TAB && rows.length > 0;
  if (chipSlot) chipSlot.innerHTML = onJobs ? reportFilterChipsHtml('sale') : '';
  if (countSlot) countSlot.textContent = onJobs ? `${rows.length} shipment${rows.length === 1 ? '' : 's'}` : '';
  if (saleReportState.tab === SALE_REPORT_WASTE_TAB) { renderSaleReportWasteTab(el); return; }
  if (!rows.length) { el.innerHTML = reportEmptyHtml('sale', 'No delivered jobs match these filters.'); return; }
  const fmt = n => !n && n !== 0 ? '' : (+n).toLocaleString(undefined, { maximumFractionDigits: 3 });   // 3 decimals, as saleReportCols
  const td  = 'style="padding:8px 10px;"';
  const tdR = 'style="padding:8px 10px;text-align:right;"';
  // poQty/cartonQty/wastage/readyQty/packets/cartonsPackets are all
  // JOB-level figures that repeat identically on every shipment row for
  // that job — only `cartons` and the two Amount columns are genuinely
  // per-shipment. Count every job-level figure ONCE per job (its first
  // row here), or a job split across N shipments would inflate them Nx.
  const seenJobsForTotals = new Set();
  // Every row carries per-DELIVERY values in these keys now (UC, packets,
  // weight; wastage on the last row), so the total adds every row. PO Qty
  // is per-row only on MIL rows - normal jobs keep their job-level PO Qty
  // counted once.
  const MIL_PER_ROW_TOTALS = new Set(['poQty', 'cartonQty', 'wastage', 'readyQty', 'packets', 'wastageSheets', 'wastagePackets', 'wastageKg', 'issuedKg']);
  const totals = rows.reduce((a, r) => {
    const ids = r._merged || [r.id];
    const fresh = ids.map((id, i) => i).filter(i => !seenJobsForTotals.has(ids[i]));
    ids.forEach(id => seenJobsForTotals.add(id));
    // once(): a job-level figure counted for the members of this row that
    // have not been counted yet. On a plain row that is the old behaviour -
    // the whole value the first time the job appears, nothing after.
    const once = (key, v) => {
      if (MIL_PER_ROW_TOTALS.has(key) && (r.milPerRow || key !== 'poQty')) return v || 0;
      if (!fresh.length) return 0;
      const p = r._parts && r._parts[key];
      if (!p || !r._merged) return fresh.length ? (v || 0) : 0;
      return fresh.reduce((sum, i) => sum + (+p[i] || 0), 0);
    };
    return {
      poQty:          a.poQty          + once('poQty', parseFloat(String(r.poQty).replace(/[^0-9.\-]/g, ''))),
      cartonQty:      a.cartonQty      + once('cartonQty', parseFloat(String(r.cartonQty).replace(/[^0-9.\-]/g, ''))),
      cartons:        a.cartons        + (+r.cartons || 0),
      cartonsPackets: a.cartonsPackets + (r.cpPerRow === true ? (+r.cartonsPackets || 0) : once('cartonsPackets', +r.cartonsPackets)),
      wastage:        a.wastage        + once('wastage', r.wastage),
      readyQty:       a.readyQty       + once('readyQty', +r.readyQty),
      // Packets and sheets are different units - never added together.
      packets:        a.packets        + (r.packetsUnit === 'sheets' ? 0 : once('packets', +r.packets)),
      packetsView:    (a.packetsView || 0) + (r.packetsUnit === 'sheets' ? 0 : (+r.packetsView || 0)),
      sheetsView:     (a.sheetsView || 0) + (r.packetsUnit === 'sheets' ? (+r.packetsShown || 0) : 0),
      sheetsCount:    (a.sheetsCount || 0) + (r.packetsUnit === 'sheets' ? (+r.packetsShown || 0) : 0),
      sheetsPackets:  (a.sheetsPackets || 0) + (r.packetsUnit === 'sheets' ? (+(r.sheetsPackets ?? r.packets) || 0) : 0),   // reference only
      wastageSheets:  a.wastageSheets  + once('wastageSheets', r.wastageSheets),
      wastagePackets: a.wastagePackets + once('wastagePackets', r.wastagePackets),
      wastageKg:      a.wastageKg      + once('wastageKg', r.wastageKg),
      issuedKg:       a.issuedKg       + once('issuedKg', r.issuedKg),
      amountExTax:    a.amountExTax    + (r.amountExTax  || 0),
      taxAmt:         a.taxAmt         + (r.taxAmt       || 0),
      amountIncTax:   a.amountIncTax   + (r.amountIncTax || 0),
    };
  }, { poQty: 0, cartonQty: 0, cartons: 0, cartonsPackets: 0, wastage: 0, readyQty: 0, packets: 0, wastageSheets: 0, wastagePackets: 0, wastageKg: 0, issuedKg: 0, taxAmt: 0, amountExTax: 0, amountIncTax: 0 });
  const canEditRate   = hasPerm('job_btn_pricing', 'yes');   // per-job Rate / Sale Tax cells, saved via /pricing
  const canEditFields = hasPerm('job_btn_pricing', 'yes');
  // Inline-editable reference-field cell — same PATCH route the job
  // card's Deliveries ledger uses (saveDeliveryEntryField), so a change
  // here and a change there are the exact same write. stopPropagation
  // keeps the click off the row's own "open job card" handler.
  const billRed = 'border-color:#dc2626 !important;background:#fef2f2;';
  const editCell = (r, field, value, maxW) => (canEditFields && !r._merged)
    ? `<input type="text" value="${esc(value)}" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveDeliveryEntryField(${r.id}, ${r.deliveryIndex}, '${field}', this.value)" style="width:100%;min-width:${maxW}px;padding:4px 6px;border:1px solid var(--border);${saleReportState.billOnly && !String(value || '').trim() ? billRed : ''}border-radius:4px;box-sizing:border-box;font-size:12px;">`
    : `<span title="${esc(value)}">${esc(value)}</span>`;
  const rateCell = r => (canEditRate && !r._merged)
    ? `<input type="number" min="0" step="any" value="${r.rate !== null ? esc(String(r.rate)) : ''}" placeholder="&mdash;" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveDeliveryEntryField(${r.id}, ${r.deliveryIndex}, 'rate', this.value)" title="${r.rateOverride ? 'Differs from the product\'s standard rate' : ''}" style="${saleReportState.billOnly && r.rate === null ? billRed : ''}width:75px;padding:3px 5px;border:1px solid var(--border);border-radius:5px;text-align:right;font-size:12px;${r.rateOverride ? RATE_OVERRIDE_STYLE : ''}">`
    : (r.rate !== null ? fmtRate(r.rate) : '&mdash;');
  // The Sale Tax cell leads with the VALUE the percentage comes to
  // (Rs 360 on a 2,000 base at 18%); the % itself stays as the small
  // editable box beside it (or in brackets when read-only).
  const taxCell = r => {
    const amt = (r.taxAmt === null || r.taxAmt === undefined) ? '&mdash;' : fmtRate(r.taxAmt);
    return (canEditRate && !r._merged)
      ? `<div style="display:flex;align-items:center;justify-content:flex-end;gap:5px;white-space:nowrap;"><span style="font-weight:600;">${amt}</span><input type="number" min="0" step="any" value="${esc(String(r.taxPct))}" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveDeliveryEntryField(${r.id}, ${r.deliveryIndex}, 'tax_pct', this.value)" style="width:46px;padding:3px 4px;border:1px solid var(--border);border-radius:5px;text-align:right;font-size:11px;" title="Sale Tax %"><span style="font-size:11px;color:var(--text2);">%</span></div>`
      : `${amt} <span style="font-size:11px;color:var(--text2);">(${fmt(r.taxPct)}%)</span>`;
  };
  // Unit Carton Qty / Wastage: a number box for the invoicing team. A
  // typed figure reads amber (like an overridden rate); clearing the box
  // goes back to the report's own calculation.
  const qtyCell = canEditFields ? (r, field, value, typed, calc) => {
    const calcTxt = (calc === null || calc === undefined) ? 'blank' : (+calc).toLocaleString(undefined, { maximumFractionDigits: 2 });
    const tip = typed ? `Typed by hand — clear the box to go back to the calculated ${calcTxt}` : `Calculated (${calcTxt}) — type a figure to set it by hand`;
    return `<input type="number" min="0" step="any" value="${value === null || value === undefined ? '' : esc(String(+(+value).toFixed(2)))}" placeholder="&mdash;" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveDeliveryEntryField(${r.id}, ${r.deliveryIndex}, '${field}', this.value)" title="${esc(tip)}" style="width:88px;padding:3px 5px;border:1px solid var(--border);border-radius:5px;text-align:right;font-size:12px;${typed ? RATE_OVERRIDE_STYLE : ''}">`;
  } : null;
  // Packets box: same look as the UC box; amber while the UC is typed.
  const packetsCell = canEditFields ? (r) => {
    const shown = r.packetsShown !== undefined ? r.packetsShown : r.packets;
    const unit = r.packetsUnit === 'sheets' ? 'sheets' : 'packets';
    const tip = `Type the ${unit} for this shipment - its Printed UC Qty is worked out from them (1 UC = ${+(r.pkPerUc).toPrecision(4)} ${unit}). Clear the box to go back to the calculated figure.`;
    return `<input type="number" min="0" step="any" value="${shown === null || shown === undefined ? '' : esc(String(+(+shown).toFixed(2)))}" placeholder="&mdash;" onclick="event.stopPropagation()" onchange="event.stopPropagation(); saveShipmentPackets(${r.id}, ${r.deliveryIndex}, this.value, ${r.pkPerUc})" title="${esc(tip)}" style="width:80px;padding:3px 5px;border:1px solid var(--border);border-radius:5px;text-align:right;font-size:12px;${r.ucTyped ? RATE_OVERRIDE_STYLE : ''}">`;
  } : null;
  const ctx = { editCell, rateCell, taxCell, qtyCell, packetsCell };
  const cols = saleReportCols();
  const tbody = rows.map(r => `<tr class="row-hover-red cv-summary-row" style="border-bottom:1px solid var(--border);cursor:pointer;" onclick="openEdit(${r.id})" title="${(r._merged && r._merged.length > 1) ? `Open the newest job (E-${r.id}) — or click a job number to open that one` : `Open this job's card`}">
      ${cols.map(c => `<td ${c.right ? tdR : td}>${c.cell(r, ctx)}</td>`).join('')}
    </tr>`).join('');
  const th  = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thead = cols.map(c => `<th ${c.right ? thR : th}>${c.filter ? saleReportColHeaderHtml(c.filter, c.label) : c.search ? saleReportColSearchHeaderHtml(c.search, c.label) : esc(c.label)}</th>`).join('');
  const tfoot = hasPerm('rpt_sale_report_totals', 'view')
    ? `<tfoot><tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">${cols.map((c, i) => {
        if (c.totalCell) return `<td style="padding:8px 10px;text-align:right;">${c.totalCell(totals)}</td>`;
        if (c.total) return `<td style="padding:8px 10px;text-align:right;">${c.total === 'amountExTax' || c.total === 'amountIncTax' || c.total === 'taxAmt' ? fmtRate(totals[c.total]) : fmt(totals[c.total])}</td>`;
        return i === 0 ? `<td style="padding:8px 10px;white-space:nowrap;">Total &middot; ${rows.length} shipment${rows.length===1?'':'s'}</td>` : '<td></td>';
      }).join('')}</tr></tfoot>`
    : '';
  const _wrapPrev = el.querySelector('.report-scroll-wrap');
  const _keepL = _wrapPrev ? _wrapPrev.scrollLeft : 0, _keepT = _wrapPrev ? _wrapPrev.scrollTop : 0;
  el.innerHTML = `
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:max-content;">
      <thead><tr style="background:var(--bg2);">${thead}</tr></thead>
      <tbody>${tbody}</tbody>
      ${tfoot}
    </table>
    </div>`;
  // Re-rendering (a header filter, a search, a sort) must not throw the table back to the far left.
  const _wrapNew = el.querySelector('.report-scroll-wrap');
  if (_wrapNew) { _wrapNew.scrollLeft = _keepL; _wrapNew.scrollTop = _keepT; }
}
// Waste of Board keeps its own hand-entered rows (finance.waste_board_sales)
// because board sold as waste never goes through a job card. The + in the
// header adds an empty row; every cell then saves as it's edited.
let wasteBoardRows = [];
let __wasteBoardLoaded = false;
async function loadWasteBoardSales() {
  try { wasteBoardRows = await api('GET', '/api/waste-board-sales'); }
  catch (e) { wasteBoardRows = []; }
}
function renderSaleReportWasteTab(el) {
  const cols = saleReportCols(SALE_REPORT_WASTE_TAB);
  const canEdit = hasPerm('rpt_sale_report_company', 'yes');
  const thStyle = c => `text-align:${c.right ? 'right' : 'left'};padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;white-space:nowrap;width:${c.width}px;`;
  const addTh = canEdit
    ? `<th style="padding:6px 8px;text-align:center;white-space:nowrap;"><button class="btn btn-sm" onclick="addWasteBoardRow()" title="Add a row">&#43;</button></th>`
    : '';
  const thead = cols.map(c => `<th style="${thStyle(c)}">${esc(c.label)}</th>`).join('') + addTh;
  const body = wasteBoardRows.map(r => `<tr style="border-bottom:1px solid var(--border);">
      ${cols.map(c => `<td style="padding:4px 6px;">${!canEdit ? esc(r[c.key] || '')
        : c.key === 'company'
          // Picking a company here fills NTN and Destination from its settings.
          ? `<select onchange="saveWasteBoardField(${r.id}, 'company', this.value)" style="width:${c.width}px;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;background:#fff;">
               <option value="">&mdash;</option>
               ${companySettings.map(cs => `<option value="${esc(cs.company)}"${String(r.company || '') === cs.company ? ' selected' : ''}>${esc(cs.company)}</option>`).join('')}
             </select>`
          : `<input type="text" value="${esc(r[c.key] || '')}" onchange="saveWasteBoardField(${r.id}, '${c.key}', this.value)" style="width:${c.width}px;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;${c.right ? 'text-align:right;' : ''}">`}</td>`).join('')}
      ${canEdit ? `<td style="padding:4px 6px;text-align:center;"><button class="btn btn-sm btn-danger" onclick="deleteWasteBoardRow(${r.id})" title="Delete this row">&times;</button></td>` : ''}
    </tr>`).join('');
  const colCount = cols.length + (canEdit ? 1 : 0);
  // width:auto, not 100% — with only 14 columns a full-width table would
  // stretch each one far wider than the same column on the other tabs.
  el.innerHTML = `
    <div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${wasteBoardRows.length} row${wasteBoardRows.length === 1 ? '' : 's'}</div>
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:auto;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);">${thead}</tr></thead>
      <tbody>${body || `<tr><td colspan="${colCount}" style="padding:18px;text-align:center;color:var(--text3);font-style:italic;">No rows yet.${canEdit ? ' Click + to add one.' : ''}</td></tr>`}</tbody>
    </table>
    </div>`;
}
async function addWasteBoardRow() {
  showSaving(true);
  try {
    const created = await api('POST', '/api/waste-board-sales', {});
    wasteBoardRows.push(created);
    renderSaleReport();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function saveWasteBoardField(id, field, value) {
  showSaving(true);
  try {
    let row = await api('PATCH', `/api/waste-board-sales/${id}`, { field, value });
    // Picking a company carries its NTN and Destination across, so the two
    // never have to be typed by hand. Clearing it leaves them alone.
    if (field === 'company') {
      const cs = companySettingsFor(value);
      if (cs) {
        row = await api('PATCH', `/api/waste-board-sales/${id}`, { field: 'ntn', value: cs.ntn || '' });
        row = await api('PATCH', `/api/waste-board-sales/${id}`, { field: 'destination', value: cs.destination || '' });
      }
    }
    const ix = wasteBoardRows.findIndex(r => r.id === id);
    if (ix >= 0) wasteBoardRows[ix] = row;
    if (field === 'company') renderSaleReport();
    notify('Saved');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteWasteBoardRow(id) {
  const ok = await confirmDialog({ title: 'Delete this row?', message: 'The Waste of Board entry will be removed.', danger: true, confirmText: 'Delete' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/waste-board-sales/${id}`);
    wasteBoardRows = wasteBoardRows.filter(r => r.id !== id);
    renderSaleReport();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Export to Excel — pick which product tabs to include; each becomes its own sheet.
function openSaleReportExportModal(kind) {
  if (kind === 'details') { openDetailsExportModal(); return; }
  const picked = saleReportState.exportTabs || SALE_REPORT_TABS.map(t => t.key);
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px;">
    <h2>Export to Excel</h2>
    <div style="display:flex;flex-direction:column;gap:2px;margin-bottom:8px;">
      ${SALE_REPORT_TABS.map(t => `
        <label class="srx-row" style="display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:7px;cursor:pointer;background:${picked.includes(t.key) ? '#bbf7d0' : ''};">
          <input type="checkbox" class="srx-tab" value="${t.key}" ${picked.includes(t.key) ? 'checked' : ''} onchange="this.closest('.srx-row').style.background = this.checked ? '#bbf7d0' : '';">
          <span style="font-weight:600;">${esc(t.label)}</span>
        </label>`).join('')}
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-normal" onclick="runSaleReportExport()">Export</button>
    </div>
  </div>`);
}
async function runSaleReportExport() {
  const keys = [...document.querySelectorAll('.srx-tab')].filter(el => el.checked).map(el => el.value);
  if (!keys.length) { await alertDialog({ title: 'Pick at least one tab to export', kind: 'warn' }); return; }
  saleReportState.exportTabs = keys;
  closeModal();
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  // Waste of Board can be exported without ever opening its tab.
  if (keys.includes(SALE_REPORT_WASTE_TAB) && !__wasteBoardLoaded) {
    __wasteBoardLoaded = true;
    await loadWasteBoardSales();
  }
  const wb = XLSX.utils.book_new();
  let sheets = 0;
  for (const key of keys) {
    const tab  = SALE_REPORT_TABS.find(t => t.key === key);
    const cols = saleReportCols(key);
    const rows = buildSaleReportRows(key);
    // When every visible row shares one Sale Tax % (the normal case), the
    // % belongs in the column HEADLINE - the cells carry the amounts.
    const uniformPct = rows.length && rows.every(r => r.taxPct === rows[0].taxPct) ? rows[0].taxPct : null;
    const header = cols.map(c => (c.key === 'taxPct' && uniformPct !== null) ? `Sale Tax (${uniformPct}%)` : c.label);
    const aoa = reportExcelAoa(header).concat(rows.map(r => cols.map(c => c.xl(r))));
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Each sheet names its own tab, since one workbook can hold several.
    applyReportExcelHeading(ws, header, {
      title: 'SALE REPORT',
      scope: [tab ? tab.label : key, saleReportState.client || 'All companies',
              `${rows.length} shipment${rows.length === 1 ? '' : 's'}`].join(' · '),
      dateText: saleReportDateText(),
    });
    ws['!cols'] = header.map((hd, i) => ({
      wch: Math.max(String(hd).length, ...aoa.slice(REPORT_XL_HEADER_ROWS).map(r => String(r[i] ?? '').length), 6) + 2
    }));
    // Excel sheet names: 31 chars max, and none of : \ / ? * [ ]
    XLSX.utils.book_append_sheet(wb, ws, String(tab ? tab.label : key).replace(/[:\\\/?*\[\]]/g, '-').slice(0, 31));
    sheets++;
  }
  if (!sheets) { notify('Nothing to export.'); return; }
  const stamp = localDateISO();
  const tag = saleReportState.client ? `-${saleReportState.client.replace(/\s+/g,'-').toLowerCase()}` : '';
  XLSX.writeFile(wb, `supreme-art-sale-report${tag}-${stamp}.xlsx`);
  notify(`Exported ${sheets} sheet${sheets === 1 ? '' : 's'}!`);
}
// ── Export for the DETAILS sheet (owner, 2026-10-23) ──
// The owner's own workbook (DETAILS - 2027.xlsx) keeps a tab per product with
// formulas in its calculated columns; pasting plain values from the normal
// export over them lost those formulas. This export lays every tab out column
// for column like that workbook and writes the same formulas, so rows pasted
// in keep calculating. Inputs come from the app; NTN and Destination are the
// app's values (owner's choice) rather than the workbook's VLOOKUP.
const DETAILS_SHEET_NAMES = { box: 'BOX', labels: 'Label', leaflets: 'Leaflets', waste: 'Waste of board' };
// Dates as the workbook writes them: 03-07-2026.
function detailsDate(v) {
  const t = String(v || '').trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : t.replace(/\//g, '-');
}
// "23*36*80" - the workbook's way of writing a sheet.
function detailsDims(...parts) { return parts.map(v => String(v == null ? '' : v).trim()).filter(Boolean).join('*'); }
// Each tab: [id, header, cell(r, R, col)] - a value, or { f } for a formula;
// col(id) gives that column's letter, so formulas follow the layout.
function detailsSheetColumns(key) {
  const num = v => xlNum(v);
  const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return Number.isFinite(x) ? x : null; };
  const kgsPkt = (r, div) => (n(r.paperL) && n(r.paperW) && n(r.sheetGsm)) ? { f: `${n(r.paperL)}*${n(r.paperW)}*${n(r.sheetGsm)}/${div}` } : '';
  const divOf = r => isReamPaper(r.paperType) ? 3100 : 15500;
  const pct = r => (r.taxPct === null || r.taxPct === undefined || r.taxPct === '') ? 18 : +r.taxPct;
  const base = Object.fromEntries(saleReportCols(key === SALE_REPORT_WASTE_TAB ? 'box' : key).map(c => [c.key, c]));
  const lead = [
    ['date', 'Date', r => detailsDate(r.deliveredAt)],
    ['inv', 'Invoice No', r => xlRef(r.challan)],
    ['msi', 'MSI #', r => xlRef(r.msiNo)],
    ['job', 'Job Card No', r => r.idDisplay || ''],
    ['po', 'PO#', r => xlRef(r.poNo)],
    ['fbr', 'E-FBR Invoice #', r => xlRef(r.fbrNo)],
    ['desc', 'Description', r => base.name.xl(r)],
  ];
  const tail = (amt, tax, inc) => [
    ['party', 'Name & Address Of The party To Whom Sold', r => r.client || ''],
    ['ntn', 'NTN', r => r.ntn || ''],
    ['dest', 'Destination', r => r.destination || ''],
  ];
  if (key === SALE_REPORT_WASTE_TAB) return [
    ['date', 'Date', r => detailsDate(r.entry_date)],
    ['inv', 'Invoice No', r => xlRef(r.invoice_no)],
    ['msi', 'MSI#', r => xlRef(r.msi_no)],
    ['fbr', 'E-FBR Invoice #', r => xlRef(r.fbr_no)],
    ['desc', 'Description', r => r.job_name || ''],
    ['qty', 'Qty. Units sold', r => num(r.qty)],
    ['rate', 'Rate Per Units', r => num(r.rate)],
    ['amt', 'Amount Excluding Sales Tax', (r, R, c) => ({ f: `${c('qty')}*${c('rate')}` })],
    ['tax18', 'Sale Tax @18%', (r, R, c) => ({ f: `SUM(${c('amt')}*18/100)` })],
    ['tax4', 'Sale Tax @4%', r => num(r.tax4)],
    ['inc', 'Amount Including Sales Tax', (r, R, c) => ({ f: `${c('amt')}+${c('tax18')}` })],
    ['party', 'Name & Address Of The party To Whom Sold', r => r.company || ''],
    ['ntn', 'NTN', r => r.ntn || ''],
    ['dest', 'Destination', r => r.destination || ''],
  ];
  if (key === 'labels' || key === 'leaflets') return [
    ...lead,
    ['qty', 'Qty. Units', r => num(r.cartons)],
    ['paper', 'Paper Size', r => detailsDims(r.paperL, r.paperW, r.sheetGsm)],
    ['cut', 'Cutting\n Size', r => detailsDims(r.sheetL, r.sheetW)],
    ['sheets', 'Sheets Issued', r => base.packets.xl(r)],
    ['ups', 'Ups', r => num(r.ups)],
    ['tbp', 'To Be Produced Ups', (r, R, c) => ({ f: `${c('sheets')}*${c('ups')}` })],
    ['prod', 'Produced Ups', (r, R, c) => ({ f: `+${c('qty')}` })],
    ['ptype', 'Paper', r => r.paperType || ''],
    ['packed', 'Cartons Packed', r => base.cartonsPackets.xl(r)],
    ['kgs', 'KGS/PKT', r => kgsPkt(r, divOf(r))],
    ['wups', 'Wastage Ups', (r, R, c) => ({ f: `${c('tbp')}-${c('prod')}` })],
    ['wsheets', 'Wastage Sheets', (r, R, c) => ({ f: `${c('wups')}/${c('ups')}/${r.cutPieces || 1}` })],
    ['wkgs', 'Wastage Kgs', (r, R, c) => ({ f: `${c('wsheets')}/${r.psJob || 500}*${c('kgs')}/${r.cutPieces || 1}` })],
    ['wpct', 'Wastage Kgs %', (r, R, c) => ({ f: `${c('wkgs')}*100/${c('tkgs')}` })],
    ['tkgs', 'Total Kgs Issued', (r, R, c) => ({ f: `${c('sheets')}/${r.psJob || 500}*${c('kgs')}/${r.cutPieces || 1}` })],
    ['rate', 'Rate Per Units', r => base.rate.xl(r)],
    ['amt', 'Amount Excluding\n Sales Tax', (r, R, c) => ({ f: `${c('qty')}*${c('rate')}` })],
    ['tax', `Sale Tax \n@ 18%`, (r, R, c) => ({ f: `${c('amt')}*${pct(r) / 100}` })],
    ['inc', 'Amount Including Sales Tax', (r, R, c) => ({ f: `${c('amt')}+${c('tax')}` })],
    ...tail(),
  ];
  return [   // BOX
    ...lead,
    ['qty', 'Qty. Units sold', r => num(r.cartons)],
    ['sheet', 'Sheet Size', r => detailsDims(r.paperL, r.paperW, r.sheetGsm)],
    ['len', 'Size ', r => num(r.sheetL)],
    ['wid', 'Size', r => num(r.sheetW)],
    ['gsm', 'Grams', r => num(r.sheetGsm)],
    ['pkts', 'Packet Issued', r => base.packets.xl(r)],
    ['ups', 'Ups', r => num(r.ups)],
    ['tbp', 'To Be Produced Ups', (r, R, c) => ({ f: `${c('pkts')}*${r.psJob || 100}*${c('ups')}*${r.cutPieces || 1}` })],
    ['prod', 'Produced Ups', (r, R, c) => ({ f: `+${c('qty')}` })],
    ['plates', 'Plates', r => num(r.plates)],
    ['card', 'Card', r => r.paperType || ''],
    ['fin', 'Finishing', r => r.coatings || ''],
    ['packed', 'Cartons Packed', r => base.cartonsPackets.xl(r)],
    ['kgs', 'KGS/PKT', r => kgsPkt(r, divOf(r))],
    ['wups', 'Wastage Ups', (r, R, c) => ({ f: `(${c('tbp')}-${c('prod')})` })],
    ['wsheets', 'Wastage Sheets', (r, R, c) => ({ f: `${c('wups')}/${c('ups')}` })],
    ['wkgs', 'Wastage Kgs', (r, R, c) => ({ f: `${c('wups')}/${c('ups')}/${r.psJob || 100}*${c('kgs')}` })],
    ['wpct', 'Wastage Kgs %', (r, R, c) => ({ f: `${c('wkgs')}*100/${c('tkgs')}` })],
    ['tkgs', 'Total Kgs Issued', (r, R, c) => ({ f: `${c('pkts')}*${c('kgs')}` })],
    ['rate', 'Rate Per Units', r => base.rate.xl(r)],
    ['amt', 'Amount Excluding Sales Tax', (r, R, c) => ({ f: `${c('qty')}*${c('rate')}` })],
    ['tax', 'Sale Tax @18%', (r, R, c) => ({ f: `${c('amt')}*${pct(r)}%` })],
    ['inc', 'Amount Including Sales Tax', (r, R, c) => ({ f: `${c('amt')}+${c('tax')}` })],
    ...tail(),
  ];
}
// One sheet as a SheetJS worksheet: headers on row 1, rows from row 2, the
// formulas exactly as the workbook writes them (M2*100*N2*2).
function detailsWorksheet(key, rows) {
  const cols = detailsSheetColumns(key);
  const letter = Object.fromEntries(cols.map(([id], i) => [id, XLSX.utils.encode_col(i)]));
  const ws = {};
  const head = { font: { name: 'Arial', sz: 10, bold: true }, alignment: { wrapText: true, vertical: 'center', horizontal: 'center' }, fill: { patternType: 'solid', fgColor: { rgb: 'F3EEE4' } } };
  const body = { font: { name: 'Arial', sz: 10 } };
  cols.forEach(([, h], c) => { ws[XLSX.utils.encode_cell({ r: 0, c })] = { t: 's', v: h, s: head }; });
  rows.forEach((r, i) => {
    const R = i + 2, ref = id => letter[id] + R;
    cols.forEach(([, , get], c) => {
      const v = get(r, R, ref);
      const addr = XLSX.utils.encode_cell({ r: i + 1, c });
      if (v && typeof v === 'object' && v.f) ws[addr] = { t: 'n', f: v.f, s: body };
      else if (typeof v === 'number' && Number.isFinite(v)) ws[addr] = { t: 'n', v, s: body };
      else if (v !== '' && v !== null && v !== undefined) ws[addr] = { t: 's', v: String(v), s: body };
    });
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, rows.length), c: cols.length - 1 } });
  ws['!cols'] = cols.map(([, h]) => ({ wch: Math.max(10, Math.min(28, String(h).length + 2)) }));
  ws['!rows'] = [{ hpt: 30 }];
  return ws;
}
// The same rows as text to paste: tab between cells, a line per row, no
// header (the DETAILS tab has its own). A formula goes as "=..." - Google
// Sheets and Excel both turn pasted "=" text into a live formula - written
// exactly as the DETAILS sheet writes it, with the rows it will land on:
// pasted at row 512, the first row reads =M512*100*N512*2, the next 513.
// Text that would read as a formula (=, +, -, @) gets a leading ' to stay text.
function detailsColLetter(i) { let n = i + 1, out = ''; while (n) { const m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26); } return out; }
function detailsCopyText(key, rows, startRow) {
  const cols = detailsSheetColumns(key);
  const letter = Object.fromEntries(cols.map(([id], i) => [id, detailsColLetter(i)]));
  const first = Math.max(2, parseInt(startRow, 10) || 2);
  const cell = v => {
    if (v && typeof v === 'object' && v.f) return '=' + v.f;
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    const t = String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim();
    return /^[=+\-@]/.test(t) ? "'" + t : t;
  };
  return rows.map((r, i) => { const R = first + i, ref = id => letter[id] + R; return cols.map(([, , get]) => cell(get(r, R, ref))).join('\t'); }).join('\n');
}
// Where the next paste starts on each DETAILS tab - remembered on this
// computer after every copy (the row after the last one copied).
function detailsNextRow(key) { try { return Math.max(2, parseInt(localStorage.getItem('sa_details_next_row_' + key), 10) || 2); } catch (_) { return 2; } }
function detailsSetNextRow(key, n) { try { localStorage.setItem('sa_details_next_row_' + key, String(n)); } catch (_) {} }
// The DETAILS button: pick a tab, then Copy rows (paste into the DETAILS tab)
// or download that tab as a file.
function openDetailsExportModal() {
  const tabs = SALE_REPORT_TABS.filter(t => DETAILS_SHEET_NAMES[t.key]);
  const cur = DETAILS_SHEET_NAMES[saleReportState.tab] ? saleReportState.tab : 'box';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:480px;">
    <h2>Export for DETAILS sheet</h2>
    <div style="font-size:12px;color:var(--text2);margin-bottom:12px;">Your DETAILS workbook's columns and formulas. Put the row you will paste at, <b>Copy rows</b>, then in that tab of your DETAILS sheet click that row's cell in <b>column A</b> and paste (Ctrl+V) - the formulas come out like yours (=M512*100*N512*2) and calculate on their own. Every filter on the report still applies.</div>
    <div style="display:flex;flex-direction:column;gap:2px;margin-bottom:8px;">
      ${tabs.map(t => `
        <label class="srx-row" style="display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:7px;cursor:pointer;">
          <input type="radio" name="srx-details-tab" class="srx-details-tab" value="${t.key}" ${t.key === cur ? 'checked' : ''} onchange="const r = document.getElementById('srx-start-row'); if (r) r.value = detailsNextRow(this.value);">
          <span style="font-weight:600;">${esc(t.label)}</span>
          <span style="margin-left:auto;font-size:11px;color:var(--text2);">${esc(DETAILS_SHEET_NAMES[t.key])} tab</span>
        </label>`).join('')}
    </div>
    <label style="display:flex;align-items:center;gap:10px;margin:4px 0 10px;padding:9px 10px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:13px;">
      <span style="font-weight:700;">Paste at row</span>
      <input type="number" id="srx-start-row" min="2" step="1" value="${detailsNextRow(cur)}" style="width:90px;" onkeydown="if (event.key === 'Enter') copySaleReportDetails();">
      <span style="font-size:11px;color:var(--text2);">the first empty row of that tab in your DETAILS sheet</span>
    </label>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn" onclick="runSaleReportDetailsExport()" title="A file with this tab, formulas as the workbook writes them">Download file</button>
      <button class="btn btn-primary" onclick="copySaleReportDetails()">Copy rows</button>
    </div>
  </div>`);
}
function detailsPickedTab() {
  const el = document.querySelector('.srx-details-tab:checked');
  return el && DETAILS_SHEET_NAMES[el.value] ? el.value : null;
}
async function detailsRowsFor(key) {
  if (key === SALE_REPORT_WASTE_TAB && !__wasteBoardLoaded) { __wasteBoardLoaded = true; await loadWasteBoardSales(); }
  return buildSaleReportRows(key);
}
async function copySaleReportDetails() {
  const key = detailsPickedTab();
  if (!key) return;
  const rows = await detailsRowsFor(key);
  if (!rows.length) { notify('No rows to copy - nothing matches the filters.'); return; }
  const startEl = document.getElementById('srx-start-row');
  const start = Math.max(2, parseInt(startEl && startEl.value, 10) || 2);
  const text = detailsCopyText(key, rows, start);
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch (_) {}
  if (!copied) {   // older browsers / no permission: the classic way
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { copied = document.execCommand('copy'); } catch (_) {}
    ta.remove();
  }
  if (!copied) { notify('Could not copy - your browser blocked it. Use Download file instead.'); return; }
  detailsSetNextRow(key, start + rows.length);
  closeModal();
  notify(`Copied ${rows.length} row${rows.length === 1 ? '' : 's'} for rows ${start}-${start + rows.length - 1} - in your ${DETAILS_SHEET_NAMES[key]} tab click cell A${start} and paste (Ctrl+V)`);
}
async function runSaleReportDetailsExport() {
  const key = detailsPickedTab();
  if (!key) return;
  closeModal();
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const rows = await detailsRowsFor(key);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, detailsWorksheet(key, rows), DETAILS_SHEET_NAMES[key]);
  const tag = saleReportState.client ? `-${saleReportState.client.replace(/\s+/g, '-').toLowerCase()}` : '';
  XLSX.writeFile(wb, `supreme-art-details-${DETAILS_SHEET_NAMES[key].replace(/\s+/g, '-').toLowerCase()}${tag}-${localDateISO()}.xlsx`);
  notify(`Downloaded ${rows.length} row${rows.length === 1 ? '' : 's'} in your ${DETAILS_SHEET_NAMES[key]} layout, with formulas`);
}
// Scope / date lines shared by this report's print and Excel headings.
function saleReportScope(shipmentCount) {
  const s = saleReportState;
  const tab = SALE_REPORT_TABS.find(t => t.key === (s.tab || 'all'));
  return [
    tab ? tab.label : 'All',
    s.client || 'All companies',
    s.milOnly ? 'MIL only' : '',
    `${shipmentCount} shipment${shipmentCount === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');
}
function saleReportDateText() {
  const s = saleReportState;
  return `Date: ${dateRangeLabel(s.dateRange, s.dfrom, s.dto)}`;
}
// Print the Sale Report — A4 landscape.
function printSaleReport() {
  const rows = buildSaleReportRows();
  if (!rows.length) { notify('Nothing to print — empty filter result.'); return; }
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
  const cols = saleReportCols();
  const tableRows = rows.map(r => `<tr>${cols.map(c => `<td ${c.right ? tdR : tdL}>${c.pr(r)}</td>`).join('')}</tr>`).join('');
  const totals = rows.reduce((a, r) => ({
    amountExTax:  a.amountExTax  + (r.amountExTax  || 0),
    taxAmt:       a.taxAmt       + (r.taxAmt       || 0),
    amountIncTax: a.amountIncTax + (r.amountIncTax || 0),
  }), { amountExTax: 0, taxAmt: 0, amountIncTax: 0 });
  const totalsRow = hasPerm('rpt_sale_report_totals', 'view')
    ? `<tr style="background:#eee;font-weight:bold;">${cols.map((c, i) => c.totalPrint ? `<td ${tdR}>${fmtRate(totals[c.total])}</td>` : (i === 0 ? `<td ${tdL}>Total</td>` : `<td ${tdL}></td>`)).join('')}</tr>`
    : '';
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'SALE REPORT',
        scope: saleReportScope(rows.length),
        dateText: saleReportDateText(),
        note: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:7pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">${cols.map(c => `<th ${c.right ? tdR : tdL}>${esc((c.key === 'taxPct' && rows.length && rows.every(r => r.taxPct === rows[0].taxPct)) ? `Sale Tax (${rows[0].taxPct}%)` : c.label)}</th>`).join('')}</tr>
        ${tableRows}
        ${totalsRow}
      </table>
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'landscape');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}

