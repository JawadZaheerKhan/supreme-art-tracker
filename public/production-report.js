// Production Report (owner, 2026-12-27): Daily Production and the old Production Report of the Jobs group, joined.
// One period filter: a single day opens that day's register (hours, remarks and corrections are typed there), a longer
// period the totals by machine or operator. The register and the totals themselves are still drawn by index.html
// (loadDailyProduction..., renderProductionReport); this file is the screen around them: sections, period, buttons.
//
// Access is as before the join: the register needs rpt_daily_production_report (or a Manager PIN), the totals
// rpt_production_report. With only one of them, only that half shows.
(function () {
  // key = the register pane's name (rt-dp-...), data = the section name on the totals' rows. Breaking and Sorting have no
  // totals: they are written day by day.
  const SECTIONS = {
    printing: { label: 'Printing', data: 'printing' },
    die:      { label: 'Die Cutting', data: 'diecut' },
    coatings: { label: 'Coatings', data: 'coatings' },
    breaking: { label: 'Breaking' },
    pasting:  { label: 'Pasting', data: 'pasting' },
    sorting:  { label: 'Sorting' },
  };
  const DATE_IDS = ['dp-date', 'dp-die-date', 'dp-coatings-date', 'dp-breaking-date', 'dp-pasting-date', 'dp-sorting-date'];
  let section = 'printing';   // '' = All sections

  const byPin = () => mode === 'mgr-dp';
  const canDay = () => byPin() || rptAllowed('rpt_daily_production_report');
  const canTotals = () => !byPin() && rptAllowed('rpt_production_report');
  const oneDay = () => !!prodReportState.from && prodReportState.from === prodReportState.to;
  const onRegister = () => !!section && oneDay() && canDay();

  function show() {
    const s = prodReportState;
    if (!s.from || (!canTotals() && !oneDay())) { s.period = 'day'; s.from = s.to = s.to || localDateISO(); }
    if (!section && !canTotals()) section = 'printing';
    if (section && !canDay() && !SECTIONS[section].data) section = '';
    document.querySelectorAll('#daily-production-group .rsb-item[data-sec]').forEach(b => {
      const k = b.dataset.sec;
      b.style.display = (k ? canDay() || SECTIONS[k].data : canTotals()) ? '' : 'none';
    });
    if (oneDay()) DATE_IDS.forEach(id => { const el = document.getElementById(id); if (el) el.value = s.from; });
    s.section = section ? SECTIONS[section].data || '' : '';
    s.dayOnly = section && !SECTIONS[section].data ? SECTIONS[section].label : '';
    drawHead();
    setReportsTab(onRegister() ? 'dp-' + section : 'prod-report');
    document.querySelectorAll('#daily-production-group .rsb-item[data-sec]').forEach(b => b.classList.toggle('active', b.dataset.sec === section));
  }

  function drawHead() {
    const el = document.getElementById('prd-head');
    if (!el) return;
    const s = prodReportState;
    const periods = [['day', 'One day'], ...(canTotals() ? REPORT_PERIODS.filter(([v]) => v !== 'today') : [])];
    const date = (id, val, fn) => `<input class="filter" type="date" id="${id}" value="${esc(val)}" onchange="${fn}(this.value)">`;
    el.innerHTML = `
      <div style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
        <div>
          <div class="dash-flbl">Period</div>
          <select class="filter" id="prd-period" onchange="prodSetPeriod(this.value)">${periods.map(([v, l]) => `<option value="${v}"${s.period === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
        </div>
        ${s.period === 'day' ? `<div><div class="dash-flbl">Date</div>${date('prd-day', s.from, 'prodSetDay')}</div>` : ''}
        ${s.period === 'custom' ? `<div><div class="dash-flbl">From</div>${date('prd-from', s.from, 'prodSetFrom')}</div>
          <div><div class="dash-flbl">To</div>${date('prd-to', s.to, 'prodSetTo')}</div>` : ''}
        <button class="btn btn-sm" onclick="prodShow()">Refresh</button>
        ${onRegister() && hasPerm('rpt_days_off', 'view') ? '<button class="btn btn-sm" data-acc="rpt_days_off" onclick="openOffDays()" title="Days with no work time (holidays). Sundays are always off.">Days off</button>' : ''}
        ${s.dayOnly && !onRegister() ? '' : `<div style="margin-left:auto;display:flex;gap:8px;">
          <button class="btn btn-sm" onclick="${onRegister() ? 'exportDailyRegister()' : 'exportProductionReport()'}">Excel</button>
          <button class="btn btn-primary btn-sm" onclick="${onRegister() ? 'printDailyRegister()' : 'printProductionReport()'}">Print</button>
        </div>`}
      </div>`;
  }

  window.prodShow = show;
  window.openDailyProduction = show;   // the Reports card and the Manager PIN's tab
  window.prodPickSection = k => { section = SECTIONS[k] ? k : ''; prodReportState.pick = ''; show(); };
  window.prodSetPeriod = v => {
    const s = prodReportState;
    s.period = v;
    if (v === 'day') s.from = s.to = localDateISO();
    else if (v === 'all') { s.from = '2020-01-01'; s.to = localDateISO(); }   // the report needs real dates
    else if (v !== 'custom') Object.assign(s, periodToDateRange(v));
    show();
  };
  window.prodSetDay = v => { if (v) { prodReportState.from = prodReportState.to = v; show(); } };
  window.prodSetFrom = v => { if (v) { prodReportState.from = v; if (prodReportState.to < v) prodReportState.to = v; show(); } };
  window.prodSetTo = v => { if (v) { prodReportState.to = v; if (prodReportState.from > v) prodReportState.from = v; show(); } };
})();
