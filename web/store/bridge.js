// ── Store tab (moved from the ERP, owner 2026-11-24) ──
// The ERP's store page (public/store/index.html) shown here the way the ERP shows it: one section at a time -
// Inks & Consumables or the Parts Store - each the section's Access Register row. The page talks to /api/store/*.
let storeSection = null;
const STORE_SECTIONS = [
  { id: 'consumables', label: 'Inks & Consumables', row: 'store_sec_consumables', icon: '' },
  { id: 'machinery', label: 'Parts Store', row: 'store_sec_machinery', icon: '' },
];
function storeSectionsAllowed() { return STORE_SECTIONS.filter(s => isSuperAdmin() || hasPerm(s.row, 'view')); }
function enterStore(section) {
  const root = document.getElementById('store-root'); if (!root) return;
  const allowed = storeSectionsAllowed();
  if (!allowed.length) { root.innerHTML = '<div style="padding:24px;color:var(--text3);">No Store section is open for your role.</div>'; return; }
  if (section && allowed.some(s => s.id === section)) storeSection = section;
  if (!storeSection || !allowed.some(s => s.id === storeSection)) storeSection = allowed[0].id;
  try { localStorage.setItem('storeSection', storeSection); } catch (e) {}
  const v = encodeURIComponent(document.documentElement.dataset.build || String(Date.now()).slice(0, 7));
  const src = `/store/index.html?module=${storeSection}&v=${v}`;
  // The move from the ERP is done (owner, 2026-11-24): the Check against ERP / Copy from ERP / ✓ Cartons buttons are gone.
  const erpBtns = '';
  const tabs = (allowed.length > 1 || erpBtns) ? `<div class="store-subtabs">${allowed.length > 1 ? allowed.map(s => `<button type="button" class="btn btn-sm${s.id === storeSection ? ' is-on' : ''}" data-sec="${s.id}" onclick="enterStore('${s.id}')">${esc(s.label)}</button>`).join('') : ''}${erpBtns}</div>` : '';
  // Each section's page stays open once loaded (owner, 2026-11-24: "the store is so slow"): coming back to the Store
  // tab, or switching Inks & Consumables <-> Parts Store, just shows it again - no reload.
  if (!root.querySelector('.store-frames')) root.innerHTML = `${tabs}<div class="store-frames"></div>`;
  root.querySelectorAll('.store-subtabs .btn[data-sec]').forEach(b => b.classList.toggle('is-on', b.dataset.sec === storeSection));
  const box = root.querySelector('.store-frames');
  let frame = document.getElementById('store-frame-' + storeSection);
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = 'store-frame-' + storeSection;
    frame.className = 'store-frame';
    frame.dataset.section = storeSection;
    frame.title = 'Store';
    frame.src = src;
    frame.style.cssText = 'width:100%;border:0;display:block;background:#f5f5f3;';
    box.appendChild(frame);
  }
  box.querySelectorAll('iframe.store-frame').forEach(f => { f.style.display = f === frame ? 'block' : 'none'; });
  storeFrameFit();
}
// The open section's page / the page a message came from.
function storeActiveFrame() { return document.getElementById('store-frame-' + storeSection); }
function storeFrameOf(win) { return [...document.querySelectorAll('iframe.store-frame')].find(f => f.contentWindow === win) || null; }
// Copy the whole ERP store here (same ids; what is here is replaced), or only compare - then every item is checked
// against the ERP: quantity, entries, in, out and each batch.
async function storeErpCopy(checkOnly) {
  if (!checkOnly) {
    const ok = await confirmDialog({ title: 'Copy the whole Store from the ERP?', danger: true, confirmText: 'Copy from ERP',
      message: 'Every item, stock in / out (with date, person, batch, P.O. / Invoice), order, category, machine and Issued To name comes from the ERP with the same numbers.\n\nWhat is in this Store now is REPLACED by the ERP\'s (until the switch the ERP is the real store). The ERP itself is only read - nothing there changes.\n\nThen every item is checked against the ERP.' });
    if (!ok) return;
  }
  showSaving(true);
  let r;
  try { r = await api('POST', '/api/store/erp-copy', { check_only: !!checkOnly }); }
  catch (e) { showSaving(false); await alertDialog({ title: checkOnly ? 'Check failed' : 'Copy failed', message: e.message, kind: 'error' }); return; }
  // The photos come here too (owner, 2026-11-24), a batch at a time until none is left on the ERP's link.
  let photos = null;
  if (!checkOnly) {
    photos = { copied: 0, reused: 0, failed: [] };
    for (let k = 0; k < 60; k++) {
      let p;
      try { p = await api('POST', '/api/store/erp-photos'); } catch (e) { photos.error = e.message; break; }
      photos.copied += p.copied; photos.reused += p.reused; photos.failed = p.failed || [];
      notify(`Photos: ${photos.copied + photos.reused} brought over${p.left ? ` - ${p.left} to go` : ''}`);
      if (!p.left || !(p.copied + p.reused)) break;
    }
  }
  showSaving(false);
  const copied = r.copied ? Object.entries(r.copied).map(([k, v]) => `${k}: ${Number(v).toLocaleString()}`).join(' · ') : '';
  const list = (r.diffs || []).map(d => `<tr><td style="padding:4px 8px;font-weight:700;">${esc(d.item)}</td><td style="padding:4px 8px;color:#b91c1c;">${esc(d.what)}</td></tr>`).join('');
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:760px;">
    <h2>${checkOnly ? '&#10003; Checked against the ERP' : '&#8681; Copied from the ERP'}</h2>
    ${copied ? `<div style="font-size:12.5px;color:var(--text2);margin-bottom:8px;">${esc(copied)}</div>` : ''}
    ${photos ? `<div style="font-size:13px;font-weight:700;margin-bottom:8px;color:${photos.error || photos.failed.length ? '#b45309' : '#166534'};">Photos: ${photos.copied + photos.reused} brought into this app${photos.failed.length ? ` · ${photos.failed.length} could not be fetched (they still show from the ERP's link)` : ''}${photos.error ? ' · stopped: ' + esc(photos.error) : ''}</div>` : ''}
    <div style="font-size:15px;font-weight:800;margin:6px 0 10px;color:${r.diffCount ? '#b91c1c' : '#166534'};">${Number(r.items).toLocaleString()} items - ${r.diffCount ? r.diffCount + ' do not match the ERP' : 'every item matches the ERP (quantity, entries, in, out, each batch)'}</div>
    ${list ? `<div class="report-scroll-wrap" style="max-height:50vh;"><table class="ss-table" style="width:100%;font-size:12.5px;border-collapse:collapse;"><thead><tr><th style="text-align:left;padding:6px 8px;">Item</th><th style="text-align:left;padding:6px 8px;">Difference</th></tr></thead><tbody>${list}</tbody></table></div>${r.diffCount > (r.diffs || []).length ? `<div style="font-size:12px;color:var(--text2);margin-top:6px;">First ${(r.diffs || []).length} shown.</div>` : ''}` : ''}
    ${Array.isArray(r.tables) ? `<div style="font-weight:800;margin:12px 0 4px;">Every row and column, table by table</div>
      <table class="ss-table" style="width:100%;font-size:12.5px;border-collapse:collapse;"><thead><tr><th style="text-align:left;padding:5px 8px;">Table</th><th style="text-align:right;padding:5px 8px;">ERP rows</th><th style="text-align:right;padding:5px 8px;">Here</th><th style="text-align:left;padding:5px 8px;"></th></tr></thead><tbody>
      ${r.tables.map(t => `<tr><td style="padding:4px 8px;">${esc({ categories: 'Categories', machines: 'Machines', store_recipients: 'Issued To names', parts: 'Items', store_orders: 'Orders', transactions: 'Stock In / Out entries', store_ledger_ignores: 'Ignored warnings', store_dropdown_hidden: 'Hidden dropdown names' }[t.table] || t.table)}</td><td style="padding:4px 8px;text-align:right;">${t.erp.toLocaleString()}</td><td style="padding:4px 8px;text-align:right;">${t.here.toLocaleString()}</td><td style="padding:4px 8px;font-weight:800;color:${t.match ? '#166534' : '#b91c1c'};">${t.match ? '&#10003; identical' : '&#10007; differs'}</td></tr>`).join('')}</tbody></table>` : ''}
    <div class="modal-actions"><button class="btn btn-primary" onclick="closeModal()">OK</button></div></div>`);
  if (!checkOnly) document.querySelectorAll('iframe.store-frame').forEach(f => { try { f.contentWindow.location.reload(); } catch (e) {} });
}
// Carton Shippers and CTCP Plates keep their own windows (owner, 2026-11-24): the Store page hands their buttons here -
// a carton's + Stock / − Stock / Edit / Delete open the carton Stock In / Issue (E-Job, Manual Job, Other) / type / delete,
// a CTCP plate's − Stock opens the plate Use (reason, job, plates, damaged by).
// Every Carton Shipper in the Store, checked: its quantity and its number of entries against the carton system.
async function storeCartonCheck() {
  showSaving(true);
  let r;
  try { r = await api('POST', '/api/cartons/store-sync'); } catch (e) { showSaving(false); await alertDialog({ title: 'Carton check failed', message: e.message, kind: 'error' }); return; }
  showSaving(false);
  const bad = r.types.filter(t => !t.match);
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:760px;">
    <h2>&#10003; Carton Shippers in the Store</h2>
    <div style="font-size:15px;font-weight:800;margin:6px 0 10px;color:${bad.length ? '#b91c1c' : '#166534'};">${r.types.length} carton types - ${bad.length ? bad.length + ' do not match' : 'every one matches (quantity and entries)'}</div>
    <div class="report-scroll-wrap" style="max-height:55vh;"><table class="ss-table" style="width:100%;font-size:12.5px;border-collapse:collapse;"><thead><tr><th style="text-align:left;padding:5px 8px;">Carton type</th><th style="text-align:right;padding:5px 8px;">Carton stock</th><th style="text-align:right;padding:5px 8px;">Store qty</th><th style="text-align:right;padding:5px 8px;">Entries</th><th style="text-align:right;padding:5px 8px;">In the Store</th><th></th></tr></thead><tbody>
    ${r.types.map(t => `<tr><td style="padding:4px 8px;">${esc(t.name)}${t.deleted ? ' <span style="color:var(--text3);">(deleted - in the Trash)</span>' : ''}</td><td style="padding:4px 8px;text-align:right;">${Number(t.balance).toLocaleString()}</td><td style="padding:4px 8px;text-align:right;">${t.store_qty == null ? '—' : Number(t.store_qty).toLocaleString()}</td><td style="padding:4px 8px;text-align:right;">${t.carton_entries}</td><td style="padding:4px 8px;text-align:right;">${t.store_entries}</td><td style="padding:4px 8px;font-weight:800;color:${t.match ? '#166534' : '#b91c1c'};">${t.match ? '&#10003;' : '&#10007;'}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="modal-actions"><button class="btn btn-primary" onclick="closeModal()">OK</button></div></div>`);
  storeFrameReload();
}
function storeFrameReload() {
  // Every open section (a carton / plate change shows in both), reloading its data in place.
  document.querySelectorAll('iframe.store-frame').forEach(f => { try { f.contentWindow.postMessage({ type: 'store-reload' }, location.origin); } catch (e) {} });
}
window.addEventListener('message', async event => {
  const f = storeFrameOf(event.source);
  if (!f || event.origin !== location.origin) return;
  const m = event.data;
  if (!m || m.type !== 'store-special') return;
  if (m.kind === 'carton') {
    await loadCartons();
    const typeId = Number(m.cartonTypeId) || null;
    const t = typeId ? cartonTypeById(typeId) : null;
    if (!t) { await alertDialog({ title: 'Carton type not found', message: 'Refresh the page and try again.', kind: 'warn' }); return; }
    if (m.action === 'in') return openCartonStockIn(t.id);
    if (m.action === 'out') { await loadCartonPeople(); return openCartonIssue(t.id); }
    if (m.action === 'edit') return openCartonTypeModal(t.id);
    if (m.action === 'delete') return deleteCartonType(t.id);
  }
  if (m.kind === 'plate' && m.action === 'out') {
    try { plateSizesCache = await api('GET', '/api/plates/sizes'); } catch (e) { notify('Error: ' + e.message); return; }
    const z = plateSizesCache.find(x => Number(x.store_part_id) === Number(m.partId));
    if (!z) { await alertDialog({ title: 'Plate not found', message: 'Refresh the page and try again.', kind: 'warn' }); return; }
    return plateUseForm(z.id);
  }
});
// The store page fills the rest of the window (it has its own sidebar and scrolling).
function storeFrameFit() {
  const f = storeActiveFrame(); if (!f) return;
  const top = f.getBoundingClientRect().top + window.scrollY;   // from the page's top, or a scrolled page grew a second scroll bar
  const h = Math.max(420, Math.floor(window.innerHeight - top)) + 'px';
  if (f.style.height !== h) f.style.height = h;
}
window.addEventListener('resize', () => { if (typeof mode !== 'undefined' && mode === 'store') storeFrameFit(); });
try { const s = localStorage.getItem('storeSection'); if (s) storeSection = s; } catch (e) {}

// Excel from the store page (as the ERP): it sends the rows here, this writes the .xlsx with the letterhead and the
// report code (Issuance: STR/QR/008/B Inks & Consumables, STR/QR/008/A Parts Store).
let _excelJsP = null;
function storeLoadExcelJs() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (!_excelJsP) _excelJsP = new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
    s.onload = () => window.ExcelJS ? ok(window.ExcelJS) : bad(new Error('Excel library did not load'));
    s.onerror = () => { _excelJsP = null; bad(new Error('Could not load the Excel library - check the internet and retry.')); };
    document.head.appendChild(s);
  });
  return _excelJsP;
}
function storeReportLetterhead(from, to) {
  const dd = d => String(d).split('-').reverse().join('/');
  const date = from && to ? (from === to ? dd(from) : dd(from) + ' to ' + dd(to)) : from ? 'From ' + dd(from) : to ? 'Through ' + dd(to) : 'All dates';
  return { date, logoUrl: '/logo-urdu.png', company: { name: 'SUPREME ART PRIVATE LIMITED' } };
}
async function storeAddStyledSheet(wb, spec) {
  const THIN = { style: 'thin', color: { argb: 'FFDDDDDD' } };
  const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
  const nCols = spec.headers.length;
  const headerRow = spec.letterhead ? 4 : 2;
  const lastHeaderRow = headerRow + (spec.headerGroups && spec.headerGroups.length ? 1 : 0);
  const freeze = spec.freezeCols == null ? 2 : spec.freezeCols;
  const ws = wb.addWorksheet(String(spec.sheetName).slice(0, 31), {
    views: [{ state: 'frozen', xSplit: freeze, ySplit: lastHeaderRow }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  if (!spec.letterhead) {
    ws.mergeCells(1, 1, 1, nCols);
    const title = ws.getCell(1, 1);
    title.value = spec.title;
    title.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA32D2D' } };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 22;
  } else {
    const h = spec.letterhead;
    const merge = (row, start, end, value) => {
      ws.mergeCells(row, start, row, end);
      const c = ws.getCell(row, start);
      c.value = value; c.font = { name: 'Times New Roman', size: 12 };
      c.alignment = { vertical: 'middle', wrapText: true }; c.border = BORDER;
      return c;
    };
    ws.mergeCells(1, 1, 2, 1);
    if (nCols >= 5) {
      const side = Math.max(1, Math.floor((nCols - 1) / 4));
      const leftEnd = 1 + side, rightStart = nCols - side + 1;
      [merge(3, 2, leftEnd, h.code || ''), merge(3, leftEnd + 1, rightStart - 1, 'Date: ' + h.date), merge(3, rightStart, nCols, h.issue ? 'Issue Status: ' + h.issue : '')]
        .forEach(c => { c.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true }; });
    } else {
      const c = merge(3, 2, nCols, [h.code, 'Date: ' + h.date, h.issue ? 'Issue Status: ' + h.issue : ''].filter(Boolean).join('  |  '));
      c.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
    }
    ws.getRow(1).height = 29;
    const logoName = ws.getCell(3, 1);
    logoName.value = h.company.name;
    logoName.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFA32D2D' } };
    logoName.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
    ws.getRow(2).height = 29;
    ws.getRow(3).height = 20;
    const r = await fetch(h.logoUrl);
    if (!r.ok) throw new Error('Unable to load the company logo. Please retry the export.');
    const blob = await r.blob();
    const base64 = await new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = bad; fr.readAsDataURL(blob); });
    const imageId = wb.addImage({ base64, extension: 'png' });
    const colPx = ((spec.colWidths && spec.colWidths[0]) || 14) * 7 + 5;
    const logoW = Math.min(135, colPx - 12);
    ws.addImage(imageId, { tl: { col: (colPx - logoW) / (2 * colPx), row: 0.14 }, ext: { width: logoW, height: Math.round(logoW * 292 / 600) } });
    ws.mergeCells(1, 2, 2, nCols);
    const title = ws.getCell(1, 2);
    title.value = spec.title;
    title.font = { name: 'Times New Roman', size: 16, bold: true, color: { argb: 'FFA32D2D' } };
    title.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let row = 1; row <= 3; row++) for (let col = 1; col <= nCols; col++) ws.getCell(row, col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EEE4' } };
    ws.pageSetup.paperSize = 9; ws.pageSetup.printTitlesRow = '1:4';
    ws.headerFooter.oddFooter = '&L' + h.company.name + '&RPage &P of &N';
  }
  const header = ws.getRow(headerRow);
  spec.headers.forEach((t, i) => {
    const c = header.getCell(i + 1);
    c.value = t; c.font = { bold: true, size: 11 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EEE4' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = BORDER;
  });
  header.height = 26;
  if (spec.headerGroups && spec.headerGroups.length) {
    const grouped = new Set();
    spec.headers.forEach((t, i) => { const c = ws.getCell(lastHeaderRow, i + 1); c.value = t; c.style = { ...header.getCell(i + 1).style }; });
    for (const g of spec.headerGroups) {
      ws.mergeCells(headerRow, g.start + 1, headerRow, g.start + g.span);
      ws.getCell(headerRow, g.start + 1).value = g.label;
      for (let i = g.start; i < g.start + g.span; i++) grouped.add(i);
    }
    spec.headers.forEach((_, i) => { if (!grouped.has(i)) ws.mergeCells(headerRow, i + 1, lastHeaderRow, i + 1); });
    header.height = 36; ws.getRow(lastHeaderRow).height = 22;
    ws.pageSetup.printTitlesRow = '1:' + lastHeaderRow;
  }
  for (const row of spec.rows) {
    const r = ws.addRow(row);
    r.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = BORDER;
      cell.alignment = { horizontal: col <= 2 || (spec.leftCols && spec.leftCols.includes(col - 1)) ? 'left' : 'center', vertical: 'top', wrapText: true };
      cell.font = { size: 10 };
      if (spec.headerGroups && spec.headerGroups.length && typeof cell.value === 'number') {
        cell.numFmt = '#,##0.######';
        const label = spec.headers[col - 1];
        if (label === 'In') cell.font = { size: 10, color: { argb: 'FF15803D' } };
        if (label === 'Out' || label === 'Total out') cell.font = { size: 10, color: { argb: 'FFA32D2D' } };
      }
    });
  }
  ws.columns.forEach((col, i) => {
    if (spec.colWidths) col.width = spec.colWidths[i] == null ? 12 : spec.colWidths[i];
    else col.width = i === 0 ? 14 : i === 1 ? 22 : 11;
  });
  if (spec.letterhead) {
    if (!(spec.headerGroups && spec.headerGroups.length)) ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + spec.rows.length, column: nCols } };
    ws.pageSetup.printArea = 'A1:' + ws.getColumn(nCols).letter + ws.rowCount;
  }
  return ws;
}
window.addEventListener('message', async event => {
  const f = storeFrameOf(event.source);
  if (!f || event.origin !== location.origin) return;
  const m = event.data;
  if (!m || m.type !== 'store-excel-export') return;
  try {
    const ExcelJS = await storeLoadExcelJs();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Supreme Art Job Tracker'; wb.created = new Date();
    const mod = f.dataset.section || storeSection || 'consumables';
    const code = m.section === 'issuance' ? (mod === 'consumables' ? 'STR/QR/008/B' : 'STR/QR/008/A') : undefined;
    await storeAddStyledSheet(wb, {
      sheetName: String(m.title || 'Store').slice(0, 31), title: m.title, headers: m.headers || [], rows: m.rows || [],
      freezeCols: m.headerGroups ? 3 : 1, headerGroups: m.headerGroups, colWidths: m.colWidths,
      letterhead: { ...storeReportLetterhead(m.from || '', m.to || ''), code, issue: m.headerGroups ? '01' : undefined },
    });
    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url; a.download = String(m.filename || 'Store').endsWith('.xlsx') ? m.filename : (m.filename || 'Store') + '.xlsx';
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    f.contentWindow.postMessage({ type: 'store-excel-result', ok: true }, event.origin);
  } catch (e) {
    f.contentWindow.postMessage({ type: 'store-excel-result', ok: false, error: (e && e.message) || 'Export failed. Please retry.' }, event.origin);
  }
});

