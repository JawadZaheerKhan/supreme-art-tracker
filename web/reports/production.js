// ── Production Report ─────────────────────────────────────────────
// Date-range view of production. Default mode = summary by machine.
// Toggle to summary by operator. Pick a specific machine or operator
// to drill into that entity's day-by-day rows for the range.
// Data source: per-(date, machine) + per-(date, operator) totals from
// the Daily Production register (sheets/waste/jobs from job logs +
// coatings_done, hours from manager notes).
const prodReportState = { period: '', from: '', to: '', view: 'machine', pick: '', section: '', data: null, loading: false };

// Sheets printed Nx: the total run through the machine, said in the same red
// words as the Jobs Report instead of a green bracket (owner, 2026-12-26).
const prRepeatNote = totalText => jrNotesHtml([`${totalText} with repeat printing`]);

function openProductionReport() {
  const pane = document.getElementById('rt-prod-report');
  if (!pane) return;
  renderProductionReport();
  loadProductionReport();
}

// Flip between summary-by-machine and summary-by-operator. Switching
// view clears any in-flight drill-down pick since the picker options
// differ between the two lists.
function setPrView(v) { prodReportState.view = v; prodReportState.pick = ''; renderProductionReport(); }
// Pick a specific machine/operator to drill into. Empty = summary.
function setPrPick(v) { prodReportState.pick = v; renderProductionReport(); }

