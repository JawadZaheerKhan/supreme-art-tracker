// ── Cost Settings: the Guide's screen. Each rate saves the moment it changes. ──
function _crEntriesForCategory(prefix) {
  const out = [];
  for (const [key, val] of _costRates.entries()) {
    if (key.startsWith(prefix + ':')) out.push({ key, label: val.label || key.slice(prefix.length + 1) });
  }
  return out.sort((a, b) => String(a.label).localeCompare(String(b.label)));
}
const COST_RATE_STYLE = 'width:88px;text-align:right;padding:6px 8px;font-size:13px;border:1px solid var(--border2);border-radius:6px;background:var(--bg);color:var(--text);';
const COST_PER_STYLE = 'width:64px;text-align:right;padding:6px 8px;font-size:13px;border:1px solid var(--border2);border-radius:6px;background:#fef3e2;color:var(--text);';
function costRateCells(key, unitWord, canEdit, withGst) {
  const e = _costRates.get(key);
  const dis = canEdit ? '' : ' disabled';
  const eff = _crEffRate(e);
  const fmt4 = n => n ? n.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : '—';
  return `<td style="padding:6px 10px;text-align:right;"><input type="number" step="0.01" min="0" value="${e ? e.rate : ''}" placeholder="0" class="hg-cs-rate" data-ck="${esc(key)}:rate" onchange="costSaveRow(this)" style="${COST_RATE_STYLE}"${dis}></td>
    <td style="padding:6px 10px;text-align:right;white-space:nowrap;"><input type="number" step="0.01" min="0.01" value="${(e && e.per_qty) || 1}" placeholder="1" class="hg-cs-per" data-ck="${esc(key)}:per" onchange="costSaveRow(this)" style="${COST_PER_STYLE}"${dis}>${withGst ? `
      <select class="hg-cs-unit" data-ck="${esc(key)}:unit" onchange="costSaveRow(this)" title="Priced per kg or per packet (ream)" style="margin-left:4px;padding:5px 4px;border:1px solid var(--border);border-radius:6px;font-size:12px;"${dis}>
        <option value="rs_per_kg"${e && e.unit === 'rs_per_packet' ? '' : ' selected'}>kg</option>
        <option value="rs_per_packet"${e && e.unit === 'rs_per_packet' ? ' selected' : ''}>packet</option>
      </select>` : ''}</td>
    <td style="padding:6px 10px;text-align:right;color:var(--text2);font-variant-numeric:tabular-nums;" class="hg-cs-eff">${fmt4(eff)}</td>${withGst ? `
    <td style="padding:6px 10px;text-align:right;"><input type="number" step="0.01" min="0" max="100" value="${e && Number(e.gst_pct) ? Number(e.gst_pct) : ''}" placeholder="0" class="hg-cs-gst" data-ck="${esc(key)}:gst" onchange="costSaveRow(this)" style="${COST_RATE_STYLE};width:64px;"${dis}></td>
    <td style="padding:6px 10px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;" class="hg-cs-net">${fmt4(_crNetRate(e))}</td>` : ''}`;
}
function costSettingsSection(o, canEdit) {
  const rows = o.rows || [];
  return `
    <div style="margin-top:22px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px;">
        <h3 style="margin:0;font-size:14px;color:var(--text2);letter-spacing:0.06em;text-transform:uppercase;">${o.title} &mdash; Rate per <span style="color:var(--brand);">${o.unit}</span></h3>
        ${canEdit ? `<button class="btn btn-sm" onclick="costAddEntry('${o.category}', '${o.addTitle}', '${o.addHint}', '${o.unit}')">&plus; Add</button>` : ''}
      </div>
      ${o.blurb ? `<div style="font-size:11px;color:var(--text2);margin-bottom:8px;">${o.blurb}</div>` : ''}
      <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;">
        <table style="width:100%;font-size:13px;border-collapse:collapse;">
          <thead style="background:var(--bg2);"><tr>
            <th style="text-align:left;padding:8px 10px;">${o.columnLabel}</th>
            <th style="text-align:right;padding:8px 10px;">Rate (Rs)</th>
            <th style="text-align:right;padding:8px 10px;">Per (${o.unit}s)</th>
            <th style="text-align:right;padding:8px 10px;color:var(--text2);font-weight:500;">= Rs / ${o.unit}</th>
          </tr></thead>
          <tbody>
            ${rows.length ? rows.map(r => `<tr style="border-top:1px solid var(--border);" data-key="${esc(r.key)}" data-cat="${o.category}" data-label="${esc(r.label)}" data-unit="rs_per_${o.unit}">
              <td style="padding:6px 10px;">${esc(r.label)}</td>${costRateCells(r.key, o.unit, canEdit)}</tr>`).join('')
            : `<tr><td colspan="4" style="text-align:center;padding:14px;color:var(--text2);font-style:italic;font-size:12px;">Nothing here yet &mdash; click <b>&plus; Add</b> to create the first row.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
}
function openCostSettings() {
  const canEdit = hasPerm('rpt_cost_settings', 'yes');
  const paperRows = _crUniquePaperTuples(inventoryAll.filter(i => !i.deleted_at));
  const seen = new Set(), coatingRows = [];
  for (const c of [...PRINT_COATINGS_ROW1, ...PRINT_COATINGS_ROW2]) { const k = _crCoatingKey(c); if (!seen.has(k)) { seen.add(k); coatingRows.push({ label: c, key: k }); } }
  for (const r of _crEntriesForCategory('coating')) if (!seen.has(r.key)) { seen.add(r.key); coatingRows.push(r); }
  coatingRows.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  const dis = canEdit ? '' : ' disabled';
  openModal(`<div class="modal" onclick="event.stopPropagation()" style="max-width:900px;">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
      <h2 style="margin:0;font-size:17px;">Cost Settings</h2>
      <button class="btn btn-sm" onclick="closeModal()" style="padding:2px 8px;font-size:14px;line-height:1;" title="Close">&times;</button>
    </div>
    <div style="font-size:11px;color:var(--text2);margin-bottom:14px;line-height:1.5;">
      Enter the <b>Rate</b> and <b>Per (qty)</b> the way your vendor prices it &mdash; e.g. <i>Rs 3000 per 100 kg</i>
      goes as Rate=<b>3000</b>, Per=<b>100</b> (effective 30 Rs/kg). Blank Rate counts as zero.
      Cost Report &rarr; Board Cost (at the board's Net Rs / kg, GST included) + Coating Cost columns read from here.
    </div>
    <div style="margin-bottom:22px;">
      <h3 style="margin:0 0 8px;font-size:14px;color:var(--text2);letter-spacing:0.06em;text-transform:uppercase;">Board / Paper &mdash; Rate per <span style="color:var(--brand);">kg or packet</span></h3>
      <div style="font-size:11px;color:var(--text2);margin-bottom:8px;">
        ${paperRows.length ? `Each paper type + brand: its rate applies to all its batches. The green count under the brand is how many batches it has - click it to open them, newest first (green: still in stock, red: empty). Type a rate on a batch to change just that batch; clear it and the batch takes the paper rate again. Pick kg or packet (ream) for how the vendor prices it. ${paperRows.length} from Inventory.` : 'No inventory rows yet.'}
      </div>
      <div id="cs-board-wrap" style="max-height:440px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;">
        <table style="width:100%;font-size:13px;border-collapse:collapse;">
          <thead style="position:sticky;top:0;background:var(--bg2);z-index:1;"><tr>
            <th style="text-align:left;padding:8px 10px;">Paper Type</th>
            <th style="text-align:left;padding:8px 10px;">Brand</th>
            <th style="text-align:right;padding:8px 10px;">Rate (Rs)</th>
            <th style="text-align:right;padding:8px 10px;">Per (kg / packet)</th>
            <th style="text-align:right;padding:8px 10px;color:var(--text2);font-weight:500;">= Rs each</th>
            <th style="text-align:right;padding:8px 10px;">GST %</th>
            <th style="text-align:right;padding:8px 10px;">Net Rs</th>
          </tr></thead>
          <tbody>
            ${paperRows.length ? paperRows.map(p => {
              const key = _crPaperKey(p.paper_type, p.brand);
              const label = `${p.paper_type} · ${p.brand || 'no brand'}`;
              const isOpen = _csOpenGroups.has(key), cnt = csGroupCountText(key);
              return `<tr style="border-top:2px solid var(--border2);" data-key="${esc(key)}" data-cat="paper" data-label="${esc(label)}" data-unit="rs_per_kg">
                <td style="padding:6px 10px;cursor:pointer;" onclick="csToggleGroup(this.closest('tr').dataset.key)" title="Click to ${isOpen ? 'hide' : 'show'} its batches"><span style="display:inline-block;width:14px;color:var(--text2);">${isOpen ? '&#9662;' : '&#9656;'}</span><b>${esc(p.paper_type)}</b></td>
                <td style="padding:6px 10px;cursor:pointer;" onclick="csToggleGroup(this.closest('tr').dataset.key)" title="Click to ${isOpen ? 'hide' : 'show'} its batches. This row's rate is the 1st batch (older stock)."><b>${p.brand ? esc(p.brand) : '<span style="color:var(--text2);">no brand</span>'}</b>${cnt ? `<div style="font-size:10.5px;color:#15803d;font-weight:700;">${cnt}</div>` : ''}</td>
                ${costRateCells(key, 'kg', canEdit, true)}</tr>${costBatchRowsHtml(key, canEdit)}`;
            }).join('') : `<tr><td colspan="7" style="text-align:center;padding:16px;color:var(--text2);font-style:italic;">Nothing to show.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
    ${costSettingsSection({ title: 'Coatings', unit: 'sheet', category: 'coating', columnLabel: 'Coating', rows: coatingRows,
      blurb: 'Same pattern &mdash; e.g. <i>Rs 500 per 100 sheets</i> = Rate <b>500</b>, Per <b>100</b> (effective 5 Rs/sheet).',
      addTitle: 'Add coating', addHint: 'e.g. Gold Foiling' }, canEdit)}
    ${costSettingsSection({ title: 'Printing', unit: 'sheet', category: 'printing', columnLabel: 'Printing', rows: _crEntriesForCategory('printing'),
      blurb: 'One row per machine or job class. Rate is per printed sheet.',
      addTitle: 'Add printing rate', addHint: 'e.g. CD-102, GTO' }, canEdit)}
    ${costSettingsSection({ title: 'Die Cutting', unit: 'sheet', category: 'diecutting', columnLabel: 'Die Cutting', rows: _crEntriesForCategory('diecutting'),
      blurb: 'Rate per die-cut sheet. Add rows for different die complexities if you charge differently.',
      addTitle: 'Add die cutting rate', addHint: 'e.g. Standard, Complex' }, canEdit)}
    ${costSettingsSection({ title: 'Pasting', unit: 'sheet', category: 'pasting', columnLabel: 'Pasting', rows: _crEntriesForCategory('pasting'),
      blurb: 'Rate per pasted sheet (auto-pasting or manual, straight or specialty).',
      addTitle: 'Add pasting rate', addHint: 'e.g. Auto, Manual, Special' }, canEdit)}
    ${costSettingsSection({ title: 'CTP Plates', unit: 'plate', category: 'plate', columnLabel: 'Plate Size', rows: _crEntriesForCategory('plate'),
      blurb: 'Different plate sizes have different rates. Each row is one plate size &times; its Rs / plate rate.',
      addTitle: 'Add plate size', addHint: 'e.g. 20x30 or 545x410' }, canEdit)}
    <div class="modal-actions"><button class="btn btn-primary" onclick="closeModal()">Done</button></div>
  </div>`);
}
// A paper type + brand's batches by number, newest first: the 1st batch (all the stock from
// before batches, every size) and each later batch, with the sheets still in it across its
// sizes - worked out size by size as the Batches window does (a later batch holds what came in
// less what went out, never more than the balance; the 1st batch the rest).
function csGroupBatches(groupKey) {
  const items = (inventoryAll || []).filter(i => i && !i.deleted_at && !i.is_offcut && _crPaperKey(i.paper_type, i.brand) === groupKey);
  const byN = new Map();
  const get = n => { if (!byN.has(n)) byN.set(n, { n, left: 0, sizes: new Set(), first: null, last: null, refs: new Set() }); return byN.get(n); };
  for (const it of items) {
    const listed = _costBatchList.filter(b => Number(b.item_id) === Number(it.id)).sort((x, y) => y.n - x.n);
    let rest = parseFloat(it.current_balance) || 0;
    for (const b of listed) {
      const g = get(b.n);
      if (b.at) { if (!g.first || b.at < g.first) g.first = b.at; if (!g.last || b.at > g.last) g.last = b.at; }
      for (const r of [b.po_no ? 'PO ' + b.po_no : '', b.challan_no || '']) if (r) g.refs.add(r);
      if (b.n === 1) continue;
      const left = Math.max(0, Math.min((+b.received || 0) - (_costBatchOut.get(crBatchKey(it.id, b.n)) || 0), rest));
      rest -= left;
      g.left += left / (packetSize(it.paper_type) || 100);
      if (left > 0) g.sizes.add(it.id);
    }
    const g1 = get(1);
    g1.left += Math.max(0, rest) / (packetSize(it.paper_type) || 100);
    if (rest > 0) g1.sizes.add(it.id);
  }
  return [...byN.values()].sort((a, b) => b.n - a.n);
}
function csGroupCountText(groupKey) {
  const n = csGroupBatches(groupKey).length;
  return n ? `${n} batch${n === 1 ? '' : 'es'}` : '';
}
function csToggleGroup(key) {
  if (_csOpenGroups.has(key)) _csOpenGroups.delete(key); else _csOpenGroups.add(key);
  costSettingsRedraw();
}
// The batch rows under one paper type + brand row (only while it is open): one per batch,
// each with its own rate - blank = the paper rate above.
function costBatchRowsHtml(groupKey, canEdit) {
  if (!_csOpenGroups.has(groupKey)) return '';
  const list = csGroupBatches(groupKey);
  if (!list.length) return `<tr><td colspan="7" style="padding:6px 22px;font-size:11.5px;color:var(--text2);font-style:italic;">No stock of this paper in Inventory.</td></tr>`;
  const dis = canEdit ? '' : ' disabled';
  const fmt4 = n => n ? n.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : '—';
  const groupEntry = _costRates.get(groupKey) || null;
  const [gType, gBrand] = groupKey.replace(/^paper:/, '').split('|');
  return list.map(r => {
    const key = crGroupBatchKey(groupKey, r.n), own = _costRates.get(key) || null, shown = own || groupEntry;
    const leftHtml = r.left > 0.0001
      ? `<b style="color:#15803d;">${(Math.round(r.left * 100) / 100).toLocaleString('en-IN')} pkts left</b>${r.sizes.size > 1 ? ` <span style="color:var(--text2);">(${r.sizes.size} sizes)</span>` : ''}`
      : '<b style="color:#b91c1c;">empty</b>';
    const when = r.n === 1 ? 'older stock' : [r.first ? fmtDMY(String(r.first).slice(0, 10)) : '', r.last && String(r.last).slice(0, 10) !== String(r.first).slice(0, 10) ? fmtDMY(String(r.last).slice(0, 10)) : ''].filter(Boolean).join(' – ');
    const refs = [...r.refs].slice(0, 3).join(' · ');
    const ph = (v, d) => own ? '' : ` placeholder="${esc(String(v == null ? d : v))}"`;
    const val = v => own ? ` value="${esc(String(v))}"` : '';
    const ck = c => `data-ck="${esc(key)}:${c}"`;
    const label = `${gType} · ${gBrand || 'no brand'} · ${ordinalNum(r.n)} batch`;
    return `<tr style="border-top:1px solid var(--border);" data-key="${esc(key)}" data-cat="paper" data-label="${esc(label)}" data-unit="rs_per_kg" data-batch="1">
      <td colspan="2" style="padding:5px 10px 5px 26px;font-size:12.5px;">&#8627; <b>${ordinalNum(r.n)} batch</b>${when ? ` <span style="color:var(--text2);font-size:11px;">(${esc(when)})</span>` : ''}
        <div style="font-size:10.5px;color:var(--text2);">${leftHtml}${refs ? ' &middot; ' + esc(refs) : ''}${own ? '' : ' &middot; <i>paper rate</i>'}</div></td>
      <td style="padding:5px 10px;text-align:right;"><input type="number" step="0.01" min="0" class="hg-cs-rate" ${ck('rate')}${val(own && own.rate)}${ph(shown && shown.rate, 0)} onchange="costSaveRow(this)" style="${COST_RATE_STYLE}${own ? '' : 'background:#f8fafc;'}"${dis}></td>
      <td style="padding:5px 10px;text-align:right;white-space:nowrap;"><input type="number" step="0.01" min="0.01" class="hg-cs-per" ${ck('per')}${val(own && own.per_qty)}${ph(shown && shown.per_qty, 1)} onchange="costSaveRow(this)" style="${COST_PER_STYLE}"${dis}>
        <select class="hg-cs-unit" ${ck('unit')} onchange="costSaveRow(this)" style="margin-left:4px;padding:5px 4px;border:1px solid var(--border);border-radius:6px;font-size:12px;"${dis}>
          <option value="rs_per_kg"${shown && shown.unit === 'rs_per_packet' ? '' : ' selected'}>kg</option>
          <option value="rs_per_packet"${shown && shown.unit === 'rs_per_packet' ? ' selected' : ''}>packet</option>
        </select></td>
      <td style="padding:5px 10px;text-align:right;color:var(--text2);font-variant-numeric:tabular-nums;" class="hg-cs-eff">${fmt4(_crEffRate(shown))}</td>
      <td style="padding:5px 10px;text-align:right;"><input type="number" step="0.01" min="0" max="100" class="hg-cs-gst" ${ck('gst')}${val(own && own.gst_pct)}${ph(shown && shown.gst_pct, 0)} onchange="costSaveRow(this)" style="${COST_RATE_STYLE};width:64px;"${dis}></td>
      <td style="padding:5px 10px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;${own ? '' : 'color:var(--text2);'}" class="hg-cs-net">${fmt4(_crNetRate(shown))}</td>
    </tr>`;
  }).join('');
}
// Redraw Cost Settings where it was (scroll and the box being typed in).
function costSettingsRedraw() {
  const w = document.getElementById('cs-board-wrap'), m = document.querySelector('#overlay .modal');
  const wt = w ? w.scrollTop : 0, mt = m ? m.scrollTop : 0;
  const a = document.activeElement, ck = a && a.dataset ? a.dataset.ck : null;
  openCostSettings();
  const w2 = document.getElementById('cs-board-wrap'), m2 = document.querySelector('#overlay .modal');
  if (w2) w2.scrollTop = wt;
  if (m2) m2.scrollTop = mt;
  if (ck) { const f = document.querySelector(`[data-ck="${ck}"]`); if (f) try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
}
// A batch row: typed = this batch's own rate (blank boxes take the paper rate's values);
// Rate cleared = the batch follows the paper type + brand rate again.
async function costSaveBatchRate(row, el) {
  const key = row.dataset.key, groupKey = key.replace(/\|b\d+$/, '');
  const prev = _costRates.get(key) || null, base = prev || _costRates.get(groupKey) || {};
  const rateStr = row.querySelector('.hg-cs-rate').value.trim();
  const restore = () => { if (prev) _costRates.set(key, prev); else _costRates.delete(key); costSettingsRedraw(); renderCostReportTable(); };
  if (rateStr === '' && el.classList.contains('hg-cs-rate')) {
    _costRates.delete(key);
    costSettingsRedraw(); renderCostReportTable();
    if (!prev) return;
    try { await api('DELETE', '/api/cost-settings/' + encodeURIComponent(key)); }
    catch (e) { restore(); notify('Could not clear the batch rate: ' + (e.message || e)); }
    return;
  }
  const num = (cls, d) => { const v = row.querySelector(cls).value.trim(); return v === '' ? d : Number(v); };
  let per = num('.hg-cs-per', Number(base.per_qty) || 1); if (!(per > 0)) per = 1;
  const body = { category: 'paper', label: row.dataset.label, rate: Math.max(0, num('.hg-cs-rate', Number(base.rate) || 0) || 0),
    unit: row.querySelector('.hg-cs-unit').value, per_qty: per, gst_pct: Math.min(100, Math.max(0, num('.hg-cs-gst', Number(base.gst_pct) || 0) || 0)) };
  _costRates.set(key, { key, ...body });
  costSettingsRedraw(); renderCostReportTable();
  try { await api('PUT', '/api/cost-settings/' + encodeURIComponent(key), body); }
  catch (e) { restore(); notify('Could not save the batch rate: ' + (e.message || e)); }
}
async function costAddEntry(category, title, hint, unit) {
  const label = window.prompt(title + (hint ? ' — ' + hint : '') + ':', '');
  if (!label || !label.trim()) return;
  const trimmed = label.trim();
  const key = category + ':' + trimmed.toLowerCase();
  if (_costRates.has(key)) { notify('That entry already exists — scroll down to find it.'); return; }
  const body = { category, label: trimmed, rate: 0, unit: 'rs_per_' + unit, per_qty: 1 };
  _costRates.set(key, { key, ...body });
  openCostSettings();
  try {
    await api('PUT', '/api/cost-settings/' + encodeURIComponent(key), body);
    notify('✓ Added: ' + trimmed);
  } catch (e) {
    _costRates.delete(key);
    openCostSettings();
    notify('⚠ Could not add: ' + (e.message || e));
  }
}
async function costSaveRow(el) {
  const row = el.closest('tr');
  const key = row.dataset.key;
  if (row.dataset.batch) return costSaveBatchRate(row, el);
  const rate = Math.max(0, Number(row.querySelector('.hg-cs-rate').value) || 0);
  let per = Number(row.querySelector('.hg-cs-per').value);
  if (!Number.isFinite(per) || per <= 0) per = 1;
  const gstEl = row.querySelector('.hg-cs-gst');
  const unitEl = row.querySelector('.hg-cs-unit');
  const body = { category: row.dataset.cat, label: row.dataset.label, rate, unit: unitEl ? unitEl.value : row.dataset.unit, per_qty: per };
  if (gstEl) body.gst_pct = Math.min(100, Math.max(0, Number(gstEl.value) || 0));
  const prev = _costRates.get(key) || null;
  _costRates.set(key, { key, ...body });
  const eff = rate / per;
  row.querySelector('.hg-cs-eff').textContent = eff ? eff.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : '—';
  const netEl = row.querySelector('.hg-cs-net');
  if (netEl) { const net = _crNetRate(body); netEl.textContent = net ? net.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : '—'; }
  crBuildBatchEff();
  if (row.dataset.cat === 'paper') costSettingsRedraw();
  renderCostReportTable();
  try {
    await api('PUT', '/api/cost-settings/' + encodeURIComponent(key), body);
  } catch (e) {
    if (prev) _costRates.set(key, prev); else _costRates.delete(key);
    crBuildBatchEff();
    renderCostReportTable();
    openCostSettings();
    notify('Could not save rate: ' + (e.message || e));
  }
}

