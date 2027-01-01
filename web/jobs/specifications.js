function specsSection(p, coatings, j) {
  // Paper picker moved to Row 3 of jobForm — used to live here as its
  // own full-width row but managers were confusing it with the Size /
  // GSM field in Row 3, so both now sit side-by-side in one place.
  // See jobForm() for the picker + hidden #f-inventory-item input.

  // Cut workflow: a single opt-in toggle. cut_size and offcut_size are NOT
  // separate inputs — they're derived live from "Cutting Size / GSM" (top
  // form) and "Size / GSM" respectively, so users don't enter the same
  // dimensions twice. The live preview below the toggle just shows what
  // will be sent on save. See getFormData() and renderCutPreview().
  // One tick per paper (owner, 2026-10-31); renderCutPreview shows the rows.
  const cutEnabled = !!(j && (j.cut_size || j.offcut_size));
  const extraCut = key => { const e = j && j.particulars && j.particulars[key]; return !!(e && (e.cut_size || e.offcut_size)); };
  const cutTick = (n, ord, on) => `
    <tr class="jc-spec-row" id="f-cut-row${n}"${n ? ' style="display:none;"' : ''}><td colspan="5">
      <label style="display:inline-flex;align-items:center;gap:6px;">
        <input type="checkbox" id="f-cut-toggle${n}" ${on?'checked':''} onchange="renderCutPreview()">
        <span style="font-size:12px;" id="f-cut-label${n}">Cut ${ord} (the leftover goes to the Offcut queue)</span>
      </label>
      <span id="cut-preview${n}" style="font-size:12px;margin-left:14px;color:var(--text2);"></span>
    </td></tr>`;
  const cutRow = cutTick('', 'this sheet', cutEnabled) + cutTick('-2', '2nd paper', extraCut('secondary_paper')) + cutTick('-3', '3rd paper', extraCut('third_paper'));
  const coatRow = list => `
    <tr class="jc-spec-row"><td colspan="5" class="jc-dz" style="text-align:center;" title="Design checks the coatings">
      ${list.map(c => `<label><input type="checkbox" name="f-coatings" value="${c}" ${coatings.includes(c)?'checked':''} onchange="refreshJobFormParticulars()"> ${c==='Color Seal'?'Colour Seal':c}</label>`).join('')}
    </td></tr>`;
  // Special-colors editor — up to 5 named specials, each with its own mix
  // list (color name + %). Cap enforced in addSpecialColor(). The block is
  // rendered live from a data-carrying wrapper (data-specials JSON) so the
  // add/remove buttons don't have to touch the surrounding table markup.
  const initialSpecials = Array.isArray((j?.particulars||{}).special_colors)
    ? (j.particulars.special_colors)
    : [];
  const specialsRow = `
    <tr class="jc-spec-row jc-specials-editor"><td colspan="5" class="jc-dz">
      <div class="f-specials-head">
        <span class="f-specials-title">Special Colors</span>
        <span class="f-specials-hint">Up to 5. Each can have up to 4 mixes.</span>
        <button type="button" class="btn btn-sm" onclick="addSpecialColor()" id="f-add-special">+ Add Special Color</button>
      </div>
      <div id="f-specials-wrap" data-specials="${esc(JSON.stringify(initialSpecials))}"></div>
    </td></tr>`;
  return `
    <table class="jc-part jc-specs">
      ${cutRow}
      ${coatRow(PRINT_COATINGS_ROW1)}
      ${coatRow(PRINT_COATINGS_ROW2)}
      ${specialsRow}
    </table>`;
}

// Special-colors editor state lives directly in the DOM (input .value +
// data-idx attributes). renderSpecials() rebuilds the whole editor from an
// in-memory array so add/remove operations don't have to splice HTML.
const MAX_SPECIALS = 5;
const MAX_SPECIAL_MIXES = 4;

function readSpecialsFromDOM() {
  const wrap = document.getElementById('f-specials-wrap');
  if (!wrap) return [];
  return [...wrap.querySelectorAll('.f-special')].map(el => {
    const name = (el.querySelector('input[data-role="name"]')?.value || '').trim();
    const mix = [...el.querySelectorAll('.f-mix')].map(mr => ({
      color: (mr.querySelector('input[data-role="color"]')?.value || '').trim(),
      pct:   (mr.querySelector('input[data-role="pct"]')?.value   || '').trim(),
    })).filter(m => m.color || m.pct);
    return { name, mix };
  });
}

function renderSpecials(specials) {
  const wrap = document.getElementById('f-specials-wrap');
  if (!wrap) return;
  const list = (specials || []).slice(0, MAX_SPECIALS);
  wrap.innerHTML = list.map((s, si) => {
    const mixes = Array.isArray(s.mix) && s.mix.length ? s.mix.slice(0, MAX_SPECIAL_MIXES) : [{ color: '', pct: '' }];
    const mixesHtml = mixes.map((m, mi) => `
      <div class="f-mix" data-idx="${mi}">
        <input type="text" class="lc-input" data-role="color" placeholder="Mix color" value="${esc(m.color||'')}">
        <input type="text" data-role="pct" placeholder="%" value="${esc(m.pct||'')}" style="width:60px;">
        <button type="button" class="btn btn-sm btn-x" title="Remove mix" onclick="removeSpecialMix(${si}, ${mi})">×</button>
      </div>`).join('');
    return `
      <div class="f-special" data-idx="${si}">
        <div class="f-special-head">
          <input type="text" class="lc-input" data-role="name" placeholder="Special color name (e.g. red)" value="${esc(s.name||'')}">
          <button type="button" class="btn btn-sm btn-x" title="Remove this special color" onclick="removeSpecialColor(${si})">×</button>
        </div>
        <div class="f-special-mixes">${mixesHtml}</div>
        <button type="button" class="btn btn-sm" onclick="addSpecialMix(${si})" ${mixes.length >= MAX_SPECIAL_MIXES ? 'disabled' : ''}>+ Add mix</button>
      </div>`;
  }).join('');
  // Toggle the "+ Add Special Color" button when the cap is hit.
  const addBtn = document.getElementById('f-add-special');
  if (addBtn) addBtn.disabled = list.length >= MAX_SPECIALS;
}

function initSpecialsEditor() {
  const wrap = document.getElementById('f-specials-wrap');
  if (!wrap) return;
  let initial = [];
  try { initial = JSON.parse(wrap.dataset.specials || '[]'); } catch {}
  renderSpecials(initial);
}

function addSpecialColor() {
  const cur = readSpecialsFromDOM();
  if (cur.length >= MAX_SPECIALS) return;
  cur.push({ name: '', mix: [{ color: '', pct: '' }] });
  renderSpecials(cur);
}
function removeSpecialColor(idx) {
  const cur = readSpecialsFromDOM();
  cur.splice(idx, 1);
  renderSpecials(cur);
}
function addSpecialMix(idx) {
  const cur = readSpecialsFromDOM();
  if (!cur[idx]) return;
  cur[idx].mix = cur[idx].mix || [];
  if (cur[idx].mix.length >= MAX_SPECIAL_MIXES) return;
  cur[idx].mix.push({ color: '', pct: '' });
  renderSpecials(cur);
}
function removeSpecialMix(idx, mIdx) {
  const cur = readSpecialsFromDOM();
  if (!cur[idx] || !cur[idx].mix) return;
  cur[idx].mix.splice(mIdx, 1);
  if (!cur[idx].mix.length) cur[idx].mix = [{ color: '', pct: '' }];
  renderSpecials(cur);
}

// Strip any "/ NNNgsm" suffix from a size string so the dimensions stand
// alone (e.g. "20x15 / 200gsm" → "20x15"). Used to derive cut/offcut sizes
// from the form's Cutting Size/GSM and Size/GSM fields.
// "Cutting Size / GSM" uses "/" between the size and the GSM ("25x36 / 300").
// A size typed with a slash instead of an x ("11.5/18") is caught here: when
// the whole value is two inch-sized numbers joined by "/" with no x - both
// 80 or under, which a GSM never is - it is a size and reads as "11.5x18".
// Anything else ("25x36/300", "300") is returned as typed.
function normalizeCuttingSize(s) {
  const t = String(s == null ? '' : s).trim();
  if (/[xX×*]/.test(t)) return t;
  const m = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (m && +m[1] > 0 && +m[2] > 0 && +m[1] <= 80 && +m[2] <= 80) return `${m[1]}x${m[2]}`;
  return t;
}
function dimsOnly(s) { return String(s || '').split('/')[0].trim(); }

// Parse "25x30" / "25 x 30" / "25x30 / 300gsm" → {w:25, h:30}. Null if unparseable.
function parseSizeDims(s) {
  if (!s) return null;
  const m = String(s).match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i);
  if (!m) return null;
  return { w: parseFloat(m[1]), h: parseFloat(m[2]) };
}

// Compute the offcut dimensions when `cutSize` is taken out of `sourceSize`.
// The cut must share one dimension with the source; the leftover on the
// other dimension is the offcut's non-shared side. Handles rotated cuts
// (where width matches height). Returns a "WxH" string, or null if the
// shapes don't match (no shared dimension, or cut larger than source).
function computeOffcutSize(sourceSize, cutSize) {
  const src = parseSizeDims(sourceSize);
  const cut = parseSizeDims(cutSize);
  if (!src || !cut) return null;
  if (src.w === cut.w) { const rem = src.h - cut.h; return rem > 0 ? `${src.w}x${rem}` : null; }
  if (src.h === cut.h) { const rem = src.w - cut.w; return rem > 0 ? `${rem}x${src.h}` : null; }
  // Rotated cut: source dim matches cut's transposed dim.
  if (src.w === cut.h) { const rem = src.h - cut.w; return rem > 0 ? `${src.w}x${rem}` : null; }
  if (src.h === cut.w) { const rem = src.w - cut.h; return rem > 0 ? `${rem}x${src.h}` : null; }
  return null;
}

// Render the live preview next to the Cut toggle. cut_size comes from
// Cutting Size / GSM; offcut_size is computed as (source - cut) so the user
// never has to type it. Called by oninput on Cutting Size/GSM and when the
// modal first opens.
// The 2nd / 3rd paper's cut, as saved on that paper: same Cutting Size, its own leftover.
function extraPaperCut(n, itemId) {
  if (!(document.getElementById('f-cut-toggle' + n)||{}).checked) return {};
  const item = inventoryAll.find(i => i.id === itemId);
  const cut = dimsOnly(normalizeCuttingSize((document.getElementById('f-cutting-size')||{}).value));
  const offcut = item && cut ? computeOffcutSize(item.size, cut) : null;
  return offcut ? { cut_size: cut, offcut_size: offcut } : {};
}
function renderCutPreview() {
  // A tick per paper in use (owner, 2026-10-31).
  const second = !!(document.getElementById('f-use-second-paper')||{}).checked;
  const third = second && !!(document.getElementById('f-use-third-paper')||{}).checked;
  const row2 = document.getElementById('f-cut-row-2'), row3 = document.getElementById('f-cut-row-3');
  if (row2) row2.style.display = second ? '' : 'none';
  if (row3) row3.style.display = third ? '' : 'none';
  const label = document.getElementById('f-cut-label');
  if (label) label.textContent = `Cut ${second ? '1st paper' : 'this sheet'} (the leftover goes to the Offcut queue)`;
  ['', '-2', '-3'].forEach(renderCutPreviewFor);
}
function renderCutPreviewFor(n) {
  const on = (document.getElementById('f-cut-toggle' + n)||{}).checked;
  const el = document.getElementById('cut-preview' + n);
  if (!el) return;
  if (!on) { el.textContent = ''; return; }
  const hidden  = document.getElementById('f-inventory-item' + n);
  const itemId  = hidden && parseInt(hidden.value, 10);
  const source  = itemId ? inventoryAll.find(i => i.id === itemId) : null;
  const cutSize = dimsOnly(normalizeCuttingSize((document.getElementById('f-cutting-size')||{}).value));
  if (!source || !source.size) {
    el.innerHTML = `<span style="color:#A32D2D;">Pick a paper item above to enable cut.</span>`;
    return;
  }
  if (!cutSize) {
    el.innerHTML = `<span style="color:#A32D2D;">Fill in Cutting Size / GSM to enable cut.</span>`;
    return;
  }
  const offcut = computeOffcutSize(source.size, cutSize);
  if (!offcut) {
    el.innerHTML = `<span style="color:#A32D2D;">Can't compute offcut — Cutting Size must share a dimension with the source ${esc(source.size)} (and be smaller).</span>`;
    return;
  }
  el.innerHTML = `Cut to: <b>${esc(cutSize)}</b> &middot; Offcut size: <b>${esc(offcut)}</b> <span style="color:var(--text3);">(auto-computed from source ${esc(source.size)})</span>`;
}

// Which particulars keys are captured by the CTP-setup row (mirroring the
// printed Row 7). We skip them from the main particulars table below so the
// modal has ONE input per field, matching the print card layout exactly.
const CTP_PARTICULARS_KEYS = new Set([
  'artworks_matter_approval', 'shade_card', 'plates', 'no_of_colors',
]);