// One day of one machine (or operator), in full: the same entry the Daily
// Production register holds for that date - operators, jobs, sheets, waste,
// hours, remarks - opened as a modal over the Production Report, the way a
// row in the Jobs Report opens its job card. The row's own `sections` say
// which register pages to ask; a row with none (breaking/sorting machines
// are people, not machines) falls back to trying all four.
const PROD_DAY_SECTIONS = {
  printing: { path: 'printing', label: 'Printing' },
  diecut:   { path: 'die',      label: 'Die Cutting' },
  coatings: { path: 'coatings', label: 'Coating' },
  pasting:  { path: 'pasting',  label: 'Pasting' },
};
async function openProdDayDetail(date, sectionsCsv) {
  const s = prodReportState;
  const name = s.pick;
  if (!name || !date) return;
  const isMachine = s.view === 'machine';
  const wanted = String(sectionsCsv || '').split(',').filter(k => PROD_DAY_SECTIONS[k]);
  const secs = wanted.length ? wanted : Object.keys(PROD_DAY_SECTIONS);
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <h2 style="margin:0 0 4px;font-size:18px;">${esc(name)} <span style="font-weight:400;color:var(--text2);">&middot; ${esc(fmtDMY(date))}</span></h2>
    <div id="prod-day-detail" style="padding:24px 0;color:var(--text2);">Loading the day's entry…</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
  const found = [];
  for (const key of secs) {
    const sec = PROD_DAY_SECTIONS[key];
    try {
      const rows = await api('GET', `/api/reports/daily-production/${sec.path}/${encodeURIComponent(date)}`);
      for (const row of (rows || [])) {
        const hit = isMachine
          ? String(row.machine || '').trim().toLowerCase() === String(name).trim().toLowerCase()
          : String(row.operators || '').toLowerCase().includes(String(name).trim().toLowerCase());
        if (hit) found.push({ sec, row });
      }
    } catch (e) { /* a section that fails to load just contributes nothing */ }
  }
  const box = document.getElementById('prod-day-detail');
  if (!box) return;   // modal was closed while loading
  if (!found.length) {
    box.innerHTML = `No Daily Production entry for <b>${esc(name)}</b> on ${esc(fmtDMY(date))}. The register may hold this day under a different machine name — open that day (Period: One day) to check.`;
    return;
  }
  box.style.padding = '0';
  box.style.color = '';
  box.innerHTML = found.map(({ sec, row }) => prodDayDetailBlock(sec, row)).join('');
}
// One section's entry as label / value rows. Empty fields are left out
// rather than printed as dashes - the point is what DID happen that day.
function prodDayDetailBlock(sec, row) {
  const fmtN = v => (v === '' || v === null || v === undefined) ? '' : (+v || +v === 0 ? (+v).toLocaleString() : String(v));
  // Same figure the Daily Production tab shows in green: the Nx multiplied
  // sheets under the base count, when any entry carries a multiplier.
  const mult = (typeof printedSheetsWithMultiplier === 'function') ? printedSheetsWithMultiplier(row) : null;
  const sheetsVal = row.units !== undefined ? fmtN(row.units) : fmtN(row.sheets);
  // When that figure shows, spell out how it was reached - the same
  // per-job lines the green dot's popup gives on the Daily Production tab:
  // each entry as "base x mult (E-nnn, total ...)", plain passes as "x 1".
  let multLines = '';
  if (mult && Array.isArray(row.print_breakdown) && row.print_breakdown.length) {
    multLines = row.print_breakdown.map(e => {
      const { base, mult: m } = parseQtyMult(e && e.qty);
      return `<div style="font-size:12px;color:var(--text2);margin-top:2px;"><b style="color:var(--text);">${base.toLocaleString()}</b> &times; ${m} <span>(E-${esc(String(e.job_id))}${m > 1 ? `, total ${(base * m).toLocaleString()}` : ''})</span></div>`;
    }).join('');
  }
  const sheetsHtml = sheetsVal + (mult ? prRepeatNote(mult.toLocaleString()) : '') + multLines;
  const jobsHtml = row.jobs ? esc(String(row.jobs)) + (row.jobs_count ? ` <span style="color:var(--text2);">(${row.jobs_count} job${row.jobs_count === 1 ? '' : 's'})</span>` : '') : '';
  const fields = [
    ['Operators', esc(String(row.operators || ''))],
    ['Jobs', jobsHtml],
    [row.units !== undefined ? 'Units' : 'Sheets', sheetsHtml],
    ['Colors', esc(String(row.colors || ''))],
    ['Plates', esc(String(row.plates || ''))],
    ['Wastage', fmtN(row.waste)],
    ['Hours', esc(String(row.hours || ''))],
    ['Remarks', esc(String(row.remarks || ''))],
  ].filter(([, v]) => v !== '' && v !== null && v !== undefined);
  return `
    <div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin-bottom:10px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#A32D2D;margin-bottom:8px;">${esc(sec.label)} &middot; ${esc(String(row.machine || ''))}</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        ${fields.map(([k, v]) => `<tr>
          <td style="padding:4px 10px 4px 0;color:var(--text2);white-space:nowrap;vertical-align:top;width:90px;">${k}</td>
          <td style="padding:4px 0;word-break:break-word;">${v}</td>
        </tr>`).join('')}
      </table>
    </div>`;
}
async function loadProductionReport() {
  const s = prodReportState;
  if (!s.from || !s.to) return;
  if (s.dayOnly) { s.loading = false; renderProductionReport(); return; }
  const { from, to } = s, stale = () => s.from !== from || s.to !== to;   // another period was picked meanwhile
  s.loading = true;
  renderProductionReport();
  try {
    const data = await api('GET', `/api/reports/production?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    if (stale()) return;
    s.data = data;
  } catch (e) {
    if (stale()) return;
    notify('Could not load production report: ' + e.message);
    s.data = { byMachineDaily: [], byOperatorDaily: [] };
  }
  s.loading = false;
  renderProductionReport();
}

function renderProductionReport() {
  const pane = document.getElementById('rt-prod-report');
  if (!pane) return;
  const s = prodReportState;
  if (s.dayOnly) { pane.innerHTML = `<div class="empty" style="padding:30px;text-align:center;">${esc(s.dayOnly)} is written day by day, so it has no totals for a longer period. Choose <b>One day</b> above to see it.</div>`; return; }
  const data = s.data || { byMachineDaily: [], byOperatorDaily: [] };
  const isMachine = s.view === 'machine';
  const dailyRowsAll = isMachine ? data.byMachineDaily : data.byOperatorDaily;
  // Section filter (Printing / Coating / Die Cutting / Pasting) — each
  // row is tagged server-side with which section(s) its machine (or,
  // for operators, the machine(s) that person is registered under)
  // belongs to, per the Users -> Operators roles roster.
  const dailyRows = s.section
    ? dailyRowsAll.filter(r => Array.isArray(r.sections) && r.sections.includes(s.section))
    : dailyRowsAll;
  const nameKey = isMachine ? 'machine' : 'operator';
  // Picker options: distinct entities present in the current view's
  // daily rows for the chosen date range.
  const entityNames = [...new Set(dailyRows.map(r => r[nameKey]))].sort((a, b) => String(a).localeCompare(String(b)));
  const pickOpts = [`<option value="">All ${isMachine ? 'machines' : 'operators'}</option>`]
    .concat(entityNames.map(n => `<option value="${esc(n)}"${s.pick === n ? ' selected' : ''}>${esc(n)}</option>`)).join('');
  const fmt = n => !n && n !== 0 ? '' : (Number.isInteger(+n) ? (+n).toLocaleString() : (+n).toFixed(2));
  const sum = (rows, key) => rows.reduce((a, r) => a + (+r[key] || 0), 0);
  // Sheets cell: plain base total, plus a red "4,400 with repeat printing" for the
  // Printing-only Nx-multiplied physical total whenever it differs from
  // the base — see parseQtyMult / sheets vs sheets_mult on the server.
  const fmtSheets = (base, mult) => {
    const b = +base || 0, m = +mult || 0;
    return m > b ? `${fmt(b)}${prRepeatNote(fmt(m))}` : fmt(b);
  };
  const th  = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const td  = 'style="padding:8px 10px;"';
  const tdR = 'style="padding:8px 10px;text-align:right;"';
  // dd/mm/yyyy formatter for the day-by-day view.
  const fmtDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || ''); };
  // Day-by-day view for one entity: one row per day, totals at bottom.
  const buildDailyTable = () => {
    const rows = dailyRows.filter(r => r[nameKey] === s.pick);
    const body = rows.map(r => `
      <tr class="cv-summary-row" style="border-bottom:1px solid var(--border);" onclick="openProdDayDetail('${esc(r.date)}', '${esc((r.sections || []).join(','))}')" title="Open this day's entry — who worked and on which jobs">
        <td ${td}>${fmtDate(r.date)}</td>
        <td ${tdR}>${fmtSheets(r.sheets, r.sheets_mult)}</td>
        <td ${tdR}>${fmt(r.waste)}</td>
        <td ${tdR}>${fmt(r.hours)}</td>
        <td ${tdR}>${fmt(r.jobs)}</td>
      </tr>`).join('') || `<tr><td colspan="5" style="padding:18px;text-align:center;color:var(--text2);">No activity for ${esc(s.pick)} in this window.</td></tr>`;
    const totals = { sheets: sum(rows, 'sheets'), sheetsMult: sum(rows, 'sheets_mult'), waste: sum(rows, 'waste'), hours: sum(rows, 'hours'), jobs: sum(rows, 'jobs') };
    return `
      <div style="margin-top:18px;">
        <div style="font-size:14px;font-weight:600;color:var(--text);margin-bottom:8px;">${esc(s.pick)} <span style="font-weight:400;color:var(--text2);">— day-by-day, ${rows.length} day${rows.length===1?'':'s'} with activity</span></div>
        <div class="report-scroll-wrap">
        <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:var(--bg2);">
            <th ${th}>Date</th>
            <th ${thR}>Sheets</th>
            <th ${thR}>Wastage</th>
            <th ${thR}>Hours</th>
            <th ${thR}>Jobs</th>
          </tr></thead>
          <tbody>${body}</tbody>
          ${rows.length ? `<tfoot>
            <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
              <td ${td} style="color:var(--text2);">Total</td>
              <td ${tdR}>${fmtSheets(totals.sheets, totals.sheetsMult)}</td>
              <td ${tdR}>${fmt(totals.waste)}</td>
              <td ${tdR}>${fmt(totals.hours)}</td>
              <td ${tdR}>${fmt(totals.jobs)}</td>
            </tr>
          </tfoot>` : ''}
        </table>
        </div>
      </div>`;
  };
  // Summary view: group daily rows by entity, sum across the range.
  const buildSummaryTable = () => {
    const acc = new Map();
    for (const r of dailyRows) {
      const k = r[nameKey];
      if (!acc.has(k)) acc.set(k, { name: k, sheets: 0, sheetsMult: 0, waste: 0, hours: 0, jobs: 0 });
      const e = acc.get(k);
      e.sheets += (+r.sheets || 0);
      e.sheetsMult += (+r.sheets_mult || 0);
      e.waste  += (+r.waste  || 0);
      e.hours  += (+r.hours  || 0);
      e.jobs   += (+r.jobs   || 0);
    }
    const rows = [...acc.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const body = rows.map(r => `
      <tr class="cv-summary-row" style="border-bottom:1px solid var(--border);" onclick="setPrPick('${esc(r.name).replace(/'/g, "\\'")}')" title="Drill into ${esc(r.name)}'s day-by-day view">
        <td ${td}>${esc(r.name)}</td>
        <td ${tdR}>${fmtSheets(r.sheets, r.sheetsMult)}</td>
        <td ${tdR}>${fmt(r.waste)}</td>
        <td ${tdR}>${fmt(r.hours)}</td>
        <td ${tdR}>${fmt(r.jobs)}</td>
      </tr>`).join('') || `<tr><td colspan="5" style="padding:18px;text-align:center;color:var(--text2);">No activity in this window.</td></tr>`;
    const totals = { sheets: sum(rows, 'sheets'), sheetsMult: sum(rows, 'sheetsMult'), waste: sum(rows, 'waste'), hours: Math.round(sum(rows, 'hours') * 100) / 100, jobs: sum(rows, 'jobs') };
    const label = isMachine ? 'machine' : 'operator';
    return `
      <div style="margin-top:18px;">
        <div style="font-size:14px;font-weight:600;color:var(--text);margin-bottom:8px;">By ${label.charAt(0).toUpperCase() + label.slice(1)} <span style="font-weight:400;color:var(--text2);">— ${rows.length} ${label}${rows.length===1?'':'s'}</span></div>
        <div class="report-scroll-wrap">
        <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:var(--bg2);">
            <th ${th}>${label.charAt(0).toUpperCase() + label.slice(1)}</th>
            <th ${thR}>Sheets</th>
            <th ${thR}>Wastage</th>
            <th ${thR}>Hours</th>
            <th ${thR}>Jobs</th>
          </tr></thead>
          <tbody>${body}</tbody>
          ${rows.length ? `<tfoot>
            <tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
              <td ${td} style="color:var(--text2);">Total</td>
              <td ${tdR}>${fmtSheets(totals.sheets, totals.sheetsMult)}</td>
              <td ${tdR}>${fmt(totals.waste)}</td>
              <td ${tdR}>${fmt(totals.hours)}</td>
              <td ${tdR}>${fmt(totals.jobs)}</td>
            </tr>
          </tfoot>` : ''}
        </table>
        </div>
      </div>`;
  };
  // Toggle button styling — active pill + light pill for the other.
  const tabBtn = (val, label) => {
    const active = s.view === val;
    return `<button class="btn btn-sm${active ? ' btn-primary' : ''}" onclick="setPrView('${val}')">${label}</button>`;
  };
  const clearBtn = s.pick
    ? `<button ${backBtnAttrs('production')} onclick="setPrPick('')">Back to summary</button>`
    : '';
  pane.innerHTML = `
    <div style="margin-bottom:14px;display:flex;flex-direction:column;gap:10px;">
    <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">View</div>
        <div style="display:flex;gap:6px;">${tabBtn('machine', 'By Machine')}${tabBtn('operator', 'By Operator')}</div>
      </div>
      <div>
        <div class="dash-flbl">${isMachine ? 'Machine' : 'Operator'}</div>
        <select class="filter" id="pr-pick" onchange="setPrPick(this.value)">${pickOpts}</select>
      </div>
      ${clearBtn}
    </div>
    </div>
    ${s.loading ? '<div class="empty" style="padding:30px;text-align:center;color:var(--text2);">Loading…</div>' : (s.pick ? buildDailyTable() : buildSummaryTable())}`;
}

// Print the current Production Report view (summary or drill-down).
// Reuses the #print-area / @media print rules the rest of the app uses.
function printProductionReport() {
  const s = prodReportState;
  if (!s.data) { notify('Load the report first.'); return; }
  const isMachine = s.view === 'machine';
  const dailyRowsAll = isMachine ? s.data.byMachineDaily : s.data.byOperatorDaily;
  const dailyRows = s.section
    ? dailyRowsAll.filter(r => Array.isArray(r.sections) && r.sections.includes(s.section))
    : dailyRowsAll;
  const nameKey = isMachine ? 'machine' : 'operator';
  const nameLabel = isMachine ? 'Machine' : 'Operator';
  const sectionLabels = { printing: 'Printing', coatings: 'Coating', diecut: 'Die Cutting', pasting: 'Pasting' };
  const fmt = n => !n && n !== 0 ? '' : (Number.isInteger(+n) ? (+n).toLocaleString() : (+n).toFixed(2));
  const fmtDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || ''); };
  // Each row carries its Nx-multiplied sheet total in slot 5 — printed as the
  // same red words the on-screen table shows, and only when it differs
  // from the base (Printing is the only stage that can run a job Nx).
  let rows, headers, title;
  if (s.pick) {
    rows = dailyRows.filter(r => r[nameKey] === s.pick)
      .map(r => [fmtDate(r.date), r.sheets, r.waste, r.hours, r.jobs, r.sheets_mult]);
    headers = ['Date', 'Sheets', 'Wastage', 'Hours', 'Jobs'];
    title = `Production — ${s.pick} (day-by-day)`;
  } else {
    const acc = new Map();
    for (const r of dailyRows) {
      const k = r[nameKey];
      if (!acc.has(k)) acc.set(k, { name: k, sheets: 0, sheetsMult: 0, waste: 0, hours: 0, jobs: 0 });
      const e = acc.get(k);
      e.sheets += (+r.sheets || 0); e.sheetsMult += (+r.sheets_mult || 0);
      e.waste  += (+r.waste  || 0);
      e.hours  += (+r.hours  || 0); e.jobs  += (+r.jobs  || 0);
    }
    rows = [...acc.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map(r => [r.name, r.sheets, r.waste, Math.round(r.hours * 100) / 100, r.jobs, r.sheetsMult]);
    headers = [nameLabel, 'Sheets', 'Wastage', 'Hours', 'Jobs'];
    title = `Production Report — By ${nameLabel}${s.section ? ' · ' + (sectionLabels[s.section] || s.section) : ''}`;
  }
  const fmtSheets = (base, mult) => {
    const b = +base || 0, m = +mult || 0;
    return m > b ? `${fmt(b)}${prRepeatNote(fmt(m))}` : fmt(b);
  };
  const totals = rows.reduce((t, r) => ({
    sheets: t.sheets + (+r[1] || 0),
    waste:  t.waste  + (+r[2] || 0),
    hours:  t.hours  + (+r[3] || 0),
    jobs:   t.jobs   + (+r[4] || 0),
    sheetsMult: t.sheetsMult + (+r[5] || 0),
  }), { sheets: 0, waste: 0, hours: 0, jobs: 0, sheetsMult: 0 });
  const th  = 'style="text-align:left;padding:6px 8px;border:1px solid #888;background:#f0f0f0;font-weight:700;font-size:11pt;"';
  const thR = 'style="text-align:right;padding:6px 8px;border:1px solid #888;background:#f0f0f0;font-weight:700;font-size:11pt;"';
  const td  = 'style="padding:5px 8px;border:1px solid #888;font-size:10.5pt;"';
  const tdR = 'style="padding:5px 8px;border:1px solid #888;text-align:right;font-size:10.5pt;font-variant-numeric:tabular-nums;"';
  const body = rows.map(r => `
    <tr>
      <td ${td}>${esc(r[0])}</td>
      <td ${tdR}>${fmtSheets(r[1], r[5])}</td>
      <td ${tdR}>${fmt(r[2])}</td>
      <td ${tdR}>${fmt(r[3])}</td>
      <td ${tdR}>${fmt(r[4])}</td>
    </tr>`).join('') || `<tr><td ${td} colspan="5" style="text-align:center;color:#666;font-style:italic;">No activity in window.</td></tr>`;
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}padding:6mm;">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'PRODUCTION REPORT',
        scope: title,
        dateText: `Date: ${fmtDate(s.from)} to ${fmtDate(s.to)}`,
      })}</div>
      <table style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif;">
        <thead>
          <tr>
            <th ${th}>${esc(headers[0])}</th>
            <th ${thR}>${esc(headers[1])}</th>
            <th ${thR}>${esc(headers[2])}</th>
            <th ${thR}>${esc(headers[3])}</th>
            <th ${thR}>${esc(headers[4])}</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
        <tfoot>
          <tr style="background:#f7eaea;font-weight:700;">
            <td ${td} style="padding:6px 8px;border:1px solid #888;font-weight:700;background:#f7eaea;font-size:10.5pt;">Total</td>
            <td ${tdR} style="font-weight:700;background:#f7eaea;">${fmtSheets(totals.sheets, totals.sheetsMult)}</td>
            <td ${tdR} style="font-weight:700;background:#f7eaea;">${fmt(totals.waste)}</td>
            <td ${tdR} style="font-weight:700;background:#f7eaea;">${Math.round(totals.hours * 100) / 100}</td>
            <td ${tdR} style="font-weight:700;background:#f7eaea;">${fmt(totals.jobs)}</td>
          </tr>
        </tfoot>
      </table>
    </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  reportPrintPrepare(area, 'portrait');
  setTimeout(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); }, 50);
}

// Export the current Production Report view to .xlsx. Mirrors print —
// summary or drill-down depending on s.pick, with a Total row.
async function exportProductionReport() {
  const s = prodReportState;
  if (!s.data) { notify('Load the report first.'); return; }
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const isMachine = s.view === 'machine';
  const dailyRowsAll = isMachine ? s.data.byMachineDaily : s.data.byOperatorDaily;
  const dailyRows = s.section
    ? dailyRowsAll.filter(r => Array.isArray(r.sections) && r.sections.includes(s.section))
    : dailyRowsAll;
  const nameKey = isMachine ? 'machine' : 'operator';
  const nameLabel = isMachine ? 'Machine' : 'Operator';
  const fmtDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || ''); };
  // Sheets x N sits in its own column, as in the Daily Production workbook:
  // bracketing it into the Sheets cell would turn that cell into text.
  let headers, rows, sheetName;
  if (s.pick) {
    headers = ['Date', 'Sheets', 'Sheets × N', 'Wastage', 'Hours', 'Jobs'];
    rows = dailyRows.filter(r => r[nameKey] === s.pick)
      .map(r => [fmtDate(r.date), r.sheets, (+r.sheets_mult || 0) > (+r.sheets || 0) ? r.sheets_mult : '', r.waste, r.hours, r.jobs]);
    sheetName = String(s.pick).slice(0, 28);
  } else {
    const acc = new Map();
    for (const r of dailyRows) {
      const k = r[nameKey];
      if (!acc.has(k)) acc.set(k, { name: k, sheets: 0, sheetsMult: 0, waste: 0, hours: 0, jobs: 0 });
      const e = acc.get(k);
      e.sheets += (+r.sheets || 0); e.sheetsMult += (+r.sheets_mult || 0);
      e.waste  += (+r.waste  || 0);
      e.hours  += (+r.hours  || 0); e.jobs  += (+r.jobs  || 0);
    }
    headers = [nameLabel, 'Sheets', 'Sheets × N', 'Wastage', 'Hours', 'Jobs'];
    rows = [...acc.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map(r => [r.name, r.sheets, r.sheetsMult > r.sheets ? r.sheetsMult : '', r.waste, Math.round(r.hours * 100) / 100, r.jobs]);
    sheetName = `By ${nameLabel}`;
  }
  // Total row
  const totals = rows.reduce((t, r) => ({
    sheets: t.sheets + (+r[1] || 0),
    mult:   t.mult   + (+r[2] || +r[1] || 0),
    waste:  t.waste  + (+r[3] || 0),
    hours:  t.hours  + (+r[4] || 0),
    jobs:   t.jobs   + (+r[5] || 0),
  }), { sheets: 0, mult: 0, waste: 0, hours: 0, jobs: 0 });
  const aoa = reportExcelAoa(headers).concat(rows).concat([['Total', totals.sheets,
    totals.mult > totals.sheets ? totals.mult : '', totals.waste, Math.round(totals.hours * 100) / 100, totals.jobs]]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, headers, {
    title: 'PRODUCTION REPORT',
    scope: s.pick ? `${s.pick} (day-by-day)` : `By ${nameLabel}${s.section ? ' · ' + s.section : ''}`,
    dateText: `Date: ${fmtDate(s.from)} to ${fmtDate(s.to)}`,
  });
  applyReportExcelCols(ws, headers, aoa);
  // The column's own heading says what it is, so no colour.
  for (let r = REPORT_XL_HEADER_ROWS; r < aoa.length; r++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c: 2 })];
    if (cell) cell.s = { font: { name: 'Arial', sz: 9, bold: true },
                         alignment: { vertical: 'center', horizontal: 'right' } };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName || 'Production');
  const range = `${s.from}_${s.to}`;
  XLSX.writeFile(wb, `supreme-art-production-${range}${s.pick ? '-' + String(s.pick).replace(/[^\w-]+/g, '_') : ''}.xlsx`);
  notify('Exported!');
}

// Open the add/edit form. If `id` is supplied, prefill from importsCache.
function openImportAdd(id) {
  const editing = id ? importsCache.find(i => i.id === id) : null;
  const paperOpts = paperTypeList().map(p => `<option value="${esc(p)}"${editing && editing.paper_type===p?' selected':''}>${esc(p)}</option>`).join('');
  // Pre-compute sheets for editing rows so the sheets field is pre-filled too.
  const editingSheets = editing && editing.packets
    ? Math.round(parseFloat(editing.packets) * packetSize(editing.paper_type))
    : '';
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>${editing ? 'Edit Import' : 'New Import'}</h2>
    <div class="form-grid">
      <div><label class="form-label">Paper Type *</label>
        <select id="imp-paper-type" onchange="impPktSync('meta')">${paperOpts}</select></div>
      <div><label class="form-label">Size (in)</label>
        <input type="text" id="imp-size" class="lc-input" placeholder="25x30" value="${esc(editing?.size || '')}" oninput="impPktSync('meta')"></div>
      <div><label class="form-label">GSM</label>
        <input type="text" id="imp-gsm" placeholder="300" value="${esc(editing?.gsm || '')}" oninput="impPktSync('meta')"></div>
      <div><label class="form-label">Brand</label>
        <input type="text" id="imp-brand" class="lc-input" placeholder="optional" value="${esc(editing?.brand || '')}"></div>
      <div><label class="form-label">Quantity (packets/reams)</label>
        <input type="number" id="imp-packets" step="any" min="0" value="${editing?.packets ?? ''}" oninput="impPktSync('packets')"></div>
      <div><label class="form-label">Quantity (sheets)</label>
        <input type="number" id="imp-sheets" step="any" min="0" value="${editingSheets}" oninput="impPktSync('sheets')"></div>
      <div><label class="form-label">Weight (kg)</label>
        <input type="number" id="imp-weight" step="any" min="0" value="${editing?.weight_kg ?? ''}" oninput="impPktSync('weight')"></div>
      <div><label class="form-label">Supplier</label>
        <input type="text" id="imp-supplier" class="lc-input" placeholder="optional" value="${esc(editing?.supplier || '')}"></div>
      <div><label class="form-label">Booked Date</label>
        <input type="date" id="imp-booked" value="${esc(editing?.booked_date || localDateISO())}"></div>
      <div><label class="form-label">Expected Arrival</label>
        <input type="date" id="imp-expected" value="${esc(editing?.expected_arrival || '')}"></div>
      <div style="grid-column:1/-1;"><label class="form-label">Notes</label>
        <textarea id="imp-notes" rows="2">${esc(editing?.notes || '')}</textarea></div>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveImport(${id || 'null'})">${editing ? 'Save' : 'Book Import'}</button>
    </div>
  </div>`);
}
function editImport(id) { openImportAdd(id); }

