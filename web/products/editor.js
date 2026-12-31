// ── + New Product / Details / Delete (owner, 2026-11-23) ─────────────
// A product without a job card: name, company, item code, No. of Colors, UPS, Rate. Its tile shows in red (no job)
// until a job card with that name is made; a new job card with the name fills company / code / colours / UPS.
function productFormHtml(v, opts) {
  const f = (id, label, val, extra) => `<div class="form-group" style="flex:1 1 150px;min-width:0;"><label class="form-label">${label}</label><input type="text" id="${id}" value="${esc(val || '')}" ${extra || ''}></div>`;
  return `${companyNamesDatalistHtml()}
    ${opts.withName ? `<div class="form-group"><label class="form-label">Product name (Job Name) *</label><input type="text" id="np-name" maxlength="200" placeholder="e.g. panadol 500mg tab u/c" list="product-names-dl" autocomplete="off">${productNamesDatalistHtml()}</div>` : ''}
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      ${f('np-company', 'Company', v.company, 'list="company-names-dl" autocomplete="off" placeholder="e.g. ferozsons"')}
      ${f('np-code', 'Item Code', v.code, 'placeholder="e.g. 4000004120"')}
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      ${f('np-colors', 'No. of Colors', v.colors, 'placeholder="e.g. 4"')}
      ${f('np-ups', 'UPS', v.ups, 'inputmode="numeric" placeholder="e.g. 6"')}
      ${opts.withRate ? f('np-rate', 'Rate', v.rate, 'type="number" min="0" step="any" placeholder="e.g. 4.5"').replace('type="text" ', '') : ''}
    </div>
    <label style="display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:13px;margin:2px 0 6px;cursor:pointer;"><input type="checkbox" id="np-leaflet" ${v.leaflet ? 'checked' : ''} style="width:18px;height:18px;"> Inside Leaflet</label>`;
}
function productFormValues() {
  const g = id => String((document.getElementById(id) || {}).value || '').trim();
  return { name: g('np-name'), company: g('np-company'), code: g('np-code'), colors: g('np-colors'), ups: g('np-ups'), rate: g('np-rate'),
           leaflet: !!(document.getElementById('np-leaflet') || {}).checked };   // Inside Leaflet (owner, 2026-12-03)
}
function openNewProductModal() {
  if (!seeBtn('products_btn_new')) return;
  const withRate = hasPerm('products_btn_rate', 'yes');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:560px;">
    <h2>+ New Product</h2>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">A product without a job card. Its tile shows in <b style="color:#dc2626;">red</b> until a job card with this name is made - then the job joins it, and a new job card with this name fills in the company, code, colours and UPS.</div>
    ${productFormHtml({}, { withName: true, withRate })}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" data-acc="products_btn_new" onclick="saveNewProduct()">Add Product</button>
    </div>
  </div>`);
  setTimeout(() => { const el = document.getElementById('np-name'); if (el) el.focus(); }, 50);
}
async function saveNewProduct() {
  const v = productFormValues();
  if (!v.name) { await alertDialog({ title: 'Product name required', message: 'Type the product name (the job name).', kind: 'warn' }); return; }
  const rate = v.rate === '' ? null : parseFloat(v.rate);
  if (rate !== null && (!Number.isFinite(rate) || rate < 0)) { await alertDialog({ title: 'Enter a valid rate', kind: 'warn' }); return; }
  showSaving(true);
  try {
    const row = await api('POST', '/api/products', { name: v.name, company: v.company, code: v.code, colors: v.colors, ups: v.ups, leaflet: v.leaflet });
    if (rate !== null && hasPerm('products_btn_rate', 'yes')) {
      const existing = productRates.find(r => prodKey(r.product) === row.key);
      if (existing) await api('PUT', `/api/product-rates/${existing.id}`, { product: row.name, rate });
      else await api('POST', '/api/product-rates', { product: row.name, rate });
      await loadProductRates();
    }
    await loadProductsMaster();
    closeModal();
    renderProductsTab();
    productsShowTile(row.key);
    notify(row.jobs ? `"${row.name}" saved - it already has ${row.jobs} job${row.jobs === 1 ? '' : 's'}, the details are on its tile` : `Product "${row.name}" added`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// A product's details: what is saved on it, else (nothing saved yet) its newest job's.
// Each detail left empty on the product comes from its newest job card (owner, 2026-12-04: "fill these details from its
// latest job card") - company, item code, No. of Colors (else Plates), UPS, Inside Leaflet.
function productDetailValues(g) {
  const j = [...(g.jobs || [])].filter(x => x && !x.is_shade_card).sort((a, b) => b.id - a.id)[0] || [...(g.jobs || [])].sort((a, b) => b.id - a.id)[0] || {};
  const p = j.particulars || {};
  const fromJob = { company: j.client || '', code: j.jobcode || '', colors: String(((p.no_of_colors || {}).quantity) || ((p.plates || {}).quantity) || ''), ups: j.ups || '',
    leaflet: String(((p.inside_leaflet || {}).quantity) || '').trim().toLowerCase() === 'yes' };
  if (!g.master) return fromJob;
  const m = g.master, pick = (a, b) => String(a == null ? '' : a).trim() ? a : b;
  const leafSet = !!(m.plate_colors && Object.prototype.hasOwnProperty.call(m.plate_colors, '__leaflet'));
  return { ...m, company: pick(m.company, fromJob.company), code: pick(m.code, fromJob.code), colors: pick(m.colors, fromJob.colors), ups: pick(m.ups, fromJob.ups),
    leaflet: leafSet ? m.plate_colors.__leaflet === true : fromJob.leaflet };
}
// The product's revision (owner, 2026-12-04): typed by hand on the product tile (1 when never set).
function productRevisionOf(key) { const pm = typeof productMasterOf === 'function' ? productMasterOf(key) : null; return Math.max(1, parseInt(pm && pm.revision, 10) || 1); }
// The product sheet of a job's product (the Design window).
function printProductSheetForJob(id, only) {
  const j = (jobs || []).find(x => x && x.id === id);
  if (!j) return;
  closeModal();
  printProductSheetByKey(productOfName(j.name).key, only);
}
// Print a product's sheet by its key (from the Design window, a job ...).
// Built fresh, without the Products date filter: the product as it is now (its details saved a moment ago), and a
// product outside the Products tab's date range is still found.
function printProductSheetByKey(key, only) {
  const g = productGroupFresh(key);
  if (!g) { notify('That product is not found'); return; }
  __productGroupsCache.push(g);   // printed from the end - the tiles' own places stay as they are
  printProductSheet(__productGroupsCache.length - 1, only);
}
// A product as it is now, without the Products date filter.
function productGroupFresh(key) {
  const dr = productsFilter.dateRange;
  let all;
  productsFilter.dateRange = '';
  try { all = buildProductGroups(); } finally { productsFilter.dateRange = dr; }
  return all.find(x => x.key === key) || null;
}
// ── Revision history (owner, 2026-12-05: "the artwork form should have a history ... if the revision number is 3 the
// last 2 should be there too") ──
// The Artwork changed job that made the product's current revision: the one saved on the product when the revision
// went up; else (from before) its newest Artwork changed job Design has finished - only from Revision-2.
function productArtworkJobOf(g) {
  const pm = g && g.master, rj = pm && parseInt(pm.revision_job, 10);
  const all = (g && g.jobs) || [];
  if (rj) return all.find(j => j && j.id === rj) || (jobs || []).find(j => j && j.id === rj) || null;
  if (productRevisionOf(g.key) < 2) return null;
  return all.filter(j => j && j.job_type === 'design_change' && j.design && j.design.status === 'done').sort((a, b) => b.id - a.id)[0] || null;
}
// What the Artwork Specification Form shows now - kept in the history when the revision goes up (the server adds the artwork
// changes from the job that made that revision).
function productSnapshot(g) {
  const v = productDetailValues(g), slots = productPlateSlots(g.key, g.jobs), specials = productSpecialsFor(g.key);
  return {
    name: g.name || '', company: String(v.company || ''), code: String(v.code || ''), type: g.type || '', colors: String(v.colors || ''),
    plates: slots.map(x => plateSlotText(x)).join(' | '), plate_size: productPlateSizeOf(g.key), leaflet: !!v.leaflet, ups: String(v.ups || ''),
    special_colors: specials.length ? specialColorsText(specials) : '',
    die: productDiesOf(g.key).filter(d => d.link.status === 'current').map(d => dieLabel(d)).join(', '),
    design: String((g.master && g.master.design) || ''),   // the Design as it was (owner, 2026-12-07)
  };
}
// The job that is making the next revision, for the tile's Save: the product's newest Artwork changed job, when it is
// not the one that made the current revision.
function productNextRevisionJob(g) {
  const cur = productArtworkJobOf(g);
  const newest = ((g && g.jobs) || []).filter(j => j && j.job_type === 'design_change').sort((a, b) => b.id - a.id)[0];
  return newest && (!cur || newest.id !== cur.id) ? newest.id : null;
}
async function loadProductRevisions(key) {
  try { const list = await api('GET', `/api/products/${encodeURIComponent(key)}/revisions`); return Array.isArray(list) ? list : []; } catch (e) { return []; }
}
// One earlier revision as a small form - for the print (print = true) and the History window.
function revisionFormHtml(r, row, print) {
  const s = (row && row.snapshot) || {};
  const td = print ? 'border:1px solid #000;padding:4px 6px;vertical-align:top;font-size:9.5pt;' : 'border:1px solid var(--border);padding:5px 8px;vertical-align:top;font-size:12.5px;';
  const k = td + (print ? 'background:#f3eee4;font-weight:700;width:17%;' : 'background:var(--bg2);font-weight:700;width:17%;');
  const dash = '&mdash;';
  const cell = (label, val) => `<td style="${k}">${label}</td><td style="${td}">${val ? esc(String(val)) : dash}</td>`;
  const head = `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:${print ? '10px 0 3px' : '0 0 6px'};">
      <span style="font-weight:800;font-size:${print ? '11pt' : '15px'};color:#0369a1;">Revision-${r}${row && row.now ? ' <span style="font-size:11px;font-weight:800;color:#fff;background:#16a34a;border-radius:999px;padding:1px 8px;vertical-align:middle;">NOW</span>' : ''}</span>
      <span style="font-size:${print ? '8.5pt' : '12px'};color:${print ? '#444' : 'var(--text2)'};">${row && row.now ? `The current revision - as saved on the product now${s.job ? ' &middot; job ' + esc(s.job) : ''}` : row ? `Kept ${esc(fmtDMYT12(new Date(row.saved_at)))}${row.saved_by ? ' by ' + esc(row.saved_by) : ''}${s.job ? ' &middot; job ' + esc(s.job) : ''}` : 'Not recorded - before the history started'}</span></div>`;
  if (!row) return `<div style="break-inside:avoid;">${head}</div>`;
  return `<div style="break-inside:avoid;">${head}
    <table style="width:100%;border-collapse:collapse;">
      <tr>${cell('Company', s.company)}${cell('Item Code', s.code)}</tr>
      <tr>${cell('No. of Colors', s.colors)}${cell('Plate size', s.plate_size)}</tr>
      <tr><td style="${k}">Plates</td><td style="${td}" colspan="3">${s.plates ? esc(s.plates) : dash}</td></tr>
      <tr>${cell('Inside Leaflet', s.leaflet ? 'Yes' : 'No')}${cell('UPS', s.ups)}</tr>
      <tr>${cell('Special Colors', s.special_colors)}${cell('Die', s.die)}</tr>
      <tr><td style="${k}">Design (reason)</td><td style="${td}white-space:pre-wrap;font-weight:700;" colspan="3">${(s.design || s.reason) ? esc(s.design || s.reason) : dash}</td></tr>
      <tr><td style="${k}">Artwork changes</td><td style="${td}white-space:pre-wrap;" colspan="3">${s.changes ? esc(s.changes) + (s.changed_by ? ` <span style="color:${print ? '#444' : 'var(--text2)'};">- ${esc(s.changed_by)}</span>` : '') : (r === 1 ? 'The first artwork' : dash)}</td></tr>
    </table></div>`;
}
// The History window: every earlier revision, newest first, each as its form.
async function openRevisionHistory(i) {
  const g = __productGroupsCache[i]; if (!g) return;
  const rev = productRevisionOf(g.key);
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:820px;">
    <h2 style="margin:0 0 4px;">Revision history &middot; ${esc(g.name)}</h2>
    <div style="font-size:12px;color:var(--text2);margin-bottom:10px;">Now <b>Revision-${rev}</b> - on top, as saved on the product (what you write in Design (reason) and Save is this revision's). Below, each earlier revision as it was when the revision went up - print them with Print old revisions.</div>
    <div id="rev-hist-body">Loading…</div>
    <div class="modal-actions">${rev > 1 ? `<button class="btn" onclick="closeModal(); printProductSheet(${i}, 'history')" title="The earlier revisions, each as its form was">Print old revisions</button>` : ''}<button class="btn" onclick="closeModal(); printProductSheet(${i})" title="The current Artwork Specification Form">Print current form</button><button class="btn bf-normal" onclick="closeModal()">Close</button></div></div>`);
  const list = await loadProductRevisions(g.key);
  const el = document.getElementById('rev-hist-body'); if (!el) return;
  const byRev = new Map(list.map(x => [x.revision, x]));
  // The current revision on top (owner, 2026-12-07: "when I write in the design column it should be saved in that
  // revision") - what is saved on the product now, its Design (reason) included; the earlier ones below as kept.
  const aj = productArtworkJobOf(g), ad = (aj && aj.design && typeof aj.design === 'object') ? aj.design : {};
  const nowRow = { now: true, snapshot: { ...productSnapshot(g), ...(aj && rev > 1 ? { job: `E-${aj.id}`, changes: ad.changes || '', changed_by: ad.done_by || '' } : {}) } };
  const card = (r, row, cur) => `<div style="margin-bottom:14px;padding:10px 12px;border:${cur ? '2px solid #16a34a' : '1px solid var(--border)'};border-radius:10px;background:${cur ? '#f0fdf4' : '#fff'};">${revisionFormHtml(r, row, false)}</div>`;
  const parts = [card(rev, nowRow, true)];
  for (let r = rev - 1; r >= 1; r--) parts.push(card(r, byRev.get(r), false));
  el.innerHTML = parts.join('');
}
// Product sheet (owner, 2026-12-03): every detail of the product on one page - attached to the job card of a new
// product, and again whenever the product changes; the designer signs it. A product with no job is ticked New.
// Named the Artwork Change Form (owner, 2026-12-04), renamed Artwork Specification Form (owner, 2026-12-10). When the artwork changed (Revision-2 on) the Destruction Form
// prints with it as page 2; only = 'destruction' prints that form alone.
async function printProductSheet(i, only) {
  const g = __productGroupsCache[i];
  if (!g) return;
  // The Artwork Specification Form prints the current form only (owner, 2026-12-07: "it prints every old artwork - I want the
  // latest only; the old ones from the Revision history"). only = 'history': the earlier revisions alone (that window).
  const history = only === 'history' && productRevisionOf(g.key) > 1 ? await loadProductRevisions(g.key) : [];
  const artJob = productArtworkJobOf(g);
  const artDz = (artJob && artJob.design && typeof artJob.design === 'object') ? artJob.design : {};
  const v = productDetailValues(g);
  const slots = productPlateSlots(g.key, g.jobs);
  const specials = productSpecialsFor(g.key);
  const nJobs = (g.jobs || []).filter(j => !j.is_shade_card).length;
  const rev = productRevisionOf(g.key);   // Revision-N, typed by hand (owner, 2026-12-04)
  // Large on A4 (owner, 2026-12-07: "the format of the destruction form and the artwork form is too small - adjust it to
  // an A4 page in large sizes"): bigger text, roomier rows and boxes, the heading scaled up.
  const FS = '12.5pt', FS_SM = '10.5pt';
  const td = 'border:1.5px solid #000;padding:9px 12px;vertical-align:top;';
  const k = td + 'width:30%;font-weight:700;background:#f3eee4;';
  const box = on => `<span style="display:inline-block;width:18px;height:18px;border:2px solid #000;text-align:center;line-height:17px;font-size:14px;font-weight:800;vertical-align:-3px;margin-right:7px;">${on ? '&#10004;' : ''}</span>`;
  const row = (label, val) => `<tr><td style="${k}">${label}</td><td style="${td}">${val || '&mdash;'}</td></tr>`;
  const bigHead = h => `<div style="margin-bottom:14px;zoom:1.2;">${h}</div>`;
  const withDestruction = only !== 'history' && (only === 'destruction' || rev > 1);
  const sheetHtml = only === 'destruction' || only === 'history' ? '' : `<div>
    ${bigHead(reportPrintHeading({ title: 'ARTWORK SPECIFICATION FORM', scope: g.name, tag: `REVISION-${rev}`, tagColor: rev > 1 ? '#0369a1' : '#155e75', dateText: `Printed: ${fmtDMYT12(new Date())}` }))}
    <div style="font-size:13.5pt;margin:8px 0 14px;display:flex;gap:34px;align-items:center;">
      <span>${box(!nJobs)}New product</span><span>${box(rev > 1)}Artwork changed</span>
      <span style="margin-left:auto;font-weight:800;font-size:16pt;">Revision-${rev}</span>
    </div>
    <table style="width:100%;font-size:${FS};border-collapse:collapse;">
      ${row('Product name (Job Name)', `<b>${esc(g.name)}</b>`)}
      ${row('Company', esc(v.company || ''))}
      ${row('Item Code', esc(v.code || ''))}
      ${g.type ? row('Type', esc(g.type)) : ''}
      ${row('No. of Colors', esc(v.colors || ''))}
      ${row('Plates', slots.length ? slots.map(x => esc(plateSlotText(x))).join(' &nbsp;|&nbsp; ') : '')}
      ${row('Plate size', esc(productPlateSizeOf(g.key)))}
      ${row('Inside Leaflet', v.leaflet ? '&#10004; Yes' : 'No')}
      ${row('UPS', esc(v.ups || ''))}
      ${row('Special Colors', specials.length ? esc(specialColorsText(specials)) : '')}
      ${row('Die', (() => { const ds = productDiesOf(g.key); const cur = ds.filter(d => d.link.status === 'current'), old = ds.filter(d => d.link.status === 'old'); return cur.map(d => '<b>' + esc(dieLabel(d)) + '</b>').join('<br>') + (old.length ? `<br><span style="color:#555;">Old: ${old.map(d => esc(d.size)).join(', ')}</span>` : ''); })())}
      ${row('Job cards so far', nJobs ? `${nJobs} - the next one is the ${ordinalOf(nJobs + 1)}` : 'None yet - the first job card is the 1st')}
      ${row('Design (reason)', g.master && g.master.design ? `<b style="white-space:pre-wrap;">${esc(g.master.design)}</b>` : '')}
    </table>
    <div style="margin-top:18px;font-weight:700;font-size:${FS};">Changes / Remarks${artJob && rev > 1 ? ` <span style="font-weight:400;font-size:${FS_SM};">- the artwork changes of this revision (job E-${artJob.id}${artDz.done_by ? ', ' + esc(artDz.done_by) : ''})</span>` : ''}</div>
    <div style="border:1.5px solid #000;min-height:160px;margin-top:6px;padding:4px 10px;box-sizing:border-box;font-size:${FS};line-height:40px;white-space:pre-wrap;background:repeating-linear-gradient(#fff 0 39px,#999 39px 40px);">${rev > 1 && artDz.changes ? esc(artDz.changes) : ''}</div>
    <div style="display:flex;justify-content:space-between;gap:40px;margin-top:64px;font-size:${FS};">
      <div style="flex:1;border-top:1.5px solid #000;padding-top:6px;">Designer - sign &amp; date</div>
      <div style="flex:1;border-top:1.5px solid #000;padding-top:6px;">Production Manager - received</div>
    </div>
  </div>`;
  // Revision history: every earlier revision, newest first, as its form was (owner, 2026-12-05).
  const byRev = new Map(history.map(x => [x.revision, x]));
  const histParts = [];
  if (only === 'history' && rev > 1) for (let r = rev - 1; r >= 1; r--) histParts.push(revisionFormHtml(r, byRev.get(r), true));
  if (only === 'history' && !histParts.length) { notify('Revision-1 - no earlier revisions to print'); return; }
  const histHtml = histParts.length ? `<div>
    ${bigHead(reportPrintHeading({ title: 'ARTWORK SPECIFICATION FORM - REVISION HISTORY', scope: g.name, tag: `NOW REVISION-${rev}`, tagColor: '#0369a1', dateText: `Printed: ${fmtDMYT12(new Date())}` }))}
    <div style="zoom:1.2;">${histParts.join('')}</div></div>` : '';
  // Destruction Form (owner, 2026-12-04): the old revision's artwork, plates and shade card destroyed so they are never
  // used again - each Yes / No signed by its department (artwork: Design; the CTP file, plates and shade card: CTP -
  // owner, 2026-12-08: "add 2nd point which is old file in ctp deleted"), and the Production Manager signs at the end.
  // Four rows on one A4 page: the Remarks box is two lines (it was three with three rows).
  const oldRev = Math.max(1, rev - 1);
  const chg = artJob || [...(g.jobs || [])].filter(j => j && j.job_type === 'design_change').sort((a, b) => b.id - a.id)[0];
  const yn = `<span style="white-space:nowrap;">${box(false)}Yes &nbsp; ${box(false)}No</span>`;
  const dRow = (n, what, sub, dept) => `<tr>
      <td style="${td}text-align:center;font-weight:700;height:62px;">${n}</td>
      <td style="${td}"><b>${what}</b>${sub ? `<div style="font-size:${FS_SM};color:#444;margin-top:4px;">${sub}</div>` : ''}</td>
      <td style="${td}">${yn}</td>
      <td style="${td}font-weight:700;">${dept}</td>
      <td style="${td}width:16%;"></td><td style="${td}width:15%;"></td><td style="${td}width:11%;"></td></tr>`;
  const th = l => `<th style="${td}background:#f3eee4;text-align:left;font-size:11pt;">${l}</th>`;
  const plateText = slots.length ? `${slots.length} plates: ${slots.map(x => esc(x.slot)).join(', ')}${productPlateSizeOf(g.key) ? ' &middot; ' + esc(productPlateSizeOf(g.key)) : ''}` : '';
  const destHtml = !withDestruction ? '' : `<div style="${sheetHtml ? 'break-before:page;page-break-before:always;' : ''}">
    ${bigHead(reportPrintHeading({ title: 'DESTRUCTION FORM', scope: g.name, tag: `REVISION-${oldRev} → ${rev}`, tagColor: '#b91c1c', dateText: `Printed: ${fmtDMYT12(new Date())}` }))}
    <div style="font-size:${FS};margin:8px 0 14px;">The artwork of this product changed. Everything of the old revision (<b>Revision-${oldRev}</b>) must be destroyed so it is never used again. Tick Yes or No and sign.</div>
    <table style="width:100%;font-size:${FS};border-collapse:collapse;margin-bottom:18px;">
      ${row('Product name (Job Name)', `<b>${esc(g.name)}</b>`)}
      ${row('Company', esc(v.company || ''))}
      ${row('Item Code', esc(v.code || ''))}
      ${row('Revision', `Old: <b>Revision-${oldRev}</b> &nbsp;&rarr;&nbsp; New: <b>Revision-${rev}</b>`)}
      ${row('Job card', chg ? `E-${chg.id}` : '')}
    </table>
    <table style="width:100%;font-size:${FS};border-collapse:collapse;">
      <thead><tr>${th('#')}${th('To destroy')}${th('Destroyed?')}${th('Department')}${th('Name')}${th('Sign')}${th('Date')}</tr></thead>
      <tbody>
        ${dRow(1, 'Old artwork / design file deleted', `Revision-${oldRev} files removed from the computer, so the old design is never sent again`, 'Design')}
        ${dRow(2, 'Old file in CTP deleted', '', 'CTP')}
        ${dRow(3, 'Old plates destroyed', plateText, 'CTP')}
        ${dRow(4, 'Old shade card destroyed', '', 'CTP')}
      </tbody>
    </table>
    <div style="margin-top:18px;font-weight:700;font-size:${FS};">Remarks</div>
    <div style="border:1.5px solid #000;height:80px;margin-top:6px;background:repeating-linear-gradient(#fff 0 39px,#999 39px 40px);"></div>
    <div style="margin-top:24px;font-size:${FS};">I confirm the old artwork, the CTP file, plates and shade card above were destroyed.</div>
    <div style="display:flex;justify-content:flex-end;margin-top:60px;font-size:${FS};">
      <div style="width:50%;border-top:1.5px solid #000;padding-top:6px;">Production Manager - confirmed, sign &amp; date</div>
    </div>
  </div>`;
  // The page's own width, not the widest line (2026-12-07): a long Changes / Design line wrapped instead of the whole
  // page shrunk to fit it - it printed at about half size.
  const html = `<div style="font-family:Arial,sans-serif;color:#000;width:100%;">${sheetHtml}${histHtml}${destHtml}</div>`;
  const area = document.getElementById('print-area');
  area.innerHTML = `<style>@media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }</style>${html}`;
  reportPrintPrepare(area, 'portrait');
  const imgs = Array.from(area.querySelectorAll('img'));
  const waits = imgs.map(img => img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = () => res(); }));
  Promise.race([Promise.all(waits), new Promise(res => setTimeout(res, 1500))]).then(() => { window.print(); setTimeout(() => { area.innerHTML = ''; }, 500); });
}
// A tile's details. A product from job cards with nothing saved yet starts from its newest job.
function openProductDetailsModal(i) {
  const g = __productGroupsCache[i];
  if (!g || !seeBtn('products_btn_new')) return;
  const v = productDetailValues(g);
  const can = hasPerm('products_btn_new', 'yes');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:560px;">
    <h2>Product details</h2>
    <div style="font-size:13px;font-weight:700;margin-bottom:4px;">${esc(g.name)} <span title="How many times the artwork was revised - typed on the product" style="margin-left:6px;font-size:11px;font-weight:800;padding:1px 8px;border-radius:999px;background:${productRevisionOf(g.key) > 1 ? '#e0f2fe;color:#0369a1' : '#ecfeff;color:#155e75'};">Revision-${productRevisionOf(g.key)}</span></div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:10px;">${g.master ? 'Empty boxes are filled from its newest job card. ' : 'Filled from its newest job - save to keep them. '}A new job card with this name fills these in.</div>
    ${productFormHtml(v, { withName: false, withRate: false })}
    ${productDieLineHtml(g, i)}
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">${can ? 'Cancel' : 'Close'}</button>
      <button class="btn" onclick="closeModal(); printProductSheet(${i})" title="Every detail of the product on one page - attach it to the job card; the designer signs it. Save first if you changed something.">Print</button>
      ${can ? `<button class="btn btn-primary" onclick="saveProductDetails(${i})">Save</button>` : ''}
    </div>
  </div>`);
  if (!can) document.querySelectorAll('#modal-root input, .modal input').forEach(el => { el.disabled = true; });
}
async function saveProductDetails(i) {
  const g = __productGroupsCache[i];
  if (!g) return;
  const v = productFormValues();
  showSaving(true);
  try {
    await api('PUT', `/api/products/${encodeURIComponent(g.key)}`, { name: g.name, company: v.company, code: v.code, colors: v.colors, ups: v.ups, leaflet: v.leaflet });
    await loadProductsMaster();
    closeModal();
    renderProductsTab();
    notify('Product details saved');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function deleteProductNoJobs(i) {
  const g = __productGroupsCache[i];
  if (!g || g.jobs.length) return;
  const ok = await confirmDialog({ title: `Delete "${g.name}"?`, danger: true, confirmText: 'Delete',
    message: 'This product has no jobs. It is removed from the Products tab, with its rate and special colours.' });
  if (!ok) return;
  showSaving(true);
  try {
    await api('DELETE', `/api/products/${encodeURIComponent(g.key)}`);
    await Promise.all([loadProductsMaster(), loadProductRates(), loadProductSpecials(), loadProductNames()]);
    renderProductsTab();
    notify('Product deleted');
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Which job card of its product this is (owner, 2026-12-03: "this is this product's 5th job card or 6th") - saved on
// the job when it is made (jobs.product_seq), shade cards counted on their own.
function ordinalOf(n) { const v = n % 100; return n + (v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'); }
function productSeqText(j) { const n = j && parseInt(j.product_seq, 10); return n > 0 ? (j.is_shade_card ? ordinalOf(n) + ' shade card' : ordinalOf(n) + ' job') : ''; }
function productSeqHtml(j) {
  const n = j && parseInt(j.product_seq, 10);
  if (!(n > 0)) return '';
  return `<span class="pseq-sign${j.is_shade_card ? ' sc' : ''}" title="The ${ordinalOf(n)} ${j.is_shade_card ? 'shade card' : 'job card'} of this product">${esc(productSeqText(j))}</span>`;
}
// New job card (owner, 2026-11-23): the name of a saved product fills its company, item code, No. of Colors and UPS -
// only boxes still empty, so nothing typed is overwritten.
function productAutofillJob() {
  const nameEl = document.getElementById('f-name');
  if (!nameEl) return;
  const p = productOfName(nameEl.value);
  const was = nameEl.value;   // the product's latest card may be an old one, not loaded yet
  if (oldProductWait(was, () => { const el = document.getElementById('f-name'); if (el && el.value === was) productAutofillJob(); }, 'The card was not filled in - pick the product again.')) return;
  const pm = p.key ? productMasterOf(p.key) : null;
  // Job type (owner, 2026-12-03): a new card starts New product; the name of a product that already has a job makes it
  // Repeat (back to New product for a name with none). Only on a new card (a Shade Card too), and Artwork changed
  // stays as the PM ticked it.
  const editingId = String((document.getElementById('f-editing-id') || {}).value || '');
  if (jobTypeTicksOnCard() && !editingId && p.key) {   // a Shade Card too - it can be a New product (owner, 2026-12-05)
    const had = (jobs || []).some(j => j && !j.is_shade_card && productOfName(j.name).key === p.key);
    const now = jobTypeFromForm();
    if (had && now === 'new_product') jobTypeSetTicks('repeat');
    else if (!had && now === 'repeat') jobTypeSetTicks('new_product');
  }
  // A New Job card (not Duplicate, not an existing job): the product's whole card - once per product picked.
  const modal = nameEl.closest('.modal');
  if (!editingId && p.key && modal && modal.dataset.newCard === '1' && modal.dataset.filledFrom !== p.key && !document.getElementById('f-group-job-id')) {
    const client = String((document.getElementById('f-client') || {}).value || '').trim();
    const src = (client && productLatestJob(p.key, { client })) || productLatestJob(p.key);
    if (src) { newCardFromProduct(src, p.key); return; }
  }
  productChecksAutofill(p.key);   // Artworks & Matter Approval / Shade Card as on the product
  if (!pm) return;
  const fill = (id, val) => { const el = document.getElementById(id); if (el && val && !String(el.value || '').trim()) { el.value = val; return true; } return false; };
  let n = 0;
  n += fill('f-client', pm.company);
  n += fill('f-jobcode', pm.code);
  n += fill('p-ctp-colors', pm.colors);
  if (fill('f-ups', pm.ups)) { n++; try { jobCartonQtySync(); } catch (e) { /* the carton qty fills on its own later */ } }
  // Inside Leaflet (owner, 2026-12-03): ticked when the product has it; a tick already there stays.
  const leafEl = document.getElementById('p-ctp-leaflet');
  const leaf = !!(pm.plate_colors && pm.plate_colors.__leaflet === true && leafEl && !leafEl.checked);
  if (leaf) { leafEl.checked = true; n++; }
  if (n) notify(`Filled from the product: ${[pm.company && 'company', pm.code && 'code', pm.colors && 'colors', pm.ups && 'UPS', leaf && 'inside leaflet'].filter(Boolean).join(', ')}`);
}
// A new card's Artworks & Matter Approval and Shade Card from its product (owner, 2026-12-25) - ticked where the product
// has them, a tick already there stays; never on an Artwork changed card (Design verifies) or an existing job.
function productChecksAutofill(key) {
  if (!key || String((document.getElementById('f-editing-id') || {}).value || '')) return;
  const c = productChecksOf(key);
  if (!c) return;
  const artwork = jobTypeFromForm() === 'design_change';   // Design's checks wait for Design; E-Leaflet still comes
  for (const [k, , id, design] of JOB_CHECK_BOXES) {
    const el = document.getElementById(id);
    if (el && c[k] && !(design && artwork)) el.checked = true;
  }
  checkPairsTidy();
}
async function saveProductRateInline(i, valueStr) {
  const g = __productGroupsCache[i];
  if (!g) return;
  const val = String(valueStr || '').trim();
  const rate = val === '' ? null : parseFloat(val);
  if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
    await alertDialog({ title: 'Enter a valid rate', kind: 'warn' });
    refilterProductsGrid();
    return;
  }
  showSaving(true);
  try {
    const existing = productRates.find(r => prodKey(r.product) === g.key);
    if (rate === null) {
      if (existing) await api('DELETE', `/api/product-rates/${existing.id}`);
    } else if (existing) {
      await api('PUT', `/api/product-rates/${existing.id}`, { product: g.name, rate });
    } else {
      await api('POST', '/api/product-rates', { product: g.name, rate });
    }
    await loadProductRates();
    refilterProductsGrid();
    notify('Product rate saved');
  } catch (e) { notify('Error: ' + e.message); refilterProductsGrid(); }
  showSaving(false);
}
// ── "+" — fold another product's jobs into this one ───────────────
// Adds a finance.product_aliases row (alias = the OTHER product's own
// name, canonical = this tile's name), so every job with that other name
// — past AND future — groups, prices, and suggests-rate as THIS product
// from now on. Candidates are index-based (not the raw name embedded in
// onclick) so a product name with an apostrophe can't break the markup.
let __addToProductCandidates = [];
let __addToProductTargetKey = '';
// How alike two product names are, 0..1 (owner, 2026-10-05: "show me the
// closest matching one"). Letter pairs (Dice) catch spelling / version
// differences ("xavor 50mg tab gop" vs "... gop v2"); shared words and the
// same first word (the brand) push the real variants to the top.
function productNameSimilarity(a, b) {
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const A = norm(a), B = norm(b);
  if (!A || !B) return 0;
  const pairs = s => { const m = new Map(); const t = s.replace(/ /g, ''); for (let k = 0; k < t.length - 1; k++) { const p = t.slice(k, k + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
  const pa = pairs(A), pb = pairs(B);
  let common = 0, na = 0, nb = 0;
  pa.forEach((n, p) => { na += n; common += Math.min(n, pb.get(p) || 0); });
  pb.forEach(n => { nb += n; });
  const dice = (na + nb) ? (2 * common) / (na + nb) : 0;
  const wa = new Set(A.split(' ')), wb = new Set(B.split(' '));
  let shared = 0; wa.forEach(w => { if (wb.has(w)) shared++; });
  const words = shared / (new Set([...wa, ...wb]).size || 1);
  const brand = A.split(' ')[0] === B.split(' ')[0] ? 1 : 0;
  return 0.5 * dice + 0.3 * words + 0.2 * brand;
}
function openAddToProductModal(i) {
  const target = __productGroupsCache[i];
  if (!target) return;
  __addToProductTargetKey = target.key;
  // Only products of the same company (owner, 2026-10-05) - a product with no
  // company on its jobs shows everything, as before - closest names first.
  const coKey = c => String(c || '').trim().toLowerCase();
  const targetCos = new Set([...target.companies].map(coKey).filter(Boolean));
  __addToProductCandidates = __productGroupsAll
    .filter(g => g.key !== target.key)
    .filter(g => !targetCos.size || [...g.companies].some(c => targetCos.has(coKey(c))))
    .map(g => ({ g, score: productNameSimilarity(target.name, g.name) }))
    .sort((x, y) => (y.score - x.score) || x.g.name.localeCompare(y.g.name))
    .map(x => x.g);
  const coNote = targetCos.size ? `Showing <b>${esc([...target.companies].sort().join(', '))}</b> products only, closest names first.` : 'Closest names first.';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:640px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <h2 style="margin:0;font-size:17px;">&plus; Add product to ${esc(target.name)}</h2>
      <button class="btn btn-sm" onclick="closeModal()" style="padding:2px 8px;font-size:14px;line-height:1;">&times;</button>
    </div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:12px;">Pick another product below to fold into <b>${esc(target.name)}</b> — every job with that name, past and future, will count as this product (and use its Rate) from now on.<div style="margin-top:4px;color:var(--text3);">${coNote}</div></div>
    <input id="add-to-product-search" class="filter" placeholder="Search product name..." style="width:100%;box-sizing:border-box;margin-bottom:10px;" oninput="filterAddToProductList()">
    <div id="add-to-product-list" style="max-height:50vh;overflow-y:auto;border:1px solid var(--border);border-radius:8px;">
      ${__addToProductCandidates.length ? __addToProductCandidates.map((g, ci) => `
        <div class="add-to-product-row" data-hay="${esc(g.name.toLowerCase())}" style="padding:8px 12px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div style="min-width:0;">
            <div style="font-size:13px;font-weight:600;color:var(--text);">${esc(g.name)}${g.type ? ` <span style="font-size:9px;font-weight:700;background:#eef2ff;color:#3730a3;padding:1px 5px;border-radius:999px;vertical-align:middle;">${esc(g.type)}</span>` : ''}</div>
            <div style="font-size:11px;color:var(--text2);">${esc([...g.companies].sort().join(', ')) || '&mdash;'} &middot; ${g.jobs.length} job${g.jobs.length===1?'':'s'}</div>
          </div>
          <button class="btn btn-sm btn-primary" onclick="addProductAlias(${ci})">Add</button>
        </div>`).join('') : `<div style="text-align:center;color:var(--text3);font-style:italic;padding:16px;">${targetCos.size ? 'No other products of this company to add.' : 'No other products to add.'}</div>`}
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button></div>
  </div>`);
}
function filterAddToProductList() {
  const q = (document.getElementById('add-to-product-search') || {}).value || '';
  const needle = q.trim().toLowerCase();
  document.querySelectorAll('.add-to-product-row').forEach(row => {
    const hay = row.getAttribute('data-hay') || '';
    row.style.display = (!needle || searchMatch(hay, needle)) ? '' : 'none';
  });
}
async function addProductAlias(ci) {
  const g = __addToProductCandidates[ci];
  const target = __productGroupsAll.find(x => x.key === __addToProductTargetKey);
  if (!g || !target) return;
  showSaving(true);
  try {
    await api('POST', '/api/product-aliases', { alias: g.key, canonical: target.name });
    await loadProductAliases();
    closeModal();
    renderProductsTab();
    notify(`Added — "${g.name}" now folds into "${target.name}"`);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// Every shipment across every job sharing this product name, newest
// first. Job number opens that job's own card (jumping back to Jobs).
function openProductHistoryModal(i) {
  const g = __productGroupsCache[i];
  if (!g) return;
  const canEdit = hasPerm('job_btn_pricing', 'yes');   // per-job Rate / Sale Tax edits in the history, saved via /pricing
  // The product's own standard Rate (top of the tile) — a shipment whose
  // job rate was edited away from this reads amber/yellow below, so an
  // override is obvious at a glance against the rest of the history.
  const rateRow = productRates.find(r => prodKey(r.product) === g.key);
  const defaultRate = rateRow ? Number(rateRow.rate) : null;
  const rows = [];
  for (const j of g.jobs) {
    const list = Array.isArray(j.deliveries) ? j.deliveries : [];
    list.forEach((d, di) => {
      const { rate, tax: taxPct, override: overridden } = shipmentPricing(j, d);
      const cartons = parseFloat(d && d.cartons) || 0;
      rows.push({
        jobId: j.id, di, client: j.client || '', date: (d && d.date) || '',
        po: (d && d.po_no) || '', fbr: (d && d.fbr_no) || '',
        invoice: deliveryChallanText(d), cartons, rate, taxPct, overridden,
      });
    });
  }
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const body = rows.length ? rows.map(r => {
    const rateStyle = r.overridden ? 'color:#ca8a04;font-weight:700;' : '';
    const rateCell = canEdit
      ? `<input type="number" min="0" step="any" value="${r.rate != null ? esc(String(r.rate)) : ''}" placeholder="&mdash;" onchange="saveDeliveryEntryField(${r.jobId}, ${r.di}, 'rate', this.value)" style="width:70px;padding:3px 5px;border:1px solid var(--border);border-radius:5px;text-align:right;${rateStyle}">`
      : `<span style="${rateStyle}" title="${r.overridden ? 'Edited away from this product\'s standard rate (' + fmtRate(defaultRate) + ')' : ''}">${r.rate != null ? fmtRate(r.rate) : '&mdash;'}</span>`;
    const taxCell = canEdit
      ? `<input type="number" min="0" step="any" value="${esc(String(r.taxPct))}" onchange="saveDeliveryEntryField(${r.jobId}, ${r.di}, 'tax_pct', this.value)" style="width:55px;padding:3px 5px;border:1px solid var(--border);border-radius:5px;text-align:right;">`
      : `${esc(String(r.taxPct))}%`;
    return `<tr>
    <td style="padding:6px 8px;">${esc(r.date)}</td>
    <td style="padding:6px 8px;"><a href="#" onclick="event.preventDefault(); openJobFromProductHistory(${r.jobId}, ${i});">E-${r.jobId}</a></td>
    <td style="padding:6px 8px;">${esc(r.client)}</td>
    <td style="padding:6px 8px;">${esc(r.po)}</td>
    <td style="padding:6px 8px;">${esc(r.fbr)}</td>
    <td style="padding:6px 8px;">${esc(r.invoice)}</td>
    <td style="text-align:right;padding:6px 8px;">${r.cartons.toLocaleString()}</td>
    <td style="text-align:right;padding:6px 8px;">${rateCell}</td>
    <td style="text-align:right;padding:6px 8px;">${taxCell}</td>
    <td style="text-align:right;padding:6px 8px;">${r.rate != null ? fmtRate(r.cartons * r.rate) : '&mdash;'}</td>
  </tr>`;
  }).join('') : `<tr><td colspan="10" style="text-align:center;color:var(--text3);font-style:italic;padding:16px;">No shipments recorded yet.</td></tr>`;
  // Every JOB of this product too - not only the shipped ones (owner,
  // 2026-10-09): number, date, PO, quantities and where it is now.
  const num = v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0;
  const status = j => {
    if (isDone(j)) return 'Delivered';
    if (isBlocked(j)) return 'Blocked';
    if (isInDesign(j)) return 'Design';
    if (isNewJob(j)) return 'New Job';
    if (isCtpQueue(j)) return ctpAwaitingStock(j) ? 'CTP · Pending Stock' : 'CTP';
    if (j.issuance_status === 'pending') return 'Pending Stock';
    if (isPartialDelivery(j)) return 'Partly delivered';
    return STAGES[j.stage_index || 0] || '—';
  };
  const jobRows = [...g.jobs].sort((a, b) => b.id - a.id).map(j => {
    const shipped = totalDeliveredCartons(j);
    return `<tr>
    <td style="padding:6px 8px;"><a href="#" onclick="event.preventDefault(); openJobFromProductHistory(${j.id}, ${i});">E-${j.id}</a></td>
    <td style="padding:6px 8px;">${esc(j.dateissued || '')}</td>
    <td style="padding:6px 8px;">${esc(j.client || '')}</td>
    <td style="padding:6px 8px;">${esc(j.ref || '')}</td>
    <td style="padding:6px 8px;">${esc(j.jobcode || '')}</td>
    <td style="text-align:right;padding:6px 8px;">${num(j.qty) ? num(j.qty).toLocaleString() : '&mdash;'}</td>
    <td style="text-align:right;padding:6px 8px;">${num(j.cartonqty) ? num(j.cartonqty).toLocaleString() : '&mdash;'}</td>
    <td style="text-align:right;padding:6px 8px;">${shipped ? shipped.toLocaleString() : '&mdash;'}</td>
    <td style="padding:6px 8px;">${esc(status(j))}</td>
  </tr>`;
  }).join('');
  const th = a => `<th style="text-align:${a};padding:6px 8px;">`;
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:960px;">
    <h2 style="margin:0 0 4px;">${esc(g.name)}</h2>
    <div style="max-height:62vh;overflow:auto;">
    <div style="font-weight:700;font-size:13px;margin:4px 0 6px;">Jobs (${g.jobs.length})</div>
    <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px;">
      <thead><tr style="background:#f3f4f6;">${th('left')}Job</th>${th('left')}Date</th>${th('left')}Company</th>${th('left')}PO No.</th>${th('left')}Item Code</th>${th('right')}PO Qty</th>${th('right')}Printed UC Qty</th>${th('right')}Delivered</th>${th('left')}Status</th></tr></thead>
      <tbody>${jobRows}</tbody>
    </table>
    <div style="font-weight:700;font-size:13px;margin:4px 0 2px;">Shipments (${rows.length})</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Every shipment across every job with this product name.${defaultRate !== null ? ' <span style="color:#ca8a04;font-weight:700;">Yellow</span> rate = this shipment was priced differently from the product\'s standard rate when it was recorded.' : ''}${canEdit ? ' Rate/Sale Tax % are editable per shipment — a change applies to that shipment only.' : ''}</div>
    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead><tr style="background:#f3f4f6;">
        <th style="text-align:left;padding:6px 8px;">Date</th>
        <th style="text-align:left;padding:6px 8px;">Job</th>
        <th style="text-align:left;padding:6px 8px;">Company</th>
        <th style="text-align:left;padding:6px 8px;">PO No.</th>
        <th style="text-align:left;padding:6px 8px;">E-FBR No.</th>
        <th style="text-align:left;padding:6px 8px;">Invoice No.</th>
        <th style="text-align:right;padding:6px 8px;">Cartons</th>
        <th style="text-align:right;padding:6px 8px;">Rate</th>
        <th style="text-align:right;padding:6px 8px;">Sale Tax %</th>
        <th style="text-align:right;padding:6px 8px;">Revenue</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>
  </div>`);
}
// Save a job's Rate/Sale Tax % from an editable row (Product Rate tab's
// history modal, or the Sale Report table) via the same PATCH the old
// standalone Pricing box used to call. Re-renders whichever view called
// it — reopening the history modal at its (possibly shifted, since
// editing a rate re-sorts tiles by revenue) new index for this product.
async function saveHistoryPricing(jobId, groupKey, field, valueStr) {
  const job = jobs.find(j => j.id === jobId);
  if (!job) return;
  const val = parseFloat(valueStr);
  if (!Number.isFinite(val) || val < 0) { await alertDialog({ title: 'Enter a valid number', kind: 'warn' }); return; }
  const curRate = (job.rate !== null && job.rate !== undefined && job.rate !== '') ? Number(job.rate) : (effectiveRate(job) ? effectiveRate(job).value : null);
  const curTax  = (job.tax_pct !== null && job.tax_pct !== undefined && job.tax_pct !== '') ? Number(job.tax_pct) : 18;
  const rate    = field === 'rate' ? val : curRate;
  const taxPct  = field === 'tax'  ? val : curTax;
  showSaving(true);
  try {
    const updated = await api('PATCH', `/api/jobs/${jobId}/pricing`, { rate, tax_pct: taxPct });
    const ix = jobs.findIndex(x => x.id === jobId);
    if (ix >= 0) jobs[ix] = updated;
    notify('Pricing updated');
    if (document.querySelector('.job-edit-modal')) {
      const place = captureJobEditPlace();
      render();
      setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
    }
    if (document.getElementById('products-grid')) {
      renderProductsTab();
      const idx = __productGroupsCache.findIndex(g => g.key === groupKey);
      if (idx >= 0) openProductHistoryModal(idx); else closeModal();
    }
    if (document.getElementById('sr-content')) renderSaleReport();
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}