// Modal Row 7 mirror — same 2/1/1/2/1 colspan grid as the printed card, so
// entering data in the modal looks like the printed job card. Artworks &
// Matter Approval and Shade Card render as real toggleable checkboxes
// (stored as particulars.<key>.quantity = 'Yes' / ''), exactly like the
// coatings list — an unchecked box prints as an empty ☐ for the CTP
// operator to tick by hand, checked prints green ✓.
//
// Name is auto-populated from Station stage 0 (the CTP operator's name
// gets stamped on plates / no_of_colors / shade_card when they save at
// the terminal), so the modal just displays it read-only rather than
// letting a data-entry mistake override it.
// The CTP operator's name for the job card: who signed the CTP fields, else an
// older row's typed name - never the machine "CTP" (owner, 2026-10-30).
function ctpPersonName(p) {
  const rows = ['plates', 'no_of_colors', 'shade_card', 'inside_leaflet', 'artworks_matter_approval'].map(k => (p && p[k]) || {});
  const clean = x => { const t = String(x || '').trim(); return t.toLowerCase() === 'ctp' ? '' : t; };
  for (const r of rows) { const t = clean(r.signature); if (t) return t; }
  for (const r of rows) { const t = clean(r.name); if (t) return t; }
  return '';
}
// Design changes (owner, 2026-12-03): on a Design changed job, before the CTP details - what the designers changed and
// who signed it. Written in the Design window (job_btn_design), so it never rides on Save Changes. Shown while the
// type is Design changed (hidden with the type changed on the card).
function designChangesBoxHtml(j) {
  const d = (j && j.design && typeof j.design === 'object') ? j.design : {};
  // A New product shows Design's check (owner, 2026-12-05: "the design column should appear here too asking for
  // verification"); a new card starts New product.
  const type = (j && j.job_type) || (j && j.id ? '' : 'new_product');
  const verify = type !== 'design_change' && d.kind !== 'artwork';
  // On every job card, a Repeat too (owner, 2026-12-15); the job's category is written under its code, not here.
  const show = !!j;
  const signer = designSignerName(d);
  const signed = d.status === 'done' && signer ? `Designer - sign: <b>${esc(signer)}</b>${d.done_at ? ' &middot; ' + esc(fmtDMYT12(new Date(d.done_at))) : ''}` : (d.status === 'in' ? '<span style="color:#0284c7;font-weight:700;">With Design now</span>' : '');
  const canWrite = j && j.id && isInDesign(j) && canDesign();
  const verifyLine = d.verified
    ? `<span style="color:#166534;font-weight:800;">&#10004; Verified by Design</span>${d.designer || d.verified_by ? ` &middot; ${esc(d.designer || d.verified_by)}` : ''}${d.verified_at ? ' &middot; ' + esc(fmtDMYT12(new Date(d.verified_at))) : ''}`
    : `<span style="color:#0284c7;font-weight:700;">&#9744; Not verified yet</span> <span style="color:var(--text3);font-style:italic;">- ${j && j.id ? 'Design checks the artwork and ticks it verified before CTP.' : 'save the job, then Process to Design - Design checks it and verifies.'}</span>`;
  return `<div id="f-design-box" data-always="${d.status ? '1' : ''}" style="${show ? '' : 'display:none;'}margin:8px 0;border:1.5px solid #7dd3fc;border-radius:8px;background:#e0f2fe;padding:8px 10px;">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <span id="f-design-title" style="font-weight:800;color:#0369a1;font-size:12px;letter-spacing:.04em;text-transform:uppercase;">${verify ? 'Design check' : 'Design check - artwork changes'}</span>
      <span style="font-size:11.5px;color:var(--text2);">${signed}${canWrite ? ` <button type="button" class="btn btn-sm jc-design-live" onclick="openDesignModal(${j.id})" style="margin-left:6px;padding:1px 8px;">${verify ? 'Verify' : 'Write'} / Send to CTP</button>` : ''}${j && j.id && !isInDesign(j) && canDesign() && canEditJob() ? ` <button type="button" class="btn btn-sm jc-design-live" onclick="openArtworkModal(${j.id})" title="Change the artwork details, the checks and the coatings - your name goes beside CTP's" style="margin-left:6px;padding:1px 8px;">Artwork details</button>` : ''}</span>
    </div>
    ${verify && !d.status && type !== 'new_product'
      ? `<div id="f-design-body" style="margin-top:4px;font-size:13px;color:var(--text3);font-style:italic;">Not sent to Design.</div>`
      : verify
      ? `<div id="f-design-body" style="margin-top:4px;font-size:13px;">${verifyLine}${d.changes ? `<div style="white-space:pre-wrap;margin-top:3px;">${esc(d.changes)}</div>` : ''}</div>`
      : `<div id="f-design-body" style="margin-top:4px;font-size:13px;white-space:pre-wrap;min-height:18px;">${d.changes ? esc(d.changes) : `<span style="color:var(--text3);font-style:italic;">${j && j.id ? 'The designers write the artwork changes here when the job is with Design.' : 'Save the job, then Process to Design - the designers write the artwork changes.'}</span>`}</div>`}
    <div style="margin-top:5px;font-size:13px;border-top:1px dashed #7dd3fc;padding-top:4px;"><span style="font-size:10.5px;font-weight:800;color:#0369a1;text-transform:uppercase;letter-spacing:.04em;">Remarks</span> <span style="white-space:pre-wrap;">${d.remarks ? esc(d.remarks) : '<span style="color:var(--text3);font-style:italic;">-</span>'}</span></div>
    ${j && j.id ? `<div id="f-design-art" data-job="${j.id}" style="margin-top:5px;font-size:13px;border-top:1px dashed #7dd3fc;padding-top:4px;">${jobArtworkLineHtml(j)}</div>` : ''}
  </div>`;
}
// Artwork details on the job card on screen (owner, 2026-12-22 - not on the print): Die, Plate size, the plates by
// name and Special Colors. The product's own (Products tab - what Design saved), else what Design kept on this job.
function jobArtworkFor(j) {
  const key = productOfName(j && j.name).key;
  const snap = (j && j.design && j.design.artwork && typeof j.design.artwork === 'object') ? j.design.artwork : {};
  const die = key && diesData ? productDiesOf(key).filter(d => d.link.status === 'current').map(dieLabel).join(', ') : '';
  const set = key ? artworkSetOf(key) : null;
  const slots = key ? productPlateSlots(key).map(x => x.name ? x : { ...x, name: artworkSetColour(set, x.slot) }) : [];
  const specials = key ? productSpecialsFor(key) : [];
  return {
    die: die || snap.die || '',
    // The job's own plate size first (owner, 2026-12-23: Design may give a job another size - another set).
    plate_size: snap.plate_size || (key && productPlateSizeOf(key)) || (set && set.size_name) || '',
    plates: (slots.length ? slots.map(x => plateSlotText(x)).join(' | ') : '') || snap.plates || '',
    special_colors: (specials.length ? specialColorsText(specials) : '') || snap.special_colors || '',
  };
}
// The product's plate sets, for the job card's artwork details (owner, 2026-12-23: "shouldnt these details be here on the
// job card", "only one plate not all data of the product"): the newest one's plate size and colours fill what is not
// written on the product itself, the older ones are listed. Fetched once per product: a promise while asking, then
// { newest, older } or null.
const _artworkSets = new Map();
function artworkSetsOf(key) { const v = _artworkSets.get(key); return v && !v.then ? v : null; }
function artworkSetOf(key) { const v = artworkSetsOf(key); return v ? v.newest : null; }
function artworkSetLoad(key) {
  if (_artworkSets.has(key)) return Promise.resolve(_artworkSets.get(key));
  const ask = api('GET', `/api/plates/product/${encodeURIComponent(key)}`).then(d => {
    const rows = ((d && d.plates) || []).filter(p => p.status === 'active');
    return plateSetsSplit(plateSetsByProduct(rows).get(rows.length ? rows[0].product_key || '' : ''));
  }).catch(() => null).then(sets => { if (_artworkSets.get(key) === ask) _artworkSets.set(key, sets); return sets; });
  _artworkSets.set(key, ask);
  return ask;
}
function artworkSetColour(set, slot) {
  const p = set && set.plates.find(x => plateSlotKey(x.color_name) === plateSlotKey(slot));
  const c = p ? plateNameColour(p.color_name) : '';
  return c.toLowerCase() === String(slot).toLowerCase() ? '' : c;   // a plate named only "Spot 1" has no colour yet
}
// The plate set each job printed with (owner, 2026-12-23) - fetched once per job: undefined = not asked yet, null =
// asking, false = none yet, else { set_no, size_name, plates, in_use }.
const _jobPlateSet = new Map();
function jobArtworkRedraw() { const el = document.getElementById('f-design-art'); const jj = el && jobs.find(x => x.id === +el.dataset.job); if (el && jj) el.innerHTML = jobArtworkLineHtml(jj); }
function jobArtworkLineHtml(j) {
  if (!diesData) loadDies().then(() => { if (diesData) jobArtworkRedraw(); });
  if (j && j.id && !_jobPlateSet.has(j.id)) {
    _jobPlateSet.set(j.id, null);
    api('GET', `/api/plates/job/${j.id}/set`).then(r => { _jobPlateSet.set(j.id, r || false); jobArtworkRedraw(); }).catch(() => _jobPlateSet.set(j.id, false));
  }
  const pKey = productOfName(j && j.name).key;
  if (pKey && !_artworkSets.has(pKey)) artworkSetLoad(pKey).then(sets => { if (sets) jobArtworkRedraw(); });
  const ps = j && j.id ? _jobPlateSet.get(j.id) : false;
  const a = jobArtworkFor(j);
  const item = (label, val) => `<span style="margin-right:14px;white-space:nowrap;"><span style="font-size:10.5px;font-weight:800;color:#6d28d9;text-transform:uppercase;letter-spacing:.04em;">${label}</span> ${val ? `<b>${esc(val)}</b>` : '<span style="color:var(--text3);">-</span>'}</span>`;
  // The job code and the coatings are on the card already, in Design's pink (owner, 2026-12-22: "why add doubling").
  const d = j.design && typeof j.design === 'object' ? j.design : {};
  // Printed with a set: that set's size and plates; else the size Design gave it - its set is made at CTP.
  const setLine = ps
    ? item('Plate set', `Set ${ps.set_no}${ps.size_name ? ' · ' + ps.size_name : ''}`) + (ps.in_use ? '' : '<span style="font-size:11px;color:#b91c1c;font-weight:700;">set destroyed</span>')
    : item('Plate size', a.plate_size) + (ps === false && a.plate_size ? '<span style="font-size:11px;color:var(--text2);">no plate set made / picked at CTP yet</span>' : '');
  // Every other set the product has in use, so the card shows them all.
  const all = pKey ? artworkSetsOf(pKey) : null;
  const shown = ps ? ps.set_no : all && all.newest ? all.newest.no : null;
  const others = (all ? [all.newest, ...all.older] : []).filter(x => x && x.no !== shown);
  const othersHtml = others.map(x => `<div style="margin-top:2px;">${item('Also has', `Set ${x.no || '?'} · ${x.size_name || 'plate size not known'}`)}${item('Plates', x.plates.map(p => p.color_name || 'Plate').join(' | ')).replace('white-space:nowrap;', '')}</div>`).join('');
  const platesTxt = ps && ps.plates && ps.plates.length ? ps.plates.join(' | ') : a.plates;
  return `<span style="font-size:10.5px;font-weight:800;color:#0369a1;text-transform:uppercase;letter-spacing:.04em;margin-right:10px;">Artwork</span>`
    + item('Die', a.die) + setLine
    + `<div style="margin-top:2px;">${item('Plates', platesTxt)}</div>`
    + othersHtml
    + `<div style="margin-top:2px;white-space:normal;">${item('Special Colors', a.special_colors).replace('white-space:nowrap;', '')}</div>`
    + (d.checked_by ? `<div style="margin-top:2px;font-size:11.5px;color:var(--text2);">Checked by <b style="color:#0369a1;">${esc(d.checked_by)}</b>${d.checked_at ? ' &middot; ' + esc(fmtDMYT12(new Date(d.checked_at))) : ''}</div>` : '');
}
// Designer - sign (owner, 2026-12-15): the designer picked in the Design window; an older check keeps the login's name.
function designSignerName(d) { return d ? (d.designer || d.done_by || '') : ''; }
// The designer who checked the job card's details (owner, 2026-12-22: "designer when check and forwards so his name
// will come too in his own place"): the Artwork details save, else the Design check's signer once it was sent on.
function designCheckerName(j) {
  const d = j && j.design && typeof j.design === 'object' ? j.design : {};
  return d.checked_by || (d.status === 'done' ? designSignerName(d) : '');
}
function ctpSetupRow(p, j) {
  const dName = designCheckerName(j);
  const amma      = p.artworks_matter_approval || {};
  const shade     = p.shade_card               || {};
  const plates    = p.plates       || {};
  const noColors  = p.no_of_colors || {};
  const ammaOn   = String(amma.quantity  || '').trim().toLowerCase() === 'yes';
  const scOn     = String(shade.quantity || '').trim().toLowerCase() === 'yes';
  const leafletOn = String((p.inside_leaflet || {}).quantity || '').trim().toLowerCase() === 'yes';   // owner, 2026-10-30
  // No Shade Card and E-Leaflet (owner, 2026-12-28) - in the same boxes as Shade Card and Inside Leaflet.
  const noScOn  = String((p.no_shade_card || {}).quantity || '').trim().toLowerCase() === 'yes';
  const eLeafOn = String((p.e_leaflet || {}).quantity || '').trim().toLowerCase() === 'yes';
  const pair = (id, on, label) => `<label class="jc-ctp-pair" for="${id}"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
  const platesQty = esc(plates.quantity   || '');
  const colorsQty = esc(noColors.quantity || '');
  const ctpName   = ctpPersonName(p);
  const nameCell  = ctpName
    ? `<div class="jc-ctp-name-display">${esc(ctpName)}</div>`
    : `<div class="jc-ctp-name-display jc-ctp-name-empty">auto from CTP</div>`;
  return `
    <table class="jc-part jc-ctp-table">
      <colgroup>
        <col style="width:22%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:19%"><col style="width:19%">
      </colgroup>
      <tr class="jc-ctp-row-tr">
        <td class="jc-dz" title="Design checks it">
          <label class="jc-ctp-checklbl" for="p-ctp-amma">
            <input type="checkbox" id="p-ctp-amma" ${ammaOn ? 'checked' : ''}>
            <span class="jc-ctp-lbl-txt">Artworks &amp; Matter Approval</span>
          </label>
        </td>
        <td class="jc-dz" title="Design checks it">
          <div class="jc-ctp-lbl">Shade Card</div>
          ${pair('p-ctp-shade', scOn, 'Yes')}
          ${pair('p-ctp-noshade', noScOn, 'No')}
        </td>
        <td class="jc-dz" title="Design checks it">
          <div class="jc-ctp-lbl">Leaflet</div>
          ${pair('p-ctp-leaflet', leafletOn, 'Inside')}
          ${pair('p-ctp-eleaflet', eLeafOn, 'E-Leaflet')}
        </td>
        <td class="jc-dz" title="Design checks it">
          <div class="jc-ctp-lbl">Plates</div>
          <input type="text" id="p-ctp-plates" class="jc-ctp-input" placeholder="count" value="${platesQty}">
        </td>
        <td class="jc-dz" title="Design checks it">
          <div class="jc-ctp-lbl">Colors</div>
          <input type="text" id="p-ctp-colors" class="jc-ctp-input" placeholder="count" value="${colorsQty}">
        </td>
        <td>
          <div class="jc-ctp-lbl">Name <span style="font-weight:400;text-transform:none;">(CTP)</span></div>
          ${nameCell}
        </td>
        <td class="jc-dz" title="The designer who checked these details">
          <div class="jc-ctp-lbl">Designer</div>
          ${dName ? `<div class="jc-ctp-name-display" style="color:#0369a1;">${esc(dName)}</div>` : '<div class="jc-ctp-name-display jc-ctp-name-empty">auto from Design</div>'}
        </td>
      </tr>
    </table>`;
}

// ── Stage times on the job card (owner, 2026-11-11) ──
// Start: QA's line clearance when the job came onto the machine. End: that stage's completion entry by the
// same machine in the job's log (Station / line manager). Ready to Deliver: Pasting's completion -> delivery.
// Worked out from the times written, so QA entering the start after the end was saved still works.
// Its waste row too (owner, 2026-11-26): saved with the sheets, so the same times.
// Who saved the job at the Ready to Deliver station (owner, 2026-12-15), from the job's history bylines
// ("person · machine (Ready to Deliver)"), in order, each once.
function jcReadyByline(job) {
  const machines = [], people = [];
  for (const e of (Array.isArray(job && job.log) ? job.log : [])) {
    const by = String((e && e.by) || '');
    const m = /^(.+?)\s*·\s*([^()]+?)\s*\((.+?)\)$/.exec(by) || /^(.+?)\s*\((.+?)\)$/.exec(by);
    if (!m || (m[3] || m[2]).trim() !== 'Ready to Deliver') continue;
    // A green-dot save that changed nothing is a check, not a signature (owner, 2026-12-15); one that changed something
    // is marked (changed) since then.
    if (/\(job card\)/i.test(by) && !e.changed) continue;
    // A login's email shows as its name (Users > Name).
    const who = m[1].trim().split(/\s*&\s*/).map(x => { const mm = /^(\S+@\S+)(.*)$/.exec(x); return mm && typeof userLabel === 'function' ? userLabel(mm[1]) + mm[2] : x; }).join(' & ');
    const mach = m[3] ? m[2].trim() : '';
    if (who && !people.includes(who)) people.push(who);
    if (mach && !machines.includes(mach)) machines.push(mach);
  }
  return { machines, people };
}
// Rows whose Details box shows no date (owner, 2026-12-15): Pasting's entries are copied onto them, so their dates
// were Pasting's. The Ready row's own date comes as its time (DI save / PM check); the shipper rows show none.
const JC_NO_DATE_ROWS = new Set(['delivered_cartons_qty', 'ready_packets_qty', 'loose_shipper_qty']);
// "46400 | 52750" -> 99150 (owner, 2026-12-15: Ready shows the entries added up). null: one value, or not all plain numbers.
function jcSummedQty(q) {
  const parts = String(q || '').split('|').map(x => x.trim().replace(/,/g, '')).filter(Boolean);
  if (parts.length < 2 || !parts.every(x => /^\d+(\.\d+)?$/.test(x))) return null;
  return parts.reduce((a, x) => a + parseFloat(x), 0);
}
// Saving the job card: a box left as shown sends back what was saved - the summed Ready qty its entries, an empty
// no-date Details box the saved details (so a save never writes 99150 over both entries, nor drops the dates).
function jcSavedCell(key, sub, val, prior) {
  const el = document.getElementById(`p-${key}-${sub}`);
  // Name / Signature shown from the Ready station's saves: left as shown, the saved ones go back unchanged.
  if ((sub === 'name' || sub === 'signature') && el && el.dataset.shown != null && val === el.dataset.shown) return String((prior && prior[sub]) || '').trim();
  if (sub === 'quantity' && el && el.dataset.sum != null && val === el.dataset.sum) return String((prior && prior.quantity) || val).trim();
  if (sub === 'details' && !val && JC_NO_DATE_ROWS.has(key)) return String((prior && prior.details) || '').trim();
  return val;
}
const JC_STAGE_TIME_KEYS = new Set(['printed_sheets_qty', 'coating_sheets_qty', 'die_cutting_sheets', 'sorted_cartons_qty', 'pasted_cartons_qty', 'delivered_cartons_qty',
  'printed_waste_sheets', 'uv_waste_sheets', 'die_cutting_waste', 'sorted_cartons_waste', 'pasting_waste_qty', 'embellish_sheets_qty', 'embellish_waste_sheets']);
// A waste row and its sheets row: the same saves.
const JC_ROW_PAIR = { printed_sheets_qty: 'printed_waste_sheets', coating_sheets_qty: 'uv_waste_sheets', embellish_sheets_qty: 'embellish_waste_sheets',
  die_cutting_sheets: 'die_cutting_waste', sorted_cartons_qty: 'sorted_cartons_waste', pasted_cartons_qty: 'pasting_waste_qty' };
const JC_PAIR_TOPS = new Set(Object.keys(JC_ROW_PAIR));   // the sheets rows (before the waste rows are added below)
// A waste row's box the same as its sheets row's: equal, or left empty; a date also when one adds a time to it.
function jcPairSame(top, bottom, isDate) {
  const a = String(top == null ? '' : top).trim(), b = String(bottom == null ? '' : bottom).trim();
  if (!b || a === b) return true;
  return !!isDate && a.slice(0, 10) === b.slice(0, 10) && /^\d{2}\/\d{2}\/\d{4}/.test(a);
}
Object.entries({ ...JC_ROW_PAIR }).forEach(([a, b]) => { JC_ROW_PAIR[b] = a; });
const LC_SECTION_STAGE = { CTP: 'CTP Plate Making', Printing: 'Printing', Coating: 'Coatings', 'Die Cutting': 'Die Cutting', Breaking: 'Sorting', Sorting: 'Sorting', 'Folder Gluer': 'Pasting', 'FG Dispatch': 'Ready to Deliver' };
function jcLogTimeMs(t) {
  const m = String(t || '').match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)).getTime() : NaN;
}
// Every log entry that finished work at a stage: { machine, stage, ms }.
function jcStageLog(job) {
  const out = [];
  for (const e of (Array.isArray(job.log) ? job.log : [])) {
    const m = /^(.+?)\s*·\s*([^()]+?)\s*\((.+?)\)$/.exec(String((e && e.by) || ''));
    const m2 = m ? null : /^(.+?)\s*\((.+?)\)$/.exec(String((e && e.by) || ''));
    const stage = m ? m[3].trim() : m2 ? m2[2].trim() : '';
    const ms = jcLogTimeMs(e && e.time);
    // A green-dot save (job card) is a check / correction, not a new entry (owner, 2026-12-15).
    if (stage && isFinite(ms)) out.push({ machine: m ? m[2].trim() : '', stage, ms, jobCard: /\(job card\)/i.test(String(e.by || '')) });
  }
  return out;
}
const jcHm = ms => { const d = new Date(ms); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + fmtTime12(d); };
// Start in green - completion in red (owner, 2026-11-26; was blue / green).
// The start opens its QA entry in the Line Clearance report (owner, 2026-11-13), for anyone who can view it.
const jcSpan = (startMs, endMs, lc) => [startMs != null ? (lc && rptAllowed('rpt_line_clearance')
    ? `<a class="jc-t-start jc-t-link" title="Open this QA entry in the Line Clearance report" onclick="event.stopPropagation(); jcOpenLcEntry(${lc.id}, '${lc.date}', ${esc(JSON.stringify(lc.machine))})">${jcHm(startMs)}</a>`
    : `<span class="jc-t-start">${jcHm(startMs)}</span>`) : '', endMs != null ? `<span class="jc-t-end">${jcHm(endMs)}</span>` : '']
  .filter(Boolean).join(' - ');
function jcOpenLcEntry(id, date, machine) {
  closeModal();
  Object.assign(lcState, { from: date, to: date, machine, search: '', highlight: id });
  setMode('reports');
  openLineClearancePage();
}
function jcStageTimeLines(job, stage, starts, log, key) {
  const lower = v => String(v || '').trim().toLowerCase();
  if (stage !== 'Ready to Deliver' && key) {
    const byEntries = jcRowTimeLines(job, stage, starts, log, key);
    if (byEntries) return byEntries;
    // Empty, while another row of this stage has its own entries (owner, 2026-11-30: E-1238's UV rows showed its
    // Emboss time - both are the Coatings stage): no times here.
    const pp = (job && job.particulars) || {};
    if (Object.keys(pp).some(k => k !== key && k !== JC_ROW_PAIR[key] && PARTICULARS_STAGE_MAP[k] === stage
      && Array.isArray(pp[k] && pp[k].entries) && pp[k].entries.some(x => x && String(x.qty == null ? '' : x.qty).trim() !== ''))) return [];
  }
  // Ready to Delivery Qty (owner, 2026-12-15): only its own date - the Dispatch Incharge's saves at the Ready
  // station - and the PM check. Pasting's times stay on the Pasting row; the delivery is in Deliveries.
  if (stage === 'Ready to Deliver') {
    const seen = new Set();
    const ownAll = log.filter(x => x.stage === 'Ready to Deliver').sort((a, b) => a.ms - b.ms)
      .filter(x => { if (seen.has(x.ms)) return false; seen.add(x.ms); return true; });
    // A green-dot check is not when it was ready - the first real save is; only checks: the first of them.
    const realSaves = ownAll.filter(x => !x.jobCard);
    let own = (realSaves.length ? realSaves : ownAll).map(x => x.ms);
    // Set by hand through the green dot (owner, 2026-12-15): that date / time.
    const ra = ((job.particulars || {}).delivered_cartons_qty || {}).ready_at;
    let readyDayOnly = '';
    if (ra && ra.at && isFinite(Date.parse(ra.at))) own = [Date.parse(ra.at)];
    else if (ra && /^\d{4}-\d{2}-\d{2}$/.test(String(ra.date || ''))) { own = []; readyDayOnly = ra.date.slice(8, 10) + '/' + ra.date.slice(5, 7); }
    // Only the first save - when the job was made ready (owner, 2026-12-15: a later check / correction added a second
    // time and it was not clear when the job was ready).
    const lines = own.slice(0, 1).map(ms => ({ ms, html: `<b title="First saved at the Ready to Deliver station - when it was ready">DI</b>: ${jcSpan(null, ms)}` }));
    if (readyDayOnly) lines.push({ ms: 0, html: `<b title="Set by hand - the day only">DI</b>: <span class="jc-t-end">${readyDayOnly}</span>` });
    const c = job.pm_check;
    const pmMs = c && c.at ? new Date(c.at).getTime() : NaN;
    if (isFinite(pmMs)) lines.push({ ms: pmMs, html: `<b title="Billed by the PM${c.by ? ' - ' + esc(c.by) : ''}">Bill</b>: ${jcSpan(null, pmMs)}` });
    return lines.sort((a, b) => a.ms - b.ms).map(l => l.html);
  }
  const mine = starts.filter(x => (x.sections || []).some(sec => LC_SECTION_STAGE[sec] === stage));
  const ofStage = log.filter(l => l.stage === stage).sort((a, b) => a.ms - b.ms);
  if (!ofStage.length && !mine.length) {
    // Nothing written: the day it was moved on - only a stage that is done. A stage the job has only reached (CTP done
    // -> Printing "active", waiting for its stock) has the time it was reached, not finished: it showed as the red end
    // time on a job nobody had printed (owner, 2026-12-25, E-2078).
    const st = job.stages && job.stages[STAGES.indexOf(stage)];
    const stMs = st && st.status === 'done' && st.at && !/^Skipped/.test(st.notes || '') ? new Date(st.at).getTime() : NaN;
    return isFinite(stMs) ? [jcSpan(null, stMs)] : [];
  }
  // One line per entry (owner, 2026-11-26, E-1548: two Die Cutting entries showed one time; both Printing runs ended
  // at the last entry). Each entry's start is QA's line clearance on its machine since that machine's entry before it
  // (the latest such, each used once); an entry with none shows its end alone. A QA start with no entry after it yet
  // (still running) shows alone.
  const sameM = (st, e) => !st.machine || !e.machine || lower(st.machine) === lower(e.machine);
  const qa = mine.map(x => ({ ...x, ms: new Date(x.start).getTime(), used: false })).filter(x => isFinite(x.ms)).sort((a, b) => a.ms - b.ms);
  const lines = [];
  ofStage.forEach((e, i) => {
    const prev = [...ofStage.slice(0, i)].reverse().find(p => lower(p.machine) === lower(e.machine) || !p.machine || !e.machine);
    const from = prev ? prev.ms : -Infinity;
    const cand = qa.filter(x => !x.used && sameM(x, e) && x.ms <= e.ms && x.ms > from);
    const st = cand.length ? cand[cand.length - 1] : null;
    if (st) st.used = true;
    lines.push({ ms: st ? st.ms : e.ms, html: jcSpan(st ? st.ms : null, e.ms, st && st.id ? { id: st.id, date: String(st.start).slice(0, 10), machine: st.machine } : null) });
  });
  for (const x of qa) {
    if (x.used) continue;
    const later = ofStage.some(e => sameM(x, e) && e.ms >= x.ms);
    if (!later) lines.push({ ms: x.ms, html: jcSpan(x.ms, null, x.id ? { id: x.id, date: String(x.start).slice(0, 10), machine: x.machine } : null) });
  }
  return lines.sort((a, b) => a.ms - b.ms).map(l => l.html);
}
// A row's times from its own saves (owner, 2026-11-26 - the timing check over every job): each entry of the row (or of
// its waste / sheets partner when it has none) gets its log time - the same machine, by order when the counts agree,
// else the same day; a save written twice in the log counts once; an entry with no log time shows its date (red).
// Only this row's machines: a 2nd coating (Emboss on its own machine) no longer lands on the UV row. Its start is QA's
// line clearance on its machine since that machine's save before it. null = the row has no entries (older jobs) - the
// stage's log then, as before.
function jcRowTimeLines(job, stage, starts, log, key) {
  const lower = v => String(v || '').trim().toLowerCase();
  const p = (job && job.particulars) || {};
  const entsOf = k => (p[k] && Array.isArray(p[k].entries) ? p[k].entries : []).filter(x => x && String(x.qty == null ? '' : x.qty).trim() !== '');
  let ents = entsOf(key);
  if (!ents.length && JC_ROW_PAIR[key]) ents = entsOf(JC_ROW_PAIR[key]);
  if (!ents.length) return null;
  const machines = new Set(ents.map(x => lower(x.machine)).filter(Boolean));
  const seen = new Set();
  const logs = log.filter(l => l.stage === stage && (!machines.size || !l.machine || machines.has(lower(l.machine))))
    .filter(l => { const k = lower(l.machine) + '|' + l.ms; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.ms - b.ms);
  const dayOf = ms => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  // Each entry -> its log time.
  // An entry's own time (saved with it since 2026-12-15, or set by hand through the green dot) wins; a day set by hand
  // with no time shows the day only. Older entries get their time from the history, as before.
  const pts = ents.map((e, i) => {
    const own = e.at ? Date.parse(e.at) : NaN;
    return { i, machine: e.machine || '', date: String(e.date || '').slice(0, 10), ms: isFinite(own) ? own : null, fixed: !!e.time_fixed };
  });
  const usedLog = new Set();
  // The history line of an entry that has its own time is that entry's - not another's.
  pts.forEach(pt => { if (pt.ms != null) logs.forEach(l => { if (Math.abs(l.ms - pt.ms) < 90000 && (!pt.machine || !l.machine || lower(l.machine) === lower(pt.machine))) usedLog.add(l); }); });
  const groups = new Map();
  pts.filter(pt => pt.ms == null && !pt.fixed).forEach(pt => { const k = lower(pt.machine); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(pt); });
  for (const [m, list] of groups) {
    const mine = logs.filter(l => !usedLog.has(l) && (!m || !l.machine || lower(l.machine) === m));
    // A green-dot check / correction is not an entry of its own: matched without them first.
    const real = mine.filter(l => !l.jobCard);
    const pick = real.length === list.length ? real : mine.length === list.length ? mine : null;
    if (pick) { list.forEach((pt, n) => { pt.ms = pick[n].ms; usedLog.add(pick[n]); }); continue; }
    for (const pt of list) {
      const hit = real.find(l => !usedLog.has(l) && pt.date && dayOf(l.ms) === pt.date)
        || mine.find(l => !usedLog.has(l) && pt.date && dayOf(l.ms) === pt.date);
      if (hit) { pt.ms = hit.ms; usedLog.add(hit); }
    }
  }
  // Order the saves; a date-only one sits at the end of its day.
  const endOfDay = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? new Date(+m[1], +m[2] - 1, +m[3], 23, 59).getTime() : NaN; };
  pts.forEach(pt => { pt.sort = pt.ms != null ? pt.ms : endOfDay(pt.date); });
  pts.sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.i - b.i);
  const sameM = (st, e) => !st.machine || !e.machine || lower(st.machine) === lower(e.machine);
  const qa = starts.filter(x => (x.sections || []).some(sec => LC_SECTION_STAGE[sec] === stage))
    .filter(x => !machines.size || !x.machine || machines.has(lower(x.machine)))
    .map(x => ({ ...x, ms: new Date(x.start).getTime(), used: false })).filter(x => isFinite(x.ms)).sort((a, b) => a.ms - b.ms);
  const lcOf = st => st && st.id ? { id: st.id, date: String(st.start).slice(0, 10), machine: st.machine } : null;
  const dm = d => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d); return m ? m[2] + '/' + m[1] : d; };
  const lines = [];
  pts.forEach((pt, n) => {
    const prev = [...pts.slice(0, n)].reverse().find(q => sameM(q, pt));
    const from = prev ? prev.sort : -Infinity;
    const cand = isFinite(pt.sort) ? qa.filter(x => !x.used && sameM(x, pt) && x.ms <= pt.sort && x.ms > from) : [];
    const st = cand.length ? cand[cand.length - 1] : null;
    if (st) st.used = true;
    const html = pt.ms != null ? jcSpan(st ? st.ms : null, pt.ms, lcOf(st))
      : [st ? jcSpan(st.ms, null, lcOf(st)) : '', pt.date ? `<span class="jc-t-end" title="Saved without a time">${dm(pt.date)}</span>` : ''].filter(Boolean).join(' - ');
    // Two machines on the row (E-1088: SORM-2 and SOLNA124-UV saved the same minute): each line names its machine.
    const tag = machines.size > 1 && pt.machine ? `<b>${esc(pt.machine)}</b>: ` : '';
    if (html) lines.push({ ms: st ? st.ms : pt.sort, html: tag + html });
  });
  for (const x of qa) {
    if (x.used) continue;
    if (!pts.some(pt => sameM(x, pt) && pt.sort >= x.ms)) lines.push({ ms: x.ms, html: jcSpan(x.ms, null, lcOf(x)) });
  }
  return lines.sort((a, b) => a.ms - b.ms).map(l => l.html);
}
// Long text in the job card's boxes (owner, 2026-11-27: "the long text gets hidden ... 1st priority is the text
// smaller"): a box whose text does not fit gets a smaller font, step by step down to 8.5px; still too long - the
// whole text shows on hover. Again as it is typed in.
// Still too long at 9.5px (owner, 2026-11-27: "it doesnt shift to another row regardless of having space"): the
// text shows wrapped onto more lines in the box's place; a click opens the box itself to type, and leaving it wraps again.
function jcFitInput(el) {
  if (!el || !el.isConnected) return;
  const old = el.nextElementSibling;
  if (old && old.classList.contains('jc-fit-wrap')) old.remove();
  el.classList.remove('jc-fit-hide');
  el.style.fontSize = '';
  if (el.dataset.fitTitle) { el.removeAttribute('title'); delete el.dataset.fitTitle; }
  if (!el.value || el.clientWidth <= 0) return;
  let size = parseFloat(getComputedStyle(el).fontSize) || 12;
  while (el.scrollWidth > el.clientWidth + 1 && size > 9.5) { size -= 0.5; el.style.fontSize = size + 'px'; }
  if (el.scrollWidth <= el.clientWidth + 1) return;
  if (document.activeElement === el) {   // being typed in: smaller still, the whole text on hover
    while (el.scrollWidth > el.clientWidth + 1 && size > 8.5) { size -= 0.5; el.style.fontSize = size + 'px'; }
    if (el.scrollWidth > el.clientWidth + 1 && !el.getAttribute('title')) { el.title = el.value; el.dataset.fitTitle = '1'; }
    return;
  }
  el.style.fontSize = '';
  const cs = getComputedStyle(el);
  const w = document.createElement('div');
  w.className = 'jc-fit-wrap';
  w.textContent = el.value;
  w.style.padding = cs.padding;
  w.style.minHeight = el.offsetHeight + 'px';
  if (el.readOnly) w.title = el.getAttribute('title') || '';
  else { w.title = 'Click to change'; w.onclick = () => { w.remove(); el.classList.remove('jc-fit-hide'); el.focus(); jcFitInput(el); }; }
  el.after(w);
  el.classList.add('jc-fit-hide');
}
function jcFitInputs(root) {
  (root || document).querySelectorAll('table.jc-part input[type="text"]').forEach(jcFitInput);
}
document.addEventListener('input', e => { const t = e.target; if (t && t.matches && t.matches('table.jc-part input[type="text"]')) jcFitInput(t); });
document.addEventListener('focusout', e => { const t = e.target; if (t && t.matches && t.matches('table.jc-part input[type="text"]')) setTimeout(() => jcFitInput(t), 0); });
// A sheets row written once for its waste row too: what is typed goes into the waste row's own boxes (owner, 2026-11-30).
['input', 'change'].forEach(ev => document.addEventListener(ev, e => {
  const t = e.target, id = t && t.dataset && t.dataset.mirror;
  if (!id) return;
  const m = document.getElementById(id);
  if (!m) return;
  // A waste row with nothing of its own (no quantity, empty box) stays empty - no waste row nobody recorded.
  const q = document.getElementById(id.replace(/-(details|name|signature)$/, '-quantity'));
  if (!m.value && q && !String(q.value || '').trim()) return;
  m.value = t.value;
}));
// Machine / Operator boxes on the job card (owner, 2026-11-30): the browser's own suggestions only listed what matched
// the text already in the box - "BOBST102" offered only BOBST102, a Signature with names offered nobody. A click
// shows the whole list: every machine of that stage, every operator of the machine(s) in Name. A machine replaces
// the box; an operator is added (or, ticked already, taken out). Typing narrows the list.
let _jcPickFor = null, _jcPickSilent = false;
function jcPickSplit(v) { return String(v || '').split(/\s*[&|]\s*/).map(s => s.trim()).filter(Boolean); }
function jcPickOptions(inp) {
  if (inp.dataset.jcPick === 'machine') {
    const dl = document.getElementById(inp.dataset.jcList);
    return dl ? [...new Set([...dl.options].map(o => String(o.value || '').trim()).filter(Boolean))] : [];
  }
  const nameEl = document.getElementById('p-' + inp.dataset.jcKey + '-name');
  const seen = new Set(), out = [];
  for (const m of String(nameEl ? nameEl.value : '').split(/[|+,&]/).map(s => s.trim()).filter(Boolean)) {
    for (const pn of personsForMachineName(m)) {
      const n = String((pn && pn.name) || '').trim();
      if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(n); }
    }
  }
  return out;
}
function jcPickClose() { const b = document.getElementById('jc-pick-pop'); if (b) b.remove(); _jcPickFor = null; }
function jcPickOpen(inp, typed) {
  if (!inp || inp.readOnly || !inp.isConnected) return;
  const person = inp.dataset.jcPick === 'person';
  let opts = jcPickOptions(inp);
  if (!opts.length && !(Array.isArray(operatorsList) && operatorsList.length) && typeof ensureOperatorsLoaded === 'function') {
    ensureOperatorsLoaded().then(() => { if (document.activeElement === inp) jcPickOpen(inp, typed); });
  }
  const chosen = new Set(jcPickSplit(inp.value).map(s => s.toLowerCase()));
  if (typed) {
    const q = (person ? jcPickSplit(inp.value).pop() || '' : inp.value).trim().toLowerCase();
    if (q) opts = opts.filter(o => o.toLowerCase().includes(q) || chosen.has(o.toLowerCase()));
  }
  let box = document.getElementById('jc-pick-pop');
  if (!box) { box = document.createElement('div'); box.id = 'jc-pick-pop'; box.className = 'jc-pick-pop'; document.body.appendChild(box); }
  _jcPickFor = inp;
  box.innerHTML = opts.length
    ? opts.map(o => `<button type="button" class="${chosen.has(o.toLowerCase()) ? 'on' : ''}" data-v="${esc(o)}">${person ? `<span class="jc-pick-tick">${chosen.has(o.toLowerCase()) ? '&#10003;' : ''}</span>` : ''}${esc(o)}</button>`).join('')
    : `<div class="jc-pick-empty">${person ? 'No operators on this machine - type the name' : 'No machines for this stage - type it'}</div>`;
  const r = inp.getBoundingClientRect();
  box.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 264)) + 'px';
  box.style.top = (r.bottom + 2) + 'px';
  box.style.minWidth = Math.max(180, r.width) + 'px';
  box.onmousedown = e => e.preventDefault();   // the box keeps the focus
  box.onclick = e => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    const v = b.dataset.v;
    if (person) {
      const parts = jcPickSplit(inp.value), i = parts.findIndex(x => x.toLowerCase() === v.toLowerCase());
      if (i >= 0) parts.splice(i, 1); else parts.push(v);
      inp.value = parts.join(' & ');
    } else inp.value = v;
    _jcPickSilent = true;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    _jcPickSilent = false;
    if (person) jcPickOpen(inp); else jcPickClose();
  };
}
document.addEventListener('focusin', e => { const t = e.target; if (t && t.dataset && t.dataset.jcPick) jcPickOpen(t); });
document.addEventListener('click', e => { const t = e.target; if (t && t.dataset && t.dataset.jcPick && _jcPickFor !== t) jcPickOpen(t); });
document.addEventListener('input', e => { const t = e.target; if (!_jcPickSilent && t && t.dataset && t.dataset.jcPick && _jcPickFor === t) jcPickOpen(t, true); });
document.addEventListener('focusout', e => { if (e.target === _jcPickFor) setTimeout(() => { if (document.activeElement !== _jcPickFor) jcPickClose(); }, 120); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _jcPickFor) jcPickClose(); });
window.addEventListener('scroll', () => { if (_jcPickFor) jcPickClose(); }, true);
async function fillJcStageTimes(job) {
  const slots = [...document.querySelectorAll('.jc-stage-time')];
  if (!slots.length || !job || !job.id) return;
  job = { ...job, particulars: coatSplitParticulars(job) };
  let starts = [];
  try { starts = await api('GET', '/api/jobs/' + job.id + '/qa-starts'); } catch (e) { starts = []; }
  if (!Array.isArray(job.log)) { try { job.log = await loadJobLog(job.id); } catch (e) { /* times from the QA starts only */ } }
  const log = jcStageLog(job);
  for (const el of document.querySelectorAll('.jc-stage-time')) {
    const lines = jcStageTimeLines(job, el.dataset.stage, Array.isArray(starts) ? starts : [], log, el.dataset.key);
    el.innerHTML = lines.map(l => `<div>${l}</div>`).join('');
    // The times take the saved date's place; a row that can be edited opens the date box on a click.
    const td = el.closest('td');
    if (td) {
      td.classList.toggle('jc-has-time', lines.length > 0);
      const inp = td.querySelector('input');
      const editable = inp && !inp.readOnly;
      el.style.cursor = editable ? 'pointer' : '';
      el.title = editable ? 'Click to change the saved date' : '';
      el.onclick = editable ? () => { td.classList.remove('jc-has-time'); inp.focus(); } : null;
    }
  }
}

const PARTICULARS_STAGE_MAP = {
  printed_sheets_qty: 'Printing', printed_waste_sheets: 'Printing',
  coating_sheets_qty: 'Coatings', uv_waste_sheets: 'Coatings',
  embellish_sheets_qty: 'Coatings', embellish_waste_sheets: 'Coatings',
  die_cutting_sheets: 'Die Cutting', die_cutting_waste: 'Die Cutting',
  sorted_cartons_qty: 'Sorting', sorted_cartons_waste: 'Sorting',
  pasted_cartons_qty: 'Pasting', pasting_waste_qty: 'Pasting',
  delivered_cartons_qty: 'Ready to Deliver',
};

function logOperatorForStage(log, stageName) {
  if (!log || !stageName) return { name: '', machine: '', time: '' };
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (!e || !e.by) continue;
    const m = /^(.+?)\s*·\s*([^()]+?)\s*\((.+?)\)$/.exec(String(e.by));
    if (m && m[3].trim() === stageName) return { name: m[1].trim(), machine: m[2].trim(), time: e.time || '' };
    const m2 = /^(.+?)\s*\((.+?)\)$/.exec(String(e.by));
    if (m2 && m2[2].trim() === stageName) return { name: m2[1].trim(), machine: '', time: e.time || '' };
  }
  return { name: '', machine: '', time: '' };
}

// Lazy-load operatorsList (machines + persons) so the job card's
// Name / Signature dropdowns have data. Safe to call repeatedly —
// no-op when the list is already populated or the fetch is in flight.
let _operatorsLoadingPromise = null;
function ensureOperatorsLoaded() {
  if (Array.isArray(operatorsList) && operatorsList.length) return Promise.resolve();
  if (_operatorsLoadingPromise) return _operatorsLoadingPromise;
  const canFetch = (typeof isAdmin === 'function' && isAdmin())
    || (typeof isProductionManager === 'function' && isProductionManager())
    || (typeof hasRole === 'function' && hasRole('ceo'));
  if (!canFetch) return Promise.resolve();
  _operatorsLoadingPromise = api('GET', '/api/operators')
    .then(ops => { operatorsList = Array.isArray(ops) ? ops : []; refreshParticularsDatalists(); })
    .catch(() => {})
    .finally(() => { _operatorsLoadingPromise = null; });
  return _operatorsLoadingPromise;
}

// Machines that handle the given stage index. Uses each operator's
// stage_indices array (multi-stage machines) with a fallback to the
// legacy single stage_index.
function machinesForStage(stageIdx) {
  const out = [];
  for (const o of (operatorsList || [])) {
    const idxs = (Array.isArray(o.stage_indices) && o.stage_indices.length) ? o.stage_indices : [o.stage_index];
    if (idxs.includes(stageIdx)) out.push(o);
  }
  return out;
}
// Persons on a given machine (by machine name).
function personsForMachineName(name) {
  const norm = String(name || '').trim().toLowerCase();
  if (!norm) return [];
  const op = (operatorsList || []).find(o => String(o.name || '').trim().toLowerCase() === norm);
  return op && Array.isArray(op.persons) ? op.persons : [];
}
// Rebuild the datalists after operatorsList arrives — the modal's
// already open by then, so we hydrate <datalist> elements in place
// instead of re-rendering the whole particulars table.
function refreshParticularsDatalists() {
  document.querySelectorAll('datalist[data-particulars-stage]').forEach(dl => {
    const stageName = dl.dataset.particularsStage;
    const stageIdx = STAGES.indexOf(stageName);
    if (stageIdx < 0) return;
    dl.innerHTML = machinesForStage(stageIdx)
      .map(m => `<option value="${esc(m.name)}"></option>`).join('');
  });
  // Signature datalists are per-row and depend on the row's current
  // Name input value. Refresh each.
  document.querySelectorAll('datalist[data-particulars-persons]').forEach(dl => {
    const key = dl.dataset.particularsPersons;
    const nameEl = document.getElementById(`p-${key}-name`);
    const current = nameEl ? nameEl.value : '';
    dl.innerHTML = personsForMachineName(current)
      .map(pn => `<option value="${esc(pn.name || '')}"></option>`).join('');
  });
}
// Called from the Name input's oninput — regenerates the sibling
// persons datalist so Signature suggestions match the machine.
function refreshRowPersonsList(key) {
  const dl = document.getElementById(`p-${key}-persons-list`);
  if (!dl) return;
  const nameEl = document.getElementById(`p-${key}-name`);
  const current = nameEl ? nameEl.value : '';
  dl.innerHTML = personsForMachineName(current)
    .map(pn => `<option value="${esc(pn.name || '')}"></option>`).join('');
}

// Opens a native date picker for a particulars-row's Details field, so a
// PM entering a manual correction picks the date instead of typing it —
// enforcing the app's dd/mm/yyyy format and eliminating typos.
//   • Single-date row: opens the OS calendar picker directly (temporary
//     invisible date input anchored over the button — browsers block
//     showPicker() on off-screen elements, so it must be visibly anchored).
//   • Multi-date row (pipe-joined, N entries on different days): opens a
//     small popover with N labeled date inputs, so each pass's date can be
//     re-picked independently. On Save the joined value is written back
//     as "dd/mm/yyyy | dd/mm/yyyy | …" and the server's entries[] resync
//     (which requires every segment to parse as a valid dd/mm/yyyy) picks
//     it up in one go.
// The Details TEXT input itself is untouched in every case — the value
// stays visible as the primary display, this just writes back to it.
function pickDetailsDate(btn, targetId) {
  const targetEl = document.getElementById(targetId);
  if (!targetEl || !btn) return;
  const cur = (targetEl.value || '').trim();
  const segments = cur ? cur.split('|').map(s => s.trim()) : [''];
  if (segments.length >= 2) {
    openMultiDatePickerPopover(btn, targetEl, segments);
    return;
  }
  // Single-date fast path — native OS picker, no popover UI at all.
  const rect = btn.getBoundingClientRect();
  const picker = document.createElement('input');
  picker.type = 'date';
  picker.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;opacity:0;border:0;padding:0;margin:0;z-index:9999;`;
  document.body.appendChild(picker);
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cur);
  if (m) picker.value = `${m[3]}-${m[2]}-${m[1]}`;
  const cleanup = () => { if (picker.parentNode) picker.parentNode.removeChild(picker); };
  picker.addEventListener('change', () => {
    if (picker.value) {
      const [y, mo, d] = picker.value.split('-');
      targetEl.value = `${d}/${mo}/${y}`;
      targetEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
    cleanup();
  });
  picker.addEventListener('blur', () => setTimeout(cleanup, 200));
  picker.focus();
  try {
    if (typeof picker.showPicker === 'function') picker.showPicker();
    else picker.click();
  } catch (_) { picker.click(); }
}
// Popover for a multi-pass Details value — one date input per segment.
// Save writes the pipe-joined dd/mm/yyyy string back to the text field.
function openMultiDatePickerPopover(btn, targetEl, segments) {
  document.querySelectorAll('.jc-details-popover').forEach(p => p.remove());
  const isoOf = (dmy) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dmy || '').trim());
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  };
  const btnRect = btn.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'jc-details-popover';
  pop.style.cssText = `position:fixed;top:${btnRect.bottom + 4}px;left:${Math.max(8, btnRect.right - 260)}px;background:#fff;border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,0.15);padding:12px;z-index:9999;width:260px;`;
  pop.innerHTML = `
    <div style="font-size:11px;font-weight:600;color:var(--text2);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px;">Pick date for each pass</div>
    ${segments.map((s, i) => `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
        <span style="font-size:12px;color:var(--text2);width:52px;">Pass ${i+1}</span>
        <input type="date" data-idx="${i}" value="${isoOf(s)}" style="flex:1;padding:5px 6px;border:1px solid var(--border);border-radius:5px;font-size:12px;">
      </div>`).join('')}
    <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:10px;">
      <button type="button" class="btn btn-sm" data-cancel>Cancel</button>
      <button type="button" class="btn btn-sm btn-primary" data-save>Save</button>
    </div>`;
  document.body.appendChild(pop);
  const close = () => {
    pop.remove();
    document.removeEventListener('mousedown', outsideHandler, true);
  };
  const outsideHandler = (e) => {
    if (!pop.contains(e.target) && e.target !== btn) close();
  };
  setTimeout(() => document.addEventListener('mousedown', outsideHandler, true), 0);
  pop.querySelector('[data-cancel]').addEventListener('click', close);
  pop.querySelector('[data-save]').addEventListener('click', () => {
    const dmyOf = (iso) => {
      const [y, mo, d] = String(iso || '').split('-');
      return (y && mo && d) ? `${d}/${mo}/${y}` : '';
    };
    const parts = [...pop.querySelectorAll('input[type="date"]')].map(el => dmyOf(el.value));
    // Server requires EVERY segment to parse as a valid date — otherwise
    // the whole entries[].date resync is silently skipped. So refuse to
    // save if any pass was left blank; better to nag than to silently
    // ignore a well-meant edit.
    if (parts.some(p => !p)) {
      notify('Fill in a date for every pass before saving.');
      return;
    }
    targetEl.value = parts.join(' | ');
    targetEl.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  });
}