// 3-way sync on the Imports form: Packets/Reams ⇄ Sheets ⇄ Weight (kg).
// Whichever field the user just touched is the "source" and the other two
// are recomputed. When Paper Type / Size / GSM change ('meta'), we re-derive
// from whichever quantity field already has a value (priority: packets,
// sheets, weight) so the row stays in sync as the user fills in details.
//
// Weight formula:
//   grams per sheet = (sq_in × gsm) ÷ 1,550
//   total kg        = sheets × grams_per_sheet ÷ 1,000
// Equivalent shortcut: kg per packet = (sq_in × gsm) ÷ 15,500 (cards, 100/pkt)
//                      kg per ream   = (sq_in × gsm) ÷ 3,100  (papers, 500/ream)
function impPktSync(source) {
  const ptEl      = document.getElementById('imp-paper-type');
  const sizeEl    = document.getElementById('imp-size');
  const gsmEl     = document.getElementById('imp-gsm');
  const packetsEl = document.getElementById('imp-packets');
  const sheetsEl  = document.getElementById('imp-sheets');
  const weightEl  = document.getElementById('imp-weight');
  if (!ptEl || !packetsEl || !sheetsEl || !weightEl) return;

  const ps   = packetSize(ptEl.value);
  const dims = parseSizeDims(sizeEl ? sizeEl.value : '');
  const gsm  = parseFloat(gsmEl ? gsmEl.value : '');
  const canWeight  = dims && Number.isFinite(gsm) && gsm > 0;
  const gPerSheet  = canWeight ? (dims.w * dims.h * gsm) / 1550 : null;

  // 'meta' fires when paper-type/size/gsm changes. Pick the field that has
  // a value as the source so the others recompute around the new context.
  if (source === 'meta' || !source) {
    if      (packetsEl.value !== '') source = 'packets';
    else if (sheetsEl.value  !== '') source = 'sheets';
    else if (weightEl.value  !== '') source = 'weight';
    else return;   // nothing to recompute from
  }

  // Resolve sheets from whichever source the user touched.
  let sheets = null;
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    if (Number.isFinite(p)) sheets = Math.round(p * ps);
  } else if (source === 'sheets') {
    const s = parseFloat(sheetsEl.value);
    if (Number.isFinite(s)) sheets = s;
  } else if (source === 'weight') {
    if (!canWeight) return;   // need size + gsm before weight can map to sheets
    const kg = parseFloat(weightEl.value);
    if (Number.isFinite(kg) && kg > 0) sheets = Math.round((kg * 1000) / gPerSheet);
  }
  if (sheets === null || !Number.isFinite(sheets)) return;

  // Recompute the OTHER two fields. Never overwrite the field the user is
  // currently typing in.
  if (source !== 'sheets')  sheetsEl.value  = sheets;
  if (source !== 'packets') packetsEl.value = +(sheets / ps).toFixed(2);
  if (source !== 'weight' && canWeight) {
    const kg = (sheets * gPerSheet) / 1000;
    weightEl.value = +kg.toFixed(2);
  }
}

async function saveImport(id) {
  const body = {
    paper_type: document.getElementById('imp-paper-type').value,
    size:       document.getElementById('imp-size').value.trim() || null,
    gsm:        document.getElementById('imp-gsm').value.trim() || null,
    brand:      document.getElementById('imp-brand').value.trim() || null,
    packets:    parseFloat(document.getElementById('imp-packets').value) || 0,
    weight_kg:  parseFloat(document.getElementById('imp-weight').value)  || null,
    supplier:   document.getElementById('imp-supplier').value.trim() || null,
    booked_date:      document.getElementById('imp-booked').value || null,
    expected_arrival: document.getElementById('imp-expected').value || null,
    notes:      document.getElementById('imp-notes').value.trim() || null,
  };
  if (!body.packets || body.packets <= 0) { notify('Quantity must be > 0'); return; }
  try {
    if (id) await api('PUT', `/api/imports/${id}`, body);
    else    await api('POST', '/api/imports',       body);
    notify(id ? 'Import updated' : 'Import booked');
    closeModal();
    await loadImports();
    renderImportsTable();
  } catch (e) { notify('Error: ' + e.message); }
}

