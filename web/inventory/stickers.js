// ── Stickers tab ─────────────────────────────────────────────
// Carton labels printed and pasted on shipping cartons. Pick a job and the
// Despatch To / P.O. No. / Description fields auto-fill from the job card —
// the user only enters quantity per carton and total cases, then prints
// stickers 1..N (or a sub-range for reprints). One sticker per A4 page.
// Stickers combobox state — separate from the job model so we can do
// instant client-side filtering across the full jobs list.
let stickerJobList = [];          // jobs sorted most-recent first (cached)
let stickerActiveIdx = -1;        // keyboard-highlighted item in the dropdown

// Multiple sticker "variants" for the same job — each variant is one
// (qty-per-carton, total-cases) pair. Case numbers run continuously across
// all variants (variant 1: 1..N1, variant 2: N1+1..N1+N2, ...).
// Default to a single variant so the form looks identical to the old
// single-batch UI until the user clicks "+ Add another quantity".
let stickerVariants = [{ qty: '', total: '' }];

// Sticker form source: 'job' (default — pick a job, fields autofill +
// lock) or 'manual' (job picker hidden, all fields freely editable so
// the user can print a one-off sticker without a job tied to it).
let stickerMode = 'job';
function setStickerMode(mode) {
  stickerMode = (mode === 'manual') ? 'manual' : 'job';
  const jobRow   = document.getElementById('stk-job-row');
  const btnJob   = document.getElementById('stk-source-job');
  const btnMan   = document.getElementById('stk-source-manual');
  const fields   = ['stk-despatch', 'stk-po', 'stk-desc']
    .map(id => document.getElementById(id))
    .filter(Boolean);
  if (!jobRow) return;
  if (stickerMode === 'manual') {
    jobRow.style.display = 'none';
    btnJob.classList.remove('active'); btnMan.classList.add('active');
    fields.forEach(el => {
      el.readOnly = false;
      el.classList.remove('stk-readonly');
      el.placeholder = el.id === 'stk-desc' ? 'e.g. Carton description' :
                       el.id === 'stk-po'   ? 'e.g. PO-1234'             :
                                              'e.g. Client name';
    });
  } else {
    jobRow.style.display = '';
    btnJob.classList.add('active'); btnMan.classList.remove('active');
    fields.forEach(el => {
      el.readOnly = true;
      el.classList.add('stk-readonly');
      el.placeholder = 'Auto-filled from job';
    });
  }
}

function initStickersTab() {
  // Cache the jobs sorted most-recent first so the searchable dropdown
  // shows the freshest job at the top by default.
  stickerJobList = [...jobs].sort((a, b) => (b.id || 0) - (a.id || 0));
  // Re-apply the current source mode so toggling tabs doesn't lose state.
  setStickerMode(stickerMode);

  // Default date = today (only if not already set so we keep user's tweak)
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const dateInput = document.getElementById('stk-date');
  if (!dateInput.value) dateInput.value = `${yyyy}-${mm}-${dd}`;

  // If a job was previously selected, restore its label in the search input
  const prevId = +document.getElementById('stk-job').value;
  const prev = prevId ? jobs.find(j => j.id === prevId) : null;
  if (prev) document.getElementById('stk-job-search').value = stickerJobLabel(prev);

  // Trigger the autofill in case prior values are stale
  applyStickerJob(prev || null);

  // Render the (qty/total) variants block. Defaults to one variant so the
  // form looks the same as the old single-batch UI; users hit
  // "+ Add another quantity" to add more rows.
  if (!stickerVariants || !stickerVariants.length) {
    stickerVariants = [{ qty: '', total: '' }];
  }
  renderStickerVariants();

  // Close the dropdown when clicking anywhere outside the combobox.
  // Idempotent — only attach the listener once.
  if (!window._stkOutsideHandler) {
    window._stkOutsideHandler = (e) => {
      const combo = document.getElementById('stk-job-combo');
      if (combo && !combo.contains(e.target)) closeStickerJobList();
    };
    document.addEventListener('mousedown', window._stkOutsideHandler);
  }
}

// One-line summary of a job for the dropdown — same format used for the
// input's display value once a job is picked.
function stickerJobLabel(j) {
  if (!j) return '';
  return `E-${j.id}` + (j.jobcode ? ` · ${j.jobcode}` : '') + ` — ${j.name || ''} (${j.client || ''})`;
}

function openStickerJobList() {
  filterStickerJobs();
  document.getElementById('stk-job-list').style.display = 'block';
}
function closeStickerJobList() {
  document.getElementById('stk-job-list').style.display = 'none';
  stickerActiveIdx = -1;
}

