// ── Paper Calculator ──────────────────────────────────────────
// 3-way connected calculator: weight ⇄ sheets ⇄ packets.
// Inputs: paper type (determines packet size — 100 for cards, 500 for reams),
// sheet size (inches or mm), and gsm. Edit any one of weight/sheets/packets
// and the other two recompute live based on the formula:
//   weight per sheet (g) = (size_in_sq_inches × gsm) ÷ 1550
//   packet weight  (kg) = (size_in_sq_inches × gsm × packSize) ÷ 1,550,000
// (mm path divides each dimension by 25.4 first.)
let calcUnit = 'in';        // 'in' or 'mm'
let calcLastEdit = null;    // 'weight' | 'sheets' | 'packets' — source-of-truth field

// Show the floating calculator popover. Lives in #calc-popover (z-index 300),
// ABOVE any open modal — so the user can compute weight/sheets/packets while
// still editing a job card or stock-in form. Clicking the topbar Calculator
// button again hides it (toggle behaviour).
function openCalculator() {
  const pop = document.getElementById('calc-popover');
  if (!pop) return;
  calcUnit = 'in';
  calcLastEdit = null;
  pop.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <h2 style="margin:0;font-size:16px;">Calculator</h2>
      <button class="btn btn-sm" onclick="closeCalculator()" style="padding:2px 8px;font-size:14px;line-height:1;" title="Close">&times;</button>
    </div>
    ${calcTabsHTML('paper')}

    <div class="form-group">
      <label class="form-label">Paper Type</label>
      <select id="calc-paper-type" onchange="calcRecalc()" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;background:#fff;">
        <option value="">— Select paper type —</option>
        ${paperTypeList().map(p => `<option value="${esc(p)}">${esc(p)} (${packetUnitLabel(p)} of ${packetSize(p)})</option>`).join('')}
      </select>
    </div>

    <div class="form-group">
      <label class="form-label" style="display:flex;align-items:center;justify-content:space-between;">
        <span>Sheet Size</span>
        <span style="display:inline-flex;gap:4px;text-transform:none;letter-spacing:0;">
          <button type="button" class="btn btn-sm" id="calc-unit-in-btn" onclick="setCalcUnit('in')" style="background:var(--bf-main);color:var(--bf-main-text);border-color:var(--bf-main-border);">inches</button>
          <button type="button" class="btn btn-sm" id="calc-unit-mm-btn" onclick="setCalcUnit('mm')">mm</button>
        </span>
      </label>
      <!-- Compound size input: two text fields (digits only) joined by a
           non-editable × separator. Auto-advances from W to H once the
           expected number of digits is typed — like the segments of a
           date input. inches mode expects 2 digits, mm mode 3. Backspace
           on an empty H jumps focus back to W. -->
      <div style="display:flex;gap:8px;align-items:center;">
        <div style="flex:1;display:flex;align-items:center;border:1px solid var(--border);border-radius:var(--radius-sm);background:#fff;">
          <input type="text" inputmode="numeric" pattern="[0-9]*" id="calc-w"
                 placeholder="20" maxlength="4"
                 oninput="calcSizeInput('w', this)"
                 onkeydown="calcSizeKey(event, 'w')"
                 style="flex:1;border:none;background:transparent;padding:8px 10px;min-width:0;outline:none;font:inherit;color:inherit;text-align:center;">
          <span style="color:var(--text2);font-weight:600;padding:0 4px;user-select:none;">×</span>
          <input type="text" inputmode="numeric" pattern="[0-9]*" id="calc-h"
                 placeholder="30" maxlength="4"
                 oninput="calcSizeInput('h', this)"
                 onkeydown="calcSizeKey(event, 'h')"
                 style="flex:1;border:none;background:transparent;padding:8px 10px;min-width:0;outline:none;font:inherit;color:inherit;text-align:center;">
        </div>
        <span id="calc-unit-label" style="color:var(--text2);min-width:42px;font-size:13px;">inches</span>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">GSM</label>
      <input type="number" id="calc-gsm" step="1" min="0" placeholder="e.g. 300" oninput="calcRecalc()">
    </div>

    <hr style="border:none;border-top:1px solid var(--border);margin:12px 0;">
    <div style="font-size:11px;color:var(--text2);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.04em;font-weight:600;">Type any one — the other two fill in</div>

    <div class="form-group">
      <label class="form-label" style="color:#A32D2D;">Weight (kg)</label>
      <input type="number" id="calc-weight" step="0.01" min="0" placeholder="Total weight in kg" oninput="calcSetEdit('weight')">
    </div>
    <div class="form-group">
      <label class="form-label" style="color:#1e40af;">Sheets</label>
      <input type="number" id="calc-sheets" step="1" min="0" placeholder="Total number of sheets" oninput="calcSetEdit('sheets')">
    </div>
    <div class="form-group">
      <label class="form-label" style="color:#166534;"><span id="calc-pack-label">Packets / Reams</span></label>
      <input type="number" id="calc-packets" step="0.01" min="0" placeholder="Number of packets / reams" oninput="calcSetEdit('packets')">
    </div>

    <div id="calc-info" style="background:#f9fafb;border:1px solid var(--border);border-radius:6px;padding:10px;font-size:12px;color:var(--text2);line-height:1.5;">
      Fill paper type, size, and GSM to start.
    </div>

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
      <button class="btn btn-sm" onclick="calcReset()">Reset</button>
      <button class="btn btn-sm bf-normal" onclick="closeCalculator()">Close</button>
    </div>`;
  pop.style.display = 'block';
}

// Hide the floating calculator popover without touching any open modal.
function closeCalculator() {
  const pop = document.getElementById('calc-popover');
  if (pop) pop.style.display = 'none';
}

// Toggle wrapper used by the topbar button — click again to dismiss.
function toggleCalculator() {
  const pop = document.getElementById('calc-popover');
  if (pop && pop.style.display === 'block') closeCalculator();
  else openCalculator();
}

function setCalcUnit(u) {
  calcUnit = u;
  const inBtn = document.getElementById('calc-unit-in-btn');
  const mmBtn = document.getElementById('calc-unit-mm-btn');
  if (inBtn) {
    inBtn.style.background   = u === 'in' ? 'var(--bf-main)' : '';
    inBtn.style.color        = u === 'in' ? 'var(--bf-main-text)' : '';
    inBtn.style.borderColor  = u === 'in' ? 'var(--bf-main-border)' : '';
  }
  if (mmBtn) {
    mmBtn.style.background   = u === 'mm' ? 'var(--bf-main)' : '';
    mmBtn.style.color        = u === 'mm' ? 'var(--bf-main-text)' : '';
    mmBtn.style.borderColor  = u === 'mm' ? 'var(--bf-main-border)' : '';
  }
  const lbl = document.getElementById('calc-unit-label');
  if (lbl) lbl.textContent = u === 'in' ? 'inches' : 'mm';
  calcRecalc();
}

function calcSetEdit(field) {
  calcLastEdit = field;
  calcRecalc();
}

// How many digits we expect per dimension at the current unit. inches
// papers are virtually always 2-digit (20, 25, 32 …); mm sizes can be
// up to 4 (700, 1000, 1100, …). Drives the auto-advance from W → H.
function calcSizeMaxDigits() { return calcUnit === 'mm' ? 4 : 2; }

// Strip anything non-digit, recompute, and auto-jump from W → H once the
// expected length is reached. Mirrors the segment behaviour of a native
// date input (after the day fills, focus moves to month, etc.).
function calcSizeInput(which, el) {
  el.value = el.value.replace(/[^0-9]/g, '');
  if (which === 'w' && el.value.length >= calcSizeMaxDigits()) {
    const next = document.getElementById('calc-h');
    if (next) { next.focus(); next.select(); }
  }
  calcRecalc();
}

// Backspace on an empty H jumps the cursor back to W (mirrors how date
// inputs let you walk segments with backspace).
function calcSizeKey(e, which) {
  if (e.key === 'Backspace' && which === 'h' && !e.target.value) {
    const prev = document.getElementById('calc-w');
    if (prev) { prev.focus(); const v = prev.value; prev.setSelectionRange(v.length, v.length); }
  }
}

function calcReset() {
  ['calc-paper-type','calc-w','calc-h','calc-gsm','calc-weight','calc-sheets','calc-packets'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  calcLastEdit = null;
  const info = document.getElementById('calc-info');
  if (info) info.innerHTML = 'Fill paper type, size, and GSM to start.';
  const lbl = document.getElementById('calc-pack-label');
  if (lbl) lbl.textContent = 'Packets / Reams';
}

function calcRecalc() {
  const paperType = (document.getElementById('calc-paper-type')||{}).value || '';
  const w   = parseFloat((document.getElementById('calc-w')||{}).value);
  const h   = parseFloat((document.getElementById('calc-h')||{}).value);
  const gsm = parseFloat((document.getElementById('calc-gsm')||{}).value);
  const info = document.getElementById('calc-info');
  const packLabel = document.getElementById('calc-pack-label');
  if (!info) return;

  // Update the packets/reams label based on chosen paper type
  if (paperType && packLabel) {
    packLabel.textContent = packetUnitLabel(paperType);
  } else if (packLabel) {
    packLabel.textContent = 'Packets / Reams';
  }

  // Need everything before we can compute
  if (!paperType) { info.innerHTML = 'Pick a paper type to continue.'; return; }
  if (!isFinite(w) || w <= 0 || !isFinite(h) || h <= 0) { info.innerHTML = 'Enter sheet size as 20x30.'; return; }
  if (!isFinite(gsm) || gsm <= 0) { info.innerHTML = 'Enter GSM.'; return; }

  // Convert size to square inches (formula divisor 1550 is sq-in per m²)
  const sqIn = calcUnit === 'in' ? (w * h) : ((w * h) / 645.16);   // 25.4² = 645.16
  const packSize  = packetSize(paperType);                          // 100 or 500
  const gPerSheet = (sqIn * gsm) / 1550;                            // grams per sheet
  const kgPerPack = (gPerSheet * packSize) / 1000;                  // kg per packet/ream

  // Pick the source-of-truth field
  let source = calcLastEdit;
  const wEl = document.getElementById('calc-weight');
  const sEl = document.getElementById('calc-sheets');
  const pEl = document.getElementById('calc-packets');
  if (!source) {
    if (wEl && wEl.value !== '') source = 'weight';
    else if (sEl && sEl.value !== '') source = 'sheets';
    else if (pEl && pEl.value !== '') source = 'packets';
  }

  // Helper: round to N decimals, strip trailing zeros
  const round2 = (x) => Math.round(x * 100) / 100;

  let sheets = null, kg = null, packets = null;
  if (source === 'weight') {
    kg = parseFloat(wEl.value);
    if (!isFinite(kg) || kg < 0) { renderCalcInfo(); return; }
    sheets  = (kg * 1000) / gPerSheet;
    packets = sheets / packSize;
    sEl.value = Math.round(sheets);
    pEl.value = round2(packets);
  } else if (source === 'sheets') {
    sheets = parseFloat(sEl.value);
    if (!isFinite(sheets) || sheets < 0) { renderCalcInfo(); return; }
    kg      = (sheets * gPerSheet) / 1000;
    packets = sheets / packSize;
    wEl.value = round2(kg);
    pEl.value = round2(packets);
  } else if (source === 'packets') {
    packets = parseFloat(pEl.value);
    if (!isFinite(packets) || packets < 0) { renderCalcInfo(); return; }
    sheets = packets * packSize;
    kg     = (sheets * gPerSheet) / 1000;
    wEl.value = round2(kg);
    sEl.value = Math.round(sheets);
  }

  renderCalcInfo();

  function renderCalcInfo() {
    const unitName = packetUnitLabel(paperType).toLowerCase().replace(/s$/, '');
    info.innerHTML = `
      <div><b>Per sheet:</b> ${gPerSheet.toFixed(2)} g &nbsp;·&nbsp;
           <b>Per ${unitName}:</b> ${kgPerPack.toFixed(2)} kg (${packSize} sheets)</div>
      <div style="margin-top:4px;color:var(--text2);font-size:11px;">
        Area = ${sqIn.toFixed(2)} sq in &nbsp;·&nbsp; (sq in × gsm) ÷ 1550 = g/sheet
      </div>
    `;
  }
}

// ──────────────────────────────────────────────────────────────────
// ── Job Calculator (PO → Sheets → Unit Carton) ────────────────────
// ──────────────────────────────────────────────────────────────────
// Self-contained module. Open via the tab strip rendered by calcTabsHTML.
// Workflow:
//   1. Client gives PO Qty
//   2. Add tolerance % so production has a buffer
//   3. Adjusted Qty ÷ Ups → Sheets (rounded up)
//   4. Sheets × Ups       → Unit Carton (the actual produced qty)
//
// Need packets / weight from these sheets? Switch to the Paper tab and
// enter Sheets manually — the 3-way sync there handles the rest.
//
// To remove: delete this section (down to closing block) and remove the
// case branches in calcTabsHTML. Nothing else depends on it.

function calcTabsHTML(active) {
  // Three-button switcher rendered at the top of the popover. Active tab
  // gets the dark fill; the others are outlined. Keeps every mode
  // discoverable from a glance.
  const onStyle  = 'background:#111;color:#fff;border-color:#111;';
  const offStyle = 'background:#fff;color:var(--text);';
  return `
    <div style="display:flex;gap:6px;margin-bottom:10px;">
      <button class="btn btn-sm" style="flex:1;${active==='paper'?onStyle:offStyle}" onclick="openCalculator()">Paper</button>
      <button class="btn btn-sm" style="flex:1;${active==='job'?onStyle:offStyle}" onclick="openCalculatorJobMode()">Job (PO)</button>
      <button class="btn btn-sm" style="flex:1;${active==='history'?onStyle:offStyle}" onclick="openCalculatorHistoryMode()">Job Data</button>
    </div>`;
}

function openCalculatorJobMode() {
  const pop = document.getElementById('calc-popover');
  if (!pop) return;
  pop.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <h2 style="margin:0;font-size:16px;">Calculator</h2>
      <button class="btn btn-sm" onclick="closeCalculator()" style="padding:2px 8px;font-size:14px;line-height:1;" title="Close">&times;</button>
    </div>
    ${calcTabsHTML('job')}

    <div class="form-group">
      <label class="form-label">PO Quantity (pcs)</label>
      <input type="number" id="jc-po" step="1" min="0" placeholder="e.g. 1000" oninput="jcalcRecalc()">
    </div>
    <div class="form-group">
      <label class="form-label">Tolerance (%)</label>
      <input type="number" id="jc-tol" step="0.1" min="0" placeholder="e.g. 2" value="0" oninput="jcalcRecalc()">
    </div>
    <div class="form-group">
      <label class="form-label">Ups (pcs per sheet)</label>
      <input type="number" id="jc-ups" step="1" min="1" placeholder="e.g. 4" oninput="jcalcRecalc()">
    </div>
    <div class="form-group">
      <label class="form-label">Paper Type <span style="font-weight:400;font-size:11px;color:var(--text2);">(needed to compute packets/reams)</span></label>
      <select id="jc-paper" onchange="jcalcRecalc()">
        <option value="">— pick paper —</option>
        ${paperTypeList().map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}
      </select>
    </div>

    <div id="jc-out" style="background:#f9fafb;border:1px solid var(--border);border-radius:6px;padding:10px;font-size:13px;color:var(--text);line-height:1.7;margin-bottom:12px;">
      Enter PO Qty + Ups to see the result.
    </div>

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;padding-top:12px;border-top:1px solid var(--border);">
      <button class="btn btn-sm" onclick="jcalcReset()">Reset</button>
      <button class="btn btn-sm bf-normal" onclick="closeCalculator()">Close</button>
    </div>`;
  pop.style.display = 'block';
}