// Opens the full Receive modal for a single import — mirrors the Add Stock
// modal (packets/sheets sync, challan, notes) with two additions specific to
// imports: a "booked vs already received" header, and a "partial receive"
// checkbox for shipments that arrive in more than one delivery. Quantity
// defaults to whatever's still outstanding (booked − already received).
function receiveImport(id) {
  const imp = importsCache.find(i => i.id === id); if (!imp) return;
  const label = [imp.paper_type, imp.size, imp.gsm && (imp.gsm + 'gsm'), imp.brand].filter(Boolean).join(' · ');
  const ps = packetSize(imp.paper_type);
  const unit = packetUnitLabel(imp.paper_type);
  const alreadyReceived = parseFloat(imp.received_packets) || 0;
  const booked = parseFloat(imp.packets) || 0;
  const remaining = Math.max(0, booked - alreadyReceived);
  openModal(`<div class="modal" onclick="event.stopPropagation()">
    <h2>Receive Import</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:12px;">
      <b style="color:var(--text)">${esc(label)}</b><br>
      Booked: ${booked.toLocaleString()} ${unit.toLowerCase()}${alreadyReceived > 0 ? ` · Already received: ${alreadyReceived.toLocaleString()} ${unit.toLowerCase()}` : ''}
      · 1 ${unit.slice(0,-1).toLowerCase()} = ${ps} sheets
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Quantity — ${unit}</label>
        <input type="number" id="recvimp-packets" placeholder="0" min="0" step="any" value="${remaining}" oninput="recvImpQtySync('packets', ${ps})">
      </div>
      <div class="form-group">
        <label class="form-label">Quantity — Sheets *</label>
        <input type="number" id="recvimp-qty" placeholder="0" min="1" value="${Math.round(remaining * ps)}" oninput="recvImpQtySync('sheets', ${ps})">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Challan No. <span style="font-weight:400;color:var(--text2);">(optional)</span></label><input type="text" id="recvimp-challan" placeholder="e.g. CH-2026-042"></div>
      <div class="form-group"><label class="form-label">Notes</label><input type="text" id="recvimp-notes" placeholder="e.g. Delivered by XYZ Suppliers"></div>
    </div>
    ${stockEntryDateHtml('recvimp-date')}
    <div class="form-group" style="margin-top:4px;">
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:400;cursor:pointer;">
        <input type="checkbox" id="recvimp-final" style="width:auto;">
        Final delivery (no more shipments expected — closes this import even if under booked qty)
      </label>
    </div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn bf-stockin" onclick="saveReceiveImport(${id})">Receive</button>
    </div>
  </div>`);
}
// Two-way sync in the Receive Import modal — same idea as stockQtySync.
function recvImpQtySync(source, ps) {
  const packetsEl = document.getElementById('recvimp-packets');
  const sheetsEl  = document.getElementById('recvimp-qty');
  if (!packetsEl || !sheetsEl) return;
  if (source === 'packets') {
    const p = parseFloat(packetsEl.value);
    sheetsEl.value = isNaN(p) ? '' : Math.round(p * ps);
  } else {
    const s = parseFloat(sheetsEl.value);
    packetsEl.value = isNaN(s) ? '' : +(s / ps).toFixed(2);
  }
}
async function saveReceiveImport(id) {
  const imp = importsCache.find(i => i.id === id); if (!imp) return;
  const ps = packetSize(imp.paper_type);
  const sheets = parseFloat(document.getElementById('recvimp-qty').value);
  if (!sheets || sheets <= 0) { notify('Quantity must be > 0'); return; }
  const packets = +(sheets / ps).toFixed(2);
  const entryDate = await readStockEntryDate('recvimp-date');
  if (entryDate === false) return;
  const body = {
    packets,
    entry_date: entryDate,
    challan_no: (document.getElementById('recvimp-challan').value || '').trim() || null,
    notes:      (document.getElementById('recvimp-notes').value   || '').trim() || null,
    final_delivery: document.getElementById('recvimp-final').checked,
  };
  showSaving(true);
  try {
    await api('POST', `/api/imports/${id}/receive`, body);
    notify('Import received · stock added');
    await loadInventory(); // refresh balances
    await loadImports();
    renderImportsTable();
    closeModal();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── Dashboard ────────────────────────────────────────────────
// Full-page overview of stock movement. Filters: date range + paper type +
// size + gsm. Sections: 4 summary tiles, "by paper type" table with bar
// visualisations, "by size+gsm" drill-down, "recent activity" list.
let dashboardState = { from: '', to: '', paperType: '', size: '', gsm: '', search: '', txs: [], allInv: [] };

// Open the Dashboard pane (called when entering Reports tab, or when the
// Dashboard sidebar item is clicked). Renders into the inline #rt-dashboard
// pane — no modal, no back button.
function openDashboard() {
  // Default: last 30 days. Wider than Stock Report's "month" default so
  // first-load isn't blank.
  const today = new Date();
  const start = new Date(today); start.setDate(today.getDate() - 29);
  const iso = localDateISO;
  dashboardState = { from: iso(start), to: iso(today), paperType: '', size: '', gsm: '', search: '', txs: [], allInv: [] };
  const view = document.getElementById('rt-dashboard');
  view.innerHTML = `
    <div class="stats-row" id="dash-stats-row"></div>
    <div class="toolbar">
      <div class="search-wrap" style="flex:1;min-width:200px;">
        <input type="text" id="dash-search" placeholder="Search paper type, size, brand…" oninput="setDashSearch(this.value)">
        <span class="search-icon">&#128269;</span>
      </div>
      <input class="filter" type="date" id="dash-from" value="${dashboardState.from}" onchange="setDashFrom(this.value)" title="From date">
      <span style="color:var(--text2);font-size:12px;">to</span>
      <input class="filter" type="date" id="dash-to" value="${dashboardState.to}" onchange="setDashTo(this.value)" title="To date">
      <select class="filter" id="dash-paper-type" onchange="setDashPaperType(this.value)">
        <option value="">All paper types</option>
        ${paperTypeList().map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}
      </select>
      <select class="filter" id="dash-size" onchange="setDashSize(this.value)"><option value="">All sizes</option></select>
      <select class="filter" id="dash-gsm" onchange="setDashGsm(this.value)"><option value="">All GSM</option></select>
      <button class="btn btn-sm" style="margin-left:auto;" onclick="resetDashFilters()">Reset filters</button>
    </div>
    <div class="inventory-list" id="dash-items-list"></div>
  `;
  loadDashboard();
}

// ── Trash (soft-deleted jobs + imports) ──────────────────────
// Admin-only view of the bin. Items stay until an admin deletes them
// (nothing auto-purges since 2026-10-01). Restore puts them
// back; Delete Permanently hard-deletes; Empty Trash wipes everything.
let trashCache = { jobs: [], imports: [], transactions: [], papers: [], retention_days: 30 };

function openTrashPage() {
  // Admin can act, CEO can view (write buttons inside are .ceo-hide).
  if (!isAdmin() && !hasRole('ceo')) { notify('Admin or CEO only.'); return; }
  openReportsGroup('trash-group');
}

// ── Daily Production register ────────────────────────────────
// Auto-aggregates job activity per machine for a given date. Hours +
// Remarks cells are editable overlays stored separately so admins can
// add context the auto-totals can't capture.
function dailyProductionActiveTab() {
  const visible = (id) => (document.getElementById(id) || {}).style?.display !== 'none';
  if (visible('rt-dp-sorting'))  return 'sorting';
  if (visible('rt-dp-pasting'))  return 'pasting';
  if (visible('rt-dp-breaking')) return 'breaking';
  if (visible('rt-dp-coatings')) return 'coatings';
  if (visible('rt-dp-die'))      return 'die';
  return 'printing';
}
// ── Corrected values (owner, 2026-11-02) ──
// A green box under every figure, on every row. Column = the table's own heading.
const DP_CORR_SECTIONS = ['printing', 'die', 'coatings', 'breaking', 'pasting', 'sorting'];
function dpCorrKey(th) { return String(th.textContent || '').trim().toLowerCase(); }
async function dpShowCorrections(section, date) {
  let corr = {};
  try { corr = await api('GET', '/api/reports/daily-production-corrected/' + encodeURIComponent(date)); } catch (e) { /* the originals still show */ }
  const body = document.getElementById(`dp-${section}-body`);
  const table = body && body.querySelector('.dp-table');
  if (!table) return;
  const keys = [...table.querySelectorAll('thead th')].map(dpCorrKey);
  const canEdit = hasPerm('production_edit') || mgrOpsUnlocked();
  const mine = corr[section] || {};
  table.querySelectorAll('tbody tr').forEach(tr => {
    // The line manager fills in Breaking, Sorting and rows added with the +; a
    // recorded machine's own figures stay as they are.
    if (mgrOpsUnlocked() && (section === 'breaking' || section === 'sorting' || tr.querySelector('.dp-row-remove'))) {
      tr.querySelectorAll('.dp-cell').forEach(el => { el.disabled = false; el.readOnly = false; });
    }
    if (tr.dataset.draft || tr.querySelector('.dp-corr')) return;   // a new row gets its boxes once saved and reloaded
    const named = tr.querySelector('.dp-cell[data-machine]');
    const machine = named && named.dataset.machine;
    if (!machine) return;
    [...tr.children].forEach((td, i) => {
      if (i === 0 || td.classList.contains('dp-action') || !keys[i]) return;   // the first column names the row
      const val = (mine[machine] || {})[keys[i]] || '';
      if (canEdit) {
        const input = document.createElement('input');
        input.type = 'text'; input.className = 'dp-corr'; input.value = val; input.placeholder = 'edit';
        input.title = 'Corrected value - the original above stays as it is';
        input.dataset.section = section; input.dataset.machine = machine; input.dataset.col = keys[i]; input.dataset.date = date; input.dataset.saved = val;
        input.onblur = () => dpSaveCorrection(input);
        td.appendChild(input);
      } else if (val) {
        const div = document.createElement('div');
        div.className = 'dp-corr-view'; div.textContent = val;
        td.appendChild(div);
      }
    });
  });
}
async function dpSaveCorrection(input) {
  const value = input.value.trim();
  if (value === input.dataset.saved) return;
  const { section, machine, col, date } = input.dataset;
  try {
    await api('PUT', `/api/reports/daily-production-corrected/${encodeURIComponent(section)}/${encodeURIComponent(date)}/${encodeURIComponent(machine)}`, { col, value });
    input.dataset.saved = value;
  } catch (e) {
    notify('Could not save the correction: ' + e.message);
  }
}
// Print: put the corrected values into the printed tables, in the same green.
function dpApplyPrintMode(root, mode, corr) {
  if (mode === 'original') return;
  const tables = root.querySelectorAll('.dp-print-tbl');
  tables.forEach((table, t) => {
    const mine = corr[DP_CORR_SECTIONS[t]] || {};
    const keys = [...table.querySelectorAll('thead th')].map(dpCorrKey);
    table.querySelectorAll('tbody tr').forEach(tr => {
      const first = tr.children[0];
      if (!first) return;
      const copy = first.cloneNode(true);
      copy.querySelectorAll('.urdu').forEach(u => u.remove());
      const row = mine[copy.textContent.trim()];
      if (!row) return;
      [...tr.children].forEach((td, i) => {
        const val = i > 0 && row[keys[i]];
        if (!val) return;
        const green = `<div style="color:#166534;font-weight:700;">${esc(val)}</div>`;
        td.innerHTML = mode === 'both' ? td.innerHTML + green : green;
      });
    });
  });
}
function dpPrintChooser() {
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2 style="margin-bottom:6px;">Print Daily Production</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:14px;">Which figures should it show?</div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <button class="btn" onclick="closeModal();printDailyRegister('original')"><b>Original</b> - as recorded</button>
      <button class="btn" onclick="closeModal();printDailyRegister('corrected')"><b style="color:#166534;">Corrected</b> - corrected value where there is one</button>
      <button class="btn" onclick="closeModal();printDailyRegister('both')"><b>Both</b> - original with the <span style="color:#166534;font-weight:700;">corrected</span> under it</button>
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button></div>
  </div>`);
}
function loadDailyProductionForCurrentTab() {
  const t = dailyProductionActiveTab();
  if (t === 'printing')      loadDailyProductionPrinting();
  else if (t === 'die')      loadDailyProductionDie();
  else if (t === 'coatings') loadDailyProductionCoatings();
  else if (t === 'breaking') loadDailyProductionBreaking();
  else if (t === 'sorting')  loadDailyProductionSorting();
  else                       loadDailyProductionPasting();
}

// Hours (owner, 2026-11-11): automatic from QA's line clearance - each job on the machine from QA's start to its
// completion entry, work time 8:10 - 4:45 (an entry after 4:45 counts up to the entry). The green dot lists each
// job's time; a job with no QA entry is listed with no hours.
const _dpHoursJobs = {};
function dpHoursCell(row, sec) {
  const jobs = Array.isArray(row.hours_jobs) ? row.hours_jobs : [];
  const key = sec + '|' + row.machine;
  _dpHoursJobs[key] = { machine: row.machine, jobs };
  return `<span class="dp-hours">${row.hours_text ? esc(row.hours_text) : '—'}</span>${jobs.length ? ` <button class="lc-dot" title="Each job's time" onclick="dpHoursDetail(${esc(JSON.stringify(key))})"></button>` : ''}`;
}
function dpHoursDetail(key) {
  const d = _dpHoursJobs[key];
  if (!d) return;
  const hm = s => hm12(String(s || '').slice(11, 16));
  const rows = d.jobs.map(j => j.idle
    // QA cleared the last job with no New Job yet (owner, 2026-11-17): no hours until the next job's entry.
    ? `<tr><td style="padding:6px 8px;border-bottom:1px solid var(--border);white-space:nowrap;color:var(--text2);">${j.prev ? `<b>${esc(lcJobNo(j.prev))}</b> cleared` : 'Cleared'}</td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);white-space:nowrap;"><span style="color:#1d4ed8;font-weight:700;">${esc(hm(j.start))}</span> - <span style="color:var(--text2);">no new job yet</span></td>
      <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;color:var(--text2);">&mdash;</td></tr>`
    : `<tr><td style="padding:6px 8px;border-bottom:1px solid var(--border);white-space:nowrap;"><b>${esc(lcJobNo(j.job))}</b> ${esc(j.name || '')}</td>
    <td style="padding:6px 8px;border-bottom:1px solid var(--border);white-space:nowrap;">${j.no_qa ? '<span style="color:#b45309;font-weight:700;">no QA entry - no hours</span>'
      : `<span style="color:#1d4ed8;font-weight:700;">${esc(hm(j.start))}</span> - ${j.running ? '<span style="color:var(--text2);">still on the machine</span>' : `<span style="color:#15803d;font-weight:700;">${esc(hm(j.end))}</span>`}`}</td>
    <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;font-weight:700;">${j.no_qa ? '' : esc(jrDur(j.mins))}</td></tr>`).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:620px;">
    <h2>${esc(d.machine)} &middot; each job's time</h2>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">${rows}</table>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
// Days off (owner, 2026-11-11): Sundays are always off; add any other day (holiday, shutdown) - no work time on it.
async function openOffDays() {
  await ensureOffDays();
  const list = [..._offDays].sort();
  const rows = list.length ? list.map(d => `<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;border-bottom:1px solid var(--border);">
      <span><b>${esc(fmtDMY(d))}</b> <span style="color:var(--text2);font-size:12px;">${esc(new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' }))}</span></span>
      <button class="btn btn-sm" onclick="saveOffDays(${esc(JSON.stringify(list.filter(x => x !== d)))})" title="Make it a working day again">&#10005;</button></div>`).join('')
    : '<div style="color:var(--text2);padding:8px;">No days off set - only Sundays.</div>';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:440px;">
    <h2>Days off</h2>
    <div style="display:flex;gap:8px;margin-bottom:10px;"><input type="date" id="off-day-new" style="flex:1;"><button class="btn btn-primary btn-sm" onclick="addOffDay()">+ Add</button></div>
    <div style="max-height:320px;overflow:auto;border:1px solid var(--border);border-radius:8px;">${rows}</div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
function addOffDay() {
  const v = (document.getElementById('off-day-new') || {}).value || '';
  if (!v) { notify('Pick a date'); return; }
  if (new Date(v + 'T12:00:00').getDay() === 0) { notify('Sundays are always off'); return; }
  saveOffDays([..._offDays, v]);
}
async function saveOffDays(dates) {
  showSaving(true);
  try {
    const saved = await api('PUT', '/api/settings/off-days', { dates });
    _offDays = new Set(Array.isArray(saved) ? saved : []);
    notify('Days off saved');
    openOffDays();
    loadDailyProductionForCurrentTab();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function loadDailyProductionPrinting() {
  const dateEl = document.getElementById('dp-date');
  const body = document.getElementById('dp-printing-body');
  if (!dateEl || !body) return;
  const date = dateEl.value;
  if (!date) { body.innerHTML = '<div class="empty">Pick a date.</div>'; return; }
  body.innerHTML = '<div class="empty">Loading&hellip;</div>';
  try {
    const rows = await api('GET', `/api/reports/daily-production/printing/${encodeURIComponent(date)}`);
    renderDailyProductionPrinting(rows, date);
    dpShowCorrections('printing', date);
  } catch (e) {
    body.innerHTML = `<div class="empty">Error loading: ${esc(e.message)}</div>`;
  }
}

async function loadDailyProductionDie() {
  const dateEl = document.getElementById('dp-die-date');
  const body = document.getElementById('dp-die-body');
  if (!dateEl || !body) return;
  const date = dateEl.value;
  if (!date) { body.innerHTML = '<div class="empty">Pick a date.</div>'; return; }
  body.innerHTML = '<div class="empty">Loading&hellip;</div>';
  try {
    const rows = await api('GET', `/api/reports/daily-production/die/${encodeURIComponent(date)}`);
    renderDailyProductionDie(rows, date);
    dpShowCorrections('die', date);
  } catch (e) {
    body.innerHTML = `<div class="empty">Error loading: ${esc(e.message)}</div>`;
  }
}

async function loadDailyProductionCoatings() {
  const dateEl = document.getElementById('dp-coatings-date');
  const body = document.getElementById('dp-coatings-body');
  if (!dateEl || !body) return;
  const date = dateEl.value;
  if (!date) { body.innerHTML = '<div class="empty">Pick a date.</div>'; return; }
  body.innerHTML = '<div class="empty">Loading&hellip;</div>';
  try {
    const rows = await api('GET', `/api/reports/daily-production/coatings/${encodeURIComponent(date)}`);
    renderDailyProductionCoatings(rows, date);
    dpShowCorrections('coatings', date);
  } catch (e) {
    body.innerHTML = `<div class="empty">Error loading: ${esc(e.message)}</div>`;
  }
}

// Sorting mirrors Breaking, minus the roster: nothing on the Job Card feeds
// it, so the table starts empty and every row is one somebody added with +.
async function loadDailyProductionSorting() {
  const dateEl = document.getElementById('dp-sorting-date');
  const body = document.getElementById('dp-sorting-body');
  if (!dateEl || !body) return;
  const date = dateEl.value;
  if (!date) { body.innerHTML = '<div class="empty">Pick a date.</div>'; return; }
  body.innerHTML = '<div class="empty">Loading&hellip;</div>';
  try {
    const rows = await api('GET', `/api/reports/daily-production/sorting/${encodeURIComponent(date)}`);
    renderDailyProductionSorting(rows, date);
    dpShowCorrections('sorting', date);
  } catch (e) {
    body.innerHTML = `<div class="empty">Error loading: ${esc(e.message)}</div>`;
  }
}
function renderDailyProductionSorting(rows, date) {
  const body = document.getElementById('dp-sorting-body');
  if (!body) return;
  const editable = hasPerm('production_edit');
  const cellAttrs = editable ? '' : 'readonly disabled';
  const field = (row, name, extra) => `
      <td>
        <input type="text" ${cellAttrs} class="dp-cell${name === 'remarks' ? ' dp-remarks' : ''}" data-machine="${esc(row.operator)}" data-section="sorting" data-field="${name}"
               value="${esc(row[name] || '')}" placeholder="—" ${extra || ''}
               onblur="saveDailyProductionCell(this)">
      </td>`;
  const r = rows.map(row => `
    <tr>
      <td class="dp-machine">${esc(row.operator)}</td>
      ${field(row, 'sheets')}${field(row, 'hours', 'maxlength="6"')}${field(row, 'jobs')}${field(row, 'helper')}${field(row, 'remarks')}
      ${dpActionCell(!!row.is_custom)}
    </tr>`).join('');
  body.innerHTML = `
    <div class="dp-meta" style="margin-bottom:8px;color:var(--text2);font-size:13px;">
      ${esc(date)} &middot; ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} &middot; manual entry
    </div>
    <div class="dp-add-row-bar">
      <button class="dp-add-corner" onclick="addCustomDailyProductionRow()" title="Add a sorting entry">+</button>
    </div>
    <div class="dp-table-wrap">
      <table class="dp-table" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th>Operator</th><th>Sheets</th><th>Hours</th><th>Jobs</th>
            <th>Helper</th><th>Remarks</th><th class="dp-action"></th>
          </tr>
        </thead>
        <tbody>${r || `<tr><td colspan="7" class="empty" style="padding:18px;text-align:center;color:var(--text3);font-style:italic;">No sorting entries for this date. Use + to add one.</td></tr>`}</tbody>
      </table>
    </div>`;
}
async function loadDailyProductionBreaking() {
  const dateEl = document.getElementById('dp-breaking-date');
  const body = document.getElementById('dp-breaking-body');
  if (!dateEl || !body) return;
  const date = dateEl.value;
  if (!date) { body.innerHTML = '<div class="empty">Pick a date.</div>'; return; }
  body.innerHTML = '<div class="empty">Loading&hellip;</div>';
  try {
    const rows = await api('GET', `/api/reports/daily-production/breaking/${encodeURIComponent(date)}`);
    renderDailyProductionBreaking(rows, date);
    dpShowCorrections('breaking', date);
  } catch (e) {
    body.innerHTML = `<div class="empty">Error loading: ${esc(e.message)}</div>`;
  }
}

function renderDailyProductionBreaking(rows, date) {
  const body = document.getElementById('dp-breaking-body');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<div class="empty">No breaking operators configured. Add operators on any machine with the "Breaking" role under Users &rarr; Operators.</div>';
    return;
  }
  const editable = hasPerm('production_edit');
  const cellAttrs = editable ? '' : 'readonly disabled';
  const r = rows.map(row => `
    <tr>
      <td class="dp-machine">${esc(row.operator)}${row.operator_ur ? ` <span class="urdu" dir="rtl" lang="ur" style="margin-left:8px;font-weight:600;">${esc(row.operator_ur)}</span>` : ''}</td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.operator)}" data-section="breaking" data-field="sheets"
               value="${esc(row.sheets || '')}" placeholder="—"
               onblur="saveDailyProductionCell(this)">
      </td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.operator)}" data-section="breaking" data-field="hours"
               value="${esc(row.hours || '')}" placeholder="—" maxlength="6"
               onblur="saveDailyProductionCell(this)">
      </td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.operator)}" data-section="breaking" data-field="jobs"
               value="${esc(row.jobs || '')}" placeholder="—"
               onblur="saveDailyProductionCell(this)">
      </td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.operator)}" data-section="breaking" data-field="helper"
               value="${esc(row.helper || '')}" placeholder="—"
               onblur="saveDailyProductionCell(this)">
      </td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell dp-remarks" data-machine="${esc(row.operator)}" data-section="breaking" data-field="remarks"
               value="${esc(row.remarks || '')}" placeholder="—"
               onblur="saveDailyProductionCell(this)">
      </td>
      ${dpActionCell(!!row.is_custom)}
    </tr>`).join('');

  body.innerHTML = `
    <div class="dp-meta" style="margin-bottom:8px;color:var(--text2);font-size:13px;">
      ${esc(date)} &middot; ${rows.length} operator${rows.length === 1 ? '' : 's'} &middot; manual entry
    </div>
    <div class="dp-add-row-bar">
      <button class="dp-add-corner" onclick="addCustomDailyProductionRow()" title="Add a row for an ad-hoc machine or person">+</button>
    </div>
    <div class="dp-table-wrap">
      <table class="dp-table" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th>Operator</th><th>Sheets</th><th>Hours</th><th>Jobs</th>
            <th>Helper</th><th>Remarks</th><th class="dp-action"></th>
          </tr>
        </thead>
        <tbody>${r}</tbody>
      </table>
    </div>`;
}

async function loadDailyProductionPasting() {
  const dateEl = document.getElementById('dp-pasting-date');
  const body = document.getElementById('dp-pasting-body');
  if (!dateEl || !body) return;
  const date = dateEl.value;
  if (!date) { body.innerHTML = '<div class="empty">Pick a date.</div>'; return; }
  body.innerHTML = '<div class="empty">Loading&hellip;</div>';
  try {
    const rows = await api('GET', `/api/reports/daily-production/pasting/${encodeURIComponent(date)}`);
    renderDailyProductionPasting(rows, date);
    dpShowCorrections('pasting', date);
  } catch (e) {
    body.innerHTML = `<div class="empty">Error loading: ${esc(e.message)}</div>`;
  }
}

function renderDailyProductionPasting(rows, date) {
  const body = document.getElementById('dp-pasting-body');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<div class="empty">No pasting machines configured. Add machines with the "Pasting" role under Users &rarr; Operators.</div>';
    return;
  }
  const totals = rows.reduce((t, r) => ({
    units: t.units + (+r.units || 0),
    // r.jobs is now a display string like "E-152, E-153" — use jobs_count
    // for the numeric total (falls back to +r.jobs for legacy/custom rows).
    jobs:  t.jobs  + (+(r.jobs_count ?? r.jobs) || 0),
    waste: t.waste + (parseInt(String(r.waste || '').replace(/[^0-9-]/g, ''), 10) || 0),
  }), { units: 0, jobs: 0, waste: 0 });

  const editable = hasPerm('production_edit');
  const cellAttrs = editable ? '' : 'readonly disabled';
  // Pasting stores the numeric value in `sheets` server-side but the
  // column is labelled "Units" — a custom row's Units input maps to
  // the `sheets` field on the PUT body.
  const editableCell = (row, field, opts) => {
    const o = opts || {};
    return `<input type="text" ${cellAttrs} class="dp-cell${o.cls ? ' ' + o.cls : ''}"
            data-machine="${esc(row.machine)}" data-section="pasting" data-field="${field}"
            value="${esc(row[field] || row[o.from] || '')}" placeholder="—" ${o.attrs || ''}
            onblur="saveDailyProductionCell(this)">`;
  };
  const r = rows.map(row => row.is_custom ? `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td>${editableCell(row, 'sheets', { from: 'units' })}</td>
      <td>${editableCell(row, 'waste')}</td>
      <td>${editableCell(row, 'hours', { attrs: 'maxlength="6"' })}</td>
      <td>${editableCell(row, 'jobs')}</td>
      <td>${editableCell(row, 'operators_text', { from: 'operators' })}</td>
      <td>${editableCell(row, 'remarks', { cls: 'dp-remarks' })}</td>
      ${dpActionCell(true)}
    </tr>` : `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td class="dp-num">${row.units ? Number(row.units).toLocaleString() : '—'}</td>
      <td class="dp-num">${row.waste ? Number(row.waste).toLocaleString() : '—'}</td>
      <td>${dpHoursCell(row, 'pasting')}</td>
      <td>${row.jobs ? esc(row.jobs) : '—'}</td>
      <td>${row.operators ? esc(row.operators) : '—'}</td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell dp-remarks" data-machine="${esc(row.machine)}" data-section="pasting" data-field="remarks"
               value="${esc(row.remarks || '')}" placeholder="—"
               onblur="saveDailyProductionCell(this)">
      </td>
      ${dpActionCell(false)}
    </tr>`).join('');

  body.innerHTML = `
    <div class="dp-meta" style="margin-bottom:8px;color:var(--text2);font-size:13px;">
      ${esc(date)} &middot; ${totals.jobs} job${totals.jobs === 1 ? '' : 's'} across ${rows.length} machine${rows.length === 1 ? '' : 's'} &middot;
      ${totals.units.toLocaleString()} units pasted &middot; ${totals.waste.toLocaleString()} waste
    </div>
    <div class="dp-add-row-bar">
      <button class="dp-add-corner" onclick="addCustomDailyProductionRow()" title="Add a row for an ad-hoc machine or person">+</button>
    </div>
    <div class="dp-table-wrap">
      <table class="dp-table" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th>Machine</th><th>Units</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
            <th>Operator</th><th>Remarks</th><th class="dp-action"></th>
          </tr>
        </thead>
        <tbody>${r}</tbody>
      </table>
    </div>`;
}

function renderDailyProductionCoatings(rows, date) {
  const body = document.getElementById('dp-coatings-body');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<div class="empty">No coating machines configured. Add machines with the "Coatings" or "Embellishments" role under Users &rarr; Operators.</div>';
    return;
  }
  const totals = rows.reduce((t, r) => ({
    sheets: t.sheets + (+r.sheets || 0),
    jobs:   t.jobs   + (+(r.jobs_count ?? r.jobs) || 0),
    waste:  t.waste  + (parseInt(String(r.waste || '').replace(/[^0-9-]/g, ''), 10) || 0),
  }), { sheets: 0, jobs: 0, waste: 0 });

  const editable = hasPerm('production_edit');
  const cellAttrs = editable ? '' : 'readonly disabled';
  const editableCell = (row, field, opts) => {
    const o = opts || {};
    return `<input type="text" ${cellAttrs} class="dp-cell${o.cls ? ' ' + o.cls : ''}"
            data-machine="${esc(row.machine)}" data-section="coatings" data-field="${field}"
            value="${esc(row[field] || row[o.from] || '')}" placeholder="—" ${o.attrs || ''}
            onblur="saveDailyProductionCell(this)">`;
  };
  const r = rows.map(row => row.is_custom ? `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td>${editableCell(row, 'sheets')}</td>
      <td>${editableCell(row, 'waste')}</td>
      <td>${editableCell(row, 'hours', { attrs: 'maxlength="6"' })}</td>
      <td>${editableCell(row, 'jobs')}</td>
      <td>${editableCell(row, 'blankets')}</td>
      <td>${editableCell(row, 'operators_text', { from: 'operators' })}</td>
      <td>${editableCell(row, 'remarks', { cls: 'dp-remarks' })}</td>
      ${dpActionCell(true)}
    </tr>` : `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td class="dp-num">${row.sheets ? Number(row.sheets).toLocaleString() : '—'}</td>
      <td class="dp-num">${row.waste ? Number(row.waste).toLocaleString() : '—'}</td>
      <td>${dpHoursCell(row, 'coatings')}</td>
      <td>${row.jobs ? esc(row.jobs) : '—'}</td>
      <td><input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.machine)}" data-section="coatings" data-field="blankets"
                 value="${esc(row.blankets || '')}" placeholder="—" onblur="saveDailyProductionCell(this)"></td>
      <td>${row.operators ? esc(row.operators) : '—'}</td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell dp-remarks" data-machine="${esc(row.machine)}" data-section="coatings" data-field="remarks"
               value="${esc(row.remarks || '')}" placeholder="${esc(row.finishes || '—')}"
               onblur="saveDailyProductionCell(this)">
      </td>
      ${dpActionCell(false)}
    </tr>`).join('');

  body.innerHTML = `
    <div class="dp-meta" style="margin-bottom:8px;color:var(--text2);font-size:13px;">
      ${esc(date)} &middot; ${totals.jobs} job-pass${totals.jobs === 1 ? '' : 'es'} across ${rows.length} machine${rows.length === 1 ? '' : 's'} &middot;
      ${totals.sheets.toLocaleString()} sheets &middot; ${totals.waste.toLocaleString()} waste
    </div>
    <div class="dp-add-row-bar">
      <button class="dp-add-corner" onclick="addCustomDailyProductionRow()" title="Add a row for an ad-hoc machine or person">+</button>
    </div>
    <div class="dp-table-wrap">
      <table class="dp-table" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th>Machine</th><th>Sheets</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
            <th>Blankets</th><th>Operator</th><th>Remarks</th><th class="dp-action"></th>
          </tr>
        </thead>
        <tbody>${r}</tbody>
      </table>
    </div>`;
}

function renderDailyProductionDie(rows, date) {
  const body = document.getElementById('dp-die-body');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<div class="empty">No die-cutting machines configured. Add machines with the "Die Cutting" role under Users &rarr; Operators.</div>';
    return;
  }
  const totals = rows.reduce((t, r) => ({
    sheets: t.sheets + (+r.sheets || 0),
    jobs:   t.jobs   + (+(r.jobs_count ?? r.jobs) || 0),
    waste:  t.waste  + (parseInt(String(r.waste || '').replace(/[^0-9-]/g, ''), 10) || 0),
  }), { sheets: 0, jobs: 0, waste: 0 });

  const editable = hasPerm('production_edit');
  const cellAttrs = editable ? '' : 'readonly disabled';
  const editableCell = (row, field, opts) => {
    const o = opts || {};
    return `<input type="text" ${cellAttrs} class="dp-cell${o.cls ? ' ' + o.cls : ''}"
            data-machine="${esc(row.machine)}" data-section="die" data-field="${field}"
            value="${esc(row[field] || row[o.from] || '')}" placeholder="—" ${o.attrs || ''}
            onblur="saveDailyProductionCell(this)">`;
  };
  const r = rows.map(row => row.is_custom ? `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td>${editableCell(row, 'sheets')}</td>
      <td>${editableCell(row, 'waste')}</td>
      <td>${editableCell(row, 'hours', { attrs: 'maxlength="6"' })}</td>
      <td>${editableCell(row, 'jobs')}</td>
      <td>${editableCell(row, 'make_ready')}</td>
      <td>${editableCell(row, 'settings')}</td>
      <td>${editableCell(row, 'operators_text', { from: 'operators' })}</td>
      <td>${editableCell(row, 'remarks', { cls: 'dp-remarks' })}</td>
      ${dpActionCell(true)}
    </tr>` : `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td class="dp-num">${row.sheets ? Number(row.sheets).toLocaleString() : '—'}</td>
      <td class="dp-num">${row.waste ? Number(row.waste).toLocaleString() : '—'}</td>
      <td>${dpHoursCell(row, 'die')}</td>
      <td>${row.jobs ? esc(row.jobs) : '—'}</td>
      <td><input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.machine)}" data-section="die" data-field="make_ready"
                 value="${esc(row.make_ready || '')}" placeholder="—" onblur="saveDailyProductionCell(this)"></td>
      <td><input type="text" ${cellAttrs} class="dp-cell" data-machine="${esc(row.machine)}" data-section="die" data-field="settings"
                 value="${esc(row.settings || '')}" placeholder="—" onblur="saveDailyProductionCell(this)"></td>
      <td>${row.operators ? esc(row.operators) : '—'}</td>
      <td>
        <input type="text" ${cellAttrs} class="dp-cell dp-remarks" data-machine="${esc(row.machine)}" data-section="die" data-field="remarks"
               value="${esc(row.remarks || '')}" placeholder="—"
               onblur="saveDailyProductionCell(this)">
        ${row.embellish_note ? `<div class="dp-embellish-note" title="Embellishment jobs done on this machine today - 'also done at the same time' = done in the same run as die cutting, its sheets counted once">${esc(row.embellish_note)}</div>` : ''}
      </td>
      ${dpActionCell(false)}
    </tr>`).join('');

  body.innerHTML = `
    <div class="dp-meta" style="margin-bottom:8px;color:var(--text2);font-size:13px;">
      ${esc(date)} &middot; ${totals.jobs} job${totals.jobs === 1 ? '' : 's'} across ${rows.length} machine${rows.length === 1 ? '' : 's'} &middot;
      ${totals.sheets.toLocaleString()} sheets &middot; ${totals.waste.toLocaleString()} waste
    </div>
    <div class="dp-add-row-bar">
      <button class="dp-add-corner" onclick="addCustomDailyProductionRow()" title="Add a row for an ad-hoc machine or person">+</button>
    </div>
    <div class="dp-table-wrap">
      <table class="dp-table" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th>Machine</th><th>Sheets</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
            <th>Make Ready</th><th>Settings</th><th>Operator</th><th>Remarks</th><th class="dp-action"></th>
          </tr>
        </thead>
        <tbody>${r}</tbody>
      </table>
    </div>`;
}

