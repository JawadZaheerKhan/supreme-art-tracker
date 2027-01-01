// ── Outward Gate Pass (owner, 2026-12-29) ──────────────────────────────────────────────────────────────────────────
// Like the Dispatch Note: a Gate Pass button on the Jobs page makes a pass, and the Gate Pass Register is its own card
// in Reports. The form is the owner's paper form: Outward No. (OGP-0001 ... given on save), Date, Time, Issued To
// (a company in the app, or someone else), Returnable Yes / No, Driver / Carrier, Vehicle No., Category, Purpose,
// Department, Requested By, 10 lines (Description of Goods / Items, DC No., Qty, Unit, Remarks), up to 4 photos (the
// loaded vehicle, a weighbridge slip). Save & Print prints one A4: the Gate Copy on the top half, the Receiver Copy on
// the bottom, each with Prepared By / Verified By / Security Guard / Receiver signature boxes.
// A Returnable pass is Pending until all of it is back. Each return is an entry (the date, a note, how much of each
// line came back) - part returns: Part returned until every line is back. One past its Expected back by date is late:
// red in the register, a count on the Gate Pass button, and once a day a reminder for whoever may mark returns.
// Kept simple: no stock, no jobs. Server side: gate-pass-routes.js. Uses the page's helpers (api, esc, notify,
// openModal, closeModal, alertDialog, confirmDialog, showSaving, hasPerm, isSuperAdmin, fmtDMY, fmtDMYT12, hm12,
// localDateISO, jobs, companySettings, currentUser, reportPrintHeading, reportPrintPrepare, REPORT_PRINT_WRAP, ensureXlsx,
// reportExcelAoa, applyReportExcelHeading, applyReportExcelCols).
'use strict';

const GP_CATEGORIES = ['Finished Goods', 'Store Material', 'Waste / Scrap', 'Samples', 'Repair / Service', 'Other'];
const GP_LINES = 10;   // the paper form's 10 lines
const GP_UNITS = ['Pcs', 'Cartons', 'Boxes', 'Kg', 'Sheets', 'Packets', 'Bundles', 'Rolls', 'Reams', 'Sets', 'Ltr', 'Mtr'];
const GP_DEPTS = ['Production', 'Store', 'Dispatch', 'Design', 'CTP', 'QC', 'Maintenance', 'Accounts', 'Admin'];
const GP_MAX_PHOTOS = 4;
const gp = { rows: [], loaded: false, loading: false, err: '', q: '', from: '', to: '', show: 'all', loadedAt: 0 };
const gpForm = { add: [], remove: [] };   // the open form's photos: new ones (data URLs) and saved ones to take off

function gpCanMake() { return isSuperAdmin() || hasPerm('job_btn_gate_pass', 'yes'); }
function gpCanReturn() { return isSuperAdmin() || hasPerm('gate_pass_btn_return', 'yes'); }
function gpNowHM() { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
async function gpLoad() {
  gp.loading = true; gp.err = '';
  try { gp.rows = (await api('GET', '/api/gate-passes')).rows || []; gp.loaded = true; gp.loadedAt = Date.now(); }
  catch (e) { gp.err = e.message; }
  gp.loading = false;
  gpBadge();
}
const gpN = n => { const x = Math.round(Number(n) * 1000) / 1000; return isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 3 }) : String(n || ''); };
const gpQtyText = it => typeof it.qty === 'number' ? `${gpN(it.qty)}${it.unit ? ' ' + it.unit : ''}` : `${it.qty || ''}${it.unit ? ' ' + it.unit : ''}`;
// What of a line is still out (a line with no number for Qty: 1 until a return names it, then 0).
function gpStillOut(p, i) {
  const it = (p.items || [])[i] || {}, back = (p.back || [])[i] || 0;
  return typeof it.qty === 'number' ? Math.max(0, Math.round((it.qty - back) * 1000) / 1000) : (back > 0 ? 0 : 1);
}
// notret / returned / part (some back) / pending (none back). Late = pending or part, past its Expected back by date.
function gpState(p) {
  if (!p.returnable) return 'notret';
  if (p.returned_on) return 'returned';
  return (p.back || []).some(b => b > 0) ? 'part' : 'pending';
}
const gpOpen = p => ['pending', 'part'].includes(gpState(p));
function gpDaysLate(p) {
  if (!gpOpen(p) || !p.expected_back) return 0;
  const t = localDateISO();
  if (p.expected_back >= t) return 0;
  return Math.round((new Date(t + 'T12:00:00') - new Date(p.expected_back + 'T12:00:00')) / 864e5);
}
function gpCategoryText(p) { return p.category === 'Other' && p.category_other ? 'Other: ' + p.category_other : (p.category || ''); }
function gpDcText(dc) { const s = String(dc || '').trim(); return !s ? '' : /^dc\b/i.test(s) ? s : 'DC ' + s; }   // "DC-9" stays, "77" -> "DC 77"
function gpWhen(p) { return `${fmtDMY(p.pass_date)}${p.pass_time ? ' ' + hm12(p.pass_time) : ''}`; }
const gpPhotoUrl = (id, pid) => `/api/gate-passes/${id}/photos/${pid}`;