// Filter the cached jobs against the current query. Matches across id,
// jobcode, name, client and ref — the four fields users actually search by.
function filterStickerJobs() {
  const q = document.getElementById('stk-job-search').value.trim().toLowerCase();
  const list = document.getElementById('stk-job-list');
  const matches = stickerJobList.filter(j => {
    if (!q) return true;
    const hay = [
      'e-' + j.id,
      String(j.id),
      j.jobcode || '',
      j.name || '',
      j.client || '',
      j.ref || '',
    ].join(' ');
    return searchMatch(hay, q);
  }).slice(0, 50); // cap at 50 results — keeps the dropdown snappy on huge job lists

  if (!matches.length) {
    list.innerHTML = '<div class="stk-combobox-empty">No matching jobs</div>';
  } else {
    list.innerHTML = matches.map((j, i) =>
      `<div class="stk-combobox-item${i === stickerActiveIdx ? ' active' : ''}" data-id="${j.id}" onmousedown="selectStickerJob(${j.id})">
        <div>${esc(stickerJobLabel(j))}</div>
        ${j.ref ? `<div class="ci-meta">P.O. ${esc(j.ref)}</div>` : ''}
      </div>`
    ).join('');
  }
  list.style.display = 'block';
  // Reset highlight so arrow-keys start fresh after each keystroke
  stickerActiveIdx = matches.length ? 0 : -1;
  highlightStickerActive();
}

function highlightStickerActive() {
  const items = document.querySelectorAll('#stk-job-list .stk-combobox-item');
  items.forEach((el, i) => el.classList.toggle('active', i === stickerActiveIdx));
  // Keep the active item visible inside the scrollable dropdown
  if (stickerActiveIdx >= 0 && items[stickerActiveIdx]) {
    items[stickerActiveIdx].scrollIntoView({ block: 'nearest' });
  }
}

// Arrow-key + Enter + Escape handling for the search input
function onStickerJobKey(e) {
  const items = document.querySelectorAll('#stk-job-list .stk-combobox-item');
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    stickerActiveIdx = Math.min(stickerActiveIdx + 1, items.length - 1);
    highlightStickerActive();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    stickerActiveIdx = Math.max(stickerActiveIdx - 1, 0);
    highlightStickerActive();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (stickerActiveIdx >= 0 && items[stickerActiveIdx]) {
      selectStickerJob(+items[stickerActiveIdx].dataset.id);
    }
  } else if (e.key === 'Escape') {
    closeStickerJobList();
  }
}

function selectStickerJob(id) {
  const j = jobs.find(x => x.id === id);
  document.getElementById('stk-job').value = id;
  document.getElementById('stk-job-search').value = stickerJobLabel(j);
  closeStickerJobList();
  // Quantity per carton + Total Cases from what the Station packed (owner, 2026-11-14).
  const v = stickerVariantsFromJob(j);
  stickerVariants = v.length ? v : [{ qty: '', total: '' }];
  applyStickerJob(j);
  renderStickerVariants();
}
// One row per qty in each carton: Carton Shipper lines first, then Loose (the part-filled cartons go last).
function stickerVariantsFromJob(j) {
  const p = (j && j.particulars) || {};
  const out = [];
  for (const key of ['ready_packets_qty', 'loose_shipper_qty']) {
    const by = new Map();
    for (const l of shipperLinesUpTo(p[key], null)) if (l.per > 0 && l.cartons > 0) by.set(l.per, (by.get(l.per) || 0) + l.cartons);
    for (const [per, n] of by) out.push({ qty: String(+per.toFixed(3)), total: String(+n.toFixed(3)) });
  }
  return out;
}

// Apply a selected job's fields to the read-only autofill inputs and
// refresh the preview. Pulled out of selectStickerJob so initStickersTab
// can call it during state restoration.
function applyStickerJob(j) {
  document.getElementById('stk-despatch').value = j ? (j.client || '') : '';
  document.getElementById('stk-po').value       = j ? (j.ref || '')    : '';
  document.getElementById('stk-desc').value     = j ? (j.name || '')   : '';
  renderStickerPreview();
}

// ── Sticker variants ─────────────────────────────────────────
// Sum of `total` across all variants — used as the master case count.
function getStickerTotalCases() {
  return stickerVariants.reduce((a, v) => a + (+v.total || 0), 0);
}

// Walk the variants in order and return the qty-per-carton that applies to
// a given case number (1-indexed). Cases 1..N1 belong to variant 0,
// N1+1..N1+N2 to variant 1, etc.
function getStickerQtyForCase(caseNo) {
  let start = 1;
  for (const v of stickerVariants) {
    const t = +v.total || 0;
    if (t <= 0) continue;
    if (caseNo >= start && caseNo < start + t) return v.qty;
    start += t;
  }
  return '';
}