// Printing sheets breakdown ("2000, made of 1200x3 and 800x1") behind the
// green dot next to a machine's sheets total. Rebuilt on every render;
// read by showPrintBreakdown() below.
let _dpPrintBreakdownByMachine = {};
function renderDailyProductionPrinting(rows, date) {
  const body = document.getElementById('dp-printing-body');
  if (!body) return;
  _dpPrintBreakdownByMachine = {};
  rows.forEach(row => { _dpPrintBreakdownByMachine[row.machine] = row.print_breakdown || []; });
  if (!rows.length) {
    body.innerHTML = '<div class="empty">No printing machines configured. Add machines with the "Printing" role under Users &rarr; Operators.</div>';
    return;
  }
  // Totals row across all machines for the day — handy at-a-glance.
  // r.jobs and r.plates are per-job display strings ("E-152, E-153" /
  // "E-152-4 / E-153-3+1"); jobs_count and plates_count carry the numeric
  // aggregates the footer needs. Falls back to the raw field for
  // custom/legacy rows that lack the *_count sidecar.
  const totals = rows.reduce((t, r) => ({
    sheets: t.sheets + (+r.sheets || 0),
    jobs:   t.jobs   + (+(r.jobs_count   ?? r.jobs)   || 0),
    plates: t.plates + (+(r.plates_count ?? r.plates) || 0),
    waste:  t.waste  + (parseInt(String(r.waste || '').replace(/[^0-9-]/g, ''), 10) || 0),
  }), { sheets: 0, jobs: 0, plates: 0, waste: 0 });

  const editable = hasPerm('production_edit');
  const cellAttrs = editable ? '' : 'readonly disabled';
  // Auto rows render auto-derived cells as plain text; custom (admin-
  // added) rows render every cell as a free input so the user can
  // fill in everything manually.
  const editableCell = (row, field, opts) => {
    const o = opts || {};
    return `<input type="text" ${cellAttrs} class="dp-cell${o.cls ? ' ' + o.cls : ''}"
            data-machine="${esc(row.machine)}" data-section="printing" data-field="${field}"
            value="${esc(row[field] || row[o.from] || '')}" placeholder="—" ${o.attrs || ''}
            onblur="saveDailyProductionCell(this)">`;
  };
  const r = rows.map(row => row.is_custom ? `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td>${editableCell(row, 'sheets')}</td>
      <td>${editableCell(row, 'waste')}</td>
      <td>${editableCell(row, 'hours', { attrs: 'maxlength="6"' })}</td>
      <td>${editableCell(row, 'jobs')}</td>
      <td>${editableCell(row, 'colors')}</td>
      <td>${editableCell(row, 'plates')}</td>
      <td>${editableCell(row, 'operators_text', { from: 'operators' })}</td>
      <td>${editableCell(row, 'remarks', { cls: 'dp-remarks' })}</td>
      ${dpActionCell(true)}
    </tr>` : `
    <tr>
      <td class="dp-machine">${esc(row.machine)}</td>
      <td class="dp-num">${row.sheets ? Number(row.sheets).toLocaleString() : '—'}${row.print_breakdown && row.print_breakdown.length ? ` <span class="dp-breakdown-dot" title="Show breakdown" onclick="showPrintBreakdown('${esc(row.machine)}')">&#9656;</span>` : ''}</td>
      <td class="dp-num">${row.waste ? Number(row.waste).toLocaleString() : '—'}</td>
      <td>${dpHoursCell(row, 'printing')}</td>
      <td>${row.jobs ? esc(row.jobs) : '—'}</td>
      <td>${row.colors ? esc(row.colors) : '—'}</td>
      <td>${row.plates ? esc(row.plates) : '—'}</td>
      <td>${row.operators ? esc(row.operators) : '—'}</td>
      <td><input type="text" ${cellAttrs} class="dp-cell dp-remarks" data-machine="${esc(row.machine)}" data-section="printing" data-field="remarks"
                 value="${esc(row.remarks || '')}" placeholder="—" onblur="saveDailyProductionCell(this)">
        ${row.embellish_note ? `<div class="dp-embellish-note" title="Lacquer done on this printing machine in the same run - its sheets counted once, here">${esc(row.embellish_note)}</div>` : ''}</td>
      ${dpActionCell(false)}
    </tr>`).join('');

  body.innerHTML = `
    <div class="dp-meta" style="margin-bottom:8px;color:var(--text2);font-size:13px;">
      ${esc(date)} &middot; ${totals.jobs} job${totals.jobs === 1 ? '' : 's'} across ${rows.length} machine${rows.length === 1 ? '' : 's'} &middot;
      ${totals.sheets.toLocaleString()} sheets &middot; ${totals.waste.toLocaleString()} waste &middot; ${totals.plates} plates
    </div>
    <div class="dp-add-row-bar">
      <button class="dp-add-corner" onclick="addCustomDailyProductionRow()" title="Add a row for an ad-hoc machine or person">+</button>
    </div>
    <div class="dp-table-wrap">
      <table class="dp-table" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr>
            <th>Machine</th><th>Sheets</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
            <th>Colors</th><th>Plates</th><th>Operator</th><th>Remarks</th><th class="dp-action"></th>
          </tr>
        </thead>
        <tbody>${r}</tbody>
      </table>
    </div>`;
}

// Green breakdown dot next to a machine's Sheets total on the Printing
// register — lists exactly which entries made up that sum, each shown as
// "base x multiplier" (a plain single entry shows "x1") so a 2000 total
// made of one 1200x3 pass and one 800 pass reads as "1200 x 3" / "800 x 1".
// Sheets actually run through the machine when a job was printed Nx. The
// Sheets column counts each entry once (1,452); this counts it per pass
// (1,452 x 2). Returns null when nothing on that machine had a multiplier,
// so the second figure only shows where it says something different.
function printedSheetsWithMultiplier(row) {
  const list = Array.isArray(row && row.print_breakdown) ? row.print_breakdown : [];
  if (!list.length) return null;
  let total = 0, anyMult = false;
  for (const e of list) {
    const { base, mult } = parseQtyMult(e && e.qty);
    total += base * mult;
    if (mult > 1) anyMult = true;
  }
  return anyMult ? total : null;
}
function showPrintBreakdown(machine) {
  const entries = _dpPrintBreakdownByMachine[machine] || [];
  const rowsHtml = entries.length
    ? entries.map(e => {
        const { base, mult } = parseQtyMult(e.qty);
        return `<div class="pm-breakdown-row"><b>${base.toLocaleString()}</b> &times; ${mult} <span style="color:var(--text2);">(E-${e.job_id}${mult > 1 ? `, total ${(base * mult).toLocaleString()}` : ''})</span></div>`;
      }).join('')
    : '<div class="empty">No entries.</div>';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:420px;">
    <h2>${esc(machine)} — Sheets Breakdown</h2>
    ${rowsHtml}
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}

// Remove a custom row from a Daily Production tab. Draft rows (added
// via + but not yet saved) just yank from the DOM. Saved custom rows
// also fire the DELETE endpoint so they don't reappear on refresh.
// Auto-derived rows (role-tagged machines) aren't removable.
async function removeCustomDailyProductionRow(btn) {
  const row = btn.closest('tr');
  if (!row) return;
  const draftId = row.dataset.draft;
  if (draftId) { row.remove(); return; }
  const anyCell = row.querySelector('.dp-cell[data-machine]');
  if (!anyCell) return;
  const machine = anyCell.dataset.machine;
  const section = anyCell.dataset.section;
  if (!machine || !section) return;
  if (!confirm(`Remove ${machine} from this date's ${section} register?`)) return;
  const dateElId = section === 'printing' ? 'dp-date' : `dp-${section}-date`;
  const date = (document.getElementById(dateElId) || {}).value;
  if (!date) return;
  try {
    await api('DELETE', `/api/reports/daily-production/${section}/${encodeURIComponent(date)}/${encodeURIComponent(machine)}`);
    row.remove();
  } catch (e) {
    notify('Could not remove: ' + e.message);
  }
}

// Trailing action cell rendered at the end of each row. Custom + draft
// rows get a × button; auto rows get an empty placeholder so the row
// shape stays consistent across the table.
function dpActionCell(removable) {
  return removable
    ? `<td class="dp-action"><button class="dp-row-remove" onclick="removeCustomDailyProductionRow(this)" title="Remove this row">&times;</button></td>`
    : `<td class="dp-action"></td>`;
}

// Add a draft (unsaved) ad-hoc row to the current section's table.
// The Machine / Operator cell starts empty + editable; the operator
// types in a name + any cell values, and on blur the row saves to the
// server with whatever's been filled in. Refresh clears unsaved drafts.
function addCustomDailyProductionRow() {
  const section = dailyProductionActiveTab();
  const body = document.getElementById(`dp-${section}-body`);
  const tbody = body && body.querySelector('.dp-table tbody');
  if (!tbody) { notify('Load the section first.'); return; }
  const draftId = 'd' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
  tbody.insertAdjacentHTML('beforeend', renderDraftRowHtml(section, draftId));
  const firstInput = tbody.querySelector(`tr[data-draft="${draftId}"] input`);
  if (firstInput) firstInput.focus();
}

// Per-section draft row HTML. Every cell is a free input — including
// the machine/operator name column — because there's no auto data
// behind an ad-hoc row.
function renderDraftRowHtml(section, draftId) {
  const cell = (field, opts) => {
    const o = opts || {};
    const cls = ['dp-cell'];
    if (o.cls) cls.push(o.cls);
    return `<td>
      <input type="text" class="${cls.join(' ')}"
             data-draft="${esc(draftId)}" data-section="${esc(section)}" data-field="${esc(field)}"
             placeholder="${esc(o.ph || '—')}" ${o.attrs || ''}
             onblur="saveDailyProductionCell(this)">
    </td>`;
  };
  if (section === 'printing') {
    return `<tr data-draft="${esc(draftId)}">
      ${cell('machine', { ph: 'Machine', cls: 'dp-cell-name' })}
      ${cell('sheets',  { ph: '0' })}
      ${cell('waste',   { ph: '0' })}
      ${cell('hours',   { ph: '—', attrs: 'maxlength="6"' })}
      ${cell('jobs',    { ph: '0' })}
      ${cell('colors',  { ph: '—' })}
      ${cell('plates',  { ph: '0' })}
      ${cell('operators_text', { ph: '—' })}
      ${cell('remarks', { ph: '—', cls: 'dp-remarks' })}
      ${dpActionCell(true)}
    </tr>`;
  }
  if (section === 'die') {
    return `<tr data-draft="${esc(draftId)}">
      ${cell('machine', { ph: 'Machine', cls: 'dp-cell-name' })}
      ${cell('sheets',  { ph: '0' })}
      ${cell('waste',   { ph: '0' })}
      ${cell('hours',   { ph: '—', attrs: 'maxlength="6"' })}
      ${cell('jobs',    { ph: '0' })}
      ${cell('make_ready', { ph: '—' })}
      ${cell('settings',   { ph: '—' })}
      ${cell('operators_text', { ph: '—' })}
      ${cell('remarks', { ph: '—', cls: 'dp-remarks' })}
      ${dpActionCell(true)}
    </tr>`;
  }
  if (section === 'coatings') {
    return `<tr data-draft="${esc(draftId)}">
      ${cell('machine', { ph: 'Machine', cls: 'dp-cell-name' })}
      ${cell('sheets',  { ph: '0' })}
      ${cell('waste',   { ph: '0' })}
      ${cell('hours',   { ph: '—', attrs: 'maxlength="6"' })}
      ${cell('jobs',    { ph: '0' })}
      ${cell('blankets',{ ph: '—' })}
      ${cell('operators_text', { ph: '—' })}
      ${cell('remarks', { ph: '—', cls: 'dp-remarks' })}
      ${dpActionCell(true)}
    </tr>`;
  }
  if (section === 'breaking' || section === 'sorting') {
    return `<tr data-draft="${esc(draftId)}">
      ${cell('machine', { ph: 'Operator', cls: 'dp-cell-name' })}
      ${cell('sheets',  { ph: '0' })}
      ${cell('hours',   { ph: '—', attrs: 'maxlength="6"' })}
      ${cell('jobs',    { ph: '0' })}
      ${cell('helper',  { ph: '—' })}
      ${cell('remarks', { ph: '—', cls: 'dp-remarks' })}
      ${dpActionCell(true)}
    </tr>`;
  }
  // pasting
  return `<tr data-draft="${esc(draftId)}">
    ${cell('machine', { ph: 'Machine', cls: 'dp-cell-name' })}
    ${cell('sheets',  { ph: '0' })}
    ${cell('waste',   { ph: '0' })}
    ${cell('hours',   { ph: '—', attrs: 'maxlength="6"' })}
    ${cell('jobs',    { ph: '0' })}
    ${cell('operators_text', { ph: '—' })}
    ${cell('remarks', { ph: '—', cls: 'dp-remarks' })}
    ${dpActionCell(true)}
  </tr>`;
}

async function saveDailyProductionCell(input) {
  const section = input.dataset.section || 'printing';
  const dateElId = section === 'printing' ? 'dp-date' : `dp-${section}-date`;
  const dateEl = document.getElementById(dateElId);
  if (!dateEl || !dateEl.value) return;
  const date = dateEl.value;

  // Draft rows: the machine name lives in a sibling input on the same
  // row instead of data-machine. Skip the save until that name's been
  // typed so we never create a daily_production_notes row keyed by ''.
  const draftId = input.dataset.draft;
  let machine = input.dataset.machine;
  let scopeSel;
  if (draftId) {
    const row = input.closest('tr');
    const nameEl = row && row.querySelector(`.dp-cell[data-field="machine"][data-draft="${CSS.escape(draftId)}"]`);
    machine = nameEl ? (nameEl.value || '').trim() : '';
    if (!machine) return;
    scopeSel = `.dp-cell[data-draft="${CSS.escape(draftId)}"][data-section="${CSS.escape(section)}"]`;
  } else {
    if (!machine) return;
    scopeSel = `.dp-cell[data-machine="${CSS.escape(machine)}"][data-section="${CSS.escape(section)}"]`;
  }

  // Gather every editable cell on this row so a partial update doesn't
  // wipe sibling fields. The 'machine' input is the URL key, not a body
  // field — skip it. Map data-field='operators_text' through unchanged.
  const body = {};
  document.querySelectorAll(scopeSel).forEach(el => {
    if (el.dataset.field === 'machine') return;
    body[el.dataset.field] = el.value.trim();
  });
  try {
    await api('PUT', `/api/reports/daily-production/${section}/${encodeURIComponent(date)}/${encodeURIComponent(machine)}`, body);
  } catch (e) {
    notify('Save failed: ' + e.message);
  }
}

// One-shot Daily Production print: fetches every section in parallel and
// lays them out across three pages — Printing alone, Die Cutting alone, then
// Coating, Breaking, Pasting and Sorting together — opens the browser print
// dialog, then cleans up. Everything else on the page is hidden via
// @media print while the dp-print-root is visible.
async function printDailyRegister(mode) {
  if (typeof mode !== 'string') { dpPrintChooser(); return; }   // Original, Corrected or Both (owner, 2026-11-02)
  // Whichever date picker the user touched last — they're all kept in
  // sync, so any of them is fine.
  const date = (document.getElementById('dp-date')         || {}).value
            || (document.getElementById('dp-die-date')     || {}).value
            || (document.getElementById('dp-coatings-date')|| {}).value
            || (document.getElementById('dp-pasting-date') || {}).value
            || (document.getElementById('dp-sorting-date') || {}).value;
  if (!date) { notify('Pick a date first'); return; }
  showSaving(true);
  let printing, die, coatings, breaking, pasting, sorting, corrected;
  try {
    [printing, die, coatings, breaking, pasting, sorting, corrected] = await Promise.all([
      api('GET', `/api/reports/daily-production/printing/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/die/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/coatings/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/breaking/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/pasting/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/sorting/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production-corrected/${encodeURIComponent(date)}`),
    ]);
  } catch (e) {
    notify('Could not load all sections: ' + e.message);
    showSaving(false);
    return;
  }
  showSaving(false);

  // Breaking — saved cells come from the new endpoint. Pad up to a
  // minimum number of rows so the printed register always has space
  // for hand-written extras.
  const PERSON_MIN_ROWS = 5;
  const personRows = (list) => {
    const rows = Array.isArray(list) ? list.slice() : [];
    while (rows.length < PERSON_MIN_ROWS) {
      rows.push({ operator: '', operator_ur: '', sheets: '', hours: '', jobs: '', helper: '', remarks: '' });
    }
    return rows.map(p => `
      <tr>
        <td class="m">${esc(p.operator || '')}${p.operator_ur ? ` <span class="urdu" dir="rtl" lang="ur">${esc(p.operator_ur)}</span>` : ''}</td>
        <td class="n">${esc(p.sheets  || '')}</td>
        <td>${esc(p.hours   || '')}</td>
        <td class="n">${esc(p.jobs    || '')}</td>
        <td>${esc(p.helper  || '')}</td>
        <td>${esc(p.remarks || '')}</td>
      </tr>`).join('');
  };
  const breakingRows = personRows(breaking);
  const sortingRows  = personRows(sorting);

  const dateNice = (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : date;
  })();

  const cellText = v => (v === 0 || v) && String(v).length ? esc(String(v)) : '—';
  const numCell = v => (v && v !== 0) ? esc(Number(v).toLocaleString()) : '—';

  // A machine that ran a job 2x/3x shows the run total under the plain sheet
  // count, in the same green the on-screen breakdown dot uses.
  const sheetsCell = (r) => {
    const withMult = printedSheetsWithMultiplier(r);
    return numCell(r.sheets) + (withMult !== null
      ? `<div style="color:#166534;font-weight:700;">${Number(withMult).toLocaleString()}</div>` : '');
  };
  const printingRows = printing.map(r => `
    <tr>
      <td class="m">${esc(r.machine)}</td><td class="n">${sheetsCell(r)}</td>
      <td class="n">${numCell(r.waste)}</td>
      <td>${cellText(r.hours)}</td><td class="n">${cellText(r.jobs)}</td>
      <td>${cellText(r.colors)}</td><td class="n">${cellText(r.plates)}</td>
      <td>${cellText(r.operators)}</td><td>${cellText(r.remarks)}</td>
    </tr>`).join('') || '<tr><td colspan="9" class="empty">No printing activity.</td></tr>';

  const dieRows = die.map(r => `
    <tr>
      <td class="m">${esc(r.machine)}</td><td class="n">${numCell(r.sheets)}</td>
      <td class="n">${numCell(r.waste)}</td>
      <td>${cellText(r.hours)}</td><td class="n">${cellText(r.jobs)}</td>
      <td>${cellText(r.make_ready)}</td><td>${cellText(r.settings)}</td>
      <td>${cellText(r.operators)}</td><td>${cellText([r.remarks, r.embellish_note].filter(Boolean).join(' · '))}</td>
    </tr>`).join('') || '<tr><td colspan="9" class="empty">No die-cutting activity.</td></tr>';

  const coatingsRows = coatings.map(r => `
    <tr>
      <td class="m">${esc(r.machine)}</td><td class="n">${numCell(r.sheets)}</td>
      <td class="n">${numCell(r.waste)}</td>
      <td>${cellText(r.hours)}</td><td class="n">${cellText(r.jobs)}</td>
      <td>${cellText(r.blankets)}</td>
      <td>${cellText(r.operators)}</td><td>${cellText(r.remarks || r.finishes)}</td>
    </tr>`).join('') || '<tr><td colspan="8" class="empty">No coatings activity.</td></tr>';

  const pastingRows = pasting.map(r => `
    <tr>
      <td class="m">${esc(r.machine)}</td><td class="n">${numCell(r.units)}</td>
      <td class="n">${numCell(r.waste)}</td>
      <td>${cellText(r.hours)}</td><td class="n">${cellText(r.jobs)}</td>
      <td>${cellText(r.operators)}</td><td>${cellText(r.remarks)}</td>
    </tr>`).join('') || '<tr><td colspan="7" class="empty">No pasting activity.</td></tr>';

  // Every printed sheet carries the letterhead, so each page opens with the
  // block naming the sections on it. Printing and Die Cutting get a page
  // each; the four shorter sections share the third.
  const regHeading = (sections) => `<div style="margin-bottom:6mm;">${reportPrintHeading({
    title: 'DAILY PRODUCTION REGISTER',
    scope: sections + (mode === 'corrected' ? ' · Corrected' : mode === 'both' ? ' · Original + Corrected' : ''),
    dateText: `Date: ${dateNice}`,
  })}</div>`;
  const html = `
    <div class="dp-print-page">
      ${regHeading('Printing')}
      <h3 class="dp-print-sec">PRINTING</h3>
      <table class="dp-print-tbl"><thead><tr>
        <th>Machine</th><th>Sheets</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
        <th>Colors</th><th>Plates</th><th>Operator</th><th>Remarks</th>
      </tr></thead><tbody>${printingRows}</tbody></table>
    </div>
    <div class="dp-print-page dp-print-break">
      ${regHeading('Die Cutting')}
      <h3 class="dp-print-sec">DIE CUTTING</h3>
      <table class="dp-print-tbl"><thead><tr>
        <th>Machine</th><th>Sheets</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
        <th>Make Ready</th><th>Settings</th><th>Operator</th><th>Remarks</th>
      </tr></thead><tbody>${dieRows}</tbody></table>
    </div>
    <div class="dp-print-page dp-print-break">
      ${regHeading('Coating · Breaking · Pasting · Sorting')}
      <h3 class="dp-print-sec">U.V — SPOT U.V (COATINGS)</h3>
      <table class="dp-print-tbl"><thead><tr>
        <th>Machine</th><th>Sheets</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
        <th>Blankets</th><th>Operator</th><th>Remarks</th>
      </tr></thead><tbody>${coatingsRows}</tbody></table>

      <h3 class="dp-print-sec">BREAKING</h3>
      <table class="dp-print-tbl dp-print-tbl-empty"><thead><tr>
        <th>Operator</th><th>Sheets</th><th>Hours</th><th>Jobs</th>
        <th>Helper</th><th>Remarks</th>
      </tr></thead><tbody>${breakingRows}</tbody></table>

      <h3 class="dp-print-sec">PASTING</h3>
      <table class="dp-print-tbl"><thead><tr>
        <th>Machine</th><th>Units</th><th>Wastage</th><th>Hours</th><th>Jobs</th>
        <th>Operator</th><th>Remarks</th>
      </tr></thead><tbody>${pastingRows}</tbody></table>

      <h3 class="dp-print-sec">SORTING</h3>
      <table class="dp-print-tbl dp-print-tbl-empty"><thead><tr>
        <th>Operator</th><th>Sheets</th><th>Hours</th><th>Jobs</th>
        <th>Helper</th><th>Remarks</th>
      </tr></thead><tbody>${sortingRows}</tbody></table>
    </div>`;

  let root = document.getElementById('dp-print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'dp-print-root';
    document.body.appendChild(root);
  }
  root.innerHTML = html;
  dpApplyPrintMode(root, mode, corrected || {});
  // body.printing-register flips on the @media print rules that hide
  // every sibling of the print container. Without this class plain
  // Ctrl+P prints the visible app normally — exactly what you want.
  document.body.classList.add('printing-register');
  // After print dialog closes (or is cancelled) the onafterprint event
  // fires — drop the class and clear the print container so the
  // visible app DOM isn't affected once the user is back.
  const cleanup = () => {
    document.body.classList.remove('printing-register');
    root.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

// One-shot Daily Production .xlsx export. Mirrors printDailyRegister:
// fetches every section in parallel for the chosen date, then builds a
// single workbook with one sheet per section + a Breaking sheet for the
// hand-filled roster. Same xlsx lib as the other Excel exports.
async function exportDailyRegister() {
  const date = (document.getElementById('dp-date')         || {}).value
            || (document.getElementById('dp-die-date')     || {}).value
            || (document.getElementById('dp-coatings-date')|| {}).value
            || (document.getElementById('dp-pasting-date') || {}).value
            || (document.getElementById('dp-sorting-date') || {}).value;
  if (!date) { notify('Pick a date first'); return; }
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  showSaving(true);
  let printing, die, coatings, breaking, pasting, sorting;
  try {
    [printing, die, coatings, breaking, pasting, sorting] = await Promise.all([
      api('GET', `/api/reports/daily-production/printing/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/die/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/coatings/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/breaking/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/pasting/${encodeURIComponent(date)}`),
      api('GET', `/api/reports/daily-production/sorting/${encodeURIComponent(date)}`),
    ]);
  } catch (e) {
    notify('Could not load all sections: ' + e.message);
    showSaving(false);
    return;
  }
  showSaving(false);

  const dateNice = (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : date;
  })();
  // Sheet builder — every section sheet opens with the same branded block
  // the printed register carries, naming that section and the date.
  // greenCol, when given, is a column index rendered in green, matching the
  // printed register's Nx run total.
  const sheet = (header, rows, section, greenCol) => {
    const aoa = reportExcelAoa(header).concat(rows);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    applyReportExcelHeading(ws, header, {
      title: 'DAILY PRODUCTION REGISTER',
      scope: section,
      dateText: `Date: ${dateNice}`,
    });
    applyReportExcelCols(ws, header, aoa);
    if (greenCol !== undefined) {
      for (let r = REPORT_XL_HEADER_ROWS; r < aoa.length; r++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c: greenCol })];
        if (cell) cell.s = { font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '166534' } },
                             alignment: { vertical: 'center', horizontal: 'right' } };
      }
    }
    return ws;
  };

  // Sheets x N gets its own column rather than sharing the Sheets cell — two
  // numbers in one cell would turn it into text and stop it totalling.
  const printingRows = printing.map(r => [r.machine, r.sheets || '', printedSheetsWithMultiplier(r) ?? '', r.waste || '', r.hours || '', r.jobs || '', r.colors || '', r.plates || '', r.operators || '', r.remarks || '']);
  const dieRows      = die.map(r      => [r.machine, r.sheets || '', r.waste || '', r.hours || '', r.jobs || '', r.make_ready || '', r.settings || '', r.operators || '', [r.remarks, r.embellish_note].filter(Boolean).join(' · ')]);
  const coatingsRows = coatings.map(r => [r.machine, r.sheets || '', r.waste || '', r.hours || '', r.jobs || '', r.blankets || '', r.operators || '', r.remarks || r.finishes || '']);
  const pastingRows  = pasting.map(r  => [r.machine, r.units  || '', r.waste || '', r.hours || '', r.jobs || '', r.operators || '', r.remarks || '']);

  // Breaking rows use the saved data — sheets, hours, jobs, helper,
  // remarks per operator. Pad to a minimum of 5 rows so the exported
  // file always has space for hand-written extras after print.
  const personSheetRows = (list) => {
    const rows = Array.isArray(list) ? list.slice() : [];
    while (rows.length < 5) rows.push({ operator: '', sheets: '', hours: '', jobs: '', helper: '', remarks: '' });
    return rows.map(p => [p.operator || '', p.sheets || '', p.hours || '', p.jobs || '', p.helper || '', p.remarks || '']);
  };
  const breakingRows = personSheetRows(breaking);
  const sortingRows  = personSheetRows(sorting);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Machine', 'Sheets', 'Sheets × N', 'Wastage', 'Hours', 'Jobs', 'Colors', 'Plates', 'Operator', 'Remarks'],
    printingRows, 'Printing', 2,
  ), 'Printing');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Machine', 'Sheets', 'Wastage', 'Hours', 'Jobs', 'Make Ready', 'Settings', 'Operator', 'Remarks'],
    dieRows, 'Die Cutting',
  ), 'Die Cutting');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Machine', 'Sheets', 'Wastage', 'Hours', 'Jobs', 'Blankets', 'Operator', 'Remarks'],
    coatingsRows, 'Coating',
  ), 'Coatings');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Operator', 'Sheets', 'Hours', 'Jobs', 'Helper', 'Remarks'],
    breakingRows, 'Breaking',
  ), 'Breaking');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Machine', 'Units', 'Wastage', 'Hours', 'Jobs', 'Operator', 'Remarks'],
    pastingRows, 'Pasting',
  ), 'Pasting');
  XLSX.utils.book_append_sheet(wb, sheet(
    ['Operator', 'Sheets', 'Hours', 'Jobs', 'Helper', 'Remarks'],
    sortingRows, 'Sorting',
  ), 'Sorting');

  XLSX.writeFile(wb, `supreme-art-daily-production-${date}.xlsx`);
  notify('Exported!');
}