// A die + coating run (owner, 2026-12-12): the coating's sheets row says it was done at the same time as Die Cutting
// - the sheets count under Die Cutting. Part of the row in such a run: how many sheets.
const JC_WITH_DIE_ROWS = new Set(['embellish_sheets_qty', 'coating_sheets_qty']);
// Each coating's own rows behave as the section's row they come from.
COAT_SECTIONS.forEach(sec => roleById(sec.role).finishes.forEach(fin => {
  const top = coatRowKey(sec.sheets, fin), bot = coatRowKey(sec.waste, fin);
  PARTICULARS_STAGE_MAP[top] = PARTICULARS_STAGE_MAP[bot] = 'Coatings';
  JC_STAGE_TIME_KEYS.add(top); JC_STAGE_TIME_KEYS.add(bot);
  JC_ROW_PAIR[top] = bot; JC_ROW_PAIR[bot] = top;
  JC_PAIR_TOPS.add(top); JC_WITH_DIE_ROWS.add(top);
}));
// What the open job card's coating rows were drawn from (see collectParticulars).
let jcCoatForm = null;
function jcWithDieNote(p, key) {
  if (!JC_WITH_DIE_ROWS.has(key)) return '';
  const ents = p && p[key] && Array.isArray(p[key].entries) ? p[key].entries.filter(e => e && String(e.qty || '').trim()) : [];
  for (const [flag, stage] of [['with_die', 'Die Cutting'], ['with_print', 'Printing']]) {
    const run = ents.filter(e => e[flag]);
    if (!run.length) continue;
    if (run.length === ents.length) return `Done at the same time as ${stage}`;
    const n = run.reduce((a, e) => a + (parseFloat(String(e.qty).replace(/[^0-9.\-]/g, '')) || 0), 0);
    return `${n.toLocaleString()} sheets done at the same time as ${stage}`;
  }
  return '';
}
function particularsTable(p, job, opts) {
  opts = opts || {};
  const coatJob = { ...(job || {}), particulars: p || {} };
  coatJob._coatFin = Object.fromEntries(COAT_SECTIONS.map(sec => [sec.role, coatSectionFinishes(coatJob, sec)]));
  jcCoatForm = { job: coatJob, edited: !!opts.formEdited };
  p = coatSplitParticulars(coatJob);
  const get = (k, sub) => esc((p[k] && p[k][sub]) || '');
  const raw = (k, sub) => (p[k] && p[k][sub]) || '';
  const log = job && Array.isArray(job.log) ? job.log : [];
  // Build one machines datalist per relevant stage (dedup) so multiple
  // rows for the same stage (e.g. Printed Sheets + Printed Waste both
  // point at Printing) share a single option list.
  // A coating's own row: each box's drawn value, so a save knows which were changed.
  const wasAttr = (key, val) => (COAT_ROW_INFO[key] ? ` data-was="${val}"` : '');
  const jobParticularsRows = particularsRowsFor(coatJob);
  const stagesUsed = new Set();
  jobParticularsRows.filter(r => !CTP_PARTICULARS_KEYS.has(r.key)).forEach(r => {
    const stage = PARTICULARS_STAGE_MAP[r.key];
    if (stage) stagesUsed.add(stage);
  });
  const machineDatalists = [...stagesUsed].map(stage => {
    const stageIdx = STAGES.indexOf(stage);
    const machines = stageIdx >= 0 ? machinesForStage(stageIdx) : [];
    const id = 'p-machines-' + stage.replace(/[^a-z0-9]/gi, '-').toLowerCase();
    return `<datalist id="${id}" data-particulars-stage="${esc(stage)}">${
      machines.map(m => `<option value="${esc(m.name)}"></option>`).join('')
    }</datalist>`;
  }).join('');
  // Green/yellow dot beside a stage row's label — a click-through to that
  // stage's Station entry (no PIN) for holders of the job_btn_operator_entry
  // Access Register row.
  const canEntryDot = job.id && seeBtn('job_btn_operator_entry');
  // Read only unless the Particulars row is at Edit (Super Admin always) -
  // owner, 2026-10-14; it was Super Admin only (2026-10-01). Changes go
  // through the green ▶ Station entry.
  const jcStageRowsLocked = !(isSuperAdmin() || hasPerm('job_btn_particulars'));
  // Carton Shipper (ready_packets_qty, recorded by Ready to Deliver) has its
  // own row under Ready to Delivery Qty - it used to share that row's
  // Quantity as "cartons | shipper" (owner, 2026-10-13). App only: the
  // printed job card still shows them together.
  const rowList = jobParticularsRows
    .filter(r => !CTP_PARTICULARS_KEYS.has(r.key))
    .flatMap(r => r.key === 'delivered_cartons_qty'
      ? [r, { key: 'ready_packets_qty', label: 'Carton Shipper', stageOf: 'delivered_cartons_qty' },
            { key: 'loose_shipper_qty', label: 'Loose Carton Shipper', stageOf: 'delivered_cartons_qty' }]
      : [r]);
  // A row's Details / Name / Signature as shown.
  const shownVals = r => {
    const stage = PARTICULARS_STAGE_MAP[r.stageOf || r.key];
    // Only fill Name/Signature once the operator has actually submitted at
    // this stage. No pre-fill from the top-of-card MACHINE NAME field —
    // that would double up on the print and misrepresent who did the work.
    // From the Station log only for a row with a quantity of its own (owner, 2026-11-30: E-1238's empty UV rows
    // showed the die operator who did its Emboss - both are saved as the Coatings stage).
    const hasQty = String((p[r.key] && p[r.key].quantity) || '').trim() !== '';
    const op = hasQty ? logOperatorForStage(log, stage) : { name: '', machine: '', time: '' };
    // Ready to Delivery Qty (owner, 2026-12-15): who saved it at the Ready station - Pasting's names were copied
    // onto it when Pasting finished. Nobody saved there yet: empty.
    // Carton Shipper / Loose Carton Shipper too (owner, 2026-12-23): Pasting's qty is copied onto them, never its
    // machine / people - those rows show who checked them at Ready to Deliver.
    const readyBy = JC_NO_DATE_ROWS.has(r.key) ? jcReadyByline(job) : null;
    const nameVal = readyBy ? esc(readyBy.machines.join(' | ')) : get(r.key, 'name') || esc(op.machine);
    const sigVal  = readyBy ? esc(readyBy.people.join(' | ')) : get(r.key, 'signature') || esc(op.name);
    // Details shows each entry's own DATE (no time — entries never
    // carried a time component, and reports only ever read entries[]
    // .date, never the old timestamp string). Same dedupe-or-pipe-join
    // pattern as Name/Signature: one date shown once when every entry
    // shares it, pipe-joined when they differ — and editable the same
    // way (see the server's entries[] resync on save).
    const entriesForRow = Array.isArray(p[r.key] && p[r.key].entries) ? p[r.key].entries : [];
    const detailsFromEntries = entriesForRow.length
      ? [...new Set(entriesForRow.map(e => e && e.date ? fmtDMY(e.date) : '').filter(Boolean))].join(' | ')
      : '';
    const detailsVal = JC_NO_DATE_ROWS.has(r.key) ? '' : detailsFromEntries ? esc(detailsFromEntries) : (get(r.key, 'details') || esc(op.time));
    return { stage, nameVal, sigVal, detailsVal };
  };
  // A sheets row and its waste row are one entry (owner, 2026-11-30): when their Details, Machine and Signature are
  // the same they are written once across both rows; the waste row keeps its own (hidden) boxes, filled as typed.
  const pairMerged = new Set(), pairBottom = new Set(), pairTop = new Set();
  rowList.forEach((r, i) => {
    const w = rowList[i + 1];
    if (!w || !JC_PAIR_TOPS.has(r.key) || JC_ROW_PAIR[r.key] !== w.key) return;
    pairTop.add(r.key); pairBottom.add(w.key);
    const a = shownVals(r), b = shownVals(w);
    // Both empty: kept apart, so typing a name on the sheets row doesn't make a waste row nobody recorded.
    // Older jobs too (owner, 2026-11-30): a waste box left empty, or the same date with a time, counts as the same.
    if ((a.detailsVal || a.nameVal || a.sigVal) && jcPairSame(a.detailsVal, b.detailsVal, true) && jcPairSame(a.nameVal, b.nameVal) && jcPairSame(a.sigVal, b.sigVal)) { pairMerged.add(r.key); pairMerged.add(w.key); }
  });
  const rows = rowList
    .map(r => {
      const stage = PARTICULARS_STAGE_MAP[r.stageOf || r.key];
      const entryDot = (canEntryDot && stage)
        ? ` <span onclick="openStationEntryFromJob(${job.id}, '${r.stageOf || r.key}')" title="Open the ${esc(stage)} operator entry at the Station — edit this quantity there and come straight back" style="color:#16a34a;font-weight:900;font-size:26px;line-height:1;margin-left:6px;vertical-align:middle;cursor:pointer;">&#9656;</span>`
        : '';
      const { nameVal, sigVal, detailsVal } = shownVals(r);
      const qtySum = r.key === 'delivered_cartons_qty' ? jcSummedQty((p[r.key] || {}).quantity) : null;
      const qtyDisplay = qtySum != null ? String(qtySum) : get(r.key, 'quantity');
      // Wire the Name input to the stage's shared machines datalist,
      // and the Signature input to a per-row persons datalist that
      // gets rebuilt whenever Name changes (via refreshRowPersonsList).
      // Pre-populate the persons datalist based on the current name
      // value so a reload with existing data still shows suggestions.
      const machinesListId = stage
        ? 'p-machines-' + stage.replace(/[^a-z0-9]/gi, '-').toLowerCase()
        : '';
      const personsListId = `p-${r.key}-persons-list`;
      const personsOpts = personsForMachineName(nameVal)
        .map(pn => `<option value="${esc(pn.name || '')}"></option>`).join('');
      // Production rows are the Station's to record: read-only on the job
      // card for everyone but a Super Admin (the server enforces it too) -
      // the green ▶ in Quantity opens that stage's operator entry instead.
      const locked = jcStageRowsLocked && !!stage;
      // Each stage's time (owner, 2026-11-11), filled in once QA's starts arrive - see fillJcStageTimes.
      const stageTimeSlot = stage && JC_STAGE_TIME_KEYS.has(r.key) && job && job.id ? `<div class="jc-stage-time" data-stage="${esc(stage)}" data-key="${esc(r.key)}"></div>` : '';
      const lockAttr = locked ? ` readonly title="Recorded at the Station - use the green ▶ to change it there"` : '';
      // Machine / Operator: the full list on a click, whatever is in the box (owner, 2026-11-30 - see jcPickOpen).
      const namePick = machinesListId && !locked ? ` data-jc-pick="machine" data-jc-list="${machinesListId}"` : '';
      const sigPick = !locked ? ` data-jc-pick="person" data-jc-key="${r.key}"` : '';
      const trCls = [locked ? 'jc-row-locked' : '', pairTop.has(r.key) ? 'jc-pair-top' : '', pairBottom.has(r.key) ? 'jc-pair-bot' : ''].filter(Boolean).join(' ');
      const merged = pairMerged.has(r.key), bottom = merged && pairBottom.has(r.key);
      const w = merged && !bottom ? JC_ROW_PAIR[r.key] : null;   // the waste row this one also writes for
      const rs = w ? ' rowspan="2"' : '';
      const mir = part => w ? ` data-mirror="p-${w}-${part}"` : '';
      const withDie = jcWithDieNote(p, r.key);
      const withDieHtml = withDie ? `<div style="color:#1d4ed8;font-weight:700;font-size:12px;margin-top:2px;" title="Embellishment / coating and die cutting in one run on the same machine - the sheets count under Die Cutting">${esc(withDie)}</div>` : '';
      const qtyTd = `<td><div style="display:flex;align-items:center;"><input type="text" id="p-${r.key}-quantity"  value="${qtyDisplay}"${wasAttr(r.key, qtyDisplay)}${qtySum != null ? ` data-sum="${qtySum}" title="The entries added up: ${get(r.key, 'quantity')}"` : ''}${lockAttr} style="flex:1;min-width:0;">${entryDot}</div>${withDieHtml}${bottom
        ? `<input type="hidden" id="p-${r.key}-details" value="${detailsVal}"${wasAttr(r.key, detailsVal)}><input type="hidden" id="p-${r.key}-name" value="${nameVal}"${wasAttr(r.key, nameVal)}><input type="hidden" id="p-${r.key}-signature" value="${sigVal}"${wasAttr(r.key, sigVal)}>` : ''}</td>`;
      if (bottom) return `
    <tr${trCls ? ` class="${trCls}"` : ''}>
      <td class="jc-row-label">${r.label}</td>
      ${qtyTd}
    </tr>`;
      return `
    <tr${trCls ? ` class="${trCls}"` : ''}>
      <td class="jc-row-label">${r.label}</td>
      <td class="jc-details-cell"${rs}>
        <input type="text" id="p-${r.key}-details" value="${detailsVal}"${wasAttr(r.key, detailsVal)}${lockAttr}${mir('details')}>
        ${locked ? '' : `<button type="button" class="jc-details-pick" onclick="pickDetailsDate(this, 'p-${r.key}-details')" title="Pick a date">Date</button>`}
        ${stageTimeSlot}
      </td>
      ${qtyTd}
      <td${rs}><input type="text" id="p-${r.key}-name"      value="${nameVal}"${wasAttr(r.key, nameVal)}${JC_NO_DATE_ROWS.has(r.key) ? ` data-shown="${nameVal}"` : ''} placeholder="Machine" autocomplete="off"${namePick} oninput="refreshRowPersonsList('${r.key}')" onchange="refreshRowPersonsList('${r.key}')"${lockAttr}${mir('name')}><datalist id="${personsListId}" data-particulars-persons="${r.key}">${personsOpts}</datalist></td>
      <td${rs}><input type="text" id="p-${r.key}-signature" value="${sigVal}"${wasAttr(r.key, sigVal)}${JC_NO_DATE_ROWS.has(r.key) ? ` data-shown="${sigVal}"` : ''} placeholder="Operator" autocomplete="off"${sigPick}${lockAttr}${mir('signature')}></td>
    </tr>`;
    }).join('');
  if (job && job.id) setTimeout(() => fillJcStageTimes(job), 0);
  // Opened from the list, the job has no log yet (see loadJobLog): draw the table again once it arrives, so rows
  // whose Name / Signature come from the log fill in - unless someone is already typing in it.
  if (job && job.id && !Array.isArray(job.log)) {
    loadJobLog(job.id).then(log => {
      const wrap = document.getElementById('jc-particulars-wrap');
      if (!wrap || !wrap.isConnected || wrap.contains(document.activeElement)) return;
      const ed = document.getElementById('f-editing-id');
      if (ed && ed.value && parseInt(ed.value, 10) !== job.id) return;   // another job's card is open now
      wrap.innerHTML = particularsTable(p, { ...job, log }, opts);
    }).catch(() => { /* the table stands without the log's names */ });
  }
  setTimeout(() => jcFitInputs(), 30);   // long text shrinks to fit (owner, 2026-11-27)
  return `
    ${machineDatalists}
    <table class="jc-part">
      <tr>
        <th class="jc-row-label">Particulars</th>
        <th>Details</th>
        <th>Quantity</th>
        <th>Name</th>
        <th>Signature</th>
      </tr>
      ${rows}
      <tr>
        <td class="jc-row-label">Comments</td>
        <td colspan="4"><textarea id="p-comments" placeholder="Any comments...">${esc(p.comments||'')}</textarea></td>
      </tr>
    </table>`;
}