// Rebuild the variants form block from `stickerVariants` state. Called on
// initial render, add, and remove — NOT on every keystroke (that destroys
// focus). Each row has stable ids (stk-var-qty-N, stk-var-total-N) and a
// hint span (stk-var-range-N) that the lightweight `syncStickerHints`
// updates in place while the user types.
function renderStickerVariants() {
  const wrap = document.getElementById('stk-variants');
  if (!wrap) return;
  wrap.innerHTML = stickerVariants.map((v, i) => {
    const removeBtn = i > 0
      ? `<button type="button" onclick="removeStickerVariant(${i})" title="Remove this variant"
                 style="margin-bottom:2px;padding:6px 10px;background:transparent;border:1px solid var(--border);border-radius:4px;cursor:pointer;color:var(--text2);font-size:14px;">&times;</button>`
      : '';
    const variantLabel = stickerVariants.length === 1
      ? 'Quantity (per carton)'
      : `Variant ${i + 1} — Quantity per carton`;
    const sep = i > 0 ? 'border-top:1px dashed var(--border);padding-top:10px;margin-top:10px;' : '';
    return `
      <div class="stk-variant-row" style="${sep}">
        <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:12px;align-items:end;">
          <div class="stk-row" style="margin:0;">
            <label class="stk-label">${variantLabel}</label>
            <input type="number" id="stk-var-qty-${i}" class="stk-input" placeholder="e.g. 600" min="0"
                   value="${esc(String(v.qty || ''))}"
                   oninput="updateStickerVariant(${i}, 'qty', this.value)">
          </div>
          <div class="stk-row" style="margin:0;">
            <label class="stk-label">Total Cases <span id="stk-var-range-${i}" style="color:var(--text2);font-weight:400;font-size:12px;margin-left:6px;"></span></label>
            <input type="number" id="stk-var-total-${i}" class="stk-input" placeholder="e.g. 10" min="1"
                   value="${esc(String(v.total || ''))}"
                   oninput="updateStickerVariant(${i}, 'total', this.value)">
          </div>
          <div>${removeBtn}</div>
        </div>
      </div>`;
  }).join('');

  syncStickerHints();
}

// Update the case-range hints and the reprint "To #" total without
// touching the input elements themselves — preserves caret/focus while
// the user types into a variant field.
function syncStickerHints() {
  // 1) Per-variant case-range hint ("cases 1–10")
  let cursor = 1;
  stickerVariants.forEach((v, i) => {
    const t = +v.total || 0;
    const span = document.getElementById(`stk-var-range-${i}`);
    if (span) {
      if (t > 0) {
        const start = cursor;
        const end   = cursor + t - 1;
        span.textContent = `(cases ${start}–${end})`;
      } else {
        span.textContent = '';
      }
    }
    cursor += t;
  });

  // 2) Auto-bump reprint "To #" to the new grand total when the user
  // hasn't customised the range — keeps "print all" frictionless.
  const toInput   = document.getElementById('stk-to');
  const fromInput = document.getElementById('stk-from');
  const grandTotal = getStickerTotalCases();
  if (toInput) {
    const last = +toInput.dataset.lastTotal || 0;
    if (!toInput.value || +toInput.value === last || +toInput.value > grandTotal) {
      toInput.value = grandTotal || '';
    }
    toInput.dataset.lastTotal = grandTotal;
  }
  if (fromInput && !fromInput.value) fromInput.value = 1;

  // 3) Refresh the live preview.
  renderStickerPreview();
}

function addStickerVariant() {
  stickerVariants.push({ qty: '', total: '' });
  renderStickerVariants();
}

function removeStickerVariant(i) {
  if (i <= 0 || i >= stickerVariants.length) return; // never remove the first
  stickerVariants.splice(i, 1);
  renderStickerVariants();
}

// Called from each variant input's oninput. Only updates state and the
// lightweight hints — does NOT rebuild the variants HTML, so focus and
// caret position stay on the input the user is typing into.
function updateStickerVariant(i, field, value) {
  if (!stickerVariants[i]) return;
  stickerVariants[i][field] = value;
  syncStickerHints();
}

// Format date as DD-MM-YYYY (matches the sample sticker's "15-12-2022")
function fmtStickerDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

// Walk every .sticker-row-value inside `root` and shrink the inner
// .sticker-fit span's font-size until its (now wrappable, see the
// .sticker-row-value CSS) text fits the cell's fixed row height. The
// taller 3.5in sticker gives long values like Despatch To / Description
// room to wrap onto a 2nd line first — only once 2 lines still overflow
// does the font actually shrink, so short values (PO#, Quantity, Case#)
// never lose size at all.
//
// Wrapping means width no longer predicts height linearly, so this
// steps down in 0.5pt increments (bounded by FLOOR_PT) instead of the
// one-shot scale math a single-line fit could use. Cells that already
// fit on the first check (the common case) skip the loop entirely, so
// a full run of short values stays cheap.
function fitStickerText(root) {
  if (!root) return;
  const FLOOR_PT = 6;
  // Owner, 2026-12-21: the per-cell measure loop below used to run on every
  // sticker, so a 400 / 500 sticker print was 2000+ reflows and Chrome's tab
  // ran out of memory ("site not working"). Every sticker in a print run
  // shares the same Despatch / P.O. / Description / Qty - only the Case # row
  // changes, and that row is short (never needs shrinking) - so now we fit
  // the first sticker once and copy the font-size across the rest. The Case #
  // cell on each sticker keeps its base font-size as set by the stylesheet.
  const stickers = root.querySelectorAll('.sticker');
  if (!stickers.length) return;
  const firstCells = stickers[0].querySelectorAll('.sticker-row-value');
  const sizes = [];
  firstCells.forEach((cell, i) => {
    const span = cell.querySelector('.sticker-fit');
    if (!span) { sizes[i] = ''; return; }
    const basePt = cell.closest('.sticker-4x3') ? 9 : 12;
    let pt = basePt;
    span.style.fontSize = pt + 'pt';
    while (pt > FLOOR_PT && cell.scrollHeight > cell.clientHeight + 1) {
      pt -= 0.5;
      span.style.fontSize = pt + 'pt';
    }
    sizes[i] = pt + 'pt';
  });
  // Stamp the fitted font-sizes onto the matching cells on every later
  // sticker - no measurement, no reflow per sticker.
  for (let s = 1; s < stickers.length; s++) {
    const cells = stickers[s].querySelectorAll('.sticker-row-value');
    for (let i = 0; i < cells.length && i < sizes.length; i++) {
      const span = cells[i].querySelector('.sticker-fit');
      if (span && sizes[i]) span.style.fontSize = sizes[i];
    }
  }
}