async function loadTrashAndRender(which) {
  try {
    trashCache = await api('GET', '/api/trash');
  } catch (e) {
    notify('Error loading archive: ' + e.message);
    trashCache = { jobs: [], imports: [], transactions: [], papers: [], retention_days: 30 };
  }
  if (which === 'jobs')         renderTrashJobs();
  if (which === 'imports')      renderTrashImports();
  if (which === 'transactions') renderTrashTransactions();
  if (which === 'papers')       renderTrashPapers();
  if (which === 'patti')        renderTrashPapers(true);
}

// Days remaining = retention_days - (now - deleted_at). Floor to whole days
// so "Auto-purges in N days" reads cleanly.
function trashDaysLeft(deletedAt) {
  const dt = new Date(deletedAt);
  const now = new Date();
  // Calendar-day diff (not rolling 24h). Deleted today = 0 days gone,
  // deleted yesterday = 1, etc.
  const dMid = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const nMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const daysGone = Math.max(0, Math.round((nMid - dMid) / 86400000));
  return Math.max(0, trashCache.retention_days - daysGone);
}

// Shared header chrome (title, count, Empty Trash button). Stays at the top
// of both panes.
function trashPaneHeader(label, count) {
  // Nothing in the Archive is ever erased (owner, 2026-10-01) - no ageing
  // out, no Delete Permanently, no Empty. Restore is the only way out.
  const retention = 'kept permanently · restore anything archived by mistake';
  return `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap;">
      <span style="color:var(--text2);font-size:12px;" title="${retention}">${count} item${count===1?'':'s'}</span>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="refreshTrash()">Refresh</button>
      </div>
    </div>`;
}