// Live-updates the particulars table when a coating checkbox is ticked or
// unticked — specifically so ticking an embellishment finish (Emboss /
// Color Seal / Dripup / Cylinder Emboss / Hot Foiling) immediately shows
// its own Sheets/Waste row (see particularsRowsFor), without losing
// whatever's already typed into the other rows. Only wired to the coating
// checkboxes in the normal edit/create flow — Adjust mode, the Manager
// station modal, and CEO view-only all lock those checkboxes, so this
// never fires there and never needs to know about those opts.
function refreshJobFormParticulars() {
  const wrap = document.getElementById('jc-particulars-wrap');
  if (!wrap) return;
  const editingId = parseInt((document.getElementById('f-editing-id') || {}).value, 10) || 0;
  const baseJob = editingId ? (jobs.find(x => x.id === editingId) || {}) : {};
  const liveCoatings = [...document.querySelectorAll('input[name="f-coatings"]:checked')].map(c => c.value);
  const snapshot = collectParticulars();
  const mergedParticulars = { ...(baseJob.particulars || {}), ...snapshot };
  const syntheticJob = { ...baseJob, coatings: liveCoatings };
  wrap.innerHTML = particularsTable(mergedParticulars, syntheticJob, { formEdited: true });
}

function jobForm(j={}, opts) {
  opts = opts || {};
  const coatings = Array.isArray(j.coatings) ? j.coatings : [];
  const v = x => esc(x||'');
  // Paper picker inputs. Same shape specsSection used to compute; moved
  // up here so the picker can live in Row 3 alongside Size / GSM (one
  // paper-related control instead of the old two-spot split that
  // confused managers).
  const currentItemId = j && j.inventory_item_id;
  const currentItem   = currentItemId ? inventoryAll.find(i => i.id === currentItemId) : null;
  const currentLabel  = currentItem ? paperGroupLabel(currentItem) : '';
  const currentBalance = currentItem
    ? paperGroupMembers(currentItem).reduce((a, x) => a + (x.current_balance || 0), 0)
    : 0;
  // P.O. Qty is the job's own PO for every job - MIL members included
  // (owner, 2026-10-05; it used to show the group's MIL Qty here). The
  // group's standing MIL Qty lives on the GROUP's own edit card, which
  // relabels this field itself (openGroupEdit).
  const qtyLabelHtml = `<span class="jc-lbl">P.O. Qty</span>`;
  const qtyValueForForm = j.qty;
  return `
    <img class="jc-watermark-screen" src="/logo.png" alt="">
    <input type="hidden" id="f-editing-id" value="${j.id ? esc(j.id) : ''}">
    <div class="jc-header">
      <div style="display:flex;flex-direction:column;gap:2px;">
        <div class="jc-serial">${j.id ? 'E-'+j.id : ''}</div>
        <div class="jc-head-opts" style="display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 14px;font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.3px;">
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span style="font-weight:600;">Priority:</span>
            <select id="f-priority" style="padding:1px 6px;font-size:11px;border:1px solid var(--border);border-radius:4px;background:#fff;text-transform:none;letter-spacing:0;">
              ${(() => {
                const cur = normalizePriority(j.priority);
                return PRIORITY_LEVELS.map(p => `<option ${cur === p ? 'selected' : ''}>${p}</option>`).join('');
              })()}
            </select>
          </span>
          <!-- Shade-card flag: mirrors the URGENT slot on the printed card.
               When ticked, the print card shows a big green SHADE CARD banner
               under the E-number so the floor knows this run is a proof, not
               production. Distinct from Row 7's shade_card approval box. -->
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
            <input type="checkbox" id="f-is-shade-card" ${j.is_shade_card ? 'checked' : ''} onchange="shadeCardTickChanged()" style="width:14px;height:14px;margin:0;accent-color:#be185d;cursor:pointer;">
            <span style="font-weight:600;">Shade Card</span>
          </label>
          <!-- Job type (owner, 2026-12-03): 1 New product, 2 Design changed (goes to Design before CTP), 3 Repeat,
               4 Shade card (the tick beside it). -->
          <!-- As ticks like Shade Card (owner, 2026-12-03): New product / Repeat (one of them), Artwork changed on top
               (opens the Artwork changes box; the job goes to Design before CTP). A new card starts New product. -->
          ${(() => {
            // A Shade Card can be a New product or Artwork changed too (owner, 2026-12-05).
            const t = j.job_type || (j.id ? '' : 'new_product');
            const box = (id, on, label, color, title) => `<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;" title="${title}"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} onchange="jobTypeTicked('${id}')" style="width:14px;height:14px;margin:0;accent-color:${color};cursor:pointer;"><span style="font-weight:600;">${label}</span></label>`;
            return box('f-jt-new', t === 'new_product', 'New product', '#7c3aed', 'First printing of a new product - Design verifies it before CTP')
              + box('f-jt-repeat', t === 'repeat' || (t === 'design_change' && !j.is_shade_card), 'Repeat', '#2563eb', 'An old job printed again')
              + box('f-jt-artwork', t === 'design_change', 'Artwork changed', '#0284c7', 'The artwork changed - the job goes to Design before CTP; the designers write the changes below');
          })()}
          <!-- Client portal opt-in: tick to expose this job to a matching
               client-role account. Server also enforces company + delivered-
               2-day cutoff filters in GET /api/client/jobs. -->
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;" title="Expose this job on the client portal for the matching client account.">
            <input type="checkbox" id="f-client-visible" ${j.client_visible ? 'checked' : ''} style="width:14px;height:14px;margin:0;accent-color:#1e40af;cursor:pointer;">
            <span style="font-weight:600;">Show to client</span>
          </label>
        </div>
      </div>
      <img src="/logo.png" alt="Supreme Art">
    </div>
    <div class="jc-title">JOB CARD</div>
    <div class="jc-doc-code">PRD/QR/002</div>
    <table class="jc-form">
      <tr>
        <td><span class="jc-lbl">Date</span><input type="date" id="f-dateissued" value="${v(j.dateissued || (j.id ? '' : localDateISO()))}">${j.po_date ? `<div style="font-size:12px;font-weight:700;margin-top:2px;" title="The PO's date - from the PO Register">PO date: ${esc(fmtDMY(j.po_date))}</div>` : ''}</td>
        <td><span class="jc-lbl">Received by LM</span>${(() => { const d = jcLmReceivedISO(j); return `<div style="padding:4px 0;font-size:14px;${d ? '' : 'color:#9ca3af;'}" title="Filled when CTP sends the job on to Pending Stock">${d ? esc(fmtDMY(d)) : 'When CTP is done'}</div>`; })()}</td>
        <td><span class="jc-lbl">Deadline</span><input type="date" id="f-deadline" value="${v(j.deadline)}">${j.po_due_date ? `<div style="font-size:12px;font-weight:700;margin-top:2px;" title="The client's delivery date - from the PO Register. The date above is the one we planned.">Due date: ${esc(fmtDMY(j.po_due_date))}</div>` : ''}</td>
        <td>${qtyLabelHtml}<input type="text" id="f-qty" value="${v(qtyValueForForm)}"></td>
        <td colspan="2">
          <span class="jc-lbl">Machine Name</span>
          ${(() => {
            // The Machine Name is the PM's (or the duplicated job's) - an entry never changes it (owner, 2026-12-28:
            // it showed QC after QC wrote the printed sheets). Printed on another printing machine: a note under it.
            const printed = printedOnElsewhere(j);
            return `<select id="f-machine"><option value="">—</option>${(printingMachines && printingMachines.length ? printingMachines : MACHINES).map(m=>`<option ${j.machine===m?'selected':''}>${esc(m)}</option>`).join('')}${j.machine && !((printingMachines && printingMachines.length ? printingMachines : MACHINES).includes(j.machine))?`<option selected>${esc(j.machine)}</option>`:''}</select>`
              + (printed.length ? `<div class="jc-printed-note">Printed on ${esc(printed.join(' + '))}</div>` : '');
          })()}
        </td>
        <td class="jc-dz" title="Design checks the UPS"><span class="jc-lbl">Ups</span><input type="text" id="f-ups" value="${v(j.ups)}" oninput="jobCartonQtySync()"></td>
      </tr>
      <tr>
        <td colspan="4"><span class="jc-lbl">Job Name *</span><input type="text" id="f-name" class="lc-input" value="${v(j.name)}" placeholder="e.g. biscuit box 200g" list="product-names-dl" autocomplete="off" oninput="newProductCheck('f-name', 'f-name-new')" onchange="newProductCheck('f-name', 'f-name-new', true)">${productNamesDatalistHtml()}<div id="f-name-new"></div></td>
        <td colspan="3"><span class="jc-lbl">Company *</span><input type="text" id="f-client" class="lc-input" value="${v(j.client)}" placeholder="national foods" list="company-names-dl" autocomplete="off">${companyNamesDatalistHtml()}</td>
      </tr>
      <tr>
        <td colspan="2">
          <span class="jc-lbl">Paper</span>
          <div class="combo" id="paper-combo" style="position:relative;">
            <input type="text" id="paper-search"
              placeholder="Search paper type, size, brand…"
              value="${esc(currentLabel)}"
              autocomplete="off"
              onfocus="paperOpen()"
              oninput="paperFilter()"
              onkeydown="paperKey(event)">
            <input type="hidden" id="f-inventory-item" value="${currentItemId||''}" data-balance="${currentBalance}">
            <div class="combo-list" id="paper-list" style="display:none;"></div>
          </div>
          <input type="hidden" id="f-oq-from" value="${esc(oqFromJson((j.particulars || {}).offcut_from))}"><div id="oq-from">${oqFromHtml((j.particulars || {}).offcut_from) || oqQueueHintHtml(j.inventory_item_id, '')}</div>
          <!-- Size/GSM has no visible column of its own anymore (it already
               shows in the Paper picker label above); the value lives here as
               a hidden field so save + cut-preview + paperSelect auto-fill all
               keep working, and the freed column widens Quantity of Packets. -->
          <input type="hidden" id="f-size" value="${v(j.size)}">
          <div style="font-size:11px;color:var(--text2);margin-top:2px;min-height:14px;"><span class="stock-hint" id="stock-hint"></span></div>
          <div id="offcut-avail-paper"></div>
          <label style="display:inline-flex;align-items:center;gap:5px;margin-top:4px;cursor:pointer;font-size:11px;color:var(--text2);"
                 title="Split the job across a 2nd paper source — usually offcut, but any inventory item works. Both papers go to Pending Stock on CTP forward.">
            <input type="checkbox" id="f-use-second-paper"
                   ${((j.particulars||{}).secondary_paper && (j.particulars||{}).secondary_paper.inventory_item_id) ? 'checked' : ''}
                   onchange="toggleSecondPaper()"
                   style="width:13px;height:13px;margin:0;cursor:pointer;">
            <span>+ Add 2nd paper (offcut / additional)</span>
          </label>
          ${opts.editPaperBtns ? jobCardEditPaperBtns(j) : ''}
        </td>
        <td colspan="1"><span class="jc-lbl">Cutting Size / GSM</span><input type="text" id="f-cutting-size" class="lc-input" value="${esc((j.particulars||{}).cutting_size_gsm||'')}" placeholder="25x36" oninput="renderCutPreview(); updateOffcutAvail()"><div id="offcut-avail-cut"></div></td>
        ${(() => {
          // Sheets Qty + Quantity of Packets both render as "primary + secondary"
          // when a 2nd paper is set. STORED values stay the TOTAL (sheets,
          // quantity_of_packets) — the server issue math is unchanged — we only
          // SPLIT for display and recombine on save. f-sheets / f-packets hold
          // the PRIMARY when split (total − secondary) and the full TOTAL when
          // not. f-sheets-2 / f-packets-2 hold the secondary. The "+ sec" spans
          // are hidden until the 2nd-paper checkbox turns them on
          // (toggleSecondPaper), so no re-render is needed on toggle.
          const partsP  = j.particulars || {};
          const sec      = partsP.secondary_paper || null;
          const hasSecond = !!(sec && sec.inventory_item_id);
          // 3rd paper (owner, 2026-10-21): only beside a 2nd paper; its own
          // boxes stack under the 2nd paper's in Sheets and Packets.
          const third    = partsP.third_paper || null;
          const hasThird = hasSecond && !!(third && third.inventory_item_id);
          const thirdPkts = hasThird ? (parseFloat(third.packets) || 0) : 0;
          const thirdSh   = hasThird ? Math.round(thirdPkts * thirdPacketSheets(j) * thirdCutPieces(j)) : 0;
          // pending job → 2nd paper is part of the total (subtractive);
          // already-issued → 2nd paper is extra on top (additive). Drives only
          // the live recompute when editing the secondary box.
          const packetsMode = (j.issuance_status === 'issued') ? 'issued' : 'pending';
          const primItem = j.inventory_item_id ? inventoryAll.find(i => i.id === j.inventory_item_id) : null;
          const psForm   = primItem ? packetSize(primItem.paper_type) : 100;
          const secPkts  = sec ? (parseFloat(sec.packets) || 0) : 0;
          const totalPk  = parseFloat(partsP.quantity_of_packets) || 0;
          const primPk   = Math.max(0, +(totalPk - secPkts - thirdPkts).toFixed(2));
          const secSh    = Math.round(secPkts * secondaryPacketSheets(j) * secondaryCutPieces(j));
          const totalSh  = parseFloat(j.sheets) || 0;
          const primSh   = Math.max(0, totalSh - secSh - thirdSh);
          const sheetsPrimVal  = hasSecond ? (primSh || '') : (j.sheets != null ? j.sheets : '');
          const packetsPrimVal = hasSecond ? (primPk || '') : (partsP.quantity_of_packets || '');
          // Approved top-ups as totals (owner, 2026-11-26, E-692: "774 should become 864 and sheets also increase,
          // topped up written with it in green"): the box keeps the job's own packets (what a save sends - the top-up is
          // counted apart), the green line under it the total with the top-up. Sheets in the box's own (working) sheets.
          const tuLines = jcTopupTotals(j, parseFloat(packetsPrimVal) || 0, parseFloat(sheetsPrimVal) || 0, secPkts, secSh, thirdPkts, thirdSh);
          const CUTS = ['1/1','1/2','1/3','1/4','1/6','1/8'];
          const cutOptions = CUTS.map(c => {
            const sel = (partsP.sheet_cut || '1/1') === c ? ' selected' : '';
            return `<option value="${c}"${sel}>${c}</option>`;
          }).join('');
          // The 2nd paper is usually a different size to the main one, so it
          // gets cut differently - it needs its own factor, not the main
          // paper's. Kept on secondary_paper.sheet_cut.
          const cutOptions2 = CUTS.map(c => {
            const sel = ((sec && sec.sheet_cut) || '1/1') === c ? ' selected' : '';
            return `<option value="${c}"${sel}>${c}</option>`;
          }).join('');
          const cutOptions3 = CUTS.map(c => {
            const sel = ((hasThird && third.sheet_cut) || '1/1') === c ? ' selected' : '';
            return `<option value="${c}"${sel}>${c}</option>`;
          }).join('');
          // Request Extra Packets: restricted to admin / super admin only
          // (tighter than the general job_write permission, which also
          // covers production_manager by default) — per explicit request.
          // One per paper (owner, 2026-10-31); a paper shows its + once saved on the job.
          const topupBtn = (key, ord) => (j.id && j.issuance_status === 'issued' && seeBtn('job_btn_extra_packets')
              && (!key || ((j.particulars || {})[key] && (j.particulars || {})[key].inventory_item_id)))
            ? `<button type="button" class="btn btn-sm ceo-hide" onclick="openPacketsTopup(${j.id}, '${key}')" title="Request extra packets of the ${ord} paper for this running job. Sent to store keeper for approval." style="padding:2px 8px;font-weight:700;flex:0 0 auto;">+</button>`
            : '';
          return `
        <td colspan="1"><span class="jc-lbl">Sheets Qty</span>
          <div id="f-sheets-wrap" data-mode="${packetsMode}" data-lock-total="${totalSh || 0}" style="display:flex;flex-direction:column;gap:3px;align-items:stretch;">
            <input type="text" id="f-sheets" value="${esc(String(sheetsPrimVal))}" oninput="jobSheetsPrimaryEdited(); jobCartonQtySync(); jobPacketsSync(); jobRelockPacketsTotal(); updateStockHint();" style="width:100%;box-sizing:border-box;${hasSecond ? 'text-align:center;' : ''}">
            <span id="sheets-plus-sec" style="display:${hasSecond ? 'inline-flex' : 'none'};gap:4px;align-items:center;">
              <span style="font-weight:700;color:var(--text2);flex:0 0 auto;">+</span>
              <input type="text" id="f-sheets-2" value="${esc(hasSecond ? String(secSh || '') : '')}" placeholder="0" oninput="jobSecondarySheetsEdited();" style="flex:1 1 0;min-width:0;box-sizing:border-box;text-align:center;">
            </span>
            <span id="sheets-plus-third" style="display:${hasThird ? 'inline-flex' : 'none'};gap:4px;align-items:center;">
              <span style="font-weight:700;color:var(--text2);flex:0 0 auto;">+</span>
              <input type="text" id="f-sheets-3" value="${esc(hasThird ? String(thirdSh || '') : '')}" placeholder="0" oninput="jobThirdSheetsEdited();" style="flex:1 1 0;min-width:0;box-sizing:border-box;text-align:center;">
            </span>
          </div>
          ${tuLines.sheets}
        </td>
        <td colspan="3">
          <span class="jc-lbl">Quantity of Packets</span>
          <div id="f-packets-wrap" data-mode="${packetsMode}" data-lock-total="${totalPk || 0}" style="display:flex;flex-direction:column;gap:3px;align-items:stretch;">
            <!-- Row 1: both cut pickers + the top-up button. Kept on their own
                 line so Row 2's number inputs get the FULL cell width
                 instead of being squeezed beside them (the row is already
                 this tall because of the Paper cell, so no height change). -->
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
              <select id="f-sheet-cut" title="Cut — pieces per sheet; affects Packets auto-fill"
                      onchange="jobPacketsSync(); updateStockHint();"
                      style="width:52px;padding:4px 2px;border:1px solid var(--border);border-radius:4px;font-size:13px;flex:0 0 auto;">
                ${cutOptions}
              </select>
              ${topupBtn('', '1st')}
              <span id="cut-plus-sec" style="display:${hasSecond ? 'inline-flex' : 'none'};gap:6px;align-items:center;flex:0 0 auto;">
                <span style="font-weight:700;color:var(--text2);">+</span>
                <select id="f-sheet-cut-2" title="2nd paper's cut — pieces per sheet of THAT paper"
                        onchange="jobSecondaryCutChanged()"
                        style="width:52px;padding:4px 2px;border:1px solid var(--border);border-radius:4px;font-size:13px;flex:0 0 auto;">
                  ${cutOptions2}
                </select>
                ${topupBtn('secondary_paper', '2nd')}
              </span>
              <span id="cut-plus-third" style="display:${hasThird ? 'inline-flex' : 'none'};gap:6px;align-items:center;flex:0 0 auto;">
                <span style="font-weight:700;color:var(--text2);">+</span>
                <select id="f-sheet-cut-3" title="3rd paper's cut — pieces per sheet of THAT paper"
                        onchange="jobThirdCutChanged()"
                        style="width:52px;padding:4px 2px;border:1px solid var(--border);border-radius:4px;font-size:13px;flex:0 0 auto;">
                  ${cutOptions3}
                </select>
                ${topupBtn('third_paper', '3rd')}
              </span>
            </div>
            <!-- Row 2: the packet numbers, full width. -->
            <div style="display:flex;gap:6px;align-items:center;">
              <input type="text" id="f-packets" value="${esc(String(packetsPrimVal))}" placeholder="e.g. 50" oninput="jobPrimaryPacketsEdited()" style="flex:1 1 0;min-width:0;${hasSecond ? 'text-align:center;' : ''}">
              <span id="packets-plus-sec" style="display:${hasSecond ? 'inline-flex' : 'none'};gap:6px;align-items:center;flex:1 1 0;min-width:0;">
                <span style="font-weight:700;color:var(--text2);flex:0 0 auto;">+</span>
                <input type="number" id="f-packets-2" min="0" step="any" value="${esc(hasSecond ? String(secPkts || '') : '')}" placeholder="e.g. 5" oninput="jobSecondaryPacketsEdited()" style="flex:1 1 0;min-width:0;text-align:center;">
              </span>
              <span id="packets-plus-third" style="display:${hasThird ? 'inline-flex' : 'none'};gap:6px;align-items:center;flex:1 1 0;min-width:0;">
                <span style="font-weight:700;color:var(--text2);flex:0 0 auto;">+</span>
                <input type="number" id="f-packets-3" min="0" step="any" value="${esc(hasThird ? String(thirdPkts || '') : '')}" placeholder="e.g. 5" oninput="jobThirdPacketsEdited()" style="flex:1 1 0;min-width:0;text-align:center;">
              </span>
            </div>
          </div>
          ${tuLines.packets}`;
        })()}
          ${hasPendingPacketTopup(j)
            ? `<div style="margin-top:4px;"><span style="display:inline-block;background:rgba(22,163,74,0.35);color:#166534;box-shadow:inset 0 0 0 1px rgba(22,163,74,0.55);font-weight:700;font-size:12px;padding:3px 9px;border-radius:12px;letter-spacing:0.02em;">&#9201; Pending +${packetTopupsPending(j).map(t=>(t.paper ? TOPUP_ORD[t.paper] + ': ' : '') + esc(String(t.qty))).join(', +')} packets</span></div>` : ''}
        </td>
      </tr>
      ${(() => {
        const sec = (j.particulars||{}).secondary_paper || null;
        const secId = sec && sec.inventory_item_id;
        const secItem = secId ? inventoryAll.find(i => i.id === secId) : null;
        const secLabel = secItem ? paperGroupLabel(secItem) : '';
        const secPackets = sec ? (sec.packets != null ? String(sec.packets) : '') : '';
        const showRow = !!secId;
        const third = (j.particulars||{}).third_paper || null;
        const thirdId = showRow && third && third.inventory_item_id;
        const thirdItem = thirdId ? inventoryAll.find(i => i.id === thirdId) : null;
        const thirdLabel = thirdItem ? paperGroupLabel(thirdItem) : '';
        return `
      <tr id="second-paper-row" style="display:${showRow ? '' : 'none'}; background:rgba(22,163,74,0.12);">
        <td colspan="7" style="border-top:2px dashed #16a34a;padding-top:10px;">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:6px;font-size:11px;color:#166534;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">
              <span onclick="jobExtraPaperHelp()" title="What is this? - click" style="display:inline-block;background:rgba(22,163,74,0.35);color:#166534;font-size:10px;padding:2px 8px;border-radius:8px;cursor:pointer;">2ND PAPER &#9432;</span>
              <span>goes to Pending Stock on CTP forward · offcut can also be issued by Paper Cutting</span>
            </div>
          </div>
          <div style="display:flex;gap:10px;align-items:flex-start;margin-top:8px;flex-wrap:wrap;">
            <div style="flex:1 1 260px;min-width:240px;">
              <span class="jc-lbl" style="color:#166534;">2nd Paper</span>
              <div class="combo" id="paper-combo-2" style="position:relative;">
                <input type="text" id="paper-search-2"
                  placeholder="Search offcut or fresh paper…"
                  value="${esc(secLabel)}"
                  autocomplete="off"
                  onfocus="paperOpen2()"
                  oninput="paperFilter2()"
                  onkeydown="paperKey2(event)">
                <input type="hidden" id="f-inventory-item-2" value="${secId||''}">
                <div class="combo-list" id="paper-list-2" style="display:none;"></div>
              </div>
              <input type="hidden" id="f-oq-from-2" value="${esc(oqFromJson(((j.particulars || {}).secondary_paper || {}).offcut_from))}"><div id="oq-from-2">${oqFromHtml(((j.particulars || {}).secondary_paper || {}).offcut_from) || oqQueueHintHtml(((j.particulars || {}).secondary_paper || {}).inventory_item_id, '-2')}</div>
              <div id="stock-hint-2" style="font-size:11px;color:#166534;margin-top:2px;min-height:14px;"></div>
              <div id="second-paper-warning" style="font-size:11px;color:#7f1d1d;margin-top:3px;font-weight:700;min-height:14px;"></div>
              <label style="display:inline-flex;align-items:center;gap:5px;margin-top:4px;cursor:pointer;font-size:11px;color:#166534;"
                     title="A 3rd paper source for the same job - same rules as the 2nd paper (its own Pending Stock request, offcut can be issued by Paper Cutting).">
                <input type="checkbox" id="f-use-third-paper" ${thirdId ? 'checked' : ''} onchange="toggleThirdPaper()" style="width:13px;height:13px;margin:0;cursor:pointer;">
                <span>+ Add 3rd paper</span>
              </label>
            </div>
            <div id="third-paper-block" style="flex:1 1 220px;min-width:200px;display:${thirdId ? '' : 'none'};">
              <span class="jc-lbl" style="color:#166534;"><span onclick="jobExtraPaperHelp()" title="What is this? - click" style="display:inline-block;background:rgba(22,163,74,0.35);color:#166534;font-size:9px;padding:1px 6px;border-radius:8px;margin-right:4px;cursor:pointer;">3RD PAPER &#9432;</span>3rd Paper</span>
              <div class="combo" id="paper-combo-3" style="position:relative;">
                <input type="text" id="paper-search-3"
                  placeholder="Search offcut or fresh paper…"
                  value="${esc(thirdLabel)}"
                  autocomplete="off"
                  onfocus="paperOpen3()"
                  oninput="paperFilter3()"
                  onkeydown="paperKey3(event)">
                <input type="hidden" id="f-inventory-item-3" value="${thirdId||''}">
                <div class="combo-list" id="paper-list-3" style="display:none;"></div>
              </div>
              <input type="hidden" id="f-oq-from-3" value="${esc(oqFromJson(((j.particulars || {}).third_paper || {}).offcut_from))}"><div id="oq-from-3">${oqFromHtml(((j.particulars || {}).third_paper || {}).offcut_from) || oqQueueHintHtml(((j.particulars || {}).third_paper || {}).inventory_item_id, '-3')}</div>
              <div id="stock-hint-3" style="font-size:11px;color:#166534;margin-top:2px;min-height:14px;"></div>
              <div id="third-paper-warning" style="font-size:11px;color:#7f1d1d;margin-top:3px;font-weight:700;min-height:14px;"></div>
            </div>
            <div id="extra-paper-help" style="display:none;flex:1 1 100%;font-size:11px;color:#166534;background:rgba(22,163,74,0.10);border:1px dashed rgba(22,163,74,0.55);border-radius:6px;padding:6px 10px;">
              Enter the 2nd / 3rd paper's packets in the <b>Quantity of Packets</b> boxes above (the <b>+</b> fields). Pending job → part of the total; already-issued job → added on top.
            </div>
          </div>
        </td>
      </tr>`;
      })()}
      <tr>
        <td colspan="2"><span class="jc-lbl">P.O. No.</span><input type="text" id="f-ref" value="${v(j.ref)}" placeholder="Optional"></td>
        <td colspan="1"><span class="jc-lbl">Batch No.</span><input type="text" id="f-bno" value="${v(j.bno)}" placeholder="Batch"></td>
        <td colspan="2" class="jc-dz" title="Design checks the code"><span class="jc-lbl">Code</span><input type="text" id="f-jobcode" value="${v(j.jobcode)}" placeholder="SA-2026-001"></td>
        <td colspan="2"><span class="jc-lbl">Printed UC Qty</span><input type="text" id="f-cartonqty" value="${v(j.cartonqty)}">

        </td>
      </tr>
      <tr>
        <td colspan="1"><span class="jc-lbl">Mfg Date</span><input type="text" id="f-mfgdate" value="${v(j.mfgdate)}" placeholder="2026 or 07-2026 or 01-07-2026"></td>
        <td colspan="1"><span class="jc-lbl">Exp Date</span><input type="text" id="f-expdate" value="${v(j.expdate)}" placeholder="2027 or 12-2027 or 01-12-2027"></td>
        <td colspan="2"><span class="jc-lbl">MRP</span><input type="text" id="f-mrp" value="${v(j.mrp)}" placeholder="Rs 250"></td>
        <td colspan="3"><span class="jc-lbl">Brand <span style="font-weight:400;color:var(--text2);">(picked at issue)</span></span><div style="padding:6px 0;color:var(--text);">${(() => {
          const brands = jobDisplayBrands(j);
          if (brands) return `<span style="text-transform:uppercase;letter-spacing:0.02em;">${esc(brands)}</span>`;
          return '<span style="color:var(--text3);font-style:italic;">picked by store keeper</span>';
        })()}</div></td>
      </tr>
    </table>
    ${specsSection(j.particulars||{}, coatings, j)}
    ${designChangesBoxHtml(j)}
    ${ctpSetupRow(j.particulars||{}, j)}
    <div id="jc-particulars-wrap">${particularsTable(j.particulars||{}, j)}</div>
    ${deliveriesSection(j, opts)}
    ${hasTwoDeliveries(j) ? shadeDeliverySection(j, opts) : ''}
    <div class="jc-extras">
      <div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;">Additional notes (digital tracking only — not on printed card)</div>
      <div class="form-group"><label class="form-label">Notes / Special Instructions</label><textarea class="form-ta" id="f-notes" placeholder="Any special instructions...">${v(j.notes)}</textarea></div>
    </div>
  `;
}

// Partial-delivery ledger + "Record Delivery" form. Renders inside the
// job card between the particulars table and the Additional Notes box.
// Only meaningful for saved jobs — hidden entirely on the New Job modal
// since there's nothing to ship yet.
// Shade Card Delivery (owner, 2026-12-22): its own pink box under the job card's Deliveries, for a job that has both. The
// copies, the date and the next Delivery Challan number; it never counts as cartons and leaves the job at its stage.
function shadeDeliverySection(j, opts) {
  const mode = opts && opts.managerStationMode ? 'manager' : opts && opts.stationDeliverMode ? 'station' : 'jobs';
  const list = shadeDeliveriesOf(j);
  const can = mode !== 'jobs' || canRecordDelivery();
  const canDel = mode === 'jobs' && seeBtn('job_btn_delete_delivery');
  const lbl = t => `<label style="font-size:10px;color:#9d174d;text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">${t}</label>`;
  const inS = 'width:100%;padding:6px 8px;border:1px solid #f9a8d4;border-radius:6px;box-sizing:border-box;background:#fff;';
  const total = list.reduce((a, d) => a + (parseFloat(d && d.cartons) || 0), 0);
  const rows = list.map((d, i) => `<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;background:#fce7f3;border:1px solid #f9a8d4;border-radius:8px;padding:8px 12px;margin-bottom:6px;font-size:12.5px;">
      <b>${esc(fmtDMY(d.date) || d.date || '')}</b><span><b>${(parseFloat(d.cartons) || 0).toLocaleString()}</b> copies</span><span>Challan <b>${esc(d.notes || '')}</b></span>
      ${d.by ? `<span style="color:var(--text2);font-size:11px;">by ${esc(String(d.by).includes('@') ? userLabel(d.by) : d.by)}</span>` : ''}
      ${canDel ? `<button type="button" class="btn btn-sm bf-delete" style="margin-left:auto;padding:2px 8px;font-size:11px;" onclick="removeShadeDelivery(${j.id}, ${i})" title="Remove this shade card delivery">&times;</button>` : ''}
    </div>`).join('');
  const form = can ? `<div class="deliv-add" style="padding:10px 12px;background:#fff;border:1px dashed #f9a8d4;border-radius:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;align-items:end;">
      <div>${lbl('Copies *')}<input type="number" id="shade-copies" min="1" step="any" placeholder="e.g. 10" style="${inS}"></div>
      <div>${lbl('Date *')}<input type="date" id="shade-date" value="${localDateISO()}" style="${inS}"></div>
      <div>${lbl('Delivery Challan (auto)')}<input type="text" id="shade-dc" readonly placeholder="Assigned on save&hellip;" title="The next number of the shop's DC register - given when it is saved" style="${inS}background:#fdf2f8;color:var(--text2);cursor:not-allowed;"></div>
      <div><button type="button" class="btn" style="${SHADE_BTN}white-space:nowrap;" onclick="recordShadeDelivery(${j.id}, '${mode}')">+ Shade Card Delivery</button></div>
    </div>` : '';
  return `<div class="jc-deliveries jc-shade-deliveries ceo-hide-inner" style="margin-top:12px;padding:12px 14px;background:#fdf2f8;border:1.5px solid #be185d;border-radius:10px;">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
      <div style="font-size:12px;color:#9d174d;text-transform:uppercase;letter-spacing:0.5px;font-weight:800;">Shade Card Delivery</div>
      <span style="background:${list.length ? '#be185d' : '#fce7f3'};color:${list.length ? '#fff' : '#9d174d'};padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;">${list.length ? `DELIVERED &mdash; ${total.toLocaleString()} COPIES` : isShadePending(j) ? 'PENDING' : 'NOT YET DELIVERED'}</span>
    </div>
    ${isShadePending(j) ? '<div style="margin-bottom:8px;font-size:12.5px;font-weight:700;color:#9d174d;">&#9888; The cartons were delivered - the shade card is still to be delivered. The job stays in Partially Delivered until it is recorded here.</div>' : isUcPending(j) ? '<div style="margin-bottom:8px;font-size:12.5px;font-weight:700;color:#c2410c;">&#9888; The shade card is delivered - the UC delivery is still pending.</div>' : ''}
    ${rows}${form}
  </div>`;
}
async function recordShadeDelivery(jobId, mode) {
  const val = id => ((document.getElementById(id) || {}).value || '').trim();
  const cartons = val('shade-copies'), date = val('shade-date');
  if (!(parseFloat(cartons) > 0)) { await alertDialog({ title: 'Enter how many copies were delivered', kind: 'warn' }); return; }
  if (!date) { await alertDialog({ title: 'Pick a delivery date', kind: 'warn' }); return; }
  if (mode !== 'jobs' && !stationOperator) return;
  showSaving(true);
  try {
    const body = { cartons, date };
    if (mode !== 'jobs') body.pin = stationOperator.pin;
    if (mode === 'station') { body.kind = 'shade'; if (stationPerson && stationPerson.name) body.person_name = stationPerson.name; }
    const updated = await api('POST', `/api/jobs/${jobId}/${mode === 'manager' ? 'manager-deliver' : mode === 'station' ? 'station-deliver' : 'shade-deliveries'}`, body);
    jobs = jobs.map(x => x.id === jobId ? { ...x, ...updated } : x);
    const place = mode === 'jobs' ? captureJobEditPlace() : null;
    closeModal();
    if (mode === 'jobs') { render(); setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50); } else stationRender();
    notify('Shade card delivery recorded' + deliveryPendingNote(jobs.find(x => x.id === jobId)));
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
async function removeShadeDelivery(jobId, index) {
  if (!await confirmDialog({ title: 'Remove this shade card delivery?', message: 'Its Delivery Challan number is not used again.', danger: true, confirmText: 'Remove' })) return;
  showSaving(true);
  try {
    const updated = await api('DELETE', `/api/jobs/${jobId}/shade-deliveries/${index}`);
    jobs = jobs.map(x => x.id === jobId ? { ...x, ...updated } : x);
    const place = captureJobEditPlace();
    closeModal(); render(); notify('Shade card delivery removed');
    setTimeout(() => { openEdit(jobId); restoreJobEditPlace(place); }, 50);
  } catch (e) { notify('Error: ' + e.message); }
  showSaving(false);
}
// The pink Shade Card Delivery button of a tile / a station row: open while the job is.
function shadeDeliveryBtnHtml(j, onclick, tag) {
  if (!j || !j.is_shade_card || (isDone(j) && !isShadePending(j))) return '';
  const n = shadeDeliveriesOf(j).length;
  const el = tag || 'button';
  return `<${el}${el === 'span' ? ' role="button" tabindex="0"' : ''} class="btn btn-sm ceo-hide finance-allow" style="${SHADE_BTN}" onclick="event.stopPropagation();${onclick}" title="${n ? `Shade card delivered ${n === 1 ? 'once' : n + ' times'} - record another` : 'Record the delivery of the shade card'}">Shade Card Delivery${n ? ' (done)' : ''}</${el}>`;
}
function deliveriesSection(j, opts) {
  if (!j || !j.id) return '';
  // Finance / CEO / Super Admin (job_btn_pricing) get the invoicing layout; everyone else keeps the classic table.
  // The Ready to Deliver station (owner, 2026-11-24): this classic form - the delivery fields only - saved with its PIN.
  const stationMode = !!(opts && opts.stationDeliverMode);
  if (!(opts && opts.managerStationMode) && !stationMode && hasPerm('job_btn_pricing', 'view')) return deliveriesSectionFinance(j, opts);
  // Station Manager flow (see stationManagerOpenJobCard): the shared
  // Station terminal's browser session usually isn't logged in with a
  // delivery_write role, so canRecordDelivery() alone would hide this
  // form entirely — the line manager's PIN is the authority here instead
  // (verified server-side on manager-deliver), same as Machine +
  // Particulars saves. Still shade-card only, matching the endpoint's
  // own restriction ("Only shade-card jobs can be delivered from the
  // Station").
  const managerMode = !!(opts && opts.managerStationMode);
  // Shade cards ship without a PO/Batch — they're proofs, not a booked
  // production order — and are counted in Copies rather than Unit
  // Cartons. Same underlying delivery record (still stored as `cartons`,
  // `po_no`, `batch_no`) — this only changes what the delivery form/table
  // asks for and shows.
  const isShadeCard = isShadeOnly(j);
  const countLabel = isShadeCard ? 'Copies' : 'Delivered UC Qty';
  const countUnit  = isShadeCard ? 'copies' : 'unit cartons';
  const list = Array.isArray(j.deliveries) ? j.deliveries : [];
  const booked = deliveryTargetCartons(j);   // MIL: the Ready qty when it is more than the PO (or no PO)
  const shipped = totalDeliveredCartons(j);
  // A job sent back from Delivered with Ready cartons unshipped counts
  // what is left of the Ready qty, not of the (already covered) booked qty.
  const isReopened = isReopenedDelivery(j);
  const remaining = isReopened ? Math.max(0, readyCartonsTotal(j) - shipped) : (booked ? Math.max(0, booked - shipped) : 0);
  // Fully delivered either the normal way (shipped covers booked) or via
  // finalizeAsDelivered() deliberately waiving the rest — see its
  // stages[7].finalized stamp and isPartialDelivery()'s matching check.
  const isFinalized = !!(j.stages && j.stages[7] && j.stages[7].finalized);
  const isDelivered = ((booked && shipped >= booked) || isFinalized) && !isReopened;
  // Status-pill only: with no booked P.O. Qty there's no target to be
  // "partial" against, so any recorded shipment reads as delivered
  // outright instead of a misleading PARTIAL-against-zero badge. Doesn't
  // affect isDelivered/canAddDelivery below — the form should still stay
  // available to log more shipments later even once this shows green.
  const showAsDelivered = isDelivered || (!booked && shipped > 0);
  const stageIdx = j.stage_index || 0;
  // Delivery is allowed from Ready to Deliver onward, and also from
  // Pasting when the operator has recorded some pasted cartons but
  // hasn't advanced yet — those cartons are physically ready to ship
  // even though the job's still officially at Pasting.
  // Filling the form and recording the shipment are separate rights - see
  // deliveriesSectionFinance for the same split.
  const canRecordNow = managerMode
    ? isShadeOnly(j)
    : stationMode ? true
    : (typeof canRecordDelivery === 'function' && canRecordDelivery());
  const canFillNow = !managerMode && !stationMode && typeof canFillDeliveryDetails === 'function' && canFillDeliveryDetails();
  const canAddDelivery = canDeliverNow(j) && !isDelivered && (canRecordNow || canFillNow);
  const isAdminUser = typeof hasPerm === 'function' && seeBtn('job_btn_delete_delivery');
  const canEditPlain = !managerMode && !stationMode && typeof canFillDeliveryDetails === 'function' && canFillDeliveryDetails();
  // Pre-fill Unit Cartons with whatever's ready and not yet shipped (Ready
  // Cartons Qty minus what's already been delivered) — same idea as PO
  // No. / Batch No. pre-filling from the job card, still fully editable
  // for a genuinely partial shipment. Blank (not 0) when there's nothing
  // useful to suggest, so the placeholder shows instead.
  const readyNotYetShipped = Math.max(0, (typeof readyCartonsTotal === 'function' ? readyCartonsTotal(j) : 0) - shipped);
  const cartonsPrefill = deliveryTolPrefill(j, shipped, readyNotYetShipped);   // no more than the company's tolerance allows

  // Same yellow card the finance layout gives each recorded shipment, so
  // the box reads identically for every role - only the invoicing fields
  // (E-FBR / MSI / Rate / Sale Tax) stay finance-only.
  const fieldBox = (label, valueHtml) => `<div style="min-width:0;"><div style="font-size:9px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;margin-bottom:2px;">${label}</div><div style="font-size:12.5px;font-weight:600;word-break:break-word;">${valueHtml}</div></div>`;
  const rows = list.length
    ? list.map((d, i) => {
        const ctns = d.cartons  || '';
        const dt   = d.date     || '';
        const po   = d.po_no    || '';
        const bat  = d.batch_no || '';
        const nt   = deliveryChallanText(d);
        const by   = d.by       || '';
        const linkedTag = (!isShadeCard && isShadeShipment(j, d) ? ' <span class="shade-card-sign">Shade Card</span>' : '') + (d.linked_job_id
          ? ` <span title="Linked delivery with Job E-${d.linked_job_id} — shares this challan/invoice" style="display:inline-block;background:#ede9fe;color:#5b21b6;font-size:9px;font-weight:700;padding:1px 5px;border-radius:999px;vertical-align:middle;white-space:nowrap;">E-${d.linked_job_id}</span>`
          : '');
        const delBtn = isAdminUser
          ? `<button type="button" class="btn btn-sm bf-delete" style="padding:2px 8px;font-size:11px;" onclick="removeDelivery(${j.id}, ${i})" title="Remove this delivery entry">&times;</button>`
          : '';
        const shipper = deliveryShipperShown(j, i);
        // Delivery details holders correct a recorded delivery here (owner, 2026-11-30 - the PM could not).
        const inS = 'width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;';
        const ed = (field, value, extra) => canEditPlain
          ? `<input type="${field === 'cartons' ? 'number' : 'text'}"${field === 'cartons' ? ' min="0.01" step="any"' : ''} data-dk="${i}:${field}" value="${esc(value)}"${extra || ''} onchange="saveDeliveryEntryField(${j.id}, ${i}, '${field}', this.value)" style="${inS}">`
          : (esc(value) || '&mdash;');
        return `<div style="background:#dcfce7;border:1px solid #22c55e;border-radius:8px;padding:10px 12px;margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <div style="font-size:11px;color:var(--text2);">${canEditPlain ? `<input type="date" value="${esc(dt)}" data-dk="${i}:date" onchange="saveDeliveryEntryField(${j.id}, ${i}, 'date', this.value)" title="Delivery date - editable" style="padding:2px 4px;border:1px solid var(--border);border-radius:4px;font-size:11px;background:#fff;">` : esc(dt)}${by ? ' &middot; by ' + esc(by) : ''}${linkedTag}</div>
            ${delBtn}
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(125px, 1fr));gap:8px;">
            ${fieldBox(countLabel, ed('cartons', ctns, ' title="Editing this changes Delivered Qty / stage - recompute is automatic."'))}
            ${isShadeCard ? '' : fieldBox('Carton Shipper', ed('shipper_lines', shipper, ' placeholder="e.g. 1200x4"'))}
            ${isShadeCard ? '' : fieldBox('Loose Carton Shipper', ed('loose_lines', d.loose_lines || '', ' placeholder="e.g. 750x1"'))}
            ${isShadeCard ? '' : fieldBox('PO No.', ed('po_no', po))}
            ${isShadeCard ? '' : fieldBox('Batch No.', ed('batch_no', bat))}
            ${fieldBox('Invoice No.', isShadeCard ? (esc(nt) || '&mdash;') : ed('notes', nt))}
          </div>
        </div>`;
      }).join('')
    : `<div style="text-align:center;color:var(--text3);font-style:italic;padding:12px;">No deliveries recorded yet.</div>`;

  // Ready-but-not-shipped chip — same figure the tile's own READY badge
  // shows (Ready to Deliver Qty minus what's already shipped). Sits right
  // next to the PARTIAL pill so it's obvious this isn't just "owed"
  // cartons still in production — some of it is already sitting ready.
  const readyChip = readyNotYetShipped > 0
    ? ` <span style="background:#16a34a;color:#fff;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">READY &mdash; ${readyNotYetShipped.toLocaleString()}</span>`
    : '';
  const statusPill = showAsDelivered
    ? `<span style="background:var(--bf-delivered);color:var(--bf-delivered-text);padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">${isDelivered ? 'FULLY DELIVERED' : 'DELIVERED'}</span>`
    : list.length && isMilStockLeft(j)
      ? `<span style="background:var(--bf-delivered);color:var(--bf-delivered-text);padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">DELIVERED &mdash; ${shipped.toLocaleString()}</span>${readyChip}`
    : list.length
      ? `<span style="background:#f59e0b;color:#fff;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">PARTIAL${booked ? ' &mdash; ' + (isMilJobRow(j) && !isShadeCard ? partialLeftCartons(j) : remaining).toLocaleString() + ' ' + countUnit.toUpperCase() + ' LEFT' + (isMilJobRow(j) && !isShadeCard ? ' IN PO' : '') : ''}</span>${readyChip}`
      : `<span style="background:#e5e7eb;color:#374151;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">NOT YET DELIVERED</span>${readyChip}`;

  const summaryLine = booked
    ? `${(j.stock_group_name || j.group_job_id) && !isShadeCard ? 'To ship' : 'Booked'}: <b>${booked.toLocaleString()}</b> ${countUnit} &middot; Shipped: <b>${shipped.toLocaleString()}</b> ${countUnit} &middot; Remaining: <b>${remaining.toLocaleString()}</b> ${countUnit}`
    : `Shipped: <b>${shipped.toLocaleString()}</b> ${countUnit} (booked P.O. qty not set)`;
  const tolLine = deliveryTolLine(j, shipped, readyNotYetShipped);

  // Same self-saving draft as the invoicing form: finance may have filled this
  // shipment in there, and whoever records it sees that work here. Not on the
  // Station's shade-card form, which posts through its own PIN-verified route.
  const _draft = (!managerMode && j && j.delivery_draft && typeof j.delivery_draft === 'object') ? j.delivery_draft : {};
  const draftVal = (key, fallback) => (_draft[key] !== undefined && _draft[key] !== null && _draft[key] !== '')
    ? _draft[key] : fallback;
  const draftSave = (key) => (managerMode || stationMode) ? '' : ` onchange="saveDeliveryDraft(${j.id}, '${key}', this.value)"`;
  const draftShip = (key) => draftSave(key) ? ` oninput="deliveryQtyFromShippers(${j.id})" onchange="saveDeliveryShipper(${j.id}, '${key}', this.value)"` : '';
  // Cartons/Packets belongs to the delivery, not to invoicing: it is what went
  // out, and whoever records the shipment is the one who knows it.
  const cartonsPackets = cartonsPacketsFor(j);
  // The Dispatch Incharge only records what the PM filled and saved (owner, 2026-11-25): every box read-only - for a
  // change he tells the PM. Nothing saved by the PM yet: no form, only the note.
  const roAttr = stationMode && !isShadeCard ? ' readonly tabindex="-1"' : '';
  const pmFilled = !stationMode || isShadeCard || String((_draft && _draft.cartons) ?? '').trim() !== '';
  // The Invoice No. and the date he writes himself (owner, 2026-12-22).
  const ownBox = stationMode ? 'background:#fff;border:1.5px solid #ca8a04;' : '';
  // The PM's Save (owner, 2026-11-25): the details typed are saved - nothing recorded - and the job gets PM ✓.
  const pmSaveBtn = (!managerMode && !stationMode && typeof canPmCheck === 'function' && canPmCheck())
    ? `<button type="button" class="btn bf-main" style="white-space:nowrap;font-weight:700;" onclick="savePmDeliveryDetails(${j.id})" title="Save these delivery details and send the job to Billing - no delivery is recorded">Save</button>`
    : '';
  const addForm = (canAddDelivery && !pmFilled)
    ? `<div style="margin-top:10px;padding:10px 12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#9a3412;font-size:13px;font-weight:600;">The PM has not filled this delivery yet - ask the PM to fill it in and press Save; then it can be recorded here.</div>`
    : canAddDelivery
    ? `<div class="deliv-add${stationMode ? ' deliv-ro' : ''}" style="margin-top:10px;padding:10px 12px;background:#f9fafb;border:1px dashed #d1d5db;border-radius:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;align-items:end;">
        ${isShadeCard ? '' : `<div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Carton Shipper</label>
          <input type="text" id="deliv-cartons-packets"${roAttr} value="${esc(String(draftVal('cartons_packets', shipperFormPrefill(j, 'main'))))}"${draftShip('cartons_packets')} placeholder="e.g. 1200x4" title="The shipper cartons going in this shipment - qty in each x cartons, e.g. 1200x4 (two kinds: 1200x4 + 1000x2). Starts at what is left of the Carton Shipper packed at the Station." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font-weight:600;">
        </div>
        <div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Loose Carton Shipper</label>
          <input type="text" id="deliv-loose-packets"${roAttr} value="${esc(String(draftVal('loose_packets', shipperFormPrefill(j, 'loose'))))}"${draftShip('loose_packets')} placeholder="e.g. 750x1" title="The loose shipper cartons going in this shipment, e.g. 750x1. Starts at what is left of the Loose Carton Shipper packed at the Station." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font-weight:600;">
        </div>`}
        <div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">${countLabel} *</label>
          <input type="number" id="deliv-cartons"${roAttr} min="1" step="any" oninput="delete this.dataset.auto;deliveryQtyNote(${j.id})" value="${esc(String(draftVal('cartons', cartonsPrefill)))}"${draftSave('cartons')} placeholder="e.g. 50" title="Pre-filled from Ready Cartons Qty minus what's already shipped — edit if you're shipping a different amount." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          ${isShadeCard ? '' : `<div id="deliv-qty-note" style="font-size:10.5px;line-height:1.3;margin-top:2px;">${deliveryQtyNoteHtml(j, draftVal('cartons_packets', shipperFormPrefill(j, 'main')), draftVal('loose_packets', shipperFormPrefill(j, 'loose')), draftVal('cartons', cartonsPrefill))}</div>`}
        </div>
        <div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Date *</label>
          <input type="date" id="deliv-date"${stationMode ? ' class="deliv-own"' : ''} value="${esc(String(draftVal('date', localDateISO())))}"${draftSave('date')} style="width:100%;padding:6px 8px;border:1px solid var(--border);${ownBox}border-radius:6px;box-sizing:border-box;">
        </div>
        ${isShadeCard ? '' : `<div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">PO No.</label>
          <input type="text" id="deliv-po"${roAttr} value="${esc(String(draftVal('po_no', j.ref || '')))}"${draftSave('po_no')} list="po-dl-deliv" onfocus="if (typeof poFillPick === 'function') poFillPick([${j.id}])" placeholder="e.g. PO-042" title="Pre-filled from the job card's PO No. — pick the PO this shipment is on, if it is a new one." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
        </div>
        <div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Batch No.</label>
          <input type="text" id="deliv-batch"${roAttr} value="${esc(String(draftVal('batch_no', j.bno || '')))}"${draftSave('batch_no')} placeholder="e.g. B-11" title="Pre-filled from the job card's Batch No. — edit if this shipment carries a different batch." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
        </div>`}
        <div style="min-width:0;">
          <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">${isShadeCard ? 'Delivery Challan (auto)' : 'Invoice No.'}</label>
          <input type="text" id="deliv-notes"${stationMode && !isShadeCard ? ' class="deliv-own"' : ''} value="${esc(String(isShadeCard ? '' : draftVal('invoice_no', '')))}"${isShadeCard ? '' : draftSave('invoice_no')} ${isShadeCard ? 'readonly' : ''} placeholder="${isShadeCard ? 'Assigned on save…' : 'e.g. INV-042'}" title="${isShadeCard ? 'Always auto-numbered against the shop\'s single DC register (DC-01, DC-02, …) — not editable. The same number to write into the physical DC register.' : ''}" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;${isShadeCard ? '' : ownBox}${isShadeCard ? 'background:#f3f4f6;color:var(--text2);cursor:not-allowed;' : ''}">
        </div>
        <div style="min-width:0;display:flex;gap:6px;align-items:flex-end;flex-wrap:wrap;">
          ${canRecordNow
            ? `<button type="button" class="btn bf-delivery" style="white-space:nowrap;" onclick="${managerMode ? `recordDeliveryManager(${j.id})` : stationMode ? `recordDeliveryStation(${j.id})` : `recordDelivery(${j.id})`}">+ ${isShadeCard ? 'Shade Card' : 'Record'} Delivery</button>`
            : `<div style="font-size:11px;color:var(--text2);line-height:1.35;">Saved as you type.<br>Recording the delivery is done by whoever holds that button.</div>`}
          ${pmSaveBtn}
          <div id="deliv-draft-state" style="font-size:11px;font-weight:700;margin-top:4px;opacity:0;transition:opacity 0.25s;">&nbsp;</div>
        </div>
      </div>${(j.linked_job_id && canRecordNow && !stationMode) ? `<div style="margin-top:8px;">
        <button type="button" class="btn btn-sm bf-delivery" onclick="openDeliverLinkedModal(${j.id})" title="Ship this job together with linked Job E-${j.linked_job_id} under one challan">Deliver Linked (with E-${j.linked_job_id})</button>
      </div>` : ''}`
    : (stageIdx < 5
        ? `<div style="margin-top:10px;padding:8px 12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#9a3412;font-size:12px;">Job hasn&rsquo;t reached &ldquo;Ready to Deliver&rdquo; yet &mdash; move it there before recording a shipment.</div>`
        : stageIdx === 5
          ? `<div style="margin-top:10px;padding:8px 12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#9a3412;font-size:12px;">Job is at Pasting &mdash; record some pasted cartons on the Pasting station to enable partial shipping from here.</div>`
          : '');

  return `<div class="jc-deliveries ceo-hide-inner" style="margin-top:16px;padding:12px 14px;${isShadeCard ? 'background:#fdf2f8;border:1.5px solid #be185d;' : 'background:#fff;border:1px solid var(--border);'}border-radius:10px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div style="font-size:12px;color:${isShadeCard ? '#9d174d' : 'var(--text2)'};text-transform:uppercase;letter-spacing:0.5px;font-weight:700;">${isShadeCard ? 'Shade Card Delivery' : 'Deliveries'}</div>
      ${statusPill}
    </div>
    <div style="font-size:12px;color:var(--text);margin-bottom:8px;">${summaryLine}${tolLine}</div>
    <div>${rows}</div>
    ${addForm}
  </div>`;
}

// Compact per-shipment breakdown for the client-view tile. Silent when
// there are no deliveries so tiles for unshipped jobs stay unchanged.
// Only rendered inside the client tile — inline admin tiles keep the
// tighter layout and rely on the full ledger inside the job card modal.
// Finance layout of the Deliveries box: yellow per-shipment cards with Cartons/Packets,
// E-FBR / MSI / Invoice No., plus Rate & Sale Tax on the record form. Shown instead of the
// classic table only to holders of job_btn_pricing (see deliveriesSection).
function deliveriesSectionFinance(j, opts) {
  // What has already been typed into this job's form but not yet recorded.
  // A draft value always wins over the normal prefill - it is what a person
  // put there on purpose.
  const _draft = (j && j.delivery_draft && typeof j.delivery_draft === 'object') ? j.delivery_draft : {};
  const draftVal = (key, fallback) => (_draft[key] !== undefined && _draft[key] !== null && _draft[key] !== '')
    ? _draft[key] : fallback;
  const draftSave = (key) => ` onchange="saveDeliveryDraft(${j.id}, '${key}', this.value)"`;
  const draftShip = (key) => draftSave(key) ? ` oninput="deliveryQtyFromShippers(${j.id})" onchange="saveDeliveryShipper(${j.id}, '${key}', this.value)"` : '';
  if (!j || !j.id) return '';
  // Station Manager flow (see stationManagerOpenJobCard): the shared
  // Station terminal's browser session usually isn't logged in with a
  // delivery_write role, so canRecordDelivery() alone would hide this
  // form entirely — the line manager's PIN is the authority here instead
  // (verified server-side on manager-deliver), same as Machine +
  // Particulars saves. Still shade-card only, matching the endpoint's
  // own restriction ("Only shade-card jobs can be delivered from the
  // Station").
  const managerMode = !!(opts && opts.managerStationMode);
  // Shade cards ship without a PO/Batch — they're proofs, not a booked
  // production order — and are counted in Copies rather than Unit
  // Cartons. Same underlying delivery record (still stored as `cartons`,
  // `po_no`, `batch_no`) — this only changes what the delivery form/table
  // asks for and shows.
  const isShadeCard = isShadeOnly(j);
  const countLabel = isShadeCard ? 'Copies' : 'Delivered UC Qty';
  const countUnit  = isShadeCard ? 'copies' : 'unit cartons';
  const list = Array.isArray(j.deliveries) ? j.deliveries : [];
  const booked = deliveryTargetCartons(j);   // MIL: the Ready qty when it is more than the PO (or no PO)
  const shipped = totalDeliveredCartons(j);
  // A job sent back from Delivered with Ready cartons unshipped counts
  // what is left of the Ready qty, not of the (already covered) booked qty.
  const isReopened = isReopenedDelivery(j);
  const remaining = isReopened ? Math.max(0, readyCartonsTotal(j) - shipped) : (booked ? Math.max(0, booked - shipped) : 0);
  // Fully delivered either the normal way (shipped covers booked) or via
  // finalizeAsDelivered() deliberately waiving the rest — see its
  // stages[7].finalized stamp and isPartialDelivery()'s matching check.
  const isFinalized = !!(j.stages && j.stages[7] && j.stages[7].finalized);
  const isDelivered = ((booked && shipped >= booked) || isFinalized) && !isReopened;
  // Status-pill only: with no booked P.O. Qty there's no target to be
  // "partial" against, so any recorded shipment reads as delivered
  // outright instead of a misleading PARTIAL-against-zero badge. Doesn't
  // affect isDelivered/canAddDelivery below — the form should still stay
  // available to log more shipments later even once this shows green.
  const showAsDelivered = isDelivered || (!booked && shipped > 0);
  const stageIdx = j.stage_index || 0;
  // Delivery is allowed from Ready to Deliver onward, and also from
  // Pasting when the operator has recorded some pasted cartons but
  // hasn't advanced yet — those cartons are physically ready to ship
  // even though the job's still officially at Pasting.
  // The form and the button are separate rights now: finance fills in the
  // invoicing detail and it saves itself, the PM presses Record Delivery.
  const canRecordNow = managerMode
    ? isShadeOnly(j)
    : (typeof canRecordDelivery === 'function' && canRecordDelivery());
  const canFillNow = !managerMode && typeof canFillDeliveryDetails === 'function' && canFillDeliveryDetails();
  const canAddDelivery = canDeliverNow(j) && !isDelivered && (canRecordNow || canFillNow);
  const isAdminUser = typeof hasPerm === 'function' && seeBtn('job_btn_delete_delivery');
  // Pre-fill Unit Cartons with whatever's ready and not yet shipped (Ready
  // Cartons Qty minus what's already been delivered) — same idea as PO
  // No. / Batch No. pre-filling from the job card, still fully editable
  // for a genuinely partial shipment. Blank (not 0) when there's nothing
  // useful to suggest, so the placeholder shows instead.
  const readyNotYetShipped = Math.max(0, (typeof readyCartonsTotal === 'function' ? readyCartonsTotal(j) : 0) - shipped);
  const cartonsPrefill = deliveryTolPrefill(j, shipped, readyNotYetShipped);   // no more than the company's tolerance allows
  // Rate/Tax ride along with the delivery instead of a separate Save
  // Pricing step — whoever records the shipment confirms (or overrides)
  // the price at the same time. Pre-filled from the job's own saved rate,
  // or — once one exists — the Product Rate table's suggestion, filled
  // in as the actual value (not just a placeholder hint), so the
  // product's Rate really does apply to every new delivery by default
  // unless someone edits it here.
  const rEff = effectiveRate(j);
  // A NEW delivery starts at the product's standard rate (the tile on the Product Rate tab); only when the product has
  // none does it fall back to the job's own latest rate. Typing a different rate here marks that one shipment yellow.
  const stdRate = productRateFor(j.name);
  const rateFieldPrefill = stdRate !== null
    ? stdRate
    : ((j.rate !== null && j.rate !== undefined && j.rate !== '') ? j.rate : (rEff ? rEff.value : ''));
  const rateFieldPlaceholder = 'e.g. 12.50';
  const taxFieldPrefill = (j.tax_pct !== null && j.tax_pct !== undefined && j.tax_pct !== '') ? j.tax_pct : 18;

  // Every field, including Cartons, is inline-editable for whoever can
  // record deliveries. Cartons drives delqty/stage-completion (see
  // computeDeliveryUpdate), so PATCH /api/jobs/:id/deliveries/:index
  // recomputes both server-side on a cartons edit — same forward/back
  // stage rules the create/delete routes already use. Date stays fixed
  // (nobody's asked for that one).
  // Delivery details: the Record Delivery button (or Invoicing fields). E-FBR No., MSI No., Rate and
  // Sale Tax: Invoicing fields only (owner, 2026-11-10).
  // ...and Delivery details too (owner, 2026-11-30: the PM fills the delivery in - and could not correct it once recorded).
  const canEditEntries = !managerMode && (hasPerm('job_btn_record_delivery', 'yes') || hasPerm('job_btn_pricing', 'yes') || hasPerm('job_btn_delivery_details', 'yes'));
  const canEditInvoicing = !managerMode && hasPerm('job_btn_pricing', 'yes');
  const readCell = value => `<span title="${esc(value)}">${esc(value)}</span>`;
  const editCell = (i, field, value, opts2) => canEditEntries
    ? `<input type="${field === 'cartons' ? 'number' : 'text'}" ${field === 'cartons' ? 'min="0.01" step="any"' : ''} data-dk="${i}:${field}" value="${esc(value)}" onchange="saveDeliveryEntryField(${j.id}, ${i}, '${field}', this.value)" title="${esc((opts2&&opts2.title)||'')}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;">`
    : `<span title="${esc(value)}">${esc(value)}</span>`;
  // Cartons/Packets is a job-level figure (what the Pasting/Ready-to-
  // Deliver station wrote), not per-delivery — same value shows on every
  // card below, same way Rate/Company/etc. repeat per shipment row in the
  // Sale Report.
  const cartonsPackets = cartonsPacketsFor(j);
  const fieldBox = (label, valueHtml) => `<div style="min-width:0;"><div style="font-size:9px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;margin-bottom:2px;">${label}</div><div style="font-size:12.5px;">${valueHtml}</div></div>`;
  // Each recorded delivery gets its own yellow-tinted card (not a table
  // row) — a table row packed 7+ tiny inputs into one squeezed line;
  // cards give every field room to wrap onto its own line on a narrow
  // job-card panel, and the yellow tint marks "this delivery is recorded"
  // at a glance.
  const rows = list.length
    ? list.map((d, i) => {
        const ctns = d.cartons  || '';
        const dt   = d.date     || '';
        const po   = d.po_no    || '';
        const bat  = d.batch_no || '';
        const fbr  = d.fbr_no   || '';
        const msi  = d.msi_no   || '';
        const nt   = deliveryChallanText(d);
        const by   = d.by       || '';
        const sp   = shipmentPricing(j, d);
        const rateStyle = sp.override ? RATE_OVERRIDE_STYLE : '';
        // Linked-delivery tag — this shipment was recorded via "Deliver
        // Linked Jobs" alongside the partner job, sharing this same
        // challan/invoice. Shows which job it rode with.
        const linkedTag = (!isShadeCard && isShadeShipment(j, d) ? ' <span class="shade-card-sign">Shade Card</span>' : '') + (d.linked_job_id
          ? ` <span title="Linked delivery with Job E-${d.linked_job_id} — shares this challan/invoice" style="display:inline-block;background:#ede9fe;color:#5b21b6;font-size:9px;font-weight:700;padding:1px 5px;border-radius:999px;vertical-align:middle;white-space:nowrap;">E-${d.linked_job_id}</span>`
          : '');
        const delBtn = isAdminUser
          ? `<button type="button" class="btn btn-sm bf-delete" style="padding:2px 8px;font-size:11px;" onclick="removeDelivery(${j.id}, ${i})" title="Remove this delivery entry">&times;</button>`
          : '';
        return `<div style="background:#dcfce7;border:1px solid #22c55e;border-radius:8px;padding:10px 12px;margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span style="font-size:11px;color:var(--text2);display:inline-flex;align-items:center;gap:5px;">${canEditEntries
              ? `<input type="date" value="${esc(dt)}" data-dk="${i}:date" onchange="saveDeliveryEntryField(${j.id}, ${i}, 'date', this.value)" title="Delivery date — editable" style="padding:2px 4px;border:1px solid var(--border);border-radius:4px;font-size:11px;background:#fff;">`
              : esc(dt)} &middot; by <span style="color:var(--text);">${esc(by)}</span>${linkedTag}</span>
            ${delBtn}
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px;">
            ${fieldBox(countLabel, editCell(i, 'cartons', ctns, { title: 'Editing this changes Delivered Qty / stage — recompute is automatic.' }))}
            ${isShadeCard ? '' : fieldBox('Carton Shipper', canEditEntries
              ? `<input type="text" data-dk="${i}:shipper_lines" value="${esc(deliveryShipperShown(j, i))}" placeholder="e.g. 1200x4" title="This shipment's shipper cartons - qty in each x cartons, e.g. 1200x4. The other shipments are not affected." onchange="saveDeliveryEntryField(${j.id}, ${i}, 'shipper_lines', this.value)" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;">`
              : (deliveryShipperShown(j, i) ? `<b>${esc(deliveryShipperShown(j, i))}</b>` : '&mdash;'))}
            ${isShadeCard ? '' : fieldBox('Loose Carton Shipper', canEditEntries
              ? `<input type="text" data-dk="${i}:loose_lines" value="${esc(d.loose_lines || '')}" placeholder="e.g. 750x1" title="This shipment's loose shipper cartons, e.g. 750x1." onchange="saveDeliveryEntryField(${j.id}, ${i}, 'loose_lines', this.value)" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;">`
              : (d.loose_lines ? `<b>${esc(d.loose_lines)}</b>` : '&mdash;'))}
            ${isShadeCard ? '' : fieldBox('PO No.', editCell(i, 'po_no', po))}
            ${isShadeCard ? '' : fieldBox('Batch No.', editCell(i, 'batch_no', bat))}
            ${isShadeCard ? '' : fieldBox('E-FBR No.', canEditInvoicing ? editCell(i, 'fbr_no', fbr) : readCell(fbr))}
            ${isShadeCard ? '' : fieldBox('MSI No.', canEditInvoicing ? editCell(i, 'msi_no', msi) : readCell(msi))}
            ${isShadeCard ? '' : fieldBox('Rate / Carton', canEditInvoicing
              ? `<input type="number" min="0" step="any" data-dk="${i}:rate" value="${sp.rate !== null ? esc(String(sp.rate)) : ''}" title="${sp.override ? 'Differs from the product\'s standard rate. ' : ''}This shipment's own rate \u2014 other shipments are not affected." onchange="saveDeliveryEntryField(${j.id}, ${i}, 'rate', this.value)" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;${rateStyle}">`
              : (sp.rate !== null ? `<span style="${rateStyle}">${fmtRate(sp.rate)}</span>` : '&mdash;'))}
            ${isShadeCard ? '' : fieldBox('Sale Tax %', canEditInvoicing
              ? `<input type="number" min="0" step="any" data-dk="${i}:tax_pct" value="${esc(String(sp.tax))}" title="This shipment's own sale tax \u2014 other shipments are not affected." onchange="saveDeliveryEntryField(${j.id}, ${i}, 'tax_pct', this.value)" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;box-sizing:border-box;font-size:12px;">`
              : esc(String(sp.tax)) + '%')}
            ${fieldBox(isShadeCard ? 'Delivery Challan (auto)' : 'Invoice No.', isShadeCard ? `<span title="${esc(nt)}">${esc(nt)}</span>` : editCell(i, 'notes', nt))}
          </div>
        </div>`;
      }).join('')
    : `<div style="text-align:center;color:var(--text3);font-style:italic;padding:16px;">No deliveries recorded yet.</div>`;

  // Ready-but-not-shipped chip — same figure the tile's own READY badge
  // shows (Ready to Deliver Qty minus what's already shipped). Sits right
  // next to the PARTIAL pill so it's obvious this isn't just "owed"
  // cartons still in production — some of it is already sitting ready.
  const readyChip = readyNotYetShipped > 0
    ? ` <span style="background:#16a34a;color:#fff;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">READY &mdash; ${readyNotYetShipped.toLocaleString()}</span>`
    : '';
  const statusPill = showAsDelivered
    ? `<span style="background:var(--bf-delivered);color:var(--bf-delivered-text);padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">${isDelivered ? 'FULLY DELIVERED' : 'DELIVERED'}</span>`
    : list.length && isMilStockLeft(j)
      ? `<span style="background:var(--bf-delivered);color:var(--bf-delivered-text);padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">DELIVERED &mdash; ${shipped.toLocaleString()}</span>${readyChip}`
    : list.length
      ? `<span style="background:#f59e0b;color:#fff;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">PARTIAL${booked ? ' &mdash; ' + (isMilJobRow(j) && !isShadeCard ? partialLeftCartons(j) : remaining).toLocaleString() + ' ' + countUnit.toUpperCase() + ' LEFT' + (isMilJobRow(j) && !isShadeCard ? ' IN PO' : '') : ''}</span>${readyChip}`
      : `<span style="background:#e5e7eb;color:#374151;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.5px;">NOT YET DELIVERED</span>${readyChip}`;

  const summaryLine = booked
    ? `${(j.stock_group_name || j.group_job_id) && !isShadeCard ? 'To ship' : 'Booked'}: <b>${booked.toLocaleString()}</b> ${countUnit} &middot; Shipped: <b>${shipped.toLocaleString()}</b> ${countUnit} &middot; Remaining: <b>${remaining.toLocaleString()}</b> ${countUnit}`
    : `Shipped: <b>${shipped.toLocaleString()}</b> ${countUnit} (booked P.O. qty not set)`;
  const tolLine = deliveryTolLine(j, shipped, readyNotYetShipped);

  // Rate/Tax are only editable here for whoever actually holds
  // delivery_write — the Station Manager flow (managerMode) reaches
  // canAddDelivery via the shade-card carve-out alone, without that
  // permission, and previously only ever saw pricing as read-only text
  // (see pricingInfoLine below), never a live input. Keep it that way.
  // Shade cards are proofs, not invoiced orders: none of the invoicing fields apply to them.
  const showPricingFields = !managerMode && !isShadeCard && hasPerm('job_btn_pricing', 'yes');
  const addForm = canAddDelivery
    ? `<div class="deliv-add" style="margin-top:10px;padding:10px 12px;background:#f9fafb;border:1px dashed #d1d5db;border-radius:8px;">
        <div style="display:grid;grid-template-columns:${isShadeCard ? '1fr 1fr' : '1fr 1fr 1fr 1fr 1fr 1fr'};gap:8px;align-items:end;">
          ${isShadeCard ? '' : `
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Carton Shipper</label>
            <input type="text" id="deliv-cartons-packets" value="${esc(String(draftVal('cartons_packets', shipperFormPrefill(j, 'main'))))}"${draftShip('cartons_packets')} placeholder="e.g. 1200x4" title="The shipper cartons going in this shipment - qty in each x cartons, e.g. 1200x4 (two kinds: 1200x4 + 1000x2). Starts at what is left of the Carton Shipper packed at the Station." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font-weight:600;">
          </div>
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Loose Carton Shipper</label>
            <input type="text" id="deliv-loose-packets" value="${esc(String(draftVal('loose_packets', shipperFormPrefill(j, 'loose'))))}"${draftShip('loose_packets')} placeholder="e.g. 750x1" title="The loose shipper cartons going in this shipment, e.g. 750x1. Starts at what is left of the Loose Carton Shipper packed at the Station." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;font-weight:600;">
          </div>
          `}
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">${countLabel} *</label>
            <input type="number" id="deliv-cartons" min="1" step="any" oninput="delete this.dataset.auto;deliveryQtyNote(${j.id})" value="${esc(String(draftVal('cartons', cartonsPrefill)))}"${draftSave('cartons')} placeholder="" title="Pre-filled from Ready Cartons Qty minus what's already shipped — edit if you're shipping a different amount." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
            ${isShadeCard ? '' : `<div id="deliv-qty-note" style="font-size:10.5px;line-height:1.3;margin-top:2px;">${deliveryQtyNoteHtml(j, draftVal('cartons_packets', shipperFormPrefill(j, 'main')), draftVal('loose_packets', shipperFormPrefill(j, 'loose')), draftVal('cartons', cartonsPrefill))}</div>`}
          </div>
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Date *</label>
            <input type="date" id="deliv-date" value="${esc(String(draftVal('date', localDateISO())))}"${draftSave('date')} style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>
          ${isShadeCard ? '' : `<div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">PO No.</label>
            <input type="text" id="deliv-po" value="${esc(String(draftVal('po_no', j.ref || '')))}"${draftSave('po_no')} list="po-dl-deliv" onfocus="if (typeof poFillPick === 'function') poFillPick([${j.id}])" placeholder="" title="Pre-filled from the job card's PO No. — pick the PO this shipment is on, if it is a new one." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Batch No.</label>
            <input type="text" id="deliv-batch" value="${esc(String(draftVal('batch_no', j.bno || '')))}"${draftSave('batch_no')} placeholder="" title="Pre-filled from the job card's Batch No. — edit if this shipment carries a different batch." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>`}
        </div>
        <div style="display:grid;grid-template-columns:${isShadeCard ? '1fr auto' : (showPricingFields ? '1fr 1fr 1fr 0.8fr 0.7fr auto' : '1fr 1fr 1fr auto')};gap:8px;align-items:end;margin-top:8px;">
          ${isShadeCard ? '' : `
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">E-FBR No.</label>
            <input type="text" id="deliv-fbr" value="${esc(String(draftVal('efbr_no', '')))}"${draftSave('efbr_no')} placeholder="" title="FBR electronic sales tax invoice number for this shipment." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">MSI No.</label>
            <input type="text" id="deliv-msi" value="${esc(String(draftVal('msi_no', '')))}"${draftSave('msi_no')} placeholder="" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>
          `}
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">${isShadeCard ? 'Delivery Challan (auto)' : 'Invoice No.'}</label>
            <input type="text" id="deliv-notes" value="${esc(String(isShadeCard ? '' : draftVal('invoice_no', '')))}"${isShadeCard ? '' : draftSave('invoice_no')} ${isShadeCard ? 'readonly' : ''} placeholder="${isShadeCard ? 'Assigned on save…' : ''}" title="${isShadeCard ? 'Always auto-numbered against the shop\'s single DC register (DC-01, DC-02, …) — not editable. The same number to write into the physical DC register.' : ''}" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;${isShadeCard ? 'background:#f3f4f6;color:var(--text2);cursor:not-allowed;' : ''}">
          </div>
          ${showPricingFields ? `<div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Rate / Carton</label>
            <input type="number" id="deliv-rate" min="0" step="any" value="${esc(String(draftVal('rate', rateFieldPrefill)))}"${draftSave('rate')} placeholder="" title="Pre-filled from the Product Rate tab's rate for this product. Type a different rate for just this delivery and it shows yellow in the history — the product's own rate and every other shipment stay as they are." style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>
          <div style="min-width:0;">
            <label style="font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:0.4px;display:block;margin-bottom:2px;">Sale Tax %</label>
            <input type="number" id="deliv-tax" min="0" step="any" value="${esc(String(draftVal('tax_pct', taxFieldPrefill)))}"${draftSave('tax_pct')} style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;box-sizing:border-box;">
          </div>` : ''}
          <div style="display:flex;gap:6px;align-items:flex-end;flex-wrap:wrap;">
          ${canRecordNow
            ? `<button type="button" class="btn bf-delivery" style="white-space:nowrap;" onclick="${managerMode ? `recordDeliveryManager(${j.id})` : `recordDelivery(${j.id})`}">+ ${isShadeCard ? 'Shade Card' : 'Record'} Delivery</button>`
            : `<div style="font-size:11px;color:var(--text2);line-height:1.35;">Saved as you type.<br>Recording the delivery is done by whoever holds that button.</div>`}
          ${(!managerMode && typeof canPmCheck === 'function' && canPmCheck()) ? `<button type="button" class="btn bf-main" style="white-space:nowrap;font-weight:700;" onclick="savePmDeliveryDetails(${j.id})" title="Save these delivery details and send the job to Billing - no delivery is recorded">Save</button>` : ''}
          </div>
          <div id="deliv-draft-state" style="font-size:11px;font-weight:700;margin-top:4px;opacity:0;transition:opacity 0.25s;">&nbsp;</div>
        </div>
      </div>${(j.linked_job_id && canRecordNow) ? `<div style="margin-top:8px;">
        <button type="button" class="btn btn-sm bf-delivery" onclick="openDeliverLinkedModal(${j.id})" title="Ship this job together with linked Job E-${j.linked_job_id} under one challan">Deliver Linked (with E-${j.linked_job_id})</button>
      </div>` : ''}`
    : (stageIdx < 5
        ? `<div style="margin-top:10px;padding:8px 12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#9a3412;font-size:12px;">Job hasn&rsquo;t reached &ldquo;Ready to Deliver&rdquo; yet &mdash; move it there before recording a shipment.</div>`
        : stageIdx === 5
          ? `<div style="margin-top:10px;padding:8px 12px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#9a3412;font-size:12px;">Job is at Pasting &mdash; record some pasted cartons on the Pasting station to enable partial shipping from here.</div>`
          : '');

  const pricingText = `Rate: <b>${rEff ? fmtRate(rEff.value) + (rEff.suggested ? ' <span style="font-weight:400;font-style:italic;color:var(--text2);">(suggested)</span>' : '') : '—'}</b> &middot; Sale Tax: <b>${esc(String(taxFieldPrefill))}%</b>`;

  return `<div class="jc-deliveries ceo-hide-inner" style="margin-top:16px;padding:12px 14px;${isShadeCard ? 'background:#fdf2f8;border:1.5px solid #be185d;' : 'background:#fff;border:1px solid var(--border);'}border-radius:10px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div style="font-size:12px;color:${isShadeCard ? '#9d174d' : 'var(--text2)'};text-transform:uppercase;letter-spacing:0.5px;font-weight:700;">${isShadeCard ? 'Shade Card Delivery' : 'Deliveries'}</div>
      ${statusPill}
    </div>
    <div style="font-size:12px;color:var(--text);margin-bottom:8px;">${summaryLine}${tolLine}</div>
    ${isShadeCard ? '' : `<div style="font-size:12px;color:var(--text);margin-bottom:8px;">${pricingText}</div>`}
    <div>${rows}</div>
    ${addForm}
    ${companyInfoLine(j)}
  </div>`;
}

// Company info (NTN, Destination) — read-only on every job card, sourced
// from Company Settings by job.client (case-insensitive), same lookup
// shape as productRateFor(). Never editable here; see openCompanySettings().
function companyInfoLine(j) {
  const c = resolveCompanySettings(j && j.client);
  if (!c || (!c.ntn && !c.destination)) return '';
  const parts = [];
  if (c.ntn)         parts.push(`<b>NTN</b> ${esc(c.ntn)}`);
  if (c.destination) parts.push(`<b>Destination</b> ${esc(c.destination)}`);
  return `<div style="font-size:12px;color:var(--text);margin:10px 0;">${parts.join(' &middot; ')}</div>`;
}