function jcalcReset() {
  ['jc-po','jc-tol','jc-ups'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = id === 'jc-tol' ? '0' : '';
  });
  const paperEl = document.getElementById('jc-paper');
  if (paperEl) paperEl.value = '';
  const out = document.getElementById('jc-out');
  if (out) out.innerHTML = 'Enter PO Qty + Ups to see the result.';
}

// ── Job Data (Calculator → Job Data tab) ─────────────────────
// Was "History lookup". Now: browse every real job by company, and
// stash the specs of an UPCOMING job as a lightweight pending record
// so it's ready to be re-used as a template later. Same jobs table
// under the hood — a saved-data entry is just a normal pending job
// with no packets/deadline set yet. When it moves through printing
// later, its record persists (no duplicate data). Reachable from any
// screen via the floating calculator popover.
let _jobDataClientFilter = '';
let _jobDataProductFilter = '';
// Product-type buckets for the Job Data filter. Detected from the job
// name text (see detectJobProductType) rather than a stored field — every
// existing job already encodes its type in the name (e.g. "...cap uc",
// "...tab uc"), so this works retroactively with no data entry needed.
const JOB_PRODUCT_TYPES = ['Tablet', 'Capsule', 'Leaflet', 'Label', 'Syrup'];
function detectJobProductType(name) {
  const s = String(name || '').toLowerCase();
  if (/\bcap(s|sule|sules)?\b/.test(s)) return 'Capsule';
  if (/\btab(s|let|lets)?\b/.test(s)) return 'Tablet';
  if (/\bleaflet(s)?\b/.test(s)) return 'Leaflet';
  if (/\blabel(s)?\b/.test(s)) return 'Label';
  if (/\bsyr(up|ups)?\b/.test(s)) return 'Syrup';
  return '';
}
function openCalculatorHistoryMode() {
  const pop = document.getElementById('calc-popover');
  if (!pop) return;
  // Distinct companies from every non-deleted job — this list drives
  // the top-of-popover filter dropdown.
  const clients = [...new Set(jobsAndOld().map(j => j.client).filter(Boolean))].sort((a,b) => String(a).localeCompare(String(b)));
  pop.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
      <h2 style="margin:0;font-size:16px;">Calculator</h2>
      <button class="btn btn-sm" onclick="closeCalculator()" style="padding:2px 8px;font-size:14px;line-height:1;" title="Close">&times;</button>
    </div>
    ${calcTabsHTML('history')}

    <div style="display:flex;gap:8px;margin-bottom:8px;">
      <div style="flex:1;">
        <label class="form-label" style="margin-bottom:3px;">Company</label>
        <select id="jd-client" onchange="_jobDataClientFilter=this.value; jdRender()" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:#fff;">
          <option value="">All companies</option>
          ${clients.map(c => `<option value="${esc(c)}"${_jobDataClientFilter===c?' selected':''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div style="flex:1;">
        <label class="form-label" style="margin-bottom:3px;">Product</label>
        <select id="jd-product" onchange="_jobDataProductFilter=this.value; jdRender()" style="width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:#fff;">
          <option value="">All products</option>
          ${JOB_PRODUCT_TYPES.map(t => `<option value="${esc(t)}"${_jobDataProductFilter===t?' selected':''}>${esc(t)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div style="margin-bottom:8px;">
      <label class="form-label" style="margin-bottom:3px;">Search</label>
      <input type="text" id="jd-search" class="lc-input" placeholder="Name or code…" oninput="jdRender()" autocomplete="off" style="width:100%;">
    </div>

    <div id="jd-out" style="max-height:340px;overflow-y:auto;font-size:12px;"></div>

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
      <button class="btn btn-sm" onclick="_jobDataClientFilter='';_jobDataProductFilter='';document.getElementById('jd-search').value='';document.getElementById('jd-client').value='';document.getElementById('jd-product').value='';jdRender();">Reset</button>
      <button class="btn btn-sm bf-normal" onclick="closeCalculator()">Close</button>
    </div>`;
  pop.style.display = 'block';
  setTimeout(() => { const s = document.getElementById('jd-search'); if (s) s.focus(); }, 30);
  jdRender();
  jobsArchiveFor(jdRender);   // it searches the old jobs too
}

// Backward-compat alias so any older bookmark / caller still works.
function hlkRender() { return jdRender(); }

function jdRender() {
  const out = document.getElementById('jd-out');
  if (!out) return;
  const q = (document.getElementById('jd-search')||{}).value.trim().toLowerCase();
  const client = _jobDataClientFilter;
  const product = _jobDataProductFilter;
  const matches = jobs.filter(j => {
    if (client && j.client !== client) return false;
    if (product && detectJobProductType(j.name) !== product) return false;
    if (!q) return true;
    return searchMatch(`${j.name||''} ${j.client||''} ${j.jobcode||''}`, q);
  }).sort((a,b) => b.id - a.id);

  if (!matches.length) {
    out.innerHTML = '<div style="color:var(--text2);font-style:italic;padding:10px;">No jobs match.</div>';
    return;
  }

  // Group by normalized job name so a repeat-order rolls up.
  const norm = s => String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const groups = new Map();
  matches.forEach(j => {
    const key = norm(j.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(j);
  });

  const cards = [];
  for (const [, list] of groups) {
    if (cards.length >= 20) break;
    const latest = list[0];
    const older  = list.slice(1, 5);
    const coatings = Array.isArray(latest.coatings) ? latest.coatings.filter(Boolean) : [];
    const p = latest.particulars || {};
    const cuttingSize = p.cutting_size_gsm || '';
    const dt = latest.dateissued ? fmtDMY(latest.dateissued) : (latest.created_at ? fmtDMY(latest.created_at) : '');
    const fact = (lbl, val) => val ? `<span style="display:inline-block;margin-right:10px;"><b style="color:var(--text2);font-weight:500;">${lbl}:</b> ${esc(val)}</span>` : '';
    const canUse = canWriteJobs();
    cards.push(`
      <div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:8px;background:#fff;">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:4px;">
          <div style="font-weight:600;font-size:13px;">${esc(latest.name)}</div>
          <div style="font-size:11px;color:var(--text2);white-space:nowrap;">E-${latest.id}${dt?' · '+esc(dt):''}</div>
        </div>
        <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">${esc(latest.client||'')}${latest.jobcode?' · Code '+esc(latest.jobcode):''}</div>
        <div style="font-size:12px;line-height:1.6;">
          ${fact('Paper', latest.paper)}
          ${fact('Size/GSM', latest.size)}
          ${fact('Cutting Size', cuttingSize)}
          ${fact('Ups', latest.ups)}
          ${fact('MRP', latest.mrp)}
          ${coatings.length ? fact('Coatings', coatings.join(', ')) : ''}
        </div>
        ${canUse ? `<div style="margin-top:6px;text-align:right;"><button class="btn btn-sm btn-primary" onclick="useJobDataAsTemplate(${latest.id})" style="padding:2px 10px;font-size:11px;">Use for New Job</button></div>` : ''}
        ${older.length ? `
          <details style="margin-top:6px;">
            <summary style="cursor:pointer;font-size:11px;color:var(--text2);">${older.length} previous run${older.length===1?'':'s'}</summary>
            <div style="margin-top:4px;border-top:1px dashed var(--border);padding-top:6px;font-size:11px;color:var(--text2);">
              ${older.map(j => {
                const cts = Array.isArray(j.coatings) ? j.coatings.filter(Boolean) : [];
                const od = j.dateissued ? fmtDMY(j.dateissued) : (j.created_at ? fmtDMY(j.created_at) : '');
                return `<div style="margin-bottom:4px;">
                  <b>E-${j.id}</b>${od?' · '+esc(od):''} · ${esc(j.paper||'-')} · ${esc(j.size||'-')} · Ups ${esc(j.ups||'-')}${cts.length?' · '+esc(cts.join(', ')):''}
                </div>`;
              }).join('')}
            </div>
          </details>` : ''}
      </div>`);
  }
  out.innerHTML = cards.join('');
}

// Take an existing job's specs and open the New Job Card modal
// prefilled — same shape as the duplicate flow but the source can be
// any job (delivered, in-progress, or a saved Job Data record).
function useJobDataAsTemplate(sourceId) {
  const src = jobs.find(j => j.id === sourceId);
  if (!src) return;
  closeCalculator();
  // Reuse the duplicate flow that already knows how to prefill a
  // clean New Job form from an existing job — it strips per-run
  // fields (deadline, PO, dateissued, delqty, stages, log) and keeps
  // the shared setup fields (paper, size, ups, coatings, particulars).
  openDuplicateJob(sourceId, { exact: true });
}

// Build the result list. Groups by job name (case-insensitive trim) so a
// repeat-order job's history rolls up together. Most-recent job in each
// group is shown first; older variants collapse under "previous runs".
function hlkRender() {
  const out = document.getElementById('hlk-out');
  if (!out) return;
  const q = (document.getElementById('hlk-search')||{}).value.trim().toLowerCase();
  // Search across name + client + jobcode. If nothing typed, show the 25
  // most recent jobs so the user can browse without a query.
  const matches = jobs.filter(j => {
    if (!q) return true;
    return searchMatch(`${j.name||''} ${j.client||''} ${j.jobcode||''}`, q);
  }).sort((a,b) => b.id - a.id);

  if (!matches.length) {
    out.innerHTML = '<div style="color:var(--text2);font-style:italic;padding:10px;">No jobs match.</div>';
    return;
  }

  // Group by normalized job name (so "Box 100ml" and "BOX 100ML " group).
  const norm = s => String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const groups = new Map();
  matches.forEach(j => {
    const key = norm(j.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(j);
  });

  // Render: one card per group. Latest variant on top, the rest collapsed.
  const cards = [];
  for (const [, list] of groups) {
    // Limit to top 15 groups so the popover doesn't blow up.
    if (cards.length >= 15) break;
    const latest = list[0];
    const older  = list.slice(1, 5); // up to 4 older variants
    const coatings = Array.isArray(latest.coatings) ? latest.coatings.filter(Boolean) : [];
    const dt = latest.dateissued ? fmtDMY(latest.dateissued) : (latest.created_at ? fmtDMY(latest.created_at) : '');
    const fact = (lbl, val) => val ? `<span style="display:inline-block;margin-right:10px;"><b style="color:var(--text2);font-weight:500;">${lbl}:</b> ${esc(val)}</span>` : '';
    cards.push(`
      <div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:8px;background:#fff;">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;margin-bottom:4px;">
          <div style="font-weight:600;font-size:13px;">${esc(latest.name)}</div>
          <div style="font-size:11px;color:var(--text2);white-space:nowrap;">E-${latest.id}${dt?' · '+esc(dt):''}</div>
        </div>
        <div style="font-size:11px;color:var(--text2);margin-bottom:4px;">${esc(latest.client||'')}${latest.jobcode?' · Code '+esc(latest.jobcode):''}</div>
        <div style="font-size:12px;line-height:1.6;">
          ${fact('Paper', latest.paper)}
          ${fact('Size/GSM', latest.size)}
          ${fact('Ups', latest.ups)}
          ${fact('Machine', latest.machine)}
          ${coatings.length ? fact('Coatings', coatings.join(', ')) : ''}
        </div>
        ${older.length ? `
          <details style="margin-top:6px;">
            <summary style="cursor:pointer;font-size:11px;color:var(--text2);">${older.length} previous run${older.length===1?'':'s'}</summary>
            <div style="margin-top:4px;border-top:1px dashed var(--border);padding-top:6px;font-size:11px;color:var(--text2);">
              ${older.map(j => {
                const cts = Array.isArray(j.coatings) ? j.coatings.filter(Boolean) : [];
                const od = j.dateissued ? fmtDMY(j.dateissued) : (j.created_at ? fmtDMY(j.created_at) : '');
                return `<div style="margin-bottom:4px;">
                  <b>E-${j.id}</b>${od?' · '+esc(od):''} · ${esc(j.paper||'-')} · ${esc(j.size||'-')} · Ups ${esc(j.ups||'-')}${cts.length?' · '+esc(cts.join(', ')):''}
                </div>`;
              }).join('')}
            </div>
          </details>` : ''}
      </div>`);
  }
  out.innerHTML = cards.join('');
}

function jcalcRecalc() {
  const po    = parseFloat((document.getElementById('jc-po') ||{}).value);
  const tol   = parseFloat((document.getElementById('jc-tol')||{}).value);
  const ups   = parseFloat((document.getElementById('jc-ups')||{}).value);
  const paper = (document.getElementById('jc-paper')||{}).value || '';
  const out = document.getElementById('jc-out');
  if (!out) return;

  // Need PO + Ups to compute anything. Tolerance defaults to 0.
  if (!isFinite(po) || po <= 0)    { out.innerHTML = 'Enter PO Qty.'; return; }
  if (!isFinite(ups) || ups <= 0)  { out.innerHTML = 'Enter Ups.'; return; }
  const tolerance = isFinite(tol) && tol >= 0 ? tol : 0;

  // 1) Add tolerance to PO → adjusted qty (the target production amount)
  const adjusted = po * (1 + tolerance / 100);
  // 2) Sheets = ceil(adjusted / ups) — round UP so we never produce less
  //    than PO + tolerance after rounding.
  const sheets   = Math.ceil(adjusted / ups);
  // 3) Unit Carton = sheets × ups — the actual quantity we'll produce
  //    after the sheet-rounding (slightly more than adjusted because of
  //    the ceiling).
  const unitCarton = sheets * ups;

  // 4) Packets / Reams — only computable once paper type is picked, since
  //    Cards pack at 100 sheets, Papers (Art Paper / Off-White / Offset) at
  //    500 sheets per ream. Same convention as the rest of the app via
  //    packetSize(). Shown with the right unit label (packets vs reams) for
  //    no-ambiguity ordering.
  let packetLine = '';
  if (paper) {
    const ps   = packetSize(paper);
    const unit = packetUnitLabel(paper).toLowerCase();
    const packets = sheets / ps;
    const pktsStr = Number.isInteger(packets) ? packets.toLocaleString() : packets.toFixed(2);
    packetLine = `<div><b style="color:#7c3aed;">${unit.charAt(0).toUpperCase()+unit.slice(1)}:</b> <b>${pktsStr}</b> <span style="color:var(--text2);font-size:11px;">(${sheets.toLocaleString()} sheets ÷ ${ps}/${unit.slice(0,-1)})</span></div>`;
  } else {
    packetLine = `<div style="color:var(--text2);font-size:11px;font-style:italic;">Pick a paper type above to see packets / reams.</div>`;
  }

  const round2 = (x) => Math.round(x * 100) / 100;
  out.innerHTML = `
    <div style="color:var(--text2);font-size:11px;text-transform:uppercase;letter-spacing:0.04em;font-weight:600;margin-bottom:4px;">Production Plan</div>
    <div><b>Adjusted Qty:</b> <b>${round2(adjusted).toLocaleString()}</b> pcs <span style="color:var(--text2);font-size:11px;">(PO × ${tolerance}% tolerance)</span></div>
    <div><b style="color:#1e40af;">Sheets needed:</b> <b>${sheets.toLocaleString()}</b> <span style="color:var(--text2);font-size:11px;">(ceil ÷ ups)</span></div>
    <div><b>Printed UC Qty:</b> <b>${unitCarton.toLocaleString()}</b> pcs <span style="color:var(--text2);font-size:11px;">(sheets × ups)</span></div>
    ${packetLine}
  `;
}

