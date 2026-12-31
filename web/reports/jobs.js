// ── Jobs Report (Delivered jobs, tabular) ────────────────────────
// Historical log of every job that reached the Delivered stage. Defaults to
// the last 30 days, filterable by company and date range. Shows the columns
// needed to audit deliveries at a glance — what was made, for whom, how much
// paper consumed, on which press, with what finishing.
// from/to filter the CREATED date; dfrom/dto filter the DELIVERED date;
// q matches job number ("59" / "E-59"), job name, PO No. or Invoice No.
// mode: 'delivered' (default, delivered-stage only, dfrom/dto = delivered date)
//     | 'ready'     (jobs at Ready to Deliver + partly-ready jobs, dfrom/dto = the ready dates)
//     | 'created'   (every non-deleted job, dfrom/dto = created_at)
// Opens on Ready (owner, 2026-10-23), All Time (owner, 2026-12-26; Today before).
const jobsReportState = { client: '', dfrom: '', dto: '', q: '', mode: 'ready', milOnly: false, shadeOnly: false, period: 'all', sortBy: '', sortDir: 'desc',
  // 'job' = one row per job; 'shipment' = the Per shipment switch; 'delivery' = a row per delivery, for the Dashboard's sums.
  view: 'job',
  // milGroup narrows Delivered / Created to one MIL product after a click
  // from the MIL Products report; milReturn is what "Back" puts back.
  milGroup: '', milReturn: null,
  tab: 'all',   // All / Box / Labels / Leaflets - the same split as the Sale Report's tabs
  // Excel-style column filters, same machinery as the Sale Report:
  // dropdown pickers for the low-cardinality columns, a search box for
  // the near-unique ones.
  colFilters: { client: [], paper: [], machine: [], coatings: [], colors: [], plates: [] },
  colSearch: {} };

// Open the Jobs Report full-page view. Same shape as openImportsPage —
// route through openReportsGroup so the sidebar/back/etc. all work.
// ── Job Number Register ──────────────────────────────────────
// Every job card number ever issued, each accounted for. Job numbers come
// from a database sequence: it never reuses a value and never gives one back,
// so a number with no job behind it is normal - what matters is being able to
// say WHY. This is the sheet to hand an auditor who asks about a gap.
let jobNumbersState = { rows: [], highest: 0, filter: 'all', loading: false, error: '' };
const JOB_NUMBER_STATUS = {
  live:     { label: 'Live' },
  archived: { label: 'Archived' },
  gone:     { label: 'Deleted', gap: true },
  unused:   { label: 'Unused',  gap: true },
};
// Only a gap (a number with no job card behind it) is written in red, the
// same red sign as the Jobs Report (owner, 2026-12-26).
const jobNumberStatusHtml = (status, text) => {
  const st = JOB_NUMBER_STATUS[status];
  return st.gap ? `<span class="jr-note" style="display:inline;margin-top:0;font-size:inherit;">${esc(text || st.label)}</span>` : esc(text || st.label);
};
async function openJobNumbers() {
  const pane = document.getElementById('rt-job-numbers');
  if (!pane) return;
  jobNumbersState.loading = true;
  jobNumbersState.error = '';
  renderJobNumbers();
  try {
    const out = await api('GET', '/api/reports/job-numbers');
    jobNumbersState.rows = out.rows || [];
    jobNumbersState.highest = out.highest || 0;
  } catch (e) {
    jobNumbersState.error = e.message;
    jobNumbersState.rows = [];
  }
  jobNumbersState.loading = false;
  renderJobNumbers();
}
function setJobNumbersFilter(v) { jobNumbersState.filter = v; renderJobNumbers(); }
function jobNumbersVisible() {
  const { rows, filter } = jobNumbersState;
  if (filter === 'gaps')     return rows.filter(r => r.status === 'gone' || r.status === 'unused');
  if (filter === 'unused')   return rows.filter(r => r.status === 'unused');
  if (filter === 'gone')     return rows.filter(r => r.status === 'gone');
  if (filter === 'archived') return rows.filter(r => r.status === 'archived');
  return rows;
}
function jobNumbersCounts() {
  const c = { live: 0, archived: 0, gone: 0, unused: 0 };
  for (const r of jobNumbersState.rows) c[r.status] = (c[r.status] || 0) + 1;
  return c;
}
function renderJobNumbers() {
  const pane = document.getElementById('rt-job-numbers');
  if (!pane) return;
  const { loading, error, highest, filter } = jobNumbersState;
  const c = jobNumbersCounts();
  const gaps = c.gone + c.unused;
  const chip = (key, count) => {
    return `<span style="display:inline-flex;align-items:center;font-weight:700;padding:3px 10px;border:1px solid var(--border);border-radius:12px;font-size:12px;">${jobNumberStatusHtml(key, `${JOB_NUMBER_STATUS[key].label} ${count.toLocaleString()}`)}</span>`;
  };
  const filterBtn = (v, label) => `<button class="btn btn-sm${filter === v ? ' btn-primary' : ''}" onclick="setJobNumbersFilter('${v}')">${label}</button>`;
  pane.innerHTML = `
    <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
      ${chip('live', c.live)} ${chip('archived', c.archived)} ${chip('gone', c.gone)} ${chip('unused', c.unused)}
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportJobNumbers()">Excel</button>
        <button class="btn btn-sm" onclick="printJobNumbers()">Print</button>
      </div>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      ${filterBtn('all', 'All numbers')}${filterBtn('gaps', `Gaps only (${gaps})`)}${filterBtn('gone', 'Deleted')}${filterBtn('unused', 'Unused')}${filterBtn('archived', 'Archived')}
    </div>
    </div>
    <div id="jn-content">${loading ? 'Loading\u2026' : error ? 'Error: ' + esc(error) : jobNumbersTableHtml()}</div>`;
}
function jobNumbersTableHtml() {
  const rows = jobNumbersVisible();
  if (!rows.length) return '<div class="empty" style="padding:40px;text-align:center;color:var(--text2);">No numbers in this view.</div>';
  const th = 'style="text-align:left;padding:8px;color:var(--text);font-weight:700;"';
  const td = 'style="padding:6px 8px;"';
  const body = rows.map(r => {
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
      <td ${td} style="padding:6px 8px;font-weight:700;">E-${r.id}</td>
      <td ${td}>${jobNumberStatusHtml(r.status)}</td>
      <td ${td}>${esc(r.name) || '\u2014'}</td>
      <td ${td}>${esc(r.client) || '\u2014'}</td>
      <td ${td}>${r.created_at ? fmtDMYT12(r.created_at) : '\u2014'}</td>
      <td ${td}>${esc(r.created_by || '') || '\u2014'}</td>
      <td ${td}>${r.ended_at ? fmtDMYT12(r.ended_at) : '\u2014'}</td>
      <td ${td}>${esc(r.ended_by || '') || '\u2014'}</td>
      <td ${td} style="padding:6px 8px;color:var(--text2);">${esc(r.note || '')}</td>
      <td ${td}>${r.reusable && seeBtn('job_btn_new_job') && seeBtn('rpt_job_number_reuse')
        ? `<button class="btn btn-sm btn-primary" style="font-weight:600;" onclick="reuseJobNumber(${r.id})" title="Create the next job card on this number instead of a new one">Reuse</button>`
        : ''}</td>
    </tr>`;
  }).join('');
  return `
    <div style="font-size:12px;color:var(--text2);margin-bottom:6px;">${rows.length.toLocaleString()} number${rows.length===1?'':'s'} shown</div>
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);">
        <th ${th}>Job No.</th><th ${th}>Status</th><th ${th}>Name</th><th ${th}>Company</th>
        <th ${th}>Created</th><th ${th}>Created By</th><th ${th}>Ended</th><th ${th}>Ended By</th><th ${th}>What happened</th><th ${th}></th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}
// Set while a New Job card is being filled in on a reclaimed number. Only a
// number the register offered can get here, and the server checks the rule
// again before writing - this is the convenience, not the guard.
let _pendingJobNumber = null;
async function reuseJobNumber(id) {
  const row = (jobNumbersState.rows || []).find(r => r.id === id);
  if (!row || !row.reusable) { notify(`E-${id} cannot be reused.`); return; }
  const ok = await confirmDialog({
    title: `Create a job card on E-${id}?`,
    message: `E-${id} was issued but no job card was ever saved on it, so nothing has been printed, delivered or invoiced under that number. The next job you create will take it, and the gap closes. Numbers that DID belong to a job are never offered here.`,
    confirmText: `Use E-${id}`,
  });
  if (!ok) return;
  _pendingJobNumber = id;
  openAdd();
}
// Labels shared by the screen, the print-out and the spreadsheet so the three
// can never tell an auditor different things.
const JOB_NUMBER_HEADER = ['Job No.', 'Status', 'Name', 'Company', 'Created', 'Created By', 'Ended', 'Ended By', 'What happened'];
function jobNumbersScope() {
  const c = jobNumbersCounts();
  const f = { all: 'All numbers', gaps: 'Gaps only', gone: 'Deleted only', unused: 'Unused only', archived: 'Archived only' }[jobNumbersState.filter] || 'All numbers';
  return `${f} \u00b7 Live: ${c.live} \u00b7 Archived: ${c.archived} \u00b7 Deleted: ${c.gone} \u00b7 Unused: ${c.unused}`;
}
function jobNumbersRow(r) {
  return ['E-' + r.id, JOB_NUMBER_STATUS[r.status].label, r.name || '', r.client || '',
          r.created_at ? fmtDMYT12(r.created_at) : '', r.created_by || '',
          r.ended_at ? fmtDMYT12(r.ended_at) : '', r.ended_by || '', r.note || ''];
}
async function exportJobNumbers() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const rows = jobNumbersVisible();
  if (!rows.length) { notify('Nothing to export.'); return; }
  const aoa = reportExcelAoa(JOB_NUMBER_HEADER);
  for (const r of rows) aoa.push(jobNumbersRow(r));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, JOB_NUMBER_HEADER, {
    title: 'JOB NUMBER REGISTER',
    scope: jobNumbersScope(),
    dateText: `Generated: ${fmtDMYT12(new Date())}`,
  });
  applyReportExcelCols(ws, JOB_NUMBER_HEADER, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Job Numbers');
  XLSX.writeFile(wb, `supreme-art-job-numbers-${localDateISO()}.xlsx`);
  notify('Exported!');
}
function printJobNumbers() {
  const rows = jobNumbersVisible();
  if (!rows.length) { notify('Nothing to print.'); return; }
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const body = rows.map(r => {
    const cells = jobNumbersRow(r).map((v, i) => i === 1
      ? `<td ${tdL}>${jobNumberStatusHtml(r.status)}</td>`
      : `<td ${tdL}>${esc(v) || '\u2014'}</td>`).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'JOB NUMBER REGISTER',
        scope: jobNumbersScope(),
        dateText: `Generated: ${fmtDMYT12(new Date())}`,
        note: 'Job numbers are issued in sequence and are never reused. A number with no job card behind it is accounted for below.',
      })}</div>
      <table style="width:100%;font-size:9pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">${JOB_NUMBER_HEADER.map(h => `<th ${tdL}>${esc(h)}</th>`).join('')}</tr>
        ${body}
      </table>
    </div>`;
  // Same print path every other report uses: render into #print-area, let the
  // logo load, then print.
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

// ── Transfer/Dispatch Note Register (owner, 2026-12-29: "i want a register for the dispatch note too . it should have it
// in the reports"). Every TN# as it was made, newest first: its date, deliver by, vehicle and driver, and each job on it
// with its qty, Dispatch / Store, and whether that delivery has been recorded since. Pending = a job on it not delivered
// yet. Print a note again from its row. ──
const dnRegState = { rows: [], loading: false, error: '', q: '', from: '', to: '', show: 'all' };
async function openDispatchRegister() {
  dnRegState.loading = true; dnRegState.error = '';
  renderDispatchRegister();
  try { dnRegState.rows = (await api('GET', '/api/reports/dispatch-notes')).rows || []; }
  catch (e) { dnRegState.error = e.message; dnRegState.rows = []; }
  dnRegState.loading = false;
  renderDispatchRegister();
}
function dnRegDone(r) { return r.items.length > 0 && r.items.every(it => it.delivered || it.gone); }
function dnRegVisible() {
  const { q, from, to, show } = dnRegState;
  const s = q.trim().toLowerCase();
  return dnRegState.rows.filter(r => {
    const day = localDateISO(new Date(r.at));
    if (from && day < from) return false;
    if (to && day > to) return false;
    if (show === 'pending' && dnRegDone(r)) return false;
    if (show === 'done' && !dnRegDone(r)) return false;
    if (!s) return true;
    const hay = [dcNo(r.id), r.vehicle, r.driver, r.by, r.notes, ...r.items.flatMap(it => ['E-' + it.id, it.name, it.client, it.ref, it.code])].join(' ').toLowerCase();
    return hay.includes(s);
  });
}
function dnRegSet(k, v) { dnRegState[k] = v; if (k === 'q') { const c = document.getElementById('dnr-content'); if (c) c.innerHTML = dnRegTableHtml(); return; } renderDispatchRegister(); }
function dnRegItemTo(it) { return dcToLabel(it.to) || '\u2014'; }
function dnRegItemState(it) { return it.gone ? 'Job deleted' : it.delivered ? `Delivered${it.delivered_on ? ' ' + fmtDMY(it.delivered_on) : ''}` : 'Not delivered'; }
function renderDispatchRegister() {
  const pane = document.getElementById('rt-dispatch-register');
  if (!pane) return;
  const { loading, error, show, q, from, to, rows } = dnRegState;
  const pend = rows.filter(r => !dnRegDone(r)).length;
  const fb = (v, label) => `<button class="btn btn-sm ${show === v ? 'bf-main' : 'bf-normal'}" onclick="dnRegSet('show', '${v}')">${label}</button>`;
  pane.innerHTML = `
    <div style="margin-bottom:12px;display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <h3 style="margin:0 10px 0 0;">Dispatch Register</h3>
        ${fb('all', `All (${rows.length})`)}${fb('pending', `Pending (${pend})`)}${fb('done', `All delivered (${rows.length - pend})`)}
        <div style="margin-left:auto;display:flex;gap:8px;">
          <button class="btn btn-sm bf-normal" onclick="exportDispatchRegister()">Excel</button>
          <button class="btn btn-sm bf-normal" onclick="printDispatchRegister()">Print</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <input type="text" placeholder="Search TN#, job no., name, company, P.O., vehicle, driver..." value="${esc(q)}" oninput="dnRegSet('q', this.value)" style="flex:1 1 320px;min-width:0;padding:7px 10px;border:1px solid var(--border);border-radius:8px;">
        <label style="font-size:12px;color:var(--text2);">From <input type="date" value="${esc(from)}" onchange="dnRegSet('from', this.value)"></label>
        <label style="font-size:12px;color:var(--text2);">To <input type="date" value="${esc(to)}" onchange="dnRegSet('to', this.value)"></label>
      </div>
    </div>
    <div id="dnr-content">${loading ? 'Loading\u2026' : error ? 'Error: ' + esc(error) : dnRegTableHtml()}</div>`;
}
function dnRegTableHtml() {
  const rows = dnRegVisible();
  if (!rows.length) return `<div class="empty" style="padding:40px;text-align:center;color:var(--text2);">${dnRegState.rows.length ? 'No note matches these filters.' : 'No ' + DC_NAME + ' has been made yet.'}</div>`;
  const th = 'style="text-align:left;padding:8px;font-weight:700;white-space:nowrap;"';
  const td = 'padding:6px 8px;vertical-align:top;';
  const body = rows.map(r => {
    const done = dnRegDone(r), n = r.items.filter(it => it.delivered || it.gone).length;
    const jobsHtml = r.items.map(it => `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:baseline;padding:2px 0;">
        <b style="white-space:nowrap;">E-${it.id}</b><span style="font-weight:600;">${esc(it.name || '')}</span><span style="color:var(--text2);">${esc(it.client || '')}${it.ref ? ' &middot; P.O. ' + esc(it.ref) : ''}</span>
        <span style="white-space:nowrap;">${esc(fmtQtyText(it.qty)) || '\u2014'}${it.to ? ' &middot; ' + esc(dcToLabel(it.to)) : ''}</span>
        <span style="white-space:nowrap;font-size:12px;font-weight:700;color:${it.delivered ? 'var(--bf-delivered)' : it.gone ? 'var(--text2)' : '#b91c1c'};">${esc(dnRegItemState(it))}</span></div>`).join('');
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
      <td style="${td}min-width:130px;"><b style="font-size:14px;">${esc(dcNo(r.id))}</b><div style="font-size:11.5px;color:var(--text2);">${esc(fmtDMYT12(r.at))}${r.by ? '<br>by ' + esc(r.by) : ''}</div></td>
      <td style="${td}min-width:110px;">${esc(pmcOrderWhen(r)) || '\u2014'}</td>
      <td style="${td}min-width:120px;">${esc(r.vehicle) || '\u2014'}${r.driver ? `<div style="color:var(--text2);">${esc(r.driver)}</div>` : ''}</td>
      <td style="${td}width:100%;">${jobsHtml}${r.notes ? `<div style="font-size:12px;color:var(--text2);margin-top:3px;white-space:pre-wrap;">Notes: ${esc(r.notes)}</div>` : ''}</td>
      <td style="${td}min-width:110px;"><span style="font-weight:800;color:${done ? 'var(--bf-delivered)' : '#b91c1c'};">${done ? 'All delivered' : 'Pending'}</span><div style="font-size:11.5px;color:var(--text2);">${n} of ${r.items.length} delivered</div></td>
      <td style="${td}white-space:nowrap;"><button class="btn btn-sm bf-normal" onclick="reprintDeliveryForm(${r.id})" title="Print this note again, as it was made">Print</button></td>
    </tr>`;
  }).join('');
  return `<div style="font-size:12px;color:var(--text2);margin-bottom:6px;">${rows.length.toLocaleString()} note${rows.length === 1 ? '' : 's'} shown &middot; ${rows.reduce((a, r) => a + r.items.length, 0).toLocaleString()} job lines</div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th ${th}>TN No.</th><th ${th}>Deliver by</th><th ${th}>Vehicle / Driver</th><th ${th}>Jobs on it</th><th ${th}>Status</th><th ${th}></th></tr></thead>
      <tbody>${body}</tbody></table></div>`;
}
// Print and Excel: one line per job on a note (the note's details on each), oldest first.
const DN_REG_HEADER = ['TN No.', 'Made', 'By', 'Deliver by', 'Vehicle', 'Driver', 'Job No.', 'Job Name', 'Company', 'P.O. #', 'Qty', 'Cases', 'Dispatch / Store', 'Delivered'];
function dnRegLines() {
  return dnRegVisible().slice().reverse().flatMap(r => r.items.map(it => [dcNo(r.id), fmtDMYT12(r.at), r.by || '', pmcOrderWhen(r), r.vehicle || '', r.driver || '',
    'E-' + it.id, it.name || '', it.client || '', it.ref || '', fmtQtyText(it.qty), it.cases || '', dnRegItemTo(it), dnRegItemState(it)]));
}
function dnRegScope() {
  const { show, from, to, q } = dnRegState;
  return `Show: ${{ all: 'All', pending: 'Pending', done: 'All delivered' }[show]}${from || to ? ' · ' + (from ? fmtDMY(from) : '…') + ' to ' + (to ? fmtDMY(to) : '…') : ''}${q.trim() ? ' · Search: ' + q.trim() : ''} · oldest first`;
}
function printDispatchRegister() {
  const lines = dnRegLines();
  if (!lines.length) { notify('Nothing to print.'); return; }
  const tdL = 'style="border:1px solid #000;padding:3px 5px;"';
  const html = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({ title: 'DISPATCH REGISTER', scope: dnRegScope(), dateText: `Printed: ${fmtDMYT12(new Date())}` })}</div>
      <table style="width:100%;font-size:8.5pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">${DN_REG_HEADER.map(h => `<th ${tdL}>${esc(h)}</th>`).join('')}</tr>
        ${lines.map(l => `<tr>${l.map(v => `<td ${tdL}>${esc(v) || '\u2014'}</td>`).join('')}</tr>`).join('')}
      </table></div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'landscape');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); });
}
async function exportDispatchRegister() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const lines = dnRegLines();
  if (!lines.length) { notify('Nothing to export.'); return; }
  const aoa = reportExcelAoa(DN_REG_HEADER);
  for (const l of lines) aoa.push(l);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, DN_REG_HEADER, { title: 'DISPATCH REGISTER', scope: dnRegScope(), dateText: `Generated: ${fmtDMYT12(new Date())}` });
  applyReportExcelCols(ws, DN_REG_HEADER, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Dispatch Notes');
  XLSX.writeFile(wb, `supreme-art-dispatch-register-${localDateISO()}.xlsx`);
  notify('Exported!');
}

