// ── Reports → Jobs → MIL Products (owner, 2026-10-12) ──────────────
// Its own purple tab after Jobs. One row per MIL product: Code and MIL Qty
// (both editable - they are the MIL group's own fields), Ready Qty = what is
// ready on the shelf AS ON the date, Shipped Qty = everything shipped up to
// that date. For a past date only the Ready to Delivery (else Pasting)
// entries and deliveries dated up to that day count, and a job closed by
// then holds nothing. Today it matches the group tile's READY chip.
// Row -> that MIL product's jobs (Jobs, Created); Shipped -> its deliveries
// up to that date (Jobs, Delivered); a purple bar comes back here.
// A MIL product's old shipments (shipped before the app, owner 2026-11-17: more than one) - [qty, ...] in order;
// a product saved before the list existed has its one old_shipped figure.
function milOldShipmentList(ent) {
  if (!ent) return [];
  if (Array.isArray(ent.old_shipments)) return ent.old_shipments.map(x => +(x && x.qty) || 0).filter(q => q > 0);
  const one = parseFloat(String(ent.old_shipped ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  return one > 0 ? [one] : [];
}
// Only on a MIL product's own shipments (Jobs report, Delivered, one MIL product). { product, list, qty, groupId, canEdit } or null.
function jrMilOldShipment() {
  const st = jobsReportState;
  if (!st.milGroup || st.mode !== 'delivered') return null;
  const gj = (jobs || []).find(j => j && j.stock_group_name === st.milGroup && j.group_job_id);
  const ent = gj ? stockGroupById(gj.group_job_id) : null;
  if (!ent) return null;
  const list = milOldShipmentList(ent);
  return { product: ent.product || st.milGroup, list, qty: list.reduce((a, q) => a + q, 0), groupId: ent.id, canEdit: canEditMilGroup() };
}
// ix = which one to change (empty = remove it); no ix = add a new one.
async function jrEditMilOldShipment(ix) {
  const old = jrMilOldShipment();
  if (!old || !old.canEdit) return;
  const editing = Number.isInteger(ix) && ix >= 0 && ix < old.list.length;
  const v = await promptDialog({ title: editing ? `Old Shipment ${ix + 1}` : 'Add Old Shipment',
    message: editing ? `Cartons of ${old.product} in this old shipment.` : `Cartons of ${old.product} shipped before the app. It shows here before the app's shipments and counts in the MIL reports only.`,
    defaultValue: editing ? String(old.list[ix]) : '', placeholder: 'e.g. 25000', confirmText: 'Save' });
  if (v === null) return;
  const t = String(v).replace(/,/g, '').trim();
  if (t !== '' && !(Number.isFinite(Number(t)) && Number(t) > 0)) { notify('Old Shipment must be a number above 0'); return; }
  const list = old.list.slice();
  if (editing) { if (t === '') list.splice(ix, 1); else list[ix] = Number(t); }
  else { if (t === '') return; list.push(Number(t)); }
  try {
    const updated = await api('PATCH', `/api/stock-groups/${old.groupId}`, { old_shipments: list.map(q => ({ qty: q })) });
    const gi = (stockGroups || []).findIndex(g => g && g.id === old.groupId);
    if (gi >= 0 && updated) stockGroups[gi] = { ...stockGroups[gi], ...updated };
    notify(editing && t === '' ? 'Old Shipment removed' : 'Old Shipment saved');
  } catch (e) { notify('Error: ' + e.message); return; }
  renderJobsReport();
}
async function jrDeleteMilOldShipment(ix) {
  const old = jrMilOldShipment();
  if (!old || !old.canEdit || !(Number.isInteger(ix) && ix >= 0 && ix < old.list.length)) return;
  const yes = await confirmDialog({ title: 'Delete Old Shipment?', message: `Old shipment${old.list.length > 1 ? ' ' + (ix + 1) : ''} of ${old.product}: ${(+old.list[ix]).toLocaleString()} cartons. It comes off the MIL reports.`, danger: true, confirmText: 'Delete' });
  if (!yes) return;
  const list = old.list.slice(); list.splice(ix, 1);
  try {
    const updated = await api('PATCH', `/api/stock-groups/${old.groupId}`, { old_shipments: list.map(q => ({ qty: q })) });
    const gi = (stockGroups || []).findIndex(g => g && g.id === old.groupId);
    if (gi >= 0 && updated) stockGroups[gi] = { ...stockGroups[gi], ...updated };
    notify('Old Shipment deleted');
  } catch (e) { notify('Error: ' + e.message); return; }
  renderJobsReport();
}
const OLD_SHIP_DEL_BTN = (k) => `<button type="button" class="btn btn-sm bf-delete" style="padding:1px 8px;font-size:11px;font-weight:700;margin-left:8px;" onclick="event.stopPropagation(); jrDeleteMilOldShipment(${k})" title="Delete this old shipment">Delete</button>`;
// PM Checked report (owner, 2026-11-18): every job the PM checked (PM Check tick, by hand or from the station),
// newest check first; the row turns green once the job is delivered after the check (partly or fully).
const pmcState = { q: '', show: 'all', sel: new Set(), period: 'all', dfrom: '', dto: '' };   // sel: the jobs ticked for a Delivery Form (2026-12-07)
function pmcSet(k, v) { pmcState[k] = v; renderPmCheckedReport(); }
// Date filter (owner, 2026-12-14): a row's date - its delivery, or the PM's check for a job waiting to go out.
function pmcSetPeriod(v) {
  pmcState.period = v;
  if (v !== 'custom') { const r = v === 'all' ? { from: '', to: '' } : periodToDateRange(v); pmcState.dfrom = r.from; pmcState.dto = r.to; }
  renderPmCheckedReport();
}
function pmcInPeriod(ms) {
  const { dfrom, dto } = pmcState;
  if (!dfrom && !dto) return true;
  if (!ms) return false;
  return (!dfrom || ms >= new Date(dfrom + 'T00:00:00').getTime()) && (!dto || ms <= new Date(dto + 'T23:59:59').getTime());
}
// Every job the PM checked, and every job delivered (owner, 2026-11-19: delivered jobs belong here too, in green).
// Green = delivered: a checked job once a delivery came after its check; any other job once it shipped anything.
// Its date = the latest of its check and its last delivery - the list runs newest first.
function pmcRows() {
  const num = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  return (jobs || []).filter(j => j && !j.deleted_at && ((j.pm_check && j.pm_check.at) || (Array.isArray(j.deliveries) && j.deliveries.length) || isDone(j))).map(j => {
    const c = (j.pm_check && j.pm_check.at) ? j.pm_check : null;
    const list = Array.isArray(j.deliveries) ? j.deliveries : [];
    const del = totalDeliveredCartons(j) || 0;
    const delivered = c ? (isDone(j) || list.length > (+c.n || 0) || del > (+c.del || 0)) : true;
    const lastDelMs = list.reduce((m, d) => { const t = deliveryEntryMs(d); return isFinite(t) && t > m ? t : m; }, 0)
      || (isDone(j) ? (Date.parse((j.stages && j.stages[7] && j.stages[7].at) || '') || 0) : 0);
    const checkMs = c ? (Date.parse(c.at) || 0) : 0;
    const mf = j.stock_group_name ? milTileShipmentFacts(j) : null;
    let wastage = 0; try { wastage = +jobShipmentFigures(j).jobWastageAll || 0; } catch (e) { wastage = 0; }
    // Unrecorded wastage (owner, 2026-12-14): the job tile's missing-quantity check, kept out of Wastage - as in the
    // Jobs Report. Extra is not shown.
    let missing = 0; try { const mq = jobMissingQty(j); missing = mq && mq.state === 'miss' ? Math.round(mq.missing) : 0; } catch (e) { missing = 0; }
    if (wastage) wastage -= missing;
    return { j, c, delivered, checkMs, lastDelMs, ms: Math.max(checkMs, lastDelMs), po: mf ? mf.qtyLine : (j.qty || ''), poNum: mf ? 0 : num(j.qty), uc: num(j.cartonqty), del, wastage, missing };
  });
}
// One row per delivery (owner, 2026-12-07: "a job delivered partly and then delivering again should not be one row -
// as the Jobs Report does, so we know its partial records too"): each delivery its own row - a partial one marked
// (yellow), the last of a delivered job green - and a job the PM checked that is waiting to go out its own row (its
// next delivery, partial when something went before). The DC tick is on that row.
function pmcLines() {
  const num = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  const out = [];
  for (const r of pmcRows()) {
    const j = r.j, done = isDone(j);
    const list = (Array.isArray(j.deliveries) ? j.deliveries : []).map(d => ({ d, ms: deliveryEntryMs(d) })).sort((a, b) => (isFinite(a.ms) ? a.ms : 0) - (isFinite(b.ms) ? b.ms : 0));
    const n = list.length;
    list.forEach((s, i) => {
      // A MIL delivery: by its PO (milShortPo), whatever its job card still holds.
      const final = isMilJobRow(j) ? !milShortPo(j, (s.d && s.d.po_no) || j.ref) : done && i === n - 1;
      out.push({ r, j, kind: 'ship', ms: isFinite(s.ms) ? s.ms : 0, del: num(s.d && s.d.cartons), no: i + 1, count: n, partial: !final, final, wastage: i === n - 1 ? r.wastage : 0, missing: i === n - 1 ? r.missing : 0 });
    });
    if (!n && done) out.push({ r, j, kind: 'ship', ms: r.lastDelMs, del: r.del || num(j.delqty), no: 1, count: 1, partial: false, final: true, wastage: r.wastage, missing: r.missing });   // an old job with no delivery list: its Delivered Qty
    // A job not shipped yet carries its unrecorded qty on its waiting row.
    if (pmcCanOrder(r)) out.push({ r, j, kind: 'open', ms: r.checkMs, del: 0, no: n + 1, count: n, partial: isMilJobRow(j) ? isPartialCartons(j) : n > 0, soFar: r.del, wastage: (n || done) ? 0 : r.wastage, missing: (n || done) ? 0 : r.missing });
  }
  return out;
}
function pmcFilteredLines() {
  const q = pmcState.q.trim().toLowerCase();
  return pmcLines().filter(l => (pmcState.show === 'all' || (pmcState.show === 'open') === (l.kind === 'open'))
    && pmcInPeriod(l.ms)
    && (!q || [l.j.id, 'e-' + l.j.id, l.j.name, l.j.client].some(v => String(v || '').toLowerCase().includes(q))))
    .sort((x, y) => (y.ms - x.ms) || (y.j.id - x.j.id) || (y.no - x.no));   // newest first
}
// Kept for the DC parts that work per job.
function pmcFiltered() { const seen = new Set(); return pmcFilteredLines().map(l => l.r).filter(r => !seen.has(r.j.id) && seen.add(r.j.id)); }
// What a row is: "PARTIAL · 1st delivery", "2nd delivery · final", "NEXT: 2nd delivery (partial) · 5,000 delivered".
function pmcLineTag(l, print) {
  const fmt = n => (+n || 0).toLocaleString();
  const pill = (bg, fg, txt) => print ? `<div style="font-size:7.5pt;font-weight:bold;">${txt}</div>` : `<div style="margin-top:3px;"><span style="display:inline-block;font-size:10.5px;font-weight:800;padding:1px 8px;border-radius:999px;background:${bg};color:${fg};">${txt}</span></div>`;
  if (l.kind === 'open') return l.partial ? pill('#fee2e2', '#b91c1c', `NEXT: ${ordinalOf(l.no)} delivery (partial) &middot; ${fmt(l.soFar)} delivered so far`) : '';
  if (l.partial) return pill('#fef3c7', '#92400e', `PARTIAL &middot; ${ordinalOf(l.no)} delivery`);
  return l.count > 1 ? pill('#dcfce7', '#166534', `${ordinalOf(l.no)} delivery${isMilJobRow(l.j) ? '' : ' &middot; final'}`) : '';
}
function pmcLineDateHtml(l, print) {
  const sz = print ? '7pt' : '10.5px';
  if (l.kind === 'open') return l.r.c ? `<div style="font-size:${sz};color:${print ? '#000' : '#e10600'};">&#10004; ${esc(fmtDMY(l.r.c.at))}</div>` : '';
  return l.ms ? `<div style="font-size:${sz};color:${print ? '#000' : '#166534'};">Delivered ${esc(fmtDMY(new Date(l.ms)))}</div>` : '';
}
function pmcLineBg(l) {
  return l.kind === 'open' && pmcState.sel.has(l.j.id) ? 'background:#eff6ff;' : '';   // ticked for the note
}
// Totals: a job's PO / Printed UC once, every delivery's qty, each job's wastage once.
function pmcLineTotals(lines) {
  const seen = new Set();
  return lines.reduce((x, l) => {
    const first = !seen.has(l.j.id); seen.add(l.j.id);
    return { po: x.po + (first ? l.r.poNum : 0), uc: x.uc + (first ? l.r.uc : 0), del: x.del + (l.del || 0), w: x.w + (l.wastage || 0), m: x.m + (l.missing || 0), ms: x.ms + ((l.missing && parseFloat(l.j.ups) > 0) ? l.missing / parseFloat(l.j.ups) : 0), jobs: x.jobs + (first ? 1 : 0) };
  }, { po: 0, uc: 0, del: 0, w: 0, m: 0, ms: 0, jobs: 0 });
}
function renderPmCheckedReport() {
  // The PM Register lives in the PO Register tab now (owner, 2026-12-22): the Transfer/Dispatch Note redraws it.
  if (typeof mode !== 'undefined' && mode === 'po-register' && typeof poRender === 'function') poRender();
  const pane = document.getElementById('rt-pm-checked');
  if (!pane) return;
  const all = pmcRows();
  const allLines = pmcLines();
  const lines = pmcFilteredLines();
  // Ticks for the DC: only jobs the PM checked that are not delivered (a ticked one that got delivered, or unchecked,
  // drops out).
  for (const id of [...pmcState.sel]) if (!all.some(r => r.j.id === id && pmcCanOrder(r))) pmcState.sel.delete(id);
  const openLines = lines.filter(l => l.kind === 'open');
  const tickCol = pmcOrderCanEdit() && all.some(pmcCanOrder);
  const fmt = n => n ? (+n).toLocaleString() : '';
  const nChk = all.filter(r => r.c).length;
  const nShip = allLines.filter(l => l.kind === 'ship').length, nPart = allLines.filter(l => l.kind === 'ship' && l.partial).length, nOpen = allLines.filter(l => l.kind === 'open').length;
  const btn = (k, l) => `<button type="button" class="${pmcState.show === k ? 'is-on' : ''}" onclick="pmcSet('show', '${k}')">${l}</button>`;
  const tot = pmcLineTotals(lines);
  const td = 'padding:8px 10px;border-bottom:1px solid var(--border);';
  const tdR = td + 'text-align:right;white-space:nowrap;';
  const th = 'padding:8px 10px;text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;background:var(--bg2);white-space:nowrap;';
  pane.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:10px;">
      <div><div class="dash-flbl">Show</div><div class="lc-sortby">${btn('all', 'All')}${btn('open', 'Not delivered')}${btn('delivered', 'Delivered')}</div></div>
      <div><div class="dash-flbl">Period</div><select class="filter" onchange="pmcSetPeriod(this.value)">${reportPeriodOptions(pmcState.period)}</select></div>
      ${pmcState.period === 'custom' ? `<div><div class="dash-flbl">From</div><input class="filter" type="date" value="${esc(pmcState.dfrom)}" onchange="pmcSet('dfrom', this.value)"></div><div><div class="dash-flbl">To</div><input class="filter" type="date" value="${esc(pmcState.dto)}" onchange="pmcSet('dto', this.value)"></div>` : ''}
      <div style="flex:1;min-width:220px;max-width:380px;"><div class="dash-flbl">Search</div><input class="filter" type="search" style="width:100%;" placeholder="Job no., name, company..." value="${esc(pmcState.q)}" oninput="pmcState.q = this.value; clearTimeout(window._pmcT); window._pmcT = setTimeout(renderPmCheckedReport, 250);"></div>
      <div style="margin-left:auto;display:flex;align-items:center;gap:12px;">
        ${pmcOrderCanEdit() ? `<button class="btn btn-sm bf-next" id="pmc-df-btn" onclick="openDeliveryForm()" ${pmcSelected().length ? '' : 'disabled'} title="One form for the Delivery Incharge with the jobs ticked - deliver by date and time, vehicle and driver" style="font-weight:700;">Transfer/Dispatch Note (${pmcSelected().length})</button>` : ''}
        <button class="btn btn-sm" onclick="printPmRegister()" title="Print - oldest first">Print</button>
      </div>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:6px;">${all.length} job${all.length === 1 ? '' : 's'} &middot; ${nChk} checked by the PM &middot; <b style="color:#166534;">${nShip} deliver${nShip === 1 ? 'y' : 'ies'}</b>${nPart ? ` (<b style="color:#92400e;">${nPart} partial</b>)` : ''} &middot; <b style="color:#e10600;">${nOpen} waiting to be delivered</b></div>
    ${lines.length ? `<div class="report-scroll-wrap"><table class="ss-table pmc-table" style="width:100%;border-collapse:collapse;font-size:13.5px;">
      <thead><tr>${tickCol ? `<th style="${th}width:30px;" onclick="event.stopPropagation()"><input type="checkbox" title="Tick every checked job not delivered yet (shown here)" ${openLines.length && openLines.every(l => pmcState.sel.has(l.j.id)) ? 'checked' : ''} onchange="pmcTickAll(this.checked)" style="width:17px;height:17px;cursor:pointer;"></th>` : ''}<th style="${th}">Job No.</th><th style="${th}">Job Name</th><th class="pmc-co" style="${th}">Company</th><th style="${th}text-align:right;">PO Qty</th><th style="${th}text-align:right;">Printed UC Qty</th><th style="${th}text-align:right;">Delivered UC Qty</th><th style="${th}text-align:right;">Wastage</th><th style="${th}text-align:right;" title="Missing UPs (cartons): expected from issued sheets, recorded wastage and ups, less Ready / delivered - not in Wastage. The sheets it comes to are under it.">Unrecorded <span style="font-weight:600;font-size:10px;">(UPs)</span></th></tr></thead>
      <tbody>${lines.map(l => { const r = l.r; return `<tr style="${pmcLineBg(l)}cursor:pointer;" onclick="openEdit(${r.j.id})" title="${r.c ? 'Checked ' + esc(fmtDMYT12(r.c.at)) + (r.c.by ? ' by ' + esc(r.c.by) : '') + (r.c.via === 'station' ? ' (Ready qty saved at the station)' : '') + ' - ' : ''}click to open the job card">
        ${tickCol ? `<td style="${td}" onclick="event.stopPropagation()">${l.kind === 'open' ? `<input type="checkbox" ${pmcState.sel.has(r.j.id) ? 'checked' : ''} onchange="pmcTick(${r.j.id}, this.checked)" title="In the Transfer/Dispatch Note" style="width:17px;height:17px;cursor:pointer;">` : ''}</td>` : ''}
        <td style="${td}white-space:nowrap;"><b style="color:${l.kind === 'open' ? '#e10600' : (l.partial ? '#92400e' : '#166534')};">${l.kind === 'open' ? '&#10004; ' : ''}E-${r.j.id}</b>${pmcLineDateHtml(l)}</td>
        <td class="pmc-name" style="${td}font-weight:600;">${esc(r.j.name || '')}${pmcLineTag(l)}${l.kind === 'open' ? pmcOrderCellHtml(r) : ''}</td>
        <td class="pmc-co" style="${td}">${esc(r.j.client || '')}</td>
        <td style="${tdR}">${r.poNum ? fmt(r.poNum) : esc(String(r.po || ''))}</td>
        <td style="${tdR}">${fmt(r.uc)}</td>
        <td style="${tdR}font-weight:${l.del ? 700 : 400};">${fmt(l.del)}</td>
        <td style="${tdR}">${fmt(l.wastage)}</td>
        <td style="${tdR}">${l.missing ? `<span class="jr-missing" style="cursor:pointer;" onclick="event.stopPropagation(); openMissingQty(${l.j.id})" title="${fmt(l.missing)} UPs (cartons) missing: expected from issued sheets, recorded wastage and ups, less Ready / delivered. Click for the working.">${fmt(l.missing)}${mqSheetsTxt((parseFloat(l.j.ups) || 0) > 0 ? l.missing / parseFloat(l.j.ups) : 0)}</span>` : ''}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr style="font-weight:700;background:var(--bg2);"><td style="${td}" colspan="${tickCol ? 3 : 2}">${lines.length} row${lines.length === 1 ? '' : 's'} &middot; ${tot.jobs} job${tot.jobs === 1 ? '' : 's'}</td><td class="pmc-co" style="${td}"></td><td style="${tdR}">${fmt(tot.po)}</td><td style="${tdR}">${fmt(tot.uc)}</td><td style="${tdR}">${fmt(tot.del)}</td><td style="${tdR}">${fmt(tot.w)}</td><td style="${tdR}">${tot.m ? `<span class="jr-missing">${fmt(tot.m)}${mqSheetsTxt(tot.ms)}</span>` : ''}</td></tr></tfoot>
    </table></div>` : `<div class="empty" style="padding:28px;text-align:center;">${all.length ? 'No jobs match these filters.' : 'No job has been checked by the PM or delivered yet.'}</div>`}`;
}
// ── Delivery Form (owner, 2026-12-07: "not per job - the whole list of the undelivered jobs ... with a check mark to
// pick which jobs go in it"). The PM ticks jobs he checked that are not delivered yet; one form (a Transfer Note, TN#01, TN#02 ... - first called DC) lists them with
// their sticker details (Despatch To, P.O. #, Description, Item Code) and quantities, and the order to the Delivery
// Incharge: deliver by this date and time, with this vehicle and driver. Kept as made; each job shows its form. ──
function pmcCanOrder(r) { return !!(r && r.c && !r.delivered); }
function pmcOrderCanEdit() { return isSuperAdmin() || hasPerm('job_btn_pm_check', 'yes'); }
// The Transfer Note number (owner, 2026-12-07: "name it transfer note and TN#01" - first DC#01): its own running number, two digits.
function dcNo(id) { return 'TN#' + String(parseInt(id, 10) || 0).padStart(2, '0'); }   // Transfer Note TN#01 (owner, 2026-12-07 - was DC)
// The form's name (owner, 2026-12-08: "the name of the document will be transfer/dispatch note") - numbers stay TN#.
const DC_NAME = 'Transfer/Dispatch Note';
// Dispatch / Store on a job of the form: one or the other (ticking one clears the other in that row).
function dcToTick(el) {
  if (!el.checked) return;
  const tr = el.closest('tr');
  if (tr) tr.querySelectorAll('.do-to').forEach(x => { if (x !== el) x.checked = false; });
}
function dcToTickAll(to, on) {
  document.querySelectorAll(`.do-to[data-to="${to}"]`).forEach(x => { x.checked = on; if (on) dcToTick(x); });
  // The other column's header tick is cleared when this one ticks every job.
  if (on) document.querySelectorAll('th input[onchange^="dcToTickAll"]').forEach(x => { if (!x.getAttribute('onchange').includes(`'${to}'`)) x.checked = false; });
}
// What the job card / print shows for it: 'dispatch' -> 'Dispatch', 'store' -> 'Store', else ''.
function dcToLabel(to) { return to === 'dispatch' ? 'Dispatch' : to === 'store' ? 'Store' : ''; }
function pmcOrderWhen(o) { return o && o.by_date ? `${fmtDMY(o.by_date)}${o.by_time ? ' ' + hm12(o.by_time) : ''}` : ''; }
function pmcSelected() { return [...pmcState.sel]; }
function pmcTick(id, on) { if (on) pmcState.sel.add(id); else pmcState.sel.delete(id); renderPmCheckedReport(); }
// The header tick: every checked, not delivered job shown (the filter and search applied).
function pmcTickAll(on) { for (const r of pmcFiltered().filter(pmcCanOrder)) { if (on) pmcState.sel.add(r.j.id); else pmcState.sel.delete(r.j.id); } renderPmCheckedReport(); }
// Under the job name: the Delivery Form it is on (click to print that form again).
function pmcOrderCellHtml(r) {
  if (!pmcCanOrder(r)) return '';
  const o = r.j.delivery_order;
  if (!(o && o.by_date)) return '';
  return `<div style="font-size:11.5px;font-weight:600;color:#1e40af;margin-top:2px;">${o.form_id ? `<a href="#" onclick="event.preventDefault(); event.stopPropagation(); reprintDeliveryForm(${o.form_id})" title="Print this ${DC_NAME} again" style="color:#1e40af;font-weight:800;">${dcNo(o.form_id)}</a> &middot; ` : ''}${dcToLabel(o.to) ? `<b>${dcToLabel(o.to)}</b> &middot; ` : ''}By ${esc(pmcOrderWhen(o))}${o.vehicle ? ' &middot; ' + esc(o.vehicle) : ''}${o.driver ? ' &middot; ' + esc(o.driver) : ''}</div>`;
}
// The job's details as its carton sticker has them, and its quantities.
// What the PM saved in the job card's delivery details (owner, 2026-12-07: "it should pick the data I saved for
// delivery in the job card") - Delivered UC Qty, Carton Shipper, Loose Carton Shipper, PO No. - comes first.
function deliveryOrderFacts(j) {
  const num = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  const printed = num(j.cartonqty), delivered = totalDeliveredCartons(j) || 0;
  const mf = j.stock_group_name ? milTileShipmentFacts(j) : null;
  const dd = (j.delivery_draft && typeof j.delivery_draft === 'object') ? j.delivery_draft : {};
  const savedQty = String(dd.cartons == null ? '' : dd.cartons).trim();
  const shippers = [dd.cartons_packets, dd.loose_packets].map(s => String(s || '').trim()).filter(Boolean).join(' + ');
  // "PARTIAL" on the note is about the order: a MIL job's is the PO it goes on, not its job card (owner, 2026-12-27).
  const mil = isMilJobRow(j) && !isShadeOnly(j), open = mil ? milOpenPo(j, String(dd.po_no || '').trim() || j.ref) : null;
  const order = open ? { delivered: open.got, printed: open.want, shipNo: open.n + 1 } : mil ? { delivered: 0, printed: 0, shipNo: 1 } : {};
  return { despatch: j.client || '', po: String(dd.po_no || '').trim() || j.ref || '', desc: j.name || '', code: j.jobcode || '', poQty: mf ? mf.qtyLine : (j.qty || ''), printed, delivered,
    left: Math.max(0, printed - delivered), qty: savedQty || (printed - delivered > 0 ? String(printed - delivered) : ''), shippers, cases: deliveryCasesText(shippers),
    shipNo: (Array.isArray(j.deliveries) ? j.deliveries.length : 0) + 1, ...order };   // this delivery's number (1st, 2nd ...)
}
// Partial on a DC (owner, 2026-12-07: "it should be mentioned in the delivery form so the incharge knows it's going
// partial"): a job delivered before (its 2nd, 3rd ... delivery), or this qty short of what is left.
// { prev, shipNo, qty, left } -> '' or "PARTIAL · 2nd delivery · 5,000 delivered before · 20,000 to follow".
function dcPartialText(prev, shipNo, qty, printed) {
  const n = v => parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')) || 0;
  const before = n(prev), q = n(qty), left = Math.max(0, n(printed) - before), after = q > 0 && left > q ? left - q : 0;
  if (!(before > 0) && !after) return '';
  return `PARTIAL · ${ordinalOf(shipNo || 1)} delivery${before > 0 ? ` · ${before.toLocaleString()} delivered before` : ''}${after ? ` · ${after.toLocaleString()} to follow` : (before > 0 ? ' · the last part' : '')}`;
}
// Cases from the shippers: "1200x85 + 750x1" -> "86 (1200x85 + 750x1)" - the cartons after each x added up.
function deliveryCasesText(shippers) {
  const s = String(shippers || '').trim();
  if (!s) return '';
  let n = 0;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+)/gi)) n += parseInt(m[2], 10) || 0;
  return n ? `${n} (${s})` : s;
}
// DC from the Jobs tab (owner, 2026-12-07: "a shortcut of DC in the jobs tab for the PM"): the jobs he checked that are
// not delivered yet, ticked here; then the same DC window as the PM Register.
function openDcPicker() {
  if (!pmcOrderCanEdit()) return;
  const open = pmcRows().filter(pmcCanOrder).sort((a, b) => (b.checkMs - a.checkMs) || (b.j.id - a.j.id));
  if (!open.length) { notify('No job in Billing is waiting for delivery'); return; }
  const th = 'padding:6px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;background:var(--bg2);white-space:nowrap;';
  const td = 'padding:6px 8px;border-bottom:1px solid var(--border);vertical-align:top;font-size:13px;';
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:860px !important;">
    <h2 style="margin:0 0 4px;">Transfer/Dispatch Note &middot; pick the jobs</h2>
    <div class="report-scroll-wrap" style="min-height:0;"><table style="width:100%;border-collapse:collapse;">
      <thead><tr><th style="${th}width:30px;"><input type="checkbox" onchange="document.querySelectorAll('.dcp-tick').forEach(x => { x.checked = this.checked; }); dcPickCount()" style="width:17px;height:17px;cursor:pointer;"></th><th style="${th}">Job No.</th><th style="${th}">Job Name</th><th style="${th}">Company</th><th style="${th}">On a DC</th></tr></thead>
      <tbody>${open.map(r => { const o = r.j.delivery_order; return `<tr style="cursor:pointer;" onclick="if (event.target.tagName !== 'INPUT') { const c = this.querySelector('.dcp-tick'); c.checked = !c.checked; dcPickCount(); }">
        <td style="${td}"><input type="checkbox" class="dcp-tick" value="${r.j.id}" ${pmcState.sel.has(r.j.id) ? 'checked' : ''} onchange="dcPickCount()" style="width:17px;height:17px;cursor:pointer;"></td>
        <td style="${td}white-space:nowrap;font-weight:800;color:#e10600;">&#10004; E-${r.j.id}</td><td style="${td}font-weight:600;">${esc(r.j.name || '')}${r.del > 0 ? `<div style="font-size:11px;font-weight:800;color:#b91c1c;">PARTIAL &middot; ${ordinalOf((Array.isArray(r.j.deliveries) ? r.j.deliveries.length : 0) + 1)} delivery &middot; ${(+r.del).toLocaleString()} delivered before</div>` : ''}</td><td style="${td}">${esc(r.j.client || '')}</td>
        <td style="${td}font-size:12px;">${o && o.form_id ? esc(dcNo(o.form_id)) + (o.by_date ? ' &middot; by ' + esc(pmcOrderWhen(o)) : '') : ''}</td></tr>`; }).join('')}</tbody>
    </table></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" id="dcp-go" onclick="dcPickGo()">Next: Transfer/Dispatch Note</button>
    </div></div>`);
  dcPickCount();
}
function dcPickCount() {
  const n = document.querySelectorAll('.dcp-tick:checked').length, b = document.getElementById('dcp-go');
  if (b) { b.disabled = !n; b.innerHTML = `Next &rarr; Transfer/Dispatch Note (${n})`; }
}
function dcPickGo() {
  const ids = [...document.querySelectorAll('.dcp-tick:checked')].map(x => +x.value);
  if (!ids.length) { notify('Tick the jobs that go in the Transfer/Dispatch Note'); return; }
  pmcState.sel = new Set(ids);
  openDeliveryForm();
}
// The jobs ticked: one form. Deliver by date / time, vehicle and driver once; each job its quantity and cases.
function openDeliveryForm() {
  if (!pmcOrderCanEdit()) return;
  const list = pmcSelected().map(id => (jobs || []).find(x => x && x.id === id)).filter(Boolean);
  if (!list.length) { notify('Tick the jobs that go in the Transfer/Dispatch Note'); return; }
  // Vehicles and drivers used before - picked again quickly.
  const used = k => [...new Set((jobs || []).map(x => x && x.delivery_order && x.delivery_order[k]).filter(Boolean))].sort();
  const dl = (id2, vals) => `<datalist id="${id2}">${vals.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  const inp = (id2, label, val, extra) => `<div class="form-group" style="flex:1 1 160px;min-width:0;margin:0;"><label class="form-label">${label}</label><input id="${id2}" value="${esc(val || '')}" ${extra || ''} style="width:100%;box-sizing:border-box;"></div>`;
  const th = 'padding:6px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;background:var(--bg2);white-space:nowrap;';
  const td = 'padding:5px 8px;border-bottom:1px solid var(--border);vertical-align:top;font-size:12.5px;';
  const cellIn = (cls, id, val, ph, w) => `<input class="${cls}" data-id="${id}" value="${esc(val || '')}" placeholder="${ph}" style="width:${w || 90}px;padding:4px 6px;border:1px solid var(--border);border-radius:5px;text-align:right;">`;
  // Dispatch / Store (owner, 2026-12-08): the PM ticks where each job goes - dispatched to the customer, or to the store.
  const toBox = (to, id, on) => `<input type="checkbox" class="do-to" data-to="${to}" data-id="${id}" ${on ? 'checked' : ''} onchange="dcToTick(this)" title="${to === 'dispatch' ? 'Dispatched to the customer' : 'Goes to the store'}" style="width:17px;height:17px;cursor:pointer;">`;
  const toHead = (to, label) => `<th style="${th}text-align:center;"><label style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" onchange="dcToTickAll('${to}', this.checked)" title="Tick every job" style="width:14px;height:14px;cursor:pointer;">${label}</label></th>`;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:1060px !important;">
    <h2 style="margin:0 0 4px;">${DC_NAME} &middot; ${list.length} job${list.length === 1 ? '' : 's'}</h2>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
      ${inp('do-date', 'Deliver by - date *', '', 'type="date"')}
      ${inp('do-time', 'Time', '', 'type="time"')}
      ${inp('do-vehicle', 'Vehicle (car)', '', 'list="do-vehicles" autocomplete="off" placeholder="e.g. LES-1234 / Suzuki"')}${dl('do-vehicles', used('vehicle'))}
      ${inp('do-driver', 'Driver', '', 'list="do-drivers" autocomplete="off" placeholder="driver name"')}${dl('do-drivers', used('driver'))}
    </div>
    <div class="report-scroll-wrap" style="min-height:0;margin-bottom:10px;"><table style="width:100%;border-collapse:collapse;">
      <thead><tr><th style="${th}">Job No.</th><th style="${th}">Despatch To</th><th style="${th}">P.O. #</th><th style="${th}">Description</th><th style="${th}text-align:right;">Qty to deliver</th><th style="${th}text-align:right;">Cases</th>${toHead('dispatch', 'Dispatch')}${toHead('store', 'Store')}<th style="${th}"></th></tr></thead>
      <tbody>${list.map(j => { const f = deliveryOrderFacts(j); return `<tr data-do-row="${j.id}">
        <td style="${td}white-space:nowrap;font-weight:800;">E-${j.id}</td><td style="${td}">${esc(f.despatch)}</td><td style="${td}">${esc(f.po)}</td><td style="${td}font-weight:600;">${esc(f.desc)}<div class="do-partial" data-prev="${f.delivered}" data-ship="${f.shipNo}" data-printed="${f.printed}" style="font-size:11px;font-weight:800;color:#b91c1c;">${esc(dcPartialText(f.delivered, f.shipNo, f.qty, f.printed))}</div></td>
        <td style="${td}text-align:right;" title="The Delivered UC Qty the PM saved on the job card">${cellIn('do-qty', j.id, f.qty, 'qty', 96).replace('<input ', `<input oninput="const p = this.closest('tr').querySelector('.do-partial'); p.textContent = dcPartialText(p.dataset.prev, +p.dataset.ship, this.value, p.dataset.printed);" `)}</td><td style="${td}text-align:right;" title="From the Carton Shipper and Loose Carton Shipper saved on the job card">${cellIn('do-cases', j.id, f.cases, 'cases', 170)}</td>
        <td style="${td}text-align:center;vertical-align:middle;">${toBox('dispatch', j.id, false)}</td><td style="${td}text-align:center;vertical-align:middle;">${toBox('store', j.id, false)}</td>
        <td style="${td}"><button type="button" class="btn btn-sm" title="Leave this job out" onclick="pmcState.sel.delete(${j.id}); this.closest('tr').remove(); renderPmCheckedReport();" style="padding:1px 7px;">&#10005;</button></td></tr>`; }).join('')}</tbody>
    </table></div>
    <div class="form-group" style="margin:0;"><label class="form-label">Notes</label><textarea id="do-notes" rows="2" maxlength="1000" style="width:100%;box-sizing:border-box;"></textarea></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="saveDeliveryForm()">Save &amp; Print</button>
    </div></div>`);
}
async function saveDeliveryForm() {
  const g = k => String((document.getElementById(k) || {}).value || '').trim();
  const items = [...document.querySelectorAll('[data-do-row]')].map(tr => ({ id: +tr.dataset.doRow, qty: String((tr.querySelector('.do-qty') || {}).value || '').trim(), cases: String((tr.querySelector('.do-cases') || {}).value || '').trim(),
    to: ((tr.querySelector('.do-to:checked') || {}).dataset || {}).to || '' }));
  if (!items.length) { notify('No job left in the form'); return; }
  const body = { by_date: g('do-date'), by_time: g('do-time'), vehicle: g('do-vehicle'), driver: g('do-driver'), notes: g('do-notes'), items };
  if (!body.by_date) { await alertDialog({ title: 'Pick the date', message: 'The date the Delivery Incharge must deliver them by.', kind: 'warn' }); return; }
  showSaving(true);
  try {
    const form = await api('POST', '/api/delivery-forms', body);
    // Each job shows the form it is on.
    for (const it of form.items || []) {
      const idx = (jobs || []).findIndex(x => x && x.id === it.id);
      if (idx >= 0) jobs[idx] = { ...jobs[idx], delivery_order: { form_id: form.id, by_date: form.by_date, by_time: form.by_time, vehicle: form.vehicle, driver: form.driver, qty: it.qty, cases: it.cases, to: it.to || '', at: form.at, by: form.by } };
    }
    pmcState.sel.clear();
    closeModal();
    renderPmCheckedReport();
    notify(`${dcNo(form.id)} saved - ${(form.items || []).length} job${(form.items || []).length === 1 ? '' : 's'}`);
    printDeliveryForm(form);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function reprintDeliveryForm(id) {
  try { printDeliveryForm(await api('GET', `/api/delivery-forms/${id}`)); } catch (e) { notify('Error: ' + e.message); }
}
// The form: the order on top (deliver by, vehicle, driver), then every job with its sticker details and quantities, a
// Delivered tick for the Delivery Incharge, and the signatures.
// A typed quantity with thousands commas when it is a plain number ("102000" -> "102,000"); anything else as typed.
function fmtQtyText(v) { const s = String(v == null ? '' : v).trim(); return /^\d+(\.\d+)?$/.test(s) ? (+s).toLocaleString() : s; }
function printDeliveryForm(form) {
  if (!form || !Array.isArray(form.items)) return;
  const td = 'border:1px solid #000;padding:5px 6px;vertical-align:top;';
  const tdR = td + 'text-align:right;white-space:nowrap;';
  const th = td + 'background:#f3eee4;text-align:left;font-size:8.5pt;';
  const k = td + 'width:16%;font-weight:700;background:#f3eee4;';
  const fmt = n => n ? (+n).toLocaleString() : '';
  // The page's own width (long notes / descriptions wrap - not the whole note shrunk to fit one long line).
  const html = `<div style="font-family:Arial,sans-serif;color:#000;width:100%;">
    <div style="margin-bottom:8px;">${reportPrintHeading({ title: DC_NAME.toUpperCase(), scope: `${form.items.length} job${form.items.length === 1 ? '' : 's'} · for the Delivery Incharge`, tag: dcNo(form.id), tagColor: '#1e40af', dateText: `Printed: ${fmtDMYT12(new Date())}` })}</div>
    <table style="width:100%;font-size:10.5pt;border-collapse:collapse;margin-bottom:10px;">
      <tr><td style="${k}">Deliver by</td><td style="${td}font-size:13pt;font-weight:800;">${esc(pmcOrderWhen(form)) || '&mdash;'}</td>
          <td style="${k}">Vehicle (car)</td><td style="${td}font-size:13pt;font-weight:800;">${esc(form.vehicle || '') || '&mdash;'}</td>
          <td style="${k}">Driver</td><td style="${td}font-size:13pt;font-weight:800;">${esc(form.driver || '') || '&mdash;'}</td></tr>
      ${form.notes ? `<tr><td style="${k}">Notes</td><td style="${td}white-space:pre-wrap;" colspan="5">${esc(form.notes)}</td></tr>` : ''}
    </table>
    <table style="width:100%;font-size:9.5pt;border-collapse:collapse;">
      <thead><tr><th style="${th}">#</th><th style="${th}">Job No.</th><th style="${th}">Despatch To</th><th style="${th}">P.O. #</th><th style="${th}">Description</th><th style="${th}">Item Code</th><th style="${th}">Qty to deliver</th><th style="${th}">Cases</th><th style="${th}text-align:center;">Dispatch</th><th style="${th}text-align:center;">Store</th><th style="${th}">Delivered &#10003;</th><th style="${th}">Bill</th></tr></thead>
      <tbody>${form.items.map((it, i) => `<tr>
        <td style="${td}text-align:center;">${i + 1}</td><td style="${td}white-space:nowrap;font-weight:800;">E-${it.id}</td><td style="${td}font-weight:700;">${esc(it.client || '')}</td><td style="${td}font-weight:700;">${esc(it.ref || '')}</td>
        <td style="${td}">${esc(it.name || '')}${(t => t ? `<div style="font-size:8.5pt;font-weight:800;margin-top:2px;">&#9888; ${esc(t)}</div>` : '')(dcPartialText(it.delivered, it.ship_no, it.qty, it.printed))}</td><td style="${td}">${esc(it.code || '')}</td>
        <td style="${tdR}font-weight:800;font-size:10.5pt;">${esc(fmtQtyText(it.qty))}</td><td style="${td}">${esc(it.cases || '')}</td>
        <td style="${td}text-align:center;font-size:14pt;line-height:1;">${it.to === 'dispatch' ? '&#9745;' : '&#9744;'}</td><td style="${td}text-align:center;font-size:14pt;line-height:1;">${it.to === 'store' ? '&#9745;' : '&#9744;'}</td>
        <td style="${td}min-width:60px;"></td><td style="${td}min-width:70px;"></td></tr>`).join('')}</tbody>
    </table>
    <div style="font-size:9.5pt;margin-top:8px;">${dcNo(form.id)} made ${esc(fmtDMYT12(form.at))}${form.by ? ' by ' + esc(form.by) : ''}. Every job on it was checked by the PM. <b>Bill</b>: Finance writes it when the bill is made.</div>
    <div style="display:flex;justify-content:space-between;gap:24px;margin-top:50px;font-size:10.5pt;">
      <div style="flex:1;border-top:1px solid #000;padding-top:4px;">Production Manager - sign</div>
      <div style="flex:1;border-top:1px solid #000;padding-top:4px;">Finance - bill made, sign &amp; date</div>
      <div style="flex:1;border-top:1px solid #000;padding-top:4px;">Delivery Incharge - delivered, sign &amp; date</div>
    </div>
  </div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>${html}`;
  reportPrintPrepare(area, 'landscape');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); });
}
// Print: the same rows, oldest first (owner, 2026-11-19).
function printPmRegister() {
  // One row per delivery, as on screen (2026-12-07) - oldest first.
  const lines = pmcFilteredLines().reverse();
  if (!lines.length) { notify('Nothing to print - empty filter result.'); return; }
  const fmt = n => n ? (+n).toLocaleString() : '';
  const td = 'border:1px solid #000;padding:3px 5px;';
  const tdR = td + 'text-align:right;white-space:nowrap;';
  const tot = pmcLineTotals(lines);
  const show = { all: 'All', open: 'Not delivered', delivered: 'Delivered' }[pmcState.show] || 'All';
  const html = `<div style="${REPORT_PRINT_WRAP}">
    <div style="margin-bottom:6px;">${reportPrintHeading({ title: 'PM REGISTER', scope: `Show: ${show}${pmcState.dfrom || pmcState.dto ? ' · ' + (pmcState.dfrom ? fmtDMY(pmcState.dfrom) : '…') + ' to ' + (pmcState.dto ? fmtDMY(pmcState.dto) : '…') : ''}${pmcState.q.trim() ? ' · Search: ' + pmcState.q.trim() : ''} · one row per delivery · oldest first`, dateText: `Printed: ${fmtDMYT12(new Date())}` })}</div>
    <table style="width:100%;font-size:8.5pt;border-collapse:collapse;">
      <tr style="background:#f3eee4;"><th style="${td}">Job No.</th><th style="${td}">Job Name</th><th style="${td}">Company</th><th style="${td}">PO Qty</th><th style="${td}">Printed UC Qty</th><th style="${td}">Delivered UC Qty</th><th style="${td}">Wastage</th><th style="${td}">Unrecorded (UPs)</th></tr>
      ${lines.map(l => { const r = l.r; return `<tr>
        <td style="${td}white-space:nowrap;"><b>${l.kind === 'open' ? '&#10004; ' : ''}E-${r.j.id}</b>${pmcLineDateHtml(l, true)}</td>
        <td style="${td}">${esc(r.j.name || '')}${pmcLineTag(l, true)}</td><td style="${td}">${esc(r.j.client || '')}</td>
        <td style="${tdR}">${r.poNum ? fmt(r.poNum) : esc(String(r.po || ''))}</td><td style="${tdR}">${fmt(r.uc)}</td><td style="${tdR}">${fmt(l.del)}</td><td style="${tdR}">${fmt(l.wastage)}</td><td style="${tdR}">${fmt(l.missing)}</td></tr>`; }).join('')}
      <tr style="font-weight:bold;background:#f3eee4;"><td style="${td}" colspan="3">${lines.length} row${lines.length === 1 ? '' : 's'} · ${tot.jobs} job${tot.jobs === 1 ? '' : 's'}</td><td style="${tdR}">${fmt(tot.po)}</td><td style="${tdR}">${fmt(tot.uc)}</td><td style="${tdR}">${fmt(tot.del)}</td><td style="${tdR}">${fmt(tot.w)}</td><td style="${tdR}">${fmt(tot.m)}</td></tr>
    </table></div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>${html}`;
  reportPrintPrepare(area, 'portrait');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); });
}
const milRptState = { asOf: '', q: '', client: '' };
function jrMilAsOf() { return milRptState.asOf || localDateISO(); }
function jrMilEntryIso(d) {
  const s = String(d || '').trim();
  const m = s.match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10);
}
// A particulars row's qty up to the date (entries dated later are left out;
// an old row with no dated entries counts whole).
function jrMilRowQtyUpTo(row, asOf) {
  if (!row) return 0;
  const n = v => { const x = parseFloat(String(v || '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(x) ? x : 0; };
  if (Array.isArray(row.entries) && row.entries.length) {
    return row.entries.reduce((a, e) => { const d = jrMilEntryIso(e && e.date); return (d && d > asOf) ? a : a + n(e && e.qty); }, 0);
  }
  return String(row.quantity || '').split('|').reduce((a, s) => a + n(s), 0);
}
function jrMilJobFigures(j, asOf) {
  const endMs = new Date(asOf + 'T23:59:59').getTime();
  const dels = Array.isArray(j.deliveries) ? j.deliveries : [];
  const upTo = d => { const ms = deliveryEntryMs(d); return !(isFinite(ms) && ms > endMs); };
  const shipped = dels.reduce((a, d) => upTo(d) ? a + (parseFloat(String((d && d.cartons) || '').replace(/[^0-9.\-]/g, '')) || 0) : a, 0);
  // Shipped in the month of the date, up to it (owner, 2026-11-17: no delivery this month = a yellow row).
  const monthMs = new Date(asOf.slice(0, 7) + '-01T00:00:00').getTime();
  const shippedMonth = dels.reduce((a, d) => { const ms = deliveryEntryMs(d); return (isFinite(ms) && ms >= monthMs && ms <= endMs) ? a + (parseFloat(String((d && d.cartons) || '').replace(/[^0-9.\-]/g, '')) || 0) : a; }, 0);
  // Carton Shipper shipped up to the date: each shipment's own figure, as in
  // the Jobs Report; a job recorded before per-shipment figures counts its one
  // job figure once (owner, 2026-10-13).
  let shipper = 0;
  dels.forEach((d, i) => { if (upTo(d)) shipper += deliveryShipper(j, i).value || 0; });
  const p = j.particulars || {};
  const si = j.stage_index || 0;
  let made = 0;
  // Same rule as the group tile (groupStats): at Ready or later, QC's Ready
  // to Delivery Qty; still in production (issued), QC's figure else Pasting's.
  if (si >= 6) made = jrMilRowQtyUpTo(p.delivered_cartons_qty, asOf);
  else if (!isNewJob(j) && j.issuance_status !== 'pending' && si >= 1) made = jrMilRowQtyUpTo(p.delivered_cartons_qty, asOf) || jrMilRowQtyUpTo(p.pasted_cartons_qty, asOf);
  const closed = isDone(j) && (() => { const t = jobDeliveredAnchorMs(j); return !isFinite(t) || t <= endMs; })();
  const inHand = closed ? 0 : Math.max(0, made - shipped);
  // In Process: same rule as the group tile's IN PROCESS chip - a job still in
  // production (issued, Printing..Pasting) has its printed UC qty minus what
  // is already ready. Read from the job's stage today (stages are not kept by
  // date), with the ready part as on the date.
  let inProcess = 0;
  if (!closed && si >= 1 && si <= 5 && !isNewJob(j) && j.issuance_status !== 'pending') {
    const booked = parseFloat(String(j.cartonqty || '').replace(/[^0-9.]/g, '')) || 0;
    inProcess = Math.max(0, booked - made);
  }
  // Cartons on hand: packed at the Station up to the date (Carton Shipper,
  // Loose), less this job's shipped cartons - full cartons first, oldest
  // entry first, then loose. A job delivered (closed) by the date holds none.
  let left = shipper;
  const takeOff = lines => lines.map(l => { const t = Math.min(l.cartons, left); left -= t; return { ...l, cartons: l.cartons - t }; }).filter(l => l.cartons > 0);
  const packLines = closed ? [] : takeOff(shipperLinesUpTo(p.ready_packets_qty, asOf));
  const looseLines = closed ? [] : takeOff(shipperLinesUpTo(p.loose_shipper_qty, asOf));
  return { shipped, shippedMonth, inHand, inProcess, shipper, packLines, looseLines };
}
function jrMilRows(opts) {
  const o = opts || milRptState;
  const asOf = o.asOf || localDateISO();
  const qn = String(o.q || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const groups = new Map();
  for (const j of (jobs || [])) {
    if (!j || !j.stock_group_name) continue;
    if (!groups.has(j.stock_group_name)) groups.set(j.stock_group_name, []);
    groups.get(j.stock_group_name).push(j);
  }
  const out = [];
  for (const [gName, gJobs] of groups) {
    const groupId = (gJobs.find(j => j && j.group_job_id) || {}).group_job_id || null;
    const ent = groupId ? stockGroupById(groupId) : null;
    const repr = groupRepresentative(gJobs) || gJobs[0];
    const product = (ent && ent.product) || gName;
    const code = (ent && ent.jobcode) || (repr && repr.jobcode) || '';
    const client = (repr && repr.client) || '';
    if (o.client && client !== o.client) continue;
    if (qn && !(searchMatch(product, qn) || searchMatch(code, qn) || searchMatch(gName, qn))) continue;
    const milQty = ent
      ? (parseFloat(String(ent.po_qty || '').replace(/[^0-9.\-]/g, '')) || 0)
      : gJobs.reduce((s, j) => s + (parseFloat(String(j.qty || '').replace(/[^0-9.\-]/g, '')) || 0), 0);
    let shipped = 0, shippedMonth = 0, ready = 0, inProcess = 0, shipper = 0;
    const packLines = [], looseLines = [];
    for (const j of gJobs) { const f = jrMilJobFigures(j, asOf); shipped += f.shipped; shippedMonth += f.shippedMonth; ready += f.inHand; inProcess += f.inProcess; shipper += f.shipper; packLines.push(...f.packLines); looseLines.push(...f.looseLines); }
    // Cartons on hand (owner, 2026-10-13): what is left of Carton Shipper +
    // Loose after the shipments (see jrMilJobFigures), every size written.
    const packedCartons = [...packLines, ...looseLines].reduce((a, l) => a + l.cartons, 0);
    const shipperText = shipperLinesText(packLines), looseText = shipperLinesText(looseLines);
    // Short: even with what is being made, the shelf stays below the MIL Qty.
    const short = milQty > 0 && ready + inProcess < milQty;
    // Typed by hand on the report (saved on the MIL group): which sizes are
    // on hand. Flagged when they don't add up to the cartons on hand.
    const shipperNote = (ent && ent.shipper_note) || '', looseNote = (ent && ent.loose_note) || '';
    const typedCartons = (shipperNote || looseNote) ? [...shipperLines(shipperNote), ...shipperLines(looseNote)].reduce((a, l) => a + l.cartons, 0) : null;
    const cartonsMismatch = typedCartons !== null && Math.abs(typedCartons - packedCartons) > 1e-9;
    // Old Shipped (owner, 2026-11-17): shipped before the app, typed on the report - in Shipped Qty for every date.
    const oldShipped = milOldShipmentList(ent).reduce((a, q) => a + q, 0);
    const shippedAll = shipped + oldShipped;
    // Row colour (owner, 2026-11-17): red = on hold / blocked (Remarks say "hold" or "block"), yellow = no
    // delivery yet (the old shipment counts as one).
    const remarks = (ent && ent.remarks) || '';
    const onHold = /\b(hold|block|blocked)\b/i.test(remarks);
    const noOrders = shippedAll <= 0;
    out.push({ gName, groupId: ent ? ent.id : null, product, code, client, milQty, ready, inProcess, shipped, oldShipped, shippedAll, shippedMonth, noOrders, onHold, remarks, shipper, short, jobCount: gJobs.length, shipperText, looseText, packedCartons, shipperNote, looseNote, typedCartons, cartonsMismatch });
  }
  return out.sort((a, b) => String(a.product).localeCompare(String(b.product)));
}
function openMilProductsReport() {
  _milReadOnly = false;   // Reports: as before (the Station's read-only view is its own)
  const pane = document.getElementById('rt-mil-products');
  if (!pane) return;
  const clients = [...new Set((jobs || []).filter(j => j && j.stock_group_name).map(j => j.client).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
  pane.innerHTML = `
    <div style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;">
      <div>
        <div class="dash-flbl">Search (Product / Code)</div>
        <input class="filter" type="text" id="mil-q" value="${esc(milRptState.q)}" placeholder="e.g. norbac or 120186" oninput="milRptState.q=this.value; renderJrMil();" style="min-width:200px;">
      </div>
      <div>
        <div class="dash-flbl">Ready &amp; Shipped as on</div>
        <input class="filter" type="date" id="mil-asof" value="${jrMilAsOf()}" max="${localDateISO()}" onchange="setJrMilAsOf(this.value)">
      </div>
      <div>
        <div class="dash-flbl">Company</div>
        <select class="filter" id="mil-client" onchange="milRptState.client=this.value; renderJrMil();">
          <option value="">All companies</option>
          ${clients.map(c => `<option value="${esc(c)}"${milRptState.client===c?' selected':''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div>
        <div class="dash-flbl">&nbsp;</div>
        <button class="btn btn-sm" onclick="Object.assign(milRptState, { asOf: '', q: '', client: '' }); openMilProductsReport();" title="Back to today, all companies, no search">Reset filters</button>
      </div>
      <div style="margin-left:auto;display:flex;gap:8px;">
        <button class="btn btn-sm" onclick="exportJrMil()">Excel</button>
        <button class="btn btn-sm" onclick="printJrMil()">Print</button>
      </div>
    </div>
    <div id="mil-content" style="font-size:12px;"></div>`;
  renderJrMil();
}
function setJrMilAsOf(v) { milRptState.asOf = (v && v < localDateISO()) ? v : ''; renderJrMil(); }
// The MIL report at the Station is read only for everyone (owner, 2026-11-25).
let _milReadOnly = false;
function canEditMilGroup() { if (_milReadOnly) return false; return isSuperAdmin() || hasPerm('job_btn_edit'); }
// What needs attention on a MIL row, in the same red words as the Jobs Report,
// not a coloured row or number (owner, 2026-12-26). Screen, print and Excel.
const jrMilHoldWord = r => !r.onHold ? '' : /\bhold\b/i.test(r.remarks) ? 'On hold' : 'Blocked';
const jrMilNote = word => word ? jrNotesHtml([word]) : '';
const jrMilNotes = r => ({
  product: jrMilNote(jrMilHoldWord(r)),
  ready:   jrMilNote(r.short ? 'Below MIL Qty' : ''),
  shipped: jrMilNote(r.noOrders ? 'No delivery yet' : ''),
  cartons: jrMilNote(r.cartonsMismatch ? 'Unmatched' : ''),
});
function renderJrMil() {
  const el = document.getElementById('mil-content');
  if (!el) return;
  const rows = jrMilRows();
  const asOf = jrMilAsOf();
  const fmtN = n => (+n || 0).toLocaleString();
  jrMilRowsCache = rows;
  if (!rows.length) { el.innerHTML = '<div class="empty">No MIL products match these filters.</div>'; return; }
  const th  = 'style="text-align:left;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;font-weight:700;"';
  const thR = 'style="text-align:right;padding:8px 10px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;font-weight:700;"';
  const t = rows.reduce((a, r) => ({ milQty: a.milQty + r.milQty, ready: a.ready + r.ready, inProcess: a.inProcess + r.inProcess, shipped: a.shipped + r.shippedAll, oldShipped: a.oldShipped + r.oldShipped, shipper: a.shipper + r.shipper, packed: a.packed + r.packedCartons }), { milQty: 0, ready: 0, inProcess: 0, shipped: 0, oldShipped: 0, shipper: 0, packed: 0 });
  const canEdit = canEditMilGroup();
  // Carton Shipper / Loose Carton Shipper: typed by hand (which sizes are on
  // hand isn't recorded anywhere), saved on the MIL group. Empty: the app's
  // own estimate as a grey hint. "Unmatched" under
  // Total Cartons when the typed cartons don't add up to it - time to update them.
  const noteCell = (r, i, field, note, auto) => {
    const warn = r.cartonsMismatch ? ` title="Typed cartons (${fmtN(r.typedCartons)}) don't match the cartons on hand (${fmtN(r.packedCartons)}) - update them"` : '';
    const style = 'padding:7px 10px;';
    if (canEdit && r.groupId) {
      // As wide as its text (typed or the "auto:" hint), wrapping onto a 2nd
      // line past 190px instead of widening the table (owner, 2026-10-16).
      const ph = auto ? 'auto: ' + auto : '';
      return `<td style="${style}"${warn}>${wrapEditHtml(note, ph, `saveMilGroupField(${i}, '${field}', this.value)`, '', 90, 160)}</td>`;
    }
    return `<td style="${style}"${warn}><div style="max-width:190px;">${note ? esc(note) : (auto ? `<span style="color:var(--text3);font-style:italic;" title="Worked out from the Station packing and the shipments">${esc(auto)}</span>` : '<span style="color:var(--text3)">—</span>')}</div></td>`;
  };
  // Code and MIL Qty are the MIL group's own fields: typed here, saved on the
  // group (older name-only groups have no group record to save to).
  const cell = (r, i, field, shown, align) => (canEdit && r.groupId)
    ? `<input type="text" class="sm-ref-input" value="${esc(shown)}" placeholder="—" onclick="event.stopPropagation()" onkeydown="if(event.key==='Enter')this.blur()" onchange="event.stopPropagation(); saveMilGroupField(${i}, '${field}', this.value)" title="Edit and press Enter - saved on the MIL group" style="width:${field === 'po_qty' || field === 'old_shipped' ? '90px' : '84px'};text-align:${align};">`
    : (esc(shown) || '<span style="color:var(--text3)">—</span>');
  const rowTip = r => [r.onHold ? 'On hold / blocked (Remarks)' : r.noOrders ? 'No delivery yet' : '', r.short ? 'Ready + In Process is below the MIL Qty' : ''].filter(Boolean).join(' - ');
  const body = rows.map((r, i) => { const notes = jrMilNotes(r); return `<tr class="row-hover-red cv-summary-row" style="border-bottom:1px solid var(--border);cursor:pointer;" onclick="jrOpenMilGroup(${i})" title="${rowTip(r) ? rowTip(r) + ' - ' : ''}Open this MIL product's tile in the Jobs tab">
      <td style="padding:7px 2px 7px 8px;text-align:right;font-size:11px;color:var(--text2);width:1%;white-space:nowrap;">${i + 1}</td>
      <td style="padding:7px 10px 7px 6px;">${cell(r, i, 'jobcode', r.code, 'left')}</td>
      <td style="padding:7px 10px;font-weight:700;"><div style="min-width:130px;max-width:220px;">${esc(r.product)}</div><div style="font-size:11px;color:#7c3aed;font-weight:600;" title="${esc(r.client)}">${r.jobCount} job${r.jobCount === 1 ? '' : 's'}</div>${notes.product}</td>
      <td style="padding:7px 10px;text-align:right;">${cell(r, i, 'po_qty', r.milQty ? String(r.milQty) : '', 'right')}</td>
      <td style="padding:7px 10px;text-align:right;font-weight:600;">${fmtN(r.ready)}${notes.ready}</td>
      <td style="padding:7px 10px;text-align:right;">${fmtN(r.inProcess)}</td>
      <td style="padding:7px 10px;text-align:right;"${r.oldShipped ? ` title="${fmtN(r.shipped)} in the app + ${fmtN(r.oldShipped)} old shipment"` : ''}>${(r.shippedAll || canEditMilGroup())
        ? `<span onclick="event.stopPropagation(); jrOpenMilShipments(${i})" title="See these shipments in the Jobs report (Delivered), up to ${esc(fmtDMY(asOf))}${r.oldShipped ? ' - with ' + fmtN(r.oldShipped) + ' old shipment' : ''} - the Old Shipment button is there" style="color:var(--text);font-weight:700;text-decoration:underline;text-underline-offset:2px;cursor:pointer;">${fmtN(r.shippedAll)}</span>`
        : fmtN(r.shippedAll)}${notes.shipped}</td>
      ${noteCell(r, i, 'shipper_note', r.shipperNote, r.shipperText)}
      ${noteCell(r, i, 'loose_note', r.looseNote, r.looseText)}
      <td style="padding:7px 10px;text-align:right;font-weight:600;"${r.cartonsMismatch ? ` title="Typed cartons (${fmtN(r.typedCartons)}) don't match the cartons on hand (${fmtN(r.packedCartons)})"` : ''}>${fmtN(r.packedCartons)}${notes.cartons}</td>
      <td style="padding:7px 10px;text-align:right;">${fmtN(r.shipper)}</td>
      <td style="padding:7px 8px;">${(canEdit && r.groupId) ? wrapEditHtml(r.remarks, '', `saveMilGroupField(${i}, 'remarks', this.value)`, 'Remarks - saved on the MIL product', 70, 140) : `<div style="max-width:140px;font-size:12px;">${r.remarks ? esc(r.remarks) : '<span style="color:var(--text3)">—</span>'}</div>`}</td>
    </tr>`; }).join('');
  el.innerHTML = `
    <div style="font-size:12px;color:var(--text2);margin-bottom:6px;">${rows.length} MIL product${rows.length === 1 ? '' : 's'}</div>
    <div class="report-scroll-wrap report-scroll-wrap--fit">
      <table class="ss-table" style="width:auto;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:var(--bg2);">
          <th style="text-align:right;padding:8px 2px 8px 8px;font-size:11px;font-weight:700;width:1%;">#</th><th style="text-align:left;padding:8px 10px 8px 6px;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;font-weight:700;">Product Code</th><th ${th}>Product Name</th><th ${thR}>MIL Qty</th><th ${thR}>Ready Qty</th><th ${thR}>In Process</th><th ${thR} title="Shipped in the app up to the date + Old Shipped">Shipped Qty</th><th ${th} title="Typed: the full cartons on hand, e.g. 1400x5 + 1500x10 (grey = the app's estimate)">Carton Shipper</th><th ${th} title="Typed: the loose cartons on hand, e.g. 200x2 (grey = the app's estimate)">Loose Carton Shipper</th><th ${thR} title="Automatic: cartons packed at the Station less the shipments' cartons">Total Cartons</th><th ${thR} title="Cartons on the shipments, up to the date">Shipped Cartons</th><th ${th}>Remarks</th>
        </tr></thead>
        <tbody>${body}</tbody>
        <tfoot><tr style="background:var(--bg2);font-weight:700;border-top:2px solid var(--border);">
          <td colspan="3" style="padding:8px 10px;text-align:right;color:var(--text2);">Totals</td>
          <td style="padding:8px 10px;text-align:right;">${fmtN(t.milQty)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmtN(t.ready)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmtN(t.inProcess)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmtN(t.shipped)}</td>
          <td></td><td></td>
          <td style="padding:8px 10px;text-align:right;">${fmtN(t.packed)}</td>
          <td style="padding:8px 10px;text-align:right;">${fmtN(t.shipper)}</td>
          <td></td>
        </tr></tfoot>
      </table>
    </div>`;
}
let jrMilRowsCache = [];
async function saveMilGroupField(i, field, value) {
  const r = jrMilRowsCache[i];
  if (!r || !r.groupId) return;
  let v = String(value || '').trim();
  if (field === 'po_qty' || field === 'old_shipped') {
    v = v.replace(/,/g, '');
    if (v !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0)) { notify((field === 'po_qty' ? 'MIL Qty' : 'Old Shipped') + ' must be a number'); renderJrMil(); return; }
  }
  if (field === 'shipper_note' || field === 'loose_note') {
    const parts = v.split('+').map(s => s.trim()).filter(Boolean);
    const okPart = s => /^\d+(\.\d+)?\s*[x×*]\s*\d+(\.\d+)?$/i.test(s) || /^\d+(\.\d+)?$/.test(s);
    if (parts.some(p => !okPart(p))) { notify('Write it like 1400x5 + 1500x10 (qty in each carton x cartons)'); renderJrMil(); return; }
    v = parts.map(p => p.replace(/\s*[x×*]\s*/i, 'x')).join(' + ');
  }
  try {
    const updated = await api('PATCH', `/api/stock-groups/${r.groupId}`, { [field]: v === '' ? null : v });
    const ix = (stockGroups || []).findIndex(g => g && g.id === r.groupId);
    if (ix >= 0 && updated) { const { code_job_ids, ...grp } = updated; stockGroups[ix] = { ...stockGroups[ix], ...grp }; }
    // The Code went onto the group's job cards and the product too (owner, 2026-12-22) - show it here at once.
    if (field === 'jobcode' && updated && Array.isArray(updated.code_job_ids)) {
      const ids = new Set(updated.code_job_ids);
      for (let k = 0; k < jobs.length; k++) if (jobs[k] && ids.has(jobs[k].id)) jobs[k] = { ...jobs[k], jobcode: v };
      try { await loadProductsMaster(); } catch (e) { /* the Products tab reloads it when opened */ }
    }
    notify({ jobcode: 'Code saved', po_qty: 'MIL Qty saved', old_shipped: 'Old Shipped saved', remarks: 'Remarks saved', shipper_note: 'Carton Shipper saved', loose_note: 'Loose Carton Shipper saved' }[field] || 'Saved');
  } catch (e) { notify('Error: ' + e.message); }
  renderJrMil();
}
// Leaving for the Jobs report with one MIL product: remember how to come back.
function jrMilLeave(gName, mode, period, dfrom, dto) {
  const st = jobsReportState;
  const keep = ['mode', 'period', 'dfrom', 'dto', 'q', 'client', 'tab', 'milOnly', 'shadeOnly', 'sortBy', 'view'];
  st.milReturn = { prev: Object.fromEntries(keep.map(k => [k, st[k]])), scrollY: pageScrollY() };
  Object.assign(st, { mode, milGroup: gName, q: '', client: '', tab: 'all', milOnly: false, shadeOnly: false, period, dfrom, dto, sortBy: '', view: mode === 'delivered' ? 'shipment' : 'job' });   // a Shipped figure opens one row per shipment (owner, 2026-12-27)
  jobsReportSel.clear();
  setReportsTab('jobs-report');
  pageScrollTo(0);
}
// Row -> that MIL group's tile on the Jobs tab, alone, with a Back bar.
function jrOpenMilGroup(i) {
  if (_milReadOnly) return;   // at the Station: the report only, no way into the Jobs tab
  const r = jrMilRowsCache[i]; if (!r) return;
  if (typeof tabAllowed === 'function' && !tabAllowed('jobs')) { notify('The Jobs tab is not available for your role.'); return; }
  const scrollY = pageScrollY();
  jobsReturn = {
    where: 'jobs',
    backLabel: 'MIL Products report',
    label: r.product + ' (MIL)',
    tone: 'mil',
    reopen: () => {
      setMode('reports');
      openReportsGroup('jobs-group', 'mil-products');
      requestAnimationFrame(() => pageScrollTo(scrollY));
    },
  };
  view = 'all';
  jobsMilFocus = r.gName;
  setMode('jobs');
  renderTabs();
  renderJobs();
  renderJobsReturnBar();
  pageScrollTo(0);
}
function jrOpenMilShipments(i) {
  if (_milReadOnly) return;   // at the Station: the report only
  const r = jrMilRowsCache[i]; if (!r) return;
  jrMilLeave(r.gName, 'delivered', 'custom', '', jrMilAsOf());
}
function jrMilReturnBarHtml() {
  const st = jobsReportState;
  if (!st.milReturn || !st.milGroup) return '';
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding:8px 12px;background:#f3e8ff;border:1px solid #c084fc;border-radius:8px;color:#5b21b6;font-size:12.5px;">
      <button ${backBtnAttrs('mil')} onclick="jrBackToMil()">Back to MIL Products</button>
      <span>Showing <b>${esc(st.milGroup)}</b>${st.mode === 'delivered' ? ` · deliveries up to <b>${esc(fmtDMY(st.dto) || 'today')}</b>` : ' · all its jobs'}</span>
    </div>`;
}
function jrBackToMil() {
  const st = jobsReportState, r = st.milReturn || {};
  Object.assign(st, r.prev || {}, { milGroup: '', milReturn: null });
  jobsReportSel.clear();
  setReportsTab('mil-products');
  setTimeout(() => pageScrollTo(r.scrollY || 0), 30);
}
function printJrMil() {
  const rows = jrMilRows();
  if (!rows.length) { notify('Nothing to print — empty filter result.'); return; }
  const asOf = jrMilAsOf();
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
  const f = n => (+n || 0).toLocaleString();
  const t = rows.reduce((a, r) => ({ milQty: a.milQty + r.milQty, ready: a.ready + r.ready, inProcess: a.inProcess + r.inProcess, shipped: a.shipped + r.shippedAll, oldShipped: a.oldShipped + r.oldShipped, shipper: a.shipper + r.shipper, packed: a.packed + r.packedCartons }), { milQty: 0, ready: 0, inProcess: 0, shipped: 0, oldShipped: 0, shipper: 0, packed: 0 });
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'MIL PRODUCTS REPORT',
        scope: [milRptState.client || 'All companies', `${rows.length} MIL product${rows.length === 1 ? '' : 's'}`, milRptState.q ? 'Search: ' + milRptState.q : ''].filter(Boolean).join(' · '),
        dateText: `Ready & Shipped as on: ${fmtDMY(asOf)}`,
        note: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:8pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">
          <th ${tdL}>Product Code</th><th ${tdL}>Product Name</th><th ${tdR}>MIL Qty</th><th ${tdR}>Ready Qty</th><th ${tdR}>In Process</th><th ${tdR}>Shipped Qty</th><th ${tdL}>Carton Shipper</th><th ${tdL}>Loose Carton Shipper</th><th ${tdR}>Total Cartons</th><th ${tdR}>Shipped Cartons</th><th ${tdL}>Remarks</th>
        </tr>
        ${rows.map(r => { const notes = jrMilNotes(r); return `<tr><td ${tdL}>${esc(r.code)}</td><td ${tdL}>${esc(r.product)}${notes.product}</td><td ${tdR}>${f(r.milQty)}</td><td ${tdR}>${f(r.ready)}${notes.ready}</td><td ${tdR}>${f(r.inProcess)}</td><td ${tdR}>${f(r.shippedAll)}${notes.shipped}</td><td ${tdL}>${esc(r.shipperNote || r.shipperText) || '—'}</td><td ${tdL}>${esc(r.looseNote || r.looseText) || '—'}</td><td ${tdR}>${f(r.packedCartons)}${notes.cartons}</td><td ${tdR}>${f(r.shipper)}</td><td ${tdL}>${esc(r.remarks)}</td></tr>`; }).join('')}
        <tr style="background:#f7f1ea;font-weight:bold;"><td ${tdL} colspan="2" align="right">Totals</td><td ${tdR}>${f(t.milQty)}</td><td ${tdR}>${f(t.ready)}</td><td ${tdR}>${f(t.inProcess)}</td><td ${tdR}>${f(t.shipped)}</td><td ${tdL}></td><td ${tdL}></td><td ${tdR}>${f(t.packed)}</td><td ${tdR}>${f(t.shipper)}</td><td ${tdL}></td></tr>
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
async function exportJrMil() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const rows = jrMilRows();
  if (!rows.length) { notify('Nothing to export — empty filter result.'); return; }
  const asOf = jrMilAsOf();
  const header = ['Product Code', 'Product Name', 'MIL Qty', 'Ready Qty', 'In Process', 'Shipped Qty', 'Carton Shipper', 'Loose Carton Shipper', 'Total Cartons', 'Shipped Cartons', 'Below MIL', 'Status', 'Remarks'];
  const aoa = reportExcelAoa(header);
  for (const r of rows) aoa.push([r.code, r.product, r.milQty, r.ready, r.inProcess, r.shippedAll, r.shipperNote || r.shipperText, r.looseNote || r.looseText, r.packedCartons, r.shipper, r.short ? 'YES' : '', [jrMilHoldWord(r), r.noOrders ? 'No delivery yet' : '', r.cartonsMismatch ? 'Cartons unmatched' : ''].filter(Boolean).join(', '), r.remarks]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, header, {
    title: 'MIL PRODUCTS REPORT',
    scope: [milRptState.client || 'All companies', `${rows.length} MIL products`].join(' · '),
    dateText: `Ready & Shipped as on: ${fmtDMY(asOf)}`,
  });
  applyReportExcelCols(ws, header, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'MIL Products');
  XLSX.writeFile(wb, `supreme-art-mil-products-as-on-${asOf}.xlsx`);
  notify('Exported!');
}

// Print the Jobs Report — A4 landscape.
// Scope / date lines shared by this report's print and Excel headings. The
// date line reads jobsReportState.dfrom/dto, which is exactly what
// buildJobsReportRows filters on — a period picker writes those two fields
// (setJrPeriod), so the heading can never claim a range the rows didn't use.
function jobsReportScope(jobCount, rowCount) {
  const s = jobsReportState;
  const one = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return [
    s.mode === 'created' ? 'Created' : s.mode === 'ready' ? 'Ready (green = ticked, record delivery; partly ready is written under the date)' : s.mode === 'all' ? 'All (Ready + Delivered)' : 'Delivered',
    s.client || 'All companies',
    (s.tab && s.tab !== 'all') ? ((JOBS_REPORT_TABS().find(t => t.key === s.tab) || {}).label || s.tab) : '',
    s.milOnly ? 'MIL only' : '',
    s.shadeOnly ? 'Shade cards only' : '',
    jrByShipment() ? `${one(jobCount, 'job')} · ${one(rowCount, 'row')}, one per shipment` : one(jobCount, 'job'),
  ].filter(Boolean).join(' · ');
}
function jobsReportDateText() {
  const s = jobsReportState;
  return `Date: ${fmtDMY(s.dfrom) || '(any)'} to ${fmtDMY(s.dto) || '(any)'}`;
}
function printJobsReport() {
  const rows = buildJobsReportRows();
  if (!rows.length) { notify('Nothing to print — empty filter result.'); return; }
  const tdL = 'style="border:1px solid #000;padding:4px;"';
  const tdR = 'style="border:1px solid #000;padding:4px;text-align:right;"';
  const fmt = n => !n && n !== 0 ? '' : (Number.isInteger(+n) ? (+n).toLocaleString() : (+n).toFixed(2));
  const kgText = r => r.weightKg ? (+r.weightKg).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' kg' : '—';
  const packetsText = r => (r.paperParts ? jrPacketsCellInner(r, fmt) : r.packetsUnit === 'sheets' ? shipmentPacketsText(r.packets, 'sheets', r.packetsShown, fmt) : fmt(r.packets)) + (r.pkMiss ? jrNotesHtml(['Unmatched']) : '');
  const milMode = !!jobsReportState.milOnly;
  const tableRows = rows.map(r => {
    const readyMode = jobsReportState.mode === 'ready';
    return `<tr${r._jobRows || r._dlvRows ? ' style="vertical-align:top;"' : ''}>
    <td ${tdL}>${r.readyConfirmed ? `<b style="color:#166534;">${esc(r.idDisplay || 'E-' + r.id)}</b>` : r._jobRows ? jrJobLinesHtml(r, x => 'E-' + x.id, true) : esc(r.idDisplay || 'E-' + r.id)}</td>
    <td ${tdL}>${esc(r.name)}${r.isShadeCard ? ' <b>(Shade Card)</b>' : ''}</td>
    <td ${tdL}>${jrJobTextHtml(r, x => x.createdAt, r.createdAt, true)}</td>
    <td ${tdL}>${jobsReportState.mode === 'created' ? esc(r.poDate || '') : readyMode ? esc(r.readyAt) : r.deliveredAt ? jrJobTextHtml(r, x => x.deliveredAt, r.deliveredAt, true) : esc(jrAllDateText(r))}${r.partialReady ? jrNotesHtml(['Partly ready']) : ''}${jobsReportState.mode === 'created' || readyMode ? '' : jrLateHtml(r)}</td>
    <td ${tdL}>${esc(r.client)}</td>
    <td ${tdL}>${jrJobTextHtml(r, x => x.poNo, r.poNo, true)}</td>
    <td ${tdL}>${jrJobTextHtml(r, x => x.batchNo, r.batchNo || '', true)}</td>
    <td ${tdL}>${r._dlvRows ? jrJobTextHtml(r, x => x.challan, r.challan, true) : esc(r.challan || '')}</td>
    ${milMode ? `<td ${tdR}>${esc(r.milQty ?? '')}</td>` : ''}
    <td style="border:1px solid #000;padding:4px;text-align:right;">${esc(r.poQty)}</td>
    <td ${tdR}>${jrJobQtyHtml(r, x => jrQtyText(jrPrintedUc(x), fmt), jrQtyText(jrPrintedUc(r), fmt), true, r._jobRows ? fmt(jrPrintedUc(r)) : '')}</td>
    <td style="border:1px solid #000;padding:4px;text-align:right;">${jrDeliveredHtml(r, fmt, true)}${jrNotesHtml(jrDelivNotes(r))}</td>
    <td ${tdR}>${jrJobQtyHtml(r, x => x.wastage == null ? '—' : fmt(x.wastage), r.wastage == null ? '—' : fmt(r.wastage), true, r.wastage == null ? '—' : fmt(r.wastage))}</td>
    <td ${tdR}>${jrJobQtyHtml(r, x => fmt(jrReadyNow(x) || 0), fmt(r.readyQty), true, fmt(r.readyQty))}${(+r.readyQty > 0 && +r.readyShipped > 0 && !r._merged) ? (+r.readyShipped >= +r.readyQty - 0.5 ? ' (shipped)' : ` (${fmt(r.readyShipped)} shipped)`) : ''}</td>
    <td ${tdR}>${jrJobQtyHtml(r, packetsText, r._jobRows ? '' : packetsText(r), true, r._jobRows ? jrPacketsTotalText(r, fmt) : '')}</td>
    <td ${tdR}>${jrJobQtyHtml(r, kgText, kgText(r), true, kgText(r))}</td>
    <td ${tdL}>${esc(r.paper)}</td>
    <td ${tdL}>${jrJobTextHtml(r, x => x.paperBatches, r.paperBatches || '', true)}</td>
    <td ${tdL}>${jrJobTextHtml(r, x => x.machine, r.machine, true)}</td>
    <td ${tdL}>${jrJobTextHtml(r, x => x.coatings, r.coatings, true)}</td>
  </tr>`;
  }).join('');
  const html = `
    <style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({
        title: 'JOBS REPORT',
        scope: jobsReportScope(jrJobCount(rows), rows.length),
        dateText: jobsReportDateText(),
        note: `Generated: ${fmtDMYT12(new Date())}`,
      })}</div>
      <table style="width:100%;font-size:8pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">
          <th ${tdL}>Job ID</th>
          <th ${tdL}>Job Name</th>
          <th ${tdL}>Created</th>
          <th ${tdL}>${jobsReportState.mode === 'created' ? 'PO Date' : jobsReportState.mode === 'ready' ? 'Ready' : jobsReportState.mode === 'all' ? 'Ready / Delivered' : 'Delivered'}</th>
          <th ${tdL}>Company</th>
          <th ${tdL}>PO No.</th>
          <th ${tdL}>Batch No.</th>
          <th ${tdL}>Invoice No.</th>
          ${milMode ? `<th ${tdR}>Mil Qty</th>` : ''}
          <th ${tdR}>PO Qty</th>
          <th ${tdR}>Printed UC Qty</th>
          <th ${tdR}>Delivered Qty</th>
          <th ${tdR}>Wastage</th>
          <th ${tdR}>Ready Qty</th>
          <th ${tdR}>Packets</th>
          <th ${tdR}>Weight</th>
          <th ${tdL}>Paper</th>
          <th ${tdL}>Batch</th>
          <th ${tdL}>Machine</th>
          <th ${tdL}>Coatings</th>
        </tr>
        ${tableRows}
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

