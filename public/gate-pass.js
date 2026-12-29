// ── Outward Gate Pass (owner, 2026-12-29) ──────────────────────────────────────────────────────────────────────────
// Like the Dispatch Note: a Gate Pass button on the Jobs page makes a pass, and the Gate Pass Register is its own card
// in Reports. The form is the owner's paper form: Outward No. (OGP-0001 ... given on save), Date, Time, Issued To
// (Receiver / Client), Returnable Yes / No, Driver / Carrier, Vehicle No., Category, 10 lines (Description of Goods /
// Items, DC No., Qty, Remarks), Prepared By (who made it) / Verified By (signed by hand). Save & Print prints it 3 times
// on A4: Original, Gate Copy, Receiver Copy. A Returnable pass is Pending in the register until Mark Returned (the date
// it came back and a note); one past its "Expected back by" date is red. Kept simple: no stock, no jobs.
// Server side: gate-pass-routes.js. Uses the page's helpers (api, esc, notify, openModal, closeModal, alertDialog,
// confirmDialog, showSaving, hasPerm, isSuperAdmin, fmtDMY, fmtDMYT12, hm12, localDateISO, jobs, reportPrintHeading,
// reportPrintPrepare, REPORT_PRINT_WRAP, ensureXlsx, reportExcelAoa, applyReportExcelHeading, applyReportExcelCols).
'use strict';

const GP_CATEGORIES = ['Finished Goods', 'Store Material', 'Waste / Scrap', 'Samples', 'Repair / Service', 'Other'];
const GP_LINES = 10;   // the paper form's 10 lines
const GP_COPIES = ['Original', 'Gate Copy', 'Receiver Copy'];
const gp = { rows: [], loaded: false, loading: false, err: '', q: '', from: '', to: '', show: 'all' };

function gpCanMake() { return isSuperAdmin() || hasPerm('job_btn_gate_pass', 'yes'); }
function gpCanReturn() { return isSuperAdmin() || hasPerm('gate_pass_btn_return', 'yes'); }
function gpNowHM() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
async function gpLoad() {
  gp.loading = true; gp.err = '';
  try { gp.rows = (await api('GET', '/api/gate-passes')).rows || []; gp.loaded = true; }
  catch (e) { gp.err = e.message; }
  gp.loading = false;
}
// Pending = returnable, not back yet. Late = past its Expected back by date.
function gpState(p) {
  if (!p.returnable) return 'notret';
  return p.returned_on ? 'returned' : 'pending';
}
function gpDaysLate(p) {
  if (gpState(p) !== 'pending' || !p.expected_back) return 0;
  const t = localDateISO();
  if (p.expected_back >= t) return 0;
  return Math.round((new Date(t + 'T12:00:00') - new Date(p.expected_back + 'T12:00:00')) / 864e5);
}
function gpCategoryText(p) { return p.category === 'Other' && p.category_other ? 'Other: ' + p.category_other : (p.category || ''); }
function gpDcText(dc) { const s = String(dc || '').trim(); return !s ? '' : /^dc\b/i.test(s) ? s : 'DC ' + s; }   // "DC-9" stays, "77" -> "DC 77"
function gpWhen(p) { return `${fmtDMY(p.pass_date)}${p.pass_time ? ' ' + hm12(p.pass_time) : ''}`; }