// Shrinks "Supreme Art" / "Private Limited" to fit the header-right
// column's width — that column got a lot narrower once the logo box
// widened to its trimmed 2.05:1 ratio, so this guarantees neither line
// can ever clip regardless of exact text/column width. Single-line
// (nowrap), so width-based shrink (not fitStickerText's wrap-then-
// height-shrink) is the right check here.
function fitStickerBrand(root) {
  if (!root) return;
  const FLOOR_PT = 6;
  // The brand text ("Supreme Art" / "Private Limited") is the same on every
  // sticker, so measure one and stamp the rest - a 500-sticker print would
  // otherwise force 1000 width reflows and crash the tab (owner, 2026-12-21).
  const stickers = root.querySelectorAll('.sticker');
  if (!stickers.length) return;
  const firstLines = stickers[0].querySelectorAll('.sticker-brand-main, .sticker-brand-sub');
  const sizes = [];
  firstLines.forEach((line, i) => {
    const span = line.querySelector('.sticker-brand-fit');
    if (!span) { sizes[i] = ''; return; }
    const basePt = line.classList.contains('sticker-brand-main') ? 15 : 10;
    let pt = basePt;
    span.style.fontSize = pt + 'pt';
    while (pt > FLOOR_PT && line.scrollWidth > line.clientWidth + 1) {
      pt -= 0.5;
      span.style.fontSize = pt + 'pt';
    }
    sizes[i] = pt + 'pt';
  });
  for (let s = 1; s < stickers.length; s++) {
    const lines = stickers[s].querySelectorAll('.sticker-brand-main, .sticker-brand-sub');
    for (let i = 0; i < lines.length && i < sizes.length; i++) {
      const span = lines[i].querySelector('.sticker-brand-fit');
      if (span && sizes[i]) span.style.fontSize = sizes[i];
    }
  }
}

// Small line-art icons for each row label — plain stroke, no fill, so
// they print cleanly in black and white at label size. Each sits inside
// the same circle outline to match the reference design.
function stickerIcon(inner) {
  return `<svg class="sticker-row-icon" viewBox="0 0 24 24" aria-hidden="true">` +
    `<circle cx="12" cy="12" r="10.5" fill="none" stroke="#000" stroke-width="1.1"/>` +
    inner +
    `</svg>`;
}
const STICKER_ICONS = {
  despatch: stickerIcon('<path d="M3.5 15V9.3h7.2V15M3.5 15h1.3M10.7 15h.9m0 0h2.6v-3l-1.9-2H10.7v5" fill="none" stroke="#000" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.6" cy="15.8" r="1.15" fill="none" stroke="#000" stroke-width="1"/><circle cx="13.2" cy="15.8" r="1.15" fill="none" stroke="#000" stroke-width="1"/>'),
  po: stickerIcon('<path d="M8.2 5.2h4.6l2.9 2.9V18H8.2V5.2z" fill="none" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/><path d="M12.8 5.2V8h2.9" fill="none" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/><line x1="9.9" y1="11.2" x2="14" y2="11.2" stroke="#000" stroke-width="1"/><line x1="9.9" y1="13.6" x2="14" y2="13.6" stroke="#000" stroke-width="1"/>'),
  desc: stickerIcon('<path d="M7 8.7L12 6l5 2.7v6.6L12 18l-5-2.7V8.7z" fill="none" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/><path d="M7 8.7L12 11.4l5-2.7M12 11.4V18" fill="none" stroke="#000" stroke-width="1.1" stroke-linejoin="round"/>'),
  qty: stickerIcon('<rect x="5.8" y="11.2" width="6" height="6" fill="none" stroke="#000" stroke-width="1.1"/><rect x="12.2" y="6.8" width="6" height="6" fill="none" stroke="#000" stroke-width="1.1"/>'),
  case: stickerIcon('<rect x="5.8" y="5.8" width="5.2" height="5.2" fill="none" stroke="#000" stroke-width="1.1"/><rect x="13" y="5.8" width="5.2" height="5.2" fill="none" stroke="#000" stroke-width="1.1"/><rect x="5.8" y="13" width="5.2" height="5.2" fill="none" stroke="#000" stroke-width="1.1"/><rect x="13" y="13" width="5.2" height="5.2" fill="none" stroke="#000" stroke-width="1.1"/>'),
};

