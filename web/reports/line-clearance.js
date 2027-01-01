// ── Line Clearance report (owner, 2026-11-11) ───────────────
// A bar of machines (with a search box) - one log per machine. Picking a machine shows its check
// points on top. Waste: the previous job's job card waste (green) and what QA counted (red).
const lcState = { from: '', to: '', machine: '', search: '', rows: null, sort: 'job' };   // sort: 'job' | 'entry', oldest first
function openLineClearancePage() {
  openReportsGroup('line-clearance-group');
  setReportsTab('line-clearance');
}
async function openLineClearanceReport() {
  if (!lcState.from) { lcState.from = lcState.to = localDateISO(); }   // opens on today (owner, 2026-11-13)
  const pane = document.getElementById('rt-line-clearance');
  if (!pane) return;
  pane.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text2);">Loading&hellip;</div>';
  try {
    lcState.rows = await api('GET', `/api/reports/line-clearance?from=${encodeURIComponent(lcState.from)}&to=${encodeURIComponent(lcState.to)}`);
  } catch (e) {
    pane.innerHTML = `<div style="padding:24px;text-align:center;color:#A32D2D;">Error: ${esc(e.message)}</div>`;
    return;
  }
  renderLineClearanceReport();
}
function lcSetFilter(k, v) {
  lcState[k] = v;
  if (k === 'from' || k === 'to') { if (typeof mode !== 'undefined' && mode === 'station' && stationView === 'lc-report') stationLoadLcReport(); else openLineClearanceReport(); }
  else renderLineClearanceReport();
}
// Typing in the search box keeps the cursor: only the bar and the logs redraw.
function lcSearch(v) {
  lcState.search = v;
  const el = document.getElementById('lc-rep-body');
  if (el) el.innerHTML = lcBodyHtml();
}
function lcMatches(r, q) {
  if (!q) return true;
  return [r.machine, r.prev_job, r.new_job, r.prev_job_name, r.new_job_name, r.prev_company, r.new_company, r.qa_name, r.remarks].some(v => String(v || '').toLowerCase().includes(q));
}
// One Save at a machine that does both (owner, 2026-12-02): QA ticked Die Cutting and Coating together - saved as one
// entry per paper form, shown as ONE row: each section's ticks from its own entry, the rest shared. The pair: same
// machine, Date, times and jobs, the other form, saved within 2 minutes. The first saved (it holds the waste) leads.
function lcPairKey(r) { return [r.machine, String(r.entry_date || '').slice(0, 10), r.entry_time || '', r.start_time || '', String(r.start_date || '').slice(0, 10), r.prev_job || '', r.new_job || ''].join('|'); }
function lcPaired() {
  const rows = [...(lcState.rows || [])].sort((a, b) => a.id - b.id);
  const open = new Map(), out = [];
  for (const r of rows) {
    delete r._pair; delete r._pairOf;
    const k = lcPairKey(r), lead = open.get(k);
    if (lead && !lead._pair && lead.form !== r.form && Math.abs(lcEntryAt(r) - lcEntryAt(lead)) <= 120000) { lead._pair = r; r._pairOf = lead.id; open.delete(k); continue; }
    open.set(k, r); out.push(r);
  }
  return out;
}
// The entry of a pair that holds this paper form's ticks.
function lcFormEntry(e, form) { return e._pair && e._pair.form === form && e.form !== form ? e._pair : e; }
function lcSearched() { const q = lcState.search.trim().toLowerCase(); return lcPaired().filter(r => lcMatches(r, q) || (r._pair && lcMatches(r._pair, q))); }
function lcFilteredRows() { return lcSearched().filter(r => !lcState.machine || r.machine === lcState.machine); }
// Point cell: ticked, not ticked, or not part of this entry's sections.
function lcPointMark(e, n) {
  if (!lcPointNums(e.form, e.sections).includes(n)) return ['lc-na', '&ndash;'];
  return (e.points || {})[n] ? ['lc-ok', '&#10003;'] : ['lc-no', '&#10007;'];
}
// Oldest first, by the Completion Time QA typed (date + time) or by when the entry was saved (owner, 2026-11-13).
// An entry with no time typed sorts by the time it was saved, not as midnight (owner, 2026-12-01).
// No Completion Time (no previous job - only a New Job): by its Starting Time (owner, 2026-12-02: E-1510 started
// 08:30, entered at 01:10 PM - it is the day's first entry).
const lcJobAt = e => {
  let t = e.entry_time;
  if (!t && e.start_time) return (String(e.start_date || '').slice(0, 10) || String(e.entry_date || '').slice(0, 10)) + 'T' + e.start_time;
  if (!t) { const d = new Date(e.created_at); t = isFinite(d) ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '00:00'; }
  return String(e.entry_date || '').slice(0, 10) + 'T' + t;
};
const lcEntryAt = e => { const t = new Date(e.created_at).getTime(); return isFinite(t) ? t : 0; };
// Oldest first (owner, 2026-11-14) - the way the paper log reads.
function lcSortCmp(a, b) {
  return lcState.sort === 'entry' ? (lcEntryAt(a) - lcEntryAt(b)) || (a.id - b.id)
    : lcJobAt(a).localeCompare(lcJobAt(b)) || (lcEntryAt(a) - lcEntryAt(b)) || (a.id - b.id);
}
// The new job's Starting Time (owner, 2026-11-28); an older entry's one time is both - none without a new job.
function lcStartTime(e) { return (e && e.start_time) || (e && String(e.new_job || '').trim() ? e.entry_time || '' : ''); }
// ...with its own day in front when the New Job started on a later day than the entry's Date (owner, 2026-12-01).
function lcStartDay(e) { const d = e && e.start_date ? String(e.start_date).slice(0, 10) : ''; return d && d !== String(e.entry_date || '').slice(0, 10) ? d : ''; }
function lcStartShown(e) {
  const t = lcStartTime(e); if (!t) return '';
  const d = lcStartDay(e);
  return (d ? fmtDMY(d).slice(0, 5) + ' ' : '') + hm12(t);
}
function lcEntryTimeHtml(e) { const t = lcEntryAt(e); return t ? `${esc(fmtDMY(new Date(t)))}<div class="lc-sub">${esc(fmtTime12(new Date(t)))}</div>` : ''; }
// One log per machine - a machine with entries on both paper forms (Die Cutting + Coating) is one log too
// (owner, 2026-11-18): its forms B then A, so Die Cutting sits left of Coating.
function lcGroups(rows) {
  const map = new Map();
  for (const r of rows) { const k = r.machine; if (!map.has(k)) map.set(k, { machine: r.machine, list: [] }); map.get(k).list.push(r); }
  for (const g of map.values()) {
    g.list.sort(lcSortCmp);
    g.forms = [...new Set(g.list.flatMap(e => [e.form, e._pair && e._pair.form]))].filter(f => LC_FORMS[f]).sort().reverse();
    g.form = g.forms[0] || g.list[0].form;
  }
  // Across machines too: the machine with the earliest entry (by the Sort by pick) on top.
  const order = lcMachineOrder(lcCodeOf());
  return [...map.values()].sort((x, y) => lcSortCmp(x.list[0], y.list[0]) || order(x.machine, y.machine));
}
// The sections a machine's entries used, in the paper form's order, and their point numbers.
function lcGroupSections(g) {
  return (g.forms || [g.form]).flatMap(f => {
    const used = new Set(g.list.flatMap(e => [e, e._pair]).filter(e => e && e.form === f).flatMap(e => e.sections || []));
    return LC_FORMS[f].sections.filter(x => used.has(x.name)).map(x => ({ ...x, form: f }));
  });
}
// The point columns of a log: { form, n, sec } - a point of the other form reads N/A on an entry.
function lcGroupCols(g) { return lcGroupSections(g).flatMap(x => x.points.map(pt => ({ form: x.form, n: pt[0], sec: x }))); }
function lcColMark(e, c) { const x = lcFormEntry(e, c.form); return x.form === c.form ? lcPointMark(x, c.n) : ['lc-na', '&ndash;']; }
// The sign on the Previous Job when a machine's log holds both forms: what QA chose - Die or Coating.
function lcSecTagHtml(e, mixed, print) {
  if (!mixed) return '';
  const secsOf = r => { const f = r && LC_FORMS[r.form]; return f ? f.sections.filter(x => (r.sections || []).includes(x.name)) : []; };
  const secs = [e, e._pair].filter(Boolean).sort((a, b) => String(b.form).localeCompare(String(a.form))).flatMap(secsOf);   // a pair: both tags, Die then Coating (as the columns)
  return secs.map(x => `<span class="lc-sec-tag" style="background:${x.color};border-color:${LC_SEC_STRONG[x.color] || '#999'};${print ? 'font-size:6.5pt;padding:0 3px;border:1px solid #000;' : ''}">${esc(x.name === 'Die Cutting' ? 'Die' : x.name)}</span>`).join('');
}
// No operator entry (owner, 2026-11-19, E-1193): a small red sign on the Previous Job when the job has no entry for
// what this machine does (Printing / Die Cutting / Coating). The server works it out on each load - gone once entered.
// Checked again against the job as it is now (owner, 2026-12-23: QA wrote the entry and the sign stayed - it was the
// answer from when the log loaded): the same rule as the server's lcNoEntryWarn.
const LC_WARN_WASTE = { 1: ['printed_waste_sheets'], 2: ['uv_waste_sheets', 'embellish_waste_sheets'], 3: ['die_cutting_waste'] };
function lcWarnStillOn(e) {
  const w = e && e.prev_warn;
  if (!w) return false;
  if (!Array.isArray(w.stages) || typeof jobs === 'undefined') return true;
  const j = jobs.find(x => x && x.id === lcJobId(e.prev_job));
  if (!j) return true;
  const p = j.particulars || {};
  const n = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  const sum = r => !r ? 0 : (Array.isArray(r.entries) && r.entries.length ? r.entries.reduce((a, x) => a + n(x && x.qty), 0) : String(r.quantity || '').split('|').reduce((a, v) => a + n(v), 0));
  const lowM = String(e.machine || '').trim().toLowerCase();
  if (Object.values(p).some(row => row && Array.isArray(row.entries) && row.entries.some(x => x && String(x.machine || '').trim().toLowerCase() === lowM && String(x.qty == null ? '' : x.qty).trim() !== ''))) return false;
  return w.stages.some(st => {
    if (stageDoneQty(j, st) > 0) return false;
    if ((LC_WARN_WASTE[st] || []).some(k => sum(p[k]) > 0)) return false;
    if (st === 2) return !Object.keys(p).some(k => /^(coating|uv|embellish|emboss|foil|lamination|varnish)/i.test(k) && /qty|sheets/i.test(k) && !/waste/i.test(k) && sum(p[k]) > 0);
    return true;
  });
}
// The Line Clearance Log on screen is drawn again when a job card closes, so a sign whose entry is now in goes.
// Only when a sign shown is now gone (nothing typed in the log is redrawn for nothing).
const _lcSignsShown = new Set();
function lcRedrawSigns() {
  const body = document.getElementById('lc-rep-body');
  if (!body || typeof lcState === 'undefined' || !Array.isArray(lcState.rows) || !_lcSignsShown.size) return;
  const gone = lcState.rows.some(r => r && _lcSignsShown.has(r.id) && !lcWarnStillOn(r));
  if (gone) { try { body.innerHTML = lcBodyHtml(); } catch (e) { /* drawn on the next load */ } }
}
function lcWarnHtml(e, print) {
  if (!e || !e.prev_warn || print || !lcWarnStillOn(e)) { if (e && !print) _lcSignsShown.delete(e.id); return ''; }
  _lcSignsShown.add(e.id);
  return `<button type="button" class="jw-chip lc-warn" onclick="event.stopPropagation(); openLcWarn(${e.id})" title="No ${esc(e.prev_warn.stage)} entry - click for the reason">${JW_SVG}<span>NO ENTRY</span></button>`;
}
function openLcWarn(id) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e || !e.prev_warn) return;
  const jid = lcJobId(e.prev_job);
  const inApp = jid && typeof jobs !== 'undefined' && jobs.some(j => j.id === jid);   // the Station too (owner, 2026-11-20)
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:380px;">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">${JW_SVG.replace('width="17" height="15"', 'width="34" height="30"')}<div><div style="font-weight:800;color:#e10600;font-size:15px;">No ${esc(e.prev_warn.stage)} entry</div><div style="font-size:12px;color:var(--text2);">${esc(lcJobNo(e.prev_job))}${e.prev_job_name ? ' &middot; ' + esc(e.prev_job_name) : ''} &middot; ${esc(e.machine)}</div></div></div>
    <div style="font-size:14px;line-height:1.45;padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">${esc(e.prev_warn.text)}</div>
    <div style="font-size:12px;color:var(--text2);margin-top:6px;">The sign goes away by itself once the operator enters the job.</div>
    <div class="modal-actions">
      ${lcCanWarnIgnore() ? `<button class="btn" data-acc="rpt_line_clearance_warn_ignore" onclick="lcWarnIgnore(${e.id})" title="Take the sign off this entry - it does not come back">Ignore</button>` : ''}
      ${inApp ? `<button class="btn" onclick="closeModal(); openEdit(${jid})">Open job card</button>` : ''}
      <button class="btn btn-primary" onclick="closeModal()">OK</button>
    </div>
  </div>`);
}
// Ignore on the NO ENTRY sign (owner, 2026-12-01): its Access Register row - in the app the login's, at the Station
// the PIN's (QA's column has it on Yes to start with).
function lcCanWarnIgnore() {
  if (typeof mode !== 'undefined' && mode === 'station') return !!(stationOperator && stationOperator.perms && stationOperator.perms.rpt_line_clearance_warn_ignore === 'yes');
  return seeBtn('rpt_line_clearance_warn_ignore');
}
async function lcWarnIgnore(id) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e) return;
  const ok = await confirmDialog({ title: 'Ignore this sign?', confirmText: 'Ignore',
    message: `${lcJobNo(e.prev_job)} on ${e.machine}: the red NO ENTRY sign goes off this entry and does not come back.` });
  if (!ok) return;
  showSaving(true);
  try {
    if (lcAtStation()) await api('POST', `/api/station/line-clearance/${id}/warn-ignore`, lcStationWho());
    else await api('POST', `/api/line-clearance/${id}/warn-ignore`, {});
    closeModal();
    notify('Sign ignored');
    if (lcAtStation()) await stationLoadLcReport(); else await openLineClearanceReport();
  } catch (err) { notify('Could not ignore: ' + err.message); }
  showSaving(false);
}
function lcJobId(v) { const m = String(v || '').match(/\d+/); return m && !m[0].startsWith('4') ? +m[0] : 0; }
// A job number with its company under it.
// A job's name in the report opens its job card right there (owner, 2026-11-16) - not on paper. At the Station too
// (owner, 2026-11-20: QA's log must work like the report) - the job card opens read-only there (View on Edit).
function lcJobNameHtml(job, name, print) {
  if (!name) return '';
  const m = String(job || '').match(/\d+/), id = m && !m[0].startsWith('4') ? +m[0] : 0;
  const inApp = !print && id && typeof jobs !== 'undefined' && jobs.some(j => j.id === id);
  return inApp ? ` <a class="lc-job-link" onclick="event.stopPropagation(); openEdit(${id})" title="Open E-${id}'s job card">${esc(name)}</a>` : ` <span style="font-weight:600;">${esc(name)}</span>`;
}
// A shade card job says so (owner, 2026-12-15: "this job is a shade card - mention it with it").
function lcShadeTagHtml(shade, print) {
  if (!shade) return '';
  return print ? ' <b style="font-size:6.5pt;border:1px solid #000;padding:0 3px;">SHADE CARD</b>'
    : ' <span title="This job is a shade card" style="display:inline-block;font-size:10px;font-weight:800;color:#166534;background:#dcfce7;border:1px solid #16a34a;border-radius:4px;padding:0 4px;white-space:nowrap;vertical-align:middle;">SHADE CARD</span>';
}
function lcJobCell(job, co, print, name, shade) {
  return `<b>${esc(lcJobNo(job))}</b>${lcShadeTagHtml(shade, print)}${lcJobNameHtml(job, name, print)}${String(job || '').match(/^\D*4/) ? ' <span style="font-size:10px;font-weight:700;color:#b45309;">manual</span>' : ''}${co ? (print ? `<div style="font-size:7pt;">${esc(co)}</div>` : `<div class="lc-co">${esc(co)}</div>`) : ''}`;
}
function lcCompanyText(e) {
  const p = e.prev_company || '', n = e.new_company || '';
  return p && n && p !== n ? `${esc(p)} &rarr; ${esc(n)}` : esc(p || n);   // HTML
}
function lcWasteHtml(e, print) {
  const jc = e.jc_waste != null ? `<span style="color:#166534;font-weight:700;" title="Job card waste of the previous job">${esc(lcWaste(e.jc_waste))}</span>` : '';
  const qa = e.waste != null && e.waste !== '' ? `<span style="color:#b91c1c;font-weight:700;" title="Waste QA counted">${esc(lcWaste(e.waste))}</span>` : '';
  return jc && qa ? `<span style="white-space:nowrap;">${jc} <span style="color:var(--text2);">/</span> ${qa}</span>` : (jc || qa);   // both on one line
}
function lcLegendHtml(secs) {
  return `<div class="lc-legend">${secs.map(x => `<div class="lc-legend-sec" style="background:${x.color};">
    <div class="lc-legend-name">${esc(x.name)} <span class="urdu" dir="rtl" lang="ur">${x.ur}</span></div>
    ${x.points.map(([n, en, ur]) => `<div class="lc-legend-pt"><b>${n}</b> ${esc(en)} <span class="urdu" dir="rtl" lang="ur">${ur}</span></div>`).join('')}</div>`).join('')}</div>`;
}
function lcTableHtml(g, withLegend) {
  const secs = lcGroupSections(g);
  const cols = lcGroupCols(g), mixed = (g.forms || []).length > 1;
  const atStation = typeof mode !== 'undefined' && mode === 'station';
  const pinCan = k => !!(stationOperator && stationOperator.perms && stationOperator.perms[k] === 'yes');
  const canEdit = atStation ? pinCan('rpt_line_clearance_edit') : seeBtn('rpt_line_clearance_edit');
  const canDel = atStation ? pinCan('rpt_line_clearance_delete') : seeBtn('rpt_line_clearance_delete');
  const head = `<tr><th>#</th><th>Date</th><th title="When QA saved this entry">Entry Time</th><th title="The previous job's completion">Completion Time</th><th>Previous Job</th><th title="Green: the previous job's waste on its job card. Red: what QA counted.">Waste <span style="font-weight:500;"><span style="color:#166534;">job card</span> / <span style="color:#b91c1c;">QA</span></span></th><th title="The new job's start">Starting Time</th><th>New Job</th>
    ${cols.map(c => { const sec = c.sec; return `<th class="lc-pth" style="--sec:${LC_SEC_STRONG[sec.color] || 'var(--border)'};" title="${esc(sec.name || '')}: ${esc(((sec.points || []).find(pt => pt[0] === c.n) || [])[1] || '')}">${c.n}</th>`; }).join('')}
    <th style="text-align:center;line-height:1.15;" title="Line cleared by the Line Manager">Line<br>Manager</th><th>QA</th><th>Remarks</th>${canDel ? '<th></th>' : ''}</tr>`;
  const body = g.list.map((e, i) => `<tr class="row-hover-red${lcState.highlight === e.id || (e._pair && lcState.highlight === e._pair.id) ? ' lc-hl' : ''}" data-lc-id="${e.id}"${e._pair ? ` data-lc-pair="${e._pair.id}"` : ''}><td style="white-space:nowrap;">${canEdit ? `<button class="lc-dot" data-acc="rpt_line_clearance_edit" onclick="openLcEdit(${e.id})" title="Open this entry and correct it"></button>` : ''}${i + 1}</td><td>${esc(fmtDMY(e.entry_date))}</td><td style="white-space:nowrap;">${lcEntryTimeHtml(e)}</td><td style="white-space:nowrap;">${esc(hm12(e.entry_time))}</td>
    <td>${lcSecTagHtml(e, mixed)}${lcWarnHtml(e) || lcWarnHtml(e._pair)}${canEdit ? lcJobCellIn(e, 'prev') : lcJobCell(e.prev_job, e.prev_company, false, e.prev_job_name, e.prev_shade)}</td><td style="text-align:right;">${canEdit ? lcWasteIn(e) : lcWasteHtml(e)}</td><td style="white-space:nowrap;">${esc(lcStartShown(e))}</td><td>${canEdit ? lcJobCellIn(e, 'new') : lcJobCell(e.new_job, e.new_company, false, e.new_job_name, e.new_shade)}</td>
    ${cols.map(col => { const [c, m] = lcColMark(e, col); return canEdit && c !== 'lc-na' ? `<td class="${c} lc-tap" data-acc="rpt_line_clearance_edit" onclick="lcTogglePoint(${lcFormEntry(e, col.form).id}, ${col.n})" title="Click to ${c === 'lc-ok' ? 'untick' : 'tick'}">${m}</td>` : `<td class="${c}">${m}</td>`; }).join('')}
    <td class="${e.qc_cleared ? 'lc-ok' : 'lc-no'}${canEdit ? ' lc-tap' : ''}"${canEdit ? ` data-acc="rpt_line_clearance_edit" onclick="lcToggleQc(${e.id})" title="Click to mark ${e.qc_cleared ? 'not cleared' : 'cleared'} by the Line Manager"` : ''}>${e.qc_cleared ? '&#10003;' : '&#10007;'}</td><td>${esc(e.qa_name || '')}</td><td class="lc-rem-td">${canEdit ? lcRemarksIn(e) : esc(e.remarks || '')}</td>${canDel ? `<td><button class="btn btn-sm btn-danger" data-acc="rpt_line_clearance_delete" style="padding:2px 8px;font-size:11px;" onclick="deleteLcEntry(${e.id})" title="Delete this entry">Delete</button></td>` : ''}</tr>`).join('');
  return `<div class="lc-log">
    ${lcState.machine ? '' : `<div class="lc-machine">${esc(g.machine)}${(g.list.find(e => e.machine_code) || {}).machine_code ? ` <b style="font-size:12px;color:var(--text2);">${esc(g.list.find(e => e.machine_code).machine_code)}</b>` : ''} <span>${esc(secs.map(x => x.name).join(' · '))} &middot; ${g.list.length} entr${g.list.length === 1 ? 'y' : 'ies'}</span></div>`}
    ${withLegend ? lcLegendHtml(secs) : ''}
    <div class="report-scroll-wrap lc-wrap-tbl"><table class="ss-table lc-rep"><thead>${head}</thead><tbody>${body}</tbody></table></div></div>`;
}
// Each machine's code (SAPL/PR/005) from its entries, and the order the tabs go in: by code, no code last.
function lcCodeOf() { const m = new Map(); for (const r of lcState.rows || []) if (r.machine_code) m.set(r.machine, r.machine_code); return m; }
function lcMachineOrder(codes) { return (x, y) => { const a = codes.get(x) || '', b = codes.get(y) || ''; return (!a - !b) || a.localeCompare(b, undefined, { numeric: true }) || x.localeCompare(y); }; }
function lcBodyHtml() {
  const searched = lcSearched();
  const counts = new Map();
  for (const r of searched) counts.set(r.machine, (counts.get(r.machine) || 0) + 1);
  const codes = lcCodeOf();
  const machines = [...counts.keys()].sort(lcMachineOrder(codes));
  if (lcState.machine && !counts.has(lcState.machine) && !lcState.search) lcState.machine = '';
  const chip = (m, label, n, code) => `<button class="lc-mchip ${lcState.machine === m ? 'is-on' : ''}" onclick="lcSetFilter('machine', ${esc(JSON.stringify(m))})">${code ? `<span class="lc-mchip-code">${esc(code)}</span> ` : ''}${esc(label)} <span class="lc-mchip-n">${n}</span></button>`;
  const bar = `<div class="lc-mbar">${chip('', 'All machines', searched.length)}${machines.map(m => chip(m, m, counts.get(m), codes.get(m))).join('')}</div>`;
  const rows = lcFilteredRows();
  const groups = lcGroups(rows);
  const notCleared = rows.filter(r => !r.cleared || (r._pair && !r._pair.cleared)).length;   // a pair: cleared only when both are
  const summary = `<div style="color:var(--text2);font-size:13px;margin:4px 0 2px;">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}${rows.length ? ` &middot; <span style="color:#166534;font-weight:700;">${rows.length - notCleared} cleared</span> &middot; <span style="color:#b91c1c;font-weight:700;">${notCleared} not cleared</span>` : ''}</div>`;
  return bar + summary + (groups.length ? groups.map(g => lcTableHtml(g, !!lcState.machine)).join('')
    : '<div class="empty" style="padding:28px;text-align:center;">No line clearance entries for these filters.</div>');
}
function renderLineClearanceReport() {
  if (typeof mode !== 'undefined' && mode === 'station' && stationView === 'lc-report') { stationRender(); return; }
  const pane = document.getElementById('rt-line-clearance');
  if (!pane) return;
  pane.innerHTML = lcToolbarHtml() + `<div id="lc-rep-body">${lcBodyHtml()}</div>`;
  // Opened from a job card: scroll to that entry; the highlight fades after a while.
  if (lcState.highlight) {
    const row = pane.querySelector(`tr[data-lc-id="${lcState.highlight}"], tr[data-lc-pair="${lcState.highlight}"]`);
    if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const id = lcState.highlight;
    setTimeout(() => { if (lcState.highlight === id) { lcState.highlight = null; pane.querySelectorAll('tr.lc-hl').forEach(r => r.classList.remove('lc-hl')); } }, 6000);
  }
}
function lcToolbarHtml() {
  return `<div style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div><div class="dash-flbl">From</div><input class="filter" type="date" value="${esc(lcState.from)}" onchange="lcSetFilter('from', this.value)"></div>
      <div><div class="dash-flbl">To</div><input class="filter" type="date" value="${esc(lcState.to)}" onchange="lcSetFilter('to', this.value)"></div>
      <div style="flex:1;min-width:260px;max-width:480px;"><div class="dash-flbl">Search</div>
        <div class="lc-searchbar">
          <select onchange="lcSetFilter('machine', this.value)" title="Machine"><option value="">All machines</option>${[...new Set((lcState.rows || []).map(r => r.machine))].sort(lcMachineOrder(lcCodeOf())).map(m => `<option value="${esc(m)}" ${lcState.machine === m ? 'selected' : ''}>${lcCodeOf().get(m) ? esc(lcCodeOf().get(m)) + ' · ' : ''}${esc(m)}</option>`).join('')}</select>
          <input type="search" placeholder="Job no., company..." value="${esc(lcState.search)}" oninput="lcSearch(this.value)">
        </div></div>
      <div><div class="dash-flbl">Sort by <span style="font-weight:500;text-transform:none;">(oldest first)</span></div>
        <div class="lc-sortby">${[['job', 'Completion time'], ['entry', 'Entry time']].map(([k, l]) => `<button type="button" class="${(lcState.sort || 'job') === k ? 'is-on' : ''}" onclick="lcSetFilter('sort', '${k}')">${l}</button>`).join('')}</div></div>
      <div style="margin-left:auto;display:flex;gap:8px;"><button class="btn btn-sm" onclick="printLineClearance()">Print</button></div>
    </div>`;
}
// At the Station's Line Clearance Log (owner, 2026-11-13): saves go through the PIN-checked routes.
function lcAtStation() { return typeof mode !== 'undefined' && mode === 'station' && stationView === 'lc-report' && !!stationOperator; }
function lcStationWho() { return { pin: stationOperator.pin, person_name: (stationPerson && stationPerson.name) || '' }; }
// Green dot: open an entry and correct it (machine and sections stay as saved).
function openLcEdit(id) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e) return;
  const secsOf = r => { const f = r && LC_FORMS[r.form]; return f ? f.sections.filter(x => (r.sections || []).includes(x.name)).map(x => ({ ...x, entry: r })) : []; };
  const secs = [e, e._pair].filter(Boolean).sort((a, b) => String(b.form).localeCompare(String(a.form))).flatMap(secsOf);   // a pair: both sections' points (Die first), each saved on its own entry
  const inp = (key, label, type = 'text', extra = '') => `<div class="form-group"><label class="form-label">${label}</label><input type="${type}" id="lce-${key}" value="${esc(e[key] == null ? '' : String(e[key]).slice(0, key === 'entry_date' ? 10 : 500))}" ${extra}></div>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:720px;">
    <h2>Correct Line Clearance &middot; ${esc(e.machine)}</h2>
    <div style="color:var(--text2);font-size:13px;margin:-6px 0 10px;">${esc(secs.map(x => x.name).join(' · '))} &middot; saved by ${esc(e.qa_name || 'QA')}</div>
    <div class="form-row">${inp('entry_date', 'Date', 'date')}${inp('entry_time', 'Completion Time', 'time')}<div class="form-group"><label class="form-label">Starting Time (new job)</label><div style="display:flex;gap:6px;"><input type="date" id="lce-start_date" value="${esc(lcStartDay(e) || String(e.entry_date || '').slice(0, 10))}" title="The day the new job started - when it is not the entry's Date"><input type="time" id="lce-start_time" value="${esc(lcStartTime(e))}"></div></div></div>
    <div class="form-row">${inp('prev_job', 'Previous Job No.')}${inp('prev_company', 'Previous Company')}${inp('waste', 'Waste (QA)', 'number', 'min="0" step="any"')}</div>
    <div class="form-row">${inp('new_job', 'New Job No.')}${inp('new_company', 'New Company')}</div>
    <div class="form-group"><label class="form-label">Check points</label>
      ${secs.map(x => `<div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;padding:3px 8px;border-radius:6px;background:${x.color};margin:6px 0 4px;">${esc(x.name)}</div>${x.points.map(([n, en]) => `<label style="display:flex;gap:8px;align-items:center;padding:3px 0;cursor:pointer;"><input type="checkbox" class="lce-pt" value="${n}" data-entry="${x.entry.id}" ${(x.entry.points || {})[n] ? 'checked' : ''}> <b>${n}</b> ${esc(en)}</label>`).join('')}`).join('')}
    </div>
    <div class="form-group"><label style="display:flex;gap:8px;align-items:center;cursor:pointer;font-weight:700;"><input type="checkbox" id="lce-qc" ${e.qc_cleared ? 'checked' : ''}> Cleared by the Line Manager</label></div>
    ${inp('remarks', 'Remarks')}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveLcEdit(${e.id})">Save</button>
    </div>
  </div>`);
}
// Typed straight into the table (owner, 2026-11-14): no box opens - tap, the keypad comes up, Enter or tapping
// away saves. An empty New Job shows "+ new job"; filling it in starts that job now (the server sets the time).
function lcJobCellIn(e, side) {
  const key = side + '_job', v = e[key] == null ? '' : String(e[key]);
  const name = e[side + '_job_name'], co = e[side + '_company'];
  // The box as wide as its number (owner, 2026-12-04: the QA Station tablet cut "E-1737" / a manual 4000... number).
  const shown = v ? lcJobNo(v) : '';
  return `<input class="lc-cell-in lc-cell-job" inputmode="numeric" enterkeyhint="done" autocomplete="off" value="${esc(shown)}" data-was="${esc(shown)}" style="width:${Math.max(9, shown.length + 2)}ch;"
      placeholder="${side === 'new' ? '+ new job' : '+ job no.'}" title="Type the job number - Enter or tap away saves"
      oninput="this.style.width = Math.max(9, this.value.length + 2) + 'ch'"
      onkeydown="if (event.key === 'Enter') { event.preventDefault(); this.blur(); }" onchange="lcCellSave(${e.id}, '${key}', this)">${lcShadeTagHtml(v && e[side + '_shade'], false)}${lcJobNameHtml(v, name, false)}${co ? `<div class="lc-co">${esc(co)}</div>` : ''}`;
}
function lcWasteIn(e) {
  const jc = e.jc_waste != null ? `<span style="color:#166534;font-weight:700;" title="Job card waste of the previous job">${esc(lcWaste(e.jc_waste))}</span> <span style="color:var(--text2);">/</span> ` : '';
  const v = e.waste == null || e.waste === '' ? '' : String(+(+e.waste).toFixed(2));
  return `<span style="white-space:nowrap;">${jc}<input class="lc-cell-in lc-cell-waste" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${esc(v)}" data-was="${esc(v)}" placeholder="waste"
      title="Waste QA counted - Enter or tap away saves" onkeydown="if (event.key === 'Enter') { event.preventDefault(); this.blur(); }" onchange="lcCellSave(${e.id}, 'waste', this)"></span>`;
}
// A tick / cross, and QC, change with one click; Remarks typed in place (owner, 2026-11-18).
let lcTapBusy = false;
async function lcTogglePoint(id, n) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e || lcTapBusy) return;
  lcTapBusy = true;
  try { await lcSaveRow(e, { points: { ...(e.points || {}), [n]: !(e.points || {})[n] } }); } finally { lcTapBusy = false; }
}
async function lcToggleQc(id) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e || lcTapBusy) return;
  lcTapBusy = true;
  try { await lcSaveRow(e, { qc_cleared: !e.qc_cleared }); } finally { lcTapBusy = false; }
}
function lcRemarksIn(e) {
  const v = String(e.remarks || '');
  setTimeout(lcFitRems, 0);   // after the log is on screen: each remarks box grows to show all its text
  return `<textarea class="lc-cell-in lc-cell-rem" rows="1" enterkeyhint="done" autocomplete="off" maxlength="500" data-was="${esc(v)}" placeholder="+ remarks"
      title="Type the remarks - Enter or tap away saves" oninput="lcFitRem(this)" onkeydown="if (event.key === 'Enter') { event.preventDefault(); this.blur(); }" onchange="lcCellSave(${e.id}, 'remarks', this)">${esc(v)}</textarea>`;
}
// Browsers without field-sizing: grow the box to its text so long remarks wrap instead of being cut off.
function lcFitRem(el) {
  if (!el || (window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'))) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}
function lcFitRems() { document.querySelectorAll('textarea.lc-cell-rem').forEach(lcFitRem); }
async function lcCellSave(id, key, el) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e) return;
  const v = el.value.trim();
  if (v === el.dataset.was) return;
  if ((key === 'prev_job' && !v && !String(e.new_job || '').trim()) || (key === 'new_job' && !v && !String(e.prev_job || '').trim())) { notify('Enter the previous job or the new job'); el.value = el.dataset.was; return; }
  if (key === 'waste' && v !== '' && !(+v >= 0)) { notify('Waste must be a number'); el.value = el.dataset.was; return; }
  el.disabled = true;
  await lcSaveRow(e, { [key]: v });
}
function lcRowBody(e, change) {
  return { entry_date: String(e.entry_date || '').slice(0, 10), entry_time: e.entry_time || '', start_time: lcStartTime(e), prev_job: e.prev_job || '', prev_company: e.prev_company || '',
    waste: e.waste == null ? '' : String(e.waste), new_job: e.new_job || '', new_company: e.new_company || '', points: { ...(e.points || {}) },
    qc_cleared: !!e.qc_cleared, remarks: e.remarks || '', ...change };
}
async function lcPutRow(id, body) {
  if (lcAtStation()) await api('POST', `/api/station/line-clearance/${id}/edit`, { ...body, ...lcStationWho() });
  else await api('PUT', '/api/line-clearance/' + id, body);
}
async function lcSaveRow(e, change) {
  try {
    await lcPutRow(e.id, lcRowBody(e, change));
    // One row of a pair (Die + Coating saved together): what both share goes to the other entry too - its own
    // ticks stay, and the waste stays on the first only.
    const shared = Object.fromEntries(Object.entries(change).filter(([k]) => k !== 'points' && k !== 'waste'));
    if (e._pair && Object.keys(shared).length) await lcPutRow(e._pair.id, lcRowBody(e._pair, shared));
    notify('Saved');
    lcState.highlight = e._pairOf || e.id;   // the row it saved flashes - in the app and at the Station
    if (lcAtStation()) await stationLoadLcReport(); else await openLineClearanceReport();
  } catch (err) { notify('Error: ' + err.message); renderLineClearanceReport(); }
}
async function saveLcEdit(id) {
  const v = k => (document.getElementById('lce-' + k) || {}).value || '';
  const pointsOf = eid => { const p = {}; document.querySelectorAll(`.lce-pt[data-entry="${eid}"]`).forEach(cb => { p[cb.value] = cb.checked; }); return p; };
  const body = { entry_date: v('entry_date'), entry_time: v('entry_time'), start_time: v('start_time'), start_date: v('start_date'), prev_job: v('prev_job').trim(), prev_company: v('prev_company').trim(),
    waste: v('waste'), new_job: v('new_job').trim(), new_company: v('new_company').trim(), points: pointsOf(id), qc_cleared: !!document.getElementById('lce-qc')?.checked, remarks: v('remarks').trim() };
  if (!body.prev_job && !body.new_job) { notify('Enter the previous job or the new job'); return; }
  const lead = (lcState.rows || []).find(r => r.id === id), pair = lead && lead._pair;
  showSaving(true);
  try {
    await lcPutRow(id, body);
    // Die + Coating saved together: the same Date, times, jobs, Line Manager and remarks on the other entry, with
    // its own ticks; its waste stays as it was (counted once, on the first).
    if (pair) await lcPutRow(pair.id, { ...body, points: pointsOf(pair.id), waste: pair.waste == null ? '' : String(pair.waste) });
    closeModal();
    notify('Line clearance corrected');
    if (lcAtStation()) await stationLoadLcReport(); else await openLineClearanceReport();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteLcEntry(id) {
  const e = (lcState.rows || []).find(r => r.id === id);
  if (!e) return;
  const ok = await confirmDialog({ title: 'Delete this line clearance?', danger: true, confirmText: 'Delete',
    message: `${e.machine} · ${fmtDMY(e.entry_date)} ${hm12(e.entry_time)} · job ${e.prev_job} → ${e.new_job}${e._pair ? ' (Die Cutting and Coating - both go)' : ''}. It leaves the report and the QA screen.` });
  if (!ok) return;
  showSaving(true);
  try {
    for (const did of [id, ...(e._pair ? [e._pair.id] : [])]) {   // one row of a pair = both its entries
      if (lcAtStation()) await api('POST', `/api/station/line-clearance/${did}/delete`, lcStationWho());
      else await api('DELETE', '/api/line-clearance/' + did);
    }
    notify('Line clearance deleted');
    if (lcAtStation()) await stationLoadLcReport(); else await openLineClearanceReport();
  } catch (err) { notify('Error: ' + err.message); }
  showSaving(false);
}
// One page per machine, laid out like the paper log (only its own sections' points).
function printLineClearance() {
  const rows = lcFilteredRows();
  if (!rows.length) { notify('Nothing to print - empty filter result.'); return; }
  const td = 'border:1px solid #000;padding:3px 4px;';
  const groups = lcGroups(rows);
  const pages = groups.map((g, gi) => {
    const forms = (g.forms || [g.form]).map(k => LC_FORMS[k]);
    const f = { doc: forms.map(x => x.doc).join(' + '), title: forms.map(x => x.title).join(' + ') };
    const secs = lcGroupSections(g);
    const cols = lcGroupCols(g), mixed = forms.length > 1;
    const legend = secs.map(x => x.points.map((pt, j) => `<tr>
      ${j === 0 ? `<td rowspan="${x.points.length}" style="${td}background:${x.color};font-weight:bold;width:90px;">${esc(x.name)}<div style="font-weight:normal;" dir="rtl">${x.ur}</div></td>` : ''}
      <td style="${td}background:${x.color};text-align:center;font-weight:bold;width:22px;">${pt[0]}</td><td style="${td}">${esc(pt[1])}</td><td style="${td}text-align:right;" dir="rtl">${pt[2]}</td></tr>`).join('')).join('');
    const head = `<tr style="background:#f7f1ea;"><th style="${td}">#</th><th style="${td}">Date</th><th style="${td}">Entry Time</th><th style="${td}">Completion Time</th><th style="${td}">Previous Job No.</th>
      <th style="${td}">Waste <span style="font-weight:normal;"><span style="color:#166534;">job card</span> / <span style="color:#b91c1c;">QA</span></span></th><th style="${td}">Starting Time</th><th style="${td}">New Job No.</th>
      ${cols.map(c => `<th style="${td}background:${c.sec.color};width:20px;">${c.n}</th>`).join('')}
      <th style="${td}">Line Manager</th><th style="${td}">QA</th><th style="${td}">Remarks</th></tr>`;
    const body = g.list.map((e, i) => `<tr><td style="${td}text-align:center;">${i + 1}</td><td style="${td}">${esc(fmtDMY(e.entry_date))}</td><td style="${td}">${lcEntryAt(e) ? esc(fmtDMYT12(new Date(lcEntryAt(e)))) : ''}</td><td style="${td}">${esc(hm12(e.entry_time))}</td>
      <td style="${td}">${lcSecTagHtml(e, mixed, true)}${lcJobCell(e.prev_job, e.prev_company, true, e.prev_job_name, e.prev_shade)}</td><td style="${td}text-align:right;">${lcWasteHtml(e, true)}</td><td style="${td}">${esc(lcStartShown(e))}</td><td style="${td}">${lcJobCell(e.new_job, e.new_company, true, e.new_job_name, e.new_shade)}</td>
      ${cols.map(col => { const [c] = lcColMark(e, col); return `<td style="${td}text-align:center;font-weight:bold;${c === 'lc-ok' ? 'color:#166534;background:#dcfce7;' : c === 'lc-no' ? 'color:#b91c1c;background:#fee2e2;' : 'color:#888;'}">${c === 'lc-ok' ? '&#10003;' : c === 'lc-no' ? '&#10007;' : '&ndash;'}</td>`; }).join('')}
      <td style="${td}text-align:center;font-weight:bold;color:${e.qc_cleared ? '#166534' : '#b91c1c'};background:${e.qc_cleared ? '#dcfce7' : '#fee2e2'};">${e.qc_cleared ? '&#10003;' : '&#10007;'}</td><td style="${td}">${esc(e.qa_name || '')}</td><td style="${td}">${esc(e.remarks || '')}</td></tr>`).join('');
    const dates = g.list.map(e => String(e.entry_date).slice(0, 10)).sort();
    return `<div style="${REPORT_PRINT_WRAP}${gi < groups.length - 1 ? 'page-break-after:always;break-after:page;' : ''}">
      <div style="margin-bottom:6px;">${reportPrintHeading({ title: 'LINE CLEARANCE LOG', formCode: `Doc No: ${f.doc} · Rev:00 · Effective Date: 01-10-2026`, scope: f.title,
        dateText: `${fmtDMY(lcState.from)} - ${fmtDMY(lcState.to)}`, note: `Generated: ${fmtDMYT12(new Date())}` })}</div>
      <table style="width:100%;font-size:8.5pt;border-collapse:collapse;margin-bottom:6px;"><tr>
        <td style="${td}"><b>Machine Name:</b> ${esc(g.machine)}</td><td style="${td}"><b>Machine ID:</b> ${esc((g.list.find(e => e.machine_code) || {}).machine_code || '')}</td>
        <td style="${td}"><b>Section:</b> ${esc(secs.map(x => x.name).join(', '))}</td>
        <td style="${td}"><b>Period:</b> ${esc(fmtDMY(dates[0]))} to ${esc(fmtDMY(dates[dates.length - 1]))}</td></tr></table>
      <table style="width:100%;font-size:7.5pt;border-collapse:collapse;margin-bottom:6px;"><tr><td colspan="4" style="${td}font-weight:bold;">CHECK POINTS &middot; &#10003; OK &nbsp; &#10007; Not OK &nbsp; &ndash; N/A</td></tr>${legend}</table>
      <table style="width:100%;font-size:8pt;border-collapse:collapse;">${head}${body}</table>
      <div style="display:flex;justify-content:space-between;gap:12px;margin-top:8px;font-size:8.5pt;">
        <div><b>${esc(LC_NOTE)}</b><div dir="rtl">${LC_NOTE_UR}</div></div>
        <div style="white-space:nowrap;">QA Review &mdash; Sign ____________ &nbsp; Date ________</div>
      </div>
    </div>`;
  }).join('');
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style><div>${pages}</div>`;
  reportPrintPrepare(area, 'landscape');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => {
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}
function openCostReportPage() {
  openReportsGroup('cost-report-group');
  setReportsTab('cost-report');
}
async function openCostReport() {
  const pane = document.getElementById('rt-cost-report');
  if (!pane) return;
  pane.innerHTML = '<div class="hg-data-empty" style="padding:24px;text-align:center;color:var(--text2);">Loading&hellip;</div>';
  try {
    const [rates, boardRates, batches] = await Promise.all([api('GET', '/api/cost-settings'), api('GET', '/api/cost-board-rates'),
      api('GET', '/api/cost-batches').catch(() => null)]);
    _costRates = new Map((rates || []).map(r => [r.key, r]));
    _costBoardRates = new Map((boardRates || []).map(r => [Number(r.job_id), Number(r.rate_per_kg) || 0]));
    _costBatchList = (batches && batches.batches) || [];
    _costAllocs = new Map(((batches && batches.allocs) || []).map(a => [Number(a.tx_id), Array.isArray(a.alloc) ? a.alloc : []]));
    _costBatchOut = new Map();
    for (const a of ((batches && batches.allocs) || [])) for (const x of (Array.isArray(a.alloc) ? a.alloc : [])) {
      const k = crBatchKey(a.item_id, x.n); _costBatchOut.set(k, (_costBatchOut.get(k) || 0) + (+x.sheets || 0));
    }
    crBuildBatchEff();
  } catch (e) {
    pane.innerHTML = `<div style="padding:24px;text-align:center;color:#A32D2D;">Error: ${esc(e.message)}</div>`;
    return;
  }
  renderCostReportFilters();
}
function costSetFilter(field, value, redrawFilters) {
  costReportState[field] = value;
  if (redrawFilters) renderCostReportFilters(); else renderCostReportTable();
}
function costClearFilters() {
  Object.assign(costReportState, { company: '', type: '', period: '', from: '', to: '', q: '', po: '', ch: '' });
  renderCostReportFilters();
}
function renderCostReportFilters() {
  const pane = document.getElementById('rt-cost-report');
  if (!pane) return;
  const s = costReportState;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const companies = [...new Set(jobs.map(j => (j.client || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const periods = [['', 'All time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['last-month', 'Last month'], ['year', 'This year'], ['last-year', 'Last year'], ['custom', 'Custom range…']];
  pane.innerHTML = `
    <div class="hg-filters" style="margin-bottom:8px;">
      <input class="hg-search" placeholder="Search #id, name, code, machine&hellip;" value="${esc(s.q)}" oninput="costSetFilter('q',this.value)" style="max-width:230px;">
      <input class="hg-search" placeholder="PO No.&hellip;" value="${esc(s.po)}" oninput="costSetFilter('po',this.value)" style="max-width:150px;">
      <input class="hg-search" placeholder="Challan No.&hellip;" value="${esc(s.ch)}" oninput="costSetFilter('ch',this.value)" style="max-width:170px;">
    </div>
    <div class="hg-filters" style="margin-bottom:14px;">
      <select class="hg-select" onchange="costSetFilter('company',this.value)">
        <option value="">All companies</option>
        ${companies.map(c => `<option value="${esc(c)}"${c === s.company ? ' selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <select class="hg-select" onchange="costSetFilter('type',this.value)">
        <option value="">All types</option>
        ${['syrup', 'tablet', 'capsule', 'leaflet', 'label'].map(t => `<option value="${t}"${t === s.type ? ' selected' : ''}>${cap(t)}</option>`).join('')}
      </select>
      <select class="hg-select" onchange="costSetFilter('period',this.value,true)">
        ${periods.map(([v, l]) => `<option value="${v}"${v === s.period ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
      ${s.period === 'custom' ? `<span style="display:inline-flex;gap:6px;align-items:center;">
        <input type="date" class="hg-select" value="${esc(s.from)}" onchange="costSetFilter('from',this.value)" style="min-width:0;">
        <span style="color:var(--text2);font-size:12px;">to</span>
        <input type="date" class="hg-select" value="${esc(s.to)}" onchange="costSetFilter('to',this.value)" style="min-width:0;">
      </span>` : ''}
      <button class="btn btn-sm" id="cr-clear" onclick="costClearFilters()">Clear filters</button>
      <button class="btn btn-sm" data-acc="rpt_cost_settings" data-acc-need="view" onclick="openCostSettings()" style="margin-left:auto;background:transparent;color:var(--text2);border:1px solid var(--border);">Cost Settings</button>
      <button class="btn btn-sm bf-normal" onclick="exportCostReport()">Export to Excel</button>
    </div>
    <div id="cr-note" style="font-size:12px;color:var(--text2);margin-bottom:10px;"></div>
    <div id="cr-table"></div>`;
  renderCostReportTable();
}
function costReportRows() {
  const s = costReportState;
  const compFilter = s.company.trim().toLowerCase(), typeFilter = s.type;
  const jobQ = s.q.trim().toLowerCase(), poQ = s.po.trim().toLowerCase(), chQ = s.ch.trim().toLowerCase();
  // A targeted search looks across every date, whatever the period says.
  const { from: dateFrom, to: dateTo } = (jobQ || poQ || chQ) ? { from: null, to: null } : _crPeriodRange(s.period, s.from, s.to);
  const filtered = jobs.filter(j => {
    // In-progress and delivered jobs only: not New Jobs, not Pending Stock
    // (a job at CTP with no paper issued yet is in that queue too).
    if (isNewJob(j) || j.issuance_status === 'pending' || ctpAwaitingStock(j)) return false;
    if (compFilter && (j.client || '').trim().toLowerCase() !== compFilter) return false;
    if (typeFilter && _crJobType(j) !== typeFilter) return false;
    if (jobQ) {
      const hay = `${j.id || ''} ${j.name || ''} ${j.client || ''} ${j.jobcode || ''} ${j.paper || ''} ${j.machine || ''} ${j.ref || ''} ${j.mrp || ''}`.toLowerCase();
      if (!hay.includes(jobQ)) return false;
    }
    const list = Array.isArray(j.deliveries) ? j.deliveries : [];
    if (poQ) {
      const shipPo = list.map(d => String((d && d.po_no) || '').toLowerCase()).join(' ');
      if (!String(j.ref || '').toLowerCase().includes(poQ) && !shipPo.includes(poQ)) return false;
    }
    if (chQ && !list.map(d => `${(d && d.challan_no) || ''} ${(d && d.notes) || ''}`).join(' ').toLowerCase().includes(chQ)) return false;
    if (dateFrom || dateTo) {
      const dt = _crJobDate(j);
      if (!dt) return false;
      if (dateFrom && dt < dateFrom) return false;
      if (dateTo && dt >= dateTo) return false;
    }
    return true;
  });
  return filtered.map(j => {
    const { paperType, l, w, gsm } = _crParsePaper(j);
    const packets = _crPacketsConsumed(j);
    const isRe = _crIsReamPaper(paperType);
    const packSize = isRe ? 500 : 100;
    const kgPerPack = (l && w && gsm) ? (l * w * gsm) / (isRe ? 3100 : 15500) : 0;
    const totalKg = kgPerPack * packets;
    const boardRateOverride = _costBoardRates.get(j.id) || 0;
    // Main, 2nd and 3rd paper, each by the batches it came from (crJobBoardParts).
    const boardParts = crJobBoardParts(j, { packets, kgPerPack, paperType });
    const boardKg = boardParts.reduce((a, x) => a + x.kg, 0);
    const settingsCost = boardParts.reduce((a, x) => a + x.cost, 0);
    const extraPackets = boardParts.filter(x => x.paper !== 'Main').reduce((a, x) => a + x.packets, 0);
    const paperEff = boardKg > 0 ? settingsCost / boardKg : 0;   // shown as Rs/kg
    const boardRate = boardRateOverride > 0 ? boardRateOverride : paperEff;
    const boardRateSource = boardRateOverride > 0 ? 'override' : (settingsCost > 0 ? 'settings' : '');
    const jsheets = parseFloat(String(j.sheets || '').replace(/[^0-9.\-]/g, ''));
    const sheetsFromJob = Number.isFinite(jsheets) && jsheets > 0;
    const sheets = sheetsFromJob ? jsheets : packets * packSize;
    const coatingList = splitCoatings(j.coatings);
    const coatingBreakdown = coatingList.map(name => {
      const eff = _crEffRate(_costRates.get(_crCoatingKey(name)));
      return { name, rate: eff, cost: eff * sheets };
    });
    // Revenue, base rate and tax, shipment by shipment.
    let revenue = 0, cartonsPriced = 0, rateSum = 0, taxSum = 0, seenTax = null, mixed = false;
    for (const d of (Array.isArray(j.deliveries) ? j.deliveries : [])) {
      const c = parseFloat(d && d.cartons) || 0;
      const p = shipmentPricing(j, d);
      if (c <= 0 || p.rate === null) continue;
      revenue += c * p.rate * (1 + p.tax / 100);
      rateSum += c * p.rate; taxSum += c * p.tax; cartonsPriced += c;
      if (seenTax === null) seenTax = p.tax; else if (Math.abs(seenTax - p.tax) > 0.01) mixed = true;
    }
    const qty = totalDeliveredCartons(j);
    return {
      id: j.id, date: _crJobDate(j), client: (j.client || '').trim(),
      code: j.is_shade_card ? 'Shade Card' : (j.jobcode || ''), name: j.name || '', type: _crJobType(j),
      coatings: coatingList.join(', '), coatingBreakdown, coatingCost: coatingBreakdown.reduce((a, c) => a + c.cost, 0),
      paperType, size: (l && w) ? `${l}×${w}` : '', gsm, ups: j.ups || '',
      packets, packUnit: isRe ? 'reams' : 'pkts', packSize, sheets, sheetsFromJob, kgPerPack, totalKg: boardKg || totalKg, extraPackets,
      // A rate typed on this job (Rs/kg) is for this job only: every paper's kg at it.
      boardRate, boardRateOverride, boardRateSource, boardParts, boardCost: boardRateOverride > 0 ? (boardKg || totalKg) * boardRateOverride : settingsCost,
      qty, revenue, rate: qty > 0 ? revenue / qty : 0,
      baseRate: cartonsPriced > 0 ? rateSum / cartonsPriced : 0,
      taxPct: { avg: cartonsPriced > 0 ? taxSum / cartonsPriced : 0, mixed },
    };
  }).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}
function renderCostReportTable() {
  const el = document.getElementById('cr-table');
  if (!el || !_costRates) return;
  const s = costReportState;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const fmtMoney = n => 'Rs ' + Math.round(n).toLocaleString('en-IN');
  const fmtQty = n => (n ? n.toLocaleString('en-IN') : '');
  const noVal = '<span style="color:#b91c1c;">—</span>', dim = '<span style="color:var(--text2);">—</span>';
  const canEdit = hasPerm('rpt_cost_settings', 'yes');
  const jobRows = costReportRows();
  const sum = k => jobRows.reduce((a, r) => a + r[k], 0);
  const totalPackets = sum('packets'), totalSheets = sum('sheets'), totalKgAll = sum('totalKg'), totalBoardCost = sum('boardCost'), totalCoatingCost = sum('coatingCost'), totalQty = sum('qty'), totalRevenue = sum('revenue');
  const contribCount = jobRows.filter(r => r.revenue > 0).length;
  _costLastRows = jobRows;
  _costLastTotals = { totalQty, totalRevenue, totalPackets, totalSheets, totalKg: totalKgAll, totalBoardCost, totalCoatingCost };
  const anyFilter = s.company || s.type || s.period || s.q || s.po || s.ch;
  const clearBtn = document.getElementById('cr-clear');
  if (clearBtn) clearBtn.style.display = anyFilter ? '' : 'none';
  const periodNames = { today: 'Today', week: 'This week', month: 'This month', 'last-month': 'Last month', year: 'This year', 'last-year': 'Last year' };
  const note = document.getElementById('cr-note');
  if (note) note.innerHTML = [
    s.company ? `Company: ${esc(s.company)}` : '',
    s.type ? `Type: ${esc(cap(s.type))}` : '',
    s.period ? `Period: ${s.period === 'custom' ? esc((s.from || '…') + ' to ' + (s.to || '…')) : periodNames[s.period]}` : '',
  ].filter(Boolean).join(' &middot; ');
  // A rate typed here re-draws the table: keep the scroll and the focus.
  const prevWrap = el.querySelector('.hg-sales-tablewrap');
  const prevLeft = prevWrap ? prevWrap.scrollLeft : 0, prevTop = prevWrap ? prevWrap.scrollTop : 0;
  const focusId = document.activeElement && el.contains(document.activeElement) ? document.activeElement.getAttribute('data-cr-id') : null;
  el.innerHTML = `
    <div class="hg-sales-tablewrap">
      <table class="hg-sales-table">
        <thead>
          <tr>
            <th>#</th><th>Date</th><th>Company</th><th>Job Name</th><th>Code</th><th>Type</th><th>Coatings</th>
            <th>Paper Type</th><th>Board Size</th>
            <th class="num">GSM</th>
            <th class="num" title="Ups (pieces per sheet) from the job card">Ups</th>
            <th class="num">Packets</th>
            <th class="num" title="Working sheets from the job card (Sheets Qty), or packets × pack size when unset">Sheets</th>
            <th class="num" title="kg per packet / ream from paper size × GSM">kg/pack</th>
            <th class="num">Total kg</th>
            <th class="num" style="min-width:100px;">Rate (Rs/kg)</th>
            <th class="num">Board Cost</th>
            <th class="num" style="min-width:180px;" title="Rate (Rs/sheet from Cost Settings) × Sheets, per coating">Coating Cost</th>
            <th class="num" title="Board Cost + Coating Cost for this job">Cost (Rs)</th>
            <th class="num" style="min-width:100px;" title="Average rate per box across all shipments + tax">Rate (Rs/box)</th>
            <th class="num">Delivered Qty</th>
            <th class="num" title="Σ (shipment cartons × rate × (1 + tax/100))">Revenue</th>
          </tr>
        </thead>
        <tbody>
          ${jobRows.length ? jobRows.map(r => `
            <tr class="${r.revenue === 0 ? 'muted' : ''}">
              <td class="num">${esc(r.id)}</td>
              <td>${esc(r.date ? fmtDMY(r.date) : '')}</td>
              <td>${esc(r.client)}</td>
              <td>${esc(r.name)}</td>
              <td>${esc(r.code)}</td>
              <td>${r.type ? esc(cap(r.type)) : ''}</td>
              <td>${r.coatings ? esc(r.coatings) : dim}</td>
              <td>${esc(r.paperType) || noVal}</td>
              <td>${esc(r.size) || noVal}</td>
              <td class="num">${r.gsm || noVal}</td>
              <td class="num">${r.ups ? esc(r.ups) : dim}</td>
              <td class="num" title="${r.extraPackets ? 'Main paper + 2nd / 3rd paper' : ''}">${r.packets ? r.packets.toLocaleString('en-IN') + ' <span style="color:var(--text2);font-size:10px;">' + r.packUnit + '</span>' : noVal}${r.extraPackets ? `<div style="font-size:10.5px;color:var(--text2);">+ ${(Math.round(r.extraPackets * 100) / 100).toLocaleString('en-IN')} 2nd / 3rd</div>` : ''}</td>
              <td class="num" title="${r.sheetsFromJob ? 'From job card Sheets Qty' : 'Computed: packets × pack size (no Sheets Qty on the job)'}">${r.sheets ? r.sheets.toLocaleString('en-IN') : ''}</td>
              <td class="num">${r.kgPerPack ? r.kgPerPack.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : ''}</td>
              <td class="num">${r.totalKg ? r.totalKg.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : ''}</td>
              <td class="num" title="${r.boardRateSource === 'settings' ? 'Auto from Cost Settings — type here to override for this job' : (r.boardRateSource === 'override' ? 'Manual override for this job' : 'No rate — set one in Cost Settings, or type here')}">
                <input type="number" step="0.01" min="0" value="${r.boardRateOverride || ''}"${canEdit ? '' : ' disabled'}
                       placeholder="${r.boardRateSource === 'settings' ? (Math.round(r.boardRate * 100) / 100) : '0'}" data-cr-id="${r.id}"
                       onchange="costSaveBoardRate(${r.id}, this.value)"
                       style="width:80px;text-align:right;padding:4px 6px;font-size:12px;border:1px solid var(--border2);border-radius:6px;background:${r.boardRateSource === 'settings' ? '#f0fdf4' : 'var(--bg)'};color:var(--text);">
              </td>
              <td class="num" style="text-align:right;font-variant-numeric:tabular-nums;">
                <div class="money">${r.boardCost ? fmtMoney(r.boardCost) : '—'}</div>
                ${r.boardRateSource !== 'override' && r.boardParts && (r.boardParts.length > 1 || r.boardParts.some(x => x.n > 1 || x.paper !== 'Main')) ? `<div style="font-size:10.5px;line-height:1.35;color:var(--text2);margin-top:2px;">${r.boardParts.map(x => `<div${x.noRate ? ' style="color:#b91c1c;"' : ''} title="${esc(crPartText(x))}${x.own ? '' : ' (the paper rate)'}">${esc(x.paper)} · ${esc(x.itemId ? crBatchName(x.itemId, x.n) : '1st batch')} <b>${Math.round(x.cost).toLocaleString('en-IN')}</b></div>`).join('')}</div>` : ''}
              </td>
              <td class="num" style="text-align:right;font-variant-numeric:tabular-nums;">
                ${r.coatingBreakdown.length ? `
                  <div style="font-size:11px;line-height:1.35;">
                    ${r.coatingBreakdown.map(c => c.cost > 0
                      ? `<span title="${esc(c.name)} @ Rs ${c.rate}/sheet × ${r.sheets.toLocaleString('en-IN')} sheets">${esc(c.name)} <b>${Math.round(c.cost).toLocaleString('en-IN')}</b></span>`
                      : `<span style="color:#b91c1c;" title="${esc(c.name)} — no rate set in Cost Settings">${esc(c.name)} <b>0</b></span>`
                    ).join(' <span style="color:var(--text2);font-weight:400;">+</span> ')}
                  </div>
                  ${r.coatingCost > 0 ? `<div class="money" style="font-size:12px;margin-top:2px;">= ${fmtMoney(r.coatingCost)}</div>` : ''}` : '—'}
              </td>
              <td class="num money" title="Board Cost + Coating Cost = total material cost for this job">${(r.boardCost + r.coatingCost) ? fmtMoney(r.boardCost + r.coatingCost) : '—'}</td>
              <td class="num" style="font-variant-numeric:tabular-nums;" title="base rate + tax%">${r.baseRate
                ? `${r.baseRate.toLocaleString('en-IN', { maximumFractionDigits: 4 })} <span style="color:var(--text2);font-size:11px;">+${r.taxPct.avg.toLocaleString('en-IN', { maximumFractionDigits: 2 })}%${r.taxPct.mixed ? '<span title="mixed tax across shipments" style="color:#b45309;">*</span>' : ''}</span>`
                : '—'}</td>
              <td class="num">${fmtQty(r.qty)}</td>
              <td class="num money" title="Σ across shipments including tax">${r.revenue ? fmtMoney(r.revenue) : '—'}</td>
            </tr>`).join('') : `
            <tr><td colspan="22" style="text-align:center;padding:24px;color:var(--text2);font-style:italic;">No jobs match the current filters.</td></tr>`}
        </tbody>
        ${jobRows.length ? `
        <tfoot>
          <tr>
            <td colspan="11">TOTAL &mdash; ${jobRows.length} job${jobRows.length === 1 ? '' : 's'}
              ${contribCount < jobRows.length ? `<span style="font-weight:500;font-size:11px;"> (${contribCount} contributing)</span>` : ''}
            </td>
            <td class="num">${totalPackets ? totalPackets.toLocaleString('en-IN') : ''}</td>
            <td class="num">${totalSheets ? totalSheets.toLocaleString('en-IN') : ''}</td>
            <td></td>
            <td class="num">${totalKgAll ? totalKgAll.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : ''}</td>
            <td></td>
            <td class="num money">${totalBoardCost ? fmtMoney(totalBoardCost) : ''}</td>
            <td class="num money">${totalCoatingCost ? fmtMoney(totalCoatingCost) : ''}</td>
            <td class="num money">${(totalBoardCost + totalCoatingCost) ? fmtMoney(totalBoardCost + totalCoatingCost) : ''}</td>
            <td></td>
            <td class="num">${fmtQty(totalQty)}</td>
            <td class="num money">${fmtMoney(totalRevenue)}</td>
          </tr>
        </tfoot>` : ''}
      </table>
    </div>`;
  const nextWrap = el.querySelector('.hg-sales-tablewrap');
  if (nextWrap) { nextWrap.scrollLeft = prevLeft; nextWrap.scrollTop = prevTop; }
  if (focusId) { const f = el.querySelector(`input[data-cr-id="${focusId}"]`); if (f) f.focus(); }
}
// This job's own Rs/kg, typed in the table. Blank / 0 goes back to Cost Settings.
async function costSaveBoardRate(id, value) {
  const rate = Math.max(0, Number(value) || 0);
  const prev = _costBoardRates.get(id);
  _costBoardRates.set(id, rate);
  renderCostReportTable();
  try {
    await api('PUT', '/api/cost-board-rates/' + id, { rate_per_kg: rate });
  } catch (e) {
    if (prev) _costBoardRates.set(id, prev); else _costBoardRates.delete(id);
    renderCostReportTable();
    notify('Could not save rate: ' + (e.message || e));
  }
}
async function exportCostReport() {
  const rows = _costLastRows || [], totals = _costLastTotals || {};
  if (!rows.length) { notify('Nothing to export.'); return; }
  try { await ensureXlsx(); } catch (e) { notify(e.message || 'Failed to load Excel library.'); return; }
  const cap = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  const header = ['#', 'Date', 'Company', 'Job Name', 'Code', 'Type', 'Coatings', 'Paper Type', 'Board Size', 'GSM', 'Ups', 'Packets', 'Pack Unit', 'Sheets', 'kg/pack', 'Total kg',
    'Rate (Rs/kg)', 'Board Cost (Rs)', 'Board Breakdown (paper · batch)', 'Coating Breakdown', 'Coating Cost (Rs)', 'Cost (Rs)', 'Base Rate (Rs/box)', 'Tax %', 'Rate + Tax (Rs/box)', 'Delivered Qty', 'Revenue (Rs)'];
  const aoa = [header];
  for (const r of rows) {
    aoa.push([r.id, r.date ? fmtDMY(r.date) : '', r.client, r.name, r.code, cap(r.type), r.coatings || '', r.paperType || '', r.size || '', r.gsm || '', r.ups || '',
      r.packets || '', r.packUnit || '', r.sheets || '', r.kgPerPack || '', r.totalKg || '', r.boardRate || '', r.boardCost || '',
      r.boardRateSource === 'override' ? 'Rate typed on this job' : (r.boardParts || []).map(x => crPartText(x)).join(' + '),
      r.coatingBreakdown.map(c => `${c.name} ${Math.round(c.cost)}`).join(' + '), r.coatingCost || '', (r.boardCost + r.coatingCost) || '',
      r.baseRate || '', r.taxPct.mixed ? 'mixed' : (r.taxPct.avg || ''), r.rate || '', r.qty || '', r.revenue || '']);
  }
  aoa.push(['', '', '', '', '', 'TOTAL', '', '', '', '', '', totals.totalPackets || 0, '', totals.totalSheets || 0, '', totals.totalKg || 0, '', totals.totalBoardCost || 0,
    '', '', totals.totalCoatingCost || 0, (totals.totalBoardCost + totals.totalCoatingCost) || 0, '', '', '', totals.totalQty || 0, totals.totalRevenue || 0]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = header.map((h, i) => ({ wch: Math.max(String(h).length, ...aoa.slice(1).map(r => String(r[i] ?? '').length)) + 2 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Cost Report');
  XLSX.writeFile(wb, `cost-report-${localDateISO()}.xlsx`);
  notify('Exported!');
}