// ── The form ──
async function openGatePassForm(id) {
  if (!gpCanMake()) return;
  if (!gp.loaded) await gpLoad();
  const p = id ? gp.rows.find(r => r.id === id) : null;
  if (id && !p) { notify('That gate pass is not there - refresh.'); return; }
  // Names used before - picked again quickly: companies from the jobs, and earlier passes.
  const uniq = arr => [...new Set(arr.map(s => String(s || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const dl = (dlId, vals) => `<datalist id="${dlId}">${vals.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  const issued = uniq([...(jobs || []).map(j => j && j.client), ...gp.rows.map(r => r.issued_to)]);
  const inp = (fid, label, val, extra) => `<div class="form-group" style="flex:1 1 170px;min-width:0;margin:0;"><label class="form-label">${label}</label><input id="${fid}" value="${esc(val || '')}" ${extra || ''} style="width:100%;box-sizing:border-box;"></div>`;
  const items = (p && Array.isArray(p.items)) ? p.items : [];
  const cell = (cls, i, val, ph, align) => `<input class="${cls}" data-i="${i}" value="${esc(val || '')}" placeholder="${ph}" style="width:100%;box-sizing:border-box;padding:5px 7px;border:1px solid var(--border);border-radius:5px;${align ? 'text-align:' + align + ';' : ''}">`;
  const th = 'padding:6px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;background:var(--bg2);white-space:nowrap;';
  const td = 'padding:3px 5px;border-bottom:1px solid var(--border);';
  const rows = Array.from({ length: GP_LINES }, (_, i) => { const it = items[i] || {}; return `<tr>
      <td style="${td}text-align:center;color:var(--text2);width:30px;">${i + 1}</td>
      <td style="${td}">${cell('gp-desc', i, it.desc, 'Description of goods / items')}</td>
      <td style="${td}width:130px;">${cell('gp-dc', i, it.dc_no, 'DC No.')}</td>
      <td style="${td}width:110px;">${cell('gp-qty', i, it.qty, 'Qty', 'right')}</td>
      <td style="${td}width:200px;">${cell('gp-rem', i, it.remarks, 'Remarks')}</td></tr>`; }).join('');
  const cat = p ? p.category : '';
  const ret = p ? !!p.returnable : null;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:1000px !important;">
    <h2 style="margin:0 0 10px;">Outward Gate Pass${p ? ' &middot; ' + esc(p.no) : ''}</h2>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
      <div class="form-group" style="flex:0 0 150px;margin:0;"><label class="form-label">Outward No.</label><input value="${esc(p ? p.no : 'Given on save')}" readonly style="width:100%;box-sizing:border-box;background:var(--bg2);color:var(--text2);"></div>
      ${inp('gp-date', 'Date *', p ? p.pass_date : localDateISO(), 'type="date"')}
      ${inp('gp-time', 'Time', p ? p.pass_time : gpNowHM(), 'type="time"')}
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;align-items:flex-end;">
      ${inp('gp-to', 'Issued To (Receiver / Client) *', p && p.issued_to, 'list="gp-to-list" autocomplete="off"')}${dl('gp-to-list', issued)}
      <div class="form-group" style="flex:0 0 auto;margin:0;"><label class="form-label">Returnable *</label>
        <div style="display:flex;gap:14px;padding:7px 0;">
          <label style="cursor:pointer;display:flex;gap:5px;align-items:center;"><input type="radio" name="gp-ret" value="yes" ${ret === true ? 'checked' : ''} onchange="gpRetToggle()" style="width:17px;height:17px;">Yes</label>
          <label style="cursor:pointer;display:flex;gap:5px;align-items:center;"><input type="radio" name="gp-ret" value="no" ${ret === false ? 'checked' : ''} onchange="gpRetToggle()" style="width:17px;height:17px;">No</label>
        </div></div>
      <div id="gp-back-wrap" style="flex:0 0 190px;display:${ret ? '' : 'none'};">${inp('gp-back', 'Expected back by', p && p.expected_back, 'type="date"')}</div>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
      ${inp('gp-driver', 'Driver / Carrier', p && p.driver, 'list="gp-driver-list" autocomplete="off"')}${dl('gp-driver-list', uniq(gp.rows.map(r => r.driver)))}
      ${inp('gp-vehicle', 'Vehicle No.', p && p.vehicle, 'list="gp-vehicle-list" autocomplete="off"')}${dl('gp-vehicle-list', uniq(gp.rows.map(r => r.vehicle)))}
    </div>
    <div class="form-group" style="margin:0 0 10px;"><label class="form-label">Category *</label>
      <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;">
        ${GP_CATEGORIES.map(c => `<label style="cursor:pointer;display:flex;gap:5px;align-items:center;"><input type="radio" name="gp-cat" value="${esc(c)}" ${cat === c ? 'checked' : ''} onchange="gpCatToggle()" style="width:17px;height:17px;">${esc(c)}</label>`).join('')}
        <input id="gp-cat-other" value="${esc(p ? p.category_other : '')}" placeholder="What is it?" style="display:${cat === 'Other' ? '' : 'none'};flex:0 1 220px;padding:5px 8px;">
      </div></div>
    <div class="report-scroll-wrap" style="min-height:0;margin-bottom:10px;"><table style="width:100%;border-collapse:collapse;">
      <thead><tr><th style="${th}">S. No.</th><th style="${th}">Description of Goods / Items *</th><th style="${th}">DC No.</th><th style="${th}text-align:right;">Qty</th><th style="${th}">Remarks</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div style="font-size:12px;color:var(--text2);">Prepared By: <b>${esc(p ? p.prepared_by : ((typeof currentUser !== 'undefined' && currentUser && (currentUser.name || currentUser.email)) || 'you'))}</b> &middot; Verified By is signed on the paper.</div>
    <div class="modal-actions">
      <button class="btn bf-normal" onclick="closeModal()">Cancel</button>
      <button class="btn bf-main" onclick="saveGatePass(${p ? p.id : 0})">${p ? 'Save &amp; Print' : 'Save &amp; Print'}</button>
    </div></div>`);
}
function gpRetToggle() {
  const yes = (document.querySelector('input[name="gp-ret"]:checked') || {}).value === 'yes';
  const w = document.getElementById('gp-back-wrap'); if (w) w.style.display = yes ? '' : 'none';
}
function gpCatToggle() {
  const c = (document.querySelector('input[name="gp-cat"]:checked') || {}).value;
  const o = document.getElementById('gp-cat-other'); if (o) { o.style.display = c === 'Other' ? '' : 'none'; if (c === 'Other') o.focus(); }
}
async function saveGatePass(id) {
  const g = k => String((document.getElementById(k) || {}).value || '').trim();
  const ret = (document.querySelector('input[name="gp-ret"]:checked') || {}).value;
  const val = (cls, i) => String((document.querySelector(`.${cls}[data-i="${i}"]`) || {}).value || '').trim();
  const items = Array.from({ length: GP_LINES }, (_, i) => ({ desc: val('gp-desc', i), dc_no: val('gp-dc', i), qty: val('gp-qty', i), remarks: val('gp-rem', i) }))
    .filter(x => x.desc || x.dc_no || x.qty || x.remarks);
  const body = { pass_date: g('gp-date'), pass_time: g('gp-time'), issued_to: g('gp-to'), driver: g('gp-driver'), vehicle: g('gp-vehicle'),
    category: (document.querySelector('input[name="gp-cat"]:checked') || {}).value || '', category_other: g('gp-cat-other'),
    returnable: ret === 'yes', expected_back: ret === 'yes' ? g('gp-back') : '', items };
  const warn = message => alertDialog({ title: 'Fill the gate pass', message, kind: 'warn' });
  if (!body.issued_to) return warn('Write who it is issued to (the receiver / client).');
  if (!ret) return warn('Tick Returnable: Yes or No.');
  if (body.expected_back && body.pass_date && body.expected_back < body.pass_date) return warn('Expected back by cannot be before the day it goes out.');
  if (!body.category) return warn('Pick the category.');
  if (body.category === 'Other' && !body.category_other) return warn('Write what the "Other" category is.');
  if (!items.length) return warn('Write at least one item going out.');
  if (items.some(x => !x.desc)) return warn('Every line needs its Description of goods.');
  showSaving(true);
  try {
    const p = await api(id ? 'PUT' : 'POST', id ? `/api/gate-passes/${id}` : '/api/gate-passes', body);
    const i = gp.rows.findIndex(r => r.id === p.id);
    if (i >= 0) gp.rows[i] = p; else gp.rows.unshift(p);
    closeModal();
    notify(`${p.no} ${id ? 'saved' : 'made'}`);
    gpRenderIfOpen();
    printGatePass(p);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

// ── The print: 3 A4 pages, as the owner's form ──
function gatePassPageHtml(p, copy) {
  const b = 'border:1.2px solid #000;';
  const box = on => `<span style="display:inline-block;width:13px;height:13px;${b}vertical-align:-2px;margin-right:4px;text-align:center;line-height:12px;font-size:11px;font-weight:900;">${on ? '&#10003;' : ''}</span>`;
  const line = (label, value, grow) => `<div style="display:flex;gap:6px;align-items:flex-end;flex:${grow || 1} 1 0;min-width:0;"><b style="white-space:nowrap;">${label}</b><span style="flex:1;border-bottom:1px solid #000;min-height:17px;padding:0 4px;font-size:11pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${value ? esc(value) : '&nbsp;'}</span></div>`;
  const items = Array.isArray(p.items) ? p.items : [];
  const td = 'border:1px solid #000;padding:4px 6px;vertical-align:middle;';
  const rows = Array.from({ length: GP_LINES }, (_, i) => { const it = items[i] || {}; return `<tr style="height:15.5mm;">
      <td style="${td}text-align:center;font-weight:700;">${i + 1}</td><td style="${td}">${esc(it.desc || '')}</td><td style="${td}text-align:center;">${esc(it.dc_no || '')}</td>
      <td style="${td}text-align:center;font-weight:700;">${esc(typeof fmtQtyText === 'function' ? fmtQtyText(it.qty) : (it.qty || ''))}</td><td style="${td}">${esc(it.remarks || '')}</td></tr>`; }).join('');
  return `<div class="gp-page" style="font-family:Arial,sans-serif;color:#000;font-size:10.5pt;page-break-after:always;break-after:page;">
    <table style="width:100%;border-collapse:collapse;margin-bottom:10px;"><tr>
      <td style="${b}width:24%;text-align:center;padding:5px;"><img src="/logo-urdu.png" style="height:30px;max-width:110px;object-fit:contain;display:block;margin:0 auto;" onerror="this.style.display='none'"><div style="font-size:7.5pt;font-weight:700;">SUPREME ART<br>PRIVATE LIMITED</div></td>
      <td style="${b}text-align:center;font-size:20pt;font-weight:800;">Outward Gate Pass</td>
      <td style="${b}width:20%;text-align:center;font-size:13pt;font-weight:800;">${esc(copy)}</td></tr></table>
    <div style="display:flex;gap:16px;margin-bottom:9px;">${line('Outward No.', p.no, 1)}${line('Date', fmtDMY(p.pass_date), 1.3)}${line('Time', p.pass_time ? hm12(p.pass_time) : '', 0.9)}</div>
    <div style="display:flex;gap:16px;margin-bottom:9px;align-items:flex-end;">${line('Issued To (Receiver / Client)', p.issued_to, 2.4)}
      <div style="white-space:nowrap;"><b>Returnable:</b> &nbsp;${box(p.returnable)}Yes &nbsp;${box(!p.returnable)}No</div></div>
    ${p.returnable && p.expected_back ? `<div style="display:flex;gap:16px;margin-bottom:9px;">${line('Expected back by', fmtDMY(p.expected_back), 1)}<div style="flex:2 1 0;"></div></div>` : ''}
    <div style="display:flex;gap:16px;margin-bottom:9px;">${line('Driver / Carrier', p.driver, 1.2)}${line('Vehicle No.', p.vehicle, 1)}</div>
    <div style="margin-bottom:10px;line-height:1.9;"><b>Category:</b> &nbsp;${GP_CATEGORIES.map(c => `<span style="white-space:nowrap;margin-right:12px;">${box(p.category === c)}${esc(c)}${c === 'Other' && p.category === 'Other' && p.category_other ? ': <u>' + esc(p.category_other) + '</u>' : ''}</span>`).join('')}</div>
    <table style="width:100%;border-collapse:collapse;border:1.2px solid #000;">
      <thead><tr><th style="${td}width:7%;">S.<br>No.</th><th style="${td}width:43%;">Description of Goods / Items</th><th style="${td}width:16%;">DC No.</th><th style="${td}width:12%;">Qty</th><th style="${td}width:22%;">Remarks</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div style="display:flex;gap:20px;margin-top:16px;">
      <div style="flex:1;${b}height:22mm;padding:5px 8px;display:flex;flex-direction:column;justify-content:space-between;"><span style="font-size:10pt;">${esc(p.prepared_by || '')}</span><b>Prepared By</b></div>
      <div style="flex:1;${b}height:22mm;padding:5px 8px;display:flex;flex-direction:column;justify-content:flex-end;"><b>Verified By</b></div>
    </div>
  </div>`;
}
function printGatePass(p) {
  if (!p) return;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .gp-page:last-child { page-break-after: auto !important; break-after: auto !important; } }</style>`
    + GP_COPIES.map(c => gatePassPageHtml(p, c)).join('');
  reportPrintPrepare(area, 'portrait');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); });
}
async function reprintGatePass(id) {
  try { printGatePass(await api('GET', `/api/gate-passes/${id}`)); } catch (e) { notify('Error: ' + e.message); }
}

// ── The Gate Pass Register (Reports) ──
async function openGatePassRegister() {
  gpRender();
  await gpLoad();
  gpRender();
}
function gpRenderIfOpen() { const pane = document.getElementById('rt-gate-pass'); if (pane && pane.style.display !== 'none') gpRender(); }
function gpSet(k, v) { gp[k] = v; if (k === 'q') { const c = document.getElementById('gp-content'); if (c) c.innerHTML = gpTableHtml(); return; } gpRender(); }
function gpVisible() {
  const s = gp.q.trim().toLowerCase();
  return gp.rows.filter(p => {
    if (gp.from && p.pass_date < gp.from) return false;
    if (gp.to && p.pass_date > gp.to) return false;
    const st = gpState(p);
    if (gp.show === 'pending' && st !== 'pending') return false;
    if (gp.show === 'late' && !gpDaysLate(p)) return false;
    if (gp.show === 'returned' && st !== 'returned') return false;
    if (gp.show === 'notret' && st !== 'notret') return false;
    if (!s) return true;
    return [p.no, p.issued_to, p.driver, p.vehicle, gpCategoryText(p), p.prepared_by, p.returned_note, ...(p.items || []).flatMap(it => [it.desc, it.dc_no, it.remarks])]
      .join(' ').toLowerCase().includes(s);
  });
}
function gpStatusHtml(p) {
  const st = gpState(p);
  if (st === 'notret') return '<span style="color:var(--text2);font-weight:700;">Not returnable</span>';
  if (st === 'returned') return `<span style="color:var(--bf-delivered);font-weight:800;">Returned</span><div style="font-size:11.5px;color:var(--text2);">${esc(fmtDMY(p.returned_on))}${p.returned_by ? ' &middot; ' + esc(p.returned_by) : ''}</div>${p.returned_note ? `<div style="font-size:11.5px;">${esc(p.returned_note)}</div>` : ''}`;
  const late = gpDaysLate(p);
  return `<span style="color:#b91c1c;font-weight:800;">Pending return</span>${p.expected_back ? `<div style="font-size:11.5px;color:${late ? '#b91c1c' : 'var(--text2)'};font-weight:${late ? 800 : 400};">Back by ${esc(fmtDMY(p.expected_back))}${late ? ` &middot; ${late} day${late === 1 ? '' : 's'} late` : ''}</div>` : ''}`;
}
function gpRender() {
  const pane = document.getElementById('rt-gate-pass');
  if (!pane) return;
  const c = { all: gp.rows.length, pending: 0, late: 0, returned: 0, notret: 0 };
  for (const p of gp.rows) { c[gpState(p)]++; if (gpDaysLate(p)) c.late++; }
  const fb = (v, label, red) => `<button class="btn btn-sm ${gp.show === v ? 'bf-main' : 'bf-normal'}" onclick="gpSet('show', '${v}')"${red && !(gp.show === v) ? ' style="color:#b91c1c;font-weight:700;"' : ''}>${label}</button>`;
  pane.innerHTML = `
    <div style="margin-bottom:12px;display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <h3 style="margin:0 10px 0 0;">Gate Pass Register</h3>
        ${fb('all', `All (${c.all})`)}${fb('pending', `Pending return (${c.pending})`, c.pending > 0)}${c.late ? fb('late', `Late (${c.late})`, true) : ''}${fb('returned', `Returned (${c.returned})`)}${fb('notret', `Not returnable (${c.notret})`)}
        <div style="margin-left:auto;display:flex;gap:8px;">
          ${gpCanMake() ? '<button class="btn btn-sm bf-main" onclick="openGatePassForm()">+ New Gate Pass</button>' : ''}
          <button class="btn btn-sm bf-normal" onclick="exportGatePassRegister()">Excel</button>
          <button class="btn btn-sm bf-normal" onclick="printGatePassRegister()">Print</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <input type="text" placeholder="Search OGP no., issued to, item, DC No., vehicle, driver..." value="${esc(gp.q)}" oninput="gpSet('q', this.value)" style="flex:1 1 320px;min-width:0;padding:7px 10px;border:1px solid var(--border);border-radius:8px;">
        <label style="font-size:12px;color:var(--text2);">From <input type="date" value="${esc(gp.from)}" onchange="gpSet('from', this.value)"></label>
        <label style="font-size:12px;color:var(--text2);">To <input type="date" value="${esc(gp.to)}" onchange="gpSet('to', this.value)"></label>
      </div>
    </div>
    <div id="gp-content">${gp.loading && !gp.loaded ? 'Loading\u2026' : gp.err ? 'Error: ' + esc(gp.err) : gpTableHtml()}</div>`;
}
function gpTableHtml() {
  const rows = gpVisible();
  if (!rows.length) return `<div class="empty" style="padding:40px;text-align:center;color:var(--text2);">${gp.rows.length ? 'No gate pass matches these filters.' : 'No gate pass has been made yet.'}</div>`;
  const th = 'style="text-align:left;padding:8px;font-weight:700;white-space:nowrap;"';
  const td = 'padding:6px 8px;vertical-align:top;';
  const body = rows.map(p => {
    const items = (p.items || []).map(it => `<div style="padding:1px 0;"><span style="font-weight:600;">${esc(it.desc || '')}</span>${it.qty ? ` &middot; <b>${esc(typeof fmtQtyText === 'function' ? fmtQtyText(it.qty) : it.qty)}</b>` : ''}${it.dc_no ? ` <span style="color:var(--text2);">&middot; ${esc(gpDcText(it.dc_no))}</span>` : ''}${it.remarks ? ` <span style="color:var(--text2);">&middot; ${esc(it.remarks)}</span>` : ''}</div>`).join('');
    const st = gpState(p);
    const acts = [
      `<button class="btn btn-sm bf-normal" onclick="reprintGatePass(${p.id})" title="Print the 3 copies again">Print</button>`,
      gpCanMake() ? `<button class="btn btn-sm bf-normal" onclick="openGatePassForm(${p.id})">Edit</button>` : '',
      st === 'pending' && gpCanReturn() ? `<button class="btn btn-sm bf-delivery" onclick="gpMarkReturned(${p.id})">Mark Returned</button>` : '',
      st === 'returned' && gpCanReturn() ? `<button class="btn btn-sm bf-normal" onclick="gpUndoReturned(${p.id})" title="Make it pending again">Undo</button>` : '',
      isSuperAdmin() ? `<button class="btn btn-sm bf-delete" onclick="gpDelete(${p.id})">Delete</button>` : '',
    ].filter(Boolean).join('');
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);${gpDaysLate(p) ? 'background:#fef2f2;' : ''}">
      <td style="${td}min-width:130px;"><b style="font-size:14px;">${esc(p.no)}</b><div style="font-size:11.5px;color:var(--text2);">${esc(gpWhen(p))}${p.prepared_by ? '<br>by ' + esc(p.prepared_by) : ''}</div></td>
      <td style="${td}min-width:150px;font-weight:600;">${esc(p.issued_to)}</td>
      <td style="${td}min-width:110px;">${esc(gpCategoryText(p))}</td>
      <td style="${td}width:100%;">${items}</td>
      <td style="${td}min-width:120px;">${esc(p.vehicle) || '\u2014'}${p.driver ? `<div style="color:var(--text2);">${esc(p.driver)}</div>` : ''}</td>
      <td style="${td}min-width:140px;">${gpStatusHtml(p)}</td>
      <td style="${td}"><div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;min-width:150px;">${acts}</div></td>
    </tr>`;
  }).join('');
  return `<div style="font-size:12px;color:var(--text2);margin-bottom:6px;">${rows.length.toLocaleString()} gate pass${rows.length === 1 ? '' : 'es'} shown</div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th ${th}>Outward No.</th><th ${th}>Issued To</th><th ${th}>Category</th><th ${th}>Items</th><th ${th}>Vehicle / Driver</th><th ${th}>Status</th><th ${th}></th></tr></thead>
      <tbody>${body}</tbody></table></div>`;
}
function gpMarkReturned(id) {
  const p = gp.rows.find(r => r.id === id);
  if (!p) return;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:460px !important;">
    <h2 style="margin:0 0 6px;">Mark Returned &middot; ${esc(p.no)}</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:10px;">${esc(p.issued_to)} &middot; ${(p.items || []).map(it => esc(it.desc)).join(', ')}</div>
    <div class="form-group"><label class="form-label">Came back on *</label><input id="gp-ret-on" type="date" value="${esc(localDateISO())}" style="width:100%;box-sizing:border-box;"></div>
    <div class="form-group"><label class="form-label">Note</label><input id="gp-ret-note" placeholder="e.g. all items back / 2 short" maxlength="500" style="width:100%;box-sizing:border-box;"></div>
    <div class="modal-actions">
      <button class="btn bf-normal" onclick="closeModal()">Cancel</button>
      <button class="btn bf-delivery" onclick="gpSaveReturned(${id})">Mark Returned</button>
    </div></div>`);
}
async function gpSaveReturned(id) {
  const on = String((document.getElementById('gp-ret-on') || {}).value || '').trim();
  const note = String((document.getElementById('gp-ret-note') || {}).value || '').trim();
  if (!on) { notify('Pick the date it came back'); return; }
  try {
    const p = await api('POST', `/api/gate-passes/${id}/return`, { returned_on: on, note });
    const i = gp.rows.findIndex(r => r.id === id); if (i >= 0) gp.rows[i] = p;
    closeModal(); notify(`${p.no} returned`); gpRender();
  } catch (e) { notify('Error: ' + e.message); }
}
async function gpUndoReturned(id) {
  const p0 = gp.rows.find(r => r.id === id);
  if (!p0 || !(await confirmDialog({ title: `Make ${p0.no} pending again?`, message: 'Its Returned date and note are cleared.', confirmText: 'Make pending', cancelText: 'Cancel' }))) return;
  try {
    const p = await api('POST', `/api/gate-passes/${id}/return`, { undo: true });
    const i = gp.rows.findIndex(r => r.id === id); if (i >= 0) gp.rows[i] = p;
    notify(`${p.no} is pending again`); gpRender();
  } catch (e) { notify('Error: ' + e.message); }
}
async function gpDelete(id) {
  const p = gp.rows.find(r => r.id === id);
  if (!p || !(await confirmDialog({ title: `Delete ${p.no}?`, message: `Gate pass to ${p.issued_to}. Its number is not used again.`, danger: true, confirmText: 'Delete', cancelText: 'Cancel' }))) return;
  try {
    await api('DELETE', `/api/gate-passes/${id}`);
    gp.rows = gp.rows.filter(r => r.id !== id);
    notify(`${p.no} deleted`); gpRender();
  } catch (e) { notify('Error: ' + e.message); }
}
// Print and Excel of the register: one row per pass (its items together), oldest first.
const GP_REG_HEADER = ['Outward No.', 'Date', 'Time', 'Issued To', 'Category', 'Items (Description · Qty · DC No.)', 'Driver', 'Vehicle', 'Returnable', 'Expected back', 'Status', 'Returned on', 'Return note', 'Prepared By'];
function gpRegLines() {
  return gpVisible().slice().reverse().map(p => {
    const st = gpState(p), late = gpDaysLate(p);
    return [p.no, fmtDMY(p.pass_date), p.pass_time ? hm12(p.pass_time) : '', p.issued_to, gpCategoryText(p),
      (p.items || []).map(it => [it.desc, it.qty, gpDcText(it.dc_no), it.remarks].filter(Boolean).join(' · ')).join('; '),
      p.driver || '', p.vehicle || '', p.returnable ? 'Yes' : 'No', p.expected_back ? fmtDMY(p.expected_back) : '',
      st === 'notret' ? 'Not returnable' : st === 'returned' ? 'Returned' : 'Pending' + (late ? ` (${late} days late)` : ''),
      p.returned_on ? fmtDMY(p.returned_on) : '', p.returned_note || '', p.prepared_by || ''];
  });
}
function gpRegScope() {
  const show = { all: 'All', pending: 'Pending return', late: 'Late', returned: 'Returned', notret: 'Not returnable' }[gp.show] || 'All';
  return `Show: ${show}${gp.from || gp.to ? ' · ' + (gp.from ? fmtDMY(gp.from) : '…') + ' to ' + (gp.to ? fmtDMY(gp.to) : '…') : ''}${gp.q.trim() ? ' · Search: ' + gp.q.trim() : ''} · oldest first`;
}
function printGatePassRegister() {
  const lines = gpRegLines();
  if (!lines.length) { notify('Nothing to print.'); return; }
  const tdL = 'style="border:1px solid #000;padding:3px 5px;"';
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>
    <div style="${REPORT_PRINT_WRAP}">
      <div style="margin-bottom:8px;">${reportPrintHeading({ title: 'GATE PASS REGISTER', scope: gpRegScope(), dateText: `Printed: ${fmtDMYT12(new Date())}` })}</div>
      <table style="width:100%;font-size:8pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">${GP_REG_HEADER.map(h => `<th ${tdL}>${esc(h)}</th>`).join('')}</tr>
        ${lines.map(l => `<tr>${l.map(v => `<td ${tdL}>${esc(v) || '\u2014'}</td>`).join('')}</tr>`).join('')}
      </table></div>`;
  reportPrintPrepare(area, 'landscape');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); });
}
async function exportGatePassRegister() {
  try { await ensureXlsx(); } catch (e) { notify(e.message); return; }
  const lines = gpRegLines();
  if (!lines.length) { notify('Nothing to export.'); return; }
  const aoa = reportExcelAoa(GP_REG_HEADER);
  for (const l of lines) aoa.push(l);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  applyReportExcelHeading(ws, GP_REG_HEADER, { title: 'GATE PASS REGISTER', scope: gpRegScope(), dateText: `Generated: ${fmtDMYT12(new Date())}` });
  applyReportExcelCols(ws, GP_REG_HEADER, aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Gate Passes');
  XLSX.writeFile(wb, `supreme-art-gate-pass-register-${localDateISO()}.xlsx`);
  notify('Exported!');
}