function refreshTrash() {
  const activeBtn = document.querySelector('#trash-group .rsb-item.active');
  const rt = activeBtn?.dataset?.rt;
  const which = rt === 'trash-imports' ? 'imports' : rt === 'trash-transactions' ? 'transactions' : rt === 'trash-papers' ? 'papers' : rt === 'trash-patti' ? 'patti' : 'jobs';
  loadTrashAndRender(which);
}

function renderTrashJobs() {
  const el = document.getElementById('rt-trash-jobs');
  if (!el) return;
  const rows = trashCache.jobs || [];
  if (!rows.length) {
    el.innerHTML = trashPaneHeader('Jobs', 0)
      + `<div class="empty">Archive is empty — no deleted jobs.</div>`;
    return;
  }
  const thL = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const tdL = 'style="padding:8px 10px;"';
  const tdN = 'style="padding:8px 10px;white-space:nowrap;"';
  const body = rows.map(r => {
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
      <td ${tdL} style="padding:8px 10px;font-weight:700;">E-${r.id}</td>
      <td ${tdL}>${esc(r.jobcode || '')}</td>
      <td ${tdL}>${esc(r.name || '')}</td>
      <td ${tdL}>${esc(r.client || '')}</td>
      <td ${tdN}>${fmtDMYT12(r.deleted_at)}</td>
      <td ${tdL}>${esc(r.deleted_by || '—')}</td>
      <td ${tdN} style="font-weight:600;color:var(--text2);" title="Archived jobs are never deleted automatically - a job card number has to stay accounted for">Kept</td>
      <td ${tdN}>
        <button class="btn btn-sm ceo-hide" style="font-weight:600;" onclick="restoreTrash('job', ${r.id})">Restore</button>
        <span class="ceo-only" style="font-size:11px;color:var(--text2);">View only</span>
      </td>
    </tr>`;
  }).join('');
  el.innerHTML = trashPaneHeader('Jobs', rows.length) + `
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:max-content;">
      <thead><tr style="background:var(--bg2);">
        <th ${thL}>Job ID</th>
        <th ${thL}>Code</th>
        <th ${thL}>Name</th>
        <th ${thL}>Company</th>
        <th ${thL}>Deleted</th>
        <th ${thL}>By</th>
        <th ${thL}>Retention</th>
        <th ${thL}></th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

function renderTrashImports() {
  const el = document.getElementById('rt-trash-imports');
  if (!el) return;
  const rows = trashCache.imports || [];
  if (!rows.length) {
    el.innerHTML = trashPaneHeader('Imports', 0)
      + `<div class="empty">Archive is empty — no deleted imports.</div>`;
    return;
  }
  const thL = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const tdL = 'style="padding:8px 10px;"';
  const tdR = 'style="padding:8px 10px;text-align:right;"';
  const tdN = 'style="padding:8px 10px;white-space:nowrap;"';
  const body = rows.map(r => {
    const unit = packetUnitLabel(r.paper_type).toLowerCase();
    const statusBadge = r.status === 'pending'
      ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Pending</span>'
      : r.status === 'partial'
      ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Partial</span>'
      : r.status === 'received'
      ? '<span style="background:#dcfce7;color:#166534;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Received</span>'
      : '<span style="background:#f3f4f6;color:#374151;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;text-transform:uppercase;">Cancelled</span>';
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
      <td ${tdL}>${statusBadge}</td>
      <td ${tdL}>${esc(r.paper_type || '—')}</td>
      <td ${tdL}>${esc(r.size || '—')}</td>
      <td ${tdR}>${esc(r.gsm || '—')}</td>
      <td ${tdL}>${esc(r.brand || '—')}</td>
      <td ${tdR} style="font-weight:600;">${(+r.packets).toLocaleString()} ${unit}</td>
      <td ${tdL}>${esc(r.supplier || '—')}</td>
      <td ${tdN}>${fmtDMYT12(r.deleted_at)}</td>
      <td ${tdL}>${esc(r.deleted_by || '—')}</td>
      <td ${tdN} style="color:var(--text2);">kept</td>
      <td ${tdN}>
        <button class="btn btn-sm ceo-hide" style="font-weight:600;" onclick="restoreTrash('import', ${r.id})">Restore</button>
        <span class="ceo-only" style="font-size:11px;color:var(--text2);">View only</span>
      </td>
    </tr>`;
  }).join('');
  el.innerHTML = trashPaneHeader('Imports', rows.length) + `
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:max-content;">
      <thead><tr style="background:var(--bg2);">
        <th ${thL}>Status</th>
        <th ${thL}>Paper Type</th>
        <th ${thL}>Size</th>
        <th ${thR}>GSM</th>
        <th ${thL}>Brand</th>
        <th ${thR}>Quantity</th>
        <th ${thL}>Supplier</th>
        <th ${thL}>Deleted</th>
        <th ${thL}>By</th>
        <th ${thL}>Kept</th>
        <th ${thL}></th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

function renderTrashTransactions() {
  const el = document.getElementById('rt-trash-transactions');
  if (!el) return;
  const rows = trashCache.transactions || [];
  if (!rows.length) {
    el.innerHTML = trashPaneHeader('Stock Entries', 0)
      + `<div class="empty">Archive is empty — no deleted stock entries.</div>`;
    return;
  }
  const thL = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const tdL = 'style="padding:8px 10px;"';
  const tdR = 'style="padding:8px 10px;text-align:right;"';
  const tdN = 'style="padding:8px 10px;white-space:nowrap;"';
  const body = rows.map(r => {
    const unit = packetUnitLabel(r.paper_type).toLowerCase();
    const ps = packetSize(r.paper_type || '');
    const sheets = Math.abs(r.change);
    const fromHistory = r.deleted_scope === 'history';
    const ref = fromHistory
      ? (r.job_id ? `E-${r.job_id}` : (r.challan_no ? `Challan ${r.challan_no}` : (r.reason || '—')))
      : extractManualJobCardNo(r.notes);
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
      <td ${tdL}>${fromHistory ? 'Stock In/Out' : 'Manual Consumption'}</td>
      <td ${tdL} style="font-weight:700;">${esc(ref)}</td>
      <td ${tdL}>${esc(r.paper_type || '—')}</td>
      <td ${tdL}>${esc(r.item_size || '—')}</td>
      <td ${tdR}>${esc(r.item_gsm || '—')}</td>
      <td ${tdL}>${esc(r.item_brand || '—')}</td>
      <td ${tdR} style="font-weight:600;color:${r.change > 0 ? '#166534' : '#A32D2D'};">${r.change > 0 ? '+' : '−'}${fmtPkts(sheets / ps, {keepZero:true})} ${unit}</td>
      <td ${tdN}>${fmtDMYT12(r.deleted_at)}</td>
      <td ${tdL}>${esc(r.deleted_by || '—')}</td>
      <td ${tdN} style="color:var(--text2);">kept</td>
      <td ${tdN}>
        <button class="btn btn-sm ceo-hide" style="font-weight:600;" onclick="restoreTrash('transaction', ${r.id})">Restore</button>
        <span class="ceo-only" style="font-size:11px;color:var(--text2);">View only</span>
      </td>
    </tr>`;
  }).join('');
  el.innerHTML = trashPaneHeader('Stock Entries', rows.length) + `
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:max-content;">
      <thead><tr style="background:var(--bg2);">
        <th ${thL}>Deleted From</th>
        <th ${thL}>Job / Manual Job Card</th>
        <th ${thL}>Paper Type</th>
        <th ${thL}>Size</th>
        <th ${thR}>GSM</th>
        <th ${thL}>Brand</th>
        <th ${thR}>Quantity</th>
        <th ${thL}>Deleted</th>
        <th ${thL}>By</th>
        <th ${thL}>Kept</th>
        <th ${thL}></th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

// Deleted paper items (hidden from Inventory; history and job links kept).
function renderTrashPapers(patti) {
  const el = document.getElementById(patti ? 'rt-trash-patti' : 'rt-trash-papers');
  if (!el) return;
  // Patti has its own pane (owner, 2026-12-12).
  const rows = (trashCache.papers || []).filter(r => !!isPattiItem(r) === !!patti);
  const paneName = patti ? 'Patti' : 'Paper Items';
  if (!rows.length) {
    el.innerHTML = trashPaneHeader(paneName, 0) + `<div class="empty">Archive is empty — no deleted ${patti ? 'Patti' : 'paper'} items.</div>`;
    return;
  }
  const thL = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;color:var(--text);font-weight:700;"';
  const tdL = 'style="padding:8px 10px;"';
  const tdR = 'style="padding:8px 10px;text-align:right;"';
  const tdN = 'style="padding:8px 10px;white-space:nowrap;"';
  const body = rows.map(r => {
    const unit = packetUnitLabel(r.paper_type).toLowerCase();
    const bal = (parseFloat(r.current_balance) || 0) / packetSize(r.paper_type || '');
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);">
      <td ${tdL} style="font-weight:700;">${esc(r.paper_type || '—')}${r.is_offcut ? (isPattiItem(r) ? ' <span style="font-size:10px;color:#92400e;">PATTI</span>' : ' <span style="font-size:10px;color:#155e75;">OFFCUT</span>') : ''}</td>
      <td ${tdL}>${esc(r.size || '—')}</td>
      <td ${tdR}>${esc(r.gsm || '—')}</td>
      <td ${tdL}>${esc(r.brand || '—')}</td>
      <td ${tdR} style="font-weight:600;">${fmtPkts(bal, {keepZero:true})} ${unit}</td>
      <td ${tdN}>${fmtDMYT12(r.deleted_at)}</td>
      <td ${tdL}>${esc(r.deleted_by || '—')}</td>
      <td ${tdN}>
        <button class="btn btn-sm ceo-hide" style="font-weight:600;" onclick="restoreTrash('paper', ${r.id})">Restore</button>
        <span class="ceo-only" style="font-size:11px;color:var(--text2);">View only</span>
      </td>
    </tr>`;
  }).join('');
  el.innerHTML = trashPaneHeader(paneName, rows.length) + `
    <div class="report-scroll-wrap">
    <table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;min-width:max-content;">
      <thead><tr style="background:var(--bg2);">
        <th ${thL}>Paper Type</th><th ${thL}>Size</th><th ${thR}>GSM</th><th ${thL}>Brand</th>
        <th ${thR}>Balance</th><th ${thL}>Deleted</th><th ${thL}>By</th><th ${thL}></th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

async function restoreTrash(type, id) {
  const label = type === 'job' ? `Job E-${id}` : type === 'import' ? `Import #${id}` : type === 'paper' ? 'Paper item' : `Stock entry #${id}`;
  const ok = await confirmDialog({
    title: `Restore ${label}?`,
    message: 'It\'ll go back where it came from and show up in normal listings again.',
    confirmText: 'Restore',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('POST', '/api/trash/restore', { type, id });
    notify(`${label} restored`);
    if (type === 'job') await loadJobs();
    if (type === 'import') await loadImports();
    if (type === 'paper') await loadInventory();
    refreshTrash();
  } catch (e) { notify('Restore failed: ' + e.message); }
  showSaving(false);
}

// Permanent delete and Empty Archive are gone (owner, 2026-10-01); the
// server refuses both too. Kept as stubs in case an old link calls them.
async function purgeTrash(type, id) {
  notify("Nothing in the Archive can be deleted permanently - restore it if it was archived by mistake."); return;
  const label = type === 'job' ? `Job E-${id}` : type === 'import' ? `Import #${id}` : `Transaction #${id}`;
  const ok = await confirmDialog({
    title: `Permanently delete ${label}?`,
    message: type === 'job'
      ? `This wipes Job E-${id} from the database for good, and job card number E-${id} is then gone from your numbering for ever \u2014 numbers are never reused, so an audit will show a hole there. The Archive keeps jobs indefinitely, so there is no need to do this to save space. Only the deletion itself is recorded, under your name.`
      : 'This wipes it from the database for good. Cannot be undone.',
    danger: true,
    confirmText: 'Delete forever',
  });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/trash/${type}/${id}`);
    notify(`${label} permanently deleted`);
    refreshTrash();
  } catch (e) { notify('Delete failed: ' + e.message); }
  showSaving(false);
}

async function emptyTrash() {
  notify("Nothing in the Archive can be deleted permanently - restore it if it was archived by mistake."); return;
  if (!hasPerm('trash_admin')) return;
  // Jobs are deliberately excluded: Empty Archive clears imports and stock
  // transactions only, so no job number can be wiped out in bulk.
  const jobCount = trashCache.jobs?.length || 0;
  const total = (trashCache.imports?.length || 0) + (trashCache.transactions?.length || 0);
  if (!total) {
    notify(jobCount
      ? `Nothing to empty \u2014 the ${jobCount} archived job${jobCount===1?'':'s'} ${jobCount===1?'is':'are'} kept permanently.`
      : 'Archive is already empty.');
    return;
  }
  const ok = await confirmDialog({
    title: `Empty Archive?`,
    message: `Permanently delete ${trashCache.imports?.length || 0} import${(trashCache.imports?.length||0)===1?'':'s'} + ${trashCache.transactions?.length || 0} manual consumption entr${(trashCache.transactions?.length||0)===1?'y':'ies'}. Cannot be undone.${jobCount ? ` The ${jobCount} archived job${jobCount===1?'':'s'} ${jobCount===1?'is':'are'} kept \u2014 job numbers are never wiped in bulk. Use Delete Permanently on one job if you really mean it.` : ''}`,
    danger: true,
    confirmText: 'Empty Archive',
  });
  if (!ok) return;
  showSaving(true);
  try {
    const r = await api('POST', '/api/trash/empty');
    notify(`Archive emptied · ${r.imports} import${r.imports===1?'':'s'} + ${r.transactions} transaction${r.transactions===1?'':'s'} deleted${jobCount ? ` · ${jobCount} job${jobCount===1?'':'s'} kept` : ''}`);
    refreshTrash();
  } catch (e) { notify('Empty failed: ' + e.message); }
  showSaving(false);
}