// ── The form ──
async function openGatePassForm(id) {
  if (!gpCanMake()) return;
  if (!gp.loaded) await gpLoad();
  const p = id ? gp.rows.find(r => r.id === id) : null;
  if (id && !p) { notify('That gate pass is not there - refresh.'); return; }
  if ((!Array.isArray(companySettings) || !companySettings.length) && typeof loadCompanySettings === 'function') await loadCompanySettings();
  gpForm.add = []; gpForm.remove = [];
  // Issued To: a company from the app (Company Settings + the jobs' companies), or "Someone else" - any name typed.
  // Names typed before are offered again; drivers, vehicles, departments and requesters used before too.
  const uniq = arr => [...new Set(arr.map(s => String(s || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const dl = (dlId, vals) => `<datalist id="${dlId}">${vals.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  const companies = uniq([...(companySettings || []).map(c => c && c.company), ...(jobs || []).map(j => j && j.client)]);
  const cLow = new Set(companies.map(c => c.toLowerCase()));
  const others = uniq(gp.rows.map(r => r.issued_to).filter(n => n && !cLow.has(String(n).trim().toLowerCase())));
  const cur = p ? String(p.issued_to || '').trim() : '';
  const curCo = cur ? companies.find(c => c.toLowerCase() === cur.toLowerCase()) : '';
  const isOther = !!cur && !curCo;
  const fld = (label, html, span, wrapId, hidden) => `<div class="form-group"${wrapId ? ` id="${wrapId}"` : ''} style="grid-column:span ${span || 1};margin:0;min-width:0;${hidden ? 'display:none;' : ''}"><label class="form-label">${label}</label>${html}</div>`;
  const inp = (fid, val, extra) => `<input class="gp-in" id="${fid}" value="${esc(val == null ? '' : val)}" ${extra || 'type="text"'}>`;
  const items = (p && Array.isArray(p.items)) ? p.items : [];
  const cell = (cls, i, val, ph, extra) => `<input type="text" class="gp-cell ${cls}" data-i="${i}" value="${esc(val == null ? '' : val)}" placeholder="${ph}" ${extra || ''}>`;
  const th = 'padding:6px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;background:var(--bg2);white-space:nowrap;';
  const td = 'padding:3px 5px;border-bottom:1px solid var(--border);';
  const rows = Array.from({ length: GP_LINES }, (_, i) => { const it = items[i] || {}; return `<tr>
      <td style="${td}text-align:center;color:var(--text2);width:30px;">${i + 1}</td>
      <td style="${td}">${cell('gp-desc', i, it.desc, 'Description of goods / items', 'oninput="gpUnitFill(this.dataset.i)"')}</td>
      <td style="${td}width:120px;">${cell('gp-dc', i, it.dc_no, 'DC No.')}</td>
      <td style="${td}width:90px;">${cell('gp-qty', i, it.qty, 'Qty', 'inputmode="decimal" style="text-align:right;"')}</td>
      <td style="${td}width:100px;">${cell('gp-unit', i, it.unit, 'Unit', 'list="gp-unit-list" autocomplete="off" oninput="this.dataset.auto=\'\'"')}</td>
      <td style="${td}width:190px;">${cell('gp-rem', i, it.remarks, 'Remarks')}</td></tr>`; }).join('');
  const cat = p ? p.category : '';
  const ret = p ? !!p.returnable : null;
  const pick = (name, val, on, label, fn) => `<label class="gp-pick"><input type="radio" name="${name}" value="${esc(val)}" ${on ? 'checked' : ''} onchange="${fn}()" autocomplete="off">${esc(label)}</label>`;
  openModal(`<div class="modal modal-wide" id="gp-form" data-id="${p ? p.id : 0}" data-photos="${esc(JSON.stringify(p ? p.photos || [] : []))}" onclick="event.stopPropagation()" style="max-width:1040px !important;">
    <style>
      #gp-form .gp-grid { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px 14px; margin-bottom:14px; }
      #gp-form .gp-in, #gp-form .gp-cell { width:100%; box-sizing:border-box; padding:8px 11px; font-size:13px; border:1px solid var(--border2); border-radius:var(--radius-sm); background:var(--bg); color:var(--text); font-family:var(--font); height:36px; }
      #gp-form select.gp-in { padding:6px 8px; }
      #gp-form .gp-in[readonly] { background:var(--bg2); color:var(--text2); font-weight:700; }
      #gp-form .gp-cell { height:32px; padding:5px 8px; border-color:var(--border); }
      #gp-form .gp-picks { display:flex; gap:6px 18px; flex-wrap:wrap; align-items:center; min-height:36px; }
      #gp-form .gp-pick { cursor:pointer; display:flex; gap:6px; align-items:center; font-size:13.5px; white-space:nowrap; }
      #gp-form .gp-pick input { width:17px; height:17px; margin:0; accent-color:var(--accent, #b91c1c); }
      #gp-form .gp-sec { font-size:11px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; color:var(--text2); border-bottom:1px solid var(--border); padding-bottom:4px; margin:0 0 10px; }
      #gp-form .gp-photos { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:12px; }
      #gp-form .gp-thumb { position:relative; width:96px; height:72px; border:1px solid var(--border); border-radius:6px; overflow:hidden; background:var(--bg2); }
      #gp-form .gp-thumb img { width:100%; height:100%; object-fit:cover; display:block; cursor:zoom-in; }
      #gp-form .gp-thumb button { position:absolute; top:2px; right:2px; width:22px; height:22px; padding:0; line-height:20px; border-radius:50%; font-size:14px; }
      @media (max-width: 760px) { #gp-form .gp-grid { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
    </style>
    <h2 style="margin:0 0 12px;">Outward Gate Pass${p ? ' &middot; ' + esc(p.no) : ''}</h2>
    <div class="gp-grid">
      ${fld('Outward No.', `<input class="gp-in" type="text" value="${esc(p ? p.no : 'Given on save')}" readonly tabindex="-1">`)}
      ${fld('Date *', inp('gp-date', p ? p.pass_date : localDateISO(), 'type="date"'))}
      ${fld('Time', inp('gp-time', p ? p.pass_time : gpNowHM(), 'type="time"'))}
      ${fld('Returnable *', `<div class="gp-picks">${pick('gp-ret', 'yes', ret === true, 'Yes', 'gpRetToggle')}${pick('gp-ret', 'no', ret === false, 'No', 'gpRetToggle')}</div>`)}
      ${fld('Issued To (Receiver / Client) *', `<select class="gp-in" id="gp-to-pick" onchange="gpToToggle()">
          <option value="">Pick a company...</option>
          ${companies.map(c => `<option value="${esc(c)}"${curCo === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}
          <option value="__other"${isOther ? ' selected' : ''}>Someone else (type the name)</option>
        </select>`, 2)}
      ${fld('Name', inp('gp-to-other', isOther ? cur : '', 'type="text" list="gp-to-list" autocomplete="off" placeholder="Receiver name"') + dl('gp-to-list', others), 1, 'gp-to-other-wrap', !isOther)}
      ${fld('Expected back by', inp('gp-back', p && p.expected_back, 'type="date"'), 1, 'gp-back-wrap', !ret)}
      ${fld('Driver / Carrier', inp('gp-driver', p && p.driver, 'type="text" list="gp-driver-list" autocomplete="off" placeholder="Name"') + dl('gp-driver-list', uniq(gp.rows.map(r => r.driver))), 2)}
      ${fld('Vehicle No.', inp('gp-vehicle', p && p.vehicle, 'type="text" list="gp-vehicle-list" autocomplete="off" placeholder="e.g. LES-1234"') + dl('gp-vehicle-list', uniq(gp.rows.map(r => r.vehicle))), 2)}
      ${fld('Purpose', inp('gp-purpose', p && p.purpose, 'type="text" maxlength="300" placeholder="Why it is going out - e.g. die for sharpening"'), 2)}
      ${fld('Department', inp('gp-dept', p && p.department, 'type="text" list="gp-dept-list" autocomplete="off" placeholder="Pick or type"') + dl('gp-dept-list', uniq([...GP_DEPTS, ...gp.rows.map(r => r.department)])))}
      ${fld('Requested By', inp('gp-reqby', p && p.requested_by, 'type="text" list="gp-reqby-list" autocomplete="off" placeholder="Name"') + dl('gp-reqby-list', uniq(gp.rows.map(r => r.requested_by))))}
      ${fld('Category *', `<div class="gp-picks">${GP_CATEGORIES.map(c => pick('gp-cat', c, cat === c, c, 'gpCatToggle')).join('')}</div>`, 3)}
      ${fld('Other: what is it? *', inp('gp-cat-other', p ? p.category_other : '', 'type="text" placeholder="e.g. Board trimmings"'), 1, 'gp-cat-other-wrap', cat !== 'Other')}
    </div>
    <div class="gp-sec">Goods going out</div>
    ${dl('gp-unit-list', GP_UNITS)}
    <div class="report-scroll-wrap" style="min-height:0;margin-bottom:14px;"><table style="width:100%;border-collapse:collapse;">
      <thead><tr><th style="${th}">S. No.</th><th style="${th}">Description of Goods / Items *</th><th style="${th}">DC No.</th><th style="${th}text-align:right;">Qty *</th><th style="${th}">Unit</th><th style="${th}">Remarks</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="gp-sec">Photos <span style="text-transform:none;letter-spacing:0;font-weight:500;">&middot; up to ${GP_MAX_PHOTOS}: the loaded vehicle, a weighbridge slip...</span></div>
    <div class="gp-photos" id="gp-photos"></div>
    <input type="file" id="gp-photo-file" accept="image/*" multiple style="display:none;" onchange="gpPhotoPicked(this)">
    <div style="font-size:12px;color:var(--text2);">Prepared By: <b>${esc(p ? p.prepared_by : ((typeof currentUser !== 'undefined' && currentUser && (currentUser.name || currentUser.email)) || 'you'))}</b> &middot; Verified By, Security Guard and Receiver sign on the paper.</div>
    <div class="modal-actions">
      <button class="btn bf-normal" onclick="closeModal()">Cancel</button>
      <button class="btn bf-main" onclick="saveGatePass(${p ? p.id : 0})">Save &amp; Print</button>
    </div></div>`);
  gpDrawPhotos();
}
function gpRetToggle() {
  const yes = (document.querySelector('input[name="gp-ret"]:checked') || {}).value === 'yes';
  const w = document.getElementById('gp-back-wrap'); if (w) w.style.display = yes ? '' : 'none';
}
// The unit a category's goods usually go in (owner, 2026-12-29: "finished goods ... is in cartons"). Filled into an
// empty Unit as a line is written, and changed with the category on lines it filled itself; typed units stay.
const GP_CAT_UNIT = { 'Finished Goods': 'Cartons', 'Waste / Scrap': 'Kg' };
function gpCatUnit() { return GP_CAT_UNIT[(document.querySelector('input[name="gp-cat"]:checked') || {}).value] || ''; }
function gpUnitFill(i) {
  const u = document.querySelector(`.gp-unit[data-i="${i}"]`), d = document.querySelector(`.gp-desc[data-i="${i}"]`);
  if (!u || !d) return;
  const def = gpCatUnit();
  if (d.value.trim() && def && (!u.value.trim() || u.dataset.auto === '1')) { u.value = def; u.dataset.auto = '1'; }
  if (!d.value.trim() && u.dataset.auto === '1') { u.value = ''; u.dataset.auto = ''; }
}
function gpCatToggle() {
  const c = (document.querySelector('input[name="gp-cat"]:checked') || {}).value;
  document.querySelectorAll('.gp-unit').forEach(u => {
    if (u.dataset.auto === '1') { u.value = ''; u.dataset.auto = ''; }
    gpUnitFill(u.dataset.i);
  });
  const w = document.getElementById('gp-cat-other-wrap'); if (w) w.style.display = c === 'Other' ? '' : 'none';
  if (c === 'Other') { const o = document.getElementById('gp-cat-other'); if (o) o.focus(); }
}
function gpToToggle() {
  const other = (document.getElementById('gp-to-pick') || {}).value === '__other';
  const w = document.getElementById('gp-to-other-wrap'); if (w) w.style.display = other ? '' : 'none';
  if (other) { const o = document.getElementById('gp-to-other'); if (o) o.focus(); }
}
function gpIssuedTo() {
  const v = (document.getElementById('gp-to-pick') || {}).value || '';
  return v === '__other' ? String((document.getElementById('gp-to-other') || {}).value || '').trim() : v;
}
// Photos in the form: the saved ones (less any taken off) and the new ones, then "+ Add photo".
function gpFormSavedPhotos() {
  const f = document.getElementById('gp-form');
  let ids = []; try { ids = JSON.parse((f && f.dataset.photos) || '[]'); } catch (e) {}
  return ids.filter(pid => !gpForm.remove.includes(pid));
}
function gpDrawPhotos() {
  const box = document.getElementById('gp-photos'), f = document.getElementById('gp-form');
  if (!box || !f) return;
  const id = parseInt(f.dataset.id, 10) || 0;
  const saved = gpFormSavedPhotos();
  const n = saved.length + gpForm.add.length;
  box.innerHTML = saved.map(pid => `<div class="gp-thumb"><img src="${gpPhotoUrl(id, pid)}" onclick="gpViewPhoto(this.src)" alt=""><button class="btn bf-no" title="Take this photo off" onclick="gpForm.remove.push(${pid}); gpDrawPhotos();">&times;</button></div>`).join('')
    + gpForm.add.map((d, k) => `<div class="gp-thumb"><img src="${d}" onclick="gpViewPhoto(this.src)" alt=""><button class="btn bf-no" title="Take this photo off" onclick="gpForm.add.splice(${k}, 1); gpDrawPhotos();">&times;</button></div>`).join('')
    + (n < GP_MAX_PHOTOS ? `<button class="btn btn-sm bf-normal" onclick="document.getElementById('gp-photo-file').click()">+ Add photo</button>` : '');
}
// A photo is shrunk to 1200 px on its long side (JPEG) before it is kept - about 150 KB.
function gpShrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight; const max = 1200;
      if (w > max || h > max) { if (w >= h) { h = Math.round(h * max / w); w = max; } else { w = Math.round(w * max / h); h = max; } }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a photo.')); };
    img.src = url;
  });
}
async function gpPhotoPicked(input) {
  const files = Array.from(input.files || []);
  input.value = '';
  for (const f of files) {
    if (gpFormSavedPhotos().length + gpForm.add.length >= GP_MAX_PHOTOS) { notify(`A gate pass takes up to ${GP_MAX_PHOTOS} photos.`); break; }
    try { gpForm.add.push(await gpShrinkPhoto(f)); } catch (e) { notify(e.message); }
  }
  gpDrawPhotos();
}
function gpViewPhoto(src) {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;cursor:zoom-out;';
  d.innerHTML = `<img src="${esc(src)}" style="max-width:94vw;max-height:94vh;border-radius:6px;box-shadow:0 8px 40px rgba(0,0,0,.5);">`;
  d.onclick = () => d.remove();
  document.body.appendChild(d);
}
async function saveGatePass(id) {
  const g = k => String((document.getElementById(k) || {}).value || '').trim();
  const ret = (document.querySelector('input[name="gp-ret"]:checked') || {}).value;
  const val = (cls, i) => String((document.querySelector(`.${cls}[data-i="${i}"]`) || {}).value || '').trim();
  const items = Array.from({ length: GP_LINES }, (_, i) => ({ desc: val('gp-desc', i), dc_no: val('gp-dc', i), qty: val('gp-qty', i), unit: val('gp-unit', i), remarks: val('gp-rem', i) }))
    .filter(x => x.desc || x.dc_no || x.qty || x.unit || x.remarks);
  const body = { pass_date: g('gp-date'), pass_time: g('gp-time'), issued_to: gpIssuedTo(), driver: g('gp-driver'), vehicle: g('gp-vehicle'),
    category: (document.querySelector('input[name="gp-cat"]:checked') || {}).value || '', category_other: g('gp-cat-other'),
    returnable: ret === 'yes', expected_back: ret === 'yes' ? g('gp-back') : '', items,
    purpose: g('gp-purpose'), department: g('gp-dept'), requested_by: g('gp-reqby') };
  const warn = message => alertDialog({ title: 'Fill the gate pass', message, kind: 'warn' });
  if (!body.issued_to) return warn((document.getElementById('gp-to-pick') || {}).value === '__other' ? 'Write the receiver\'s name.' : 'Pick the company it is issued to, or "Someone else" and type the name.');
  if (!ret) return warn('Tick Returnable: Yes or No.');
  if (body.expected_back && body.pass_date && body.expected_back < body.pass_date) return warn('Expected back by cannot be before the day it goes out.');
  if (!body.category) return warn('Pick the category.');
  if (body.category === 'Other' && !body.category_other) return warn('Write what the "Other" category is.');
  if (!items.length) return warn('Write at least one item going out.');
  if (items.some(x => !x.desc)) return warn('Every line needs its Description of goods.');
  const badQty = items.find(x => !(Number(String(x.qty).replace(/,/g, '')) > 0));
  if (badQty) return warn(`Write the Qty of "${badQty.desc}" as a number - the unit (Pcs, Kg, Cartons...) goes in Unit.`);
  const add = gpForm.add.slice(), remove = gpForm.remove.slice();
  showSaving(true);
  let p;
  try {
    p = await api(id ? 'PUT' : 'POST', id ? `/api/gate-passes/${id}` : '/api/gate-passes', body);
  } catch (e) { showSaving(false); notify('Error: ' + e.message); return; }
  // The photos after the pass: a photo that does not go up does not lose the pass.
  let photoErr = '';
  for (const pid of remove) { try { await api('DELETE', `/api/gate-passes/${p.id}/photos/${pid}`); } catch (e) { photoErr = e.message; } }
  for (const data of add) { try { await api('POST', `/api/gate-passes/${p.id}/photos`, { data }); } catch (e) { photoErr = e.message; } }
  if (add.length || remove.length) { try { p = await api('GET', `/api/gate-passes/${p.id}`); } catch (e) {} }
  showSaving(false);
  const i = gp.rows.findIndex(r => r.id === p.id);
  if (i >= 0) gp.rows[i] = p; else gp.rows.unshift(p);
  closeModal();
  notify(`${p.no} ${id ? 'saved' : 'made'}${photoErr ? ' - a photo did not save: ' + photoErr : ''}`);
  gpBadge();
  gpRenderIfOpen();
  printGatePass(p);
}

// ── The print: one A4 page, the Gate Copy on the top half and the Receiver Copy on the bottom (owner, 2026-12-29:
// "2 copy on one page . no need of third") with a cut line between ──
// The Qty column is named by the unit when every line has the same one - Finished Goods go in cartons, so it reads
// "Cartons" (owner, 2026-12-29); lines in different units keep Qty + a Unit column.
function gpOneUnit(p) {
  const us = [...new Set((p.items || []).map(it => String(it.unit || '').trim()))];
  return us.length === 1 && us[0] ? us[0] : '';
}
function gatePassCopyHtml(p, copy) {
  const b = 'border:1.2px solid #000;';
  const box = on => `<span style="display:inline-block;width:11px;height:11px;${b}vertical-align:-1px;margin-right:3px;text-align:center;line-height:10px;font-size:9.5px;font-weight:900;">${on ? '&#10003;' : ''}</span>`;
  const line = (label, value, grow) => `<div style="display:flex;gap:5px;align-items:flex-end;flex:${grow || 1} 1 0;min-width:0;"><b style="white-space:nowrap;">${label}</b><span style="flex:1;border-bottom:1px solid #000;min-height:14px;padding:0 3px;font-size:10pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${value ? esc(value) : '&nbsp;'}</span></div>`;
  const row = html => `<div style="display:flex;gap:14px;margin-bottom:5px;align-items:flex-end;">${html}</div>`;
  const items = Array.isArray(p.items) ? p.items : [];
  const unit = gpOneUnit(p);
  const td = 'border:1px solid #000;padding:1px 5px;vertical-align:middle;';
  const qtyOf = it => it.qty === undefined || it.qty === '' ? '' : esc(typeof it.qty === 'number' ? gpN(it.qty) : it.qty);
  const rows = Array.from({ length: GP_LINES }, (_, i) => { const it = items[i] || {}; return `<tr style="height:7mm;">
      <td style="${td}text-align:center;font-weight:700;">${i + 1}</td><td style="${td}">${esc(it.desc || '')}</td><td style="${td}text-align:center;">${esc(it.dc_no || '')}</td>
      <td style="${td}text-align:center;font-weight:700;">${qtyOf(it)}</td>${unit ? '' : `<td style="${td}text-align:center;">${esc(it.unit || '')}</td>`}<td style="${td}">${esc(it.remarks || '')}</td></tr>`; }).join('');
  const head = unit
    ? `<th style="${td}width:6%;white-space:nowrap;">S. No.</th><th style="${td}width:42%;">Description of Goods / Items</th><th style="${td}width:15%;">DC No.</th><th style="${td}width:12%;">${esc(unit)}</th><th style="${td}width:25%;">Remarks</th>`
    : `<th style="${td}width:6%;white-space:nowrap;">S. No.</th><th style="${td}width:37%;">Description of Goods / Items</th><th style="${td}width:14%;">DC No.</th><th style="${td}width:9%;">Qty</th><th style="${td}width:10%;">Unit</th><th style="${td}width:24%;">Remarks</th>`;
  const sign = (label, name) => `<div style="flex:1;${b}height:12mm;padding:2px 6px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;"><span style="font-size:8.5pt;">${esc(name || '')}</span><b style="font-size:8.5pt;">${label}</b></div>`;
  return `<div class="gp-copy" style="height:136mm;box-sizing:border-box;overflow:hidden;">
    <table style="width:100%;border-collapse:collapse;margin-bottom:6px;"><tr>
      <td style="${b}width:22%;text-align:center;padding:3px;"><img src="/logo-urdu.png" style="height:20px;max-width:90px;object-fit:contain;display:block;margin:0 auto;" onerror="this.style.display='none'"><div style="font-size:6.5pt;font-weight:700;line-height:1.1;">SUPREME ART<br>PRIVATE LIMITED</div></td>
      <td style="${b}text-align:center;font-size:16pt;font-weight:800;">Outward Gate Pass</td>
      <td style="${b}width:20%;text-align:center;font-size:12pt;font-weight:800;">${esc(copy)}</td></tr></table>
    ${row(line('Outward No.', p.no, 1) + line('Date', fmtDMY(p.pass_date), 1.2) + line('Time', p.pass_time ? hm12(p.pass_time) : '', 0.9))}
    ${row(line('Issued To (Receiver / Client)', p.issued_to, 2.4) + `<div style="white-space:nowrap;"><b>Returnable:</b> ${box(p.returnable)}Yes ${box(!p.returnable)}No${p.returnable && p.expected_back ? ` &nbsp;<b>Back by:</b> ${esc(fmtDMY(p.expected_back))}` : ''}</div>`)}
    ${row(line('Driver / Carrier', p.driver, 1.1) + line('Vehicle No.', p.vehicle, 0.9) + line('Department', p.department, 0.9))}
    ${row(line('Purpose', p.purpose, 2) + line('Requested By', p.requested_by, 1))}
    <div style="margin-bottom:5px;"><b>Category:</b> ${GP_CATEGORIES.map(c => `<span style="white-space:nowrap;margin-right:9px;">${box(p.category === c)}${esc(c)}${c === 'Other' && p.category === 'Other' && p.category_other ? ': <u>' + esc(p.category_other) + '</u>' : ''}</span>`).join('')}</div>
    <table style="width:100%;border-collapse:collapse;border:1.2px solid #000;font-size:9.5pt;">
      <thead><tr>${head}</tr></thead>
      <tbody>${rows}</tbody></table>
    <div style="display:flex;gap:8px;margin-top:6px;">${sign('Prepared By', p.prepared_by)}${sign('Verified By')}${sign('Security Guard')}${sign('Receiver\'s Sign')}</div>
  </div>`;
}
function gatePassSheetHtml(p) {
  return `<div class="gp-sheet" style="font-family:Arial,sans-serif;color:#000;font-size:9.5pt;">
    ${gatePassCopyHtml(p, 'Gate Copy')}
    <div style="height:9mm;display:flex;align-items:center;gap:8px;color:#555;font-size:8pt;"><span style="flex:1;border-top:1px dashed #777;"></span>&#9986; cut here<span style="flex:1;border-top:1px dashed #777;"></span></div>
    ${gatePassCopyHtml(p, 'Receiver Copy')}
  </div>`;
}
function printGatePass(p) {
  if (!p) return;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>` + gatePassSheetHtml(p);
  reportPrintPrepare(area, 'portrait');
  gpPrintWhenReady(area);
}
function gpPrintWhenReady(area) {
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
    if (gp.show === 'pending' && !gpOpen(p)) return false;
    if (gp.show === 'late' && !gpDaysLate(p)) return false;
    if (gp.show === 'returned' && st !== 'returned') return false;
    if (gp.show === 'notret' && st !== 'notret') return false;
    if (!s) return true;
    return [p.no, p.issued_to, p.driver, p.vehicle, gpCategoryText(p), p.prepared_by, p.purpose, p.department, p.requested_by, p.returned_note,
      ...(p.returns || []).map(r => r.note), ...(p.items || []).flatMap(it => [it.desc, it.dc_no, it.unit, it.remarks])]
      .join(' ').toLowerCase().includes(s);
  });
}
// One return entry in words: "29/12/2026 · 1 Pcs Die blade, 2 Kg Waste · by Hamza · note".
function gpReturnText(p, r) {
  const what = (r.lines || []).map(l => { const it = (p.items || [])[l.i] || {}; return `${gpN(l.qty)}${it.unit ? ' ' + it.unit : ''} ${it.desc || ''}`.trim(); }).join(', ');
  return [fmtDMY(r.on), what, r.by ? 'by ' + r.by : '', r.note].filter(Boolean).join(' · ');
}
function gpStatusHtml(p) {
  const st = gpState(p);
  if (st === 'notret') return '<span style="color:var(--text2);font-weight:700;">Not returnable</span>';
  const hist = (p.returns || []).map(r => `<div style="font-size:11.5px;color:var(--text2);">${esc(gpReturnText(p, r))}</div>`).join('');
  if (st === 'returned') return `<span style="color:var(--bf-delivered);font-weight:800;">Returned</span>${hist || `<div style="font-size:11.5px;color:var(--text2);">${esc(fmtDMY(p.returned_on))}${p.returned_by ? ' &middot; ' + esc(p.returned_by) : ''}</div>${p.returned_note ? `<div style="font-size:11.5px;">${esc(p.returned_note)}</div>` : ''}`}`;
  const late = gpDaysLate(p);
  const outLines = (p.items || []).filter((_, i) => gpStillOut(p, i) > 0).length;
  const head = st === 'part' ? `<span style="color:#b45309;font-weight:800;">Part returned</span><div style="font-size:11.5px;color:#b45309;font-weight:700;">${outLines} line${outLines === 1 ? '' : 's'} still out</div>`
    : '<span style="color:#b91c1c;font-weight:800;">Pending return</span>';
  return `${head}${p.expected_back ? `<div style="font-size:11.5px;color:${late ? '#b91c1c' : 'var(--text2)'};font-weight:${late ? 800 : 400};">Back by ${esc(fmtDMY(p.expected_back))}${late ? ` &middot; ${late} day${late === 1 ? '' : 's'} late` : ''}</div>` : ''}${hist}`;
}
function gpRender() {
  const pane = document.getElementById('rt-gate-pass');
  if (!pane) return;
  const c = { all: gp.rows.length, open: 0, late: 0, returned: 0, notret: 0 };
  for (const p of gp.rows) { const st = gpState(p); if (gpOpen(p)) c.open++; else c[st]++; if (gpDaysLate(p)) c.late++; }
  const fb = (v, label, red) => `<button class="btn btn-sm ${gp.show === v ? 'bf-main' : 'bf-normal'}" onclick="gpSet('show', '${v}')"${red && !(gp.show === v) ? ' style="color:#b91c1c;font-weight:700;"' : ''}>${label}</button>`;
  pane.innerHTML = `
    <div style="margin-bottom:12px;display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <h3 style="margin:0 10px 0 0;">Gate Pass Register</h3>
        ${fb('all', `All (${c.all})`)}${fb('pending', `Pending return (${c.open})`, c.open > 0)}${c.late ? fb('late', `Late (${c.late})`, true) : ''}${fb('returned', `Returned (${c.returned})`)}${fb('notret', `Not returnable (${c.notret})`)}
        <div style="margin-left:auto;display:flex;gap:8px;">
          ${gpCanMake() ? '<button class="btn btn-sm bf-main" onclick="openGatePassForm()">+ New Gate Pass</button>' : ''}
          <button class="btn btn-sm bf-normal" onclick="exportGatePassRegister()">Excel</button>
          <button class="btn btn-sm bf-normal" onclick="printGatePassRegister()">Print</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <input type="text" placeholder="Search OGP no., issued to, item, DC No., vehicle, driver, purpose..." value="${esc(gp.q)}" oninput="gpSet('q', this.value)" style="flex:1 1 320px;min-width:0;padding:7px 10px;border:1px solid var(--border);border-radius:8px;">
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
    const st = gpState(p);
    const items = (p.items || []).map((it, i) => {
      const back = (p.back || [])[i] || 0, still = gpStillOut(p, i);
      const ret = p.returnable && back > 0 ? (still > 0 ? ` <span style="color:#b45309;font-weight:700;">&middot; back ${gpN(back)}, out ${gpN(still)}</span>` : ' <span style="color:var(--bf-delivered);font-weight:700;">&middot; all back</span>') : '';
      return `<div style="padding:1px 0;"><span style="font-weight:600;">${esc(it.desc || '')}</span> &middot; <b>${esc(gpQtyText(it))}</b>${it.dc_no ? ` <span style="color:var(--text2);">&middot; ${esc(gpDcText(it.dc_no))}</span>` : ''}${it.remarks ? ` <span style="color:var(--text2);">&middot; ${esc(it.remarks)}</span>` : ''}${ret}</div>`;
    }).join('');
    const acts = [
      `<button class="btn btn-sm bf-normal" onclick="reprintGatePass(${p.id})" title="Print it again (Gate Copy + Receiver Copy)">Print</button>`,
      gpCanMake() ? `<button class="btn btn-sm bf-normal" onclick="openGatePassForm(${p.id})">Edit</button>` : '',
      (p.photos || []).length ? `<button class="btn btn-sm bf-normal" onclick="gpShowPhotos(${p.id})" title="See the photos">Photos (${p.photos.length})</button>` : '',
      gpOpen(p) && gpCanReturn() ? `<button class="btn btn-sm bf-delivery" onclick="gpOpenReturn(${p.id})" title="What came back - all of it or a part">Return</button>` : '',
      (st === 'returned' || st === 'part') && gpCanReturn() ? `<button class="btn btn-sm bf-normal" onclick="gpUndoReturned(${p.id})" title="Take the last return off">Undo</button>` : '',
      isSuperAdmin() ? `<button class="btn btn-sm bf-delete" onclick="gpDelete(${p.id})">Delete</button>` : '',
    ].filter(Boolean).join('');
    const who = [p.purpose, p.department, p.requested_by ? 'for ' + p.requested_by : ''].filter(Boolean).join(' &middot; ');
    return `<tr class="row-hover-red" style="border-bottom:1px solid var(--border);${gpDaysLate(p) ? 'background:#fef2f2;' : ''}">
      <td style="${td}min-width:130px;"><b style="font-size:14px;">${esc(p.no)}</b><div style="font-size:11.5px;color:var(--text2);">${esc(gpWhen(p))}${p.prepared_by ? '<br>by ' + esc(p.prepared_by) : ''}</div></td>
      <td style="${td}min-width:170px;"><span style="font-weight:600;">${esc(p.issued_to)}</span>${who ? `<div style="font-size:11.5px;color:var(--text2);">${[p.purpose, p.department, p.requested_by ? 'for ' + p.requested_by : ''].filter(Boolean).map(esc).join(' &middot; ')}</div>` : ''}</td>
      <td style="${td}min-width:110px;">${esc(gpCategoryText(p))}</td>
      <td style="${td}width:100%;">${items}</td>
      <td style="${td}min-width:120px;">${esc(p.vehicle) || '\u2014'}${p.driver ? `<div style="color:var(--text2);">${esc(p.driver)}</div>` : ''}</td>
      <td style="${td}min-width:170px;">${gpStatusHtml(p)}</td>
      <td style="${td}"><div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;min-width:150px;">${acts}</div></td>
    </tr>`;
  }).join('');
  return `<div style="font-size:12px;color:var(--text2);margin-bottom:6px;">${rows.length.toLocaleString()} gate pass${rows.length === 1 ? '' : 'es'} shown</div>
    <div class="report-scroll-wrap"><table class="ss-table" style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:var(--bg2);"><th ${th}>Outward No.</th><th ${th}>Issued To</th><th ${th}>Category</th><th ${th}>Items</th><th ${th}>Vehicle / Driver</th><th ${th}>Status</th><th ${th}></th></tr></thead>
      <tbody>${body}</tbody></table></div>`;
}
function gpShowPhotos(id) {
  const p = gp.rows.find(r => r.id === id);
  if (!p) return;
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:900px !important;">
    <h2 style="margin:0 0 10px;">Photos &middot; ${esc(p.no)} &middot; ${esc(p.issued_to)}</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(200px, 1fr));gap:10px;">
      ${(p.photos || []).map(pid => `<img src="${gpPhotoUrl(p.id, pid)}" onclick="gpViewPhoto(this.src)" style="width:100%;height:170px;object-fit:cover;border-radius:6px;border:1px solid var(--border);cursor:zoom-in;" alt="">`).join('')}
    </div>
    <div class="modal-actions"><button class="btn bf-normal" onclick="closeModal()">Close</button></div></div>`);
}
// The Return window: each line - sent, already back, still out, and "Back now" (filled with what is still out).
function gpOpenReturn(id) {
  const p = gp.rows.find(r => r.id === id);
  if (!p) return;
  const th = 'padding:6px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.03em;background:var(--bg2);white-space:nowrap;';
  const td = 'padding:5px 8px;border-bottom:1px solid var(--border);vertical-align:middle;';
  const rows = (p.items || []).map((it, i) => {
    const still = gpStillOut(p, i), back = (p.back || [])[i] || 0, num = typeof it.qty === 'number';
    return `<tr>
      <td style="${td}font-weight:600;">${esc(it.desc)}${it.dc_no ? `<div style="font-size:11.5px;color:var(--text2);">${esc(gpDcText(it.dc_no))}</div>` : ''}</td>
      <td style="${td}text-align:right;white-space:nowrap;">${esc(gpQtyText(it))}</td>
      <td style="${td}text-align:right;white-space:nowrap;color:var(--text2);">${back ? esc(gpN(back)) : '\u2014'}</td>
      <td style="${td}text-align:right;white-space:nowrap;font-weight:700;color:${still > 0 ? '#b91c1c' : 'var(--bf-delivered)'};">${still > 0 ? (num ? esc(gpN(still)) : 'out') : 'all back'}</td>
      <td style="${td}width:120px;">${still > 0 ? `<input type="text" inputmode="decimal" class="gp-ret-q" data-i="${i}" value="${num ? esc(String(still)) : '1'}" style="width:100%;box-sizing:border-box;text-align:right;padding:6px 8px;"${num ? '' : ' readonly title="No number on this line - it comes back whole"'}>` : ''}</td>
    </tr>`;
  }).join('');
  openModal(`<div class="modal modal-wide" onclick="event.stopPropagation()" style="max-width:760px !important;">
    <h2 style="margin:0 0 6px;">Return &middot; ${esc(p.no)}</h2>
    <div style="font-size:13px;color:var(--text2);margin-bottom:10px;">${esc(p.issued_to)} &middot; went out ${esc(gpWhen(p))}. Write what came back now - all of it, or a part (make a line 0 if none of it came).</div>
    <div class="report-scroll-wrap" style="min-height:0;margin-bottom:12px;"><table style="width:100%;border-collapse:collapse;">
      <thead><tr><th style="${th}">Item</th><th style="${th}text-align:right;">Sent</th><th style="${th}text-align:right;">Back before</th><th style="${th}text-align:right;">Still out</th><th style="${th}text-align:right;">Back now</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div style="display:grid;grid-template-columns:180px 1fr;gap:12px;">
      <div class="form-group" style="margin:0;"><label class="form-label">Came back on *</label><input id="gp-ret-on" type="date" value="${esc(localDateISO())}"></div>
      <div class="form-group" style="margin:0;"><label class="form-label">Note</label><input id="gp-ret-note" type="text" placeholder="e.g. 2 blades still at the shop" maxlength="500"></div>
    </div>
    <div class="modal-actions">
      <button class="btn bf-normal" onclick="closeModal()">Cancel</button>
      <button class="btn bf-delivery" onclick="gpSaveReturned(${id})">Save Return</button>
    </div></div>`);
}
async function gpSaveReturned(id) {
  const on = String((document.getElementById('gp-ret-on') || {}).value || '').trim();
  const note = String((document.getElementById('gp-ret-note') || {}).value || '').trim();
  if (!on) { notify('Pick the date it came back'); return; }
  const lines = [...document.querySelectorAll('.gp-ret-q')].map(el => ({ i: parseInt(el.dataset.i, 10), qty: String(el.value || '').replace(/,/g, '').trim() || '0' }));
  if (lines.some(l => isNaN(Number(l.qty)) || Number(l.qty) < 0)) { notify('Write the Back now amounts as numbers'); return; }
  if (!lines.some(l => Number(l.qty) > 0)) { notify('Write how much came back on at least one line'); return; }
  try {
    const p = await api('POST', `/api/gate-passes/${id}/return`, { returned_on: on, note, lines: lines.filter(l => Number(l.qty) > 0) });
    const i = gp.rows.findIndex(r => r.id === id); if (i >= 0) gp.rows[i] = p;
    closeModal(); notify(p.returned_on ? `${p.no}: all back` : `${p.no}: part return saved`); gpBadge(); gpRender();
  } catch (e) { notify('Error: ' + e.message); }
}
async function gpUndoReturned(id) {
  const p0 = gp.rows.find(r => r.id === id);
  if (!p0) return;
  const last = (p0.returns || [])[(p0.returns || []).length - 1];
  const msg = last ? `The return of ${gpReturnText(p0, last)} is taken off.` : 'Its Returned date and note are cleared.';
  if (!(await confirmDialog({ title: `Undo the last return on ${p0.no}?`, message: msg, confirmText: 'Undo', cancelText: 'Cancel' }))) return;
  try {
    const p = await api('POST', `/api/gate-passes/${id}/return`, { undo: true });
    const i = gp.rows.findIndex(r => r.id === id); if (i >= 0) gp.rows[i] = p;
    notify(`${p.no}: last return undone`); gpBadge(); gpRender();
  } catch (e) { notify('Error: ' + e.message); }
}
async function gpDelete(id) {
  const p = gp.rows.find(r => r.id === id);
  if (!p || !(await confirmDialog({ title: `Delete ${p.no}?`, message: `Gate pass to ${p.issued_to}. Its number is not used again.`, danger: true, confirmText: 'Delete', cancelText: 'Cancel' }))) return;
  try {
    await api('DELETE', `/api/gate-passes/${id}`);
    gp.rows = gp.rows.filter(r => r.id !== id);
    notify(`${p.no} deleted`); gpBadge(); gpRender();
  } catch (e) { notify('Error: ' + e.message); }
}
// Print and Excel of the register: one row per pass (its items together), oldest first.
const GP_REG_HEADER = ['Outward No.', 'Date', 'Time', 'Issued To', 'Purpose', 'Department', 'Requested By', 'Category', 'Items (Description · Qty Unit · DC No.)', 'Driver', 'Vehicle', 'Returnable', 'Expected back', 'Status', 'Returns', 'Prepared By'];
function gpRegLines() {
  return gpVisible().slice().reverse().map(p => {
    const st = gpState(p), late = gpDaysLate(p);
    const outLines = (p.items || []).filter((_, i) => gpStillOut(p, i) > 0).length;
    const status = st === 'notret' ? 'Not returnable' : st === 'returned' ? 'Returned' : (st === 'part' ? `Part returned (${outLines} line${outLines === 1 ? '' : 's'} out)` : 'Pending') + (late ? ` - ${late} days late` : '');
    const returns = (p.returns || []).length ? p.returns.map(r => gpReturnText(p, r)).join('; ') : (p.returned_on ? [fmtDMY(p.returned_on), p.returned_by ? 'by ' + p.returned_by : '', p.returned_note].filter(Boolean).join(' · ') : '');
    return [p.no, fmtDMY(p.pass_date), p.pass_time ? hm12(p.pass_time) : '', p.issued_to, p.purpose || '', p.department || '', p.requested_by || '', gpCategoryText(p),
      (p.items || []).map(it => [it.desc, gpQtyText(it), gpDcText(it.dc_no), it.remarks].filter(Boolean).join(' · ')).join('; '),
      p.driver || '', p.vehicle || '', p.returnable ? 'Yes' : 'No', p.expected_back ? fmtDMY(p.expected_back) : '', status, returns, p.prepared_by || ''];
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
      <table style="width:100%;font-size:7.5pt;border:1px solid #000;border-collapse:collapse;">
        <tr style="background:#f7f1ea;">${GP_REG_HEADER.map(h => `<th ${tdL}>${esc(h)}</th>`).join('')}</tr>
        ${lines.map(l => `<tr>${l.map(v => `<td ${tdL}>${esc(v) || '\u2014'}</td>`).join('')}</tr>`).join('')}
      </table></div>`;
  reportPrintPrepare(area, 'landscape');
  gpPrintWhenReady(area);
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

// ── Late returnables: a count on the Gate Pass button, and once a day a reminder (owner, 2026-12-29) ──
// For whoever may mark returns (Super Admin, PM by default). The list is read again every 30 minutes.
function gpLateList() { return gp.rows.filter(p => gpDaysLate(p) > 0).sort((a, b) => gpDaysLate(b) - gpDaysLate(a)); }
function gpDueToday() { const t = localDateISO(); return gp.rows.filter(p => gpOpen(p) && p.expected_back === t); }
function gpBadge() {
  const b = document.getElementById('jobs-gp-btn');
  if (!b) return;
  const n = gp.loaded && gpCanReturn() ? gpLateList().length : 0;
  b.innerHTML = 'Gate Pass' + (n ? ` <span style="display:inline-block;margin-left:5px;padding:0 7px;border-radius:9px;background:#fff;color:#b91c1c;font-weight:800;font-size:11.5px;line-height:17px;">${n} late</span>` : '');
}
function gpReminder() {
  const late = gpLateList(), due = gpDueToday();
  if (!late.length && !due.length) return false;
  const li = (p, extra) => `<li style="margin:3px 0;"><b>${esc(p.no)}</b> &middot; ${esc(p.issued_to)} &middot; ${(p.items || []).map(it => esc(it.desc)).join(', ')}${extra}</li>`;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:600px !important;">
    <h2 style="margin:0 0 8px;">Gate passes to follow up</h2>
    ${late.length ? `<div style="font-weight:800;color:#b91c1c;margin-bottom:4px;">${late.length} returnable gate pass${late.length === 1 ? ' is' : 'es are'} late</div>
      <ul style="margin:0 0 10px 18px;padding:0;font-size:13px;">${late.slice(0, 12).map(p => li(p, ` &middot; <span style="color:#b91c1c;font-weight:700;">${gpDaysLate(p)} day${gpDaysLate(p) === 1 ? '' : 's'} late</span>`)).join('')}${late.length > 12 ? `<li>... and ${late.length - 12} more</li>` : ''}</ul>` : ''}
    ${due.length ? `<div style="font-weight:800;margin-bottom:4px;">Due back today</div>
      <ul style="margin:0 0 10px 18px;padding:0;font-size:13px;">${due.slice(0, 12).map(p => li(p, '')).join('')}</ul>` : ''}
    <div class="modal-actions">
      <button class="btn bf-normal" onclick="closeModal()">OK</button>
      <button class="btn bf-main" onclick="closeModal(); if (typeof setMode === 'function') setMode('reports'); openGatePassRegisterPage(); gpSet('show', 'pending');">Open the Gate Pass Register</button>
    </div></div>`);
  return true;
}
async function gpAlertTick() {
  try {
    if (typeof currentUser === 'undefined' || !currentUser || !gpCanReturn()) return;
    if (typeof notiAtStation === 'function' && notiAtStation()) return;
    if (!gp.loaded || Date.now() - gp.loadedAt > 30 * 60 * 1000) await gpLoad();
    gpBadge();
    // Once a day on this device for this login - and never over a window that is already open.
    const key = `gp-reminder:${currentUser.email || currentUser.name || ''}:${localDateISO()}`;
    if (localStorage.getItem(key)) return;
    const root = document.getElementById('modal-root');
    if (root && root.innerHTML.trim()) return;
    if (gpReminder() || !(gpLateList().length || gpDueToday().length)) localStorage.setItem(key, '1');
  } catch (e) { /* the reminder never stops the app */ }
}
setTimeout(gpAlertTick, 8000);
setInterval(gpAlertTick, 60 * 1000);