function openGatePassRegisterPage() {
  if (!rptAllowed('rpt_gate_pass_register|job_btn_gate_pass')) { notify('The Gate Pass Register is not available for your role.'); return; }
  openReportsGroup('gatepass-group', 'gate-pass');
}
function openDispatchRegisterPage() {
  if (!rptAllowed('rpt_dispatch_register')) { notify('The Dispatch Register is not available for your role.'); return; }
  openReportsGroup('dispatch-group', 'dispatch-register');
}
function openJobsReportPage() {
  if (!rptAllowed('rpt_jobs_report|rpt_mil_products')) { notify('Jobs Report is not available for your role.'); return; }
  openReportsGroup('jobs-group');
}

function jrSortKey() { return jobsReportState.sortBy || (jrByShipment() ? 'delivered' : jobsReportState.mode === 'created' || jobsReportState.mode === 'all' ? 'created' : jobsReportState.mode === 'ready' ? 'ready' : 'delivered'); }
// One row per job, each delivery a line in it (owner, 2026-12-27) - see jrJobRow. The small "Per shipment" switch makes it
// one row per invoice number instead - see jrShipmentRows. Ready and Created list jobs, so the switch is not there.
function jrByShipment() { return jobsReportState.view === 'shipment' && ['delivered', 'all'].includes(jobsReportState.mode || 'delivered'); }
function jrByJob() { return jobsReportState.view !== 'delivery' && !jrByShipment(); }
// The jobs on the rows shown: with one row per shipment, every job of each row.
function jrJobCount(rows) { return new Set(jrByShipment() ? rows.flatMap(r => r._merged || [r.id]) : rows.map(r => r.id)).size; }
// 'delivered' | 'ready' | 'created', as a word for the count line and messages.
function jrModeWord() { return jobsReportState.mode === 'created' ? 'created' : jobsReportState.mode === 'ready' ? 'ready' : jobsReportState.mode === 'all' ? 'ready / delivered' : 'delivered'; }
// The Ready / Delivered date cell in All mode: the delivery dates, else "Ready dd/mm/yyyy".
function jrAllDateText(r) { return r.deliveredAt || (r.readyAt ? 'Ready ' + r.readyAt : ''); }
// The Ready view's jobs: at Ready to Deliver (partly shipped ones too), and
// partly ready while still in production (owner, 2026-10-23).
function jrIsReadyJob(j) { return !!j && ((j.stage_index || 0) === 6 || isPartialReady(j)); }
// When a job got ready: each Ready to Delivery Qty entry's date, oldest
// first ("1st | 2nd | 3rd"). A partly-ready job still in production may only
// have Pasting's entries, so those; an old job with no dated entries falls
// back to the Ready to Deliver stage's own stamp. [{ ms, text }]
function jrReadyDates(j) {
  const p = (j && j.particulars) || {};
  const fromRow = row => (row && Array.isArray(row.entries) ? row.entries : [])
    .map(e => { const iso = jrMilEntryIso(e && e.date); const ms = iso ? new Date(iso + 'T12:00:00').getTime() : NaN; return isFinite(ms) ? { ms, text: fmtDMY(iso) } : null; })
    .filter(Boolean);
  let list = fromRow(p.delivered_cartons_qty);
  if (!list.length && (j.stage_index || 0) < 6) list = fromRow(p.pasted_cartons_qty);
  if (!list.length) {
    const st = j.stages && j.stages[6];
    const ms = st && st.at ? new Date(st.at).getTime() : NaN;
    if (isFinite(ms)) list = [{ ms, text: fmtDMY(localDateISO(new Date(ms))) }];
  }
  list.sort((a, b) => a.ms - b.ms);
  return list.filter((d, i) => !i || d.text !== list[i - 1].text);   // one entry per day
}
// Jobs Report Batch column (owner, 2026-11-10): stock-out tx id -> batch numbers it took.
// null until loaded; an issue without a batch record counts as the 1st batch.
let _jrTxBatches = null, _jrTxBatchesLoading = false;
function loadJrTxBatches() {
  if (_jrTxBatchesLoading) return;
  _jrTxBatchesLoading = true;
  api('GET', '/api/reports/paper-batches').then(rows => {
    _jrTxBatches = new Map((rows || []).map(r => [Number(r.tx_id), r.ns || []]));
    if (document.getElementById('rt-jobs-report') && typeof renderJobsReport === 'function') renderJobsReport();
  }).catch(() => {}).finally(() => { _jrTxBatchesLoading = false; });
}
// Work time (owner, 2026-11-11): 8:10 am - 4:45 pm a day; the start counts from the entry even before 8:10 and
// a real end (an entry) counts up to it even after 4:45; still running = stops at 4:45. Mirrors the server.
const WORK_START_MIN = 8 * 60 + 10, WORK_END_MIN = 16 * 60 + 45;
// Days off (owner, 2026-11-11): Sundays, plus the dates set with the Days off button (loaded once, see ensureOffDays).
let _offDays = new Set(), _offDaysLoaded = null;
function ensureOffDays() {
  if (!_offDaysLoaded) _offDaysLoaded = api('GET', '/api/settings/off-days').then(a => { _offDays = new Set(Array.isArray(a) ? a : []); }).catch(() => {});
  return _offDaysLoaded;
}
const isOffDayN = d => { const dt = new Date(d * 86400000); return dt.getUTCDay() === 0 || _offDays.has(dt.toISOString().slice(0, 10)); };
function workMins(startMs, endMs, endReal) {
  const w = ms => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / 60000; };
  const start = w(startMs), end = w(endMs);
  if (!isFinite(start) || !isFinite(end) || end <= start) return 0;
  const d0 = Math.floor(start / 1440), d1 = Math.floor(end / 1440);
  let total = 0;
  for (let d = d0; d <= d1; d++) {
    const ws = d * 1440 + WORK_START_MIN, we = d * 1440 + WORK_END_MIN;
    const a = d === d0 ? start : ws, b = d === d1 ? (endReal ? end : Math.min(end, we)) : we;
    total += isOffDayN(d) ? (d === d0 && d === d1 && endReal ? end - start : 0) : Math.max(0, b - a);
  }
  return total;
}
function jrDur(mins) {
  mins = Math.max(0, Math.round(mins));
  return mins < 60 ? mins + 'm' : mins < 1440 ? Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm' : Math.floor(mins / 1440) + 'd ' + Math.floor((mins % 1440) / 60) + 'h';
}
// "1, 2" for the main paper, then " · 2nd: 1" for a 2nd / 3rd paper. Blank when nothing was issued.
function jobPaperBatchesText(j) {
  if (!_jrTxBatches) return '';
  const by = { primary: new Set(), secondary: new Set(), third: new Set() };
  for (const x of (Array.isArray(j.issued_items) ? j.issued_items : [])) {
    if (!x || !(parseFloat(x.sheets) > 0)) continue;
    if (x.item_id && invIsOffcutItem(x.item_id)) continue;   // offcuts have no batches
    const src = x.source === 'secondary' || x.source === 'third' ? x.source : 'primary';
    const ns = x.tx_id ? _jrTxBatches.get(Number(x.tx_id)) : null;
    for (const n of (ns && ns.length ? ns : [1])) by[src].add(n);
  }
  const list = set => [...set].sort((a, b) => a - b).join(', ');
  return [by.primary.size ? list(by.primary) : '', by.secondary.size ? '2nd: ' + list(by.secondary) : '', by.third.size ? '3rd: ' + list(by.third) : '']
    .filter(Boolean).join(' · ');
}
function openJobsReport() {
  const pane = document.getElementById('rt-jobs-report');
  if (!pane) return;
  loadJrTxBatches();
  if (jobsReportState.period !== 'custom') {   // re-applied every open so "Today" stays today
    const r = periodToDateRange(jobsReportState.period);
    jobsReportState.dfrom = r.from; jobsReportState.dto = r.to;
  }
  // No default date range — show every job until the user explicitly
  // narrows the window with the From / To pickers.
  // Company filter sources from whichever set is currently shown. When
  // browsing Created jobs the dropdown includes companies whose only job
  // is still in-progress (not yet delivered) — otherwise those companies
  // would be missing from the picker in Created mode.
  const mode = jobsReportState.mode || 'delivered';
  const scopeJobs = mode === 'delivered'
    ? jobs.filter(j => (j.stage_index || 0) === STAGES.length - 1)
    : mode === 'ready' ? jobs.filter(jrIsReadyJob)
    : mode === 'all' ? jobs.filter(j => jrIsReadyJob(j) || (j.stage_index || 0) === STAGES.length - 1 || (Array.isArray(j.deliveries) && j.deliveries.length)) : jobs;
  const clients = [...new Set(scopeJobs.map(j => j.client).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  const modeLabel = mode === 'delivered' ? 'Delivered' : mode === 'ready' ? 'Ready' : 'Created';
  // Two rows on a laptop / computer (owner, 2026-12-22): row 1 the searches,
  // company, period and sort; row 2 the type tabs, the MIL / Shade toggles,
  // the "Filters on" chips, the count, Reset, Excel and Print. Labels sit
  // beside their box, not over it (.jr-bar in the CSS).
  pane.innerHTML = `
    <div class="jr-bars">
    <div class="jr-bar">
      <div class="jr-f jr-f--bare" title="Show">${jrModeSliderHtml(mode)}</div>
      <div class="jr-f jr-f--bare jr-f--search">
        <div class="dash-flbl">Search</div>
        <div class="search-wrap">
          <input type="text" id="jr-q" value="${esc(jobsReportState.q)}" placeholder="Search job no., name, PO no. or invoice no…" oninput="setJrQ(this.value)" title="Job no. (59 or E-59), job name, PO No. or Invoice No.">
          <span class="search-icon">&#128269;</span>
        </div>
      </div>
      <div class="jr-f jr-f--bare" title="Company">
        <div class="dash-flbl">Company</div>
        <select class="filter" id="jr-client" onchange="setJrClient(this.value)">
          <option value="">All companies</option>
          ${clients.map(c => `<option value="${esc(c)}"${jobsReportState.client===c?' selected':''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div class="jr-f jr-f--bare" title="Period">
        <div class="dash-flbl">Period</div>
        <select class="filter" id="jr-period" onchange="setJrPeriod(this.value)">${reportPeriodOptions(jobsReportState.period)}</select>
      </div>
      <div id="jr-custom-wrap" class="jr-custom" style="display:${jobsReportState.period==='custom'?'flex':'none'};gap:14px;">
        <div class="jr-f">
          <div class="dash-flbl">From</div>
          <input class="filter" type="date" id="jr-dfrom" value="${jobsReportState.dfrom}" onchange="setJrDFrom(this.value)">
        </div>
        <div class="jr-f">
          <div class="dash-flbl">To</div>
          <input class="filter" type="date" id="jr-dto" value="${jobsReportState.dto}" onchange="setJrDTo(this.value)">
        </div>
      </div>
      <div class="jr-f jr-f--bare" title="Sort by">
        <div class="dash-flbl">Sort by</div>
        <div style="display:flex;gap:6px;align-items:center;">
          <select class="filter" id="jr-sort-by" onchange="setJrSortBy(this.value)">
          <option value="created"${jrSortKey()==='created'?' selected':''}>Created Date</option>
          <option value="id"${jrSortKey()==='id'?' selected':''}>Job ID</option>
          <option value="name"${jrSortKey()==='name'?' selected':''}>Job Name</option>
          <option value="delivered"${jrSortKey()==='delivered'?' selected':''}>Delivered Date</option>
          <option value="ready"${jrSortKey()==='ready'?' selected':''}>Ready Date</option>
          <option value="client"${jrSortKey()==='client'?' selected':''}>Company</option>
          <option value="deliveredQty"${jrSortKey()==='deliveredQty'?' selected':''}>Delivered Qty</option>
          </select>
          <button class="btn btn-sm" id="jr-sort-dir" onclick="toggleJrSortDir()" title="Toggle ascending/descending">${jobsReportState.sortDir === 'asc' ? 'Asc' : 'Desc'}</button>
        </div>
      </div>
    </div>
    <div class="jr-bar">
      <div id="jr-tabs" style="display:flex;flex-wrap:wrap;gap:8px;">
        ${JOBS_REPORT_TABS().map(t => `<button class="btn btn-sm sr-tab-btn${(jobsReportState.tab || 'all') === t.key ? ' is-on' : ''}" onclick="setJrTab('${t.key}')">${esc(t.label)}</button>`).join('')}
      </div>
      <label class="whole-toggle tg tg-purple ${jobsReportState.milOnly?'is-on':''}">
        <input class="jr-mil-toggle-input" type="checkbox" id="jr-mil-only" ${jobsReportState.milOnly ? 'checked' : ''} onchange="setJrMilOnly(this.checked)">
        <span class="whole-toggle-text">MIL Products only</span>
      </label>
      <label class="whole-toggle tg tg-pink ${jobsReportState.shadeOnly?'is-on':''}">
        <input class="jr-mil-toggle-input" type="checkbox" id="jr-shade-only" ${jobsReportState.shadeOnly ? 'checked' : ''} onchange="setJrShadeOnly(this.checked)">
        <span class="whole-toggle-text">Shade Cards only</span>
      </label>
      ${mode === 'delivered' || mode === 'all' ? `<label class="whole-toggle tg tg-red jr-ship-toggle ${jobsReportState.view === 'shipment' ? 'is-on' : ''}" title="On: one row per shipment (invoice number), with all its jobs. Off: one row per job, with all its deliveries.">
        <input class="jr-mil-toggle-input" type="checkbox" id="jr-per-shipment" ${jobsReportState.view === 'shipment' ? 'checked' : ''} onchange="setJrPerShipment(this.checked)"><span class="whole-toggle-text">Per shipment</span></label>` : ''}
      <div id="jr-chips-slot" class="jr-chips"></div>
      <div class="jr-push" style="display:flex;gap:10px;align-items:center;">
        <span id="jr-count" class="jr-count"></span>
        <button class="btn btn-sm" onclick="resetReportFilters('jobs')" title="Clear every filter and search, including the column filters">Reset filters</button>
        <button class="btn btn-sm" onclick="exportJobsReport()" title="Excel">Excel</button>
        <button class="btn btn-sm" onclick="printJobsReport()" title="Print">Print</button>
      </div>
    </div>
    </div>
    ${jrMilReturnBarHtml()}
    <div id="jr-content" style="font-size:12px;"></div>
  `;
  renderJobsReport();
}
function setJrPeriod(v) {
  jobsReportState.period = v;
  const wrap = document.getElementById('jr-custom-wrap');
  if (wrap) wrap.style.display = v === 'custom' ? 'flex' : 'none';
  if (v !== 'custom') {
    const r = periodToDateRange(v);
    jobsReportState.dfrom = r.from; jobsReportState.dto = r.to;
    const f = document.getElementById('jr-dfrom'); if (f) f.value = r.from;
    const t = document.getElementById('jr-dto');   if (t) t.value = r.to;
  }
  jobsReportSel.clear(); renderJobsReport();
}
function setJrSortBy(v) { jobsReportState.sortBy = v; jobsReportSel.clear(); renderJobsReport(); }
function toggleJrSortDir() {
  jobsReportState.sortDir = jobsReportState.sortDir === 'asc' ? 'desc' : 'asc';
  const btn = document.getElementById('jr-sort-dir');
  if (btn) btn.innerHTML = jobsReportState.sortDir === 'asc' ? 'Asc' : 'Desc';
  renderJobsReport();
}
function setJrDFrom(v)   { jobsReportState.dfrom = v;   jobsReportSel.clear(); renderJobsReport(); }
function setJrDTo(v)     { jobsReportState.dto = v;     jobsReportSel.clear(); renderJobsReport(); }
let _jrQTimer = null;
function setJrQ(v) {
  jobsReportState.q = v;
  jobsReportSel.clear();
  clearTimeout(_jrQTimer);
  _jrQTimer = setTimeout(renderJobsReport, 200);
}
// The Sale Report's tabs minus Waste of Board (a hand-entered ledger, not jobs).
function JOBS_REPORT_TABS() { return SALE_REPORT_TABS.filter(t => t.key !== SALE_REPORT_WASTE_TAB); }
function setJrTab(v) {
  jobsReportState.tab = v || 'all';
  const keys = JOBS_REPORT_TABS().map(t => t.key);
  document.querySelectorAll('#jr-tabs .sr-tab-btn').forEach((b, i) => b.classList.toggle('is-on', keys[i] === jobsReportState.tab));
  jobsReportSel.clear();
  renderJobsReport();
}
function setJrClient(v)  { jobsReportState.client = v;  jobsReportSel.clear(); renderJobsReport(); }
function setJrMilOnly(v) {
  jobsReportState.milOnly = !!v;
  document.getElementById('jr-mil-only')?.closest('.whole-toggle')?.classList.toggle('is-on', !!v);
  jobsReportSel.clear();
  renderJobsReport();
}
function setJrPerShipment(v) {
  jobsReportState.view = v ? 'shipment' : 'job';
  document.querySelector('.jr-ship-toggle')?.classList.toggle('is-on', !!v);
  const sort = document.getElementById('jr-sort-by');
  if (sort) sort.value = jrSortKey();
  jobsReportSel.clear();
  renderJobsReport();
}
function setJrShadeOnly(v) {
  jobsReportState.shadeOnly = !!v;
  document.getElementById('jr-shade-only')?.closest('.whole-toggle')?.classList.toggle('is-on', !!v);
  jobsReportSel.clear();
  renderJobsReport();
}
// Flip between Delivered, Ready and every Created job. Re-renders the whole
// pane so the header/labels/company dropdown all reflect the new mode.
// All (owner, 2026-12-14): Ready and Delivered jobs together, one row per job.
const JR_MODES = [['all', 'All'], ['delivered', 'Delivered'], ['ready', 'Ready'], ['created', 'Created']];
function jrModeSliderHtml(mode) {
  return `<div class="jr-mode-slider mode-${mode}">${JR_MODES.map(([k, l]) => `<button class="jr-mode-toggle-btn ${mode === k ? 'is-selected' : ''}" onclick="setJrMode('${k}')">${l}</button>`).join('')}</div>`;
}
function setJrMode(m) {
  jobsReportState.sortBy = '';   // Sort by follows the mode again (Delivered Date for Delivered, Created Date for Created)
  if (jobsReportState.mode === m) return;
  jobsReportState.mode = m;
  jobsReportSel.clear();
  const slider = document.querySelector('#rt-jobs-report .jr-mode-slider');
  if (slider) {
    for (const [k] of JR_MODES) slider.classList.toggle('mode-' + k, m === k);
    slider.querySelectorAll('.jr-mode-toggle-btn').forEach((btn, i) => {
      btn.classList.toggle('is-selected', (JR_MODES[i] || [])[0] === m);
    });
    setTimeout(openJobsReport, 380);
  } else {
    openJobsReport();
  }
}

// ── Bulk selection (Jobs Report) ─────────────────────────────
// Admin-only Delete from History — for clearing out delivered jobs after
// 6+ months. Hard-deletes the jobs table row (same as the per-card delete
// button, just in bulk).
const jobsReportSel = new Set();
function clearJobsReportSel() { jobsReportSel.clear(); renderJobsReport(); }
function toggleJobsReportRow(id, checked) {
  if (checked) jobsReportSel.add(id); else jobsReportSel.delete(id);
  renderJobsReportBulkBar();
  const tr = document.querySelector(`tr[data-jr-row="${id}"]`);
  if (tr) tr.classList.toggle('bulk-row-selected', checked);
  const headChk = document.getElementById('jr-bulk-all');
  if (headChk) {
    const visible = buildJobsReportRows();
    const allChecked = visible.length && visible.every(r => jobsReportSel.has(r.id));
    headChk.checked = !!allChecked;
    headChk.indeterminate = !allChecked && visible.some(r => jobsReportSel.has(r.id));
  }
}
function toggleJobsReportAll(checked) {
  const visible = buildJobsReportRows();
  if (checked) visible.forEach(r => jobsReportSel.add(r.id));
  else         visible.forEach(r => jobsReportSel.delete(r.id));
  renderJobsReport();
}

function renderJobsReportBulkBar() {
  const bar = document.getElementById('jr-bulk-bar');
  if (!bar) return;
  const sel = [...jobsReportSel];
  if (!sel.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';
  bar.innerHTML = `
    <span class="bulk-count">${sel.length} selected</span>
    <button class="btn btn-sm btn-clear" onclick="clearJobsReportSel()">Clear</button>
    <span class="bulk-spacer"></span>
    ${seeBtn('rpt_btn_delete_history')
      ? `<button class="btn btn-sm btn-bulk-delete bf-delete" onclick="bulkDeleteJobsReport()">Delete from History</button>`
      : ''}
  `;
}

async function bulkDeleteJobsReport() {
  if (!(isSuperAdmin() || hasPerm('rpt_btn_delete_history'))) { notify('Delete from History is not on for your role.'); return; }
  const ids = [...jobsReportSel];
  if (!ids.length) { notify('Nothing selected.'); return; }
  // Expand merged rows first so the confirm dialog shows the true count.
  const rows = buildJobsReportRows();
  const allIds = new Set(ids);
  for (const id of ids) {
    const row = rows.find(r => r.id === id);
    if (row && row.mergedPartnerId) allIds.add(row.mergedPartnerId);
    if (row && row.poRow && row._merged) row._merged.forEach(x => allIds.add(x));   // one row per shipment: all its jobs
  }
  const count = allIds.size;
  const ok = await confirmDialog({
    title: `Move ${count} delivered job${count===1?'':'s'} to Archive?`,
    message: 'They\'ll stay in the Archive, where an admin can restore them. Their issued stock is NOT returned.',
    danger: true,
    confirmText: 'Move to Archive',
  });
  if (!ok) return;
  let good = 0, failed = 0;
  showSaving(true);
  for (const id of allIds) {
    try { await api('DELETE', `/api/jobs/${id}`); good++; }
    catch (e) { failed++; console.error('Delete failed for job', id, e); }
  }
  showSaving(false);
  jobsReportSel.clear();
  await loadJobs();
  renderJobsReport();
  notify(`Deleted ${good}${failed?` · ${failed} failed`:''}`);
}

// Compute the rows shown in the Jobs Report. Returns an array of plain row
// objects so render/print/export all share the same data shape.
// ── Jobs Report column filters (same shapes as the Sale Report's) ──
const JR_COL_SEARCH_FIELDS = {
  job:       { label: 'Job ID',      get: r => r.idDisplay || ('E-' + r.id) },
  name:      { label: 'Job Name',    get: r => r.name },
  created:   { label: 'Created',     get: r => r.createdAt },
  delivered: { label: 'Delivered',   get: r => r.deliveredAt },
  ready:     { label: 'Ready',       get: r => r.readyAt },
  podate:    { label: 'PO Date',     get: r => r.poDate },
  po:        { label: 'PO No.',      get: r => r.poNo },
  batch:     { label: 'Batch No.',   get: r => r.batchNo },
  invoice:   { label: 'Invoice No.', get: r => r.challan },
};
const JR_COL_DROPDOWN_FIELDS = {
  client:   { label: 'Company',  get: r => r.client },
  paper:    { label: 'Paper',    get: r => r.paper },
  machine:  { label: 'Machine',  get: r => r.machine },
  coatings: { label: 'Coatings', get: r => r.coatings, multi: true },
  colors:   { label: 'Colors',   get: r => r.colors },
  plates:   { label: 'Plates',   get: r => r.plates },
};
function jrRowPassesColFilters(r) {
  const cf = jobsReportState.colFilters || {};
  const cs = jobsReportState.colSearch || {};
  for (const [f, def] of Object.entries(JR_COL_DROPDOWN_FIELDS)) {
    const picks = cf[f] || [];
    if (!picks.length) continue;
    if (def.multi) {
      const own = String(def.get(r) || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!own.some(v => picks.includes(v))) return false;
    } else if (!picks.includes(String(def.get(r) ?? '').trim())) return false;
  }
  for (const [f, def] of Object.entries(JR_COL_SEARCH_FIELDS)) {
    if (Array.isArray(cs[f])) { if (cs[f].length && !cs[f].includes(String(def.get(r) ?? '').trim())) return false; continue; }
    const q = String(cs[f] || '').trim().toLowerCase();
    if (q && !searchMatch(def.get(r), q)) return false;
  }
  return true;
}
// Options from the rows themselves, with this one column's own filter
// lifted - the same Excel rule the Sale Report follows.
function jrColumnOptions(field) {
  const saved = jobsReportState.colFilters[field] || [];
  jobsReportState.colFilters[field] = [];
  let rows = [];
  try { rows = buildJobsReportRows(); } finally { jobsReportState.colFilters[field] = saved; }
  const def = JR_COL_DROPDOWN_FIELDS[field];
  const set = new Set();
  for (const r of rows) {
    const v = def.get(r);
    if (def.multi) String(v || '').split(',').map(x => x.trim()).filter(Boolean).forEach(x => set.add(x));
    else if (String(v ?? '').trim()) set.add(String(v).trim());
  }
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
function jrColHeaderHtml(field, label) {
  const active = (jobsReportState.colFilters[field] || []).length > 0;
  return `${esc(label)} <button type="button" onclick="event.stopPropagation(); jrColFilterModal('${field}')" title="Filter ${esc(label)}" style="background:none;border:none;cursor:pointer;padding:0 0 0 2px;font-size:${active ? '16px' : '14px'};line-height:1;vertical-align:middle;color:${active ? '#166534' : '#22c55e'};font-weight:${active ? '900' : '700'};">&#9660;</button>`;
}
function jrColSearchHeaderHtml(field, label) {
  const active = String((jobsReportState.colSearch || {})[field] || '').trim() !== '';
  return `${esc(label)} <button type="button" onclick="event.stopPropagation(); jrColSearchModal('${field}')" title="Search ${esc(label)}" style="background:none;border:none;cursor:pointer;padding:0 0 0 2px;font-size:${active ? '16px' : '14px'};line-height:1;vertical-align:middle;color:${active ? '#166534' : '#22c55e'};font-weight:${active ? '900' : '700'};">&#9660;</button>`;
}
// The dropdown modal reuses the Sale Report's row/search/toggle helpers
// (they only touch the DOM) - just its own options source and apply.
function jrColFilterModal(field) {
  const options = jrColumnOptions(field);
  const selected = jobsReportState.colFilters[field] || [];
  const label = (JR_COL_DROPDOWN_FIELDS[field] || {}).label || field;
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
      <button class="btn btn-primary" onclick="jrColFilterApply('${field}')">Apply</button>
    </div>
  </div>`);
}
function jrColFilterApply(field) {
  const all = [...document.querySelectorAll('.srcf-opt')];
  const checked = all.filter(el => el.checked).map(el => el.value);
  jobsReportState.colFilters[field] = (checked.length === all.length) ? [] : checked;
  closeModal();
  renderJobsReport();
}
function jrColSearchModal(field) {
  colSearchPickerModal('jobs', field);
}
function jrColSearchApply(field, forced) {
  const el = document.getElementById('srcs-input');
  const v = forced !== undefined ? forced : (el ? el.value : '');
  if (!jobsReportState.colSearch) jobsReportState.colSearch = {};
  jobsReportState.colSearch[field] = Array.isArray(v) ? v : String(v || '').trim();
  closeModal();
  renderJobsReport();
}

// "Partial" on a MIL row: by the PO its delivery went on (milShortPo), not by the stock its job card still holds.
function jrMilPartial(rows) {
  return rows.map(r => {
    if (!r.stockGroupName) return r;
    if (r.isShadeCard) return { ...r, isPartial: false };
    if (r.poRow && !r.poNo) return { ...r, isPartial: false };
    let nos = String(r.poNo || '').split('|').map(x => x.replace(/&amp;/g, '&').trim()).filter(x => x && x !== '\u2014');
    // A delivery with no P.O. No. shows the job's other numbers in the PO column - they are not its own.
    const own = !r.poRow && r.shipmentIndex != null && (r.shipments || [])[r.shipmentIndex];
    if (own && !own.poNo) nos = [];
    else if (!nos.length) nos = [(jobs.find(j => j.id === r.id) || {}).ref];
    return { ...r, isPartial: nos.some(no => milShortPo({ stock_group_name: r.stockGroupName }, no)) };
  });
}
function buildJobsReportRows() { return jrMilPartial(jrBuildRows()); }
// The Jobs and Sale Reports' one search box: a PO / Invoice No. holding the text; a number of one or two digits has to be
// the whole no., not a part of it.
function reportRefHit(refs, qNorm) {
  return refs.some(v => {
    const t = String(v || '').trim();
    return t && (/^\d{1,2}$/.test(qNorm) ? t.toLowerCase() === qNorm : searchMatch(t, qNorm));
  });
}
function jrBuildRows() {
  const { client, dfrom, dto, q, mode, milOnly, shadeOnly } = jobsReportState;
  const isCreatedMode = mode === 'created';
  const isReadyMode = mode === 'ready';
  const isAllMode = mode === 'all';             // Ready + Delivered, one row per job
  const lastStageIdx = STAGES.length - 1;       // Delivered
  // One search box (owner, 2026-12-26): "59" or "e-59" matches the job number;
  // the text also matches the job name, any PO No. and any Invoice No.
  const qNorm  = String(q || '').trim().toLowerCase();
  const qId    = qNorm.replace(/^e-?/, '');
  const qIsNum = /^\d+$/.test(qId);
  // The date window, as a test on one delivery's timestamp.
  const jrLo = dfrom ? new Date(dfrom + 'T00:00:00').getTime() : -Infinity;
  const jrHi = dto   ? new Date(dto   + 'T23:59:59').getTime() :  Infinity;
  const jrInRange = (ms) => isFinite(ms) && ms >= jrLo && ms <= jrHi;
  const linkSetOf = jobLinkSetResolver(jobs);
  const out = [];
  for (const j of jobs) {
    // Delivered mode now surfaces every job that has any shipment on the
    // books — fully delivered jobs (stage 7) AND partial deliveries still
    // sitting at Ready to Deliver. Partial rows get flagged (yellow dot)
    // so the owner can tell at a glance which ones still owe cartons.
    const deliveriesList = Array.isArray(j.deliveries) ? j.deliveries : [];
    const hasAnyShipment = deliveriesList.length > 0;
    const isReadyJob = jrIsReadyJob(j);
    if (isReadyMode) { if (!isReadyJob) continue; }
    else if (isAllMode) { if (!isReadyJob && (j.stage_index || 0) !== lastStageIdx && !hasAnyShipment) continue; }
    else if (!isCreatedMode && (j.stage_index || 0) !== lastStageIdx && !hasAnyShipment) continue;
    const readyDates = (isReadyMode || isAllMode) ? jrReadyDates(j) : [];
    if (client && j.client !== client) continue;
    if (milOnly && !j.stock_group_name) continue;
    if (jobsReportState.milGroup && j.stock_group_name !== jobsReportState.milGroup) continue;
    // Shade cards live behind their own toggle: OFF = real jobs only,
    // ON = shade cards only. The two never mix in one list.
    if (shadeOnly ? !j.is_shade_card : isProofJob(j)) continue;
    // Box / Labels / Leaflets: the Sale Report's own split (saleReportTabFor).
    if ((jobsReportState.tab || 'all') !== 'all' && saleReportTabFor(j) !== jobsReportState.tab) continue;
    // Searches flag rather than drop, same as the Sale Report, so a linked
    // partner survives long enough to merge into the shared-invoice row.
    let searchHit = true;
    if (qNorm) {
      const idHit   = qIsNum && String(j.id) === qId;
      const nameHit = searchMatch(j.name, qNorm);
      const refHit  = () => reportRefHit([j.ref, ...deliveriesList.flatMap(d => [d && d.po_no, d && deliveryChallanText(d)])], qNorm);
      if (!idHit && !nameHit && !refHit()) searchHit = false;
    }
    // Delivery date(s) — for jobs shipped via the deliveries ledger, join
    // every shipment's date (dd/mm/yyyy) so a job split across days shows
    // both, matching how the Challan No. column joins each shipment's
    // reference. For legacy jobs with no ledger entries, fall back to the
    // Delivered stage timestamp (time stripped so the column stays tight).
    const stageRec = j.stages && j.stages[lastStageIdx];
    const stampFromStage = stageRec && stageRec.time ? String(fmtStageTime(stageRec.time)).split(' ')[0] : '';
    const ledgerDates = deliveriesList
      .map(d => d && d.date ? fmtDMY(d.date) : '')
      .filter(Boolean);
    const deliveryTime = ledgerDates.length ? ledgerDates.join(' | ') : stampFromStage;
    // Date-range filter. In delivered mode the range applies to the
    // Delivered stage timestamp; in created mode it applies to the job's
    // created_at.
    if (dfrom || dto) {
      let refMs = NaN;
      if (isCreatedMode) {
        if (j.created_at) refMs = new Date(j.created_at).getTime();
      } else if (isAllMode && (readyDates.some(d => jrInRange(d.ms)) || deliveriesList.some(d => jrInRange(deliveryEntryMs(d))))) {
        // All: in the window when any ready date or any delivery is.
        refMs = [...readyDates.map(d => d.ms), ...deliveriesList.map(deliveryEntryMs)].find(jrInRange);
      } else if (isReadyMode || (isAllMode && isReadyJob && !hasAnyShipment)) {
        // In the window when ANY of its ready dates is.
        const hit = readyDates.map(d => d.ms).find(jrInRange);
        if (hit === undefined) continue;
        refMs = hit;
      } else if (deliveriesList.some(d => isFinite(deliveryEntryMs(d)))) {
        // Rows are per SHIPMENT: the job is in the window when ANY of its
        // deliveries is, and the split below drops the shipments dated
        // outside it. (Reading the Delivered-stage stamp instead hid an
        // August shipment from August when the job finished in September,
        // and showed it in September.)
        const hit = deliveriesList.map(deliveryEntryMs).find(jrInRange);
        if (hit === undefined) continue;
        refMs = hit;
      } else {
        if (stageRec && stageRec.at) refMs = new Date(stageRec.at).getTime();
        if (!isFinite(refMs) && stageRec && stageRec.time) {
          const m = String(fmtStageTime(stageRec.time)).match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
          if (m) refMs = new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0)).getTime();
        }
        // Partial-delivery jobs may not have a Delivered stage timestamp
        // yet. Fall back to the most recent shipment date from the
        // ledger so date-range filters still surface them.
        if (!isFinite(refMs) && deliveriesList.length) {
          const stamps = deliveriesList
            .map(deliveryEntryMs)
            .filter(n => isFinite(n));
          if (stamps.length) refMs = Math.max(...stamps);
        }
      }
      if (!isFinite(refMs)) continue;
      if (dfrom && refMs < new Date(dfrom + 'T00:00:00').getTime()) continue;
      if (dto   && refMs > new Date(dto   + 'T23:59:59').getTime()) continue;
    }
    // Packets consumed — prefer the explicit Quantity of Packets entered on
    // the job; fall back to sheets / packetSize so older jobs without that
    // field still show something meaningful.
    let packets = 0;
    const pktFromForm = parseFloat(j.particulars && j.particulars.quantity_of_packets);
    if (Number.isFinite(pktFromForm) && pktFromForm > 0) {
      packets = pktFromForm;
    } else {
      const sheets = parseFloat(j.sheets) || 0;
      const ps     = jobPacketSizeForReports(j, jobPaperTypeForReports(j, j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null));
      if (sheets && ps) packets = sheets / ps;
    }
    // Wastage, Unit Carton Qty and "all delivered" come from
    // jobShipmentFigures() below - the same rules as the Sale Report.
    const readyTotalJR   = readyCartonsTotal(j) || 0;
    // Ready Qty — unshipped ready-to-deliver stock for this job, straight
    // from the production entries[] (same source groupStats()/tiles use),
    // not the legacy cartonqty field wastage relies on. Always shown as its
    // own column alongside Wastage — never folded into it, even once a job
    // is finalized as delivered.
    const readyQty = Math.max(0, (readyCartonsTotal(j) || 0) - (totalDeliveredCartons(j) || 0));
    // Mil Qty — the group's OWN po_qty (never a sum of members, same rule
    // Client Summary's Mil Products table follows), only meaningful when
    // this job belongs to a Mill group.
    let milQty = null;
    if (j.stock_group_name) {
      const groupEnt = j.group_job_id ? stockGroupById(j.group_job_id) : null;
      milQty = groupEnt
        ? (parseFloat(String(groupEnt.po_qty || '').replace(/[^0-9.\-]/g, '')) || 0)
        : (parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0);
    }
    // Paper — modern jobs store the paper via the linked inventory item
    // (inventory_item_id), not the legacy free-text j.paper. Fall back to
    // the particulars paper_types checkboxes, then the legacy field.
    const invItem = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
    const paperTypesArr = j.particulars && Array.isArray(j.particulars.paper_types) ? j.particulars.paper_types : [];
    const paper = invItem
      ? `${invItem.paper_type}${invItem.size ? ' ' + invItem.size : ''}${invItem.gsm ? ' ' + invItem.gsm + 'gsm' : ''}`
      : (paperTypesArr.length ? paperTypesArr.join(', ') : (j.paper || ''));
    // Packets-per-carton factor for the per-delivery packets figure
    // ("10/42"): cartons ÷ ups = cut sheets, ÷ (packet size × cut pieces)
    // = raw packets. 0 when ups or packet size are unknown - such rows
    // fall back to the whole-job packet count, displayed plain.
    const upsJR = parseFloat(j.ups);
    const psJR  = jobPacketSizeForReports(j, jobPaperTypeForReports(j, invItem));
    // Weight column (owner, 2026-11-10): kg a packet, the Sale Report's Packet/KG -
    // size x GSM / 15500 (3100 a ream), for this job's packet size.
    const ptypeJR = jobPaperTypeForReports(j, invItem);
    const packKgBaseJR = packWeightKg(ptypeJR, invItem ? invItem.size : j.size, invItem ? invItem.gsm : j.gsm);
    const packKgJR = (packKgBaseJR !== null && psJR > 0 && packetSize(ptypeJR) > 0) ? packKgBaseJR * psJR / packetSize(ptypeJR) : packKgBaseJR;
    const perUnitPk = (upsJR > 0 && psJR > 0) ? 1 / (upsJR * psJR * jobCutPieces(j)) : 0;
    // Job creation timestamp — used for sorting and the Created At column.
    // Previously computed above the date-range filter; now inlined per-row
    // since the range logic reads created_at directly for Created mode.
    const createdAt = j.created_at ? new Date(j.created_at) : null;
    // Per-shipment references. One job can be split across multiple POs
    // and batches, so join every ledger entry's value with " | " (matches
    // the user's stated format: "1st po | 2nd po"). Falls back to the
    // job-level j.ref / j.bno when the ledger doesn't carry that field.
    const joinRefs = (key, fallback) => {
      const vals = deliveriesList
        .map(d => (d && d[key] ? String(d[key]).trim() : ''))
        .filter(Boolean);
      if (vals.length) return vals.join(' | ');
      return String(fallback || '').trim();
    };
    const challans = deliveriesList
      .map(d => deliveryChallanText(d).trim())
      .filter(Boolean)
      .join(' | ');
    const batchNoJoined = joinRefs('batch_no', j.bno);
    // MIL sub jobs: PO No. and PO Qty both come from milTileShipmentFacts
    // (same helper the job tile uses) so the two stay positionally
    // aligned — including a "—" placeholder for any shipment recorded
    // without a PO No., which the plain joinRefs above would just drop,
    // throwing off the pairing (e.g. 3 qty entries vs 2 PO numbers).
    const milFacts = j.stock_group_name ? milTileShipmentFacts(j) : null;
    const poNoJoined = milFacts ? milFacts.poLine : joinRefs('po_no', j.ref);
    // Per-shipment detail, so the report can show one row per delivery the
    // way the Sale Report does. The pipe-joined strings above are still what
    // the searches and the two merges below work on.
    // Each shipment's Unit Carton Qty, Wastage and Packets come from
    // jobShipmentFigures() - the SAME calculation as the Sale Report, so the
    // two reports' columns and totals agree (owner, 2026-10-01).
    const SF = jobShipmentFigures(j);
    // Fully delivered: the job card's own packets, and Wastage = printed UC - delivered (owner, 2026-12-26).
    const JC = jrJobCardFigures(j, SF);
    const PF = JC.figures;
    const shipments = deliveriesList.map((d, idx) => ({
      date:    (d && d.date) ? fmtDMY(d.date) : stampFromStage,
      poNo:    (d && d.po_no    ? String(d.po_no).trim()    : '') || String(j.ref || '').trim(),
      batchNo: (d && d.batch_no ? String(d.batch_no).trim() : '') || String(j.bno || '').trim(),
      challan: deliveryChallanText(d).trim(),
      cartons: parseFloat(d && d.cartons) || 0,
      ms:      deliveryEntryMs(d),
      uc:      SF.rows[idx].cartonQty,
      pk:      PF.rows[idx].packets,
      pkShown: PF.rows[idx].packetsShown,
      pkUnit:  PF.rows[idx].packetsUnit,
      idx,
    }));
    // Partial when there's at least one shipment but the running total
    // is still short of the booked qty. Uses the deliveries ledger, but
    // falls back to delqty so legacy jobs (typed straight on the card)
    // still register correctly.
    const isPartial = isPartialCartons(j);
    // Ready view: what is ready and not shipped yet (QC's Ready qty, else
    // Pasting's for a partly-ready job), and whether it is only partly ready.
    const readyLeft = Math.max(0, (earlyReadyTotal(j) || 0) - (totalDeliveredCartons(j) || 0));
    const readyRow = isReadyMode || (isAllMode && isReadyJob);
    const partialReady = readyRow && (j.stage_index || 0) < 6;
    // Checked: QC's Ready to Delivery Qty is recorded (the PM went over
    // Pasting's figure and saved it there) - its job number reads green.
    const readyConfirmed = readyRow && (readyCartonsTotal(j) || 0) > 0;
    // Linked-delivery partner — set on any delivery entry recorded via
    // "Deliver Linked Jobs". Used below to merge this job's row with its
    // partner's row into one combined line (only when BOTH rows survive
    // this function's filters).
    const linkEntry = [...deliveriesList].reverse().find(d => d && d.linked_job_id);
    const linkPartner = linkEntry ? linkEntry.linked_job_id : null;
    out.push({
      id: j.id,
      idDisplay: 'E-' + j.id,
      linkGroup: linkSetOf(j.id),
      searchHit,
      name: j.name || '',
      createdAt: createdAt ? createdAt.toLocaleDateString('en-GB') : '',
      createdAtRaw: createdAt,
      deliveredAt: deliveryTime,
      poDate: j.po_date ? fmtDMY(j.po_date) : '',   // Created: in place of the Delivered date (owner, 2026-12-26)
      readyAt: readyDates.map(d => d.text).join(' | '),
      readyAtMs: readyDates.length ? readyDates[0].ms : null,
      partialReady,
      readyConfirmed,
      client: j.client || '',
      poNo: poNoJoined,
      batchNo: batchNoJoined,
      // MIL sub jobs: PO Qty isn't a real per-job PO (see milTileShipmentFacts
      // on the job tile) — the report shows what actually shipped instead,
      // one figure per shipment (summing to Delivered Qty), colored purple below.
      poQty: milFacts ? milFacts.qtyLine : (j.qty || ''),
      cartonQty: j.cartonqty || '',
      deliveredQty: j.delqty || '',
      challan: challans,
      isPartial,
      // Was this job actually late? For a delivered job, checks the
      // Delivered stage's own timestamp against the deadline (so it stays
      // flagged permanently once shipped late); for a still-in-progress
      // partial delivery, falls back to "has today reached the deadline".
      isLate: isDeadlinePassed(j),
      wastage: JC.waste,   // printed UC - total delivered UC, once fully delivered (the Dashboard reads it too)
      pkMiss: JC.miss,
      readyQty: readyRow ? readyLeft : (SF.closed ? 0 : readyQty),
      readyNow: readyRow ? readyLeft : (SF.closed ? 0 : readyQty),   // current remainder - the footer's figure
      readyTotalAll: SF.closed ? SF.deliveredTotal : readyTotalJR, // per-shipment "ready as of" math below
      milQty,
      packets,
      packetsTotal: packets,
      perUnitPk,
      sheetUnit: SF.sheetUnit,   // Labels / Leaflets: packets shown as sheets
      psJob: SF.psJob,
      paper,
      packKg: packKgJR,
      extraPapers: jrExtraPapers(j),
      // 2nd / 3rd paper: the papers split FIFO (jobPaperFifo) - the whole job on a job row.
      fifo: jobPaperFifo(j, PF, packKgJR),
      overInfo: jobPacketsOver(j, PF, jobPaperFifo(j, PF, packKgJR)),
      pkOver: (() => { const o = jobPacketsOver(j, PF, jobPaperFifo(j, PF, packKgJR)); return o ? o.at(o.cumEnd.length - 1) : null; })(),
      paperParts: (() => { const f = jobPaperFifo(j, PF, packKgJR); return f ? f.whole() : null; })(),
      weightKg: (() => { const f = jobPaperFifo(j, PF, packKgJR); return f ? fifoSum(f.whole(), 'kg') : jrWeightKg(packets, packKgJR); })(),
      paperBatches: jobPaperBatchesText(j),
      machine: j.machine || '',
      coatings: Array.isArray(j.coatings) ? j.coatings.join(', ') : '',
      colors: String((((j.particulars || {}).no_of_colors) || {}).quantity || '').trim(),
      plates: String((((j.particulars || {}).plates) || {}).quantity || '').trim(),
      ...(typeof jrDeliveredState === 'function' ? jrDeliveredState(j, SF) : {}),   // over / under the company's tolerance
      linkPartner,
      shipments,
      stockGroupName: j.stock_group_name || null,
      isShadeCard: !!j.is_shade_card,
    });
  }
  // Linked Jobs and MIL group deliveries record ONE physical shipment against
  // several jobs, so concatenating their ledgers would show that shipment
  // once per job. Entries sharing a challan and date collapse into one, with
  // the cartons added up — the merged row already sums every other figure.
  const combineShipments = (lists) => {
    const out = [], byKey = new Map();
    for (const s of [].concat(...lists)) {
      const key = s.challan ? `${s.challan} ${s.date}` : null;
      if (key && byKey.has(key)) {
        const prev = byKey.get(key);
        prev.cartons += s.cartons || 0;
        prev.uc      = (prev.uc || 0) + (s.uc || 0);
        prev.pk      = (prev.pk || 0) + (s.pk || 0);
        prev.pkShown = (prev.pkShown || 0) + (s.pkShown || 0);
        if (s.batchNo && prev.batchNo !== s.batchNo) prev.batchNo = [prev.batchNo, s.batchNo].filter(Boolean).join(' | ');
        if (s.poNo    && prev.poNo    !== s.poNo)    prev.poNo    = [prev.poNo, s.poNo].filter(Boolean).join(' | ');
        continue;
      }
      const copy = { ...s };
      out.push(copy);
      if (key) byKey.set(key, copy);
    }
    return out;
  };
  // Linked jobs used to be merged here, at job level, whenever both rows
  // survived the filters - regardless of which invoice they shipped on, and
  // only ever two of them. Both are wrong now: a set can hold three or four
  // jobs, and two linked jobs that went out on DIFFERENT invoices are two
  // shipments and belong on two rows. The merge happens further down instead,
  // once the rows are one-per-shipment, where the invoice is known - see
  // mergeLinkedShipmentRows, the same rule the Sale Report uses.
  // Search pass (first half): matching jobs plus their linked partners go
  // on; the partners drop again after the shipment merge below unless they
  // ended up inside a matching row.
  const hitSets = new Set(out.filter(r => r.searchHit && r.linkGroup).map(r => r.linkGroup));
  // One row per shipment: every job goes on, a shipment's row shows when any of its jobs matches.
  const merged = jrByShipment() ? out : jrByJob() ? out.filter(r => r.searchHit) : out.filter(r => r.searchHit || (r.linkGroup && hitSets.has(r.linkGroup)));
  // Merge Mill (stock group) rows that share the same delivery — same
  // group, same PO No., same Challan No. means they were all paid out by
  // one "Record Delivery" FIFO click on the group, so they're really one
  // shipment split across jobs by however much ready stock each had.
  // Unlike Linked Jobs (always exactly 2, paired up front), a group FIFO
  // delivery can touch any number of jobs, so this buckets by key instead
  // of pairing by id. Only buckets with a non-empty PO No. AND Challan No.
  // are eligible — an empty value never merges rows together.
  const dedupePipe = (vals) => [...new Set(vals.map(v => String(v || '').trim()).filter(Boolean))].join(' | ');
  const milBuckets = new Map();
  for (const r of merged) {
    if (jobsReportState.view !== 'delivery' || !r.stockGroupName || !r.poNo || !r.challan) continue;
    const key = `${r.stockGroupName} ${r.poNo} ${r.challan}`;
    if (!milBuckets.has(key)) milBuckets.set(key, []);
    milBuckets.get(key).push(r);
  }
  const milConsumed = new Set();
  const withMilMerge = [];
  for (const r of merged) {
    if (milConsumed.has(r)) continue;
    const key = (jobsReportState.view === 'delivery' && r.stockGroupName && r.poNo && r.challan) ? `${r.stockGroupName} ${r.poNo} ${r.challan}` : null;
    const bucket = key ? milBuckets.get(key) : null;
    if (bucket && bucket.length > 1) {
      bucket.forEach(b => milConsumed.add(b));
      const sorted = [...bucket].sort((a, b) => a.id - b.id);
      const latest = sorted.reduce((a, b) => (!a.createdAtRaw || (b.createdAtRaw && b.createdAtRaw > a.createdAtRaw)) ? b : a);
      withMilMerge.push({
        id: sorted[0].id,
        idDisplay: dedupePipe(sorted.map(b => b.idDisplay)),
        name: dedupePipe(sorted.map(b => b.name)),
        createdAt: latest.createdAt,
        createdAtRaw: latest.createdAtRaw,
        deliveredAt: dedupePipe(sorted.map(b => b.deliveredAt)),
        poDate: dedupePipe(sorted.map(b => b.poDate)),
        readyAt: dedupePipe(sorted.map(b => b.readyAt)),
        readyAtMs: sorted.map(b => b.readyAtMs).filter(v => v != null).sort((x, y) => x - y)[0] ?? null,
        partialReady: sorted.some(b => b.partialReady),
        readyConfirmed: sorted.every(b => b.readyConfirmed),
        client: dedupePipe(sorted.map(b => b.client)),
        poNo: sorted[0].poNo,
        batchNo: dedupePipe(sorted.map(b => b.batchNo)),
        // Same rule as the per-job row: PO Qty = what shipped, so it
        // matches deliveredQty exactly rather than pipe-joining each
        // member's own (now-shipped) figure.
        poQty: sorted.reduce((s, b) => s + (+b.deliveredQty || 0), 0),
        cartonQty: sorted.reduce((s, b) => s + (+b.cartonQty || 0), 0),
        deliveredQty: sorted.reduce((s, b) => s + (+b.deliveredQty || 0), 0),
        challan: sorted[0].challan,
        isPartial: sorted.some(b => b.isPartial),
        isLate: sorted.some(b => b.isLate),
        wastage: sorted.every(b => b.wastage == null) ? null : sorted.reduce((s, b) => s + (b.wastage || 0), 0),
        pkMiss: sorted.map(b => b.pkMiss).filter(Boolean).join(' '),
        readyQty: sorted.reduce((s, b) => s + (+b.readyQty || 0), 0),
        milQty: sorted[0].milQty,
        packets: sorted.reduce((s, b) => s + (+b.packets || 0), 0),
        // The per-delivery machinery below needs these too - without them a
        // merged MIL row read Ready 0 on every shipment and lost its "10/42" packets.
        packetsTotal: sorted.reduce((s, b) => s + (+b.packetsTotal || 0), 0),
        readyNow: sorted.reduce((s, b) => s + (+b.readyNow || 0), 0),
        readyTotalAll: sorted.reduce((s, b) => s + (+b.readyTotalAll || 0), 0),
        perUnitPk: sorted.every(b => b.perUnitPk > 0 && Math.abs(b.perUnitPk - sorted[0].perUnitPk) < 1e-12) ? sorted[0].perUnitPk : 0,
        linkGroup: null,
        paper: dedupePipe(sorted.map(b => b.paper)),
        // kg a packet across the members, weighted by their packets.
        packKg: (() => { const w = sorted.filter(b => b.packKg != null && +b.packets > 0); const pk = w.reduce((a, b) => a + (+b.packets), 0); return pk > 0 ? w.reduce((a, b) => a + (+b.packets) * b.packKg, 0) / pk : (sorted[0].packKg ?? null); })(),
        paperBatches: dedupePipe(sorted.map(b => b.paperBatches)),
        weightKg: sorted.some(b => b.weightKg != null) ? sorted.reduce((a, b) => a + (+b.weightKg || 0), 0) : null,
        extraPapers: [], fifo: null, paperParts: null, overInfo: null, pkOver: null,
        machine: dedupePipe(sorted.map(b => b.machine)),
        coatings: dedupePipe(sorted.map(b => b.coatings)),
        linkPartner: null,
        shipments: combineShipments(sorted.map(b => b.shipments)),
        stockGroupName: sorted[0].stockGroupName,
        isShadeCard: sorted.some(b => b.isShadeCard),
        searchHit: sorted.some(b => b.searchHit),
      });
    } else {
      withMilMerge.push(r);
    }
  }
  // "Sort by" picker + Asc/Desc. Default is Created Date, oldest first. Rows with no comparable
  // value (e.g. no parseable date) always sort to the bottom, whichever direction is chosen.
  if (jrByJob()) return jrSortRows(withMilMerge.map(r => jrJobRow(r, jrInRange)).filter(Boolean).filter(jrRowPassesColFilters));
  jrSortRows(withMilMerge);
  // One row per shipment, like the Sale Report: a job delivered eight times
  // reads as eight rows instead of one row of pipe-joined dates and challans.
  // Job-level figures (PO Qty, Unit Carton Qty, Wastage, Ready, Packets)
  // repeat on each of a job's rows exactly as they do there — the footer
  // counts them once per job, see renderJobsReport. A job with no
  // delivery keeps its single row.
  const numQty = (v) => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const perShipment = [];
  for (const r of withMilMerge) {
    const list = Array.isArray(r.shipments) ? r.shipments : [];
    if (list.length < 2) {
      // One shipment: this row IS the job's last delivery, and carries that
      // delivery's UC / Wastage / Packets - the same figures as the Sale
      // Report. No shipment recorded at all (moved to Delivered by hand):
      // the job's own UC and issued packets stand.
      const s = list[0];
      const sheets = !!r.sheetUnit;
      perShipment.push(s ? {
        ...r,
        jobUc: numQty(r.cartonQty),
        cartonQty: s.uc,
        packets: s.pk, packetsShown: s.pkShown, packetsUnit: s.pkUnit,
        paperParts: r.fifo ? r.fifo.forRow(s.idx) : null,
        pkOver: r.overInfo ? r.overInfo.at(s.idx) : null,
        weightKg: r.fifo ? fifoSum(r.fifo.forRow(s.idx), 'kg') : jrWeightKg(s.pk, r.packKg),
      } : {
        ...r,
        packetsShown: sheets ? (+r.packets || 0) * (r.psJob || 0) : r.packets,
        packetsUnit: sheets ? 'sheets' : 'packets',
      });
      continue;
    }
    let cumDelivered = 0;
    let shownAny = false;
    const jobUc = numQty(r.cartonQty);   // the job's own printed qty, shown beside each row's share
    list.forEach((s, i) => {
      cumDelivered += numQty(s.cartons);
      // How much of this row's Ready balance went out in the job's LATER
      // shipments - counted even when those fall outside the date filter
      // (owner, 2026-10-01): "1,010,000 · shipped", clickable to that shipment.
      const readyAsOf = Math.max(0, (+r.readyTotalAll || 0) - cumDelivered);
      const shippedLater = list.slice(i + 1).reduce((a, x) => a + numQty(x.cartons), 0);
      const nxt = list[i + 1];
      // Outside the date window: skipped, but still counted in the running
      // total so later rows' Ready-as-of stays right.
      if ((dfrom || dto) && isFinite(s.ms) && !jrInRange(s.ms)) return;
      const firstOfJob = !shownAny;
      shownAny = true;
      perShipment.push({
        firstOfJob,
        ...r,
        deliveredAt:  s.date,
        // Each PO rides ITS OWN delivery row - MIL jobs included (they
        // used to repeat the whole joined "po1 | po2" string on every row).
        poNo:         s.poNo || r.poNo,
        batchNo:      s.batchNo,
        challan:      s.challan,
        deliveredQty: s.cartons,
        poQty:        r.stockGroupName ? s.cartons : r.poQty,
        // UC, Wastage (once, on the last delivery) and Packets: this
        // delivery's own figures - the same as the Sale Report's row.
        cartonQty:    s.uc,
        wastage:      i === list.length - 1 ? r.wastage : null,   // the job's wastage, once, on its last delivery
        // Ready Qty AS OF that delivery: produced total minus everything
        // delivered up to and including this row (E-146: 24,400 − 6,000 =
        // 18,400 on the first row, then 10,900) - not today's remainder
        // repeated on every row.
        readyQty:     readyAsOf,
        readyShipped: Math.min(readyAsOf, shippedLater),
        nextShip:     nxt ? { idx: i + 1, date: nxt.date, challan: nxt.challan } : null,
        jobUc,
        packets:      s.pk,
        packetsShown: s.pkShown,
        packetsUnit:  s.pkUnit,
        paperParts:   r.fifo ? r.fifo.forRow(s.idx) : null,
        pkOver:       r.overInfo ? r.overInfo.at(s.idx) : null,
        weightKg:     r.fifo ? fifoSum(r.fifo.forRow(s.idx), 'kg') : jrWeightKg(s.pk, r.packKg),
        shipmentIndex: i,
        shipmentOfJob: list.length,
      });
    });
    // All: a job that got ready in the period, its deliveries outside it.
    if (!shownAny && isAllMode) perShipment.push(r);
  }
  if (jrByShipment()) return jrShipmentRows(perShipment);
  // Linked jobs that went out on one invoice are one shipment, so one row -
  // the same rule, and the same code, as the Sale Report. Worked out here
  // rather than when the delivery was recorded, so a delivery entered first
  // and invoiced afterwards joins up the moment the numbers match.
  return mergeLinkedShipmentRows(perShipment, JOBS_REPORT_MERGE).filter(r => r.searchHit).filter(jrRowPassesColFilters);
}
// The PO Qty of several job cards on one PO: when each carries the whole PO's qty (together they printed about that much)
// it counts once, else their own quantities are added. Used here and in the PO Register.
function poWholeQty(qtys, made) { return qtys.length > 0 && qtys.every(q => q === qtys[0]) && made <= qtys[0] * 1.3; }
// Sort by + Asc / Desc. A date column sorts by its latest date.
function jrSortRows(rows) {
  const dir = jobsReportState.sortDir === 'desc' ? -1 : 1, by = jrSortKey();
  const key = r => {
    switch (by) {
      case 'id':           return r.id;
      case 'name':         return String(r.name || '').toLowerCase();
      case 'client':       return String(r.client || '').toLowerCase();
      case 'deliveredQty': return parseFloat(String(r.deliveredQty).replace(/[^0-9.\-]/g, '')) || 0;
      case 'delivered':    return Math.max(0, ...[...String(r.deliveredAt || '').matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)].map(m => +(m[3] + m[2] + m[1]))) || null;
      case 'ready':        return r.readyAtMs != null ? r.readyAtMs : null;
      default:             return r.createdAtRaw ? +r.createdAtRaw : null;
    }
  };
  const nil = k => k === null || k === undefined || k === '';   // no value: at the bottom, whichever way it sorts
  return rows.sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (nil(ka) || nil(kb)) return nil(ka) - nil(kb);
    return dir * (typeof ka === 'string' ? ka.localeCompare(kb) : ka - kb);
  });
}
// One job, one row (owner, 2026-12-27): what belongs to the job (name, created, Printed UC, packets, paper...) once, and
// each delivery's date, P.O. No., batch, invoice and qty as a line, the first delivery on top. Delivered in a period: the
// deliveries of that period, and Wastage when the last one is among them (so each period's total counts it once).
// null = no delivery of the job is in the period.
function jrJobRow(r, inRange) {
  const num = v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const all = Array.isArray(r.shipments) ? r.shipments : [];
  const row = { ...r };
  if (r.sheetUnit) {   // Labels / Leaflets: sheets
    row.packetsUnit = 'sheets';
    row.packetsShown = r.wastage != null && all.length ? all.reduce((a, s) => a + num(s.pkShown), 0) : num(r.packets) * num(r.psJob);
  }
  if (all.length < 2) return row;
  const { dfrom, dto, mode } = jobsReportState;
  const inPeriod = s => mode !== 'delivered' || !(dfrom || dto) || !isFinite(s.ms) || inRange(s.ms);
  const list = all.filter(inPeriod).map(s => ({ s, ms: isFinite(s.ms) ? s.ms : Infinity })).sort((a, b) => a.ms - b.ms || 0).map(x => x.s);
  if (!list.length) return null;
  const lines = list.map(s => ({ id: r.id, no: all.indexOf(s) + 1, deliveredAt: s.date, poNo: s.poNo, batchNo: s.batchNo, challan: s.challan, deliveredQty: s.cartons }));
  // As one text (Excel, sorting, column search): once when all agree, else one after the other in the lines' order.
  for (const k of ['deliveredAt', 'poNo', 'batchNo', 'challan']) {
    const vals = lines.map(x => String(x[k] ?? '').trim());
    row[k] = new Set(vals).size === 1 ? vals[0] : vals.map(v => v || '—').join(' | ');
  }
  row.deliveredQty = lines.reduce((a, x) => a + num(x.deliveredQty), 0);
  if (r.stockGroupName) row.poQty = row.deliveredQty;
  if (!list.includes(all[all.length - 1])) row.wastage = null;
  if (lines.length > 1) row._dlvRows = lines;
  return row;
}
// Per shipment (owner, 2026-12-27): the invoice number is the shipment. Same invoice = one row with all its jobs, also
// when the P.O. Nos. differ; the same PO on another invoice is another row. Another product keeps a row of its own. No
// invoice number yet: the same P.O. No. on the same day is one shipment. With neither, and a job not delivered yet (All),
// they stay as they are. Linked jobs on one invoice are one row, as in the other sorts. In the order they went out.
function jrShipmentRows(rows) {
  const norm = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
  // The delivery's own P.O. No.; null when a row stands for several (a job with no delivery list of its own).
  const poOf = r => {
    const own = r.shipmentIndex != null ? (r.shipments || [])[r.shipmentIndex] : (r.shipments || []).length === 1 ? r.shipments[0] : null;
    if (own) return norm(own.poNo);
    const pos = [...new Set(String(r.poNo || '').split('|').map(norm).filter(x => x && x !== '—'))];
    return pos.length > 1 ? null : pos[0] || '';
  };
  const groups = new Map(), rest = [];
  for (const r of rows) {
    const po = poOf(r), inv = invoiceMatchKey(r.challan);
    if (!inv && !(po && r.deliveredAt)) { rest.push(r); continue; }
    const key = [r.client, r.stockGroupName || r.name, inv ? 'inv ' + inv : `po ${po} day ${r.deliveredAt}`, r.isShadeCard ? 'shade' : ''].map(norm).join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...r, ownPo: po, poNo: po === '' ? '' : r.poNo });
  }
  // Every job card of each PO and product, also those not on the rows (outside the dates, still in production).
  const cardKey = (client, name, po, shade) => [client, name, po, shade ? 'shade' : ''].map(norm).join('|');
  const cards = new Map();
  for (const j of jobs) {
    if (!j || j.deleted_at || j.stock_group_name) continue;
    for (const po of new Set([j.ref, ...(Array.isArray(j.deliveries) ? j.deliveries : []).map(d => d && d.po_no)].map(norm).filter(Boolean))) {
      const key = cardKey(j.client, j.name, po, j.is_shade_card);
      if (!cards.has(key)) cards.set(key, []);
      cards.get(key).push(j);
    }
  }
  const list = [], singles = [...rest];
  for (const g0 of groups.values()) {
    // Over / under / partial are each P.O. No.'s own, so before the rows join.
    const g = g0.map(r => r.ownPo ? jrPoState(r, cards.get(cardKey(r.client, r.name, r.ownPo, r.isShadeCard)) || []) : r);
    (g.length > 1 ? list : singles).push(g.length > 1 ? jrMergeShipmentRows(g) : g[0]);
  }
  const cmp = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });
  const out = jrSortRows([...list, ...mergeLinkedShipmentRows(singles, JOBS_REPORT_MERGE)].filter(r => r.searchHit).filter(jrRowPassesColFilters)
    .sort((a, b) => (jobsReportState.sortDir === 'desc' ? -1 : 1) * cmp(a.challan, b.challan) || cmp(a.poNo, b.poNo) || cmp(a.name, b.name)));
  // One tick box per job, on its first row.
  const seen = new Set();
  return out.map(r => { const first = !seen.has(r.id); seen.add(r.id); return { ...r, firstOfJob: first }; });
}
// A PO made as several job cards: over / under / partial are the PO's, counted on all of them.
function jrPoState(r, cards) {
  if (cards.length < 2) return r;
  const num = v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const qtys = cards.map(j => num(j.qty));
  const want = poWholeQty(qtys, cards.reduce((a, j) => a + num(j.cartonqty), 0)) ? qtys[0] : qtys.reduce((a, q) => a + q, 0);
  const norm = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
  const po = r.ownPo;
  const got = cards.reduce((a, j) => a + (Array.isArray(j.deliveries) ? j.deliveries : [])
    .filter(d => d && norm(d.po_no || j.ref) === po).reduce((x, d) => x + num(d.cartons), 0), 0);
  const closed = cards.every(j => isDone(j));
  const isPartial = !closed && got > 0 && !(want > 0 && got >= want);
  return { ...r, ...tolState({ client: r.client, qty: String(want) }, got, closed), isPartial };
}
// Colors and Plates share one column on screen (owner, 2026-12-27): "2+1 / 2+1"; a shipment of several jobs, a line for each pair.
function jrColorPlatesText(r) { return r.colors || r.plates ? `${r.colors || '—'} / ${r.plates || '—'}` : ''; }
// A shipment of several jobs: every job's own figures, a line each in job number order, so the lines of all the columns
// sit beside their Job ID (owner, 2026-12-27). These are the jobs' own rows; null when the row is one job.
function jrJobRows(rows) {
  const by = new Map();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) by.set(r.id, [...(by.get(r.id) || []), r]);
  return by.size > 1 ? [...by.values()].map(g => g.length > 1 ? jrMergeShipmentRows(g) : g[0]) : null;
}
// The lines. A job with something written under its packets (2nd paper, Unmatched) takes that room in every column.
function jrJobLinesHtml(r, cell, print) {
  const lh = print ? 13 : 18;
  return (r._jobRows || r._dlvRows).map(x => {
    const v = cell(x), n = 1 + (x.pkMiss ? 1 : 0) + (Array.isArray(x.paperParts) ? 1 : 0);
    return `<div style="white-space:nowrap;line-height:${lh}px;height:${lh * n}px;"${print ? '' : ` title="E-${x.id}${x.no ? ', delivery ' + x.no : ''}"`}>${v === '' || v == null ? '—' : v}</div>`;
  }).join('');
}
// A quantity: always a line per job, then the shipment's total (owner, 2026-12-27). own = the cell when the row is one job.
function jrJobQtyHtml(r, cell, own, print, total, perDelivery) {
  return r._jobRows || (perDelivery && r._dlvRows) ? jrJobLinesHtml(r, cell, print) + `<div style="border-top:1px solid currentColor;margin-top:2px;font-weight:700;white-space:nowrap;" title="Total">${total}</div>` : own;
}
// Printed UC is the job card's own figure on every shipment of the job, never a part of it (owner, 2026-12-27: E-783 reads
// 19,750 as its card does, not the 10,200 of one delivery). So a job counts once in the totals.
function jrPrintedUc(r) {
  if (r._jobRows) return r._jobRows.reduce((a, x) => a + (+jrPrintedUc(x) || 0), 0);
  const uc = +r.jobUc || 0, times = !r.poRow && r._merged && new Set(r._merged).size === 1 ? r._merged.length : 1;   // one job twice on an invoice
  return uc > 0 ? uc / times : r.cartonQty;
}
function jrPacketsTotalText(r, fmt) {
  const sum = f => Math.round(r._jobRows.reduce((a, x) => a + f(x), 0) * 100) / 100;
  return r._jobRows.every(x => x.packetsUnit === 'sheets') ? fmt(sum(x => (+x.packetsShown || 0) + jrExtraTotalSheets(x))) + ' sheets'
    : fmt(sum(x => (+x.packets || 0) + jrExtraTotalPackets(x)));
}
// A text (date, machine...): once when the jobs (or the job's deliveries) agree, else a line each.
function jrJobTextHtml(r, get, own, print) {
  const vals = r._jobRows || r._dlvRows ? (r._jobRows || r._dlvRows).map(x => String(get(x) ?? '').trim()) : [];
  return new Set(vals).size > 1 ? jrJobLinesHtml(r, x => esc(String(get(x) ?? '').trim()), print) : esc(own);
}
const jrReadyNow = r => r.readyNow != null ? r.readyNow : r.readyQty;
// Delivered: each job's, then the shipment's total.
function jrDeliveredHtml(r, fmt, print) {
  const own = jrQtyText(r.deliveredQty, fmt) + ((r.isShadeCard && r.deliveredQty !== '') ? ' copies' : '');
  return jrJobQtyHtml(r, x => jrQtyText(x.deliveredQty, fmt), own, print, own, true);
}
// The rows of one shipment as one row. A delivery's figures (delivered, printed UC, wastage, packets, weight) add up;
// a job's own (PO Qty, Ready, its whole printed UC) count once per job.
function jrMergeShipmentRows(g) {
  // In the order the deliveries went, so the dates and the invoices read in the same order.
  const dayOf = r => { const m = String(r.deliveredAt || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? +(m[3] + m[2] + m[1]) : 0; };
  g = [...g].sort((a, b) => dayOf(a) - dayOf(b) || a.id - b.id);
  const num = v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const blank = v => v === null || v === undefined || v === '';
  const jobRows = [...new Map(g.map(r => [r.id, r])).values()].sort((a, b) => a.id - b.id);   // one row per job
  const newest = jobRows[jobRows.length - 1];
  const list = k => [...new Set(g.flatMap(r => String(r[k] ?? '').split('|')).map(v => v.trim()).filter(Boolean))].join(' | ');
  const sum = k => g.every(r => blank(r[k])) ? g[0][k] : g.reduce((a, r) => a + num(r[k]), 0);
  const some = k => g.some(r => r[k]);
  const readyOf = r => num(r.readyNow != null ? r.readyNow : r.readyQty);
  const ucOf = r => num(r.jobUc != null ? r.jobUc : r.cartonQty);
  const out = { ...newest, poRow: true };
  for (const k of ['deliveredAt', 'poDate', 'readyAt', 'batchNo', 'challan', 'paper', 'paperBatches', 'machine', 'coatings', 'colors', 'plates']) out[k] = list(k);
  for (const k of ['deliveredQty', 'cartonQty', 'wastage', 'packets', 'weightKg']) out[k] = sum(k);
  for (const k of ['searchHit', 'isPartial', 'isLate', 'partialReady']) out[k] = some(k);
  // Every P.O. No. of the shipment, once each however it was typed.
  out.poNo = [...new Map(g.flatMap(r => String(r.poNo ?? '').split('|')).map(v => v.trim()).filter(v => v && v !== '—').map(v => [v.toLowerCase(), v])).values()].join(' | ');
  out.delivState = [...new Set(g.map(r => r.delivState).filter(Boolean))].join(' ');
  out.delivTip = [...new Set(g.map(r => r.delivTip).filter(Boolean))].join(' | ');
  out.challan = [...new Map(g.map(r => [invoiceMatchKey(r.challan), r.challan])).values()].join(' | ');   // one invoice, however it was typed
  out._jobRows = jrJobRows(g);
  out._ships = g.map(r => `${r.id}-${r.shipmentIndex || 0}`);
  out.idDisplay = jobRows.map(r => 'E-' + r.id).join(' ');
  out.readyConfirmed = jobRows.every(r => r.readyConfirmed);
  out.readyAtMs = jobRows.map(r => r.readyAtMs).filter(v => v != null).sort((a, b) => a - b)[0] ?? null;
  if (g.some(r => r.jobUc != null)) out.jobUc = jobRows.reduce((a, r) => a + ucOf(r), 0);
  out.readyNow = out.readyQty = jobRows.reduce((a, r) => a + readyOf(r), 0);   // what is on the shelf now
  out.readyShipped = 0; out.nextShip = null;
  // PO Qty: a MIL product's is what shipped; else the job cards' (poWholeQty).
  const qtys = jobRows.map(r => num(r.poQty));
  if (!newest.stockGroupName) for (const po of new Set(jobRows.map(r => r.ownPo))) {   // each P.O. No. by itself
    const at = jobRows.map((r, i) => i).filter(i => jobRows[i].ownPo === po);
    if (at.length > 1 && poWholeQty(at.map(i => qtys[i]), at.reduce((a, i) => a + ucOf(jobRows[i]), 0))) at.slice(1).forEach(i => { qtys[i] = 0; });
  }
  if (newest.stockGroupName) out.poQty = out.deliveredQty;
  else if (jobRows.length > 1) out.poQty = qtys.reduce((a, q) => a + q, 0);
  // Packets, or sheets for Labels / Leaflets; each paper's share when a job has a 2nd / 3rd paper.
  const sheets = g.every(r => r.packetsUnit === 'sheets');
  out.packetsUnit = sheets ? 'sheets' : 'packets';
  out.packetsShown = sheets ? sum('packetsShown') : out.packets;
  out.paperParts = null;
  if (g.some(r => Array.isArray(r.paperParts))) {
    const by = new Map();
    for (const x of g.flatMap(r => Array.isArray(r.paperParts) ? r.paperParts : [{ label: '1st', amt: num(r.packetsShown ?? r.packets), packets: num(r.packets), kg: r.weightKg }])) {
      const p = by.get(x.label);
      if (!p) by.set(x.label, { ...x });
      else { p.amt += num(x.amt); p.packets += num(x.packets); if (x.kg != null) p.kg = (p.kg || 0) + x.kg; }
    }
    out.paperParts = [...by.values()].sort((a, b) => a.label.localeCompare(b.label));
  }
  out.extraPapers = [...new Map(jobRows.flatMap(r => r.extraPapers || []).map(e => [e.label + '|' + e.paper, e])).values()];
  out.pkOver = jobRows.length === 1 ? (g.map(r => r.pkOver).filter(Boolean).pop() || null) : null;
  out.pkMiss = jobRows.map(r => r.pkMiss).filter(Boolean).join(' ');
  if (jobRows.some(r => r.packKg !== newest.packKg)) out.packKg = null;
  out.fifo = null; out.overInfo = null; out.linkGroup = null; out.linkPartner = null;
  out.shipmentIndex = 0; out.shipmentOfJob = undefined; out.firstOfJob = true;
  if (jobRows.length > 1) {
    out._merged = jobRows.map(r => r.id);
    out._parts = { poQty: qtys, readyNow: jobRows.map(readyOf) };
  }
  return out;
}
// The Jobs Report's own quantity columns. Everything not named here follows
// the general rule: shown once when the members agree, space-separated when
// they do not.
// Weight of packets consumed: packets x kg a packet (blank when the paper's size / GSM is unknown).
function jrWeightKg(packets, packKg) { const p = +packets || 0; return (p > 0 && packKg != null && packKg > 0) ? p * packKg : null; }
// A job's 2nd / 3rd paper (job card): its packets, sheets and kg a packet - read fresh every
// time, so a paper added to the job later shows straight away.
function jrExtraPapers(j) {
  const p = (j && j.particulars) || {};
  const out = [];
  for (const [key, label] of [['secondary_paper', '2nd'], ['third_paper', '3rd']]) {
    const x = p[key];
    const packets = x && typeof x === 'object' ? parseFloat(x.packets) || 0 : 0;
    if (!(packets > 0)) continue;
    const it = x.inventory_item_id ? inventoryAll.find(i => Number(i.id) === Number(x.inventory_item_id)) : null;
    const ps = packetSize(it ? it.paper_type : '') || 100;
    const cutM = String(x.sheet_cut || '1/1').match(/1\s*\/\s*(\d+)/), cut = cutM ? Math.max(1, +cutM[1]) : 1;
    out.push({ label, packets, sheets: packets * ps, ps, cut, offcut: !!(it && it.is_offcut), packKg: it ? packWeightKg(it.paper_type, it.size, it.gsm) : null,
      paper: it ? `${it.paper_type}${it.size ? ' ' + it.size : ''}${it.gsm ? ' ' + it.gsm + 'gsm' : ''}` : '',
      type: it ? it.paper_type || '' : '', size: it ? it.size || '' : '', gsm: it ? (it.gsm == null ? '' : String(it.gsm)) : '' });
  }
  return out;
}
// The 1st paper's own packets: the card's Quantity of Packets and Sheets Qty are the total of every paper, so the 2nd /
// 3rd paper's come off it, as the job card shows them (E-1665: 56 = 34 + 22; it read 1st 56 + 2nd 22 = 78).
function jrMainPackets(total, extras) { return Math.max(0, +((+total || 0) - extras.reduce((a, e) => a + e.packets, 0)).toFixed(4)); }
function jrMainSheets(total, extras) { return Math.max(0, (+total || 0) - Math.round(extras.reduce((a, e) => a + e.sheets * (e.cut || 1), 0))); }
// A job's papers split FIFO over its deliveries (owner, 2026-11-10). Each paper's job card amount
// (packets; sheets - printed pieces - for labels / leaflets) in order 1st, 2nd, 3rd; a delivery's
// total is the papers' sum shared by its UC, taken from the 1st paper until it is used up, then
// the 2nd... (beyond the last paper's amount it stays on the last). null for a one-paper job.
function jobPaperFifo(j, F, mainPackKg) {
  const extras = jrExtraPapers(j);
  if (!extras.length || !F) return null;
  const inv = j.inventory_item_id ? inventoryAll.find(i => Number(i.id) === Number(j.inventory_item_id)) : null;
  const su = !!F.sheetUnit, ps = F.psJob || 100, cut = F.cutPieces || 1;
  const jobSheets = parseFloat(String(j.sheets || '').replace(/[^0-9.]/g, '')) || 0;
  const mainPk = jrMainPackets(F.packets, extras);
  const papers = [{ label: '1st', offcut: !!(inv && inv.is_offcut), amt: su ? (jobSheets > 0 ? jrMainSheets(jobSheets, extras) : mainPk * ps * cut) : mainPk, perPk: su ? ps * cut : 1, ps, packKg: mainPackKg }]
    .concat(extras.map(e => ({ label: e.label, offcut: e.offcut, amt: su ? e.packets * e.ps * (e.cut || 1) : e.packets, perPk: su ? e.ps * (e.cut || 1) : 1, ps: e.ps, packKg: e.packKg })));
  const J = papers.reduce((a, x) => a + x.amt, 0);
  const rows = Array.isArray(F.rows) ? F.rows : [];
  const ucOf = r => +(r && r.cartonQty) || 0;
  const jobUC = F.cartonQtyNum > 0 ? F.cartonQtyNum : rows.reduce((a, r) => a + ucOf(r), 0);
  const Ts = rows.map(r => jobUC > 0 ? J * ucOf(r) / jobUC : (rows.length ? J / rows.length : 0));
  const split = (start, T) => {
    let pos = 0;
    return papers.map((x, i) => {
      const lo = pos, hi = pos + x.amt; pos = hi;
      const a = Math.max(lo, start), b = i === papers.length - 1 ? start + T : Math.min(hi, start + T);
      const amt = Math.max(0, b - a), packets = x.perPk > 0 ? amt / x.perPk : 0;
      return { label: x.label, offcut: x.offcut, amt, packets, ps: x.ps, packKg: x.packKg, kg: x.packKg != null ? packets * x.packKg : null };
    });
  };
  return { J, jobUC, sheetUnit: su, Ts, perUc: jobUC > 0 ? J / jobUC : 0,
    forRow: idx => split(Ts.slice(0, idx).reduce((a, v) => a + v, 0), Ts[idx] || 0),
    whole: () => split(0, J) };
}
// Over the job card (owner, 2026-11-10): the job's deliveries, in order, counted against its job
// card total - packets, or sheets for labels / leaflets; every paper for a 2 / 3-paper job. A
// delivery is flagged when the running total up to it passes the job card's.
function jobPacketsOver(j, F, fifo) {
  if (!F || !Array.isArray(F.rows) || !F.rows.length) return null;
  const su = !!F.sheetUnit, ps = F.psJob || 100, cut = F.cutPieces || 1;
  const jobSheets = parseFloat(String(j.sheets || '').replace(/[^0-9.]/g, '')) || 0;
  const J = fifo ? fifo.J : (su ? (jobSheets > 0 ? jobSheets : (+F.packets || 0) * ps * cut) : (+F.packets || 0));
  if (!(J > 0)) return null;
  const amts = fifo ? fifo.Ts : F.rows.map(r => +(su ? r.packetsShown : r.packets) || 0);
  let cum = 0;
  const cumEnd = amts.map(a => (cum += a));
  const tol = Math.max(0.005, J * 1e-6);
  return { J, unit: su ? 'sheets' : 'packets', cumEnd, at: idx => (idx >= 0 && cumEnd[idx] > J + tol) ? { J, cum: cumEnd[idx], unit: su ? 'sheets' : 'packets' } : null };
}
// The orange sign beside the figure.
function pkOverMarkHtml(o) {
  if (!o) return '';
  const n = v => (Math.round(v * 100) / 100).toLocaleString('en-IN');
  return warnMarkHtml(`More than the job card: the deliveries up to here count ${n(o.cum)} ${o.unit}, the job card has ${n(o.J)}. Check the figure typed.`);
}
function warnMarkHtml(tip) {
  return `<span title="${esc(tip)}" style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:#f59e0b;color:#fff;font-size:11px;font-weight:900;cursor:help;flex:0 0 auto;margin-right:4px;">!</span>`;
}
const fifoSum = (parts, k) => { const v = (parts || []).map(x => x[k]).filter(x => x !== null && x !== undefined); return v.length ? v.reduce((a, x) => a + x, 0) : null; };
// The Packets cell: the total, and with a 2nd / 3rd paper each paper below it in green.
function jrPacketsCellHtml(r, fmt) {
  if (r.pkMiss) return warnMarkHtml(r.pkMiss) + jrPacketsCellInner(r, fmt) + `<span class="jr-note" title="${esc(r.pkMiss)}">Unmatched</span>`;
  return (r._merged ? '' : pkOverMarkHtml(r.pkOver)) + jrPacketsCellInner(r, fmt);
}
// The Jobs Report's own figures for a job (owner, 2026-12-26). Fully delivered:
//   waste   = printed UC - total delivered UC (null before that: the rest can still ship);
//   figures = jobShipmentFigures with the job card's own packets / sheets on the deliveries, shared by their UC so the
//             rows add up to the card - one delivery carries the card's figure. A partial job keeps the delivery's share.
//   miss    = '' or why the card's packets do not match the UC delivered (with its wastage): packets x packet size x
//             cut x ups against that UC. A job topped up, or whose 2nd / 3rd paper is a part of its own, matches either way.
function jrJobCardFigures(j, F) {
  const num = v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const delivered = F.deliveredTotal || num(j.delqty);
  const done = delivered > 0 && ((j.stage_index || 0) >= 7 || F.closed) && !isCartonsLeft(j);
  if (!done) return { waste: null, figures: F, miss: '' };
  const printed = F.cartonQtyNum > 0 ? F.cartonQtyNum : 0;
  const waste = printed ? printed - delivered : null;
  // The last delivery takes what is left of the printed UC.
  const last = F.rows.length - 1;
  let ucs = F.rows.map((r, i) => i === last && !r.ucTyped
    ? Math.max(r.cartons, printed - F.rows.reduce((a, x, k) => a + (k === last ? 0 : x.cartonQty), 0)) : r.cartonQty);
  const ucSum = ucs.reduce((a, v) => a + v, 0);
  const cardSheets = num(j.sheets), perPacket = F.psJob * F.cutPieces;
  const mainSheets = F.sheetUnit && cardSheets > 0 ? cardSheets : F.packets * perPacket;
  let figures = F;
  if (F.packets > 0 && F.rows.length) {
    if (!(ucSum > 0) || ucs.some(v => v < 0)) ucs = F.rows.map(r => r.cartons);
    const total = ucs.reduce((a, v) => a + v, 0);
    const rows = F.rows.map((r, i) => {
      const share = total > 0 ? ucs[i] / total : 1 / F.rows.length, packets = F.packets * share;
      return { ...r, cartonQty: ucs[i], packets, packetsShown: F.sheetUnit ? mainSheets * share : packets };
    });
    figures = { ...F, rows, cartonQtyNum: total };
  }
  let miss = '';
  if (mainSheets > 0 && perPacket > 0 && F.upsNum > 0) {
    const uc = Math.max(F.rows.length ? ucSum : printed, delivered);
    const extras = jrExtraPapers(j), extra = extras.reduce((a, e) => a + e.sheets * e.cut, 0);
    const main = F.sheetUnit && cardSheets > 0 ? jrMainSheets(cardSheets, extras) : jrMainPackets(F.packets, extras) * perPacket;
    const topup = packetTopupsApproved(j).reduce((a, t) => a + num(t.qty), 0) * perPacket;
    const made = [main + extra, main, main + extra + topup, main + topup].map(v => v * F.upsNum);
    const tol = Math.max(1, perPacket * 0.05) * F.upsNum;   // a packets figure rounded on the card is no mismatch
    if (made.every(m => Math.abs(m - uc) > tol)) {
      const n = v => (Math.round(v * 100) / 100).toLocaleString();
      miss = `Unmatched with the delivered UC: E-${j.id}'s job card has ${n(F.packets)} packets = ${n(made[0])} UC, but ${n(delivered)} delivered${uc > delivered ? ` + ${n(uc - delivered)} wastage` : ''} = ${n(uc)} UC${extras.length ? '' : ` (${n(uc / F.upsNum / perPacket)} packets)`}. Check the job card.`;
    }
  }
  return { waste, figures, miss };
}
// What the Delivered Qty says beside its number, in words (owner, 2026-12-26: no yellow rows, no coloured numbers).
const JR_DELIV_NOTES = { over: 'Above tolerance', under: 'Below tolerance' };
function jrDelivNotes(r) {
  const out = String(r.delivState || '').split(' ').map(k => JR_DELIV_NOTES[k]).filter(Boolean);
  if (r.isPartial) out.push('Partial');
  return [...new Set(out)];
}
const jrQtyText = (v, fmt) => (v !== '' && v != null && Number.isFinite(+v)) ? fmt(+v) : esc(v);
const jrNotesHtml = list => list.map(t => `<span class="jr-note">${t}</span>`).join('');
// "Late" under the delivered date - delivered (or, a partial job, still owing) after the deadline.
const jrLateHtml = r => r.isLate && r.deliveredAt ? jrNotesHtml(['Late']) : '';
function jrPacketsCellInner(r, fmt) {
  const parts = Array.isArray(r.paperParts) ? r.paperParts : null;
  const sheetsUnit = r.packetsUnit === 'sheets';
  if (!parts) return sheetsUnit ? `${fmt(r.packetsShown)} sheets <span style="font-weight:500;font-size:10px;color:var(--text2);">(${fmt(r.packets)} pkts)</span>` : fmt(r.packets);
  const r2 = v => Math.round(v * 100) / 100, k = sheetsUnit ? 'amt' : 'packets';
  const line = `<div style="font-size:10.5px;font-weight:600;white-space:nowrap;">${parts.map(x => `<span style="color:${x.offcut ? '#0891b2' : '#15803d'};">${x.label} ${fmt(r2(x[k]))}</span>`).join(' + ')}</div>`;
  return `${fmt(r2(fifoSum(parts, k) || 0))}${sheetsUnit ? ' sheets' : ''}${line}`;
}
// The same as plain text (print / Excel note).
// What the 2nd / 3rd paper adds to the row's main-paper figure (for the totals and Excel).
function jrExtraTotalPackets(r) { return Array.isArray(r.paperParts) ? (fifoSum(r.paperParts, 'packets') || 0) - (+r.packets || 0) : 0; }
function jrExtraTotalSheets(r) { return Array.isArray(r.paperParts) ? (fifoSum(r.paperParts, 'amt') || 0) - (+r.packetsShown || 0) : 0; }
const JOBS_REPORT_MERGE = {
  additive: ['deliveredQty', 'cartonQty', 'jobUc', 'poQty', 'wastage', 'readyQty', 'readyShipped', 'readyNow', 'packets', 'packetsShown', 'packetsTotal', 'milQty', 'weightKg'],
  // (2nd / 3rd paper: a merged linked row keeps the first job's extras - linked jobs are separate cards.)
  amount: [],
};

// Ready Qty "shipped" click: scroll to the job's next shipment row in this
// report and flash it. If the date filter keeps that shipment out of the
// list, say when and on which invoice it went.
function jrGoToShipment(jobId, idx) {
  const tr = document.querySelector(`#jr-content tr[data-jr-ship~="${jobId}-${idx}"]`);
  if (tr) {
    tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const prev = tr.style.background;
    tr.style.transition = 'background 0.3s';
    tr.style.background = '#fde68a';
    setTimeout(() => { tr.style.background = prev; }, 1600);
    return;
  }
  const j = (typeof jobs !== 'undefined' ? jobs : []).find(x => x.id === jobId);
  const d = j && Array.isArray(j.deliveries) ? j.deliveries[idx] : null;
  if (!d) { notify('That shipment could not be found.'); return; }
  const inv = deliveryChallanText(d);
  notify(`E-${jobId}: ${(parseFloat(d.cartons) || 0).toLocaleString()} shipped on ${fmtDMY(d.date)}${inv ? ' · invoice ' + inv : ''} - outside the date filter, so not in this list.`);
}
function renderJobsReport() {
  const rows = buildJobsReportRows();
  const el = document.getElementById('jr-content');
  if (!el) return;
  for (const id of ['jr-chips-slot', 'jr-count']) { const x = document.getElementById(id); if (x) x.innerHTML = ''; }
  // Drop any selected ids that fell out of the current filter window.
  for (const id of [...jobsReportSel]) {
    if (!rows.find(r => r.id === id)) jobsReportSel.delete(id);
  }
  // A MIL product with old shipments but none in the app yet: still the table, the old ones as its rows
  // (owner, 2026-11-18). Only with no old shipments either does the empty message show.
  const old0 = jrMilOldShipment();
  if (!rows.length && !(old0 && old0.list.length)) {
    const oldHtml = old0 ? `<div style="margin-top:8px;">${old0.list.map((q, k) => `<div style="font-size:13px;color:#b91c1c;font-weight:700;margin-bottom:4px;${old0.canEdit ? 'cursor:pointer;' : ''}"${old0.canEdit ? ` onclick="jrEditMilOldShipment(${k})" title="Click to change it"` : ''}>Old shipment${old0.list.length > 1 ? ' ' + (k + 1) : ''}: ${(+q).toLocaleString()} cartons${old0.canEdit ? ' ' + OLD_SHIP_DEL_BTN(k) : ''}</div>`).join('')}${old0.canEdit ? `<button class="btn btn-sm bf-main" style="font-weight:700;margin-top:4px;" onclick="jrEditMilOldShipment()">+ Old Shipment</button>` : ''}</div>` : '';
    el.innerHTML = `<div id="jr-bulk-bar" class="bulk-actions" style="display:none;"></div>
      ${reportEmptyHtml('jobs', `No ${jrModeWord()} jobs match these filters.`)}${oldHtml}`;
    return;
  }
  const fmt = n => !n && n !== 0 ? '' : (Number.isInteger(+n) ? (+n).toLocaleString() : (+n).toFixed(2));
  const td  = 'style="padding:8px 10px;"';
  const tdR = 'style="padding:8px 10px;text-align:right;"';
  const tdN = 'style="padding:8px 10px;white-space:nowrap;"';
  // Linked-Jobs / MIL merges pipe-join Delivered, PO No., Batch No., and
  // Challan No. into one string (e.g. multiple partial-delivery dates, or
  // two jobs' PO numbers). Without a cap these stretch the whole row into
  // one long horizontally-scrolling line — wrap onto their own lines at a
  // smaller size instead. maxW lets Delivered/PO No. run a bit wider than
  // Batch No./Challan No., which tend to hold shorter values.
  // PO / batch / invoice numbers and dates break between two of them, never inside one (owner, 2026-12-27).
  const wrapTd = (maxW) => `style="padding:8px 10px;max-width:${maxW}px;white-space:normal;word-break:normal;overflow-wrap:break-word;font-size:11.5px;line-height:1.5;"`;
  // Column totals for the footer — matches the inventory report's bottom
  // summary row. Job ID column doubles as the count ("N jobs"). Wastage is
  // null on rows where it can't be computed (no carton/delivered qty); skip
  // those instead of treating them as 0.
  const milMode = !!jobsReportState.milOnly;
  // Mil Qty is a GROUP total repeated on every job-row that belongs to
  // that group (same rule as the Mil Qty cell itself) — summing it per
  // row like every other column would triple-count a group with 3 job
  // rows. Count each distinct group's Mil Qty exactly once instead.
  const seenMilGroups = new Set();
  // Rows are per shipment now, so anything counting jobs counts distinct ids.
  const jobCount = jrJobCount(rows);
  // A job split across shipments now occupies one row per shipment. Only
  // Delivered Qty is genuinely per-shipment; PO Qty, Unit Carton Qty,
  // Wastage, Ready and Packets are job-level figures repeated on each of
  // that job's rows, so they're counted on its first row only — otherwise a
  // job delivered eight times would multiply them eightfold.
  const seenJobsForTotals = new Set();
  const numCell = (v) => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const totals = rows.reduce((a, r) => {
    const memberIds = r._merged || [r.id];
    const fresh = memberIds.map((id, i) => i).filter(i => !seenJobsForTotals.has(memberIds[i]));
    const freshIds = new Set(fresh.map(i => memberIds[i]));
    memberIds.forEach(id => seenJobsForTotals.add(id));
    const once = (v, key) => {
      if (!fresh.length) return 0;
      const p = key && r._parts && r._parts[key];
      if (!p || !r._merged) return +v || 0;
      return fresh.reduce((sum, i) => sum + (+p[i] || 0), 0);
    };
    let milQtyAdd = 0;
    if (r.milQty != null) {
      const gk = r.stockGroupName || `row-${r.id}`;
      if (!seenMilGroups.has(gk)) { seenMilGroups.add(gk); milQtyAdd = +r.milQty || 0; }
    }
    // A MIL row's poQty can be a pipe-joined "10000 | 15000" display
    // string (multi-shipment) — +r.poQty would parse as NaN, so total
    // off the numeric deliveredQty instead (same figure, single number).
    // That one IS per-shipment, so it isn't counted once-per-job.
    const poQtyAdd = r.stockGroupName ? (+r.deliveredQty || 0) : once(r.poQty, 'poQty');
    return {
      poQty:        a.poQty        + poQtyAdd,
      milQty:       a.milQty       + milQtyAdd,
      // Printed UC is the job card's, once per job. Packets are PER SHIPMENT (the Sale Report's figures), so every row adds.
      cartonQty:    a.cartonQty    + (r._jobRows ? r._jobRows.filter(x => freshIds.has(x.id)).reduce((t, x) => t + numCell(jrPrintedUc(x)), 0) : fresh.length ? numCell(jrPrintedUc(r)) : 0),
      deliveredQty: a.deliveredQty + (+r.deliveredQty || 0),
      // Wastage sits on one row per job, its last delivery: a plain sum.
      wastage:      a.wastage      + (+r.wastage || 0),
      // Per-shipment rows carry the HISTORIC remainder; the footer wants
      // what is on the shelf now, counted once per job.
      readyQty:     a.readyQty     + once(r.readyNow != null ? r.readyNow : r.readyQty, 'readyNow'),
      // The "shipped" Ready figures the rows show, added up as shown (owner,
      // 2026-10-01) - printed in green beside the on-the-shelf total.
      readyShipped: a.readyShipped + ((+r.readyQty > 0 && +r.readyShipped > 0 && r.nextShip && !r._merged) ? +r.readyShipped : 0),
      // Packets and sheets are different units - never added together; a
      // sheet row's packets are kept apart, for reference.
      packets:       a.packets       + (r.packetsUnit === 'sheets' ? 0 : numCell(r.packets) + jrExtraTotalPackets(r)),
      sheetsCount:   a.sheetsCount   + (r.packetsUnit === 'sheets' ? numCell(r.packetsShown) + jrExtraTotalSheets(r) : 0),
      sheetsPackets: a.sheetsPackets + (r.packetsUnit === 'sheets' ? numCell(r.packets) + jrExtraTotalPackets(r) : 0),
      weightKg:      a.weightKg      + (+r.weightKg || 0),
    };
  }, { poQty: 0, milQty: 0, cartonQty: 0, deliveredQty: 0, wastage: 0, readyQty: 0, readyShipped: 0, packets: 0, sheetsCount: 0, sheetsPackets: 0, weightKg: 0 });
  const fmtKg = v => (v == null || !(+v > 0)) ? '—' : (+v).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' kg';
  const tbody = rows.map(r => {
    // Wastage = printed UC - total delivered UC, once the job is fully delivered. Plain bold: a tracking number,
    // not a good / bad sign. Ready Qty is its own column, never folded into it.
    const wastageCell = `<td style="padding:8px 10px;text-align:right;font-weight:600;"${r.wastage == null ? ' title="Shows once the job is fully delivered"' : ''}>${jrJobQtyHtml(r, x => x.wastage == null ? '—' : fmt(x.wastage), r.wastage == null ? '—' : fmt(r.wastage), false, r.wastage == null ? '—' : fmt(r.wastage))}</td>`;
    // A Ready balance that LATER shipments took out reads "shipped" (all of
    // it) or "X shipped" (part) - also when those shipments fall outside the
    // date filter - and a click jumps to the next shipment of the job.
    const readyCell = (() => {
      const v = +r.readyQty || 0, shipped = +r.readyShipped || 0;
      if (v > 0 && shipped > 0 && r.nextShip && !r._merged) {
        const all = shipped >= v - 0.5;
        const nxt = r.nextShip;
        return `<td style="padding:8px 10px;text-align:right;white-space:nowrap;">
          <span onclick="event.stopPropagation(); jrGoToShipment(${r.id}, ${nxt.idx})" title="Shipped later - next shipment ${esc(nxt.date || '')}${nxt.challan ? ', invoice ' + esc(nxt.challan) : ''}. Click to go to it."
            style="cursor:pointer;font-weight:600;color:${all ? 'var(--text2)' : '#166534'};text-decoration:underline;text-underline-offset:2px;">${fmt(v)}</span>
          <span style="font-size:10px;font-weight:700;color:#166534;background:#dcfce7;padding:1px 6px;border-radius:999px;margin-left:4px;">${all ? 'shipped' : fmt(shipped) + ' shipped'}</span></td>`;
      }
      return `<td style="padding:8px 10px;text-align:right;font-weight:600;color:${v > 0 ? '#166534' : 'var(--text2)'};">${jrJobQtyHtml(r, x => +jrReadyNow(x) > 0 ? fmt(jrReadyNow(x)) : '<span style="color:var(--text2);">0</span>', fmt(r.readyQty), false, fmt(r.readyQty))}</td>`;
    })();
    const milQtyCell = milMode ? `<td ${tdR}>${fmt(r.milQty)}</td>` : '';
    const isSel = jobsReportSel.has(r.id);
    const idLink = mid => `<span onclick="event.stopPropagation(); openEdit(${mid})" title="Open Job E-${mid}" style="cursor:pointer;font-weight:600;white-space:nowrap;text-decoration:underline;text-underline-offset:2px;">E-${mid}</span>`;
    const idCell = (r._merged && r._merged.length > 1)
      ? (r._jobRows ? jrJobLinesHtml(r, x => idLink(x.id)) : r._merged.map(idLink).join(' '))
      : (r.readyConfirmed
          ? `<span style="color:#166534;font-weight:800;" title="Checked - the Ready to Delivery Qty is recorded">${esc(r.idDisplay || 'E-' + r.id)}</span>`
          : esc(r.idDisplay || 'E-' + r.id));
    const rowTitle = (r._merged && r._merged.length > 1)
      ? `Open the newest job (E-${r.id}) — or click a job number to open that one`
      : `Open this job's card`;
    return `<tr data-jr-row="${r.id}" data-jr-ship="${(r._ships || [`${r.id}-${r.shipmentIndex || 0}`]).join(' ')}" class="cv-summary-row ${isSel?'bulk-row-selected':''}" style="border-bottom:1px solid var(--border);${r._jobRows || r._dlvRows ? 'vertical-align:top;' : ''}" onclick="openEdit(${r.id})" title="${r.partialReady ? 'Partly ready - still in production. ' : ''}${rowTitle}">
      <td class="bulk-td">${r.firstOfJob === false ? '' : `<input type="checkbox" class="bulk-check" ${isSel?'checked':''} onclick="event.stopPropagation(); toggleJobsReportRow(${r.id}, this.checked)">`}</td>
      <td ${td}>${idCell}</td>
      <td ${td}>${esc(r.name)}${r.isShadeCard ? ' <span style="display:inline-block;background:#fce7f3;color:#9d174d;font-weight:800;font-size:9px;letter-spacing:0.04em;text-transform:uppercase;padding:1px 6px;border-radius:999px;vertical-align:middle;white-space:nowrap;">Shade Card</span>' : ''}</td>
      <td ${tdN}>${jrJobTextHtml(r, x => x.createdAt, r.createdAt)}</td>
      ${jobsReportState.mode === 'created' ? `<td ${wrapTd(180)} title="The PO's date, from the PO Register">${esc(r.poDate || '—')}</td>`
        : jobsReportState.mode === 'ready' || (jobsReportState.mode === 'all' && !r.deliveredAt)
        ? `<td style="padding:8px 10px;max-width:180px;white-space:normal;word-break:normal;overflow-wrap:break-word;font-size:11.5px;line-height:1.5;" title="${r.partialReady ? 'Partly ready - still in production' : 'When it got ready'}">${jobsReportState.mode === 'all' ? esc(jrAllDateText(r)) : esc(r.readyAt)}${r.partialReady ? jrNotesHtml(['Partly ready']) : ''}</td>`
        : `<td style="padding:8px 10px;max-width:180px;white-space:normal;word-break:normal;overflow-wrap:break-word;font-size:11.5px;line-height:1.5;" title="${r.isLate?'Delivered after the deadline':''}">${jrJobTextHtml(r, x => x.deliveredAt, r.deliveredAt)}${jrLateHtml(r)}</td>`}
      <td ${td}>${esc(r.client)}</td>
      <td ${wrapTd(160)}>${jrJobTextHtml(r, x => x.poNo, r.poNo)}</td>
      <td ${wrapTd(140)}>${jrJobTextHtml(r, x => x.batchNo, r.batchNo)}</td>
      <td ${wrapTd(140)}>${r._dlvRows ? jrJobTextHtml(r, x => x.challan, r.challan) : esc(r.challan)}</td>
      ${milQtyCell}
      <td style="padding:8px 10px;text-align:right;" title="${r.stockGroupName?'MIL job — PO Qty shown is what was delivered':''}">${r.stockGroupName && Number.isFinite(+r.poQty) && r.poQty !== '' ? fmt(r.poQty) : esc(r.poQty)}</td>
      <td style="padding:8px 10px;text-align:right;white-space:nowrap;">${jrJobQtyHtml(r, x => jrQtyText(jrPrintedUc(x), fmt), jrQtyText(jrPrintedUc(r), fmt), false, r._jobRows ? fmt(jrPrintedUc(r)) : '')}</td>
      <td style="padding:8px 10px;text-align:right;" title="${esc(r.delivTip || (r.isPartial ? 'Partial delivery — still owes cartons' : ''))}">${jrDeliveredHtml(r, fmt)}${jrNotesHtml(jrDelivNotes(r))}</td>
      ${wastageCell}
      ${readyCell}
      <td ${tdR} style="padding:8px 10px;text-align:right;font-weight:600;">${jrJobQtyHtml(r, x => jrPacketsCellHtml(x, fmt), r._jobRows ? '' : jrPacketsCellHtml(r, fmt), false, r._jobRows ? jrPacketsTotalText(r, fmt) : '')}</td>
      <td ${tdR} style="padding:8px 10px;text-align:right;white-space:nowrap;"${r.packKg ? ` title="${(+r.packets || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} packets × ${(+r.packKg).toFixed(3)} kg"` : ''}>${jrJobQtyHtml(r, x => fmtKg(x.weightKg), fmtKg(r.weightKg), false, fmtKg(r.weightKg))}</td>
      <td ${td}>${esc(r.paper)}${(r.extraPapers || []).filter(e => e.paper).map(e => `<div style="font-size:11px;font-weight:600;color:#15803d;">${e.label}: ${esc(e.paper)}</div>`).join('')}</td>
      <td ${td} style="padding:8px 10px;white-space:nowrap;">${jrJobTextHtml(r, x => x.paperBatches, r.paperBatches || '')}</td>
      <td ${td}>${jrJobTextHtml(r, x => x.machine, r.machine)}</td>
      <td ${td}>${jrJobTextHtml(r, x => x.coatings, r.coatings)}</td>
      <td style="padding:8px 10px;white-space:nowrap;">${jrJobTextHtml(r, jrColorPlatesText, jrColorPlatesText(r._jobRows ? r._jobRows[0] : r))}</td>
    </tr>`;
  }).join('');
  const th = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const allVisSel  = rows.length && rows.every(r => jobsReportSel.has(r.id));
  const someVisSel = !allVisSel && rows.some(r => jobsReportSel.has(r.id));
  const old = jrMilOldShipment();
  const oldQty = old && old.qty ? old.qty : 0;
  const oldList = old ? old.list : [];
  const oldRow = oldList.map((q, k) => `<tr style="border-bottom:1px solid var(--border);${old.canEdit ? 'cursor:pointer;' : ''}"${old.canEdit ? ` onclick="jrEditMilOldShipment(${k})"` : ''} title="Old shipment - shipped before the app. Counted in the MIL reports only.${old.canEdit ? ' Click to change it.' : ''}">
      <td class="bulk-td"></td>
      <td style="padding:8px 10px;font-weight:800;color:#b91c1c;white-space:nowrap;">Old${oldList.length > 1 ? ' ' + (k + 1) : ''}${old.canEdit ? ' ' + OLD_SHIP_DEL_BTN(k) : ''}</td>
      <td style="padding:8px 10px;">${esc(old.product)}</td>
      <td style="padding:8px 10px;">&mdash;</td>
      <td style="padding:8px 10px;font-size:11.5px;color:#b91c1c;font-weight:700;">Old shipment</td>
      <td colspan="4"></td>
      ${milMode ? '<td></td>' : ''}
      <td style="padding:8px 10px;text-align:right;">${fmt(q)}</td>
      <td></td>
      <td style="padding:8px 10px;text-align:right;">${fmt(q)}</td>
      <td colspan="9"></td>
    </tr>`).join('');
  const oldBtn = old && old.canEdit ? `<div style="margin-top:8px;"><button class="btn btn-sm bf-main" style="font-weight:700;" onclick="jrEditMilOldShipment()" title="Add a shipment from before the app - shows here before the app's shipments, counted in the MIL reports only">+ Old Shipment</button>${oldList.length ? ` <span style="font-size:12px;color:#b91c1c;font-weight:700;margin-left:6px;">${oldList.length} old shipment${oldList.length === 1 ? '' : 's'} · ${fmt(oldQty)} cartons - click one to change it</span>` : ''}</div>` : '';
  const shipN = rows.length + oldList.length;
  // "Filters on" chips and the count go up into the toolbar's second row.
  const chipsHtml = reportFilterChipsHtml('jobs');
  const countHtml = `${jobCount} ${jrModeWord()} job${jobCount===1?'':'s'}${jrByShipment() ? ` &middot; ${rows.length} row${rows.length===1?'':'s'}, one per shipment` : ''}${jobsReportState.mode === 'delivered' && oldList.length ? ` + ${oldList.length} old shipment${oldList.length===1?'':'s'}` : ''}${jobsReportState.mode === 'ready' ? ` &middot; ${rows.filter(r => r.partialReady).length} partly ready` : ''} in window`;
  const chipSlot = document.getElementById('jr-chips-slot'), countSlot = document.getElementById('jr-count');
  if (chipSlot) chipSlot.innerHTML = chipsHtml;
  if (countSlot) countSlot.innerHTML = countHtml;
  el.innerHTML = `
    <div id="jr-bulk-bar" class="bulk-actions" style="display:none;"></div>
    ${chipSlot ? '' : chipsHtml}
    ${countSlot ? '' : `<div style="font-size:11px;color:var(--text2);margin-bottom:6px;">${countHtml}</div>`}
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:var(--bg2);">
          <th class="bulk-th"><input type="checkbox" id="jr-bulk-all" class="bulk-check" ${allVisSel?'checked':''} onclick="toggleJobsReportAll(this.checked)" title="Select all visible"></th>
          <th ${th}>${jrColSearchHeaderHtml('job', 'Job ID')}</th>
          <th ${th}>${jrColSearchHeaderHtml('name', 'Job Name')}</th>
          <th ${th}>${jrColSearchHeaderHtml('created', 'Created')}</th>
          <th ${th}>${jobsReportState.mode === 'created' ? jrColSearchHeaderHtml('podate', 'PO Date') : jobsReportState.mode === 'ready' ? jrColSearchHeaderHtml('ready', 'Ready') : jobsReportState.mode === 'all' ? jrColSearchHeaderHtml('delivered', 'Ready / Delivered') : jrColSearchHeaderHtml('delivered', 'Delivered')}</th>
          <th ${th}>${jrColHeaderHtml('client', 'Company')}</th>
          <th ${th}>${jrColSearchHeaderHtml('po', 'PO No.')}</th>
          <th ${th}>${jrColSearchHeaderHtml('batch', 'Batch No.')}</th>
          <th ${th}>${jrColSearchHeaderHtml('invoice', 'Invoice No.')}</th>
          ${milMode ? `<th ${thR}>Mil Qty</th>` : ''}
          <th ${thR}>PO Qty</th>
          <th ${thR}>Printed UC Qty</th>
          <th ${thR}>Delivered Qty</th>
          <th ${thR} title="Printed UC Qty less the total delivered UC, once the job is fully delivered">Wastage</th>
          <th ${thR}>Ready Qty</th>
          <th ${thR}>Packets</th>
          <th ${thR} title="Weight of the packets consumed: packets x kg a packet (size x GSM / 15500, a ream / 3100)">Weight</th>
          <th ${th}>${jrColHeaderHtml('paper', 'Paper')}</th>
          <th ${th} title="Which batch(es) of the paper the job was issued from - 1st, 2nd... (2nd / 3rd paper after the dot)">Batch</th>
          <th ${th}>${jrColHeaderHtml('machine', 'Machine')}</th>
          <th ${th}>${jrColHeaderHtml('coatings', 'Coatings')}</th>
          <th ${th}><span style="white-space:nowrap;">${jrColHeaderHtml('colors', 'Colors')} /</span> <span style="white-space:nowrap;">${jrColHeaderHtml('plates', 'Plates')}</span></th>
        </tr>
      </thead>
      <tbody>${oldRow}${tbody}</tbody>
      <tfoot>
        <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
          <td></td>
          <td style="padding:8px 10px;white-space:nowrap;">${jobCount} job${jobCount===1?'':'s'}${jrByShipment() ? ` &middot; ${shipN} row${shipN===1?'':'s'}` : ''}</td>
          <td colspan="7" style="padding:8px 10px;text-align:right;color:var(--text2);">Total</td>
          ${milMode ? `<td style="padding:8px 10px;text-align:right;">${fmt(totals.milQty)}</td>` : ''}
          <td style="padding:8px 10px;text-align:right;">${fmt(totals.poQty + oldQty)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmt(totals.cartonQty)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmt(totals.deliveredQty + oldQty)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmt(totals.wastage)}</td>
          <td style="padding:8px 10px;text-align:right;white-space:nowrap;" title="Black: still on the shelf now. Green: the shipped Ready figures shown on the rows, added up.">${fmt(totals.readyQty)}${totals.readyShipped > 0 ? ` <span style="color:#166534;font-weight:700;">(${fmt(totals.readyShipped)} shipped)</span>` : ''}</td>
          <td style="padding:8px 10px;text-align:right;">${[totals.packets ? fmt(totals.packets) + (totals.sheetsCount ? ' pkts' : '') : '', totals.sheetsCount ? `${fmt(totals.sheetsCount)} sheets (${fmt(totals.sheetsPackets)} pkts)` : ''].filter(Boolean).join(' + ')}</td>
          <td style="padding:8px 10px;text-align:right;white-space:nowrap;">${totals.weightKg ? fmtKg(totals.weightKg) : ''}</td>
          <td colspan="5"></td>        </tr>
      </tfoot>
    </table>
    </div>${oldBtn}`;
  const headChk = document.getElementById('jr-bulk-all');
  if (headChk) headChk.indeterminate = someVisSel;
  renderJobsReportBulkBar();
}

// Export the Jobs Report to .xlsx.
async function exportJobsReport() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const rows = buildJobsReportRows();
  if (!rows.length) { notify('Nothing to export — empty filter result.'); return; }
  const milMode = !!jobsReportState.milOnly;
  const readyMode = jobsReportState.mode === 'ready';
  const allMode = jobsReportState.mode === 'all';
  const createdMode = jobsReportState.mode === 'created';
  const header = ['Job ID', 'Job Name', 'Created', createdMode ? 'PO Date' : readyMode ? 'Ready' : allMode ? 'Ready / Delivered' : 'Delivered', 'Company', 'PO No.', 'Batch No.', 'Invoice No.',
    ...(milMode ? ['Mil Qty'] : []),
    'PO Qty', 'Printed UC Qty', 'Delivered Qty', 'Each Delivery', 'Delivery Status', 'Wastage', 'Ready Qty', 'Packets / Sheets', 'Packets Check', 'Weight (kg)', 'Paper', 'Batch', 'Machine', 'Coatings', 'Colors', 'Plates'];
  const aoa = reportExcelAoa(header);
  for (const r of rows) {
    // Partial / above / below tolerance is its own column, as the screen writes it. Shade cards get "copies" instead of a bare
    // number — they're counted in copies, not cartons.
    const deliveredCell = r.isShadeCard && r.deliveredQty !== '' ? `${r.deliveredQty} copies` : r.deliveredQty;
    const nameCell = r.isShadeCard ? `${r.name} (Shade Card)` : r.name;
    aoa.push([
      r.idDisplay || ('E-' + r.id),
      nameCell,
      r.createdAt,
      createdMode ? r.poDate || '' : readyMode ? `${r.readyAt}${r.partialReady ? ' (PARTLY READY)' : ''}` : `${allMode ? jrAllDateText(r) : r.deliveredAt}${r.isLate && r.deliveredAt ? ' (LATE)' : ''}`,
      r.client,
      r.poNo,
      r.batchNo || '',
      r.challan || '',
      ...(milMode ? [r.milQty ?? ''] : []),
      r.poQty,
      jrPrintedUc(r),
      deliveredCell,
      (r._dlvRows || r._jobRows || []).map(x => x.deliveredQty).join(' | '),
      jrDelivNotes(r).join(', '),
      r.wastage ?? '',
      r.readyQty,
      // Same as the Sale Report's Excel: packets, or sheets for Labels / Leaflets.
      (() => { const v = r.packetsUnit === 'sheets' ? (+r.packetsShown || 0) + jrExtraTotalSheets(r) : (+r.packets || 0) + jrExtraTotalPackets(r); return v ? +(+v).toFixed(2) : ''; })(),
      r.pkMiss ? 'Unmatched' : '',
      r.weightKg ? +(+r.weightKg).toFixed(2) : '',
      r.paper,
      r.paperBatches || '',
      r.machine,
      r.coatings,
      r.colors,
      r.plates,
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, {
    title: 'JOBS REPORT',
    scope: jobsReportScope(jrJobCount(rows), rows.length),
    dateText: jobsReportDateText(),
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Jobs Report');
  const stamp = localDateISO();
  const tag = jobsReportState.client ? `-${jobsReportState.client.replace(/\s+/g,'-').toLowerCase()}` : '';
  XLSX.writeFile(wb, `supreme-art-jobs${tag}-${stamp}.xlsx`);
  notify('Exported!');
}