function buildStickerHTML(opts) {
  // opts: { despatch, po, desc, qty, caseNo, caseTotal, date }
  const sizeClass = opts.size === '4x3'
    ? ' sticker-4x3'
    : (opts.size === 'sheet-6' ? ' sticker-sheet-6' : '');
  return `
    <div class="sticker${sizeClass}">
      <div class="sticker-header">
        <div class="sticker-logo" role="img" aria-label="Supreme Art"></div>
        <div class="sticker-header-divider"></div>
        <div class="sticker-header-right">
          <div class="sticker-brand-main"><span class="sticker-brand-fit">Supreme Art</span></div>
          <div class="sticker-brand-sub"><span class="sticker-brand-fit">Private Limited</span></div>
          <div class="sticker-date">Date: <b>${esc(fmtStickerDate(opts.date))}</b></div>
        </div>
      </div>
      <div class="sticker-row">
        <div class="sticker-row-label">${STICKER_ICONS.despatch}Despatch To</div>
        <div class="sticker-row-value"><span class="sticker-fit">${esc(opts.despatch || '')}</span></div>
      </div>
      <div class="sticker-row">
        <div class="sticker-row-label">${STICKER_ICONS.po}P.O. #</div>
        <div class="sticker-row-value big"><span class="sticker-fit">${esc(opts.po || '')}</span></div>
      </div>
      <div class="sticker-row">
        <div class="sticker-row-label">${STICKER_ICONS.desc}Description</div>
        <div class="sticker-row-value"><span class="sticker-fit">${esc(opts.desc || '')}</span></div>
      </div>
      <div class="sticker-row">
        <div class="sticker-row-label">${STICKER_ICONS.qty}Quantity</div>
        <div class="sticker-row-value"><span class="sticker-fit">${esc(String(opts.qty || ''))}</span></div>
      </div>
      <div class="sticker-row">
        <div class="sticker-row-label">${STICKER_ICONS.case}Case #</div>
        <div class="sticker-row-value"><span class="sticker-fit">${opts.caseNo} of ${opts.caseTotal}</span></div>
      </div>
    </div>`;
}

function renderStickerPreview() {
  const despatch = document.getElementById('stk-despatch').value.trim();
  const po       = document.getElementById('stk-po').value.trim();
  const desc     = document.getElementById('stk-desc').value.trim();
  const date     = document.getElementById('stk-date').value;
  const size     = document.getElementById('stk-size')?.value || '4x3';
  const total    = getStickerTotalCases();
  const from     = Math.max(1, +document.getElementById('stk-from').value || 1);
  const to       = +document.getElementById('stk-to').value || total;

  const hint = document.getElementById('stk-count-hint');
  const previewBox = document.getElementById('stk-preview');

  if (!total || total < 1) {
    previewBox.innerHTML = '<div style="color:#94a3b8;padding:40px;text-align:center;font-size:13px;">Fill in the form to see a sticker preview…</div>';
    if (hint) hint.textContent = '';
    return;
  }
  const validFrom = Math.min(Math.max(1, from), total);
  const validTo   = Math.min(Math.max(validFrom, to), total);
  const count = validTo - validFrom + 1;
  // Preview shows the qty that applies to the first case in the chosen range.
  const previewQty = getStickerQtyForCase(validFrom);
  if (hint) {
    const variantNote = stickerVariants.length > 1
      ? ` · ${stickerVariants.length} variants`
      : '';
    hint.textContent = `${count} sticker${count === 1 ? '' : 's'} will print (case #${validFrom} → #${validTo} of ${total}${variantNote}).`;
  }

  previewBox.innerHTML = buildStickerHTML({
    despatch, po, desc, qty: previewQty, date, size,
    caseNo: validFrom,
    caseTotal: total,
  });
  fitStickerText(previewBox);
  fitStickerBrand(previewBox);
}

function printStickers() {
  const despatch = document.getElementById('stk-despatch').value.trim();
  const po       = document.getElementById('stk-po').value.trim();
  const desc     = document.getElementById('stk-desc').value.trim();
  const date     = document.getElementById('stk-date').value;
  const size     = document.getElementById('stk-size')?.value || '4x3';
  const total    = getStickerTotalCases();
  const from     = Math.max(1, +document.getElementById('stk-from').value || 1);
  const to       = +document.getElementById('stk-to').value || total;

  // Validation — give the user a clear message rather than printing junk.
  if (!despatch) return notify(stickerMode === 'manual'
    ? 'Despatch To is required.'
    : 'Select a job first (Despatch To is empty).');
  if (!total || total < 1) return notify('Enter total cases for at least one variant.');
  // Each variant must have a qty if it has cases > 0.
  for (let i = 0; i < stickerVariants.length; i++) {
    const v = stickerVariants[i];
    const t = +v.total || 0;
    if (t > 0 && (!v.qty || String(v.qty).trim() === '')) {
      return notify(`Enter the quantity per carton for variant ${i + 1}.`);
    }
  }

  const validFrom = Math.min(Math.max(1, from), total);
  const validTo   = Math.min(Math.max(validFrom, to), total);

  // Die-cut labels print one per page; the restored 7.5in × 10in sheet
  // prints the original six stickers in a 2-column × 3-row grid.
  const STICKERS_PER_SHEET = size === 'sheet-6' ? 6 : 1;
  const all = [];
  for (let i = validFrom; i <= validTo; i++) {
    const qty = getStickerQtyForCase(i);
    all.push(buildStickerHTML({
      despatch, po, desc, qty, date, size,
      caseNo: i, caseTotal: total,
    }));
  }
  const sheets = [];
  for (let i = 0; i < all.length; i += STICKERS_PER_SHEET) {
    sheets.push(
      `<div class="stickers-sheet${size === '4x3' ? ' size-4x3' : (size === 'sheet-6' ? ' size-sheet-6' : '')}">` +
        `<div class="stickers-sheet-spacer-top"></div>` +
        `<div class="stickers-sheet-grid">${all.slice(i, i + STICKERS_PER_SHEET).join('')}</div>` +
        `<div class="stickers-sheet-spacer-bottom"></div>` +
      `</div>`
    );
  }
  const area = document.getElementById('print-area');
  area.innerHTML = sheets.join('');

  // Defensive: a previous printJobCard() run may have left its
  // 8.5in × 12.5in @page override in <head> if the user cancelled the
  // dialog and afterprint didn't fire cleanly. That override would then
  // apply to THIS sticker print and confuse the printer (wrong sheet
  // size → jam / hang / reject). Nuke it before we plant our own A4
  // rule. Same guard for any future non-A4 print flow.
  document.querySelectorAll('#__jc-print-page, #__stk-print-page').forEach(el => el.remove());
  const stkPageStyle = document.createElement('style');
  stkPageStyle.id = '__stk-print-page';
  // Explicit inch-based page size keeps the Zebra from falling back to
  // printer from falling back to Letter/A4.
  //
  // #print-area is styled for A4 (210mm wide, 8mm × 10mm padding) in the
  // base stylesheet — that padding pushed the sticker off-center on
  // label 1 and, more importantly, some browsers re-apply the container's
  // padding at each page break, so later labels progressively shifted and
  // clipped. Overriding #print-area's width + padding for THIS print run
  // pins each label flush to the page origin so every one prints
  // identically.
  const isSixSheet = size === 'sheet-6';
  const pageHeight = size === '4x3' ? '3in' : '4in';
  stkPageStyle.textContent = isSixSheet
    ? '@media print {' +
      '  @page { size: 7.5in 10in; margin: 0; }' +
      '  #print-area { width: 7.5in !important; padding: 0 !important; }' +
      '}'
    : '@media print {' +
      '  @page { size: 4in ' + pageHeight + '; margin: 0; }' +
      '  #print-area { width: 4in !important; padding: 0 !important; }' +
      '}';
  document.head.appendChild(stkPageStyle);
  // Same title-blank trick the job-card printer uses so the browser's
  // default page header ("Job Tracker Supreme Art") doesn't print on
  // every sticker sheet.
  const prevTitle = document.title;
  document.title = ' ';
  const restore = () => {
    document.title = prevTitle;
    if (stkPageStyle.parentNode) stkPageStyle.parentNode.removeChild(stkPageStyle);
    window.removeEventListener('afterprint', restore);
    clearTimeout(restoreFallback);
  };
  window.addEventListener('afterprint', restore);
  // Belt-and-braces: afterprint doesn't always fire cleanly (Chrome tab
  // switches, killed dialogs). Force cleanup after 30s so the title
  // and injected @page never linger permanently.
  const restoreFallback = setTimeout(restore, 30000);

  // Wait for the logo/watermark to load before printing (shared helper —
  // same trick job-card print uses to avoid a blank logo on cold prints).
  waitForPrintImages(area).then(() => {
    // #print-area is display:none on screen, so its children have 0 width
    // — the auto-fit can't measure anything. Temporarily park the area
    // off-screen as a normal block, measure + shrink each cell, then
    // restore the inline style so the @media print rules take over.
    const prev = area.getAttribute('style') || '';
    area.style.cssText = 'display:block; position:absolute; left:-10000px; top:0; width:auto;';
    void area.offsetWidth;
    fitStickerText(area);
    fitStickerBrand(area);
    area.setAttribute('style', prev);
    window.print();
    setTimeout(() => { area.innerHTML = ''; }, 500);
  });
}

function setDashFrom(v)      { dashboardState.from = v; loadDashboard(); }
function setDashTo(v)        { dashboardState.to   = v; loadDashboard(); }
function setDashPaperType(v) { dashboardState.paperType = v; dashboardState.size = ''; dashboardState.gsm = ''; refreshDashFilterOptions(); renderDashboard(); }
function setDashSize(v)      { dashboardState.size = v; renderDashboard(); }
function setDashGsm(v)       { dashboardState.gsm  = v; renderDashboard(); }
function setDashSearch(v)    { dashboardState.search = v; renderDashboard(); }
function resetDashFilters() {
  dashboardState.paperType = ''; dashboardState.size = ''; dashboardState.gsm = ''; dashboardState.search = '';
  document.getElementById('dash-paper-type').value = '';
  const s = document.getElementById('dash-search'); if (s) s.value = '';
  refreshDashFilterOptions();
  renderDashboard();
}

async function loadDashboard() {
  try {
    // Fetch every transaction in the period — paper-type / size / gsm
    // filtering happens client-side so the user can flip filters instantly.
    const { from, to } = dashboardState;
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to)   qs.set('to',   to);
    const [txs] = await Promise.all([api('GET', `/api/inventory/transactions?${qs.toString()}`)]);
    dashboardState.txs = txs;
    dashboardState.allInv = inventory;
    refreshDashFilterOptions();
    renderDashboard();
  } catch (e) {
    const el = document.getElementById('dash-tiles');
    if (el) el.innerHTML = `<div class="empty">Error: ${esc(e.message)}</div>`;
  }
}

// Populate Size and GSM dropdowns based on the current paper-type selection
// — only show options that actually appear in the loaded transactions, so
// the user never picks a combination that returns zero rows.
function refreshDashFilterOptions() {
  const pt = dashboardState.paperType;
  const pool = pt ? dashboardState.txs.filter(t => t.paper_type === pt) : dashboardState.txs;
  const sizes = [...new Set(pool.map(t => t.item_size).filter(Boolean))].sort();
  const gsms  = [...new Set(pool.map(t => t.item_gsm ).filter(Boolean))].sort((a,b)=>parseFloat(a)-parseFloat(b));
  const sizeEl = document.getElementById('dash-size');
  const gsmEl  = document.getElementById('dash-gsm');
  if (sizeEl) sizeEl.innerHTML = `<option value="">All sizes</option>` + sizes.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  if (gsmEl)  gsmEl.innerHTML  = `<option value="">All GSM</option>`  + gsms .map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
  if (sizeEl) sizeEl.value = dashboardState.size || '';
  if (gsmEl)  gsmEl.value  = dashboardState.gsm  || '';
}

function dashFilteredTxs() {
  const { paperType, size, gsm, txs } = dashboardState;
  return txs.filter(t =>
    (!paperType || t.paper_type === paperType) &&
    (!size      || t.item_size  === size) &&
    (!gsm       || t.item_gsm   === gsm)
  );
}

function renderDashboard() {
  const txs = dashFilteredTxs();
  const fmt = n => (Number.isInteger(n) ? n : +n.toFixed(2)).toLocaleString();
  const kg  = n => fmt(n) + ' kg';

  // Aggregate per inventory item — one card per item that had any movement
  // in the period. Item meta is pulled from the matching inventory row so
  // it stays consistent with the Inventory tab (size · gsm · brand).
  // We also track packets/reams/weight totals here so the top tiles can
  // show them without a second pass.
  const byItem = new Map();
  let totalIn = 0, totalOut = 0;
  let inPkts = 0, inReams = 0, outPkts = 0, outReams = 0;
  let inKg = 0, outKg = 0;
  for (const t of txs) {
    if (t.change > 0) totalIn += t.change; else totalOut += -t.change;
    const ps   = packetSize(t.paper_type);
    const ream = isReamPaper(t.paper_type);
    const w    = packWeightKg(t.paper_type, t.item_size, t.item_gsm);
    if (t.change > 0) {
      if (ream) inReams += t.change / ps; else inPkts += t.change / ps;
      if (w !== null) inKg += w * (t.change / ps);
    } else {
      if (ream) outReams += (-t.change) / ps; else outPkts += (-t.change) / ps;
      if (w !== null) outKg += w * ((-t.change) / ps);
    }
    const k = t.item_id || `__del_${t.paper_type}|${t.item_size}|${t.item_gsm}|${t.item_brand}`;
    if (!byItem.has(k)) byItem.set(k, {
      itemId: t.item_id,
      paper: t.paper_type,
      size:  t.item_size,
      gsm:   t.item_gsm,
      brand: t.item_brand,
      in: 0, out: 0,
    });
    const o = byItem.get(k);
    if (t.change > 0) o.in += t.change; else o.out += -t.change;
  }
  const net      = totalIn - totalOut;
  const netPkts  = inPkts  - outPkts;
  const netReams = inReams - outReams;
  const netKg    = inKg    - outKg;

  // Render value as "X packets" / "Y reams" / "X packets · Y reams" depending
  // on what's non-zero. When both are zero, returns "0".
  function pktReamLabel(pkts, reams, sign) {
    const parts = [];
    if (pkts)  parts.push(`${sign}${fmt(Math.abs(pkts))} packets`);
    if (reams) parts.push(`${sign}${fmt(Math.abs(reams))} reams`);
    return parts.length ? parts.join(' · ') : '0';
  }

  // ── Top stats row (matches the Inventory tab's stats-row layout)
  // Each stock tile shows: big packets/reams · weight in kg sub · sheets sub.
  const statTile = (label, valueHtml, color, subKg, subSheets) => `
    <div class="stat">
      <div class="stat-label">${label}</div>
      <div class="stat-value" style="font-size:18px;line-height:1.15;${color?'color:'+color+';':''}">${valueHtml}</div>
      ${subKg     ? `<div style="font-size:12px;color:${color||'var(--text2)'};margin-top:3px;font-weight:500;">${subKg}</div>` : ''}
      ${subSheets ? `<div style="font-size:11px;color:var(--text2);margin-top:1px;">${subSheets}</div>` : ''}
    </div>`;
  const netSign = net >= 0 ? '+' : '−';
  // Weight (kg) line removed from the top dashboard tiles per the
  // shop's preference — packets/reams is the primary unit they think
  // in, and sheets stays as the auditable sub-line. The kg helper is
  // still defined so we can reintroduce it later without code churn.
  document.getElementById('dash-stats-row').innerHTML =
      `<div class="stat"><div class="stat-label">Items Active</div><div class="stat-value">${byItem.size.toLocaleString()}</div></div>`
    + statTile('Total Stock In',  pktReamLabel(inPkts, inReams, '+'),  '#166534', '',  `+${totalIn.toLocaleString()} sheets`)
    + statTile('Total Stock Out', pktReamLabel(outPkts, outReams, '−'), '#A32D2D', '', `−${totalOut.toLocaleString()} sheets`)
    + statTile('Net Change',      pktReamLabel(netPkts, netReams, netSign), net>=0?'#166534':'#A32D2D', '', `${netSign}${Math.abs(net).toLocaleString()} sheets`)
    + `<div class="stat"><div class="stat-label">Transactions</div><div class="stat-value">${txs.length.toLocaleString()}</div></div>`;

  // ── Item cards (matches Inventory tab's .inv-card layout)
  // Each card shows the paper item plus its in/out/net for the period.
  // Sort by absolute total activity (in + out) so the busiest items rise.
  const rows = [...byItem.values()].sort((a, b) => (b.in + b.out) - (a.in + a.out));
  const q = (dashboardState.search || '').trim().toLowerCase();
  const filtered = q
    ? rows.filter(r => searchMatch([r.paper, r.size, r.gsm, r.brand].filter(Boolean).join(' '), q))
    : rows;

  const listEl = document.getElementById('dash-items-list');
  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty" style="padding:30px;text-align:center;color:var(--text2);">No movement in the selected range.</div>';
    return;
  }
  listEl.innerHTML = filtered.map(r => {
    const ps    = packetSize(r.paper);
    const unit  = packetUnitLabel(r.paper).toLowerCase();
    const sub   = [r.size, r.gsm ? r.gsm + ' gsm' : '', r.brand].filter(Boolean).map(esc).join(' · ');
    const rowNet = r.in - r.out;
    const sign  = rowNet >= 0 ? '+' : '−';
    const color = rowNet >= 0 ? '#166534' : '#A32D2D';

    // Weight: kg per pack × number of packs. Falls back to null when size or
    // gsm is missing (older items) — we just omit the weight line in that case.
    const wPerPack = packWeightKg(r.paper, r.size, r.gsm);
    const wIn   = wPerPack !== null ? wPerPack * (r.in  / ps) : null;
    const wOut  = wPerPack !== null ? wPerPack * (r.out / ps) : null;
    const wNet  = wPerPack !== null ? wPerPack * (Math.abs(rowNet) / ps) : null;
    const inWeight  = wIn  !== null ? ` <span style="color:var(--text2);font-weight:400;">(${kg(wIn)})</span>`  : '';
    const outWeight = wOut !== null ? ` <span style="color:var(--text2);font-weight:400;">(${kg(wOut)})</span>` : '';

    return `
    <div class="inv-card">
      <div class="inv-main">
        <div class="inv-name">${esc(r.paper || '(unknown)')}</div>
        <div class="inv-sub">${sub || '—'}</div>
        <div class="inv-sub" style="margin-top:4px;">
          <span style="color:#166534;font-weight:500;">In: +${fmt(r.in/ps)} ${unit}${inWeight}</span>
          &nbsp;·&nbsp;
          <span style="color:#A32D2D;font-weight:500;">Out: −${fmt(r.out/ps)} ${unit}${outWeight}</span>
        </div>
      </div>
      <div class="inv-balance">
        <div class="inv-balance-num" style="color:${color};">${sign}${fmt(Math.abs(rowNet)/ps)}</div>
        <div class="inv-balance-unit">net ${unit}</div>
        ${wNet !== null ? `<div class="inv-balance-sub" style="color:${color};font-weight:500;">${sign}${kg(wNet)}</div>` : ''}
        <div class="inv-balance-sub">${sign}${Math.abs(rowNet).toLocaleString()} sheets</div>
      </div>
    </div>`;
  }).join('');
}

async function cancelImport(id) {
  // A partly received import is closed instead (owner, 2026-10-13): what
  // arrived stays in stock, the rest is not coming - it shows as Received.
  const imp = (importsCache || []).find(i => i.id === id);
  const partial = imp && imp.status === 'partial';
  const ok = await confirmDialog(partial ? {
    title: 'Close this import?',
    message: `${(+imp.received_packets || 0).toLocaleString()} of ${(+imp.packets || 0).toLocaleString()} arrived. That stays in stock; the rest is marked as not coming and the import shows as Received.`,
    danger: true,
    confirmText: 'Close import',
    cancelText: 'Keep',
  } : {
    title: 'Cancel this import?',
    message: 'You can still see it later under the Cancelled filter.',
    danger: true,
    confirmText: 'Cancel import',
    cancelText: 'Keep',
  });
  if (!ok) return;
  try {
    await api('POST', `/api/imports/${id}/cancel`);
    notify(partial ? 'Import closed - the rest is not coming' : 'Import cancelled');
    await loadImports();
    renderImportsTable();
  } catch (e) { notify('Error: ' + e.message); }
}

